import { isApiError, type ApiError } from '../../api/errors';
import { dropEntryPairs, norm, type DropEntryLike } from '../../lib/report/memoryMatch';
import {
  dequeuePending,
  enqueuePending,
  pendingKey,
  rollbackEffects,
  snapshotOf,
  type MemoryEffect,
  type MemoryWriteEffect,
  type PendingMemory,
} from '../../lib/report/memorySync';
import { runThrottled, type ThrottleOptions } from '../throttle';
import type { MemoryPort } from './ports';
import type { ReportDocStore } from './store';

/**
 * The RUNNER of the Product Memory side effects (package D). The planner (`lib/report/memorySync.ts`) decides which calls an
 * action makes; this module performs them against a `MemoryPort`:
 *
 *  - `runEffects`  : permanent kinds (excepted / acknowledged / deleted / remove). The caller has already applied the action
 *    locally. One request at a time through `runThrottled` (30 mutations / 60 s / IP is shared app-wide). What could not be written
 *    because the failure repeats (429 / 403 / 401 / network / 5xx) goes to the persisted queue `ctx.pendingMemory` of the report;
 *    a request the server refuses for good (400 ...) is counted and dropped; the 2000-entry cap is reported, never queued.
 *  - `runTemporary`: a TRANSACTION (legacy findings.js 4269-4339). Snapshot the product's memory (GET), write every entry, and on ANY
 *    failure roll back (restore what existed, delete what did not). The caller applies nothing locally on failure.
 *  - `replayPending`: replays the persisted queue (idempotent: a write is an upsert, a remove of a missing entry is harmless).
 *
 * All runs of one report store are SERIALISED (an Undo issued while the forward writes are in flight runs after them), so the last
 * user decision is the last one the server sees.
 */

export interface RunOptions {
  /** Pause between two requests (ms); 0 in tests. */
  throttle?: Pick<ThrottleOptions, 'gapMs' | 'sleep'>;
}

export interface EffectsResult {
  written: number;
  /** Not sent yet, now in the persisted queue. */
  queued: number;
  /** Refused for good by the server (a 400, a 404 product): dropped. */
  failed: number;
  /** Not written because the product's memory is full (2000 entries): not retried. */
  capped: number;
  /** The error that ended the run early (429 / 403 / network ...), or null. */
  stopped: ApiError | null;
}

export type TemporaryResult =
  | { ok: true; written: number }
  | {
      ok: false;
      /** `snapshot`: the memory could not even be read, nothing was written. `write`: a write failed and the earlier ones were rolled back. */
      stage: 'snapshot' | 'write';
      error: unknown;
      /** Rollback requests that went through. */
      rolledBack: number;
      /** Rollback requests that could not be sent (they are queued and retried). */
      rollbackQueued: number;
    };

const chains = new WeakMap<ReportDocStore, Promise<unknown>>();

/** Runs `job` after every earlier job of this store finished (a failed job never blocks the next one). */
export function serialized<T>(store: ReportDocStore, job: () => Promise<T>): Promise<T> {
  const prev = chains.get(store) ?? Promise.resolve();
  const next = prev.then(job, job);
  chains.set(store, next.catch(() => undefined));
  return next;
}

/** The 2000-entry cap answers 429 `{error: "Memory limit reached"}`; the app's rate limiter answers 429 `{error: "Rate limit exceeded"}`. */
export function isMemoryCapError(e: unknown): boolean {
  if (!isApiError(e) || e.kind !== 'rateLimit') return false;
  const err = (e.body as { error?: unknown } | null | undefined)?.error;
  return typeof err === 'string' && /memory limit/i.test(err);
}

async function applyEffect(port: MemoryPort, productId: string, e: MemoryEffect): Promise<void> {
  if (e.op === 'write') {
    await port.write(productId, { subscription: e.subscription, title: e.title, reason: e.reason, source: e.source, ruleKey: e.ruleKey });
    return;
  }
  await port.remove(productId, { subscription: e.subscription, title: e.title, ruleKey: e.ruleKey, clearSiblings: e.clearSiblings, marker: e.marker });
}

/** Adds effects to the report's persisted queue (re-read inside the recipe: other writers of `ctx` are not clobbered). */
export function queueEffects(store: ReportDocStore, productId: string, effects: readonly MemoryEffect[]): void {
  if (effects.length === 0) return;
  store.getState().mutate((s) => ({ ctx: { ...s.ctx, pendingMemory: enqueuePending(s.ctx.pendingMemory, productId, effects) } }));
}

function unqueue(store: ReportDocStore, done: readonly PendingMemory[]): void {
  if (done.length === 0) return;
  store.getState().mutate((s) => {
    const next = dequeuePending(s.ctx.pendingMemory, done);
    return next.length === s.ctx.pendingMemory.length ? undefined : { ctx: { ...s.ctx, pendingMemory: next } };
  });
}

/** Drops from the queue the pending entry of every effect that is being written now (a fresh decision supersedes a stale queued one). */
function supersede(store: ReportDocStore, productId: string, effects: readonly MemoryEffect[]): void {
  const queue = store.getState().ctx.pendingMemory;
  if (queue.length === 0) return;
  const keys = new Set(effects.map((e) => pendingKey({ productId, subscription: e.subscription, title: e.title })));
  const stale = queue.filter((p) => keys.has(pendingKey(p)));
  unqueue(store, stale);
}

interface Settled {
  written: number;
  failed: number;
  capped: number;
  stopped: ApiError | null;
  /** Effects to queue: the one that raised the stop and everything never attempted. */
  unsent: MemoryEffect[];
}

async function sendAll(port: MemoryPort, productId: string, effects: readonly MemoryEffect[], options: RunOptions): Promise<Settled> {
  const res = await runThrottled(effects, (e) => applyEffect(port, productId, e), { gapMs: options.throttle?.gapMs ?? 0, ...(options.throttle?.sleep ? { sleep: options.throttle.sleep } : {}) });
  const stoppedItem = res.stopped ? res.failed.find((f) => f.error === res.stopped)?.item : undefined;
  const hardFailed = res.failed.filter((f) => f.error !== res.stopped).length;
  if (res.stopped && isMemoryCapError(res.stopped)) {
    return { written: res.done.length, failed: hardFailed, capped: (stoppedItem ? 1 : 0) + res.remaining.length, stopped: res.stopped, unsent: [] };
  }
  const unsent = [...(stoppedItem ? [stoppedItem] : []), ...res.remaining];
  return { written: res.done.length, failed: hardFailed, capped: 0, stopped: res.stopped, unsent };
}

/**
 * Permanent kinds: write `effects` through the throttled queue. Never throws for an `ApiError`; what cannot be sent is persisted
 * in `ctx.pendingMemory` of `store` and replayed later (`replayPending`).
 */
export function runEffects(store: ReportDocStore, port: MemoryPort, productId: string, effects: readonly MemoryEffect[], options: RunOptions = {}): Promise<EffectsResult> {
  if (effects.length === 0) return Promise.resolve({ written: 0, queued: 0, failed: 0, capped: 0, stopped: null });
  return serialized(store, async () => {
    supersede(store, productId, effects);
    const s = await sendAll(port, productId, effects, options);
    queueEffects(store, productId, s.unsent);
    return { written: s.written, queued: s.unsent.length, failed: s.failed, capped: s.capped, stopped: s.stopped };
  });
}

/** Temporary action: snapshot, write all, roll back on any failure (see the module comment). */
export function runTemporary(store: ReportDocStore, port: MemoryPort, productId: string, effects: readonly MemoryWriteEffect[], options: RunOptions = {}): Promise<TemporaryResult> {
  return serialized(store, async (): Promise<TemporaryResult> => {
    let list;
    try {
      list = await port.list(productId);
    } catch (error) {
      return { ok: false, stage: 'snapshot', error, rolledBack: 0, rollbackQueued: 0 };
    }
    const snapshot = snapshotOf(list, effects);
    const gapMs = options.throttle?.gapMs ?? 0;
    const wrote: MemoryWriteEffect[] = [];
    let failure: { error: unknown; item: MemoryWriteEffect } | null = null;
    for (let i = 0; i < effects.length; i += 1) {
      const e = effects[i] as MemoryWriteEffect;
      try {
        await applyEffect(port, productId, e);
        wrote.push(e);
      } catch (error) {
        failure = { error, item: e };
        break;
      }
      if (gapMs > 0 && i < effects.length - 1) await new Promise((r) => setTimeout(r, gapMs));
    }
    if (!failure) {
      supersede(store, productId, effects);
      return { ok: true, written: wrote.length };
    }
    // The request that failed without an answer (network / 5xx) may still have been applied: undo it too (a DELETE of a missing entry is harmless).
    const unknownOutcome = isApiError(failure.error) && (failure.error.kind === 'network' || failure.error.kind === 'server');
    const toUndo = unknownOutcome ? [...wrote, failure.item] : wrote;
    const rollback = rollbackEffects(toUndo, snapshot);
    const undone = await sendAll(port, productId, rollback, options);
    // A rollback that cannot be sent (the same 429 / outage) must not be lost: it is queued and retried, so nothing stays half-written.
    queueEffects(store, productId, undone.unsent);
    return { ok: false, stage: 'write', error: failure.error, rolledBack: undone.written, rollbackQueued: undone.unsent.length };
  });
}

export interface ReplayResult {
  /** Entries that were in the queue. */
  total: number;
  written: number;
  /** Still queued (the run stopped early). */
  left: number;
  /** Refused for good and dropped. */
  failed: number;
  stopped: ApiError | null;
}

/** Replays the persisted queue, oldest first. A refused-for-good or capped entry is dropped; the rest stays queued after a stop. */
export function replayPending(store: ReportDocStore, port: MemoryPort, options: RunOptions = {}): Promise<ReplayResult> {
  return serialized(store, async (): Promise<ReplayResult> => {
    const queue = store.getState().ctx.pendingMemory;
    if (queue.length === 0) return { total: 0, written: 0, left: 0, failed: 0, stopped: null };
    const gapMs = options.throttle?.gapMs ?? 0;
    const res = await runThrottled(queue, (p) => applyEffect(port, p.productId, p), { gapMs, ...(options.throttle?.sleep ? { sleep: options.throttle.sleep } : {}) });
    const stoppedItem = res.stopped ? res.failed.find((f) => f.error === res.stopped)?.item : undefined;
    const capped = res.stopped !== null && isMemoryCapError(res.stopped);
    const finished = [...res.done.map((d) => d.item), ...res.failed.filter((f) => f.error !== res.stopped).map((f) => f.item), ...(capped && stoppedItem ? [stoppedItem] : []), ...(capped ? res.remaining : [])];
    unqueue(store, finished);
    const left = store.getState().ctx.pendingMemory.length;
    return { total: queue.length, written: res.done.length, left, failed: res.failed.filter((f) => f.error !== res.stopped).length + (capped ? 1 + res.remaining.length : 0), stopped: res.stopped };
  });
}

/* ------------------------------------------------------------------ stale-memory strip (A57) */

/** A row of `ctx.unmatchedMemory.entries` as the strip shows it (entries matched nothing at scan time; a row may be collapsed over several pairs). */
export interface StaleEntry extends DropEntryLike {
  source?: string | null;
  reason?: string | null;
}

/** Reads one `ctx.unmatchedMemory.entries` item defensively (the list is `unknown[]` in the document). */
export function asStaleEntry(raw: unknown): StaleEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.title !== 'string' || !o.title) return null;
  const strs = (v: unknown): string[] | null => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : null);
  const pairs = Array.isArray(o.entries) ? o.entries.filter((p): p is { subscription: string; title: string } => !!p && typeof p === 'object' && typeof (p as Record<string, unknown>).subscription === 'string' && typeof (p as Record<string, unknown>).title === 'string') : null;
  return {
    subscription: typeof o.subscription === 'string' ? o.subscription : '',
    title: o.title,
    source: typeof o.source === 'string' ? o.source : null,
    reason: typeof o.reason === 'string' ? o.reason : null,
    ruleKey: typeof o.ruleKey === 'string' ? o.ruleKey : null,
    ...(strs(o.subscriptions)?.length ? { subscriptions: strs(o.subscriptions) } : {}),
    ...(pairs?.length ? { entries: pairs } : {}),
  };
}

export interface DropOutcome {
  /** Pairs the server could not delete (the row shrinks to them). */
  failed: number;
  total: number;
  error: unknown;
}

const sameRow = (a: DropEntryLike, b: DropEntryLike): boolean => norm(a.subscription) === norm(b.subscription) && norm(a.title) === norm(b.title);

/**
 * Drops a stale entry (legacy `dropMemoryEntry`): one `DELETE ...?reason=stale_dropped` per (subscription, title) pair the row covers,
 * then removes the row from `ctx.unmatchedMemory`; a partly failed drop shrinks the row to the pairs that are still there.
 * Resolves `null` when everything went through, else the outcome (the caller shows the error; nothing is queued: a stale drop is not a user decision to keep).
 */
export function dropStaleEntry(store: ReportDocStore, port: MemoryPort, productId: string, entry: StaleEntry): Promise<DropOutcome | null> {
  return serialized(store, async (): Promise<DropOutcome | null> => {
    const pairs = dropEntryPairs(entry);
    const results = await Promise.allSettled(
      pairs.map((p) => port.remove(productId, { subscription: p.subscription ?? '', title: p.title ?? '', ruleKey: entry.ruleKey ?? undefined, marker: 'stale_dropped' })),
    );
    const failedPairs = pairs.filter((_, i) => results[i]?.status === 'rejected');
    store.getState().mutate((s) => {
      const cur = s.ctx.unmatchedMemory;
      if (!cur) return undefined;
      const rows = cur.entries.map((raw) => ({ raw, row: asStaleEntry(raw) }));
      if (failedPairs.length === 0) return { ctx: { ...s.ctx, unmatchedMemory: { ...cur, entries: rows.filter((r) => !(r.row && sameRow(r.row, entry))).map((r) => r.raw) } } };
      if (failedPairs.length === pairs.length) return undefined;
      const left: StaleEntry = {
        ...entry,
        subscription: failedPairs.map((p) => p.subscription).join(', '),
        title: failedPairs[0]?.title ?? entry.title,
        subscriptions: failedPairs.map((p) => p.subscription ?? ''),
        entries: failedPairs.map((p) => ({ subscription: p.subscription, title: p.title })),
      };
      return { ctx: { ...s.ctx, unmatchedMemory: { ...cur, entries: rows.map((r) => (r.row && sameRow(r.row, entry) ? left : r.raw)) } } };
    });
    if (failedPairs.length === 0) return null;
    const firstFailure = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    return { failed: failedPairs.length, total: pairs.length, error: firstFailure?.reason };
  });
}

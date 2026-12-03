import type { DocFinding } from './doc';
import { memorySubscriptionsForRemove, memorySubscriptionsForSave, norm, type MemorySubscriptionSource } from './memoryMatch';

/**
 * Product Memory side effects of the report actions: the PURE planner (package D). No React, no fetch, no `api/` imports:
 * `planMemory(subject, action, ctx)` says WHICH calls the legacy app made for an action (findings.js `saveToProductMemory` /
 * `removeFromProductMemory`, the temporary-action handler 4269-4339, the delete flows 1036-1069) and what to tell the user;
 * the runner (`data/report/memorySync.ts`) performs them.
 *
 * The write table (phase3-wiring-spec.md section 2; backend kinds `excepted | acknowledged | temp_excepted | deleted`):
 *   exclude      -> `excepted` (with the reason), one entry per contributing subscription
 *   acknowledge  -> `acknowledged` (with the reason)
 *   temporary    -> `temp_excepted` (no reason), one entry per subscription, fallback to the plain `subscription` field;
 *                   it is TRANSACTIONAL: the runner snapshots the product's memory first and rolls back on any failure
 *   delete       -> `deleted` (reason = the finding's exception reason) UNLESS a filter rule already covers it (legacy
 *                   `removeFinding(f, false)`) and NEVER for "delete all" (legacy writes nothing there)
 *   restore      -> DELETE by `rule_key`; `clear_siblings` only for pipeline-scanned findings (`_pipelineScan === true`)
 * Every WRITE body carries `rule_key` when the finding has one.
 */

export type MemorySource = 'excepted' | 'deleted' | 'temp_excepted' | 'acknowledged';
export type DismissKind = 'exclude' | 'acknowledge' | 'temporary';

/** What the planner needs to know about a finding (a subset of the legacy finding's `_` fields). */
export interface MemorySubject {
  title: string;
  /** `_ruleKey`: `<queryType>|<rule id>`. */
  ruleKey?: string | undefined;
  /** `_sourceSubscriptions` (a merged pipeline finding lists every contributor). */
  sourceSubscriptions?: readonly string[] | undefined;
  /** `_sourceSubscription` (browser import, single-subscription pipeline finding). */
  sourceSubscription?: string | undefined;
  /** A plain `subscription` field: the temporary action falls back to it when no `_source*` exists (findings.js 4281). */
  subscription?: string | undefined;
  /** `_pipelineScan === true`. */
  pipelineScan?: boolean | undefined;
}

/** The dismissal state of a finding as the planner sees it (`kind: null` = active). */
export interface DismissState {
  kind: DismissKind | null;
  reason: string;
}

export type MemoryAction =
  | { type: 'dismiss'; kind: DismissKind; reason: string }
  | { type: 'restore' }
  | {
      type: 'delete';
      /** The finding's exception reason at deletion time (legacy sends it with the `deleted` entry). */
      reason: string;
      /** A filter rule already keeps the finding out of future imports: no `deleted` entry. */
      ruleCovered?: boolean;
      /** "Delete all": legacy writes no memory at all. */
      all?: boolean;
    };

export interface MemoryWriteEffect {
  op: 'write';
  subscription: string;
  title: string;
  reason: string;
  source: MemorySource;
  ruleKey?: string;
}
export interface MemoryRemoveEffect {
  op: 'remove';
  subscription: string;
  title: string;
  ruleKey?: string;
  clearSiblings?: true;
  /** `?reason=stale_dropped` (the stale-entry strip). */
  marker?: 'stale_dropped';
}
export type MemoryEffect = MemoryWriteEffect | MemoryRemoveEffect;

/** An effect that could not be written yet (429 / 403 / network): persisted in `ctx.pendingMemory`, replayed idempotently. */
export type PendingMemory = MemoryEffect & { productId: string };

/** What the user is told about the memory side of an action (the copy lives in `memoryEffects.ts`). */
export type MemoryPlanNote =
  | { kind: 'saved'; count: number }
  | { kind: 'noProduct' }
  | { kind: 'noSubscription' }
  | { kind: 'ruleCovered' }
  | { kind: 'removed' };

export interface MemoryPlan {
  effects: MemoryEffect[];
  note: MemoryPlanNote | null;
  /** Temporary action: snapshot first, roll back on ANY failure, apply nothing locally on failure. */
  transactional: boolean;
}

export interface MemoryPlanContext {
  /** A product is selected (legacy `ProductsPanel.selectedProduct`). */
  hasProduct: boolean;
}

export const SOURCE_OF_KIND: Record<DismissKind, MemorySource> = { exclude: 'excepted', acknowledge: 'acknowledged', temporary: 'temp_excepted' };

const NONE: MemoryPlan = { effects: [], note: null, transactional: false };

const subjectSource = (s: MemorySubject): MemorySubscriptionSource => ({ _sourceSubscriptions: s.sourceSubscriptions, _sourceSubscription: s.sourceSubscription });

/** Subscriptions a WRITE goes to (legacy `memorySubscriptionsForSave`). */
export function writeSubscriptions(s: MemorySubject): string[] {
  return memorySubscriptionsForSave(subjectSource(s));
}

/** Subscriptions a REMOVE goes to (legacy `memorySubscriptionsForRemove`: the save list plus the single `_sourceSubscription`). */
export function removeSubscriptions(s: MemorySubject): string[] {
  return memorySubscriptionsForRemove(subjectSource(s));
}

const writeEffect = (s: MemorySubject, subscription: string, source: MemorySource, reason: string): MemoryWriteEffect => ({
  op: 'write',
  subscription,
  title: s.title,
  reason,
  source,
  ...(s.ruleKey ? { ruleKey: s.ruleKey } : {}),
});

/** The plan of one action on one finding. Pure. */
export function planMemory(subject: MemorySubject, action: MemoryAction, ctx: MemoryPlanContext): MemoryPlan {
  // Legacy `saveToProductMemory` / `removeFromProductMemory` return silently for a finding without a title.
  if (!subject.title) return NONE;
  switch (action.type) {
    case 'delete': {
      // "Delete all" writes nothing in legacy (findings.js 2565-2577): no effect and no claim.
      if (action.all) return NONE;
      if (action.ruleCovered) return { effects: [], note: { kind: 'ruleCovered' }, transactional: false };
      return planWrite(subject, 'deleted', action.reason, ctx, false);
    }
    case 'dismiss': {
      if (action.kind === 'temporary') {
        const subs = writeSubscriptions(subject);
        const fallback = subs.length === 0 && subject.subscription ? [subject.subscription] : subs;
        return planWrite(subject, 'temp_excepted', '', ctx, true, fallback);
      }
      return planWrite(subject, SOURCE_OF_KIND[action.kind], action.reason, ctx, false);
    }
    case 'restore': {
      if (!ctx.hasProduct) return { effects: [], note: { kind: 'noProduct' }, transactional: false };
      const subs = removeSubscriptions(subject);
      if (subs.length === 0) return NONE;
      const effects: MemoryRemoveEffect[] = subs.map((subscription) => ({
        op: 'remove',
        subscription,
        title: subject.title,
        ...(subject.ruleKey ? { ruleKey: subject.ruleKey } : {}),
        ...(subject.pipelineScan === true ? { clearSiblings: true as const } : {}),
      }));
      return { effects, note: { kind: 'removed' }, transactional: false };
    }
  }
}

function planWrite(subject: MemorySubject, source: MemorySource, reason: string, ctx: MemoryPlanContext, transactional: boolean, subsOverride?: string[]): MemoryPlan {
  if (!ctx.hasProduct) return { effects: [], note: { kind: 'noProduct' }, transactional: false };
  const subs = subsOverride ?? writeSubscriptions(subject);
  if (subs.length === 0) return { effects: [], note: { kind: 'noSubscription' }, transactional: false };
  return { effects: subs.map((sub) => writeEffect(subject, sub, source, reason)), note: { kind: 'saved', count: subs.length }, transactional };
}

/**
 * The action that puts Product Memory back to `before` after `done` was applied (the toast's Undo): restore <-> dismiss.
 * `null` = there is nothing to undo in memory (the original action wrote nothing).
 */
export function inverseAction(done: MemoryAction, before: DismissState): MemoryAction | null {
  if (done.type === 'delete' && (done.all || done.ruleCovered)) return null;
  if (done.type === 'restore' && before.kind === null) return null;
  if (before.kind === null) return { type: 'restore' };
  // The finding was dismissed before: its memory entry (overwritten by `deleted` or by another kind) is written back.
  if (done.type === 'dismiss' && done.kind === before.kind) return null;
  return { type: 'dismiss', kind: before.kind, reason: before.reason };
}

/** The plan that undoes `done` (see `inverseAction`). */
export function planInverse(subject: MemorySubject, done: MemoryAction, before: DismissState, ctx: MemoryPlanContext): MemoryPlan {
  const inverse = inverseAction(done, before);
  return inverse ? planMemory(subject, inverse, ctx) : NONE;
}

/** The `MemorySubject` of a document finding (reads the legacy `_` fields; the plain `subscription` fallback lives in `extra`). */
export function subjectFromDoc(f: Pick<DocFinding, 'title' | '_ruleKey' | '_sourceSubscription' | '_sourceSubscriptions' | '_pipelineScan' | 'extra'>): MemorySubject {
  const sub = f.extra?.subscription;
  return {
    title: f.title,
    ...(f._ruleKey ? { ruleKey: f._ruleKey } : {}),
    ...(f._sourceSubscriptions ? { sourceSubscriptions: f._sourceSubscriptions } : {}),
    ...(f._sourceSubscription ? { sourceSubscription: f._sourceSubscription } : {}),
    ...(typeof sub === 'string' && sub ? { subscription: sub } : {}),
    ...(f._pipelineScan === true ? { pipelineScan: true } : {}),
  };
}

/* ------------------------------------------------------------------ the pending queue (persisted in ctx.pendingMemory) */

/** One entry per (product, subscription, title): a later effect for the same entry supersedes the earlier one (an upsert / delete pair never both survive). */
export const pendingKey = (p: Pick<PendingMemory, 'productId' | 'subscription' | 'title'>): string => `${p.productId}\u0000${norm(p.subscription)}\u0000${norm(p.title)}`;

/** Appends `effects` to the queue (idempotent: re-adding replaces, order = last write wins). */
export function enqueuePending(queue: readonly PendingMemory[], productId: string, effects: readonly MemoryEffect[]): PendingMemory[] {
  const next = new Map<string, PendingMemory>(queue.map((p) => [pendingKey(p), p]));
  for (const e of effects) {
    const item: PendingMemory = { ...e, productId };
    const key = pendingKey(item);
    next.delete(key);
    next.set(key, item);
  }
  return [...next.values()];
}

/** The queue without `done` (matched by key, so a replacement queued meanwhile is kept when it differs). */
export function dequeuePending(queue: readonly PendingMemory[], done: readonly PendingMemory[]): PendingMemory[] {
  const gone = new Set(done.map((p) => JSON.stringify(p)));
  return queue.filter((p) => !gone.has(JSON.stringify(p)));
}

const SOURCES: readonly string[] = ['excepted', 'deleted', 'temp_excepted', 'acknowledged'];

/** Reads a persisted queue defensively (anything malformed is dropped, the cap mirrors the server's 2000 entries). */
export function sanitizePending(raw: unknown): PendingMemory[] {
  if (!Array.isArray(raw)) return [];
  const out: PendingMemory[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    if (typeof o.productId !== 'string' || !o.productId || typeof o.subscription !== 'string' || typeof o.title !== 'string' || !o.title) continue;
    const ruleKey = typeof o.ruleKey === 'string' && o.ruleKey ? { ruleKey: o.ruleKey } : {};
    if (o.op === 'write' && typeof o.source === 'string' && SOURCES.includes(o.source)) {
      out.push({ op: 'write', productId: o.productId, subscription: o.subscription, title: o.title, reason: typeof o.reason === 'string' ? o.reason : '', source: o.source as MemorySource, ...ruleKey });
    } else if (o.op === 'remove') {
      out.push({
        op: 'remove',
        productId: o.productId,
        subscription: o.subscription,
        title: o.title,
        ...ruleKey,
        ...(o.clearSiblings === true ? { clearSiblings: true as const } : {}),
        ...(o.marker === 'stale_dropped' ? { marker: 'stale_dropped' as const } : {}),
      });
    }
    if (out.length >= 2000) break;
  }
  return out;
}

/* ------------------------------------------------------------------ temporary-action rollback (pure part) */

/** The pre-existing entry of one (subscription, title), as the rollback needs it. */
export interface MemorySnapshotEntry {
  source: string;
  reason: string;
  ruleKey: string | null;
}

/** The entries that already existed for the effects' (subscription x title) pairs (legacy `snapshotMemoryEntries`): key = the effect's own subscription string. */
export function snapshotOf(list: ReadonlyArray<{ subscription: string; title: string; source: string; reason: string; ruleKey: string | null }>, effects: readonly MemoryWriteEffect[]): Map<string, MemorySnapshotEntry> {
  const snap = new Map<string, MemorySnapshotEntry>();
  for (const e of list) {
    for (const eff of effects) {
      if (e.subscription === norm(eff.subscription) && e.title === norm(eff.title)) snap.set(eff.subscription, { source: e.source, reason: e.reason, ruleKey: e.ruleKey });
    }
  }
  return snap;
}

/**
 * The effects that undo the writes of a failed temporary action (legacy `rollbackMemoryWrites`): re-POST what existed
 * (source, reason, rule key) or DELETE what did not (title + subscription only: no rule key, no siblings, so nothing else is swept).
 */
export function rollbackEffects(wrote: readonly MemoryWriteEffect[], snapshot: ReadonlyMap<string, MemorySnapshotEntry>): MemoryEffect[] {
  return wrote.map((w): MemoryEffect => {
    const prev = snapshot.get(w.subscription);
    if (prev) return { op: 'write', subscription: w.subscription, title: w.title, reason: prev.reason || '', source: prev.source as MemorySource, ...(prev.ruleKey ? { ruleKey: prev.ruleKey } : {}) };
    return { op: 'remove', subscription: w.subscription, title: w.title };
  });
}

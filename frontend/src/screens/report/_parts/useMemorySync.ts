import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDataMode } from '../../../api/dataMode';
import { messageKeyOf } from '../../../api/errorMessages';
import { ApiError, isApiError } from '../../../api/errors';
import { useApiClient } from '../../../api/queryClient';
import { invalidate, qk } from '../../../api/queryKeys';
import { replayPending, runEffects, runTemporary, type EffectsResult, type ReplayResult, type TemporaryResult } from '../../../data/report/memorySync';
import { useReportPorts, type MemoryPort } from '../../../data/report/ports';
import { findingIndex, useReportDoc, useReportDocStore } from '../../../data/report/hooks';
import { useI18n } from '../../../i18n';
import { toast } from '../../../kit/overlays';
import {
  planInverse,
  planMemory,
  subjectFromDoc,
  type DismissState,
  type MemoryAction,
  type MemoryEffect,
  type MemoryPlan,
  type MemoryPlanContext,
  type MemorySubject,
  type MemoryWriteEffect,
  type PendingMemory,
} from '../../../lib/report/memorySync';
import { memorySubscriptions, type MemoryNote } from './memoryEffects';
import type { MockFlags } from './mockFlags';
import type { WorkFinding } from './model';

/**
 * Package D: what the Findings actions need to keep Product Memory in step (planner -> runner -> user feedback), in both data modes.
 *  - LIVE: the product is `ctx.productId` of the working report; effects go through the live `MemoryPort`; what cannot be sent is
 *    queued in `ctx.pendingMemory` and replayed (auto-resume + "retry" button).
 *  - MOCK: the product comes from `?product=none`; the port is the mock one (accepts and forgets); `?memory=fail` makes it fail
 *    like a server error so the temporary-action rollback copy can be seen.
 * Nothing here reads the document for anything but the memory attributes of a finding (`_ruleKey`, `_sourceSubscriptions`, ...),
 * which the workspace row (`WorkFinding`) does not carry.
 */

/** Pause before the first automatic retry after a failure and between the next ones: the app's limiter window is 60 s. */
export const PENDING_FIRST_RETRY_MS = 1500;
export const PENDING_RETRY_MS = 65_000;
const MOCK_PRODUCT = 'mock-product';

const FAILING_PORT: MemoryPort = {
  write: () => Promise.reject(new ApiError({ status: 500, kind: 'server', message: 'HTTP 500' })),
  // The rollback of a failed temporary action works (the demo shows the rollback copy, not a stuck queue).
  remove: () => Promise.resolve(),
  list: () => Promise.resolve([]),
};

const KIND_OF_STATE = { excluded: 'exclude', acknowledged: 'acknowledge', temporary: 'temporary' } as const;

/** The dismissal state of a workspace row, as the planner sees it. */
export function dismissStateOf(f: Pick<WorkFinding, 'state' | 'exception'>): DismissState {
  return f.state === 'normal' ? { kind: null, reason: '' } : { kind: KIND_OF_STATE[f.state], reason: f.exception?.reason ?? '' };
}

export interface MemorySync {
  live: boolean;
  /** The product the writes go to (`null` = none selected: nothing can be remembered). */
  productId: string | null;
  planCtx: MemoryPlanContext;
  subjectOf: (f: WorkFinding) => MemorySubject;
  /** What `action` on `f` does to Product Memory (pure; the finding may be in any state). */
  plan: (f: WorkFinding, action: MemoryAction) => MemoryPlan;
  /** What undoes `done` on `f`, given the state `f` had BEFORE `done`. */
  planUndo: (f: WorkFinding, done: MemoryAction, before: DismissState) => MemoryPlan;
  /** Permanent kinds: write after the action was applied locally. Tells the user what could not be sent. */
  send: (plan: MemoryPlan | readonly MemoryEffect[], opts?: { productId?: string }) => Promise<EffectsResult | null>;
  /** Temporary action: the transaction. The caller applies the action locally ONLY when this resolves `ok`. */
  sendTemporary: (plan: MemoryPlan) => Promise<TemporaryResult>;
  /** The text for `{error}` of the failure toasts. */
  describeError: (e: unknown) => string;
  /**
   * The form save (any path that changes a finding's dismissal state outside the dismiss actions): sends what the change implies
   * (a dismissal writes, un-dismissing removes, switching kind or editing the reason of an exclusion rewrites the entry) and returns
   * the note for the toast, or null when nothing changed. Call it BEFORE the row is replaced: the previous row's memory attributes
   * (`_ruleKey`, `_sourceSubscriptions`) are read from the document by id. The temporary kind goes through the permanent runner here
   * (the form has already been applied): a failure is queued and retried, never rolled back.
   */
  transition: (prev: WorkFinding | null, next: WorkFinding) => MemoryNote | null;
  /** The product and role RIGHT NOW (an Undo toast outlives the render that made it: it must not trust a captured `productId`). */
  now: () => { productId: string | null; canWrite: boolean };
}

function useMemoryPort(flags: Pick<MockFlags, 'memoryFails'>, live: boolean): MemoryPort {
  const ports = useReportPorts();
  return !live && flags.memoryFails ? FAILING_PORT : ports.memory;
}

export function useMemorySync(flags: Pick<MockFlags, 'hasProduct' | 'memoryFails'>, canWrite: boolean): MemorySync {
  const { t, tp } = useI18n();
  const live = useDataMode() === 'live';
  const store = useReportDocStore();
  const qc = useApiClient();
  const port = useMemoryPort(flags, live);
  const ctxProduct = useReportDoc((s) => s.ctx.productId);
  const productId = live ? ctxProduct : flags.hasProduct ? MOCK_PRODUCT : null;
  const planCtx = useMemo<MemoryPlanContext>(() => ({ hasProduct: productId !== null }), [productId]);
  const latest = useRef({ productId, canWrite });
  useEffect(() => {
    latest.current = { productId, canWrite };
  }, [productId, canWrite]);
  const now = useCallback(() => latest.current, []);

  const subjectOf = useCallback(
    (f: WorkFinding): MemorySubject => {
      if (live) {
        const doc = findingIndex(store.getState().findings).get(f.id);
        return doc ? subjectFromDoc(doc) : { title: f.title };
      }
      return { title: f.title, sourceSubscriptions: memorySubscriptions(f) };
    },
    [live, store],
  );

  const plan = useCallback((f: WorkFinding, action: MemoryAction): MemoryPlan => planMemory(subjectOf(f), action, planCtx), [subjectOf, planCtx]);
  const planUndo = useCallback((f: WorkFinding, done: MemoryAction, before: DismissState): MemoryPlan => planInverse(subjectOf(f), done, before, planCtx), [subjectOf, planCtx]);

  const describeError = useCallback((e: unknown): string => (live ? t(messageKeyOf(e)) : isApiError(e) ? `HTTP ${e.status}` : t(messageKeyOf(e))), [live, t]);

  const afterWrites = useCallback(
    (pid: string) => {
      if (!live) return;
      void invalidate.memoryChanged(qc, pid);
      void qc.invalidateQueries({ queryKey: qk.auditAll });
    },
    [live, qc],
  );

  const send = useCallback<MemorySync['send']>(
    async (planOrEffects, opts = {}) => {
      const effects = Array.isArray(planOrEffects) ? (planOrEffects as readonly MemoryEffect[]) : (planOrEffects as MemoryPlan).effects;
      const pid = opts.productId ?? latest.current.productId;
      if (effects.length === 0) return null;
      if (!pid || !latest.current.canWrite) return null;
      const res = await runEffects(store, port, pid, effects);
      if (res.written > 0 || res.queued > 0) afterWrites(pid);
      if (res.queued > 0) {
        toast.warning(tp('scr.report-live-d.toast.queued', res.queued), { id: 'memory-queued', ...(res.stopped ? { description: describeError(res.stopped) } : {}) });
      }
      if (res.failed > 0) toast.error(tp('scr.report-live-d.toast.refused', res.failed));
      if (res.capped > 0) toast.error(tp('scr.report-live-d.toast.capped', res.capped));
      return res;
    },
    [store, port, afterWrites, tp, describeError],
  );

  const sendTemporary = useCallback<MemorySync['sendTemporary']>(
    async (planned) => {
      const effects = planned.effects.filter((e): e is MemoryWriteEffect => e.op === 'write');
      const pid = latest.current.productId;
      if (!pid || effects.length === 0) return { ok: true, written: 0 };
      const res = await runTemporary(store, port, pid, effects);
      afterWrites(pid);
      if (!res.ok && res.rollbackQueued > 0) toast.warning(tp('scr.report-live-d.toast.rollbackQueued', res.rollbackQueued), { id: 'memory-queued' });
      return res;
    },
    [store, port, afterWrites, tp],
  );

  const transition = useCallback<MemorySync['transition']>(
    (prev, next) => {
      const before = prev ? dismissStateOf(prev) : { kind: null, reason: '' };
      const after = dismissStateOf(next);
      if (before.kind === after.kind && (before.kind === null || before.kind === 'temporary' || before.reason === after.reason)) return null;
      const planned = after.kind === null ? plan(prev ?? next, { type: 'restore' }) : plan(next, { type: 'dismiss', kind: after.kind, reason: after.reason });
      void send(planned);
      return planned.note;
    },
    [plan, send],
  );

  return { live, productId, planCtx, subjectOf, plan, planUndo, send, sendTemporary, transition, describeError, now };
}

/* ------------------------------------------------------------------ the pending queue (banner + auto-resume) */
export interface PendingMemoryState {
  pending: PendingMemory[];
  retrying: boolean;
  retry: () => Promise<ReplayResult | null>;
}

/**
 * The persisted queue of memory writes that could not be sent, and the way to send them again. `autoResume` also replays it by
 * itself: shortly after the screen opens (a queue left by an earlier session), then every 65 s while it stays non-empty (the app's
 * rate window), and never again after a 403 (the user must act). Live mode only: the mock port never fails for real.
 */
export function usePendingMemory(canWrite: boolean, autoResume = false): PendingMemoryState {
  const { t, tp } = useI18n();
  const live = useDataMode() === 'live';
  const store = useReportDocStore();
  const ports = useReportPorts();
  const qc = useApiClient();
  const pending = useReportDoc((s) => s.ctx.pendingMemory);
  const [retrying, setRetrying] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const busy = useRef(false);
  const forbidden = useRef(false);
  /** The queue was left by an earlier session: retry soon. A queue that appeared in THIS session just failed: wait out the limiter window. */
  const first = useRef(pending.length > 0);

  const retry = useCallback(async (): Promise<ReplayResult | null> => {
    if (!live || !canWrite || busy.current) return null;
    busy.current = true;
    setRetrying(true);
    try {
      const res = await replayPending(store, ports.memory);
      for (const pid of new Set(store.getState().ctx.pendingMemory.map((p) => p.productId))) void invalidate.memoryChanged(qc, pid);
      if (res.written > 0) void qc.invalidateQueries({ queryKey: qk.auditAll });
      forbidden.current = res.stopped?.kind === 'forbidden';
      if (res.total > 0 && res.left === 0) toast.success(t('scr.report-live-d.pending.done'), { id: 'memory-queued' });
      else if (res.stopped) toast.warning(tp('scr.report-live-d.pending.stillFailing', res.left, { reason: t(messageKeyOf(res.stopped)) }), { id: 'memory-queued' });
      return res;
    } finally {
      busy.current = false;
      first.current = false;
      setRetrying(false);
      setAttempt((a) => a + 1);
    }
  }, [live, canWrite, store, ports.memory, qc, t, tp]);

  const has = pending.length > 0;
  useEffect(() => {
    if (!autoResume || !live || !canWrite || !has || forbidden.current) return;
    const id = window.setTimeout(() => void retry(), first.current ? PENDING_FIRST_RETRY_MS : PENDING_RETRY_MS);
    return () => window.clearTimeout(id);
  }, [autoResume, live, canWrite, has, attempt, retry]);

  return { pending, retrying, retry };
}

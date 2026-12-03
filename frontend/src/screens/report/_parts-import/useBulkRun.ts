import { useCallback, useEffect, useRef, useState } from 'react';
import type { WizScopeInput } from '../../../api/domain';
import { wizIssue } from '../../../api/serverErrors';
import type { WizActions } from '../../../data/wiz';
import { itemsOf } from '../../../lib/wiz/rowView';
import type { WizItem, WizQueryTypeId, WizResolvedSubscription } from '../../../lib/wiz/types';

/**
 * THE BULK RUNNER (Phase 6, S2): one `bulkSingle` call per selected query type, strictly one after the other (legacy: 11 stages, one `bulk-fetch-single` each).
 *
 *  - progress per stage (`cursor`, `stageOf`); the screen announces it in a live region;
 *  - CANCEL (`cancel()`): the request in flight is aborted, the types that finished are KEPT, the rest are `notRun`;
 *  - a failed stage (502 / 500 / 400 ...) goes into `errors` and the run CONTINUES (legacy `errors` map); `retry(types)` runs just those and merges;
 *  - a 429 (the app's own limiter) PAUSES: the shared `mutateBudget` saturates, the next call waits a full window (`onWait` -> `waitUntil`, the screen shows a countdown)
 *    and the same stage is asked again; after 2 such pauses on one stage the run stops;
 *  - 501 (not configured), 403 and a network failure abort the WHOLE run (the next stage would fail the same way); what finished is kept;
 *  - the subscription is mandatory: without one `start` refuses before any call.
 *
 * The stale-memory guard (`failedTypes`) counts a failed AND a never-run type as failed: absence of their findings proves nothing.
 */

export type BulkPhase = 'idle' | 'running' | 'done';
export type StageState = 'queued' | 'running' | 'done' | 'failed';

export interface BulkRunState {
  phase: BulkPhase;
  /** The types of the current run (a retry lists only the retried ones), in run order. */
  queue: readonly WizQueryTypeId[];
  /** Index (into `queue`) of the stage being fetched. */
  cursor: number;
  /** RAW items per finished type, kept across retries. */
  results: ReadonlyMap<WizQueryTypeId, readonly WizItem[]>;
  /** The failure of each failed type (an `ApiError`). */
  errors: ReadonlyMap<WizQueryTypeId, unknown>;
  /** Types never attempted: the run was cancelled or stopped before them. */
  notRun: readonly WizQueryTypeId[];
  /** What the server resolved the subscription text to (union over the stages); null before any answer. */
  resolved: WizResolvedSubscription | null;
  /** How the run ended early: the user cancelled, or a failure that would repeat for every stage (`error`). */
  stopped: { kind: 'cancelled' } | { kind: 'error'; error: unknown } | null;
  /** Epoch ms until which the run is paused for the request limit (0 = not waiting). */
  waitUntil: number;
}

export const EMPTY_BULK_RUN: BulkRunState = { phase: 'idle', queue: [], cursor: 0, results: new Map(), errors: new Map(), notRun: [], resolved: null, stopped: null, waitUntil: 0 };

/** The types whose answer is missing: failed ones and never-run ones (the stale-guard list). */
export const failedTypesOf = (s: Pick<BulkRunState, 'errors' | 'notRun'>): WizQueryTypeId[] => [...new Set([...s.errors.keys(), ...s.notRun])];

export function stageOf(s: BulkRunState, id: WizQueryTypeId, index: number): StageState {
  if (s.errors.has(id)) return 'failed';
  if (s.results.has(id) && (s.phase === 'done' || index < s.cursor)) return 'done';
  if (s.phase === 'running' && index === s.cursor) return 'running';
  return 'queued';
}

const MAX_RATE_PAUSES = 2;
const STOPS_THE_RUN: ReadonlySet<string> = new Set(['notConfigured', 'forbidden', 'network']);

function unionOf(a: WizResolvedSubscription | null, b: WizResolvedSubscription): WizResolvedSubscription | null {
  const merged = (x: readonly string[] | undefined, y: readonly string[]): string[] => [...new Set([...(x ?? []), ...y])];
  const out = { ids: merged(a?.ids, b.ids), externalIds: merged(a?.externalIds, b.externalIds), names: merged(a?.names, b.names) };
  return out.ids.length + out.externalIds.length + out.names.length === 0 ? a : out;
}

export interface BulkRun {
  state: BulkRunState;
  /** Runs `types` for the subscription. `keep`: a retry, the earlier results and errors stay. Returns false (and calls nothing) when there is no subscription. */
  start: (types: readonly WizQueryTypeId[], scope: WizScopeInput | null, opts?: { keep?: boolean }) => boolean;
  cancel: () => void;
  /** Back to the setup screen: forgets results and errors. */
  reset: () => void;
}

export function useBulkRun(actions: WizActions, initial: BulkRunState = EMPTY_BULK_RUN): BulkRun {
  const [state, setState] = useState<BulkRunState>(initial);
  const latest = useRef(state);
  useEffect(() => {
    latest.current = state;
  });
  const controller = useRef<AbortController | null>(null);
  const alive = useRef(true);
  const actionsRef = useRef(actions);
  useEffect(() => {
    actionsRef.current = actions;
  });
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      controller.current?.abort();
    };
  }, []);

  const start = useCallback<BulkRun['start']>((types, scope, opts = {}) => {
    if (!scope || scope.subscription.trim() === '' || types.length === 0) return false;
    controller.current?.abort();
    const ctl = new AbortController();
    controller.current = ctl;
    const prev = latest.current;
    const results = new Map(opts.keep ? prev.results : []);
    const errors = new Map(opts.keep ? prev.errors : []);
    let resolved = opts.keep ? prev.resolved : null;
    let notRun: WizQueryTypeId[] = opts.keep ? prev.notRun.filter((id) => !types.includes(id)) : [];
    let stopped: BulkRunState['stopped'] = null;
    let waitUntil = 0;
    const publish = (cursor: number, phase: BulkPhase): void => {
      if (!alive.current || controller.current !== ctl) return;
      setState({ phase, queue: types, cursor, results: new Map(results), errors: new Map(errors), notRun: [...notRun], resolved, stopped, waitUntil });
    };
    for (const id of types) {
      results.delete(id);
      errors.delete(id);
    }
    publish(0, 'running');

    void (async () => {
      stages: for (let i = 0; i < types.length; i += 1) {
        const id = types[i] as WizQueryTypeId;
        if (ctl.signal.aborted) {
          notRun = [...notRun, ...types.slice(i)];
          stopped = { kind: 'cancelled' };
          break;
        }
        waitUntil = 0;
        publish(i, 'running');
        let pauses = 0;
        for (;;) {
          try {
            const answer = await actionsRef.current.bulkSingle(
              { queryType: id, scope },
              {
                signal: ctl.signal,
                onWait: (ms) => {
                  waitUntil = Date.now() + ms;
                  publish(i, 'running');
                },
              },
            );
            if (ctl.signal.aborted) {
              notRun = [...notRun, ...types.slice(i)];
              stopped = { kind: 'cancelled' };
              break stages;
            }
            results.set(id, itemsOf(id, answer.nodes));
            resolved = unionOf(resolved, answer.resolved);
            break;
          } catch (e) {
            if (ctl.signal.aborted || wizIssue(e) === 'aborted') {
              notRun = [...notRun, ...types.slice(i)];
              stopped = { kind: 'cancelled' };
              break stages;
            }
            const issue = wizIssue(e);
            if (issue === 'rateLimit' && pauses < MAX_RATE_PAUSES) {
              pauses += 1; // the budget is saturated: the next call waits a full window (onWait shows it), then this stage is asked again
              continue;
            }
            errors.set(id, e);
            if (issue === 'rateLimit' || STOPS_THE_RUN.has(issue)) {
              notRun = [...notRun, ...types.slice(i + 1)];
              stopped = { kind: 'error', error: e };
              break stages;
            }
            break; // a failure of this type alone: the run goes on
          }
        }
      }
      waitUntil = 0;
      publish(types.length, 'done');
      if (controller.current === ctl) controller.current = null;
    })();
    return true;
  }, []);

  const cancel = useCallback(() => controller.current?.abort(), []);
  const reset = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
    setState(EMPTY_BULK_RUN);
  }, []);

  return { state, start, cancel, reset };
}

import { ApiError } from '../../../api/errors';
import type { WizActions } from '../../../data/wiz';
import type { WizQueryTypeId } from '../../../lib/wiz/types';

/**
 * MOCK-ONLY design / test hooks of the Wiz import page that depend on the URL (so they cannot live in the mock source, which is a module constant):
 *  - `?fetch=error`: the FIRST filtered query and the FIRST by-id lookup fail like a Wiz 502, the retry works (what the old fake screens did with an attempt counter);
 *  - `?bulk=partial|fail`: the bulk stage of some types fails (502) the FIRST time it is fetched, a retry works. `partial` = vulnerability, inventory and data findings,
 *    `fail` = every type. (A bulk run that has none of the `partial` types fails nothing: the hook cannot see the chosen set, only single calls.)
 *  - `?wiz=` (connection states) lives in `connection.ts`.
 * A mock bulk stage also takes a short moment (`MOCK_STAGE_MS`), so the running view (progress, cancel) can be seen the way a real call shows it.
 * Never applied in live mode.
 */
export const MOCK_STAGE_MS = 220;
const PARTIAL_FAILS: readonly WizQueryTypeId[] = ['vulnerabilityFindings', 'inventoryFindings', 'dataFindingsV2'];

const upstream = (): ApiError => new ApiError({ status: 502, kind: 'server', message: 'Wizi API error: 503' });

const pause = (ms: number, signal: AbortSignal | undefined): Promise<void> =>
  new Promise((resolve, reject) => {
    const abort = () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
    if (signal?.aborted) return abort();
    const id = window.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(id);
      abort();
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });

export interface MockOutcomeHooks {
  fetch: string | null;
  bulk: string | null;
}

export function withMockOutcomes(actions: WizActions, hooks: MockOutcomeHooks): WizActions {
  const calls = { issues: 0, findById: 0 };
  const failedOnce = new Set<WizQueryTypeId>();
  return {
    ...actions,
    issues: (input, opts) => {
      calls.issues += 1;
      return hooks.fetch === 'error' && calls.issues === 1 ? Promise.reject(upstream()) : actions.issues(input, opts);
    },
    findById: (input, opts) => {
      calls.findById += 1;
      return hooks.fetch === 'error' && calls.findById === 1 ? Promise.reject(upstream()) : actions.findById(input, opts);
    },
    bulkSingle: async (input, opts) => {
      await pause(MOCK_STAGE_MS, opts?.signal);
      const type = input.queryType;
      const failing = hooks.bulk === 'fail' || (hooks.bulk === 'partial' && PARTIAL_FAILS.includes(type));
      if (failing && !failedOnce.has(type)) {
        failedOnce.add(type);
        throw upstream();
      }
      return actions.bulkSingle(input, opts);
    },
  };
}

import { ApiError } from '../../../api/errors';
import type { WizActions } from '../../../data/wiz';

/**
 * MOCK-ONLY design / test hooks of the Wiz import page that depend on the URL (so they cannot live in the mock source, which is a module constant):
 *  - `?fetch=error`: the FIRST filtered query and the FIRST by-id lookup fail like a Wiz 502, the retry works (what the old fake screens did with an attempt counter);
 *  - `?wiz=` (connection states) lives in `connection.ts`;
 *  - `?bulk=partial|fail` belongs to the bulk screen (package S2 adds it here, wrapping `bulkSingle`).
 * Never applied in live mode.
 */
export function withMockOutcomes(actions: WizActions, fetchHook: string | null): WizActions {
  if (fetchHook !== 'error') return actions;
  const calls = { issues: 0, findById: 0 };
  const upstream = (): ApiError => new ApiError({ status: 502, kind: 'server', message: 'Wizi API error: 503' });
  return {
    ...actions,
    issues: (input, opts) => {
      calls.issues += 1;
      return calls.issues === 1 ? Promise.reject(upstream()) : actions.issues(input, opts);
    },
    findById: (input, opts) => {
      calls.findById += 1;
      return calls.findById === 1 ? Promise.reject(upstream()) : actions.findById(input, opts);
    },
  };
}

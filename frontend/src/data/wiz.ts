import { useMemo } from 'react';
import { adaptWizBulkSingle, adaptWizFindById, adaptWizIgnore, adaptWizIssues, adaptWizStatus, adaptWizSubscriptions, wizBulkSingleRequest, wizFindByIdRequest, wizIgnoreRequest, wizIssuesRequest } from '../api/adapters';
import { pickByMode, useDataMode } from '../api/dataMode';
import type { WizAccount, WizBulkSingleInput, WizBulkSingleResult, WizFindByIdInput, WizFindByIdResult, WizIgnoreInput, WizIgnoreResult, WizIssuesInput, WizIssuesResult, WizStatus } from '../api/domain';
import { getWizStatus, listWizSubscriptions, wizBulkFetchSingle, wizFindById, wizIgnoreIssue, wizIssues } from '../api/endpoints';
import { isApiError } from '../api/errors';
import { useApiMutation, useApiQuery } from '../api/queryClient';
import { qk } from '../api/queryKeys';
import { wizIssue, type WizIssue } from '../api/serverErrors';
import type { MessageKey } from '../i18n';
import { MOCK_WIZ_ACCOUNTS, MOCK_WIZ_STATUS, mockWizSource } from '../mocks/wizSource';
import type { CallBudget } from './aiEnrich';
import { fromQuery, readyResult, type DataResult } from './result';
import { mutateBudget } from './throttle';

/**
 * WIZ domain (Phase 6 Foundation): connection status, the cloud-account list and the four POST calls of the import (filtered query, one bulk stage, find by id,
 * ignore in Wiz), behind ONE port, `WizSource`, with a mock and a live implementation. Both are always called; the live ones are `enabled` only in live mode.
 *
 * STABLE CONTRACT: packages P2 (connection, scope, query), P3 (bulk), P4 (by-id, ignore) and P5 (import flow) call `useWizStatus`, `useWizSubscriptions` and
 * `useWizActions` and never an endpoint function. Facts that shape them (plan section B):
 *  - EVERY POST counts toward the server's 30 / 60 s / IP limiter: each call first takes a slot of the shared `mutateBudget` (waits when the window is full, `opts.onWait`
 *    tells the screen), and a 429 saturates the budget so the next call waits a full window. GETs are free (`status`, `subscriptions`).
 *  - `status` ALWAYS answers 200 and makes a LIVE Wiz call: it is fetched once, on request, never on window focus.
 *  - `issues` ignores `first` (the route fetches every page): no paging, `hasNextPage` is false.
 *  - Failures are plain `ApiError`s: classify with `wizIssue(e)` (`api/serverErrors.ts`), message with `wizErrorMessageKey(e)`.
 */

/** Per-call options of the POST methods. */
export interface WizCallOptions {
  signal?: AbortSignal;
  /** Called before the call pauses for the mutate budget (`ms` until a slot frees up): show "waiting for the rate limit". */
  onWait?: (ms: number) => void;
}

export interface WizSource {
  /** GET /api/wizi/status (viewer). A live Wiz call; never rejects for "not configured" (that is `kind: 'not-configured'`). */
  status(signal?: AbortSignal): Promise<WizStatus>;
  /** GET /api/wizi/subscriptions (editor): every cloud account, sorted by name. 501 / 502 reject. */
  subscriptions(signal?: AbortSignal): Promise<WizAccount[]>;
  /** POST /api/wizi/issues: ALL pages of one query type for the filters. */
  issues(input: WizIssuesInput, opts?: WizCallOptions): Promise<WizIssuesResult>;
  /** POST /api/wizi/bulk-fetch-single: one stage of the bulk run (the filter is fixed server side). */
  bulkSingle(input: WizBulkSingleInput, opts?: WizCallOptions): Promise<WizBulkSingleResult>;
  /** POST /api/wizi/find-by-id: `{kind: 'not-found'}` for the 404. */
  findById(input: WizFindByIdInput, opts?: WizCallOptions): Promise<WizFindByIdResult>;
  /** POST /api/wizi/ignore-issue: `{kind: 'not-supported'}` for network exposures. */
  ignore(input: WizIgnoreInput, opts?: WizCallOptions): Promise<WizIgnoreResult>;
}

/* ------------------------------------------------------------------ live source */
/** Takes a budget slot (abortable), runs the call, and after a 429 makes the whole window wait. */
async function budgeted<T>(budget: CallBudget, opts: WizCallOptions | undefined, call: (signal: AbortSignal | undefined) => Promise<T>): Promise<T> {
  await budget.acquire({ ...(opts?.signal ? { signal: opts.signal } : {}), ...(opts?.onWait ? { onWait: opts.onWait } : {}) });
  try {
    return await call(opts?.signal);
  } catch (e) {
    if (isApiError(e) && e.kind === 'rateLimit') budget.saturate();
    throw e;
  }
}

/** The live source. `budget` is injectable for tests; the app uses the shared `mutateBudget`. */
export function createLiveWizSource(budget: CallBudget = mutateBudget): WizSource {
  return {
    status: async (signal) => adaptWizStatus(await getWizStatus(signal)),
    subscriptions: async (signal) => adaptWizSubscriptions(await listWizSubscriptions(signal)),
    issues: (input, opts) => budgeted(budget, opts, async (signal) => adaptWizIssues(await wizIssues(wizIssuesRequest(input), signal), input.queryType)),
    bulkSingle: (input, opts) => budgeted(budget, opts, async (signal) => adaptWizBulkSingle(await wizBulkFetchSingle(wizBulkSingleRequest(input), signal), input.queryType)),
    findById: (input, opts) =>
      budgeted(budget, opts, async (signal) => {
        try {
          return adaptWizFindById(await wizFindById(wizFindByIdRequest(input), signal));
        } catch (e) {
          if (isApiError(e) && e.status === 404) return { kind: 'not-found' } as const;
          throw e;
        }
      }),
    ignore: (input, opts) => budgeted(budget, opts, async (signal) => adaptWizIgnore(await wizIgnoreIssue(wizIgnoreRequest(input), signal))),
  };
}

export const liveWizSource: WizSource = createLiveWizSource();
export { mockWizSource };

/** The source of the current data mode (both are module constants: identity never depends on anything). */
export function useWizSource(): WizSource {
  const mode = useDataMode();
  return pickByMode(mode, mockWizSource, liveWizSource);
}

/* ------------------------------------------------------------------ error mapping */
const ISSUE_KEYS: Readonly<Record<Exclude<WizIssue, 'aborted'>, MessageKey>> = {
  notConfigured: 'scr.api.err.wiz.notConfigured',
  upstream: 'scr.api.err.wiz.upstream',
  internal: 'scr.api.err.wiz.internal',
  rateLimit: 'scr.api.err.rateLimit',
  invalid: 'scr.api.err.wiz.invalid',
  notFound: 'scr.api.err.wiz.notFound',
  forbidden: 'scr.api.err.forbidden',
  network: 'scr.api.err.network',
  unknown: 'scr.api.err.unknown',
};

/** i18n key of a Wiz failure, `null` for a cancellation (no message). The server's sentence is never shown. */
export const wizIssueMessageKey = (issue: WizIssue): MessageKey | null => (issue === 'aborted' ? null : ISSUE_KEYS[issue]);
export const wizErrorMessageKey = (e: unknown): MessageKey | null => wizIssueMessageKey(wizIssue(e));

/* ------------------------------------------------------------------ status + subscriptions (reads) */
/**
 * Is Wiz connected? LIVE: one `GET /api/wizi/status` (a live Wiz call, so: no refetch on window focus, no automatic retry of a "not connected" answer; `refetch()` is the
 * user's "retry"). MOCK: always `connected`. A 429 / 403 / network failure of the request itself arrives as `status: 'error'` with the `ApiError`.
 */
export function useWizStatus(): DataResult<WizStatus> {
  const live = useDataMode() === 'live';
  const query = useApiQuery({ queryKey: qk.wiz.status, queryFn: ({ signal }) => liveWizSource.status(signal), enabled: live, refetchOnWindowFocus: false });
  const mock = useMemo(() => readyResult(MOCK_WIZ_STATUS), []);
  return live ? fromQuery(query) : mock;
}

export interface WizSubscriptionsOptions {
  /** Default true. Pass `false` while the user cannot import (a viewer: the route needs the editor role) or Wiz is known to be unavailable. */
  enabled?: boolean;
}

/**
 * The cloud-account list (editor). LIVE: fetched ONCE per session (`staleTime` infinity, no refocus refetch; `invalidate.wizConnection` or `refetch()` re-reads it) because
 * the route walks every page of Wiz. 501 / 502 arrive as `status: 'error'`. MOCK: the synthetic accounts of the fixtures.
 */
export function useWizSubscriptions(options: WizSubscriptionsOptions = {}): DataResult<WizAccount[]> {
  const live = useDataMode() === 'live';
  const query = useApiQuery({
    queryKey: qk.wiz.subscriptions,
    queryFn: ({ signal }) => liveWizSource.subscriptions(signal),
    enabled: live && options.enabled !== false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  });
  const mock = useMemo(() => readyResult([...MOCK_WIZ_ACCOUNTS]), []);
  return live ? fromQuery(query) : mock;
}

/* ------------------------------------------------------------------ the four POST calls */
export interface WizActions {
  /** All pages of one query type for the filters. */
  issues: (input: WizIssuesInput, opts?: WizCallOptions) => Promise<WizIssuesResult>;
  /** One stage of the bulk run. */
  bulkSingle: (input: WizBulkSingleInput, opts?: WizCallOptions) => Promise<WizBulkSingleResult>;
  /** A finding by id / rule id / short id / text (one page; `page` is 0-based). */
  findById: (input: WizFindByIdInput, opts?: WizCallOptions) => Promise<WizFindByIdResult>;
  /** Sets the Wiz status to REJECTED. */
  ignore: (input: WizIgnoreInput, opts?: WizCallOptions) => Promise<WizIgnoreResult>;
  /** Milliseconds until the next POST may go out without waiting (0 = a slot is free now). Live mode only; the mock never waits. */
  budgetWaitMs: () => number;
}

export interface WizActionsData {
  actions: WizActions;
  /** A call of that kind is in flight (the screens' buttons / spinners). */
  pending: { issues: boolean; bulkSingle: boolean; findById: boolean; ignore: boolean };
}

/**
 * The POST calls of the Wiz import as promise-returning actions (reject with an `ApiError`; none of them is retried automatically, the user or the bulk runner decides).
 * Each takes a slot of the shared `mutateBudget` first (live mode). Nothing cached depends on them, so none invalidates a query.
 */
export function useWizActions(): WizActionsData {
  const source = useWizSource();
  const live = useDataMode() === 'live';
  const issues = useApiMutation({ mutationFn: ({ input, opts }: { input: WizIssuesInput; opts: WizCallOptions | undefined }) => source.issues(input, opts) });
  const bulk = useApiMutation({ mutationFn: ({ input, opts }: { input: WizBulkSingleInput; opts: WizCallOptions | undefined }) => source.bulkSingle(input, opts) });
  const byId = useApiMutation({ mutationFn: ({ input, opts }: { input: WizFindByIdInput; opts: WizCallOptions | undefined }) => source.findById(input, opts) });
  const ignore = useApiMutation({ mutationFn: ({ input, opts }: { input: WizIgnoreInput; opts: WizCallOptions | undefined }) => source.ignore(input, opts) });
  const { mutateAsync: runIssues } = issues;
  const { mutateAsync: runBulk } = bulk;
  const { mutateAsync: runById } = byId;
  const { mutateAsync: runIgnore } = ignore;

  const actions = useMemo<WizActions>(
    () => ({
      issues: (input, opts) => runIssues({ input, opts }),
      bulkSingle: (input, opts) => runBulk({ input, opts }),
      findById: (input, opts) => runById({ input, opts }),
      ignore: (input, opts) => runIgnore({ input, opts }),
      budgetWaitMs: () => (live ? mutateBudget.waitMs() : 0),
    }),
    [runIssues, runBulk, runById, runIgnore, live],
  );
  return { actions, pending: { issues: issues.isPending, bulkSingle: bulk.isPending, findById: byId.isPending, ignore: ignore.isPending } };
}

import type { UseQueryResult } from '@tanstack/react-query';
import type { ApiError } from '../api/errors';

/**
 * The uniform read result of every `src/data/*` hook, in BOTH data modes:
 *   loading -> StateGate skeleton, error -> StateGate error banner (+ retry = `refetch`), ready -> the screen (StateGate shows
 *   its empty state when the screen passes `isEmpty`). `data` is set whenever there is something to show (a failed REFETCH keeps
 *   the stale data and still reports `error`).
 */
export type DataStatus = 'loading' | 'error' | 'ready';

export interface DataResult<T> {
  status: DataStatus;
  data: T | undefined;
  error: ApiError | null;
  refetch: () => void;
  /** A background refetch is running (spinner-worthy, never a skeleton). */
  isFetching: boolean;
}

/** Mock implementations are always ready: the fixtures / stores are synchronous. */
export const readyResult = <T,>(data: T): DataResult<T> => ({ status: 'ready', data, error: null, refetch: () => undefined, isFetching: false });

export function fromQuery<T>(q: Pick<UseQueryResult<unknown, ApiError>, 'error' | 'isPending' | 'isFetching'> & { data: T | undefined; refetch: () => unknown }): DataResult<T> {
  const status: DataStatus = q.data !== undefined ? 'ready' : q.error ? 'error' : q.isPending ? 'loading' : 'ready';
  return { status, data: q.data, error: q.error ?? null, refetch: () => void q.refetch(), isFetching: q.isFetching };
}

/** Several queries behind one screen: loading while any is pending, error when any failed without data. */
export function combine<T>(parts: ReadonlyArray<DataResult<unknown>>, data: T | undefined): DataResult<T> {
  const failed = parts.find((p) => p.status === 'error');
  const loading = parts.some((p) => p.status === 'loading');
  const status: DataStatus = data !== undefined && !loading && !failed ? 'ready' : failed ? 'error' : loading ? 'loading' : 'ready';
  return {
    status,
    data: failed ? undefined : data,
    error: failed?.error ?? null,
    refetch: () => parts.forEach((p) => p.refetch()),
    isFetching: parts.some((p) => p.isFetching),
  };
}

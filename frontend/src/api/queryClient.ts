import { QueryCache, QueryClient, QueryClientContext, useMutation, useQuery, type QueryKey, type UseMutationOptions, type UseMutationResult, type UseQueryOptions, type UseQueryResult } from '@tanstack/react-query';
import { useContext } from 'react';
import { isApiError, type ApiError } from './errors';

/** Retry policy: only transient failures of GETs (network, 5xx), twice, never 4xx (a 401 is already navigating to the login page). */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= 2) return false;
  return isApiError(error) && (error.kind === 'network' || error.kind === 'server');
}

export function createQueryClient(): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache(),
    defaultOptions: {
      queries: { staleTime: 30_000, retry: shouldRetry, refetchOnWindowFocus: true },
      // A write is never retried automatically: the user decides (a 429 asks them to wait, a 409 needs a different action).
      mutations: { retry: false },
    },
  });
}

let fallback: QueryClient | null = null;

/**
 * Screens can be rendered without the app root (unit tests, galleries): in that case they use this module-level client
 * instead of crashing with "No QueryClient set". Inside the app the RootLayout provider is always used.
 */
function useClient(): QueryClient {
  const ctx = useContext(QueryClientContext);
  if (ctx) return ctx;
  fallback ??= createQueryClient();
  return fallback;
}

/** `useQuery` with the typed error and the no-provider fallback. */
export function useApiQuery<T, K extends QueryKey = QueryKey>(options: UseQueryOptions<T, ApiError, T, K>): UseQueryResult<T, ApiError> {
  return useQuery<T, ApiError, T, K>(options, useClient());
}

/** `useMutation` with the typed error and the no-provider fallback. */
export function useApiMutation<TData, TVars = void>(options: UseMutationOptions<TData, ApiError, TVars>): UseMutationResult<TData, ApiError, TVars> {
  return useMutation<TData, ApiError, TVars>(options, useClient());
}

/** The client the hooks above use (for `invalidate.*` calls inside mutation callbacks). */
export function useApiClient(): QueryClient {
  return useClient();
}

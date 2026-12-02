import { useEffect, useMemo } from 'react';
import { configureApiClient, goToLogin } from './client';
import { useDataMode } from './dataMode';
import { adaptMe } from './adapters';
import type { Session, SessionRole } from './domain';
import { isApiError } from './errors';
import { fetchMe } from './endpoints';
import { qk } from './queryKeys';
import { useApiClient, useApiQuery } from './queryClient';
import type { MeResponse } from './types';
import { useSearchString } from './useSearch';

/** Role hierarchy of the backend (`_ROLE_ORDER`): viewer < editor < admin. */
export const ROLE_RANK: Readonly<Record<SessionRole, number>> = { viewer: 0, editor: 1, admin: 2 };

export const roleAtLeast = (role: SessionRole | null, min: SessionRole): boolean => role !== null && ROLE_RANK[role] >= ROLE_RANK[min];

const isRole = (v: string | null): v is SessionRole => v === 'admin' || v === 'editor' || v === 'viewer';

/**
 * MOCK mode only: the reviewer's `?role=` (and `?state=readonly` implying viewer). Kept in the session layer so screens
 * call ONE hook in both modes. In live mode the URL is ignored: a role in the address bar must never grant anything.
 */
export function mockRoleFromSearch(search: URLSearchParams): SessionRole {
  const rawRole = search.get('role');
  if (isRole(rawRole)) return rawRole;
  return search.get('state') === 'readonly' ? 'viewer' : 'admin';
}

export interface UseSession extends Session {
  /** Re-reads /api/me (roles are re-read from the DB by the server on every request). No-op in mock mode. */
  refetch: () => void;
}

/**
 * THE session hook. Mock mode: derived from `?role=`. Live mode: GET /api/me (refetched on window focus and after a 403),
 *  OAuth off  -> `status: 'open'`, role admin (nothing is gated, Sign out is hidden)
 *  OAuth on   -> `signedIn` + email + role, or `anonymous` (401: a full-page navigation to /auth/login starts)
 */
export function useSession(): UseSession {
  const mode = useDataMode();
  const searchKey = useSearchString();
  const live = mode === 'live';
  const query = useApiQuery<Session>({
    queryKey: qk.session,
    enabled: live,
    // Always re-read on focus: a demoted editor must lose the write controls without a reload.
    staleTime: 0,
    refetchOnWindowFocus: 'always',
    queryFn: async ({ signal }) => {
      try {
        return adaptMe(200, await fetchMe(signal));
      } catch (e) {
        if (isApiError(e) && e.status === 401) return adaptMe(401, (e.body as MeResponse | null) ?? null);
        throw e;
      }
    },
  });

  const queryRefetch = query.refetch;
  const anonymous = live && query.data?.status === 'anonymous';
  useEffect(() => {
    if (anonymous) goToLogin();
  }, [anonymous]);

  return useMemo<UseSession>(() => {
    if (!live) {
      return { status: 'signedIn', oauthEnabled: true, email: null, role: mockRoleFromSearch(new URLSearchParams(searchKey)), refetch: () => undefined };
    }
    const refetch = () => void queryRefetch();
    if (query.data) return { ...query.data, refetch };
    if (query.isError) return { status: 'error', oauthEnabled: false, email: null, role: null, refetch };
    return { status: 'loading', oauthEnabled: false, email: null, role: null, refetch };
  }, [live, searchKey, query.data, query.isError, queryRefetch]);
}

/**
 * `useCan('editor')`: does the current user have at least that role? While the session is still loading (live) the answer is
 * false, so write controls never flash on for a viewer. With OAuth off everything is allowed (the backend's `require_role` is a no-op).
 */
export function useCan(min: SessionRole): boolean {
  return roleAtLeast(useSession().role, min);
}

/** Registers the 403 reaction of the API client: refetch /api/me. Mounted once by the RootLayout. */
export function useForbiddenRefetch(): void {
  const qc = useApiClient();
  useEffect(() => configureApiClient({ onForbidden: () => void qc.invalidateQueries({ queryKey: qk.session }) }), [qc]);
}

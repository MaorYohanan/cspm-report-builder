import { useEffect, useMemo } from 'react';
import { effectiveRole, useViewAs } from './viewAs';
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
  /**
   * `role` is the EFFECTIVE role: the real one, or a weaker one the user chose to view the app as (display only: the server
   * always enforces the real role). `realRole` is what the server knows; `viewingAs` is the weaker preview in effect, if any.
   */
  realRole: SessionRole | null;
  viewingAs: SessionRole | null;
  /** Live mode: switch the preview (null = back to the real role). A role above the real one is ignored. No-op in mock mode (`?role=`). */
  setViewAs: (role: SessionRole | null) => void;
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
  const viewAs = useViewAs((v) => v.role);
  const setViewAsRaw = useViewAs((v) => v.set);
  const anonymous = live && query.data?.status === 'anonymous';
  useEffect(() => {
    if (anonymous) goToLogin();
  }, [anonymous]);

  return useMemo<UseSession>(() => {
    if (!live) {
      const role = mockRoleFromSearch(new URLSearchParams(searchKey));
      return { status: 'signedIn', oauthEnabled: true, email: null, role, realRole: role, viewingAs: null, setViewAs: () => undefined, refetch: () => undefined };
    }
    const refetch = () => void queryRefetch();
    const setViewAs = (role: SessionRole | null) => setViewAsRaw(role);
    if (query.data) {
      const real = query.data.role;
      const eff = effectiveRole(real, viewAs);
      return { ...query.data, role: eff, realRole: real, viewingAs: eff !== real ? eff : null, setViewAs, refetch };
    }
    const none = { oauthEnabled: false, email: null, role: null, realRole: null, viewingAs: null, setViewAs, refetch };
    if (query.isError) return { status: 'error', ...none };
    return { status: 'loading', ...none };
  }, [live, searchKey, query.data, query.isError, queryRefetch, viewAs, setViewAsRaw]);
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

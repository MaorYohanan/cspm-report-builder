import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { useDataMode } from '../../api/dataMode';
import { mockRoleFromSearch, useSession } from '../../api/session';
import type { SessionStatus } from '../../api/domain';
import type { Role } from '../../mocks';

export const SCREEN_STATES = ['default', 'empty', 'loading', 'error', 'readonly'] as const;
export type ScreenState = (typeof SCREEN_STATES)[number];
export const SCREEN_ROLES = ['admin', 'editor', 'viewer'] as const satisfies readonly Role[];

export interface ScreenStateInfo {
  /** `?state=` (default when absent or unknown). */
  state: ScreenState;
  /** `?role=`; `readonly` implies viewer when no role is given; otherwise admin. */
  role: Role;
  /** Viewer: write controls must be hidden or disabled. */
  readonly: boolean;
  /** Convenience inverse of `readonly`. */
  canWrite: boolean;
  isAdmin: boolean;
  isLoading: boolean;
  isError: boolean;
  isEmpty: boolean;
  /** Live mode: where the session is (`loading` until /api/me answered; role gates are closed meanwhile). Mock mode: `signedIn`. */
  sessionStatus: SessionStatus;
}

const isState = (v: string | null): v is ScreenState => v !== null && (SCREEN_STATES as readonly string[]).includes(v);

/** Pure parser (also used by the screenshot script and tests). */
export function parseScreenState(search: URLSearchParams): ScreenStateInfo {
  const rawState = search.get('state');
  const state: ScreenState = isState(rawState) ? rawState : 'default';
  const role: Role = mockRoleFromSearch(search);
  const readonly = role === 'viewer' || state === 'readonly';
  return {
    state,
    role,
    readonly,
    canWrite: !readonly,
    isAdmin: role === 'admin',
    isLoading: state === 'loading',
    isError: state === 'error',
    isEmpty: state === 'empty',
    sessionStatus: 'signedIn',
  };
}

/**
 * The screen-state convention: every screen reads the role and the preview state through this hook and honours all of them
 * (see <StateGate>).
 *  - mock mode: `?state=default|empty|loading|error|readonly` and `?role=admin|editor|viewer` (reviewer previews).
 *  - live mode: the URL is IGNORED. The role comes from the session (`/api/me`; OAuth off = admin, nothing is gated), the
 *    state is always `default` (a live screen derives loading / error / empty from its data, see <StateGate status>), and
 *    until the session answers the role is closed (viewer) so write controls never flash on.
 */
export function useScreenState(): ScreenStateInfo {
  const mode = useDataMode();
  const session = useSession();
  const [search] = useSearchParams();
  const key = search.toString();
  const role = session.role;
  const sessionStatus = session.status;
  return useMemo(() => {
    if (mode !== 'live') return parseScreenState(new URLSearchParams(key));
    const liveRole: Role = role ?? 'viewer';
    return {
      state: 'default' as const,
      role: liveRole,
      readonly: liveRole === 'viewer',
      canWrite: liveRole !== 'viewer',
      isAdmin: liveRole === 'admin',
      isLoading: false,
      isError: false,
      isEmpty: false,
      sessionStatus,
    };
  }, [mode, key, role, sessionStatus]);
}

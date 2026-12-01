import { useMemo } from 'react';
import { useSearchParams } from 'react-router';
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
}

const isState = (v: string | null): v is ScreenState => v !== null && (SCREEN_STATES as readonly string[]).includes(v);
const isRole = (v: string | null): v is Role => v !== null && (SCREEN_ROLES as readonly string[]).includes(v);

/** Pure parser (also used by the screenshot script and tests). */
export function parseScreenState(search: URLSearchParams): ScreenStateInfo {
  const rawState = search.get('state');
  const state: ScreenState = isState(rawState) ? rawState : 'default';
  const rawRole = search.get('role');
  const role: Role = isRole(rawRole) ? rawRole : state === 'readonly' ? 'viewer' : 'admin';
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
  };
}

/**
 * The screen-state convention: every screen reads `?state=default|empty|loading|error|readonly` and
 * `?role=admin|editor|viewer` through this hook and must honour all of them (see <StateGate>).
 */
export function useScreenState(): ScreenStateInfo {
  const [search] = useSearchParams();
  const key = search.toString();
  return useMemo(() => parseScreenState(new URLSearchParams(key)), [key]);
}

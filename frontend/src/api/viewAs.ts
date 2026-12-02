import { create } from 'zustand';
import type { SessionRole } from './domain';

/** Role hierarchy of the backend (`_ROLE_ORDER`): viewer < editor < admin. (Same table as `ROLE_RANK` in session.ts, kept here so this module has no cycle.) */
const RANK: Readonly<Record<SessionRole, number>> = { viewer: 0, editor: 1, admin: 2 };
const ORDER: readonly SessionRole[] = ['admin', 'editor', 'viewer'];

export const VIEW_AS_KEY = 'cspm2_view_as';

const isRole = (v: unknown): v is SessionRole => v === 'admin' || v === 'editor' || v === 'viewer';

function read(): SessionRole | null {
  try {
    const v = sessionStorage.getItem(VIEW_AS_KEY);
    return isRole(v) ? v : null;
  } catch {
    return null;
  }
}

/**
 * The permission the user chose to VIEW the app as (live mode). Display only: the server keeps enforcing the real role, and the
 * effective role never exceeds the real one (see `effectiveRole`). Kept per browser tab (sessionStorage): a new session starts
 * on the real permission again, so a forgotten preview cannot outlive the tab.
 */
export const useViewAs = create<{ role: SessionRole | null; set: (role: SessionRole | null) => void }>((set) => ({
  role: read(),
  set: (role) => {
    try {
      if (role) sessionStorage.setItem(VIEW_AS_KEY, role);
      else sessionStorage.removeItem(VIEW_AS_KEY);
    } catch {
      /* storage blocked: the choice still holds for this page */
    }
    set({ role });
  },
}));

/** The role the UI behaves as: the real one, or the chosen weaker one. A choice above the real role is ignored. */
export function effectiveRole(real: SessionRole | null, viewAs: SessionRole | null): SessionRole | null {
  if (real === null) return null;
  return viewAs && RANK[viewAs] < RANK[real] ? viewAs : real;
}

/** Roles the user may view as, highest first: their own and everything weaker. A viewer has just one (nothing to switch to). */
export function viewAsOptions(real: SessionRole | null): SessionRole[] {
  if (real === null) return [];
  return ORDER.filter((r) => RANK[r] <= RANK[real]);
}

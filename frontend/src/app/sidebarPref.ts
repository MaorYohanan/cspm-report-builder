import { readLegacyPrefs } from '../lib/prefs';

/** The sidebar state the shell stores: `open` or `collapsed` under `cspm2_sidebar` (kit `useStoredString`). */
export const SIDEBAR_KEY = 'cspm2_sidebar';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

/**
 * One-time migration of the legacy sidebar preference (`cspm_sidebar_collapsed`, ui.js): when the new key has never been written and
 * the legacy UI left the sidebar collapsed, start collapsed too. The legacy key is only READ (never changed or deleted: both UIs
 * run side by side until cutover). Idempotent; returns what it wrote, or null when nothing changed.
 */
export function migrateLegacySidebar(storage: StorageLike | null = defaultStorage()): 'collapsed' | null {
  if (!storage) return null;
  try {
    if (storage.getItem(SIDEBAR_KEY) !== null) return null;
    if (!readLegacyPrefs(storage).sidebarCollapsed) return null;
    storage.setItem(SIDEBAR_KEY, 'collapsed');
    return 'collapsed';
  } catch {
    return null; // storage unavailable (private mode): the default stays
  }
}

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

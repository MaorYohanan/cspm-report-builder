/**
 * What to do with the finding ids after a delete leaves a gap (user decision 2026-12-03):
 *  - `ask`   (default) a dialog offers to close the gap or keep the ids as they are;
 *  - `auto`  the ids are renumbered right away (the old app's behaviour), still one Undo for the whole delete;
 *  - `never` ids stay as they are (a new finding still takes the number after the highest one).
 * Remembered per browser; the Findings "View" menu changes it.
 */
export type RenumberPref = 'ask' | 'auto' | 'never';

export const RENUMBER_PREF_KEY = 'cspm2_renumber_after_delete';

export const RENUMBER_PREFS: readonly RenumberPref[] = ['ask', 'auto', 'never'];

export function parseRenumberPref(v: string | null | undefined): RenumberPref {
  return v === 'auto' || v === 'never' ? v : 'ask';
}

export function readRenumberPref(): RenumberPref {
  try {
    return parseRenumberPref(localStorage.getItem(RENUMBER_PREF_KEY));
  } catch {
    return 'ask';
  }
}

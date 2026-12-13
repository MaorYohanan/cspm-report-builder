import { scopedKey } from '../../../lib/userScope';
import { WIZ_LIMITS, WIZ_PRESETS_KEY, WIZ_QUERY_TYPE_BY_ID, type WizPreset } from '../../../lib/wiz/registry';
import type { WizQueryTypeId } from '../../../lib/wiz/types';

/**
 * Saved filtered queries in the EXACT legacy shape: localStorage `cspm_wizi_presets` is an array of
 * `{name, queryType, project, projectId, subscription, severity[], status[], limit}` that the legacy page (static/js/src/wizi.js) reads and writes too, saved and
 * deleted BY INDEX. So: this module never reorders, never drops an entry on a rewrite (a damaged one is repaired in place), and writes the keys of the legacy object
 * and no others. `project` / `projectId` are legacy fields this UI does not edit; an existing entry keeps them as it has them, a new one writes `''`.
 */

const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** One stored entry read defensively (the legacy page falls back to `issues` / `10` the same way). `null` = not an object. */
function normalise(raw: unknown): WizPreset | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const p = raw as Record<string, unknown>;
  const queryType = text(p.queryType);
  return {
    name: text(p.name),
    queryType: (WIZ_QUERY_TYPE_BY_ID.has(queryType as WizQueryTypeId) ? queryType : 'issues') as WizQueryTypeId,
    project: text(p.project),
    projectId: text(p.projectId),
    subscription: text(p.subscription),
    severity: strings(p.severity),
    status: strings(p.status),
    limit: text(p.limit) || (typeof p.limit === 'number' ? String(p.limit) : '') || '10',
  };
}

/**
 * The presets of this browser. `seed` is what a browser WITHOUT the key shows (the mock demo list; live passes none). A stored value that is not a JSON array reads as
 * an empty list.
 */
export function readPresets(seed: readonly WizPreset[] = []): WizPreset[] {
  try {
    const raw = window.localStorage.getItem(scopedKey(WIZ_PRESETS_KEY));
    if (raw === null) return [...seed];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalise).filter((p): p is WizPreset => p !== null);
  } catch {
    return [];
  }
}

/** Persists the whole list (the legacy page reads it back by index). Returns false when the browser refused (quota, private mode). */
export function writePresets(list: readonly WizPreset[]): boolean {
  try {
    window.localStorage.setItem(scopedKey(WIZ_PRESETS_KEY), JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

/** The fields a saved query captures. */
export interface PresetDraft {
  name: string;
  queryType: WizQueryTypeId;
  subscription: string;
  severity: readonly string[];
  status: readonly string[];
  limit: string;
}

/** A new entry in the legacy shape (the picked account's ids are never stored: a loaded preset is free text, like in the legacy page). */
export const newPreset = (d: PresetDraft): WizPreset => ({
  name: d.name,
  queryType: d.queryType,
  project: '',
  projectId: '',
  subscription: d.subscription,
  severity: [...d.severity],
  status: [...d.status],
  limit: d.limit,
});

/** A stored `limit` the select knows, else the default. */
export const limitOf = (stored: string): string => ((WIZ_LIMITS as readonly string[]).includes(stored) ? stored : '10');

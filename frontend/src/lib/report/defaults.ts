import type { DocMeta } from './doc';
import { STORAGE_KEYS } from './legacy';
import type { StorageLike } from './persistence';

/**
 * Report defaults (the legacy "save / load / clear defaults" profile, export.js 581-645) and the three `export-*` preference
 * keys the legacy app mirrors in localStorage. Same keys, same JSON shape as legacy, so a profile saved in either UI loads in
 * the other. Pure over a `StorageLike`: nothing throws.
 */

/** Legacy form-field id -> `meta` key. `report-env-stage` (the stage checkboxes) is stored as the comma-joined `env` string. */
export const DEFAULT_FIELDS = {
  'report-client': 'client',
  'report-subscription-ids': 'subscriptionIds',
  'report-cloud': 'cloud',
  'report-consultant': 'consultant',
  'report-team-name': 'teamName',
  'report-org-name': 'orgName',
  'report-footer-text': 'footerText',
  'report-cover-note': 'coverNote',
  'report-lang': 'reportLang',
  'report-exec-summary': 'execSummary',
  'report-key-topics': 'keyTopics',
  'report-env-stage': 'env',
} as const;
export type DefaultsKey = keyof typeof DEFAULT_FIELDS;
export type DefaultsMetaKey = (typeof DEFAULT_FIELDS)[DefaultsKey];

/** A saved profile as `meta` fields (only the keys the profile holds). */
export type ReportDefaults = Partial<Record<DefaultsMetaKey, string>>;

export type DefaultsRead = { kind: 'none' } | { kind: 'ok'; defaults: ReportDefaults } | { kind: 'corrupt' } | { kind: 'unavailable' };

export function readDefaults(storage: StorageLike): DefaultsRead {
  let raw: string | null;
  try {
    raw = storage.getItem(STORAGE_KEYS.defaults);
  } catch {
    return { kind: 'unavailable' };
  }
  if (!raw) return { kind: 'none' };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { kind: 'corrupt' };
  }
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return { kind: 'corrupt' };
  const out: ReportDefaults = {};
  for (const [field, key] of Object.entries(DEFAULT_FIELDS) as Array<[DefaultsKey, DefaultsMetaKey]>) {
    const v = (data as Record<string, unknown>)[field];
    if (typeof v === 'string') out[key] = v;
  }
  return { kind: 'ok', defaults: out };
}

/** Saves the profile from the current `meta` (all twelve fields, like legacy). False when the storage refused. */
export function writeDefaults(storage: StorageLike, meta: Pick<DocMeta, DefaultsMetaKey>): boolean {
  const data: Record<string, string> = {};
  for (const [field, key] of Object.entries(DEFAULT_FIELDS) as Array<[DefaultsKey, DefaultsMetaKey]>) data[field] = meta[key];
  try {
    storage.setItem(STORAGE_KEYS.defaults, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

export function clearDefaults(storage: StorageLike): boolean {
  try {
    storage.removeItem(STORAGE_KEYS.defaults);
    return true;
  } catch {
    return false;
  }
}

/** A new `meta` with the profile's fields applied (a profile never touches the date, the range, the risk or the cover image). */
export function applyDefaults(meta: DocMeta, defaults: ReportDefaults): DocMeta {
  return { ...meta, ...defaults, reportLang: defaults.reportLang ? defaults.reportLang : meta.reportLang };
}

/** `DD/MM/YYYY` (legacy `getTodayDDMMYYYY`). */
export function todayDDMMYYYY(now: Date = new Date()): string {
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  return `${dd}/${mm}/${now.getFullYear()}`;
}

/** A blank `meta`: legacy defaults (version 1.0, language he), the date optionally pre-filled. */
export function blankMeta(reportDate = ''): DocMeta {
  return {
    client: '',
    subscriptionIds: '',
    cloud: '',
    env: '',
    range: '',
    consultant: '',
    reportDate,
    reportRisk: '',
    execSummary: '',
    keyTopics: '',
    teamName: '',
    orgName: '',
    footerText: '',
    coverNote: '',
    coverImage: null,
    reportVersion: '1.0',
    reportLang: 'he',
    extra: {},
  };
}

/* ------------------------------------------------------------------ export preferences (mirrored legacy keys) */

export interface ExportPrefs {
  /** `export-golden5-enabled` (default on). */
  golden5: boolean;
  /** `export-severity-sort-enabled` (default off). */
  severitySort: boolean;
  /** `export-pdf-lang` (null = never chosen: the report language of `meta` applies). */
  pdfLang: string | null;
}

export const DEFAULT_EXPORT_PREFS: ExportPrefs = { golden5: true, severitySort: false, pdfLang: null };

function readKey(storage: StorageLike, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    return null;
  }
}

export function readExportPrefs(storage: StorageLike): ExportPrefs {
  const g = readKey(storage, STORAGE_KEYS.exportGolden5);
  const s = readKey(storage, STORAGE_KEYS.exportSeveritySort);
  return { golden5: g === null ? true : g === 'true', severitySort: s === null ? false : s === 'true', pdfLang: readKey(storage, STORAGE_KEYS.exportPdfLang) || null };
}

/** Writes the given preferences (strings `true` / `false`, like legacy). False when any write was refused. */
export function writeExportPrefs(storage: StorageLike, patch: Partial<ExportPrefs>): boolean {
  let ok = true;
  const put = (key: string, value: string) => {
    try {
      storage.setItem(key, value);
    } catch {
      ok = false;
    }
  };
  if (patch.golden5 !== undefined) put(STORAGE_KEYS.exportGolden5, String(patch.golden5));
  if (patch.severitySort !== undefined) put(STORAGE_KEYS.exportSeveritySort, String(patch.severitySort));
  if (patch.pdfLang !== undefined && patch.pdfLang !== null) put(STORAGE_KEYS.exportPdfLang, patch.pdfLang);
  return ok;
}

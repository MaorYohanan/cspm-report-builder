import type { ReportDefaults } from './defaults';
import type { DocFormDraft, DocMeta } from './doc';
import { META_TEXT_KEYS } from './legacy';
import { formDraftHasContent } from './normalize';
import type { StorageLike } from './persistence';
import { scopedKey } from '../userScope';

/**
 * The REPLACE GUARD (Phase 5 B): when does loading a version, a saved state or a JSON file need a confirmation?
 *
 * The legacy app asked only for "load a version" and only when `hasUnsavedChanges()` (a count + length hash against a baseline
 * that was `null` after a restart, i.e. "assume clean"). Library "Load" and JSON import never asked. Here every path that
 * REPLACES the working report asks first, but only when something would really be lost:
 *   - nothing worth keeping (no findings, no form draft, details equal to the profile defaults) -> no question;
 *   - the report equals what was last saved / loaded (`baseline` = its `docHash`)                -> no question;
 *   - otherwise `unsaved` (a baseline exists and differs) or `nonEmpty` (no baseline: it was never saved or loaded here).
 * Pure: the caller passes the current hash, the baseline and the profile defaults.
 */
export type ReplaceReason = 'unsaved' | 'nonEmpty';

export interface ReplaceGuardInput {
  meta: DocMeta;
  findings: readonly unknown[];
  formDraft: DocFormDraft | null;
  /** `docHash(doc)` now. */
  hash: string;
  /** `docHash` of the report when it was last saved as a version / loaded from a version, a state or a file (null = never). */
  baseline: string | null;
  /** The profile a fresh report starts with (`cspm_report_defaults`): fields equal to it are not "work". */
  defaults: ReportDefaults | null;
}

/** Details the user typed beyond the automatic ones (date, version, language) and the profile defaults. */
const AUTOMATIC: ReadonlySet<string> = new Set(['reportDate', 'reportVersion', 'reportLang']);

export function metaHasWork(meta: DocMeta, defaults: ReportDefaults | null): boolean {
  if (meta.coverImage) return true;
  const text = meta as unknown as Record<string, unknown>;
  const profile = (defaults ?? {}) as Record<string, string | undefined>;
  for (const key of META_TEXT_KEYS) {
    if (AUTOMATIC.has(key)) continue;
    const value = typeof text[key] === 'string' ? (text[key] as string).trim() : '';
    if (value !== (profile[key] ?? '').trim()) return true;
  }
  return false;
}

export function replaceReason(input: ReplaceGuardInput): ReplaceReason | null {
  const draft = formDraftHasContent(input.formDraft);
  const work = input.findings.length > 0 || draft || metaHasWork(input.meta, input.defaults);
  if (!work) return null;
  if (input.baseline !== null && input.hash === input.baseline && !draft) return null;
  return input.baseline !== null ? 'unsaved' : 'nonEmpty';
}

/* ------------------------------------------------------------------ baseline (kept beside the autosave, outside the shared sidecar) */

/** localStorage key of the baseline: `{v:1, hash}`. Not part of the legacy snapshot and not read by the legacy app. */
export const BASELINE_KEY = 'cspm2_report_baseline';
/** The key in use now: per user once the signed-in user is known (lib/userScope.ts, security audit FE-6). */
const baselineKey = (): string => scopedKey(BASELINE_KEY);

export function readBaseline(storage: StorageLike): string | null {
  try {
    const raw = storage.getItem(baselineKey());
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { v?: unknown; hash?: unknown } | null;
    return parsed && parsed.v === 1 && typeof parsed.hash === 'string' && parsed.hash ? parsed.hash : null;
  } catch {
    return null;
  }
}

/** False when the storage refused: the guard then asks more often (no baseline), it never asks less. */
export function writeBaseline(storage: StorageLike, hash: string): boolean {
  try {
    storage.setItem(baselineKey(), JSON.stringify({ v: 1, hash }));
    return true;
  } catch {
    return false;
  }
}

export function clearBaseline(storage: StorageLike): void {
  try {
    storage.removeItem(baselineKey());
  } catch {
    /* nothing to clear */
  }
}

import { defaultPriorityForSeverity, hasPriority } from '../priority';
import { normalizeSnapshot, type NormalizeFailure, type NormalizeResult, type SnapshotOrigin } from './normalize';

/**
 * Reading a report from outside: a JSON file picked by the user (Phase 7 import button), a saved state of the Library or a stored
 * version. One pure entry point so the three give the same answers.
 *
 * Failures (the legacy app showed three browser alerts; they are three reasons here):
 *   unreadable     the text is not JSON (legacy: "reading the JSON file failed, make sure it came from the generator")
 *   invalid        valid JSON that is not an object (legacy: "invalid JSON file")
 *   not-report     an object without `meta` / a `findings` list (legacy: "does not match the generator's format")
 *   future-version a numeric `version` newer than this app understands (new: legacy half-applied it)
 */
export type ImportFailure = 'unreadable' | 'invalid' | 'not-report' | 'future-version';

const FAILURE_OF: Record<NormalizeFailure, ImportFailure> = {
  'not-object': 'invalid',
  'no-meta': 'not-report',
  'no-findings': 'not-report',
  'future-version': 'future-version',
};
export const importFailureOf = (reason: NormalizeFailure): ImportFailure => FAILURE_OF[reason];

/**
 * BL-39 `fillPriorityDefaults`, on the raw findings of a FILE import only (autosave and server restores never rewrite stored
 * data): a finding without a priority gets the severity default, a set priority is kept. Returns a copy; the input is untouched.
 */
export function fillPriorityDefaults(findings: readonly unknown[]): unknown[] {
  return findings.map((f) => {
    if (typeof f !== 'object' || f === null || Array.isArray(f)) return f;
    const rec = f as Record<string, unknown>;
    if (hasPriority(typeof rec.priority === 'string' ? rec.priority : '')) return f;
    const fill = defaultPriorityForSeverity(typeof rec.severity === 'string' ? rec.severity : '');
    return fill ? { ...rec, priority: fill } : f;
  });
}

export type ParsedReport = { ok: true; raw: unknown; normalized: Extract<NormalizeResult, { ok: true }> } | { ok: false; reason: ImportFailure };

/** The text of a JSON file -> something `store.loadSnapshot(raw, 'file')` will accept, or why not. */
export function parseReportFile(text: string): ParsedReport {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
  if (typeof data === 'object' && data !== null && !Array.isArray(data) && Array.isArray((data as { findings?: unknown }).findings)) {
    data = { ...(data as Record<string, unknown>), findings: fillPriorityDefaults((data as { findings: unknown[] }).findings) };
  }
  return checkReport(data, 'file');
}

/** Already-parsed JSON (a stored version, a saved state): normalised for `origin`, or why it cannot be loaded. */
export function checkReport(raw: unknown, origin: SnapshotOrigin): ParsedReport {
  const normalized = normalizeSnapshot(raw, { origin });
  return normalized.ok ? { ok: true, raw, normalized } : { ok: false, reason: FAILURE_OF[normalized.reason] };
}

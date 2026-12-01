import { FINDINGS, REPORT, countByState, versionsOf, type Finding, type FindingState, type Severity } from './index';
import { DUPLICATE_PAIRS } from './ext-report-core';

/**
 * Facts the "report card" and the readiness model need that are NOT edited by any screen (so they are not in the
 * report store): the previous published version (risk delta), stale memory entries, who owns the critical findings.
 * Everything here is derived from the fixtures; nothing is hard-coded.
 */

/** The minimum of a finding the report card needs: what counts towards the risk score and the severity bar. */
export interface SlimFinding {
  id: string;
  severity: Severity;
  state: FindingState;
  /** The fixture id this row started as, set once an ID rewrite (category change) gave the finding a new id. */
  from?: string;
}

export const slimOf = (f: Pick<Finding, 'id' | 'severity' | 'state'> & { originId?: string }): SlimFinding => ({
  id: f.id,
  severity: f.severity,
  state: f.state,
  ...(f.originId && f.originId !== f.id ? { from: f.originId } : {}),
});

/** Starting point of the report store: every fixture finding with its fixture state. */
export const INITIAL_SLIM: readonly SlimFinding[] = FINDINGS.map(slimOf);

/** The fixture reasons of the findings that are dismissed from the start. */
export const INITIAL_EXCEPTIONS: Readonly<Record<string, NonNullable<Finding['exception']>>> = Object.fromEntries(FINDINGS.flatMap((f) => (f.exception && f.state !== 'normal' ? [[f.id, f.exception] as const] : [])));

/** Newest PUBLISHED version of the report's product (the comparison point of the risk delta). */
export const PREVIOUS_PUBLISHED = (() => {
  const published = versionsOf(REPORT.productId).filter((v) => v.status === 'published');
  return published.at(-1) ?? null;
})();

/**
 * Memory entries of this product that matched nothing in the last scan. NOT stored anywhere: the backend keeps no per-entry
 * status (decision 3b); legacy only knows it transiently from the scan snapshot (`_unmatched_memory`).
 * TODO(area-agent D15): show the unmatched entries from the scan result instead of a stored count.
 */
export const STALE_MEMORY_COUNT = 0;

/** Critical findings nobody owns (fixture). */
export const CRITICAL_WITHOUT_OWNER = FINDINGS.filter((f) => f.severity === 'critical' && !f.owner.trim()).length;

/** Temporary exceptions were checked against the previous version (fixture checklist item ck-3). */
export const TEMP_REVIEWED = REPORT.checklist.find((c) => c.id === 'ck-3')?.done ?? true;

export const INITIAL_UNMATCHED = countByState(FINDINGS).looseMatch;
export const INITIAL_DUPLICATES = DUPLICATE_PAIRS.length;

/**
 * Slim rows -> the `Finding` shape the shared selectors (`riskScore`, `countBySeverity`, ...) take. Only `severity` and
 * `state` matter to them; the rest comes from the fixture with the same id (a finding added in the mock session has no
 * fixture, so it borrows the first one).
 */
export function asFindings(rows: readonly SlimFinding[]): Finding[] {
  const byId = new Map(FINDINGS.map((f) => [f.id, f]));
  const fallback = FINDINGS[0] as Finding;
  return rows.map((r) => ({ ...(byId.get(r.id) ?? fallback), id: r.id, severity: r.severity, state: r.state }));
}

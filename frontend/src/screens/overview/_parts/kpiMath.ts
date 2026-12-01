import { CURRENT_PRODUCT_ID, FINDINGS, SEVERITIES, countBySeverity, diffFor, versionsOf, type Severity } from '../../../mocks';

/** Scoring findings by severity of the report in progress (dismissed findings score 0 and are not counted). */
export const SCORING_COUNTS = countBySeverity(FINDINGS, 'scoring');

/** The last published version of the current product: the "previous scan" the deltas compare against. */
export function previousScan(): { version: string; risk: number } {
  const published = versionsOf(CURRENT_PRODUCT_ID).filter((v) => v.status === 'published');
  const last = published[published.length - 1];
  return { version: last?.version ?? '', risk: last?.risk ?? 0 };
}

/**
 * Severity change versus the previous scan: findings added minus findings removed in the 2.0 -> 2.1 diff.
 * (Fixture-derived: the real API will return the previous counts directly.)
 */
export function severityDeltas(): Record<Severity, number> {
  const prev = previousScan();
  const diff = diffFor(CURRENT_PRODUCT_ID, prev.version, '2.1');
  const out: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  if (!diff) return out;
  for (const s of SEVERITIES) out[s] = diff.added.filter((f) => f.severity === s).length - diff.removed.filter((f) => f.severity === s).length;
  return out;
}

/**
 * Chronological series (oldest first) for the KPI sparklines: previous = current minus delta, earlier versions are the
 * previous count scaled by the product risk of that version. Fixture-derived like the deltas above.
 */
export function severityHistory(severity: Severity): number[] {
  const versions = versionsOf(CURRENT_PRODUCT_ID).filter((v) => v.status === 'published');
  const prev = Math.max(0, SCORING_COUNTS[severity] - severityDeltas()[severity]);
  const base = previousScan().risk || 1;
  return [...versions.map((v) => Math.max(0, Math.round((prev * v.risk) / base))), SCORING_COUNTS[severity]];
}

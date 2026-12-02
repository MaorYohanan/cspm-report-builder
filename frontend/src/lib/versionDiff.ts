import type { FindingRef } from '../api/domain';
import { SEVERITIES, type DiffFinding, type Severity } from '../mocks';
import type { ChangedFinding } from '../mocks/ext-products';

/**
 * The version comparison, ported 1:1 from the legacy `computeDiff` (static/js/src/products.js:108):
 *  - findings are matched by their `id` (a finding without an id is ignored); when an id repeats inside one version the LAST wins;
 *  - ADDED = in the target only, RESOLVED (here `removed`) = in the baseline only;
 *  - CHANGED = in both with a different SEVERITY (case-insensitive); nothing else is compared (priority, resources, exception ... are not);
 *  - everything else is UNCHANGED.
 * Known limit, kept on purpose (the screen says so): ids are per-scan counters (`CSPM-001`), so a finding that moved from
 * CSPM-004 to CSPM-007 between two scans shows as one resolved and one added (parity audit D21).
 */
export interface VersionDiffCore {
  added: DiffFinding[];
  removed: DiffFinding[];
  changed: ChangedFinding[];
  unchanged: number;
}

/** A severity the UI can draw: anything the server stored that is not one of the five levels is shown as `info`. */
export const displaySeverity = (raw: string): Severity => ((SEVERITIES as readonly string[]).includes(raw) ? (raw as Severity) : 'info');

const ref = (f: FindingRef): DiffFinding => ({ id: f.id, title: f.title, severity: displaySeverity(f.severity) });

/** `Map` keeps the first insertion position and the last value, exactly like the legacy object map. */
function byId(list: readonly FindingRef[]): Map<string, FindingRef> {
  const map = new Map<string, FindingRef>();
  for (const f of list) if (f && f.id) map.set(f.id, f);
  return map;
}

export function diffFindings(baseline: readonly FindingRef[], target: readonly FindingRef[]): VersionDiffCore {
  const base = byId(baseline);
  const next = byId(target);
  const added: DiffFinding[] = [];
  const removed: DiffFinding[] = [];
  const changed: ChangedFinding[] = [];
  let unchanged = 0;
  for (const [id, after] of next) {
    const before = base.get(id);
    if (!before) added.push(ref(after));
    else if (before.severity.toLowerCase() !== after.severity.toLowerCase()) {
      // `change` (the free sentence of the mock fixtures) has no source in a stored version: the field list says it all.
      changed.push({ ...ref(after), change: '', fields: [{ field: 'severity', from: displaySeverity(before.severity), to: displaySeverity(after.severity) }] });
    } else unchanged += 1;
  }
  for (const [id, before] of base) if (!next.has(id)) removed.push(ref(before));
  return { added, removed, changed, unchanged };
}

/** Risk delta of a pair, `null` when a score is missing (legacy `computeRiskDelta`; the API always sends one). */
export const riskDelta = (before: number | null | undefined, after: number | null | undefined): number | null => (typeof before === 'number' && typeof after === 'number' ? after - before : null);

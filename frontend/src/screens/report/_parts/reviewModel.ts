import { FINDINGS, REPORT, versionsOf, type Finding } from '../../../mocks';
import { ZOMBIES } from '../../../mocks/ext-report-core';
import { pickGolden5 } from './model';

/* ------------------------------------------------------------------ Golden 5 */
export interface GoldenRow {
  id: string;
  pinned: boolean;
  excluded: boolean;
}

/** Candidates are the top 8 by the auto ranking; the Golden 5 are the pinned ones first, then the best of the rest that are not excluded. */
export function initialGolden(findings: readonly Finding[] = FINDINGS): GoldenRow[] {
  return pickGolden5(findings, 8).map((id) => ({ id, pinned: false, excluded: false }));
}

export function goldenIds(rows: readonly GoldenRow[]): string[] {
  const eligible = rows.filter((r) => !r.excluded);
  return [...eligible.filter((r) => r.pinned), ...eligible.filter((r) => !r.pinned)].slice(0, 5).map((r) => r.id);
}

/* ------------------------------------------------------------------ baseline */
export const majorOf = (version: string): string => version.split('.')[0] ?? version;

/** Published versions of the current product that can serve as a baseline (the draft being edited is excluded). */
export function baselineVersions(): string[] {
  return versionsOf(REPORT.productId)
    .filter((v) => v.status === 'published')
    .map((v) => v.version);
}

/** The AI trend paragraph compares minor versions only: same major as the report being built. */
export const trendApplies = (baseline: string): boolean => majorOf(baseline) === majorOf(REPORT.version);

export const zombiesFor = (findings: readonly Finding[] = FINDINGS) => ZOMBIES.flatMap((z) => {
  const f = findings.find((x) => x.id === z.findingId);
  return f ? [{ ...z, finding: f }] : [];
});

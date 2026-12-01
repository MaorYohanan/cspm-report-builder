import { tierForScore, type TierThresholds } from '../kit/data/charts/tier';
import { RISK_TIER_THRESHOLDS } from '../lib/riskTier';
import { PIPELINE_DUE_SOON_DAYS, SCAN_FREQUENCY_MONTHS, type ScanFrequency } from '../lib/productRules';
import { l, type L10n } from './l10n';
import { CATEGORIES, SEVERITIES, type Category, type Finding, type FindingState, type ScanStatus, type Severity, type Tier } from './types';

/** "Today" of every fixture (the mock world is frozen so screenshots and tests are deterministic). */
export const NOW = '2026-11-30T12:16:00+02:00';
export const TODAY = '2026-11-30';
const DAY_MS = 86_400_000;

/* ------------------------------------------------------------------ risk */
/** Weights from CONTEXT.md: Critical 4, High 3, Medium 2, Low 1. Info scores 0 (it is informational only). */
export const RISK_WEIGHTS: Record<Severity, number> = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };
/** THE tier bands (legacy pipeline badge: <=15 / <=35 / <=60 / above); defined once in `src/lib/riskTier.ts`. */
export { RISK_TIER_THRESHOLDS };

/** Findings that count towards the risk score: dismissed findings (temporary / acknowledged / excluded) score 0. */
export const isScoring = (f: Finding): boolean => f.state === 'normal';

export function riskScore(findings: readonly Finding[]): number {
  return findings.reduce((sum, f) => sum + (isScoring(f) ? RISK_WEIGHTS[f.severity] : 0), 0);
}

export function riskTier(score: number, thresholds: TierThresholds = RISK_TIER_THRESHOLDS): Tier {
  return tierForScore(score, thresholds);
}

export interface RiskBreakdownRow {
  severity: Severity;
  count: number;
  weight: number;
  points: number;
}

/** "Why this score": one row per severity plus the dismissed findings that were excluded from the sum. */
export function riskBreakdown(findings: readonly Finding[]): { rows: RiskBreakdownRow[]; total: number; dismissed: number } {
  const rows = SEVERITIES.map((severity) => {
    const count = findings.filter((f) => isScoring(f) && f.severity === severity).length;
    return { severity, count, weight: RISK_WEIGHTS[severity], points: count * RISK_WEIGHTS[severity] };
  });
  return { rows, total: rows.reduce((n, r) => n + r.points, 0), dismissed: findings.filter((f) => !isScoring(f)).length };
}

/* ------------------------------------------------------------------ counts */
export type CountScope = 'all' | 'scoring';

const inScope = (findings: readonly Finding[], scope: CountScope): readonly Finding[] => (scope === 'scoring' ? findings.filter(isScoring) : findings);

export function countBySeverity(findings: readonly Finding[], scope: CountScope = 'all'): Record<Severity, number> {
  const out: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  for (const f of inScope(findings, scope)) out[f.severity] += 1;
  return out;
}

export const CATEGORY_LABELS: Record<Category, L10n> = {
  CSPM: l('תצורת ענן', 'Cloud configuration'),
  EAPM: l('הרשאות עודפות', 'Excessive access'),
  VULN: l('חולשות', 'Vulnerabilities'),
  SECR: l('סודות חשופים', 'Exposed secrets'),
  HSPM: l('תצורת שרתים', 'Host configuration'),
  KSPM: l('תצורת Kubernetes', 'Kubernetes configuration'),
  DSPM: l('נתונים רגישים', 'Sensitive data'),
  NEXP: l('חשיפת רשת', 'Network exposure'),
  EOLM: l('סוף חיים', 'End of life'),
};

export function countByCategory(findings: readonly Finding[], scope: CountScope = 'all'): Array<{ category: Category; label: L10n; count: number }> {
  const counts = new Map<Category, number>(CATEGORIES.map((c) => [c, 0]));
  for (const f of inScope(findings, scope)) counts.set(f.category, (counts.get(f.category) ?? 0) + 1);
  return [...counts.entries()]
    .filter(([, count]) => count > 0)
    .map(([category, count]) => ({ category, label: CATEGORY_LABELS[category], count }))
    .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category));
}

export function countByState(findings: readonly Finding[]): Record<FindingState, number> & { looseMatch: number } {
  const out = { normal: 0, temporary: 0, acknowledged: 0, excluded: 0, looseMatch: 0 };
  for (const f of findings) {
    out[f.state] += 1;
    if (f.looseMatch) out.looseMatch += 1;
  }
  return out;
}

export function countByOwner(findings: readonly Finding[]): Array<{ owner: string; count: number }> {
  const m = new Map<string, number>();
  for (const f of findings) m.set(f.owner, (m.get(f.owner) ?? 0) + 1);
  return [...m.entries()].map(([owner, count]) => ({ owner, count })).sort((a, b) => b.count - a.count || a.owner.localeCompare(b.owner));
}

/* ------------------------------------------------------------------ grouping, sorting, filtering */
export const SEVERITY_RANK: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };

export function sortBySeverity<T extends { severity: Severity; id: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.id.localeCompare(b.id));
}

export function groupBySeverity<T extends { severity: Severity; id: string }>(items: readonly T[], includeEmpty = false): Array<{ severity: Severity; items: T[] }> {
  const sorted = sortBySeverity(items);
  return SEVERITIES.map((severity) => ({ severity, items: sorted.filter((i) => i.severity === severity) })).filter((g) => includeEmpty || g.items.length > 0);
}

export interface FindingFilter {
  query?: string;
  severities?: readonly Severity[];
  categories?: readonly Category[];
  states?: readonly FindingState[];
  owner?: string;
  /** Acknowledged findings are hidden everywhere unless explicitly requested. Default false. */
  includeAcknowledged?: boolean;
}

export function filterFindings(findings: readonly Finding[], filter: FindingFilter = {}): Finding[] {
  const q = filter.query?.trim().toLowerCase();
  return findings.filter((f) => {
    if (!filter.includeAcknowledged && f.state === 'acknowledged' && !filter.states?.includes('acknowledged')) return false;
    if (filter.severities?.length && !filter.severities.includes(f.severity)) return false;
    if (filter.categories?.length && !filter.categories.includes(f.category)) return false;
    if (filter.states?.length && !filter.states.includes(f.state)) return false;
    if (filter.owner && f.owner !== filter.owner) return false;
    if (q && !`${f.id} ${f.title} ${f.owner} ${f.description}`.toLowerCase().includes(q)) return false;
    return true;
  });
}

/** Everything the findings page header needs in one call (no screen should recompute these). */
export function summarize(findings: readonly Finding[]) {
  const score = riskScore(findings);
  return {
    total: findings.length,
    severity: countBySeverity(findings),
    scoringSeverity: countBySeverity(findings, 'scoring'),
    categories: countByCategory(findings),
    states: countByState(findings),
    risk: score,
    tier: riskTier(score),
  };
}

/* ------------------------------------------------------------------ scans */
/** Within this many days of the due date a product is "due this month" (backend `_pipeline_status`: next due within 30 days). */
export const DUE_SOON_DAYS = PIPELINE_DUE_SOON_DAYS;

export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(toIso) - Date.parse(fromIso)) / DAY_MS);
}

export function addDays(iso: string, days: number): string {
  return new Date(Date.parse(iso) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Calendar-month addition with day clamping (backend `_add_months`: Jan 31 + 1 month = Feb 28/29). */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number) as [number, number, number];
  const total = m - 1 + months;
  const year = y + Math.floor(total / 12);
  const month = (total % 12) + 1;
  const day = Math.min(d, new Date(Date.UTC(year, month, 0)).getUTCDate());
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Pipeline status of a product. `lastPublishedAt` is the date of the last PUBLISHED version (a draft never counts);
 * `frequency` is monthly / quarterly / annual. overdue = next due before today, due this month = within 30 days.
 */
export function scanDue(lastPublishedAt: string | null, frequency: ScanFrequency, today: string = TODAY): { status: ScanStatus; daysOverdue: number | null; nextDue: string | null } {
  if (!lastPublishedAt) return { status: 'noScans', daysOverdue: null, nextDue: null };
  const nextDue = addMonths(lastPublishedAt, SCAN_FREQUENCY_MONTHS[frequency]);
  const daysOverdue = daysBetween(nextDue, today);
  const status: ScanStatus = daysOverdue > 0 ? 'overdue' : daysOverdue >= -DUE_SOON_DAYS ? 'dueThisMonth' : 'ok';
  return { status, daysOverdue, nextDue };
}

/** Length in days of one scan period starting at `lastPublishedAt` (calendar months, so 28-31 days per month); a fresh product counts 30 days per month. */
export function scanPeriodDays(lastPublishedAt: string | null, frequency: ScanFrequency): number {
  const months = SCAN_FREQUENCY_MONTHS[frequency];
  return lastPublishedAt ? daysBetween(lastPublishedAt, addMonths(lastPublishedAt, months)) : months * 30;
}

export function countByScanStatus<T extends { status: ScanStatus }>(rows: readonly T[]): Record<ScanStatus, number> {
  const out: Record<ScanStatus, number> = { overdue: 0, dueThisMonth: 0, ok: 0, noScans: 0 };
  for (const r of rows) out[r.status] += 1;
  return out;
}

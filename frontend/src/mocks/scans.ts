import type { ScanResult } from './types';

/** Server-side Wiz scans into a draft (pipeline). One ok, one partial (failed query types), one running, one failed. */
export const SCAN_RESULTS: readonly ScanResult[] = [
  {
    id: 'scan-2026-11-14-portal',
    productId: 'customer-portal',
    startedAt: '2026-11-14T08:02:11+02:00',
    finishedAt: '2026-11-14T08:09:40+02:00',
    status: 'done',
    fetched: 148,
    imported: 16,
    excludedByRules: 117,
    skippedRules: [],
    rulesLoadFailed: false,
    queryTypes: [
      { type: 'issues', status: 'ok', count: 31 },
      { type: 'configurationFindings', status: 'ok', count: 62 },
      { type: 'vulnerabilityFindings', status: 'ok', count: 40 },
      { type: 'hostConfigurationRuleAssessments', status: 'ok', count: 9 },
      { type: 'secretInstances', status: 'ok', count: 0 },
      { type: 'excessiveAccessFindings', status: 'ok', count: 6 },
    ],
    draftVersion: '1.4',
    triggeredBy: 'רוני לוי',
  },
  {
    id: 'scan-2026-11-28-payments',
    productId: 'payments-platform',
    startedAt: '2026-11-28T10:30:05+02:00',
    finishedAt: '2026-11-28T10:52:48+02:00',
    status: 'partial',
    fetched: 412,
    imported: 60,
    excludedByRules: 288,
    skippedRules: [
      { ruleId: 'rule-007', reason: 'ביטוי רגולרי לא תקין: חסר סוגר' },
      { ruleId: 'rule-011', reason: 'הכלל מוגדר עבור שדה path שאינו נתמך בסוג השאילתה' },
    ],
    rulesLoadFailed: false,
    queryTypes: [
      { type: 'issues', status: 'ok', count: 94 },
      { type: 'configurationFindings', status: 'ok', count: 171 },
      { type: 'vulnerabilityFindings', status: 'ok', count: 88 },
      { type: 'hostConfigurationRuleAssessments', status: 'ok', count: 33 },
      { type: 'dataFindingsV2', status: 'failed', count: 0, error: 'Wiz API returned 429 (rate limited) after 3 retries' },
      { type: 'secretInstances', status: 'ok', count: 12 },
      { type: 'excessiveAccessFindings', status: 'ok', count: 14 },
      { type: 'networkExposures', status: 'skipped', count: 0 },
      { type: 'endOfLifeFindings', status: 'failed', count: 0, error: 'GraphQL error: field "endOfLifeFindings" timed out' },
    ],
    draftVersion: '2.1',
    triggeredBy: 'דנה כהן',
  },
  {
    id: 'scan-2026-11-30-mobile',
    productId: 'mobile-api',
    startedAt: '2026-11-30T12:05:00+02:00',
    finishedAt: null,
    status: 'running',
    fetched: 96,
    imported: 0,
    excludedByRules: 0,
    skippedRules: [],
    rulesLoadFailed: false,
    queryTypes: [
      { type: 'issues', status: 'ok', count: 58 },
      { type: 'configurationFindings', status: 'ok', count: 38 },
    ],
    draftVersion: null,
    triggeredBy: 'נועה אברהם',
  },
  {
    id: 'scan-2026-11-21-billing',
    productId: 'legacy-billing',
    startedAt: '2026-11-21T07:00:00+02:00',
    finishedAt: '2026-11-21T07:00:42+02:00',
    status: 'failed',
    fetched: 0,
    imported: 0,
    excludedByRules: 0,
    skippedRules: [],
    rulesLoadFailed: true,
    queryTypes: [{ type: 'issues', status: 'failed', count: 0, error: 'Authentication failed: Wiz service account secret expired' }],
    draftVersion: null,
    triggeredBy: 'דנה כהן',
  },
];

export const SCAN_BY_ID: ReadonlyMap<string, ScanResult> = new Map(SCAN_RESULTS.map((s) => [s.id, s]));

export function scansOf(productId: string): ScanResult[] {
  return SCAN_RESULTS.filter((s) => s.productId === productId);
}

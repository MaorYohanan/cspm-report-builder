import { NOW, type Product, type ScanQueryResult, type ScanResult } from '../../../mocks';
import type { ScanStep } from '../../../mocks/ext-products';

/** What a simulated scan found and what the rules did (the shape `scanPlan` returns). */
export interface ScanPlan {
  steps: ScanStep[];
  excludedByRules: number;
  skippedRules: number;
  rulesLoadFailed: boolean;
}

/** Longest query type: the scan is over when the slowest one is. */
export const planDuration = (plan: Pick<ScanPlan, 'steps'>): number => Math.max(1, ...plan.steps.map((s) => s.durationMs));

/** Why a scan cannot start, as the pipeline start-scan route answers it (+ the two client-side cases). */
export type ScanStartError = 'draft_exists' | 'notConfigured' | 'network' | 'generic' | 'noSubscriptions' | 'invalidSubscriptions' | 'notFound';

/** `?scanError=` switch of the mock (the real answers: 501 Wiz not configured, a network failure, any other error text). */
export function forcedScanError(value: string | null): ScanStartError | null {
  return value === '501' ? 'notConfigured' : value === 'network' ? 'network' : value === 'generic' ? 'generic' : null;
}

/** Result of a finished simulated scan. A scan that finished partially or failed keeps its draft (the real scan leaves it for the user to delete). */
export function buildScanResult(base: Pick<ScanResult, 'id' | 'draftVersion' | 'triggeredBy'>, product: Pick<Product, 'id'>, plan: ScanPlan, durationMs: number): ScanResult {
  const queryTypes: ScanQueryResult[] = plan.steps.map((s) => ({ type: s.type, status: s.outcome, count: s.count, ...(s.error ? { error: s.error } : {}) }));
  const failed = queryTypes.filter((q) => q.status === 'failed').length;
  const okCount = queryTypes.filter((q) => q.status === 'ok').length;
  const fetched = queryTypes.reduce((n, q) => n + q.count, 0);
  const status: ScanResult['status'] = okCount === 0 && failed > 0 ? 'failed' : failed > 0 ? 'partial' : 'done';
  return {
    id: base.id,
    productId: product.id,
    startedAt: NOW,
    finishedAt: new Date(Date.parse(NOW) + durationMs).toISOString(),
    status,
    fetched,
    imported: status === 'failed' ? 0 : Math.max(0, Math.round((fetched - plan.excludedByRules) * 0.5)),
    excludedByRules: status === 'failed' ? 0 : plan.excludedByRules,
    skippedRules: Array.from({ length: plan.skippedRules }, (_, i) => ({ ruleId: `rule-${String(7 + i * 4).padStart(3, '0')}`, reason: i === 0 ? 'ביטוי רגולרי לא תקין: חסר סוגר' : 'הכלל מוגדר עבור שדה path שאינו נתמך בסוג השאילתה' })),
    rulesLoadFailed: plan.rulesLoadFailed,
    queryTypes,
    draftVersion: base.draftVersion,
    triggeredBy: base.triggeredBy,
  };
}

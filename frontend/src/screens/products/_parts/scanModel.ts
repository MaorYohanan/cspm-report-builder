import type { MessageKey } from '../../../i18n';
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

/** Title + body (i18n keys) of the banner that explains why a LIVE start-scan failed. The server's own text is never shown. */
export interface ScanErrorTexts {
  title: MessageKey;
  body: MessageKey;
  /** `draft_exists` is a state to resolve (warning); everything else is a failure (danger). */
  tone: 'warning' | 'danger';
}

const GENERIC = 'scr.product-scans.err.generic.title' as const;

/**
 * ApiError -> banner of the scan dialog: 409 `draft_exists` (finish or delete the active draft), 501 (Wiz not configured),
 * 400 (not the product's own subscriptions), 429, 404, 403, network; anything else is the generic failure.
 */
export function scanErrorTexts(e: unknown): ScanErrorTexts {
  const err = typeof e === 'object' && e !== null ? (e as { kind?: string; code?: string }) : {};
  if (err.code === 'draft_exists') return { tone: 'warning', title: 'scr.product-scans.err.draftExists.title', body: 'scr.product-scans.err.draftExists.body' };
  switch (err.kind) {
    case 'notConfigured':
      return { tone: 'danger', title: 'scr.product-scans.err.notConfigured.title', body: 'scr.product-scans.err.notConfigured.body' };
    case 'network':
      return { tone: 'danger', title: 'scr.product-scans.err.network.title', body: 'scr.product-scans.err.network.body' };
    case 'validation':
      return { tone: 'danger', title: 'scr.product-scans.err.invalidSubs.title', body: 'scr.product-scans.err.invalidSubs.body' };
    case 'rateLimit':
      return { tone: 'danger', title: GENERIC, body: 'scr.api.err.rateLimit' };
    case 'forbidden':
      return { tone: 'danger', title: GENERIC, body: 'scr.api.err.forbidden' };
    case 'notFound':
      return { tone: 'danger', title: GENERIC, body: 'scr.api.err.notFound' };
    case 'conflict':
      return { tone: 'danger', title: GENERIC, body: 'scr.api.err.conflict' };
    default:
      return { tone: 'danger', title: GENERIC, body: 'scr.product-scans.err.generic.body' };
  }
}

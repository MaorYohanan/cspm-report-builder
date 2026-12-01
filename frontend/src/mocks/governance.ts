import { FINDINGS } from './findings';
import { PRODUCT_BY_ID, PRODUCTS } from './products';
import type { Category, ExceptionRecord, FilterRule, MemoryEntry } from './types';

/* ------------------------------------------------------------------ exceptions */
/**
 * Shaped like `GET /api/exceptions` (products.py `list_exceptions`): the ACTIVE exceptions of each product's latest PUBLISHED
 * version only (a draft is never read), `kind` is exclude | acknowledge, `temporary` is an independent flag, and the only date is
 * the version's publish day. There is no author and no report version. A product with no published version has no rows (the
 * screen lists those products in a footnote, like the legacy placeholder rows).
 */
const publishedDay = (productId: string): string => PRODUCT_BY_ID.get(productId)?.lastPublishedAt ?? '';
const categoryOf = (findingId: string): Category => findingId.split('-')[0] as Category;

/** The published exceptions of payments-platform are derived from the dismissed findings, so the two views always agree (mock simplification). */
const FROM_FINDINGS: ExceptionRecord[] = FINDINGS.filter((f) => f.exception).map((f, i) => ({
  id: `exc-cur-${String(i + 1).padStart(3, '0')}`,
  kind: f.state === 'acknowledged' ? 'acknowledge' : 'exclude',
  temporary: f.state === 'temporary',
  findingId: f.id,
  title: f.title,
  severity: f.severity,
  category: f.category,
  productId: f.productId,
  reason: f.exception?.reason ?? '',
  publishedAt: publishedDay(f.productId),
}));

type OtherSeed = Omit<ExceptionRecord, 'category' | 'publishedAt'>;
/** Exceptions of other products (cross-product list under Governance). */
const OTHER_SEEDS: OtherSeed[] = [
  { id: 'exc-oth-001', kind: 'exclude', temporary: false, findingId: 'CSPM-120', title: 'Cloud Storage bucket does not have object versioning enabled', severity: 'medium', productId: 'data-lake', reason: 'דליי ביניים זמניים שנמחקים אחרי 7 ימים' },
  { id: 'exc-oth-002', kind: 'acknowledge', temporary: false, findingId: 'EAPM-044', title: 'Service account has excessive permissions: roles/bigquery.admin', severity: 'high', productId: 'data-lake', reason: 'חשבון ה-ETL זקוק להרשאה; הוגבל לקבוצת עבודה אחת' },
  { id: 'exc-oth-003', kind: 'exclude', temporary: true, findingId: 'VULN-031', title: 'Container image with a named vulnerability: nginx 1.21.0', severity: 'high', productId: 'customer-portal', reason: 'שדרוג נדחה עד סוף ינואר בגלל הקפאת שינויים' },
  { id: 'exc-oth-004', kind: 'exclude', temporary: false, findingId: 'HSPM-044', title: 'SSH root login is enabled on host', severity: 'medium', productId: 'legacy-billing', reason: 'מערכת בפרישה; גישה מוגבלת ל-VPN בלבד' },
  { id: 'exc-oth-005', kind: 'acknowledge', temporary: false, findingId: 'EOLM-010', title: 'End-of-life operating system detected: Windows Server 2012 R2', severity: 'info', productId: 'legacy-billing', reason: 'עדכון מתוכנן עם פרישת המערכת ברבעון 2' },
  { id: 'exc-oth-006', kind: 'exclude', temporary: false, findingId: 'CSPM-130', title: 'Default VPC exists in region', severity: 'low', productId: 'mobile-api', reason: 'לא בשימוש; יימחק בפרויקט ניקוי' },
  { id: 'exc-oth-007', kind: 'acknowledge', temporary: true, findingId: 'DSPM-020', title: 'Dataset contains unmasked phone numbers', severity: 'medium', productId: 'analytics-warehouse', reason: 'ממתין להטמעת מסכת נתונים בצינור ה-ETL' },
  { id: 'exc-oth-008', kind: 'exclude', temporary: false, findingId: 'KSPM-040', title: 'Workload does not define liveness probe', severity: 'low', productId: 'auth-gateway', reason: 'ה-probe מוגדר ברמת ה-service mesh' },
  { id: 'exc-oth-009', kind: 'acknowledge', temporary: false, findingId: 'CSPM-140', title: 'Public IP assigned to NAT gateway', severity: 'info', productId: 'mobile-api', reason: 'נדרש ליציאה מאושרת לספק התשלומים' },
  { id: 'exc-oth-010', kind: 'exclude', temporary: false, findingId: 'SECR-030', title: 'Example credentials found in documentation file', severity: 'low', productId: 'customer-portal', reason: 'ערכי דוגמה' },
];
const OTHER: ExceptionRecord[] = OTHER_SEEDS.map((s) => ({ ...s, category: categoryOf(s.findingId), publishedAt: publishedDay(s.productId) }));

export const EXCEPTIONS: readonly ExceptionRecord[] = [...FROM_FINDINGS, ...OTHER];

/** Products with no published version: `/api/exceptions` answers one placeholder row for each (the screen shows them in a footnote). */
export const PRODUCTS_WITHOUT_PUBLISHED: readonly string[] = PRODUCTS.filter((p) => p.lastPublishedAt === null).map((p) => p.id);

/* ------------------------------------------------------------------ filter / exclude rules */
/**
 * Only what `ExcludeRule` stores (models.py): field, operator, pattern, active, created_at. There is no scope, note, author or hit
 * counter. `path` is the legacy plain path rule (created before `title_path` existed): still matched by scans, still editable.
 */
export const FILTER_RULES: readonly FilterRule[] = [
  { id: 'rule-001', type: 'title', operator: 'startsWith', pattern: 'Default network exists', active: true, createdAt: '2026-03-12' },
  { id: 'rule-002', type: 'title', operator: 'contains', pattern: 'Pod Security Standards', active: true, createdAt: '2026-04-02' },
  { id: 'rule-003', type: 'category', operator: 'contains', pattern: 'EOLM', active: false, createdAt: '2026-05-19' },
  { id: 'rule-004', type: 'title+path', operator: 'startsWith', pattern: 'Example credentials found', path: 'docs/', active: true, createdAt: '2026-06-01' },
  { id: 'rule-005', type: 'title+resource', operator: 'contains', pattern: 'Compute instance has an external IP', resource: 'bastion-', active: true, createdAt: '2026-06-20' },
  { id: 'rule-006', type: 'title+namespace', operator: 'regex', pattern: '^Pod uses the default namespace$', namespace: '^(kube-system|default)$', active: true, createdAt: '2026-07-08' },
  { id: 'rule-007', type: 'title', operator: 'regex', pattern: '^Cloud (Function|Run) allows unauthenticated invocation(', active: true, createdAt: '2026-08-02' },
  { id: 'rule-008', type: 'category', operator: 'startsWith', pattern: 'DSPM', active: true, createdAt: '2026-08-30' },
  { id: 'rule-009', type: 'title', operator: 'contains', pattern: 'billing export', active: true, createdAt: '2026-09-04' },
  { id: 'rule-010', type: 'title+resource', operator: 'startsWith', pattern: 'Virtual machine with a named vulnerability', resource: 'sandbox-', active: false, createdAt: '2026-09-18' },
  { id: 'rule-011', type: 'title+path', operator: 'contains', pattern: 'Secret found', path: 'node_modules/', active: true, createdAt: '2026-10-03' },
  { id: 'rule-012', type: 'category', operator: 'regex', pattern: '^(CSPM|KSPM)$', active: false, createdAt: '2026-10-15' },
  { id: 'rule-013', type: 'path', operator: 'startsWith', pattern: 'vendor/', active: true, createdAt: '2026-02-04' },
];

/* ------------------------------------------------------------------ product memory */
/** Source values are the backend's (excepted | acknowledged | deleted | temp_excepted); see src/lib/memoryKinds.ts. */
export const MEMORY_ENTRIES: readonly MemoryEntry[] = [
  { id: 'mem-001', productId: 'payments-platform', subscription: 'acme-prod', title: 'service account with owner role on project is not restricted', ruleKey: 'configurationfindings|svc-owner-role', source: 'excepted', reason: 'ממתין למעבר ל-Workload Identity' },
  { id: 'mem-002', productId: 'payments-platform', subscription: 'acme-prod', title: 'external identity federated with administrator role', ruleKey: null, source: 'acknowledged', reason: 'הספק הוא צוות פנימי; הוסכם בוועדת סיכונים' },
  { id: 'mem-003', productId: 'payments-platform', subscription: 'acme-prod', title: 'kubernetes namespace without pod security standards enforcement', ruleKey: null, source: 'excepted', reason: 'מרחבי שמות זמניים של ג׳ובים' },
  { id: 'mem-004', productId: 'payments-platform', subscription: 'acme-prod', title: 'default service account is used by compute instances', ruleKey: null, source: 'deleted', reason: 'סביבת פיתוח זמנית' },
  { id: 'mem-005', productId: 'payments-platform', subscription: 'acme-prod', title: 'cloud armor policy does not use adaptive protection', ruleKey: null, source: 'excepted', reason: 'ללא רישיון Enterprise' },
  { id: 'mem-006', productId: 'payments-platform', subscription: 'acme-prod', title: 'internet-facing container with a named vulnerability log4j-core', ruleKey: 'vulnerabilityfindings|cve-2021-44228', source: 'temp_excepted', reason: 'תיקון מתוכנן בגרסה 3.5' },
  { id: 'mem-007', productId: 'payments-platform', subscription: 'acme-preprod', title: 'hard-coded database password found in application config', ruleKey: null, source: 'excepted', reason: 'מסד בדיקות מבודד' },
  { id: 'mem-008', productId: 'payments-platform', subscription: 'acme-prod', title: 'dns zone does not have dnssec enabled', ruleKey: null, source: 'excepted', reason: 'אזור פרטי' },
  { id: 'mem-009', productId: 'payments-platform', subscription: 'acme-prod', title: 'ssh agent forwarding is enabled on host', ruleKey: null, source: 'deleted', reason: 'לא רלוונטי לאחר פרישת שרת ה-bastion הישן' },
  { id: 'mem-010', productId: 'customer-portal', subscription: 'acme-portal-prod', title: 'container image with a named vulnerability nginx 1.21.0', ruleKey: null, source: 'temp_excepted', reason: 'שדרוג נדחה עד סוף ינואר' },
  { id: 'mem-011', productId: 'customer-portal', subscription: 'acme-portal-prod', title: 'cloud storage bucket allows public access to allusers', ruleKey: null, source: 'acknowledged', reason: 'דלי נכסים סטטיים של האתר' },
  { id: 'mem-012', productId: 'data-lake', subscription: 'acme-data', title: 'service account has excessive permissions bigquery admin', ruleKey: 'excessiveaccessfindings|bigquery-admin', source: 'acknowledged', reason: 'חשבון ה-ETL זקוק להרשאה' },
  { id: 'mem-013', productId: 'data-lake', subscription: 'acme-data', title: 'dataset has no data retention policy', ruleKey: null, source: 'excepted', reason: 'הוזן ידנית עבור סטי נתונים היסטוריים' },
  { id: 'mem-014', productId: 'legacy-billing', subscription: 'acme-billing-legacy', title: 'ssh root login is enabled on host', ruleKey: null, source: 'excepted', reason: 'מערכת בפרישה' },
  { id: 'mem-015', productId: 'mobile-api', subscription: 'acme-mobile-backend', title: 'default vpc exists in region', ruleKey: null, source: 'deleted', reason: 'לא בשימוש' },
  { id: 'mem-016', productId: 'analytics-warehouse', subscription: 'acme-analytics-wh', title: 'dataset contains unmasked phone numbers', ruleKey: null, source: 'temp_excepted', reason: 'ממתין למסכת נתונים' },
];

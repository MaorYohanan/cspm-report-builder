import { FINDINGS } from './findings';
import type { ExceptionKind, ExceptionRecord, FilterRule, MemoryEntry } from './types';

/* ------------------------------------------------------------------ exceptions */
const KIND_BY_STATE: Record<string, ExceptionKind> = { excluded: 'exclude', acknowledged: 'acknowledge', temporary: 'temporary' };

/** Exceptions of the current report are derived from FINDINGS so both views always agree. */
const FROM_FINDINGS: ExceptionRecord[] = FINDINGS.filter((f) => f.exception).map((f, i) => ({
  id: `exc-cur-${String(i + 1).padStart(3, '0')}`,
  kind: KIND_BY_STATE[f.state] ?? 'exclude',
  findingId: f.id,
  title: f.title,
  severity: f.severity,
  productId: f.productId,
  reason: f.exception?.reason ?? '',
  by: f.exception?.by ?? '',
  date: f.exception?.date ?? '',
  ...(f.state === 'temporary' ? { reportVersion: '2.1' } : {}),
}));

/** Exceptions of other products (cross-product list under Governance). */
const OTHER: ExceptionRecord[] = [
  { id: 'exc-oth-001', kind: 'exclude', findingId: 'CSPM-120', title: 'Cloud Storage bucket does not have object versioning enabled', severity: 'medium', productId: 'data-lake', reason: 'דליי ביניים זמניים שנמחקים אחרי 7 ימים', by: 'מיכל ברק', date: '2026-10-21' },
  { id: 'exc-oth-002', kind: 'acknowledge', findingId: 'EAPM-044', title: 'Service account has excessive permissions: roles/bigquery.admin', severity: 'high', productId: 'data-lake', reason: 'חשבון ה-ETL זקוק להרשאה; הוגבל לקבוצת עבודה אחת', by: 'מיכל ברק', date: '2026-10-22' },
  { id: 'exc-oth-003', kind: 'temporary', findingId: 'VULN-031', title: 'Container image with a named vulnerability: nginx 1.21.0', severity: 'high', productId: 'customer-portal', reason: 'שדרוג נדחה עד סוף ינואר בגלל הקפאת שינויים', by: 'רוני לוי', date: '2026-11-14', reportVersion: '1.4' },
  { id: 'exc-oth-004', kind: 'exclude', findingId: 'HSPM-044', title: 'SSH root login is enabled on host', severity: 'medium', productId: 'legacy-billing', reason: 'מערכת בפרישה; גישה מוגבלת ל-VPN בלבד', by: 'דנה כהן', date: '2026-09-15' },
  { id: 'exc-oth-005', kind: 'acknowledge', findingId: 'EOLM-010', title: 'End-of-life operating system detected: Windows Server 2012 R2', severity: 'info', productId: 'legacy-billing', reason: 'עדכון מתוכנן עם פרישת המערכת ברבעון 2', by: 'דנה כהן', date: '2026-09-15' },
  { id: 'exc-oth-006', kind: 'exclude', findingId: 'CSPM-130', title: 'Default VPC exists in region', severity: 'low', productId: 'mobile-api', reason: 'לא בשימוש; יימחק בפרויקט ניקוי', by: 'נועה אברהם', date: '2026-11-09' },
  { id: 'exc-oth-007', kind: 'temporary', findingId: 'DSPM-020', title: 'Dataset contains unmasked phone numbers', severity: 'medium', productId: 'analytics-warehouse', reason: 'ממתין להטמעת מסכת נתונים בצינור ה-ETL', by: 'יובל מזרחי', date: '2026-11-02', reportVersion: '1.8' },
  { id: 'exc-oth-008', kind: 'exclude', findingId: 'KSPM-040', title: 'Workload does not define liveness probe', severity: 'low', productId: 'auth-gateway', reason: 'ה-probe מוגדר ברמת ה-service mesh', by: 'אורי דהן', date: '2026-11-20' },
  { id: 'exc-oth-009', kind: 'acknowledge', findingId: 'CSPM-140', title: 'Public IP assigned to NAT gateway', severity: 'info', productId: 'mobile-api', reason: 'נדרש ליציאה מאושרת לספק התשלומים', by: 'נועה אברהם', date: '2026-08-09' },
  { id: 'exc-oth-010', kind: 'exclude', findingId: 'SECR-030', title: 'Example credentials found in documentation file', severity: 'low', productId: 'internal-tools', reason: 'ערכי דוגמה', by: 'איתי שמש', date: '2026-11-20' },
];

export const EXCEPTIONS: readonly ExceptionRecord[] = [...FROM_FINDINGS, ...OTHER];

/* ------------------------------------------------------------------ filter / exclude rules */
export const FILTER_RULES: readonly FilterRule[] = [
  { id: 'rule-001', type: 'title', operator: 'startsWith', pattern: 'Default network exists', active: true, scope: null, note: 'רשתות ברירת מחדל בסביבות ניסויים', hits: 14, createdBy: 'מיכל ברק', createdAt: '2026-03-12' },
  { id: 'rule-002', type: 'title', operator: 'contains', pattern: 'Pod Security Standards', active: true, scope: 'payments-platform', note: 'ממתין לפרויקט קשיחות', hits: 12, createdBy: 'אורי דהן', createdAt: '2026-04-02' },
  { id: 'rule-003', type: 'category', operator: 'contains', pattern: 'EOLM', active: false, scope: null, note: 'כבוי זמנית: נבחנת מדיניות סוף חיים', hits: 0, createdBy: 'דנה כהן', createdAt: '2026-05-19' },
  { id: 'rule-004', type: 'title+path', operator: 'startsWith', pattern: 'Example credentials found', path: 'docs/', active: true, scope: null, note: 'ערכי דוגמה במסמכים', hits: 5, createdBy: 'איתי שמש', createdAt: '2026-06-01' },
  { id: 'rule-005', type: 'title+resource', operator: 'contains', pattern: 'Compute instance has an external IP', resource: 'bastion-', active: true, scope: 'payments-platform', note: 'שרתי bastion מוגנים ב-IAP', hits: 2, createdBy: 'מיכל ברק', createdAt: '2026-06-20' },
  { id: 'rule-006', type: 'title+namespace', operator: 'regex', pattern: '^Pod uses the default namespace$', namespace: '^(kube-system|default)$', active: true, scope: null, note: 'מרחבי שמות מערכתיים', hits: 27, createdBy: 'אורי דהן', createdAt: '2026-07-08' },
  { id: 'rule-007', type: 'title', operator: 'regex', pattern: '^Cloud (Function|Run) allows unauthenticated invocation(', active: true, scope: null, note: 'הביטוי חסר סוגר: הכלל מדולג בסריקות', hits: 0, createdBy: 'מיכל ברק', createdAt: '2026-08-02' },
  { id: 'rule-008', type: 'category', operator: 'startsWith', pattern: 'DSPM', active: true, scope: 'data-lake', note: 'סיווג נתונים נסקר בנפרד', hits: 38, createdBy: 'נועה אברהם', createdAt: '2026-08-30' },
  { id: 'rule-009', type: 'title', operator: 'contains', pattern: 'billing export', active: true, scope: null, note: 'FinOps, לא אבטחה', hits: 9, createdBy: 'דנה כהן', createdAt: '2026-09-04' },
  { id: 'rule-010', type: 'title+resource', operator: 'startsWith', pattern: 'Virtual machine with a named vulnerability', resource: 'sandbox-', active: false, scope: null, note: 'סביבת sandbox נסגרה', hits: 0, createdBy: 'איתי שמש', createdAt: '2026-09-18' },
  { id: 'rule-011', type: 'title+path', operator: 'contains', pattern: 'Secret found', path: 'node_modules/', active: true, scope: 'internal-tools', note: 'נתיב אינו נתמך בסוג השאילתה secretInstances', hits: 0, createdBy: 'איתי שמש', createdAt: '2026-10-03' },
  { id: 'rule-012', type: 'category', operator: 'regex', pattern: '^(CSPM|KSPM)$', active: false, scope: 'internal-tools', note: 'כלל רחב מדי, הושבת לאחר בדיקה', hits: 0, createdBy: 'איתי שמש', createdAt: '2026-10-15' },
];

/* ------------------------------------------------------------------ product memory */
export const MEMORY_ENTRIES: readonly MemoryEntry[] = [
  { id: 'mem-001', productId: 'payments-platform', subscription: 'acme-prod', ruleKey: 'service account with owner role on project is not restricted', source: 'exception', reason: 'ממתין למעבר ל-Workload Identity', status: 'stale', looseMatch: false, lastSeen: '2026-08-14', createdAt: '2026-05-08', createdBy: 'דנה כהן' },
  { id: 'mem-002', productId: 'payments-platform', subscription: 'acme-prod', ruleKey: 'external identity federated with administrator role', source: 'exception', reason: 'הספק הוא צוות פנימי; הוסכם בוועדת סיכונים', status: 'active', looseMatch: true, lastSeen: '2026-11-28', createdAt: '2026-11-12', createdBy: 'דנה כהן' },
  { id: 'mem-003', productId: 'payments-platform', subscription: 'acme-prod', ruleKey: 'kubernetes namespace without pod security standards enforcement', source: 'exception', reason: 'מרחבי שמות זמניים של ג׳ובים', status: 'active', looseMatch: true, lastSeen: '2026-11-28', createdAt: '2026-08-14', createdBy: 'אורי דהן' },
  { id: 'mem-004', productId: 'payments-platform', subscription: 'acme-prod', ruleKey: 'default service account is used by compute instances', source: 'delete', reason: 'סביבת פיתוח זמנית', status: 'active', looseMatch: true, lastSeen: '2026-11-28', createdAt: '2026-08-14', createdBy: 'יובל מזרחי' },
  { id: 'mem-005', productId: 'payments-platform', subscription: 'acme-prod', ruleKey: 'cloud armor policy does not use adaptive protection', source: 'exception', reason: 'ללא רישיון Enterprise', status: 'active', looseMatch: true, lastSeen: '2026-11-28', createdAt: '2026-11-05', createdBy: 'מיכל ברק' },
  { id: 'mem-006', productId: 'payments-platform', subscription: 'acme-prod', ruleKey: 'internet-facing container with a named vulnerability log4j-core', source: 'temp_excepted', reason: 'תיקון מתוכנן בגרסה 3.5', status: 'tempConsumed', looseMatch: false, lastSeen: '2026-08-14', createdAt: '2026-08-14', createdBy: 'דנה כהן' },
  { id: 'mem-007', productId: 'payments-platform', subscription: 'acme-preprod', ruleKey: 'hard-coded database password found in application config', source: 'exception', reason: 'מסד בדיקות מבודד', status: 'active', looseMatch: false, lastSeen: '2026-11-28', createdAt: '2026-11-05', createdBy: 'איתי שמש' },
  { id: 'mem-008', productId: 'payments-platform', subscription: 'acme-prod', ruleKey: 'dns zone does not have dnssec enabled', source: 'exception', reason: 'אזור פרטי', status: 'active', looseMatch: false, lastSeen: '2026-11-28', createdAt: '2026-02-20', createdBy: 'מיכל ברק' },
  { id: 'mem-009', productId: 'payments-platform', subscription: 'acme-prod', ruleKey: 'ssh agent forwarding is enabled on host', source: 'delete', reason: 'לא רלוונטי לאחר פרישת שרת ה-bastion הישן', status: 'stale', looseMatch: false, lastSeen: '2026-05-08', createdAt: '2026-05-08', createdBy: 'איתי שמש' },
  { id: 'mem-010', productId: 'customer-portal', subscription: 'acme-portal-prod', ruleKey: 'container image with a named vulnerability nginx 1.21.0', source: 'temp_excepted', reason: 'שדרוג נדחה עד סוף ינואר', status: 'active', looseMatch: false, lastSeen: '2026-11-14', createdAt: '2026-11-14', createdBy: 'רוני לוי' },
  { id: 'mem-011', productId: 'customer-portal', subscription: 'acme-portal-prod', ruleKey: 'cloud storage bucket allows public access to allusers', source: 'exception', reason: 'דלי נכסים סטטיים של האתר', status: 'active', looseMatch: false, lastSeen: '2026-11-14', createdAt: '2026-06-02', createdBy: 'רוני לוי' },
  { id: 'mem-012', productId: 'data-lake', subscription: 'acme-data', ruleKey: 'service account has excessive permissions bigquery admin', source: 'exception', reason: 'חשבון ה-ETL זקוק להרשאה', status: 'active', looseMatch: false, lastSeen: '2026-11-24', createdAt: '2026-10-22', createdBy: 'מיכל ברק' },
  { id: 'mem-013', productId: 'data-lake', subscription: 'acme-data', ruleKey: 'dataset has no data retention policy', source: 'manual', reason: 'הוזן ידנית עבור סטי נתונים היסטוריים', status: 'stale', looseMatch: false, lastSeen: '2026-07-21', createdAt: '2026-07-21', createdBy: 'מיכל ברק' },
  { id: 'mem-014', productId: 'legacy-billing', subscription: 'acme-billing-legacy', ruleKey: 'ssh root login is enabled on host', source: 'exception', reason: 'מערכת בפרישה', status: 'active', looseMatch: true, lastSeen: '2026-09-15', createdAt: '2026-09-15', createdBy: 'דנה כהן' },
  { id: 'mem-015', productId: 'mobile-api', subscription: 'acme-mobile-backend', ruleKey: 'default vpc exists in region', source: 'delete', reason: 'לא בשימוש', status: 'active', looseMatch: false, lastSeen: '2026-11-09', createdAt: '2026-11-09', createdBy: 'נועה אברהם' },
  { id: 'mem-016', productId: 'analytics-warehouse', subscription: 'acme-analytics-wh', ruleKey: 'dataset contains unmasked phone numbers', source: 'temp_excepted', reason: 'ממתין למסכת נתונים', status: 'tempConsumed', looseMatch: false, lastSeen: '2026-08-31', createdAt: '2026-08-31', createdBy: 'יובל מזרחי' },
];

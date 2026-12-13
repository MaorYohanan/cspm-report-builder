import { AUDIT_ENTITY_BY_ACTION, type AuditAction, type AuditDetails } from '../lib/auditVocabulary';
import type { AuditEvent, Category, OrgTemplate, Role, UserRecord } from './types';

/* ------------------------------------------------------------------ users and roles */
/** Real fields only: id, email, role, created_at (`GET /api/users`). */
export const USERS: readonly UserRecord[] = [
  { id: 'u-01', email: 'dana.cohen@acme.example', role: 'admin', createdAt: '2026-01-05T08:00:00Z' },
  { id: 'u-02', email: 'roni.levi@acme.example', role: 'editor', createdAt: '2026-01-05T08:05:00Z' },
  { id: 'u-03', email: 'itai.shemesh@acme.example', role: 'editor', createdAt: '2026-02-11T09:30:00Z' },
  { id: 'u-04', email: 'michal.barak@acme.example', role: 'editor', createdAt: '2026-02-11T09:32:00Z' },
  { id: 'u-05', email: 'uri.dahan@acme.example', role: 'editor', createdAt: '2026-03-02T10:00:00Z' },
  { id: 'u-06', email: 'noa.abraham@acme.example', role: 'editor', createdAt: '2026-04-19T07:45:00Z' },
  { id: 'u-07', email: 'yuval.mizrahi@acme.example', role: 'editor', createdAt: '2026-05-06T12:10:00Z' },
  { id: 'u-08', email: 'shira.alon@acme.example', role: 'viewer', createdAt: '2026-06-23T13:00:00Z' },
  { id: 'u-09', email: 'amit.friedman@acme.example', role: 'viewer', createdAt: '2026-07-14T09:20:00Z' },
  { id: 'u-10', email: 'break-glass@acme.example', role: 'admin', createdAt: '2026-01-05T07:55:00Z' },
];

export interface RoleInfo {
  id: Role;
  /** Capabilities, used by the role-gating mock (`useScreenState().role`). */
  canWrite: boolean;
  canAdmin: boolean;
  label: { he: string; en: string };
  description: { he: string; en: string };
}

export const ROLE_INFO: readonly RoleInfo[] = [
  { id: 'admin', canWrite: true, canAdmin: true, label: { he: 'מנהל', en: 'Admin' }, description: { he: 'גישה מלאה, כולל משתמשים, תבניות, גיבויים ויומן ביקורת', en: 'Full access including users, templates, backups and the audit log' } },
  { id: 'editor', canWrite: true, canAdmin: false, label: { he: 'עורך', en: 'Editor' }, description: { he: 'יצירה ועריכה של דוחות, מוצרים וחריגים', en: 'Create and edit reports, products and exceptions' } },
  { id: 'viewer', canWrite: false, canAdmin: false, label: { he: 'צופה', en: 'Viewer' }, description: { he: 'קריאה בלבד', en: 'Read-only' } },
];

/* ------------------------------------------------------------------ organisation templates */
const IMPACT: Record<Category, string> = {
  CSPM: 'חשיפה של משאבי ענן עלולה לאפשר גישה לא מורשית לנתוני הארגון.',
  EAPM: 'הרשאות עודפות מאפשרות לתוקף שהשיג זהות אחת להתפשט ולשלוט בסביבה.',
  VULN: 'ניצול החולשה עלול לאפשר הרצת קוד מרחוק ושליטה בשירות.',
  NEXP: 'שירות חשוף לרשת הציבורית מגדיל את משטח התקיפה ומאפשר סריקה וניצול מרחוק.',
  SECR: 'סוד שנחשף מאפשר התחזות לשירות או למשתמש ללא כל אימות נוסף.',
  HSPM: 'תצורת שרת חלשה מקלה על תוקף להסלים הרשאות לאחר חדירה ראשונית.',
  KSPM: 'היעדר בקרות ברמת האשכול מאפשר לעומס עבודה פרוץ לפגוע בעומסים אחרים.',
  DSPM: 'נתונים רגישים בלתי מוגנים חושפים את הארגון לדליפה ולחבות רגולטורית.',
  EOLM: 'מערכת ללא תמיכה אינה מקבלת תיקוני אבטחה ומהווה נקודת תורפה קבועה.',
};

/** One recommendation per line, like the API's plain-text `recommendations`. */
const RECOMMENDATION: Record<Category, string> = {
  CSPM: 'להגביל את ההגדרה לפי עקרון הנחיצות\nלהפעיל מדיניות ארגונית שמונעת חזרה',
  EAPM: 'להחליף את ההרשאה בתפקיד מותאם עם הרשאות מינימליות\nלבצע סקירה תקופתית',
  VULN: 'לשדרג לגרסה מתוקנת ולפרוס מחדש\nלהפעיל סריקת חולשות בצנרת הפריסה',
  NEXP: 'להסיר את החשיפה הציבורית או להגביל לכתובות מורשות\nלהעביר את השירות מאחורי שער מאומת',
  SECR: 'לבטל את הסוד ולהנפיק חדש\nלשמור סודות ב-Secret Manager במקום בקוד',
  HSPM: 'להחיל את ההקשחה לפי ה-Benchmark\nלהטמיע אותה בתבנית ההתקנה של השרתים',
  KSPM: 'להוסיף אכיפה ברמת מרחב השמות\nלוודא שעומסי העבודה עומדים בה',
  DSPM: 'למסך או להצפין את הנתונים\nלהגביל את הגישה לבעלי צורך עסקי',
  EOLM: 'לתכנן שדרוג לגרסה נתמכת\nבינתיים לבודד את המערכת מהרשת הכללית',
};

/** Real fields only (id, name, category, severity, title, description, impact, recommendations, active, created_at). */
export const ORG_TEMPLATES: readonly OrgTemplate[] = [
  { id: 'tpl-01', name: 'חשיפת דלי ציבורי', category: 'CSPM', severity: 'critical', active: true, title: 'Cloud Storage bucket allows public access', description: 'הדלי פתוח לקריאה לכל משתמש באינטרנט. יש להפעיל Public Access Prevention ולהסיר את ההקצאה.', impact: IMPACT.CSPM, recommendations: RECOMMENDATION.CSPM, createdAt: '2026-10-02' },
  { id: 'tpl-02', name: 'הרשאת Owner לחשבון שירות', category: 'EAPM', severity: 'critical', active: true, title: 'Service account with Owner role', description: 'לחשבון השירות מוקצה תפקיד Owner. יש להחליף בתפקיד מותאם עם הרשאות מינימליות.', impact: IMPACT.EAPM, recommendations: RECOMMENDATION.EAPM, createdAt: '2026-09-14' },
  { id: 'tpl-03', name: 'מפתח פרטי בקוד', category: 'SECR', severity: 'critical', active: true, title: 'Private key found', description: 'נמצא מפתח פרטי בנתיב . יש לבטל את המפתח, להנפיק חדש ולהעביר סודות ל-Secret Manager.', impact: IMPACT.SECR, recommendations: RECOMMENDATION.SECR, createdAt: '2026-08-21' },
  { id: 'tpl-04', name: 'חולשה בקונטיינר חשוף', category: 'VULN', severity: 'high', active: true, title: 'Internet-facing container with a named vulnerability', description: 'בתמונה קיימת החולשה . יש לשדרג את החבילה ולפרוס מחדש.', impact: IMPACT.VULN, recommendations: RECOMMENDATION.VULN, createdAt: '2026-08-21' },
  { id: 'tpl-05', name: 'חומת אש פתוחה לעולם', category: 'CSPM', severity: 'high', active: true, title: 'VPC firewall rules should restrict', description: 'כללי חומת האש מאפשרים גישה מ-0.0.0.0/0. יש להגביל לכתובות מורשות.', impact: IMPACT.CSPM, recommendations: RECOMMENDATION.CSPM, createdAt: '2026-07-30' },
  { id: 'tpl-06', name: 'התחברות root ב-SSH', category: 'HSPM', severity: 'medium', active: true, title: 'SSH root login is enabled', description: 'בשרתים מופעלת התחברות root. יש להגדיר PermitRootLogin no.', impact: IMPACT.HSPM, recommendations: RECOMMENDATION.HSPM, createdAt: '2026-07-30' },
  { id: 'tpl-07', name: 'מרחב שמות ללא אכיפת PSS', category: 'KSPM', severity: 'medium', active: true, title: 'Kubernetes namespace without Pod Security Standards', description: 'במרחבי השמות לא נאכפת מדיניות Pod Security Standards. יש להוסיף תווית enforce.', impact: IMPACT.KSPM, recommendations: RECOMMENDATION.KSPM, createdAt: '2026-06-11' },
  { id: 'tpl-08', name: 'מערכת הפעלה בסוף חיים', category: 'EOLM', severity: 'info', active: true, title: 'End-of-life operating system', description: 'בשרתים פועלת מערכת הפעלה שתמיכתה הסתיימה. יש לשדרג לגרסה נתמכת.', impact: IMPACT.EOLM, recommendations: RECOMMENDATION.EOLM, createdAt: '2026-06-11' },
  { id: 'tpl-09', name: 'נתוני אשראי בצילום מסד נתונים', category: 'DSPM', severity: 'high', active: false, title: 'Sensitive data (credit card numbers)', description: 'הצילום מכיל מספרי כרטיסי אשראי ושותף מחוץ לארגון. יש לבטל את השיתוף.', impact: IMPACT.DSPM, recommendations: RECOMMENDATION.DSPM, createdAt: '2026-05-04' },
  { id: 'tpl-10', name: 'מפתח חשבון שירות ישן', category: 'EAPM', severity: 'high', active: false, title: 'Service account key older than', description: 'מפתח של ישן מ-90 יום. יש להחליף ולהגדיר רוטציה.', impact: IMPACT.EAPM, recommendations: RECOMMENDATION.EAPM, createdAt: '2026-04-18' },
  { id: 'tpl-11', name: 'פורט ניהול חשוף לרשת', category: 'NEXP', severity: 'high', active: true, title: 'Publicly exposed internal admin panel', description: 'לוח הניהול הפנימי נגיש מהאינטרנט. יש להגביל את הגישה לרשת הארגונית או להעביר אותו מאחורי שער מאומת.', impact: IMPACT.NEXP, recommendations: RECOMMENDATION.NEXP, createdAt: '2026-09-04' },
];

/* ------------------------------------------------------------------ audit log */
const DANA = 'dana.cohen@acme.example';
const RONI = 'roni.levi@acme.example';
const ITAI = 'itai.shemesh@acme.example';
const MICHAL = 'michal.barak@acme.example';
const URI = 'uri.dahan@acme.example';
const NOA = 'noa.abraham@acme.example';
const YUVAL = 'yuval.mizrahi@acme.example';

const UA_EDGE = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0';
const UA_CHROME_MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';
const CLIENT: Record<string, { ip: string; ua: string }> = {
  [DANA]: { ip: '10.20.4.17', ua: UA_EDGE },
  [RONI]: { ip: '10.20.4.22', ua: UA_EDGE },
  [ITAI]: { ip: '10.20.4.31', ua: UA_CHROME_MAC },
  [MICHAL]: { ip: '10.20.4.28', ua: UA_EDGE },
  [URI]: { ip: '10.20.4.40', ua: UA_EDGE },
  [NOA]: { ip: '10.20.4.52', ua: UA_CHROME_MAC },
  [YUVAL]: { ip: '10.20.7.9', ua: UA_EDGE },
};

/**
 * Builds one entry shaped like the API: the entity type comes from the action, a system actor has no IP / user agent, the
 * details are an object (the log stores compact JSON text; the API parses it back).
 */
function ev(n: number, at: string, actor: string, action: AuditAction, entityId: string | null, productId: string | null, details: AuditDetails): AuditEvent {
  const client = CLIENT[actor];
  return {
    id: `aud-${String(n).padStart(4, '0')}`,
    at,
    actor,
    action,
    entity: { type: AUDIT_ENTITY_BY_ACTION[action], id: entityId },
    ip: client?.ip ?? null,
    userAgent: client?.ua ?? null,
    productId,
    details,
  };
}

/** Details of a Product Memory write (`upsert_memory_entry` / `delete_memory_entry`). */
const mem = (title: string, subscription: string, source: string, reason: string): AuditDetails => ({ title, subscription, source, reason });
const rule = (field: string, operator: string, pattern: string, active: boolean) => ({ field, operator, pattern, active });

/** Newest first. Only the real actions (`AUDIT_ACTIONS`); scans, logins, exports and 403s are never audited. */
export const AUDIT_EVENTS: readonly AuditEvent[] = [
  ev(30, '2026-11-30T10:02:11Z', DANA, 'exception.temporary', 'Internet-facing container with a named vulnerability: log4j-core 2.14.1', 'payments-platform', mem('Internet-facing container with a named vulnerability: log4j-core 2.14.1', 'acme-prod', 'temp_excepted', 'תיקון בגרסה 3.5')),
  ev(29, '2026-11-30T09:50:00Z', DANA, 'finding.delete', 'Compute instance allows project-wide SSH keys', 'payments-platform', mem('Compute instance allows project-wide SSH keys', 'acme-prod', 'deleted', '')),
  ev(28, '2026-11-29T15:02:00Z', ITAI, 'exception.add', 'Hard-coded database password found in application config', 'payments-platform', mem('Hard-coded database password found in application config', 'acme-preprod', 'excepted', 'מסד בדיקות מבודד')),
  ev(31, '2026-11-29T11:40:00Z', DANA, 'template.update', 'tpl-05', null, { name: 'Open firewall', changed: ['title', 'description'], before: { title: 'VPC firewall rules should be restricted' }, after: { title: 'VPC firewall rules should restrict' } }),
  ev(27, '2026-11-29T08:15:00Z', YUVAL, 'exclude_rule.toggle', '7', null, { before: rule('title', 'contains', 'Default network', true), after: rule('title', 'contains', 'Default network', false) }),
  ev(26, '2026-11-28T08:52:48Z', 'system', 'exception.temporary_consumed', 'Container image with a named vulnerability: nginx 1.19.0', 'customer-portal', { title: 'Container image with a named vulnerability: nginx 1.19.0', subscription: 'acme-portal-prod', source: 'temp_excepted', reason: 'consumed' }),
  ev(32, '2026-11-28T06:10:00Z', DANA, 'template.toggle', 'tpl-09', null, { name: 'Database snapshot with card data', changed: ['active'], before: { active: true }, after: { active: false } }),
  ev(25, '2026-11-27T14:48:00Z', URI, 'exclude_rule.create', '6', null, { after: rule('title', 'startsWith', 'Pod uses the default namespace', true) }),
  ev(33, '2026-11-26T09:30:00Z', DANA, 'user.create', 'u-11', null, { email: 'new.analyst@acme.example', role: 'viewer' }),
  ev(38, '2026-11-26T09:25:00Z', DANA, 'user.password_set', 'u-08', null, { email: 'shira.alon@acme.example', temporary: true }),
  ev(39, '2026-11-26T09:20:00Z', 'shira.alon@acme.example', 'auth.login', 'u-08', null, { method: 'password' }),
  ev(40, '2026-11-26T09:19:00Z', 'shira.alon@acme.example', 'user.password_change', 'u-08', null, { email: 'shira.alon@acme.example', forced: true }),
  ev(41, '2026-11-26T09:12:00Z', 'anonymous', 'auth.login_failed', 'u-02', null, { email: 'roni.levi@acme.example', reason: 'invalid', method: 'password' }),
  ev(42, '2026-11-26T09:10:00Z', 'anonymous', 'auth.locked', 'u-02', null, { email: 'roni.levi@acme.example', minutes: 15 }),
  ev(43, '2026-11-26T09:09:00Z', 'anonymous', 'auth.login_flood', null, null, { scope: 'ip', ip: '198.51.100.7', email: 'roni.levi@acme.example', count: 40, window_minutes: 15 }),
  ev(44, '2026-11-26T09:08:00Z', 'anonymous', 'auth.oauth_denied', null, null, { reason: 'domain_not_allowed', method: 'google' }),
  ev(45, '2026-11-26T09:07:00Z', 'shira.alon@acme.example', 'auth.logout', 'u-08', null, { email: 'shira.alon@acme.example' }),
  ev(46, '2026-11-26T09:06:00Z', DANA, 'wiz.graphql_proxy', 'a1b2c3d4e5f60718', null, { allowed: true, operation: 'query' }),
  ev(47, '2026-11-26T09:05:00Z', DANA, 'wiz.ignore_issue', '3f6c1e2a-0000-4000-8000-000000000001', null, { queryType: 'issues', reason: 'accepted risk', ok: true }),
  ev(48, '2026-11-26T08:50:00Z', DANA, 'user.sessions_revoked', 'u-08', null, { email: 'shira.alon@acme.example', self: false }),
  ev(24, '2026-11-26T07:05:12Z', DANA, 'user.role_change', 'u-08', null, { email: 'shira.alon@acme.example', before: 'editor', after: 'viewer' }),
  ev(23, '2026-11-25T11:22:00Z', MICHAL, 'exception.acknowledge', 'Messages do not contain payment data', 'payments-platform', mem('Messages do not contain payment data', 'acme-prod', 'acknowledged', 'הוכר: הודעות אינן מכילות נתוני תשלום')),
  ev(22, '2026-11-24T09:00:45Z', MICHAL, 'version.publish', '3.0', 'data-lake', { version: '3.0', risk_score: 7 }),
  ev(34, '2026-11-23T10:00:00Z', DANA, 'template.create', 'tpl-11', null, { after: { name: 'Exposed admin port', category: 'NEXP', severity: 'high', title: 'Publicly exposed internal admin panel', active: true } }),
  ev(21, '2026-11-22T06:30:00Z', ITAI, 'exception.temporary', 'SIEM forwarding is not configured on host', 'payments-platform', mem('SIEM forwarding is not configured on host', 'acme-prod', 'temp_excepted', 'חריג זמני עד הטמעת SIEM')),
  ev(20, '2026-11-20T07:00:00Z', URI, 'version.publish', '2.3', 'auth-gateway', { version: '2.3', risk_score: 13 }),
  ev(35, '2026-11-18T12:00:00Z', DANA, 'user.delete', 'u-09', null, { email: 'former.employee@acme.example', role: 'editor' }),
  ev(19, '2026-11-17T08:40:00Z', RONI, 'exception.temporary', 'Service account is used by multiple workloads', 'payments-platform', mem('Service account is used by multiple workloads', 'acme-prod', 'temp_excepted', 'חריג זמני עד מעבר לקבוצות')),
  ev(18, '2026-11-16T07:00:00Z', DANA, 'exclude_rule.update', '4', null, { before: rule('category', 'contains', 'EOLM', true), after: rule('category', 'regex', '^(EOLM|NEXP)$', true) }),
  ev(17, '2026-11-14T06:09:40Z', RONI, 'version.publish', '1.4', 'customer-portal', { version: '1.4', risk_score: 22 }),
  ev(16, '2026-11-12T14:05:00Z', DANA, 'exception.acknowledge', 'External identity federated with administrator role', 'payments-platform', mem('External identity federated with administrator role', 'acme-prod', 'acknowledged', 'הוכר: ספק זהות פנימי')),
  ev(15, '2026-11-10T07:15:00Z', DANA, 'exception.remove', 'Cloud Armor policy does not use adaptive protection', 'payments-platform', { title: 'Cloud Armor policy does not use adaptive protection', subscription: 'acme-prod', source: 'excepted' }),
  ev(14, '2026-11-09T10:00:00Z', NOA, 'version.publish', '4.2', 'mobile-api', { version: '4.2', risk_score: 30 }),
  ev(13, '2026-11-08T05:55:00Z', RONI, 'exception.acknowledge', 'Package is installed but its vulnerable code path is unreachable', 'payments-platform', mem('Package is installed but its vulnerable code path is unreachable', 'acme-prod', 'acknowledged', 'הוכר: אינו פגיע בפועל')),
  ev(12, '2026-11-06T11:30:00Z', YUVAL, 'exception.add', 'Temporary development environment', 'payments-platform', mem('Temporary development environment', 'acme-prod', 'excepted', 'הוחרג: סביבת פיתוח זמנית')),
  ev(11, '2026-11-05T08:05:00Z', ITAI, 'exception.add', 'Isolated test database', 'payments-platform', mem('Isolated test database', 'acme-preprod', 'excepted', 'הוחרג: מסד בדיקות מבודד')),
  ev(10, '2026-11-03T13:45:00Z', MICHAL, 'exception.add', 'Bastion host is protected', 'payments-platform', mem('Bastion host is protected', 'acme-prod', 'excepted', 'הוחרג: מכונת bastion מוגנת')),
  ev(9, '2026-11-02T09:00:00Z', DANA, 'system.backup', 'cspm-backup-2026-11-02-090000.zip', null, { row_counts: { users: 10, products: 8, snapshots: 21, findings: 412, product_memory_entries: 16 } }),
  ev(8, '2026-11-02T07:00:00Z', YUVAL, 'version.publish', '1.8', 'analytics-warehouse', { version: '1.8', risk_score: 27 }),
  ev(7, '2026-10-30T09:12:00Z', DANA, 'product.delete', 'sandbox-poc', 'sandbox-poc', { name: 'sandbox-poc' }),
  ev(6, '2026-10-28T08:00:00Z', DANA, 'version.delete', '2.9', 'data-lake', { version: '2.9', status: 'draft' }),
  ev(5, '2026-10-22T12:00:00Z', MICHAL, 'exception.acknowledge', 'Service account has excessive permissions: roles/bigquery.admin', 'data-lake', mem('Service account has excessive permissions: roles/bigquery.admin', 'acme-data', 'acknowledged', 'הוכר: חשבון ETL')),
  ev(36, '2026-10-20T08:00:00Z', DANA, 'template.delete', 'tpl-12', null, { before: { name: 'Old naming rule', category: 'CSPM', severity: 'low', title: 'Naming convention is not followed', active: false } }),
  ev(37, '2026-10-12T05:30:01Z', DANA, 'user.restore_admin', null, null, { email: DANA, change: 'inserted' }),
  ev(4, '2026-10-12T05:30:00Z', DANA, 'system.restore', null, null, { backup_timestamp: '2026-10-12T05:20:11Z', row_counts: { users: 9, products: 8, snapshots: 19, findings: 377, product_memory_entries: 14 } }),
  ev(3, '2026-09-15T08:00:00Z', DANA, 'version.publish', '5.7', 'legacy-billing', { version: '5.7', risk_score: 45 }),
  ev(2, '2026-08-14T13:20:00Z', RONI, 'version.publish', '2.0', 'payments-platform', { version: '2.0', risk_score: 64 }),
  ev(1, '2026-07-21T09:00:00Z', 'app-token', 'exclude_rule.delete', '3', null, { before: rule('title', 'contains', 'Test', true) }),
];

/** Action keys present in the fixtures (the full vocabulary is `AUDIT_ACTIONS` in `src/lib/auditVocabulary.ts`). */
export const AUDIT_FIXTURE_ACTIONS: readonly AuditAction[] = [...new Set(AUDIT_EVENTS.map((e) => e.action))].sort();

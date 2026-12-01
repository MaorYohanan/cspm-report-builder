import type { AuditEvent, BackupRecord, OrgTemplate, Role, UserRecord } from './types';

/* ------------------------------------------------------------------ users and roles */
export const USERS: readonly UserRecord[] = [
  { id: 'u-01', name: 'דנה כהן', email: 'dana.cohen@acme.example', role: 'admin', active: true, auth: 'google', lastLogin: '2026-11-30T09:41:00+02:00' },
  { id: 'u-02', name: 'רוני לוי', email: 'roni.levi@acme.example', role: 'editor', active: true, auth: 'google', lastLogin: '2026-11-30T08:15:00+02:00' },
  { id: 'u-03', name: 'איתי שמש', email: 'itai.shemesh@acme.example', role: 'editor', active: true, auth: 'google', lastLogin: '2026-11-29T17:02:00+02:00' },
  { id: 'u-04', name: 'מיכל ברק', email: 'michal.barak@acme.example', role: 'editor', active: true, auth: 'google', lastLogin: '2026-11-28T11:30:00+02:00' },
  { id: 'u-05', name: 'אורי דהן', email: 'uri.dahan@acme.example', role: 'editor', active: true, auth: 'google', lastLogin: '2026-11-27T16:48:00+02:00' },
  { id: 'u-06', name: 'נועה אברהם', email: 'noa.abraham@acme.example', role: 'editor', active: true, auth: 'google', lastLogin: '2026-11-30T10:20:00+02:00' },
  { id: 'u-07', name: 'יובל מזרחי', email: 'yuval.mizrahi@acme.example', role: 'editor', active: true, auth: 'google', lastLogin: '2026-11-20T09:00:00+02:00' },
  { id: 'u-08', name: 'שירה אלון', email: 'shira.alon@acme.example', role: 'viewer', active: true, auth: 'google', lastLogin: '2026-11-18T14:12:00+02:00' },
  { id: 'u-09', name: 'עמית פרידמן', email: 'amit.friedman@acme.example', role: 'viewer', active: false, auth: 'google', lastLogin: '2026-08-02T10:00:00+02:00' },
  { id: 'u-10', name: 'חשבון שירות מקומי', email: 'break-glass@acme.example', role: 'admin', active: true, auth: 'local', lastLogin: null },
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
export const ORG_TEMPLATES: readonly OrgTemplate[] = [
  { id: 'tpl-01', name: 'חשיפת דלי ציבורי', category: 'CSPM', severity: 'critical', active: true, titlePattern: 'Cloud Storage bucket allows public access', body: 'הדלי {resource} פתוח לקריאה לכל משתמש באינטרנט. יש להפעיל Public Access Prevention ולהסיר את ההקצאה.', updatedAt: '2026-10-02', updatedBy: 'דנה כהן' },
  { id: 'tpl-02', name: 'הרשאת Owner לחשבון שירות', category: 'EAPM', severity: 'critical', active: true, titlePattern: 'Service account with Owner role', body: 'לחשבון השירות {principal} מוקצה תפקיד Owner. יש להחליף בתפקיד מותאם עם הרשאות מינימליות.', updatedAt: '2026-09-14', updatedBy: 'דנה כהן' },
  { id: 'tpl-03', name: 'מפתח פרטי בקוד', category: 'SECR', severity: 'critical', active: true, titlePattern: 'Private key found', body: 'נמצא מפתח פרטי בנתיב {path}. יש לבטל את המפתח, להנפיק חדש ולהעביר סודות ל-Secret Manager.', updatedAt: '2026-08-21', updatedBy: 'איתי שמש' },
  { id: 'tpl-04', name: 'חולשה בקונטיינר חשוף', category: 'VULN', severity: 'high', active: true, titlePattern: 'Internet-facing container with a named vulnerability', body: 'בתמונה {image} קיימת החולשה {cve}. יש לשדרג את החבילה ולפרוס מחדש.', updatedAt: '2026-08-21', updatedBy: 'אורי דהן' },
  { id: 'tpl-05', name: 'חומת אש פתוחה לעולם', category: 'CSPM', severity: 'high', active: true, titlePattern: 'VPC firewall rules should restrict', body: 'כללי חומת האש {resources} מאפשרים גישה מ-0.0.0.0/0. יש להגביל לכתובות מורשות.', updatedAt: '2026-07-30', updatedBy: 'מיכל ברק' },
  { id: 'tpl-06', name: 'התחברות root ב-SSH', category: 'HSPM', severity: 'medium', active: true, titlePattern: 'SSH root login is enabled', body: 'בשרתים {hosts} מופעלת התחברות root. יש להגדיר PermitRootLogin no.', updatedAt: '2026-07-30', updatedBy: 'איתי שמש' },
  { id: 'tpl-07', name: 'מרחב שמות ללא אכיפת PSS', category: 'KSPM', severity: 'medium', active: true, titlePattern: 'Kubernetes namespace without Pod Security Standards', body: 'במרחבי השמות {namespaces} לא נאכפת מדיניות Pod Security Standards. יש להוסיף תווית enforce.', updatedAt: '2026-06-11', updatedBy: 'אורי דהן' },
  { id: 'tpl-08', name: 'מערכת הפעלה בסוף חיים', category: 'EOLM', severity: 'info', active: true, titlePattern: 'End-of-life operating system', body: 'בשרתים {hosts} פועלת מערכת הפעלה שתמיכתה הסתיימה. יש לשדרג לגרסה נתמכת.', updatedAt: '2026-06-11', updatedBy: 'איתי שמש' },
  { id: 'tpl-09', name: 'נתוני אשראי בצילום מסד נתונים', category: 'DSPM', severity: 'high', active: false, titlePattern: 'Sensitive data (credit card numbers)', body: 'הצילום {snapshot} מכיל מספרי כרטיסי אשראי ושותף מחוץ לארגון. יש לבטל את השיתוף.', updatedAt: '2026-05-04', updatedBy: 'נועה אברהם' },
  { id: 'tpl-10', name: 'מפתח חשבון שירות ישן', category: 'EAPM', severity: 'high', active: false, titlePattern: 'Service account key older than', body: 'מפתח של {principal} ישן מ-90 יום. יש להחליף ולהגדיר רוטציה.', updatedAt: '2026-04-18', updatedBy: 'רוני לוי' },
];

/* ------------------------------------------------------------------ audit log */
const ev = (n: number, at: string, actor: string, role: Role, action: string, type: string, id: string, ip: string, details: string, productId?: string, outcome: AuditEvent['outcome'] = 'success'): AuditEvent => ({
  id: `aud-${String(n).padStart(4, '0')}`,
  at,
  actor,
  role,
  action,
  entity: { type, id },
  ip,
  details,
  ...(productId ? { productId } : {}),
  outcome,
});

/** Newest first. */
export const AUDIT_EVENTS: readonly AuditEvent[] = [
  ev(40, '2026-11-30T12:16:00+02:00', 'דנה כהן', 'admin', 'report.autosave', 'report', 'rep-payments-2.1', '10.20.4.17', 'שמירה אוטומטית של טיוטה 2.1', 'payments-platform'),
  ev(39, '2026-11-30T12:02:11+02:00', 'דנה כהן', 'admin', 'finding.exception_temporary', 'finding', 'VULN-001', '10.20.4.17', 'חריג זמני: תיקון בגרסה 3.5', 'payments-platform'),
  ev(38, '2026-11-30T11:48:30+02:00', 'דנה כהן', 'admin', 'wiz.import', 'report', 'rep-payments-2.1', '10.20.4.17', 'יובאו 60 ממצאים מ-Wiz (acme-prod)', 'payments-platform'),
  ev(37, '2026-11-30T10:20:05+02:00', 'נועה אברהם', 'editor', 'scan.start', 'product', 'mobile-api', '10.20.4.52', 'הופעלה סריקת Wiz בשרת', 'mobile-api'),
  ev(36, '2026-11-30T09:41:00+02:00', 'דנה כהן', 'admin', 'auth.login', 'user', 'u-01', '10.20.4.17', 'התחברות באמצעות Google'),
  ev(35, '2026-11-29T18:12:40+02:00', 'שירה אלון', 'viewer', 'finding.edit', 'finding', 'CSPM-014', '10.20.9.3', 'ניסיון עריכה נחסם: הרשאת צפייה בלבד', 'payments-platform', 'denied'),
  ev(34, '2026-11-29T17:02:00+02:00', 'איתי שמש', 'editor', 'finding.edit', 'finding', 'SECR-001', '10.20.4.31', 'עודכנה עדיפות מ-P2 ל-P1', 'payments-platform'),
  ev(33, '2026-11-28T10:52:48+02:00', 'דנה כהן', 'admin', 'scan.finish', 'product', 'payments-platform', '10.20.4.17', 'סריקה הסתיימה חלקית: 2 סוגי שאילתה נכשלו', 'payments-platform', 'error'),
  ev(32, '2026-11-28T10:30:05+02:00', 'דנה כהן', 'admin', 'scan.start', 'product', 'payments-platform', '10.20.4.17', 'הופעלה סריקת Wiz בשרת', 'payments-platform'),
  ev(31, '2026-11-27T16:48:00+02:00', 'אורי דהן', 'editor', 'rule.create', 'rule', 'rule-006', '10.20.4.40', 'נוצר כלל סינון: Pod uses the default namespace'),
  ev(30, '2026-11-26T09:05:12+02:00', 'דנה כהן', 'admin', 'user.role_change', 'user', 'u-08', '10.20.4.17', 'תפקיד שונה מ-עורך ל-צופה'),
  ev(29, '2026-11-25T13:22:00+02:00', 'מיכל ברק', 'editor', 'finding.exception_acknowledge', 'finding', 'CSPM-072', '10.20.4.28', 'הוכר: הודעות אינן מכילות נתוני תשלום', 'payments-platform'),
  ev(28, '2026-11-24T15:10:00+02:00', 'דנה כהן', 'admin', 'finding.exception_temporary', 'finding', 'VULN-001', '10.20.4.17', 'חריג זמני נוצר', 'payments-platform'),
  ev(27, '2026-11-24T11:00:45+02:00', 'מיכל ברק', 'editor', 'product.publish', 'product_version', 'data-lake@3.0', '10.20.4.28', 'גרסה 3.0 פורסמה', 'data-lake'),
  ev(26, '2026-11-22T08:30:00+02:00', 'איתי שמש', 'editor', 'finding.exception_temporary', 'finding', 'HSPM-012', '10.20.4.31', 'חריג זמני עד הטמעת SIEM', 'payments-platform'),
  ev(25, '2026-11-20T09:00:00+02:00', 'אורי דהן', 'editor', 'product.publish', 'product_version', 'auth-gateway@2.3', '10.20.4.40', 'גרסה 2.3 פורסמה', 'auth-gateway'),
  ev(24, '2026-11-20T08:45:00+02:00', 'איתי שמש', 'editor', 'export.pdf', 'product_version', 'internal-tools@1.0', '10.20.4.31', 'נוצר PDF של טיוטה 1.0', 'internal-tools'),
  ev(23, '2026-11-18T14:12:00+02:00', 'שירה אלון', 'viewer', 'auth.login', 'user', 'u-08', '10.20.9.3', 'התחברות באמצעות Google'),
  ev(22, '2026-11-17T10:40:00+02:00', 'רוני לוי', 'editor', 'finding.exception_temporary', 'finding', 'EAPM-014', '10.20.4.22', 'חריג זמני עד מעבר לקבוצות', 'payments-platform'),
  ev(21, '2026-11-14T08:09:40+02:00', 'רוני לוי', 'editor', 'scan.finish', 'product', 'customer-portal', '10.20.4.22', 'סריקה הסתיימה: 16 ממצאים נוספו לטיוטה 1.4', 'customer-portal'),
  ev(20, '2026-11-14T08:02:11+02:00', 'רוני לוי', 'editor', 'scan.start', 'product', 'customer-portal', '10.20.4.22', 'הופעלה סריקת Wiz בשרת', 'customer-portal'),
  ev(19, '2026-11-12T16:05:00+02:00', 'דנה כהן', 'admin', 'finding.exception_acknowledge', 'finding', 'EAPM-001', '10.20.4.17', 'הוכר: ספק זהות פנימי', 'payments-platform'),
  ev(18, '2026-11-10T09:15:00+02:00', 'דנה כהן', 'admin', 'template.update', 'template', 'tpl-03', '10.20.4.17', 'עודכן טקסט התבנית: מפתח פרטי בקוד'),
  ev(17, '2026-11-09T12:00:00+02:00', 'נועה אברהם', 'editor', 'product.publish', 'product_version', 'mobile-api@4.2', '10.20.4.52', 'גרסה 4.2 פורסמה', 'mobile-api'),
  ev(16, '2026-11-08T07:55:00+02:00', 'רוני לוי', 'editor', 'finding.exception_acknowledge', 'finding', 'VULN-003', '10.20.4.22', 'הוכר: אינו פגיע בפועל', 'payments-platform'),
  ev(15, '2026-11-06T13:30:00+02:00', 'יובל מזרחי', 'editor', 'finding.exclude', 'finding', 'CSPM-071', '10.20.7.9', 'הוחרג: סביבת פיתוח זמנית', 'payments-platform'),
  ev(14, '2026-11-05T10:05:00+02:00', 'איתי שמש', 'editor', 'finding.exclude', 'finding', 'SECR-004', '10.20.4.31', 'הוחרג: מסד בדיקות מבודד', 'payments-platform'),
  ev(13, '2026-11-04T09:20:00+02:00', 'אורי דהן', 'editor', 'finding.exclude', 'finding', 'KSPM-005', '10.20.4.40', 'הוחרג בהתאמה חלקית', 'payments-platform'),
  ev(12, '2026-11-03T15:45:00+02:00', 'מיכל ברק', 'editor', 'finding.exclude', 'finding', 'CSPM-041', '10.20.4.28', 'הוחרג: מכונת bastion מוגנת', 'payments-platform'),
  ev(11, '2026-11-02T11:00:00+02:00', 'דנה כהן', 'admin', 'backup.create', 'backup', 'bak-0005', '10.20.4.17', 'נוצר גיבוי ידני'),
  ev(10, '2026-11-02T09:00:00+02:00', 'יובל מזרחי', 'editor', 'product.publish', 'product_version', 'analytics-warehouse@1.8', '10.20.7.9', 'גרסה 1.8 פורסמה', 'analytics-warehouse'),
  ev(9, '2026-10-30T08:12:00+02:00', 'שירה אלון', 'viewer', 'template.create', 'template', 'tpl-11', '10.20.9.3', 'ניסיון יצירת תבנית נחסם: נדרשת הרשאת מנהל', undefined, 'denied'),
  ev(8, '2026-10-22T14:00:00+02:00', 'מיכל ברק', 'editor', 'finding.exception_acknowledge', 'finding', 'EAPM-044', '10.20.4.28', 'הוכר: חשבון ETL', 'data-lake'),
  ev(7, '2026-10-12T09:30:00+02:00', 'דנה כהן', 'admin', 'user.create', 'user', 'u-09', '10.20.4.17', 'נוצר משתמש עמית פרידמן'),
  ev(6, '2026-10-02T10:10:00+02:00', 'דנה כהן', 'admin', 'product.publish', 'product_version', 'payments-platform@2.0', '10.20.4.17', 'סריקה אחרונה שפורסמה', 'payments-platform'),
  ev(5, '2026-09-15T11:00:00+02:00', 'דנה כהן', 'admin', 'product.publish', 'product_version', 'legacy-billing@5.7', '10.20.4.17', 'גרסה 5.7 פורסמה', 'legacy-billing'),
  ev(4, '2026-09-10T09:00:00+02:00', 'רוני לוי', 'editor', 'product.publish', 'product_version', 'customer-portal@1.3', '10.20.4.22', 'גרסה 1.3 פורסמה', 'customer-portal'),
  ev(3, '2026-08-14T16:20:00+02:00', 'רוני לוי', 'editor', 'product.publish', 'product_version', 'payments-platform@2.0', '10.20.4.22', 'גרסה 2.0 פורסמה', 'payments-platform'),
  ev(2, '2026-08-02T10:00:00+02:00', 'עמית פרידמן', 'viewer', 'auth.login', 'user', 'u-09', '10.20.9.8', 'התחברות אחרונה לפני השבתה'),
  ev(1, '2026-07-21T12:00:00+02:00', 'מיכל ברק', 'editor', 'product.publish', 'product_version', 'data-lake@2.8', '10.20.4.28', 'גרסה 2.8 פורסמה', 'data-lake'),
];

export const AUDIT_ACTIONS: readonly string[] = [...new Set(AUDIT_EVENTS.map((e) => e.action))].sort();

/* ------------------------------------------------------------------ backups */
export const BACKUPS: readonly BackupRecord[] = [
  { id: 'bak-0007', filename: 'app-2026-11-29-2200.db', createdAt: '2026-11-29T22:00:00+02:00', sizeBytes: 48_234_496, kind: 'manual', createdBy: 'דנה כהן', includesWal: true, verified: true },
  { id: 'bak-0006', filename: 'pre-restore-2026-11-15-0910.db', createdAt: '2026-11-15T09:10:00+02:00', sizeBytes: 45_875_200, kind: 'pre-restore', createdBy: 'דנה כהן', includesWal: true, verified: true },
  { id: 'bak-0005', filename: 'app-2026-11-02-1100.db', createdAt: '2026-11-02T11:00:00+02:00', sizeBytes: 44_040_192, kind: 'manual', createdBy: 'דנה כהן', includesWal: true, verified: true },
  { id: 'bak-0004', filename: 'pre-upgrade-2026-10-12-0800.db', createdAt: '2026-10-12T08:00:00+02:00', sizeBytes: 41_943_040, kind: 'pre-upgrade', createdBy: 'דנה כהן', includesWal: false, verified: false },
  { id: 'bak-0003', filename: 'app-2026-09-15-1500.db', createdAt: '2026-09-15T15:00:00+02:00', sizeBytes: 39_845_888, kind: 'manual', createdBy: 'דנה כהן', includesWal: true, verified: true },
  { id: 'bak-0002', filename: 'app-2026-08-14-1700.db', createdAt: '2026-08-14T17:00:00+02:00', sizeBytes: 36_700_160, kind: 'manual', createdBy: 'רוני לוי', includesWal: true, verified: true },
  { id: 'bak-0001', filename: 'app-2026-06-01-0900.db', createdAt: '2026-06-01T09:00:00+02:00', sizeBytes: 29_360_128, kind: 'manual', createdBy: 'דנה כהן', includesWal: false, verified: true },
];

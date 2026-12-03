/**
 * The 10 GENERIC finding templates of the legacy add/edit form (static/js/src/findings.js `findingTemplates`, the entries without
 * `smart`). The text is REPORT CONTENT (Hebrew, as the legacy app writes it into a finding), so it stays as data here, exactly as
 * the legacy file has it: `templates.test.ts` compares it with the legacy source text and fails on any drift.
 * `recs` is one recommendation per line (the legacy textarea).
 */
export interface GenericTemplate {
  category: string;
  title: string;
  severity: string;
  description: string;
  impact: string;
  recs: string;
}

export const GENERIC_TEMPLATES: readonly GenericTemplate[] = [
  { category: "CSPM", title: "S3 Bucket ציבורי עם נתונים רגישים", severity: "critical", description: "זוהה S3 Bucket עם הרשאות גישה ציבוריות המכיל נתונים רגישים.", impact: "חשיפת נתונים רגישים לגורמים לא מורשים, סיכון לדליפת מידע ופגיעה רגולטורית.", recs: "לבטל גישה ציבורית ל-Bucket\nלהפעיל הצפנה Server-Side (SSE-S3/SSE-KMS)\nלהגדיר Bucket Policy מגביל\nלהפעיל S3 Block Public Access" },
  { category: "CSPM", title: "Security Group פתוח לכל העולם (0.0.0.0/0)", severity: "high", description: "זוהה Security Group המאפשר תעבורה נכנסת מכל כתובת IP.", impact: "חשיפת שירותים פנימיים לתקיפות מהאינטרנט, סיכון לגישה לא מורשית.", recs: "להגביל את ה-Security Group לטווחי IP ספציפיים\nלהסיר כללי Inbound עם 0.0.0.0/0\nלהשתמש ב-VPN או Bastion Host לגישה מרחוק" },
  { category: "CSPM", title: "MFA לא מופעל למשתמשי Root/Admin", severity: "critical", description: "חשבונות Root או Admin ללא אימות דו-שלבי (MFA).", impact: "סיכון גבוה לגניבת חשבון ניהולי, גישה מלאה לכל משאבי הענן.", recs: "להפעיל MFA לכל חשבונות Root ו-Admin\nלהשתמש ב-Hardware MFA Token לחשבון Root\nלהגדיר מדיניות ארגונית המחייבת MFA" },
  { category: "CSPM", title: "הצפנה לא מופעלת על אחסון (EBS/Disk)", severity: "medium", description: "זוהו דיסקים (EBS Volumes / Managed Disks) ללא הצפנה.", impact: "נתונים בדיסק חשופים במקרה של גישה פיזית או גניבת Snapshot.", recs: "להפעיל הצפנת ברירת מחדל לכל הדיסקים החדשים\nלהצפין דיסקים קיימים באמצעות Snapshot + Copy with encryption\nלהשתמש ב-KMS Keys מנוהלים" },
  { category: "CSPM", title: "IAM Policy עם הרשאות Admin מלאות (*:*)", severity: "high", description: "זוהתה מדיניות IAM המעניקה הרשאות מלאות (AdministratorAccess או *:*).", impact: "הרשאות יתר מאפשרות גישה בלתי מוגבלת לכל המשאבים, עקרון Least Privilege מופר.", recs: "להחליף ב-IAM Policies ממוקדות לפי תפקיד\nליישם עקרון Least Privilege\nלבצע IAM Access Analyzer לזיהוי הרשאות לא בשימוש" },
  { category: "CSPM", title: "CloudTrail / Audit Logging לא מופעל", severity: "high", description: "שירות רישום פעולות (CloudTrail / Activity Log) לא מופעל או מוגדר חלקית.", impact: "חוסר יכולת לזהות פעילות חשודה, קושי בחקירת אירועים ועמידה ברגולציה.", recs: "להפעיל CloudTrail / Audit Logging בכל האזורים\nלהגדיר שמירה ב-S3 Bucket מוצפן עם Lifecycle Policy\nלהפעיל Log File Validation" },
  { category: "KSPM", title: "Pod רץ עם הרשאות Root", severity: "high", description: "זוהו Pods הרצים עם SecurityContext של root (runAsUser: 0).", impact: "פריצה ל-Pod עם הרשאות root מאפשרת Container Escape ופגיעה ב-Node.", recs: "להגדיר runAsNonRoot: true ב-SecurityContext\nלהשתמש ב-PodSecurityPolicy / PodSecurityStandards\nלהגביל capabilities עם drop: ALL" },
  { category: "NEXP", title: "Database חשוף לאינטרנט", severity: "critical", description: "שירות Database (RDS/SQL/CosmosDB) נגיש ישירות מהאינטרנט.", impact: "חשיפה ישירה של בסיס הנתונים לתקיפות Brute Force, SQL Injection ודליפת מידע.", recs: "להעביר את ה-Database ל-Private Subnet\nלבטל Public Accessibility\nלהגדיר גישה דרך VPN או Private Endpoint בלבד" },
  { category: "VULN", title: "ספריות עם פגיעויות ידועות (CVE)", severity: "high", description: "זוהו ספריות / חבילות תוכנה עם פגיעויות ידועות ברמת חומרה גבוהה.", impact: "ניצול פגיעויות ידועות עלול לאפשר הרצת קוד מרחוק, דליפת מידע או השבתת שירות.", recs: "לעדכן את הספריות לגרסאות מתוקנות\nלהפעיל סריקת פגיעויות אוטומטית ב-CI/CD\nלהגדיר מדיניות חסימה לפגיעויות Critical/High" },
  { category: "DSPM", title: "נתונים רגישים ללא סיווג או הגנה", severity: "medium", description: "זוהו מאגרי נתונים המכילים מידע רגיש (PII/PHI/PCI) ללא סיווג או בקרות הגנה מתאימות.", impact: "חוסר סיווג מקשה על אכיפת מדיניות הגנת מידע ועמידה ברגולציה.", recs: "לבצע סריקת Data Discovery וסיווג אוטומטי\nלהגדיר תגיות סיווג (Classification Tags)\nליישם בקרות גישה מבוססות סיווג" },
];

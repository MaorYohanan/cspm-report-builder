import { SEVERITY_PRIORITY_MAP } from '../lib/priority';
import type { Category, Priority, Severity, TechLine } from './types';

/**
 * Fixture extension owned by the `report-core` screens (Details, Findings, Finding edit, Review). Only ADDS data that the
 * shared fixtures do not carry: smart templates, duplicate pairs, zombies, extra notes, AI sample texts.
 * Finding ids refer to FINDINGS. Never import this from another owner's screen.
 */

/* ------------------------------------------------------------------ priorities */
/** Priority a new finding gets from its severity until the user sets one by hand. */
export const PRIORITY_BY_SEVERITY: Record<Severity, Priority> = { critical: SEVERITY_PRIORITY_MAP.critical, high: SEVERITY_PRIORITY_MAP.high, medium: SEVERITY_PRIORITY_MAP.medium, low: SEVERITY_PRIORITY_MAP.low, info: '' };

/* ------------------------------------------------------------------ smart templates */
export interface SmartTemplate {
  id: string;
  /** Organisation templates are marked with a star in the picker. */
  org: boolean;
  name: string;
  category: Category;
  severity: Severity;
  title: string;
  description: string;
  impact: string;
  recommendations: string[];
  technical: TechLine[];
}

export const BUILTIN_TEMPLATES: readonly SmartTemplate[] = [
  {
    id: 'bt-secr-key',
    org: false,
    name: '[SECR] Private Key',
    category: 'SECR',
    severity: 'critical',
    title: 'Private key found in repository file',
    description: 'נמצא מפתח פרטי בקובץ בתוך מאגר הקוד. המפתח פעיל ומאפשר גישה למשאבים מוגנים ללא הזדהות נוספת.',
    impact: 'כל מי שיש לו גישה לקוד יכול להשתמש במפתח ולהתחבר למערכות הייצור.',
    recommendations: ['לבטל את המפתח מיידית ולהנפיק מפתח חדש', 'להעביר סודות ל-Secret Manager', 'להפעיל סריקת סודות ב-pipeline'],
    technical: [
      { label: 'Path', value: '' },
      { label: 'Repository', value: '' },
    ],
  },
  {
    id: 'bt-cspm-bucket',
    org: false,
    name: '[CSPM] Public bucket',
    category: 'CSPM',
    severity: 'critical',
    title: 'Cloud Storage bucket allows public access to allUsers',
    description: 'הדלי פתוח לקריאה לכל משתמש באינטרנט דרך הקצאת allUsers.',
    impact: 'דליפת קבצים רגישים של לקוחות לאינטרנט הפתוח.',
    recommendations: ['להפעיל Public Access Prevention ברמת הארגון', 'להסיר את הקצאת allUsers', 'לבדוק ביומני הגישה אם נעשתה גישה חיצונית'],
    technical: [
      { label: 'Bucket', value: '' },
      { label: 'Project', value: '' },
    ],
  },
  {
    id: 'bt-cspm-fw',
    org: false,
    name: '[CSPM] Open firewall rule',
    category: 'CSPM',
    severity: 'high',
    title: 'VPC firewall rules should restrict access to sensitive ports from the public internet',
    description: 'נמצאו כללי חומת אש המאפשרים גישה מכל כתובת (0.0.0.0/0) לפורטים רגישים.',
    impact: 'חשיפה של שירותי ניהול ומסדי נתונים לניסיונות התחברות מהאינטרנט.',
    recommendations: ['להגביל את טווחי המקור לכתובות מורשות', 'להשתמש ב-IAP לגישת ניהול'],
    technical: [
      { label: 'Rules', value: '' },
      { label: 'Network', value: '' },
    ],
  },
  {
    id: 'bt-eapm-owner',
    org: false,
    name: '[EAPM] Owner role',
    category: 'EAPM',
    severity: 'critical',
    title: 'Service account with Owner role on project is not restricted',
    description: 'לחשבון השירות מוקצה תפקיד Owner ברמת הפרויקט.',
    impact: 'פגיעה בחשבון השירות מאפשרת השתלטות על הפרויקט כולו.',
    recommendations: ['להחליף בתפקיד מותאם עם הרשאות מינימליות', 'להפעיל Workload Identity'],
    technical: [
      { label: 'Principal', value: '' },
      { label: 'Role', value: 'roles/owner' },
    ],
  },
  {
    id: 'bt-vuln-log4j',
    org: false,
    name: '[VULN] Named vulnerability',
    category: 'VULN',
    severity: 'high',
    title: 'Internet-facing container with a named vulnerability',
    description: 'בתמונת הקונטיינר קיימת חולשה מוכרת והשירות חשוף לאינטרנט.',
    impact: 'הרצת קוד מרחוק על שירות חשוף.',
    recommendations: ['לשדרג את החבילה לגרסה מתוקנת', 'לבנות מחדש את התמונה ולפרוס'],
    technical: [
      { label: 'Image', value: '' },
      { label: 'CVE', value: '' },
    ],
  },
  {
    id: 'bt-hspm-ssh',
    org: false,
    name: '[HSPM] SSH root login',
    category: 'HSPM',
    severity: 'medium',
    title: 'SSH root login is enabled on host',
    description: 'בשרת מופעלת התחברות ישירה כמשתמש root דרך SSH.',
    impact: 'משתמש root חשוף לניחוש סיסמאות ואין מעקב אישי אחר הפעולות.',
    recommendations: ['להגדיר PermitRootLogin no', 'לנהל גישה דרך משתמשים אישיים ו-sudo'],
    technical: [{ label: 'Host', value: '' }],
  },
  {
    id: 'bt-kspm-priv',
    org: false,
    name: '[KSPM] Privileged container',
    category: 'KSPM',
    severity: 'high',
    title: 'Container is running in privileged mode',
    description: 'הקונטיינר רץ במצב privileged ומקבל גישה כמעט מלאה למארח.',
    impact: 'בריחה מהקונטיינר מאפשרת שליטה בצומת כולו.',
    recommendations: ['להסיר את securityContext.privileged', 'להגדיר רק את ה-capabilities הנדרשות'],
    technical: [
      { label: 'Namespace', value: '' },
      { label: 'Workload', value: '' },
    ],
  },
  {
    id: 'bt-eolm-os',
    org: false,
    name: '[EOLM] End-of-life OS',
    category: 'EOLM',
    severity: 'info',
    title: 'End-of-life operating system detected',
    description: 'בשרתים פועלת מערכת הפעלה שתמיכתה הסתיימה.',
    impact: 'אין עדכוני אבטחה למערכת ההפעלה.',
    recommendations: ['לשדרג לגרסה נתמכת'],
    technical: [{ label: 'Hosts', value: '' }],
  },
];

/* ------------------------------------------------------------------ duplicates */
export interface DuplicatePair {
  a: string;
  b: string;
  /** 0..1 title similarity as the (mock) detector reports it. */
  similarity: number;
}

export const DUPLICATE_PAIRS: readonly DuplicatePair[] = [
  { a: 'EAPM-011', b: 'EAPM-012', similarity: 0.86 },
  { a: 'VULN-004', b: 'VULN-007', similarity: 0.78 },
  { a: 'KSPM-005', b: 'KSPM-010', similarity: 0.64 },
];

/* ------------------------------------------------------------------ baseline / regression (Review) */
export interface Zombie {
  findingId: string;
  /** Last published version in which it was still open. */
  lastOpenIn: string;
  /** Version in which it was absent (closed). */
  closedIn: string;
}

/** Findings that were closed in an earlier version and are open again in the current draft. */
export const ZOMBIES: readonly Zombie[] = [
  { findingId: 'EAPM-004', lastOpenIn: '1.1', closedIn: '2.0' },
  { findingId: 'CSPM-021', lastOpenIn: '1.1', closedIn: '2.0' },
  { findingId: 'HSPM-004', lastOpenIn: '1.0', closedIn: '2.0' },
];

/* ------------------------------------------------------------------ notes */
export interface SeedNote {
  author: string;
  at: string;
  text: string;
}

export const EXTRA_NOTES: Readonly<Record<string, readonly SeedNote[]>> = {
  'EAPM-003': [
    { author: 'דנה כהן', at: '2026-11-27T10:20:00+02:00', text: 'לתאם עם צוות הפלטפורמה לפני ההסרה, יש תלות בצינור הפריסה.' },
    { author: 'רוני לוי', at: '2026-11-28T16:05:00+02:00', text: 'נוצר תפקיד מותאם בסביבת ההכנה לייצור, ממתין לבדיקה.' },
  ],
  'SECR-001': [{ author: 'איתי שמש', at: '2026-11-26T09:40:00+02:00', text: 'המפתח בוטל, ממתין להנפקת מפתח חלופי לשרת ה-bastion.' }],
};

/* ------------------------------------------------------------------ AI samples (deterministic, no network) */
export const AI_MODEL = 'Gemini 2.5 Pro';

export const AI_SUMMARY_VARIANTS: readonly string[] = [
  'סריקת פלטפורמת התשלומים מצאה 31 ממצאים פעילים שנספרים בציון הסיכון. שלושה מהם קריטיים: הרשאת Owner לחשבון שירות, מפתח פרטי בקוד המקור וחשיפה ציבורית של דלי ייצוא.\n\nביחס לגרסה 2.0 הציון ירד, בעיקר בזכות סגירת שני ממצאים בחומרה גבוהה והוצאה מתועדת של 29 ממצאים. עם זאת, שלושה ממצאים שנסגרו בעבר חזרו, ומומלץ לבדוק את תהליך הפריסה שגרם לכך.\n\nמומלץ לטפל בממצאים הקריטיים לפני הפרסום ולקבוע סקירת הרשאות רבעונית.',
  'הדוח מסכם סריקה של סביבות הייצור וההכנה לייצור. ציון הסיכון הנוכחי הוא 55 (דרגה 3). הממצאים החמורים ביותר קשורים להרשאות עודפות ולחשיפת נתונים וסודות.\n\nהמלצתנו: לסגור את שלושת הממצאים הקריטיים בתוך שבועיים, להחליף חשבונות שירות רחבי הרשאות בתפקידים מותאמים, ולהפעיל סריקת סודות אוטומטית בצינור הפריסה.',
];

export interface TopicSuggestion {
  id: string;
  title: string;
  body: string;
}

export const AI_TOPIC_SUGGESTIONS: readonly TopicSuggestion[] = [
  { id: 'ts-1', title: 'ממצאים שחזרו אחרי סגירה', body: 'שלושה ממצאים שנסגרו בגרסה 2.0 נפתחו מחדש בגרסה זו. מומלץ לוודא שהתיקון נכנס לתבניות התשתית ולא רק לסביבה הקיימת.' },
  { id: 'ts-2', title: 'תלות בחריגים זמניים', body: 'שמונה ממצאים מוחרגים זמנית עד הדוח הבא. יש לוודא שלכל אחד מהם יש תאריך תיקון מחייב.' },
  { id: 'ts-3', title: 'סביבות ללא בעלים מוגדר', body: 'מספר ממצאים בסביבת ההכנה לייצור הוקצו לבעלים כלליים. מומלץ לשייך אחראי אישי לכל ממצא בחומרה גבוהה.' },
];

/** Marker the legacy enrichment puts in front of an AI remediation summary (`recs[0]`), so a second run skips the finding. */
export const AI_RECS_MARK = '🤖';

/** Findings that were temporarily excepted in the PREVIOUS report and are active again (legacy `_wasTempActioned`, reminder banner). */
export const WAS_TEMP_ACTIONED_IDS: readonly string[] = ['EAPM-004', 'CSPM-021'];

/** Deterministic stand-in for `/api/summarize-remediation`: a one-line Hebrew summary of the remediation steps. */
export function mockSummarizeRemediation(recommendations: readonly string[]): string {
  const first = (recommendations[0] ?? '').replace(/\s+/g, ' ').trim().replace(/[.:]$/, '');
  const more = recommendations.length > 1 ? ` (ועוד ${recommendations.length - 1} צעדים)` : '';
  return `${first}${more}. סיכום אוטומטי של צעדי התיקון.`;
}

/** Deterministic stand-in for "improve wording with AI": normalises whitespace, ends with a full stop and adds a clarifying tail. */
export function mockImprove(text: string, kind: 'text' | 'reason' = 'text'): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const body = /[.!?]$/.test(clean) ? clean : `${clean}.`;
  return kind === 'reason' ? `${body} הנימוק נבדק מול מדיניות הארגון ויתועד ביומן הביקורת.` : `${body} יש לטפל בנושא בהתאם לרמת הסיכון ולתעד את הפעולה שבוצעה.`;
}

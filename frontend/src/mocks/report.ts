import { FINDINGS } from './findings';
import { summarize } from './selectors';
import type { ReportDetails } from './types';

/** The current (draft) report: payments-platform 2.1. Counts and risk are NOT stored here, derive them with `summarize(FINDINGS)`. */
export const REPORT: ReportDetails = {
  id: 'rep-payments-2.1',
  productId: 'payments-platform',
  client: 'פלטפורמת התשלומים של חברת הדוגמה בע״מ',
  cloud: 'GCP',
  envStages: [
    { env: 'prod', subscriptions: ['acme-prod', 'acme-data'], scanFrom: '2026-11-01', scanTo: '2026-11-28' },
    { env: 'preprod', subscriptions: ['acme-preprod'], scanFrom: '2026-11-01', scanTo: '2026-11-28' },
  ],
  consultant: 'דנה כהן',
  team: 'צוות אבטחת ענן',
  reportDate: '2026-11-30',
  scanFrom: '2026-11-01',
  scanTo: '2026-11-28',
  version: '2.1',
  systemVersion: '1.8.0',
  status: 'draft',
  footer: 'חברת הדוגמה בע״מ | דוח מצב אבטחת ענן | סודי',
  language: 'he',
  savedAt: '2026-11-30T12:16:00+02:00',
  execSummary:
    'הסריקה של סביבות הייצור וההכנה לייצור של פלטפורמת התשלומים זיהתה 60 ממצאים, מהם 31 פעילים שנספרים בציון הסיכון. ציון הסיכון הנוכחי הוא 55 (דרגה 3), ירידה ביחס לגרסה 2.0, אך עדיין בטווח שדורש טיפול.\n\nשלושה ממצאים קריטיים פתוחים ודורשים טיפול מיידי: הרשאת Owner לחשבון שירות, מפתח פרטי בקוד המקור וחשיפה ציבורית של דלי ייצוא. שני אלה האחרונים חושפים נתוני לקוחות ויש לסגור אותם לפני פרסום הדוח.\n\nבמקביל נסגרו שני ממצאים בחומרה גבוהה מהגרסה הקודמת, והוחרגו או הוכרו 29 ממצאים בהתאם לחריגים מתועדים. המלצתנו היא לקדם את סגירת הממצאים הקריטיים ולבצע סקירת הרשאות כוללת ברבעון הבא.',
  keyTopics: [
    { id: 'kt-1', title: 'הרשאות עודפות לחשבונות שירות', body: 'חשבונות שירות מרכזיים מחזיקים תפקידי Owner ו-Editor ברמת הפרויקט, ומפתחות ארוכי חיים לא הוחלפו. מומלץ לעבור ל-Workload Identity ולהחליף תפקידים רחבים בתפקידים מותאמים.' },
    { id: 'kt-2', title: 'חשיפת נתונים לאינטרנט', body: 'דלי ייצוא וצילום מסד נתונים נמצאו נגישים מחוץ לארגון. החשיפה כוללת קבצי לקוחות ונתוני כרטיסי אשראי, ונדרשת הפעלה של Public Access Prevention.' },
    { id: 'kt-3', title: 'סודות בקוד ובתמונות קונטיינר', body: 'נמצאו מפתח SSH פרטי במאגר הקוד ומפתח API בשכבת תמונה. יש לבטל את הסודות ולהעביר אותם ל-Secret Manager.' },
    { id: 'kt-4', title: 'חולשות ידועות בשירותים חשופים', body: 'חולשת Log4Shell בשירות התשלומים מוחרגת זמנית עד פרסום גרסה 3.5; יש להבטיח שהמועד אכן יעמוד.' },
  ],
  checklist: [
    { id: 'ck-1', label: 'כל הממצאים הקריטיים הוקצו לאחראי', done: true },
    { id: 'ck-2', label: 'תקציר מנהלים נבדק ואושר', done: false, warning: 'התקציר נוצר בבינה מלאכותית ועדיין לא נסקר' },
    { id: 'ck-3', label: 'חריגים זמניים נבדקו מול גרסה קודמת', done: true },
    { id: 'ck-4', label: 'ממצאים עם התאמה חלקית אושרו או נדחו', done: false, warning: '4 ממצאים ממתינים להחלטה' },
    { id: 'ck-5', label: 'אין כפילויות בין ממצאים', done: true },
    { id: 'ck-6', label: 'השוואה לגרסה 2.0 נבדקה', done: true },
  ],
};

/** Convenience: counts + risk of the current report, always consistent with FINDINGS. */
export const REPORT_SUMMARY = summarize(FINDINGS);

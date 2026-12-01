import { FINDINGS } from './findings';
import { PRODUCTS } from './products';
import { l } from './l10n';
import { sortBySeverity } from './selectors';
import type { ActivityItem, NotificationItem, PaletteEntry, ShortcutItem } from './types';

/* ------------------------------------------------------------------ notifications (bell popover) */
export const NOTIFICATIONS: readonly NotificationItem[] = [
  { id: 'n-1', kind: 'scan-overdue', tone: 'danger', title: l('סריקה באיחור: payments-platform', 'Scan overdue: payments-platform'), body: l('הסריקה האחרונה הייתה לפני 59 יום, באיחור של 29 יום.', 'The last scan was 59 days ago, 29 days overdue.'), at: '2026-11-30T08:00:00+02:00', read: false, href: '/mock/products/scans?product=payments-platform' },
  { id: 'n-2', kind: 'scan-overdue', tone: 'danger', title: l('סריקה באיחור: legacy-billing', 'Scan overdue: legacy-billing'), body: l('הסריקה האחרונה נכשלה: סוד השירות של Wiz פג תוקף.', 'The last scan failed: the Wiz service secret expired.'), at: '2026-11-30T08:00:00+02:00', read: false, href: '/mock/products/scans?product=legacy-billing' },
  { id: 'n-3', kind: 'import-done', tone: 'success', title: l('הייבוא מ-Wiz הושלם', 'Wiz import finished'), body: l('יובאו 60 ממצאים לטיוטה 2.1, 288 הוחרגו על ידי כללים.', '60 findings were imported into draft 2.1, 288 were excluded by rules.'), at: '2026-11-30T11:48:30+02:00', read: false, href: '/mock/report/findings' },
  { id: 'n-4', kind: 'scan-done', tone: 'warning', title: l('סריקה הסתיימה חלקית', 'Scan finished partially'), body: l('2 סוגי שאילתה נכשלו בסריקת payments-platform.', '2 query types failed in the payments-platform scan.'), at: '2026-11-28T10:52:48+02:00', read: true, href: '/mock/products/scans?product=payments-platform' },
  { id: 'n-5', kind: 'exception-expiring', tone: 'info', title: l('חריג זמני עומד לפוג', 'A temporary exception is about to expire'), body: l('VULN-001 מוחרג עד פרסום גרסה 3.5 ב-04/12.', 'VULN-001 is excepted until version 3.5 ships on 04/12.'), at: '2026-11-27T09:00:00+02:00', read: true, href: '/mock/governance/exceptions' },
  { id: 'n-6', kind: 'export-ready', tone: 'success', title: l('קובץ PDF מוכן', 'PDF ready'), body: l('payments-platform-2.1-draft-report-he.pdf נוצר וממתין בספרייה.', 'payments-platform-2.1-draft-report-he.pdf was generated and is waiting in the library.'), at: '2026-11-29T17:30:00+02:00', read: true, href: '/mock/library/files' },
];

/* ------------------------------------------------------------------ activity feed (Overview) */
export const ACTIVITY: readonly ActivityItem[] = [
  { id: 'a-1', at: '2026-11-30T12:02:11+02:00', actor: 'דנה כהן', kind: 'exception', text: l('נוצר חריג זמני ל-VULN-001', 'Created a temporary exception for VULN-001'), href: '/mock/governance/exceptions' },
  { id: 'a-2', at: '2026-11-30T11:48:30+02:00', actor: 'דנה כהן', kind: 'import', text: l('יובאו 60 ממצאים מ-Wiz (acme-prod)', 'Imported 60 findings from Wiz (acme-prod)'), href: '/mock/report/wiz-import' },
  { id: 'a-3', at: '2026-11-30T10:20:05+02:00', actor: 'נועה אברהם', kind: 'scan', text: l('הופעלה סריקה של mobile-api', 'Started a scan of mobile-api'), href: '/mock/products/scans?product=mobile-api' },
  { id: 'a-4', at: '2026-11-29T17:30:00+02:00', actor: 'דנה כהן', kind: 'export', text: l('נוצר PDF של טיוטה 2.1', 'Generated a PDF of draft 2.1'), href: '/mock/library/files' },
  { id: 'a-5', at: '2026-11-29T17:02:00+02:00', actor: 'איתי שמש', kind: 'edit', text: l('עודכנה עדיפות של SECR-001 ל-P1', 'Raised the priority of SECR-001 to P1'), href: '/mock/report/findings' },
  { id: 'a-6', at: '2026-11-28T10:52:48+02:00', actor: 'דנה כהן', kind: 'scan', text: l('סריקת payments-platform הסתיימה חלקית', 'The payments-platform scan finished partially'), href: '/mock/products/scans?product=payments-platform' },
  { id: 'a-7', at: '2026-11-24T11:00:45+02:00', actor: 'מיכל ברק', kind: 'publish', text: l('data-lake גרסה 3.0 פורסמה', 'data-lake version 3.0 was published'), href: '/mock/products/versions?product=data-lake' },
  { id: 'a-8', at: '2026-11-20T09:00:00+02:00', actor: 'אורי דהן', kind: 'publish', text: l('auth-gateway גרסה 2.3 פורסמה', 'auth-gateway version 2.3 was published'), href: '/mock/products/versions?product=auth-gateway' },
];

/* ------------------------------------------------------------------ keyboard shortcuts (help dialog) */
export const SHORTCUTS: readonly ShortcutItem[] = [
  { id: 'sc-palette', scope: 'global', keys: ['Ctrl', 'K'], label: l('פתיחת חיפוש ופקודות', 'Open search and commands') },
  { id: 'sc-help', scope: 'global', keys: ['?'], label: l('הצגת קיצורי המקלדת', 'Show keyboard shortcuts') },
  { id: 'sc-goto-overview', scope: 'global', keys: ['G', 'O'], label: l('מעבר לסקירה', 'Go to Overview') },
  { id: 'sc-goto-report', scope: 'global', keys: ['G', 'R'], label: l('מעבר לדוח הנוכחי', 'Go to the current report') },
  { id: 'sc-goto-products', scope: 'global', keys: ['G', 'P'], label: l('מעבר למוצרים', 'Go to Products') },
  { id: 'sc-next', scope: 'findings', keys: ['J'], label: l('ממצא הבא', 'Next finding') },
  { id: 'sc-prev', scope: 'findings', keys: ['K'], label: l('ממצא קודם', 'Previous finding') },
  { id: 'sc-select', scope: 'findings', keys: ['X'], label: l('בחירת הממצא הנוכחי', 'Select the current finding') },
  { id: 'sc-edit', scope: 'findings', keys: ['E'], label: l('עריכת הממצא', 'Edit the finding') },
  { id: 'sc-dismiss', scope: 'findings', keys: ['D'], label: l('הוצאת הממצא (החרגה, הכרה או זמני)', 'Dismiss the finding (exclude, acknowledge or temporary)') },
  { id: 'sc-search', scope: 'findings', keys: ['/'], label: l('מעבר לשדה החיפוש', 'Focus the search field') },
  { id: 'sc-select-all', scope: 'findings', keys: ['Ctrl', 'A'], label: l('בחירת כל הממצאים המסוננים', 'Select all filtered findings') },
  { id: 'sc-close', scope: 'dialogs', keys: ['Esc'], label: l('סגירת חלון או לוח צד', 'Close a dialog or slide-over') },
  { id: 'sc-submit', scope: 'dialogs', keys: ['Ctrl', 'Enter'], label: l('שמירה ושליחה של טופס', 'Save and submit a form') },
];

/* ------------------------------------------------------------------ command palette */
const PAGES: PaletteEntry[] = [
  { id: 'p-overview', group: 'pages', label: l('סקירה', 'Overview'), to: '/mock/overview/dashboard', keywords: ['dashboard', 'home', 'לוח בקרה'], shortcut: ['G', 'O'] },
  { id: 'p-details', group: 'pages', label: l('פרטי הדוח', 'Report details'), to: '/mock/report/details', keywords: ['client', 'לקוח'] },
  { id: 'p-findings', group: 'pages', label: l('ממצאים', 'Findings'), to: '/mock/report/findings', keywords: ['issues', 'ממצאים'], shortcut: ['G', 'R'] },
  { id: 'p-wiz', group: 'pages', label: l('ייבוא מ-Wiz', 'Import from Wiz'), to: '/mock/report/wiz-import', keywords: ['wiz', 'import', 'ייבוא'] },
  { id: 'p-review', group: 'pages', label: l('סקירת הדוח', 'Report review'), to: '/mock/report/review', keywords: ['summary', 'תקציר'] },
  { id: 'p-export', group: 'pages', label: l('ייצוא', 'Export'), to: '/mock/report/export', keywords: ['pdf', 'zip', 'csv'] },
  { id: 'p-products', group: 'pages', label: l('מוצרים', 'Products'), to: '/mock/products/registry', keywords: ['registry', 'רישום'], shortcut: ['G', 'P'] },
  { id: 'p-exceptions', group: 'pages', label: l('חריגים', 'Exceptions'), to: '/mock/governance/exceptions', keywords: ['governance', 'ממשל'] },
  { id: 'p-rules', group: 'pages', label: l('כללי סינון', 'Filter rules'), to: '/mock/governance/filter-rules', keywords: ['exclude', 'rules'] },
  { id: 'p-memory', group: 'pages', label: l('זיכרון מוצרים', 'Product memory'), to: '/mock/governance/memory', keywords: ['carry-forward'] },
  { id: 'p-library', group: 'pages', label: l('ספרייה', 'Library'), to: '/mock/library/files', keywords: ['files', 'saved'] },
  { id: 'p-users', group: 'pages', label: l('משתמשים', 'Users'), to: '/mock/admin/users', keywords: ['admin', 'roles'] },
  { id: 'p-templates', group: 'pages', label: l('תבניות ארגוניות', 'Organisation templates'), to: '/mock/admin/templates', keywords: ['templates'] },
  { id: 'p-audit', group: 'pages', label: l('יומן ביקורת', 'Audit log'), to: '/mock/admin/audit-log', keywords: ['audit'] },
  { id: 'p-backup', group: 'pages', label: l('גיבוי ושחזור', 'Backup and restore'), to: '/mock/admin/backup', keywords: ['backup', 'restore'] },
];

const ACTIONS: PaletteEntry[] = [
  { id: 'act-new-finding', group: 'actions', label: l('הוספת ממצא', 'Add a finding'), to: '/mock/report/findings/edit', keywords: ['new', 'create', 'ממצא חדש'] },
  { id: 'act-import', group: 'actions', label: l('ייבוא ממצאים מ-Wiz (מרוכז)', 'Bulk import from Wiz'), to: '/mock/report/wiz-import?mode=bulk', keywords: ['bulk'] },
  { id: 'act-export-pdf', group: 'actions', label: l('ייצוא PDF', 'Export PDF'), to: '/mock/report/export', keywords: ['pdf'] },
  { id: 'act-shortcuts', group: 'actions', label: l('הצגת קיצורי מקלדת', 'Show keyboard shortcuts'), keywords: ['help', 'עזרה'], shortcut: ['?'] },
];

const PRODUCT_ENTRIES: PaletteEntry[] = PRODUCTS.map((p) => ({
  id: `prod-${p.id}`,
  group: 'products',
  label: l(`מוצר ${p.name}`, `Product ${p.name}`),
  to: `/mock/products/versions?product=${p.id}`,
  code: p.name,
  keywords: [p.owner, p.env],
}));

/** The palette lists the 12 most severe findings, which keeps the list short while exercising the code pill. */
const FINDING_ENTRIES: PaletteEntry[] = sortBySeverity(FINDINGS.filter((f) => f.state === 'normal'))
  .slice(0, 12)
  .map((f) => ({
    id: `find-${f.id}`,
    group: 'findings',
    label: l(f.title, f.title),
    to: `/mock/report/findings?finding=${f.id}`,
    code: f.id,
    keywords: [f.owner, f.severity],
  }));

export const PALETTE_ENTRIES: readonly PaletteEntry[] = [...PAGES, ...ACTIONS, ...PRODUCT_ENTRIES, ...FINDING_ENTRIES];

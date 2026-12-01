import type { LibraryFile } from './types';

/** A saved state: `GET /api/list-states` returns id, filename, client, reportDate, size, corrupted. */
const state = (n: number, name: string, kind: 'state' | 'json', sizeBytes: number, client: string, reportDate: string, corrupted = false): LibraryFile => ({
  id: `lib-${String(n).padStart(3, '0')}`,
  name,
  kind,
  origin: 'saved-state',
  sizeBytes,
  client,
  reportDate,
  ...(corrupted ? { corrupted: true } : {}),
});

/** A generated output: `GET /api/list-outputs` returns filename, size, type. */
const output = (n: number, name: string, kind: LibraryFile['kind'], sizeBytes: number): LibraryFile => ({
  id: `lib-${String(n).padStart(3, '0')}`,
  name,
  kind,
  origin: 'generated',
  sizeBytes,
});

const CLIENT = 'פלטפורמת התשלומים של חברת הדוגמה בע״מ';

/**
 * Only what the list endpoints return. There is no owner, product, version, created date or age countdown: generated outputs
 * are cleaned up at server start and saved states never expire, but neither the list nor the files say when (decision 3b).
 */
export const LIBRARY_FILES: readonly LibraryFile[] = [
  state(1, 'payments-platform-2.1-draft.json', 'state', 1_482_000, CLIENT, '2026-11-30'),
  state(2, 'payments-platform-2.1-draft-before-import.json', 'state', 96_400, CLIENT, '2026-11-30'),
  state(3, 'payments-platform-2.0.json', 'state', 1_320_000, CLIENT, '2026-08-14'),
  state(4, 'customer-portal-1.4.json', 'state', 402_000, 'פורטל לקוחות', '2026-11-14'),
  state(5, 'internal-tools-1.0-draft.json', 'state', 611_000, 'כלי עבודה פנימיים', '2026-11-20'),
  state(15, 'analytics-warehouse-baseline.json', 'json', 355_000, 'מחסן נתונים אנליטי', '2026-11-02'),
  state(16, 'legacy-billing-5.7.json', 'state', 508_000, 'מערכת חיוב ישנה', '2026-09-15'),
  state(17, 'state_1730000000000.json', 'state', 0, '', '', true),
  output(6, 'payments-platform-2.0-report-he.pdf', 'pdf', 4_820_000),
  output(7, 'payments-platform-2.1-draft-report-he.pdf', 'pdf', 5_104_000),
  output(8, 'customer-portal-1.4-report-he.pdf', 'pdf', 2_210_000),
  output(9, 'customer-portal-1.4-bundle.zip', 'zip', 6_980_000),
  output(10, 'data-lake-3.0-report-en.pdf', 'pdf', 1_740_000),
  output(11, 'payments-platform-2.1-findings.xlsx', 'xlsx', 188_000),
  output(12, 'payments-platform-2.1-findings.csv', 'csv', 64_000),
  output(13, 'auth-gateway-2.3-interactive.html', 'html', 912_000),
  output(14, 'mobile-api-4.1-report-he.pdf', 'pdf', 2_030_000),
];

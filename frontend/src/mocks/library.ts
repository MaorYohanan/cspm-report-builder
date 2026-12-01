import type { LibraryFile } from './types';

const f = (n: number, name: string, kind: LibraryFile['kind'], origin: LibraryFile['origin'], productId: string | null, version: string | null, sizeBytes: number, createdAt: string, owner: string, retentionDaysLeft: number | null): LibraryFile => ({
  id: `lib-${String(n).padStart(3, '0')}`,
  name,
  kind,
  origin,
  productId,
  version,
  sizeBytes,
  createdAt,
  owner,
  retentionDaysLeft,
});

/** Saved states never expire (null); generated outputs are deleted 30 days after creation (days left shown to the user). */
export const LIBRARY_FILES: readonly LibraryFile[] = [
  f(1, 'payments-platform-2.1-draft.json', 'state', 'saved-state', 'payments-platform', '2.1', 1_482_000, '2026-11-30T12:16:00+02:00', 'דנה כהן', null),
  f(2, 'payments-platform-2.1-draft-before-import.json', 'state', 'saved-state', 'payments-platform', '2.1', 96_400, '2026-11-30T11:40:00+02:00', 'דנה כהן', null),
  f(3, 'payments-platform-2.0.json', 'state', 'saved-state', 'payments-platform', '2.0', 1_320_000, '2026-08-14T16:20:00+02:00', 'רוני לוי', null),
  f(4, 'customer-portal-1.4.json', 'state', 'saved-state', 'customer-portal', '1.4', 402_000, '2026-11-14T08:09:40+02:00', 'רוני לוי', null),
  f(5, 'internal-tools-1.0-draft.json', 'state', 'saved-state', 'internal-tools', '1.0', 611_000, '2026-11-20T08:45:00+02:00', 'איתי שמש', null),
  f(6, 'payments-platform-2.0-report-he.pdf', 'pdf', 'generated', 'payments-platform', '2.0', 4_820_000, '2026-11-20T10:00:00+02:00', 'דנה כהן', 20),
  f(7, 'payments-platform-2.1-draft-report-he.pdf', 'pdf', 'generated', 'payments-platform', '2.1', 5_104_000, '2026-11-29T17:30:00+02:00', 'דנה כהן', 29),
  f(8, 'customer-portal-1.4-report-he.pdf', 'pdf', 'generated', 'customer-portal', '1.4', 2_210_000, '2026-11-14T09:00:00+02:00', 'רוני לוי', 14),
  f(9, 'customer-portal-1.4-bundle.zip', 'zip', 'generated', 'customer-portal', '1.4', 6_980_000, '2026-11-14T09:02:00+02:00', 'רוני לוי', 14),
  f(10, 'data-lake-3.0-report-en.pdf', 'pdf', 'generated', 'data-lake', '3.0', 1_740_000, '2026-11-10T10:00:00+02:00', 'מיכל ברק', 10),
  f(11, 'payments-platform-2.1-findings.xlsx', 'xlsx', 'generated', 'payments-platform', '2.1', 188_000, '2026-11-29T17:35:00+02:00', 'דנה כהן', 29),
  f(12, 'payments-platform-2.1-findings.csv', 'csv', 'generated', 'payments-platform', '2.1', 64_000, '2026-11-29T17:36:00+02:00', 'דנה כהן', 29),
  f(13, 'auth-gateway-2.3-interactive.html', 'html', 'generated', 'auth-gateway', '2.3', 912_000, '2026-11-02T09:00:00+02:00', 'אורי דהן', 2),
  f(14, 'mobile-api-4.1-report-he.pdf', 'pdf', 'generated', 'mobile-api', '4.1', 2_030_000, '2026-11-01T14:00:00+02:00', 'נועה אברהם', 1),
  f(15, 'analytics-warehouse-baseline.json', 'json', 'saved-state', 'analytics-warehouse', '1.8', 355_000, '2026-11-02T09:10:00+02:00', 'יובל מזרחי', null),
  f(16, 'legacy-billing-5.7.json', 'state', 'saved-state', 'legacy-billing', '5.7', 508_000, '2026-09-15T11:00:00+02:00', 'דנה כהן', null),
];

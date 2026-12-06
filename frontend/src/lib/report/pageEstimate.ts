/**
 * ROUGH page count of the report PDF, shared by the Export page and the report card.
 *
 * Calibrated on real renders (frontend/scripts/check-phase7-pdf.py, 22 cases through the real PDF renderer): a report with no finding is 7 pages
 * (cover, summary, risk and the closing chapters), then about one page per finding that is printed (1 finding = 7, 2 = 8, 5 = 11, 8 = 14, 10 = 16,
 * 60 = 68 with Golden 5, 500 = 538), and the Golden 5 chapter adds one page. Within 1-2 pages up to a few dozen findings and about 2 % at 500.
 * Evidence images and long texts add pages that nothing but a render can tell, so every screen still labels the number a rough estimate.
 * `printedFindings` = findings that appear in the PDF (acknowledged ones are left out, excluded and temporary ones stay in).
 */
export const FIXED_REPORT_PAGES = 6;
export const PAGES_PER_FINDING = 1.04;

export function estimateReportPages(printedFindings: number, golden5: boolean): number {
  if (printedFindings <= 0) return 0;
  return FIXED_REPORT_PAGES + Math.round(printedFindings * PAGES_PER_FINDING) + (golden5 ? 1 : 0);
}

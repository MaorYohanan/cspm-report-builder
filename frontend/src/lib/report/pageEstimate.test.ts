import { describe, expect, it } from 'vitest';
import { estimateReportPages } from './pageEstimate';

/** Page counts of real renders (frontend/scripts/check-phase7-pdf.py, 22 cases, real PDF renderer) the formula was calibrated on. */
const MEASURED: ReadonlyArray<{ findings: number; golden5: boolean; pages: number }> = [
  { findings: 1, golden5: false, pages: 7 },
  { findings: 2, golden5: false, pages: 8 },
  { findings: 5, golden5: false, pages: 11 },
  { findings: 8, golden5: false, pages: 14 },
  { findings: 10, golden5: false, pages: 16 },
  { findings: 10, golden5: true, pages: 17 },
  { findings: 60, golden5: true, pages: 68 },
  { findings: 500, golden5: false, pages: 538 },
];

describe('estimateReportPages', () => {
  it('is 0 with nothing to print', () => {
    expect(estimateReportPages(0, true)).toBe(0);
  });

  it('stays close to the measured page counts of real renders (within 3 pages, 3 % at 500 findings)', () => {
    for (const m of MEASURED) {
      const est = estimateReportPages(m.findings, m.golden5);
      expect(Math.abs(est - m.pages), `${m.findings} findings -> ${est}, measured ${m.pages}`).toBeLessThanOrEqual(Math.max(3, Math.ceil(m.pages * 0.03)));
    }
  });

  it('the Golden 5 chapter adds exactly one page', () => {
    expect(estimateReportPages(12, true) - estimateReportPages(12, false)).toBe(1);
  });
});

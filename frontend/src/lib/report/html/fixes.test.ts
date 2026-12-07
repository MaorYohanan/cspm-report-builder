import { describe, expect, it } from 'vitest';
import { ALL_PDF_FIXES, buildReportHtml } from './build';
import { allCases, loadCorpus } from './golden.fixtures';
import { toReportInput } from './input';

/**
 * The flag-gated output changes of 2026-12-07. Policy (feedback-pdf-generator-revertable): every flag defaults to OFF and the OFF output is the legacy
 * one (the golden tests prove that); here the ON output is pinned, flag by flag, so a single revert of a flag's commit leaves the others intact.
 */
const base = () => {
  const c = allCases()[0];
  if (!c) throw new Error('corpus is empty');
  return toReportInput(c.snapshot, { coverDefault: loadCorpus().defaultCoverDataUrl, sort: null });
};
const withMeta = (over: Record<string, unknown>) => ({ ...base(), ...over }) as ReturnType<typeof base>;

describe('PDF fixes (all OFF = legacy)', () => {
  const input = withMeta({ subscriptionIds: 'sub-a\nsub-b', execSummary: 'First paragraph.\n\nSecond paragraph\nsame paragraph, next line.', lang: 'he' });

  it('no flag changes nothing', () => {
    expect(buildReportHtml(input, { fixes: {} })).toBe(buildReportHtml(input));
    const html = buildReportHtml(input);
    expect(html).toContain('<strong>Subscription IDs:</strong> sub-a, sub-b');
    expect(html).toContain('<p>First paragraph.\n\nSecond paragraph\nsame paragraph, next line.</p>');
    expect(html).toContain('<section class="section-intro">\n      <h1 id="findings-summary">');
  });
});

describe('scannedIdsLabel', () => {
  it('Hebrew report: "מזהים נסרקים:"', () => {
    const html = buildReportHtml(withMeta({ subscriptionIds: 'sub-a\nsub-b', lang: 'he' }), { fixes: { scannedIdsLabel: true } });
    expect(html).toContain('<strong>מזהים נסרקים:</strong> sub-a, sub-b');
    expect(html).not.toContain('Subscription IDs');
  });
  it('English report: "Scanned IDs:"', () => {
    const html = buildReportHtml(withMeta({ subscriptionIds: 'sub-a', lang: 'en' }), { fixes: { scannedIdsLabel: true } });
    expect(html).toContain('<strong>Scanned IDs:</strong> sub-a');
  });
  it('still nothing when there are no ids', () => {
    const html = buildReportHtml(withMeta({ subscriptionIds: '', lang: 'he' }), { fixes: { scannedIdsLabel: true } });
    expect(html).not.toContain('מזהים נסרקים');
  });
});

describe('summaryParagraphs', () => {
  it('a blank line starts a new paragraph, a single line break stays a line break, text is escaped', () => {
    const html = buildReportHtml(withMeta({ execSummary: 'One <b>x</b>.\n\n\nTwo line 1\nTwo line 2\r\n\r\nThree', lang: 'he' }), { fixes: { summaryParagraphs: true } });
    expect(html).toContain('<h1 id="exec-summary">');
    expect(html).toContain('<p>One &lt;b&gt;x&lt;/b&gt;.</p>');
    expect(html).toContain('<p>Two line 1<br>Two line 2</p>');
    expect(html).toContain('<p>Three</p>');
  });
  it('an empty summary keeps the default text', () => {
    const off = buildReportHtml(withMeta({ execSummary: '', lang: 'he' }));
    const on = buildReportHtml(withMeta({ execSummary: '', lang: 'he' }), { fixes: { summaryParagraphs: true } });
    expect(on).toBe(off);
  });
});

describe('summaryOwnPage', () => {
  it('chapter 4 starts on a new page; the Golden 5 / regression injection can still find the section', () => {
    const html = buildReportHtml(withMeta({ lang: 'he' }), { fixes: { summaryOwnPage: true } });
    expect(html).toContain('<section class="section-intro" style="break-before: page; page-break-before: always;">\n      <h1 id="findings-summary">');
    expect(/(<\/section>)(\s*)(<section\s[^>]*>\s*<h1\s+id="findings-summary")/.test(html)).toBe(true);
  });
});

describe('ALL_PDF_FIXES', () => {
  it('turns every flag on (the app passes it)', () => {
    expect(ALL_PDF_FIXES).toEqual({ scannedIdsLabel: true, summaryParagraphs: true, summaryOwnPage: true });
  });
});

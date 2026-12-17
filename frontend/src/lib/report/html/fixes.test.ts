import { describe, expect, it } from 'vitest';
import { ALL_PDF_FIXES, buildReportHtml } from './build';
import { allCases, loadCorpus } from './golden.fixtures';
import { toReportInput } from './input';
import type { EolRow } from '../../wiz/eolRows';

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

const row = (over: Partial<EolRow>): EolRow => ({ kind: 'eol', component: 'Ubuntu', version: '18.04', target: '20.04', eolDate: '2023-05-31', resources: ['vm-a', 'vm-b'], note: '', severity: 'high', ...over });
const withEolRows = (rows: EolRow[], lang = 'he') => {
  const b = base();
  const f = { ...b.findings[0]!, id: 'EOLM-001', title: 'EOL <b>', _eolRows: rows };
  return { ...b, lang, findings: [...b.findings, f] } as ReturnType<typeof base>;
};

describe('eolAppendix', () => {
  const rows = [row({}), row({ kind: 'package', component: 'lodash', version: '4.17.15', target: '', eolDate: '', resources: [], note: 'Old <rule> | package.json' })];

  it('OFF (default): the report is byte-identical with or without rows', () => {
    expect(buildReportHtml(withEolRows(rows))).toBe(buildReportHtml(withEolRows(rows), { fixes: {} }));
    expect(buildReportHtml(withEolRows(rows))).not.toContain('appendix-b');
  });
  it('ON: a TOC entry and the appendix with one table row per component and version', () => {
    const html = buildReportHtml(withEolRows(rows), { fixes: { eolAppendix: true } });
    expect(html).toContain('<a href="#appendix-b">נספח ב\' – רכיבים בסוף חיים לטיפול</a>');
    expect(html).toContain('<h1 id="appendix-b">');
    expect(html).toContain('<strong dir="auto" style="overflow-wrap:anywhere;">Ubuntu</strong>');
    expect(html).toContain('2023-05-31');
    expect(html).toContain('>vm-a,</span> <span dir="ltr"');
    expect(html).toContain('>vm-b</span>');
    // a value Wiz did not supply prints a dash, and the note is escaped
    expect(html).toContain('Old &lt;rule&gt; | package.json');
    expect(html).toContain('<thead style="display:table-header-group;">');
  });
  it('ON but no finding carries rows: nothing changes', () => {
    const b = base();
    expect(buildReportHtml(b, { fixes: { eolAppendix: true } })).toBe(buildReportHtml(b));
  });
  it('the finding body: the plain pointer line becomes a bold link to the appendix (only with the flag and rows)', () => {
    const many = Array.from({ length: 8 }, (_, i) => row({ component: `Comp ${i}` }));
    const mk = (r: EolRow[]) => {
      const b = withEolRows(r);
      const last = b.findings[b.findings.length - 1]!;
      last.technical = ['- Comp 0 1.0.', "- ועוד 3 רכיבים — הרשימה המלאה בנספח ב'."];
      return b;
    };
    const on = buildReportHtml(mk(many), { fixes: { eolAppendix: true } });
    expect(on).toContain('<a href="#appendix-b" style="display:block;');
    expect(on).toContain("ועוד 3 רכיבים נוספים – הרשימה המלאה בנספח ב'");
    expect(on).not.toContain('<li >- ועוד 3');
    expect(buildReportHtml(mk(many))).not.toContain('display:block;margin:10px 0 4px');
    expect(buildReportHtml(mk(many))).toContain('ועוד 3 רכיבים');
  });
  it('the table cannot grow past the page: fixed layout, long names wrap', () => {
    const html = buildReportHtml(withEolRows([row({ resources: ['x'.repeat(200)] })]), { fixes: { eolAppendix: true } });
    expect(html).toContain('table-layout:fixed');
    expect(html).toContain('overflow-wrap:anywhere');
    expect(html).not.toContain('white-space:nowrap;margin-inline-end');
  });
  it('English report uses the English title', () => {
    expect(buildReportHtml(withEolRows(rows, 'en'), { fixes: { eolAppendix: true } })).toContain('Appendix B – End-of-Life Components to Remediate');
  });
});

describe('ALL_PDF_FIXES', () => {
  it('turns every flag on (the app passes it)', () => {
    expect(ALL_PDF_FIXES).toEqual({ scannedIdsLabel: true, summaryParagraphs: true, summaryOwnPage: true, eolAppendix: true });
  });
});

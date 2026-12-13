/**
 * THE EXIT GATE of Phase 7 (F0a-2): the TypeScript port of the legacy report builder must be BYTE-IDENTICAL to the output of the REAL legacy page
 * (`__fixtures__/legacy-golden.json`, 112 builder outputs over a synthetic corpus). `toBe` on the whole string, no normalisation.
 *
 * Companion files: `golden.buttons.test.ts` (the 13 export-button captures: Golden 5 injection), `golden.version.test.ts` (the 10 version-PDF
 * scenarios), `golden.leak.test.ts` (fixtures stay synthetic).
 */
import { afterAll, describe, expect, it } from 'vitest';
import { buildSeverityChartSvg, calcRiskScore } from './chart';
import { escapeHtml, isValidDataUrl, linesToListHtml, sanitizeDataUrl } from './escape';
import { calcDueDate, makeFindingAnchorId } from './helpers';
import { toReportInput } from './input';
import { buildReportHtml } from './build';
import { allCases, buildCaseHtml, describeDiff, loadCorpus, loadCorpusBig, loadGolden, sha256, variantKey, type CorpusCase } from './golden.fixtures';

const golden = loadGolden();
const corpus = loadCorpus();
const big = loadCorpusBig();

/** every (case, variant) the oracle holds; each must be asserted below, or the file fails loudly in `afterAll` */
const asserted = new Set<string>();
const EXPECTED_VARIANTS = Object.entries(golden.cases).reduce((n, [, c]) => n + Object.keys(c.variants).length, 0);

describe('oracle bookkeeping', () => {
  it('the corpus and the oracle describe the same cases and variants (nothing unmatched on either side)', () => {
    const corpusIds = allCases().map((c) => c.id).sort();
    expect(corpusIds).toEqual(Object.keys(golden.cases).sort());
    for (const c of allCases()) {
      expect(c.variants.map(variantKey).sort(), `variants of ${c.id}`).toEqual(Object.keys(golden.cases[c.id]!.variants).sort());
    }
    expect(corpusIds).toHaveLength(57);
    expect(EXPECTED_VARIANTS).toBe(112);
  });

  it('the oracle itself is deterministic and was captured without page errors or dialogs', () => {
    expect(golden.notes.nondeterministic ?? []).toEqual([]);
    expect(golden.notes.pageErrors).toEqual([]);
    expect(golden.notes.dialogs).toEqual([]);
    // the report HTML did not depend on the UI language of the legacy page
    expect(golden.notes.uiLanguageCoupling.identical).toBe(true);
  });

  it('the default cover of the oracle is the one the corpus carries', () => {
    expect(golden.defaultCoverDataUrl).toBe(corpus.defaultCoverDataUrl);
  });
});

/**
 * The ONE deliberate divergence from the legacy page (security audit M11, 2026-12-13): the legacy builder printed `meta.coverImage` into `<img src="...">`
 * unvalidated, and the corpus case `cover-weird-chars` pinned exactly that (a value with a double quote that breaks out of the attribute). The builder now
 * only accepts a real image data URL there and falls back to the default cover, so for this case the oracle's img tag is replaced by the default-cover one.
 * Every other case (all valid inputs) stays byte-identical.
 */
const withKnownDivergence = (caseId: string, html: string): string =>
  caseId === 'cover-weird-chars'
    ? html.replace(/<img src="[^"]*" data-x="1" alt="CSPM Report Cover"/, () => `<img src="${corpus.defaultCoverDataUrl}" alt="CSPM Report Cover"`)
    : html;

const caseTests = (cases: CorpusCase[]) => {
  for (const c of cases) {
    describe(`builder output: ${c.id}`, () => {
      for (const v of c.variants) {
        const key = variantKey(v);
        it(`${key} is byte-identical to the legacy page`, () => {
          const expected = golden.cases[c.id]!.variants[key]!;
          const t0 = performance.now();
          const html = buildCaseHtml(c, v);
          const ms = performance.now() - t0;
          if ('html' in expected) {
            const want = withKnownDivergence(c.id, expected.html);
            expect(describeDiff(html, want)).toBe('identical');
            expect(html).toBe(want);
          } else {
            expect({ length: html.length, sha256: sha256(html) }).toEqual({ length: expected.length, sha256: expected.sha256 });
            // R10: a 3,000-finding build stays within 2 s (the legacy page took ~160 ms)
            expect(ms, `3,000-finding build took ${Math.round(ms)} ms`).toBeLessThan(2000);
          }
          asserted.add(`${c.id}/${key}`);
        });
      }
      it('the printed risk score equals calcRiskScore() of the legacy page', () => {
        const input = toReportInput(c.snapshot, { coverDefault: corpus.defaultCoverDataUrl });
        expect(calcRiskScore(input.findings)).toEqual(golden.cases[c.id]!.risk);
      });
    });
  }
};
caseTests(corpus.cases);
caseTests(big.cases);

describe('big cases', () => {
  it('big-500 is the full HTML byte for byte; big-3000 is checked by sha256 + length', () => {
    const b500 = golden.cases['big-500']!.variants['d0-s0']!;
    expect('html' in b500).toBe(true);
    const b3000 = golden.cases['big-3000']!.variants['d0-s0']!;
    expect('sha256' in b3000 && b3000.length > 7_000_000).toBe(true);
    expect(big.cases.map((c) => c.snapshot.findings.length)).toEqual([500, 3000]);
  });

  it('a 3,000-finding build (with severity sort) stays within 2 s', () => {
    const c = big.cases[1]!;
    const input = toReportInput(c.snapshot, { coverDefault: corpus.defaultCoverDataUrl });
    const t0 = performance.now();
    const html = buildReportHtml(input, { severitySort: true });
    const ms = performance.now() - t0;
    expect(html.length).toBeGreaterThan(7_000_000);
    expect(ms, `severity-sort 3,000-finding build took ${Math.round(ms)} ms`).toBeLessThan(2000);
  });
});

/* ------------------------------------------------------------------------------------------------------------------ unit vectors */

const fromJson = (x: unknown): unknown => (x === '__undefined__' ? undefined : x);

describe('unit vectors captured from the legacy helpers', () => {
  const { unit } = golden;
  it('escapeHtml', () => {
    expect(unit.escapeHtml.length).toBeGreaterThan(10);
    for (const v of unit.escapeHtml) expect(escapeHtml(fromJson(v.in)), JSON.stringify(v.in)).toBe(v.out);
  });
  it('isValidDataUrl / sanitizeDataUrl', () => {
    expect(unit.isValidDataUrl.length).toBeGreaterThan(15);
    for (const v of unit.isValidDataUrl) {
      expect(isValidDataUrl(fromJson(v.in)), JSON.stringify(v.in)).toBe(v.valid);
      expect(sanitizeDataUrl(fromJson(v.in)), JSON.stringify(v.in)).toBe(v.sanitized);
    }
  });
  it('linesToListHtml', () => {
    expect(unit.linesToListHtml.length).toBeGreaterThan(8);
    for (const v of unit.linesToListHtml) expect(linesToListHtml(fromJson(v.in)), JSON.stringify(v.in)).toBe(v.out);
  });
  it('buildSeverityChartSvg (default and custom labels)', () => {
    expect(unit.buildSeverityChartSvg.length).toBeGreaterThan(8);
    const labels = { critical: 'C', high: 'H', medium: 'M', low: 'L', info: 'I' };
    for (const v of unit.buildSeverityChartSvg) {
      expect(buildSeverityChartSvg(v.in), JSON.stringify(v.in)).toBe(v.defaultLabels);
      expect(buildSeverityChartSvg(v.in, labels), JSON.stringify(v.in)).toBe(v.customLabels);
    }
  });
  it('calcDueDate (also around the DST changes of Israel, in the pinned zone)', () => {
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('Asia/Jerusalem');
    expect(unit.calcDueDate.length).toBeGreaterThan(10);
    for (const v of unit.calcDueDate) expect(calcDueDate(v.in[0], v.in[1]), JSON.stringify(v.in)).toBe(v.out);
  });
  it('makeFindingAnchorId', () => {
    expect(unit.makeFindingAnchorId.length).toBeGreaterThan(8);
    for (const v of unit.makeFindingAnchorId) expect(makeFindingAnchorId(fromJson(v.in)), JSON.stringify(v.in)).toBe(v.out);
  });
});

/* ------------------------------------------------------------------------------------------------------------------ the rest of the toReportInput contract */

describe('toReportInput reproduces the form controls', () => {
  const snap = (meta: Record<string, unknown>) => ({ meta, findings: [] });
  const opts = { coverDefault: 'data:image/png;base64,AAAA' };
  it('env stages come in DOM order dev, test, prod, preprod; unknown names are dropped; the legacy cloud-in-env value is migrated', () => {
    expect(toReportInput(snap({ env: 'preprod,prod,test,dev' }), opts).env).toEqual(['dev', 'test', 'prod', 'preprod']);
    expect(toReportInput(snap({ env: ' dev , Prod ,preprod, qa' }), opts).env).toEqual(['dev', 'preprod']);
    const old = toReportInput(snap({ env: 'gcp', cloud: '' }), opts);
    expect(old.env).toEqual([]);
    expect(old.cloud).toBe('gcp');
  });
  it('text inputs lose line breaks, textareas normalise them, selects drop unknown values, defaults apply', () => {
    const i = toReportInput(snap({ client: 'a\r\nb', subscriptionIds: 'x\r\ny\rz', reportRisk: 'critical', reportLang: 'fr', reportVersion: '', teamName: '' }), opts);
    expect(i.client).toBe('ab');
    expect(i.subscriptionIds).toBe('x\ny\nz');
    expect(i.reportRisk).toBe('');
    expect(i.lang).toBe('he');
    expect(i.reportVersion).toBe('1.0');
    expect(toReportInput(snap({ reportLang: 'en', reportRisk: 'גבוהה' }), opts)).toMatchObject({ lang: 'en', reportRisk: 'גבוהה' });
  });
  it('the date field normalises D-M-Y and D.M.Y to DD/MM/YYYY and clears anything else', () => {
    const d = (reportDate: unknown) => toReportInput(snap({ reportDate }), opts).reportDate;
    expect(d('5-1-2026')).toBe('05/01/2026');
    expect(d('31.12.2026')).toBe('31/12/2026');
    expect(d('soon')).toBe('');
    expect(d('')).toBe('');
    expect(d(20260105)).toBe('');
  });
  it('the cover is the custom data URL, else the default, else none; the version PDF overrides the version', () => {
    expect(toReportInput(snap({ coverImage: 'data:image/png;base64,BBBB' }), opts).coverImage).toBe('data:image/png;base64,BBBB');
    expect(toReportInput(snap({ coverImage: null }), opts).coverImage).toBe('data:image/png;base64,AAAA');
    expect(toReportInput(snap({}), { coverDefault: null }).coverImage).toBe('');
    expect(toReportInput(snap({ reportVersion: 'typed 9.9' }), { ...opts, versionOverride: '1.2' }).reportVersion).toBe('1.2');
  });
});

afterAll(() => {
  // fails loudly when an oracle case has no matching assertion above (or the oracle grew without the port keeping up)
  const missing: string[] = [];
  for (const [id, c] of Object.entries(golden.cases)) for (const key of Object.keys(c.variants)) if (!asserted.has(`${id}/${key}`)) missing.push(`${id}/${key}`);
  expect(missing, 'oracle variants without a port assertion').toEqual([]);
  expect(asserted.size).toBe(EXPECTED_VARIANTS);
});

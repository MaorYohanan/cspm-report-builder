/**
 * The 10 version-PDF scenarios of the oracle (`legacy-golden.json` `versionPdf`): the REAL `ProductsPanel._exportVersionAsPdf` of the legacy page,
 * with the network stubbed. The pure orchestration (`planVersionPdf` -> fetches done by the test like the caller will -> `buildVersionPdfHtml`) must produce
 * the HTML bytes the legacy flow POSTed to /api/render-pdf, the same regression chapter, TOC entry, zombie rows and trend request body, and the
 * same sequence of calls.
 *
 * NOT reproduced on purpose (decision D4): the legacy flow replaced the editor with the stored version (`editorAfter` in the oracle). That is a side effect
 * on the working report, not part of the HTML; `buildVersionPdfHtml` renders from the stored version and never touches the working report.
 */
import { afterAll, describe, expect, it } from 'vitest';
import {
  buildRegressionChapterHtml,
  buildRegressionTrendBody,
  buildVersionPdfHtml,
  injectRegression,
  isMinorVersion,
  pickPriorVersion,
  planVersionPdf,
  versionZombies,
  type StoredVersionLike,
} from './regression';
import { buildReportHtml } from './build';
import { toReportInput } from './input';
import { describeDiff, loadCorpus, loadGolden, type VersionScenario } from './golden.fixtures';

const golden = loadGolden();
const corpus = loadCorpus();
const asserted = new Set<string>();

/** What the caller of the pure function does: the fetches, driven by the scenario's stubs (a missing snapshot is a 404 = a failed fetch). */
function runFlow(sc: VersionScenario) {
  const stored = sc.snapshots[sc.ver]! as StoredVersionLike;
  const versionsList = sc.versions === 'fail' ? null : sc.versions;
  const expectedCalls: Array<{ method: string; path: string }> = [{ method: 'GET', path: `/api/products/${sc.productId}/versions/${sc.ver}` }];
  const plan = planVersionPdf(stored, sc.ver, null);
  let versions = null as typeof versionsList;
  if (plan.minor) {
    expectedCalls.push({ method: 'GET', path: `/api/products/${sc.productId}/versions` });
    versions = versionsList;
  }
  const planned = planVersionPdf(stored, sc.ver, versions);
  let prior: StoredVersionLike | null = null;
  let trendBody: ReturnType<typeof buildRegressionTrendBody> | null = null;
  let trendText = '';
  if (planned.priorVersion) {
    expectedCalls.push({ method: 'GET', path: `/api/products/${sc.productId}/versions/${planned.priorVersion}` });
    prior = (sc.snapshots[planned.priorVersion] as StoredVersionLike | undefined) ?? null; // a 404 in the oracle's stub = a failed fetch
    if (prior) {
      const zombies = versionZombies(stored, prior);
      if (zombies.length > 0) {
        expectedCalls.push({ method: 'POST', path: '/api/generate-regression-trend' });
        trendBody = buildRegressionTrendBody(stored, prior, zombies, '');
        trendText = sc.trend.mode === 'ok' ? sc.trend.text : ''; // failure / abort / empty text: the table only
      }
    }
  }
  expectedCalls.push({ method: 'POST', path: '/api/render-pdf' });
  const result = buildVersionPdfHtml({ stored, ver: sc.ver, versions, prior, trendText, severitySort: sc.severitySort, coverDefault: corpus.defaultCoverDataUrl });
  return { stored, planned, prior, trendBody, trendText, expectedCalls, result };
}

describe('version PDF scenarios: bookkeeping', () => {
  it('the corpus scenarios and the oracle describe the same ten cases', () => {
    expect(corpus.versionScenarios.map((s) => s.id).sort()).toEqual(Object.keys(golden.versionPdf).sort());
    expect(corpus.versionScenarios).toHaveLength(10);
  });
});

for (const sc of corpus.versionScenarios) {
  const g = golden.versionPdf[sc.id]!;
  describe(`version PDF: ${sc.id}`, () => {
    const flow = runFlow(sc);

    it('the HTML POSTed to /api/render-pdf is byte-identical', () => {
      expect(describeDiff(flow.result.html, g.renderPdf.html)).toBe('identical');
      expect(flow.result.html).toBe(g.renderPdf.html);
      asserted.add(`${sc.id}/html`);
    });

    it('the regression chapter, its TOC entry and its position match; Golden 5 is never in the version PDF', () => {
      const html = flow.result.html;
      const chapter = (html.match(/<section class="page-section regression-chapter" id="regression-trend">[\s\S]*?<\/section>/) ?? [''])[0];
      expect(chapter.length > 0).toBe(g.regressionChapterPresent);
      expect(chapter).toBe(g.regressionChapter);
      expect(flow.result.chapter).toBe(g.regressionChapterPresent);
      expect(html.includes('<a href="#regression-trend">')).toBe(g.tocEntryInjected);
      expect(html.includes('id="golden5"')).toBe(g.golden5Injected);
      expect(g.golden5Injected).toBe(false);
      if (chapter) {
        // before the findings-summary section, and the TOC entry right after the exec-summary entry
        expect(html.indexOf(chapter)).toBeLessThan(html.indexOf('<h1 id="findings-summary"'));
        expect(html.indexOf('<a href="#exec-summary">')).toBeLessThan(html.indexOf('<a href="#regression-trend">'));
        expect(html.indexOf('<a href="#regression-trend">')).toBeLessThan(html.indexOf('<a href="#scope-method">'));
      }
      expect(flow.result.regressionError).toBeUndefined();
      asserted.add(`${sc.id}/chapter`);
    });

    it('the sequence of calls and the trend request body match (zombie rows included)', () => {
      expect(flow.expectedCalls).toEqual(g.calls.map((c) => ({ method: c.method, path: c.path })));
      const trendCall = g.calls.find((c) => c.path === '/api/generate-regression-trend');
      if (trendCall) {
        expect(flow.trendBody).toEqual(trendCall.body);
        expect(JSON.stringify(flow.trendBody)).toBe(JSON.stringify(trendCall.body)); // key order too
      } else {
        expect(flow.trendBody).toBeNull();
      }
      asserted.add(`${sc.id}/calls`);
    });

    it('the draft watermark follows the stored status; the cover shows the SYSTEM version', () => {
      expect(flow.result.isDraft).toBe(sc.snapshots[sc.ver]!.status === 'draft');
      expect(flow.result.html.includes('content: "טיוטה";') || flow.result.html.includes('content: "DRAFT";')).toBe(flow.result.isDraft);
      const sys = String(flow.stored.version || sc.ver);
      expect(flow.result.systemVersion).toBe(sys);
      expect(flow.result.html).toContain(`<p><strong>${sc.snapshots[sc.ver]!.meta.reportLang === 'en' ? 'Version' : 'גרסת דו"ח'}:</strong> ${sys}</p>`);
      expect(flow.result.html).not.toContain('user typed 9.9');
      asserted.add(`${sc.id}/state`);
    });

    it('the oracle recorded the render URL of this product and version', () => {
      expect(g.renderPdf.query).toBe(`?productId=${sc.productId}&ver=${sc.ver}`);
    });
  });
}

describe('version PDF: the working report is not needed or touched (D4)', () => {
  it('rendering does not mutate the stored version or the prior version', () => {
    const sc = corpus.versionScenarios[0]!;
    const stored = structuredClone(sc.snapshots[sc.ver]!) as StoredVersionLike;
    const prior = structuredClone(sc.snapshots['1.1']!) as StoredVersionLike;
    const before = JSON.stringify([stored, prior]);
    buildVersionPdfHtml({ stored, ver: sc.ver, versions: sc.versions as never, prior, trendText: 'x', severitySort: true, coverDefault: null });
    expect(JSON.stringify([stored, prior])).toBe(before);
  });

  it('a stored version renders without any editor: same bytes as building from the version directly (system version as override)', () => {
    const sc = corpus.versionScenarios.find((s) => s.id === 'v-major')!;
    const stored = sc.snapshots[sc.ver]! as StoredVersionLike;
    const direct = buildReportHtml(toReportInput(stored, { coverDefault: corpus.defaultCoverDataUrl, versionOverride: '2.0' }), { isDraft: false, severitySort: false });
    expect(buildVersionPdfHtml({ stored, ver: sc.ver, versions: null, prior: null, trendText: '', severitySort: false, coverDefault: corpus.defaultCoverDataUrl }).html).toBe(direct);
  });
});

describe('regression helpers (verbatim port vectors)', () => {
  it('isMinorVersion: y > 0 only, "major.minor" shape only', () => {
    for (const [v, expected] of [['1.1', true], ['2.3', true], ['1.0', false], ['2.0', false], ['1.10', true], ['1', false], ['1.1.1', false], ['v1.1', false], ['', false], [' 1.2 ', true], ['1.01', true], ['1.00', false]] as const) {
      expect(isMinorVersion(v), v).toBe(expected);
    }
    expect(isMinorVersion(null)).toBe(false);
    expect(isMinorVersion(undefined)).toBe(false);
  });

  it('pickPriorVersion: the highest PUBLISHED version strictly below the current one, compared numerically', () => {
    const rows = [
      { version: '1.0', status: 'published' }, { version: '1.9', status: 'published' }, { version: '1.10', status: 'published' }, { version: '1.11', status: 'draft' },
      { version: '0.9', status: 'published' }, { version: '2.0', status: 'published' }, { version: '1.2.3', status: 'published' }, { version: '', status: 'published' }, null, { status: 'published' },
    ];
    expect(pickPriorVersion(rows, '1.11')).toBe('1.10');
    expect(pickPriorVersion(rows, '1.10')).toBe('1.9');
    expect(pickPriorVersion(rows, '1.9')).toBe('1.0');
    expect(pickPriorVersion(rows, '1.1')).toBe('1.0');
    expect(pickPriorVersion(rows, '1.0')).toBe('0.9');
    expect(pickPriorVersion(rows, '0.1')).toBeNull();
    expect(pickPriorVersion(rows, '3.1')).toBe('2.0');
    expect(pickPriorVersion(null, '1.1')).toBeNull();
    expect(pickPriorVersion([], '1.1')).toBeNull();
  });

  it('buildRegressionChapterHtml: nothing without zombies; escapes; the paragraph only when there is a trend text', () => {
    expect(buildRegressionChapterHtml('t', [])).toBe('');
    expect(buildRegressionChapterHtml('t', null)).toBe('');
    const html = buildRegressionChapterHtml('<b>"$&"</b>', [{ title: 'A <b>&</b> "q"', severity: 'High', prevStatus: 'הוחרג' }, { title: 'B', severity: 'weird' }, { title: 'C' }]);
    expect(html).toContain('<td>A &lt;b&gt;&amp;&lt;/b&gt; &quot;q&quot;</td><td><span class="sev-badge sev-high">High</span></td><td>הוחרג</td>');
    expect(html).toContain('<td><span class="sev-badge sev-weird">weird</span></td><td></td>');
    expect(html).toContain('<td><span class="sev-badge sev-low">Low</span></td>');
    expect(html).toContain('<p class="trend-paragraph">&lt;b&gt;&quot;$&amp;&quot;&lt;/b&gt;</p>');
    expect(buildRegressionChapterHtml('', [{ title: 'x' }])).not.toContain('trend-paragraph');
  });

  it('injectRegression: replacer functions keep a $& of the chapter text literal; no chapter, no change', () => {
    const html = '<a href="#exec-summary">1</a></span>\n</li>\n<li class="toc-item"><span><a href="#scope-method">x</a></span></li></section>\n<section class="s"><h1 id="findings-summary">';
    const out = injectRegression(html, '<section>$& $1 $$</section>');
    expect(out).toContain('<section>$& $1 $$</section>\n\n<section class="s">');
    expect(out).toContain('<a href="#regression-trend">ניתוח מגמות</a>');
    expect(injectRegression(html, '')).toBe(html);
  });
});

afterAll(() => {
  const expected = corpus.versionScenarios.flatMap((s) => [`${s.id}/html`, `${s.id}/chapter`, `${s.id}/calls`, `${s.id}/state`]);
  expect(expected.filter((k) => !asserted.has(k)), 'version scenarios without a port assertion').toEqual([]);
});

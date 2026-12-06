/**
 * The 13 export-button captures of the oracle (`legacy-golden.json` `requests`): what the REAL legacy buttons POSTed, clicked in the real page.
 * The port must rebuild the same HTML bytes for the PDF and the ZIP (Golden 5 on and off, severity sort off and on), the same Golden 5 pick,
 * chapter, TOC entry and position, and the same report-HTML download / preview bytes (draft watermark from the loaded version status).
 */
import { afterAll, describe, expect, it } from 'vitest';
import { buildReportHtml } from './build';
import { golden5Cards, injectGolden5, selectGolden5 } from './golden5';
import { isDraftSnapshot, toReportInput } from './input';
import { allCases, describeDiff, loadCorpus, loadGolden, sha256 } from './golden.fixtures';

const golden = loadGolden();
const corpus = loadCorpus();
const withButtons = allCases().filter((c) => c.buttons);

const esc = (s: unknown) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const trunc = (s: unknown, n: number) => { const x = String(s || ''); return x.length > n ? `${x.slice(0, n)}…` : x; };

/** every captured (case, button, key) must be asserted below */
const asserted = new Set<string>();
const captured: string[] = [];
for (const [id, rec] of Object.entries(golden.requests)) {
  for (const key of Object.keys(rec.pdf)) captured.push(`${id}/pdf/${key}`);
  for (const key of Object.keys(rec.zip)) captured.push(`${id}/zip/${key}`);
  for (const key of Object.keys(rec.report)) captured.push(`${id}/report/${key}`, `${id}/preview/${key}`);
}

describe('button captures: bookkeeping', () => {
  it('the 13 corpus cases that drive the buttons are exactly the captured ones', () => {
    expect(withButtons.map((c) => c.id).sort()).toEqual(Object.keys(golden.requests).sort());
    expect(withButtons).toHaveLength(13);
  });
});

for (const c of withButtons) {
  const rec = golden.requests[c.id]!;
  const input = toReportInput(c.snapshot, { coverDefault: corpus.defaultCoverDataUrl });
  const hasFindings = input.findings.length > 0;

  describe(`export buttons: ${c.id}`, () => {
    for (const [key, pdf] of Object.entries(rec.pdf)) {
      const severitySort = key.startsWith('ss1');
      const g5 = key.endsWith('g5on');
      const zip = rec.zip[key]!;

      it(`PDF body ${key} (HTML bytes, request shape)`, () => {
        if (!hasFindings) {
          // the legacy button is disabled / refuses without findings: nothing was posted
          expect(pdf.disabled).toBe(true);
          expect(pdf.request).toBeUndefined();
          asserted.add(`${c.id}/pdf/${key}`);
          return;
        }
        expect(pdf.disabled).toBe(false);
        // PDF and ZIP: buildReportHtml({severitySort}) (NO isDraft), then the Golden 5 injection when the checkbox is on
        const plain = buildReportHtml(input, { severitySort });
        const html = g5 ? injectGolden5(plain, input.findings) : plain;
        const body = pdf.request!.body.html as string;
        expect(describeDiff(html, body)).toBe('identical');
        expect(html).toBe(body);
        expect(pdf.request!.htmlEqualsPlainBuilder).toBe(html === plain);
        expect(pdf.request!.bodyLength).toBeGreaterThan(html.length);
        expect(pdf.request!.method).toBe('POST');
        expect(pdf.request!.path).toBe('/api/render-pdf');
        asserted.add(`${c.id}/pdf/${key}`);
      });

      it(`ZIP body ${key} carries the same HTML (sha256 + length)`, () => {
        if (!hasFindings) {
          expect(zip.disabled).toBe(true);
          expect(zip.request).toBeUndefined();
          asserted.add(`${c.id}/zip/${key}`);
          return;
        }
        const plain = buildReportHtml(input, { severitySort });
        const html = g5 ? injectGolden5(plain, input.findings) : plain;
        expect(zip.request!.body.html).toEqual({ sha256: sha256(html), length: html.length });
        expect(zip.request!.htmlSameAsPdf).toBe(true);
        asserted.add(`${c.id}/zip/${key}`);
      });
    }

    for (const [ss, r] of Object.entries(rec.report)) {
      const severitySort = ss === 'ss1';
      const isDraft = r.reportHtmlDownload.loadedVersionStatus === 'draft';
      it(`report-HTML download and preview ${ss}: the builder with the loaded version status as isDraft`, () => {
        // the loaded status the legacy page held after applySnapshot is exactly `snapshot.status`
        expect(isDraftSnapshot(c.snapshot)).toBe(isDraft);
        if (!hasFindings) {
          // the preview refuses an empty report; the download button is disabled
          expect(r.preview.htmlSha256).toBeNull();
          asserted.add(`${c.id}/report/${ss}`);
          asserted.add(`${c.id}/preview/${ss}`);
          return;
        }
        const html = buildReportHtml(input, { isDraft, severitySort });
        expect({ sha256: sha256(html), length: html.length }).toEqual({ sha256: r.reportHtmlDownload.htmlSha256, length: r.reportHtmlDownload.htmlLength });
        expect(r.reportHtmlDownload.equalsBuilder).toBe(true);
        expect({ sha256: sha256(html), length: html.length }).toEqual({ sha256: r.preview.htmlSha256, length: r.preview.htmlLength });
        expect(r.preview.equalsBuilder).toBe(true);
        asserted.add(`${c.id}/report/${ss}`);
        asserted.add(`${c.id}/preview/${ss}`);
      });
    }

    it('Golden 5: the selector picks what the legacy rule picked and the injected chapter prints exactly those', () => {
      const g = rec.golden5;
      const picked = selectGolden5(input.findings);
      if (!g) {
        // no PDF with Golden 5 on could be captured (nothing to export)
        expect(hasFindings).toBe(false);
        return;
      }
      expect(picked.map((f) => f.id)).toEqual(g.pickedIds);
      expect(picked.map((f) => f.title)).toEqual(g.pickedTitles);
      // the chapter of the HTML the port builds
      const html = injectGolden5(buildReportHtml(input, { severitySort: false }), input.findings);
      const chapter = (html.match(/<section class="section-intro golden5-chapter" id="golden5">[\s\S]*?<\/section>/) ?? [''])[0];
      expect(chapter.length > 0).toBe(g.chapterPresent);
      const titles = [...chapter.matchAll(/<span class="golden5-title">([\s\S]*?)<\/span>/g)].map((m) => m[1]);
      const ranks = [...chapter.matchAll(/<span class="golden5-rank">#(\d+)<\/span>/g)].map((m) => Number(m[1]));
      expect(titles).toEqual(g.chapterTitles);
      expect(ranks).toEqual(g.chapterRanks);
      // ids: the chapter carries no id, so the picked list is matched through the printed (cut and escaped) title, in rank order
      expect(titles).toEqual(picked.map((f) => esc(trunc(f.title, 80))));
      expect(golden5Cards(input.findings).map((card) => card.finding.id)).toEqual(g.pickedIds);
      expect(g.chapterMatchesRule).toBe(true);
      expect(html.includes('<li class="toc-item"><span><a href="#golden5">')).toBe(g.tocEntryInjected);
      expect((html.match(/id="golden5"/g) ?? []).length).toBe(g.sectionIdCount);
      expect(chapter ? html.indexOf(chapter) < html.indexOf('<h1 id="findings-summary"') : null).toBe(g.chapterBeforeFindingsSummary);
      // the chapter follows the exec-summary / scope-method section (the position before findings-summary is the oracle's chapterBeforeFindingsSummary above)
      if (chapter) expect(html.indexOf('id="scope-method"')).toBeLessThan(html.indexOf('id="golden5"'));
    });
  });
}

describe('Golden 5 selector edge cases', () => {
  it('excepted and acknowledged findings are never picked; unknown severities rank last; ties keep list order; fewer than five is fine', () => {
    const f = (id: string, severity: string, exception?: { active: boolean; kind?: string }) => ({ id, severity, exception });
    const list = [f('a', 'bogus'), f('b', 'low'), f('c', 'critical', { active: true }), f('d', 'high'), f('e', 'high', { active: true, kind: 'acknowledge' }), f('f', 'high'), f('g', 'info')];
    expect(selectGolden5(list).map((x) => x.id)).toEqual(['d', 'f', 'b', 'g', 'a']);
    expect(selectGolden5([])).toEqual([]);
    expect(selectGolden5(null)).toEqual([]);
    expect(list.map((x) => x.id)).toEqual(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
  });
  it('no eligible finding: no chapter and no injection (the HTML is returned unchanged)', () => {
    expect(injectGolden5('<html>x</html>', [{ severity: 'high', exception: { active: true } }])).toBe('<html>x</html>');
  });
  it('a $& in a finding title is not read as a back-reference (replacer functions)', () => {
    const c = allCases().find((x) => x.id === 'replacer-pitfalls-he')!;
    const input = toReportInput(c.snapshot, { coverDefault: null });
    const html = injectGolden5(buildReportHtml(input), input.findings);
    expect(html).toContain('Price is $5 and $&amp; and $1 and $$ and $` and $\' end');
  });
});

afterAll(() => {
  const missing = captured.filter((k) => !asserted.has(k));
  expect(missing, 'captured button results without a port assertion').toEqual([]);
  expect(asserted.size).toBe(captured.length);
});

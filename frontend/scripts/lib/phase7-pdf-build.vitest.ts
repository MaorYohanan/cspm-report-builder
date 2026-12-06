/**
 * Helper of `scripts/check-phase7-pdf.py` (Phase 7, package G2). NOT part of the normal test run (`vitest run` only includes `src/**`); the python script
 * starts it with `scripts/phase7-pdf.vitest.config.ts`. It writes, for every PDF case, into the directory `P7_OUT`:
 *
 *   <id>.legacy.html        the HTML of the REAL legacy page (oracle `legacy-golden.json`, captured from the real page)
 *   <id>.new.html           the HTML the TypeScript port builds from the same corpus snapshot (`toReportInput` + `buildReportHtml` [+ Golden 5])
 *   <id>.app.html           the HTML the new APP path builds: corpus snapshot -> normalizeSnapshot -> fromLegacy -> buildSnapshot('render') -> buildExportHtml
 *   <id>.legacy-body.json   the exact body the legacy button POSTed (`{html, meta}`, 17-key meta, recorded in the oracle) or, without a recording,
 *                           the legacy html with a fixed synthetic 17-key meta
 *   <id>.new-body.json      the exact body the NEW exporter POSTs: `buildPdfBody(appHtml, appSnapshot)` (version cases: `buildPdfBody(html, {meta: stored.meta})`
 *                           exactly as `data/versionPdf.ts` does)
 *   manifest.json           per case: ids, query string, byte-equality flags, the meta of both bodies
 *
 * Nothing under `src/` or the fixtures is touched; everything is read only.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildCaseHtml, loadCorpus, loadCorpusBig, loadGolden, allCases, variantKey, type VersionScenario, type VariantSpec } from '../../src/lib/report/html/golden.fixtures';
import { buildPdfBody } from '../../src/lib/report/exportPayload';
import { buildExportHtml } from '../../src/screens/report/_parts-import/export/reportBuild';
import { buildSnapshot } from '../../src/lib/report/snapshot';
import { fromLegacy } from '../../src/lib/report/convert';
import { normalizeSnapshot } from '../../src/lib/report/normalize';
import { buildReportHtml, buildVersionPdfHtml, injectGolden5, planVersionPdf, toReportInput, versionZombies, type StoredVersionLike } from '../../src/lib/report/html';

const OUT = process.env.P7_OUT;

type CaseSpec =
  | { id: string; label: string; kind: 'button'; corpusId: string; key: string } // key = "ss<0|1>-g5<on|off>"
  | { id: string; label: string; kind: 'plain'; corpusId: string; key: string } // key = variant key d0-s0 / d0-s1
  | { id: string; label: string; kind: 'version'; scenarioId: string };

/** 14 recorded button cases, 6 direct cases, 2 version-PDF cases (22 in total). */
const CASES: CaseSpec[] = [
  { id: 'c01-basic-he', label: 'he, default order', kind: 'button', corpusId: 'basic-he', key: 'ss0-g5off' },
  { id: 'c02-basic-he-ss1-g5', label: 'he, severity sort ON + Golden 5', kind: 'button', corpusId: 'basic-he', key: 'ss1-g5on' },
  { id: 'c03-basic-en', label: 'en, default order', kind: 'button', corpusId: 'basic-en', key: 'ss0-g5off' },
  { id: 'c04-basic-en-g5', label: 'en + Golden 5', kind: 'button', corpusId: 'basic-en', key: 'ss0-g5on' },
  { id: 'c05-exceptions-ss1', label: 'exceptions mix, severity sort ON', kind: 'button', corpusId: 'exceptions-mix', key: 'ss1-g5off' },
  { id: 'c06-exceptions-g5', label: 'exceptions mix + Golden 5', kind: 'button', corpusId: 'exceptions-mix', key: 'ss0-g5on' },
  { id: 'c07-only-ack', label: 'only acknowledged findings', kind: 'button', corpusId: 'only-ack', key: 'ss0-g5off' },
  { id: 'c08-long-titles', label: 'long titles (79/80/81 boundaries)', kind: 'button', corpusId: 'long-text-boundaries', key: 'ss0-g5off' },
  { id: 'c09-cover-custom', label: 'custom cover image', kind: 'button', corpusId: 'cover-custom', key: 'ss0-g5off' },
  { id: 'c10-golden5-ties-ss1', label: 'Golden 5 with severity ties, severity sort ON', kind: 'button', corpusId: 'golden5-ties', key: 'ss1-g5on' },
  { id: 'c11-mixed-60-g5', label: '60 mixed findings + Golden 5', kind: 'button', corpusId: 'mixed-60', key: 'ss0-g5on' },
  { id: 'c12-replacer-pitfalls', label: 'titles with $ $& $1 and & < > "', kind: 'button', corpusId: 'replacer-pitfalls-he', key: 'ss0-g5off' },
  { id: 'c13-severity-ties-ss1', label: 'severity ties, severity sort ON', kind: 'button', corpusId: 'severity-ties', key: 'ss1-g5off' },
  { id: 'c14-recs-preambles', label: 'recommendation preambles', kind: 'button', corpusId: 'recs-preambles', key: 'ss0-g5off' },
  { id: 'c15-zero-findings', label: 'ZERO findings (legacy button disabled: direct POST only)', kind: 'plain', corpusId: 'zero-he', key: 'd0-s0' },
  { id: 'c16-evidence-images', label: 'evidence images (valid + invalid data URLs)', kind: 'plain', corpusId: 'evidence-data-urls', key: 'd0-s0' },
  { id: 'c17-cover-default', label: 'default cover', kind: 'plain', corpusId: 'cover-default', key: 'd0-s0' },
  { id: 'c18-big-500', label: '500 findings', kind: 'plain', corpusId: 'big-500', key: 'd0-s0' },
  { id: 'c19-all-categories-en-ss1', label: 'en, all 9 categories, severity sort ON', kind: 'plain', corpusId: 'all-categories-en', key: 'd0-s1' },
  { id: 'c20-markdown-links-he', label: 'markdown and links', kind: 'plain', corpusId: 'markdown-links-he', key: 'd0-s0' },
  { id: 'c21-version-minor-regression', label: 'VERSION PDF minor 1.2, regression chapter + trend text, draft', kind: 'version', scenarioId: 'v-minor-zombies-trend' },
  { id: 'c22-version-minor-en-sorted', label: 'VERSION PDF minor 1.2, en, severity sort ON, published', kind: 'version', scenarioId: 'v-minor-zombies-trend-en-sorted' },
];

/** The meta the legacy button sends when no recording exists (17 keys, synthetic): fixed. */
const SYNTHETIC_META = {
  client: 'Example Client Ltd',
  subscriptionIds: 'aaaaaaaa-0000-4000-8000-000000000001',
  cloud: 'AWS',
  env: 'dev,prod',
  range: '01/10/2026 - 31/10/2026',
  consultant: 'Example Consultant',
  reportDate: '05/11/2026',
  reportRisk: 'גבוהה',
  execSummary: 'Example executive summary.',
  keyTopics: 'Topic one\nTopic two',
  teamName: 'Example Security Team',
  orgName: 'Example Org',
  footerText: 'Confidential - example only',
  coverNote: 'Example cover note.',
  coverImage: null,
  reportVersion: '1.0',
  reportLang: 'he',
};

const corpus = loadCorpus();
const golden = loadGolden();
const byId = new Map(allCases().map((c) => [c.id, c]));
void loadCorpusBig;

function variantOf(corpusId: string, key: string): VariantSpec {
  const c = byId.get(corpusId)!;
  const v = c.variants.find((x) => variantKey(x) === key);
  if (!v) throw new Error(`no variant ${key} in ${corpusId}`);
  return v;
}

describe('phase7 pdf inputs', () => {
  it('writes the HTML and the request bodies of every case', () => {
    expect(OUT, 'P7_OUT must be set (the python script sets it)').toBeTruthy();
    mkdirSync(OUT!, { recursive: true });
    const manifest: Array<Record<string, unknown>> = [];

    for (const spec of CASES) {
      const w = (name: string, content: string) => writeFileSync(resolve(OUT!, `${spec.id}.${name}`), content, 'utf8');
      let legacyHtml: string;
      let newHtml: string;
      let appHtml: string;
      let legacyMeta: Record<string, unknown>;
      let newBody: { html: string; meta: Record<string, string> };
      let query = '';
      let source: string;
      let findings = 0;

      if (spec.kind === 'version') {
        const sc = corpus.versionScenarios.find((s) => s.id === spec.scenarioId) as VersionScenario;
        const g = golden.versionPdf[sc.id]!;
        legacyHtml = g.renderPdf.html;
        legacyMeta = g.renderPdf.meta;
        query = g.renderPdf.query;
        source = `legacy page version-PDF scenario ${sc.id} (${g.calls.length} stubbed calls)`;
        // the flow of `data/versionPdf.ts` / golden.version.test.ts
        const stored = sc.snapshots[sc.ver]! as StoredVersionLike;
        const versionsList = sc.versions === 'fail' ? null : sc.versions;
        const plan = planVersionPdf(stored, sc.ver, null);
        const versions = plan.minor ? versionsList : null;
        const planned = planVersionPdf(stored, sc.ver, versions);
        let prior: StoredVersionLike | null = null;
        let trendText = '';
        if (planned.priorVersion) {
          prior = (sc.snapshots[planned.priorVersion] as StoredVersionLike | undefined) ?? null;
          if (prior && versionZombies(stored, prior).length > 0) trendText = sc.trend.mode === 'ok' ? sc.trend.text : '';
        }
        const built = buildVersionPdfHtml({ stored, ver: sc.ver, versions, prior, trendText, severitySort: sc.severitySort, coverDefault: corpus.defaultCoverDataUrl });
        newHtml = built.html;
        appHtml = built.html; // the version path has only one builder call chain
        newBody = buildPdfBody(built.html, { meta: stored.meta as never });
        findings = stored.findings.length;
        expect(built.chapter, 'regression chapter present').toBe(true);
      } else {
        const c = byId.get(spec.corpusId)!;
        findings = c.snapshot.findings.length;
        if (spec.kind === 'button') {
          const rec = golden.requests[spec.corpusId]!.pdf[spec.key]!;
          if (rec.disabled || !rec.request) throw new Error(`${spec.id}: the oracle has no recorded request for ${spec.key}`);
          legacyHtml = rec.request.body.html as string;
          legacyMeta = rec.request.body.meta!;
          source = `legacy page button capture ${spec.corpusId}/pdf/${spec.key}`;
          const severitySort = spec.key.startsWith('ss1');
          const g5 = spec.key.endsWith('g5on');
          const input = toReportInput(c.snapshot, { coverDefault: corpus.defaultCoverDataUrl });
          const plain = buildReportHtml(input, { severitySort });
          newHtml = g5 ? injectGolden5(plain, input.findings) : plain;
          const norm = normalizeSnapshot(c.snapshot);
          if (!norm.ok) throw new Error(`${spec.id}: normalizeSnapshot refused the corpus snapshot (${norm.reason})`);
          const snap = buildSnapshot({ ...fromLegacy(norm.snapshot), ctx: undefined }, 'render');
          appHtml = buildExportHtml(snap, { kind: 'pdf', golden5: g5, severitySort, loadedDraft: false, coverDefault: corpus.defaultCoverDataUrl }).html;
          newBody = buildPdfBody(appHtml, snap);
        } else {
          const v = variantOf(spec.corpusId, spec.key);
          const gv = golden.cases[spec.corpusId]!.variants[spec.key]!;
          if (!('html' in gv)) throw new Error(`${spec.id}: oracle holds only a hash for ${spec.key}`);
          legacyHtml = gv.html;
          legacyMeta = SYNTHETIC_META;
          source = `legacy page builder output ${spec.corpusId}/${spec.key} + fixed synthetic meta`;
          newHtml = buildCaseHtml(c, v);
          const norm = normalizeSnapshot(c.snapshot);
          if (!norm.ok) throw new Error(`${spec.id}: normalizeSnapshot refused the corpus snapshot (${norm.reason})`);
          const core = fromLegacy(norm.snapshot);
          const snap = buildSnapshot({ ...core, ctx: undefined }, 'render');
          appHtml = buildExportHtml(snap, { kind: 'pdf', golden5: false, severitySort: v.severitySort, loadedDraft: false, coverDefault: corpus.defaultCoverDataUrl }).html;
          // no recorded meta: both sides carry the same fixed synthetic meta, the new side through the whitelist
          newBody = buildPdfBody(appHtml, { meta: { ...SYNTHETIC_META } as never });
        }
      }

      w('legacy.html', legacyHtml);
      w('new.html', newHtml);
      w('app.html', appHtml);
      w('legacy-body.json', JSON.stringify({ html: legacyHtml, meta: legacyMeta }));
      w('new-body.json', JSON.stringify(newBody));
      manifest.push({
        id: spec.id,
        label: spec.label,
        kind: spec.kind,
        source,
        findings,
        query,
        htmlLength: legacyHtml.length,
        legacyEqualsNew: legacyHtml === newHtml,
        legacyEqualsApp: legacyHtml === appHtml,
        legacyMeta,
        newMeta: newBody.meta,
        newBodyKeys: Object.keys(newBody),
      });
    }
    writeFileSync(resolve(OUT!, 'manifest.json'), JSON.stringify({ cases: manifest }, null, 1), 'utf8');
    expect(manifest).toHaveLength(CASES.length);
  });
});

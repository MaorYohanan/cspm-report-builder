import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient, resetApiClientState } from '../api/client';
import type { SessionRole } from '../api/domain';
import { useAiSettings } from '../lib/aiSettings';
import { PDF_META_KEYS } from '../lib/report/exportPayload';
import { ALL_PDF_FIXES } from '../lib/report/html';
import { buildVersionPdfHtml, buildRegressionTrendBody, planVersionPdf, versionZombies, type StoredVersionLike } from '../lib/report/html/regression';
import { loadCorpus, type CorpusSnapshot, type VersionScenario } from '../lib/report/html/golden.fixtures';
import { docHash } from '../lib/report/snapshot';
import { installFetchMock, type FetchMock, type MockRoute } from '../test/fetchMock';
import { meAs } from '../test/fixtures';
import { hookWrapper } from '../test/hookWrapper';
import { resetDefaultCoverCache } from './defaultCover';
import { liveReportDoc } from './report';
import { useVersionPdf, type VersionPdfDeps, type VersionPdfOutcome } from './versionPdf';

/*
 * `useVersionPdf` against a fetch mock. The snapshots are the SYNTHETIC version scenarios of the HTML oracle (`lib/report/html/__fixtures__/corpus.json`); the exact
 * bytes of the HTML are golden-tested in `lib/report/html/golden.version.test.ts`, so here the HTML POSTed must equal `buildVersionPdfHtml` for the same inputs, and the
 * flow (calls, degrade rules, busy, role, cap, abort, the untouched working report) is what is under test.
 */
const corpus = loadCorpus();
const scenario = (id: string): VersionScenario => {
  const sc = corpus.versionScenarios.find((s) => s.id === id);
  if (!sc) throw new Error(`no scenario ${id}`);
  return sc;
};
const COVER = corpus.defaultCoverDataUrl;
const BYTES = new Uint8Array([37, 80, 68, 70, 45]); // "%PDF-"

const snapshotOf = (sc: VersionScenario, v: string) => sc.snapshots[v] as CorpusSnapshot & { riskScore?: unknown };
const PATH = (sc: VersionScenario, v: string) => `/api/products/${sc.productId}/versions/${v}`;

/** The routes the legacy flow's stubs had: stored snapshots (404 for a missing one), the versions list, the trend endpoint, the renderer. */
function routesFor(sc: VersionScenario, over: { trend?: Partial<MockRoute> | null; render?: Partial<MockRoute> } = {}): MockRoute[] {
  const routes: MockRoute[] = Object.keys(sc.snapshots).map((v) => ({ url: PATH(sc, v), body: sc.snapshots[v] }));
  routes.push({ url: `/api/products/${sc.productId}/versions`, ...(sc.versions === 'fail' ? { status: 500, body: { error: 'boom' } } : { body: sc.versions }) });
  if (over.trend !== null) {
    const t = sc.trend;
    routes.push({
      method: 'POST',
      url: '/api/generate-regression-trend',
      ...(t.mode === 'ok' ? { body: { trend_text: t.text, model: 'm' } } : t.mode === 'http' ? { status: t.status, body: { error: 'x' } } : { networkError: true }),
      ...over.trend,
    });
  }
  routes.push({ method: 'POST', url: '/api/render-pdf', body: BYTES, headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="server-slug.pdf"' }, ...over.render });
  return routes;
}

let api: FetchMock;
let save: ReturnType<typeof vi.fn<(blob: Blob, name: string) => void>>;
beforeEach(() => {
  localStorage.clear();
  resetApiClientState();
  save = vi.fn();
  useAiSettings.setState({ aiEnabled: true });
  liveReportDoc.getState().reset();
  resetDefaultCoverCache();
  return configureApiClient({ navigateToLogin: vi.fn(), onForbidden: vi.fn() });
});
afterEach(() => {
  api?.restore();
  liveReportDoc.getState().reset();
  vi.restoreAllMocks();
});

function setup(sc: VersionScenario, routes: readonly MockRoute[] = routesFor(sc), deps: VersionPdfDeps = {}, mode: 'live' | 'mock' = 'live') {
  api = installFetchMock([...routes, meAs('editor')]);
  const { wrapper } = hookWrapper(mode, '/');
  return renderHook(() => useVersionPdf(sc.productId, { save, role: 'editor', loadCover: () => Promise.resolve(COVER), ...deps }), { wrapper });
}

async function run(hook: ReturnType<typeof setup>, ver: string): Promise<VersionPdfOutcome> {
  let outcome!: VersionPdfOutcome;
  await act(async () => {
    outcome = await hook.result.current.exportVersionPdf(ver);
  });
  return outcome;
}
const pdfCalls = () => api.callsTo('POST', '/api/render-pdf');
const sentHtml = (): string => (pdfCalls()[0]?.body as { html: string }).html;
const callList = () => api.calls.filter((c) => c.path !== '/api/me').map((c) => `${c.method} ${c.path}`);

/** What the golden-tested pure function builds for the same inputs the flow fetched. */
function expectedHtml(sc: VersionScenario, args: { versions: VersionScenario['versions'] | null; prior?: string | null; trendText?: string; severitySort?: boolean }): string {
  const stored = snapshotOf(sc, sc.ver) as unknown as StoredVersionLike;
  const priorSnap = args.prior ? (snapshotOf(sc, args.prior) as unknown as StoredVersionLike) : null;
  return buildVersionPdfHtml({
    stored,
    ver: sc.ver,
    versions: args.versions === 'fail' ? null : args.versions,
    prior: priorSnap,
    trendText: args.trendText ?? '',
    severitySort: args.severitySort ?? false,
    coverDefault: COVER,
    fixes: ALL_PDF_FIXES, // the app turns the flag-gated output changes on
  }).html;
}

describe('major version', () => {
  it('GET the version, NO versions-list call, ONE POST /api/render-pdf?productId&ver with the HTML of buildVersionPdfHtml and the seven meta keys; saved under the legacy name', async () => {
    const sc = scenario('v-major');
    const hook = setup(sc);
    const outcome = await run(hook, sc.ver);
    expect(callList()).toEqual([`GET ${PATH(sc, sc.ver)}`, 'POST /api/render-pdf']);
    const [call] = pdfCalls();
    expect(call?.query.get('productId')).toBe(sc.productId);
    expect(call?.query.get('ver')).toBe(sc.ver);
    expect(sentHtml()).toBe(expectedHtml(sc, { versions: null }));
    expect(Object.keys((call?.body as { meta: object }).meta).sort()).toEqual([...PDF_META_KEYS].sort());
    expect(save).toHaveBeenCalledTimes(1);
    const [blob, name] = save.mock.calls[0] as [Blob, string];
    expect(blob.size).toBe(BYTES.length);
    expect(name).toBe('cspm_report_Example_Client_Ltd_AWS_dev-prod_05-11-2026.pdf');
    expect(outcome).toMatchObject({ ok: true, ver: sc.ver, name, bytes: BYTES.length, isDraft: false, chapter: false, priorVersion: null, trend: 'none', notes: [] });
    // the legacy flag belongs to the report exports, not to a stored version
    expect(localStorage.getItem('cspm_has_exported')).toBeNull();
  });
});

describe('default cover', () => {
  it('without an injected loader the shared loader fetches /assets/cover.png once and the cover is in the HTML; a missing cover just leaves it out', async () => {
    const sc = scenario('v-major');
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    api = installFetchMock([...routesFor(sc), { url: '/assets/cover.png', body: png, headers: { 'Content-Type': 'image/png' } }, meAs('editor')]);
    const { wrapper } = hookWrapper('live', '/');
    const hook = renderHook(() => useVersionPdf(sc.productId, { save, role: 'editor' }), { wrapper });
    await run(hook, sc.ver);
    expect(api.callsTo('GET', '/assets/cover.png')).toHaveLength(1);
    expect(sentHtml()).toContain('data:image/png;base64,');
    api.restore();

    resetDefaultCoverCache();
    api = installFetchMock([...routesFor(sc), { url: '/assets/cover.png', status: 404, body: 'nope' }, meAs('editor')]);
    const hook2 = renderHook(() => useVersionPdf(sc.productId, { save, role: 'editor' }), { wrapper });
    expect(await run(hook2, sc.ver)).toMatchObject({ ok: true });
    expect(sentHtml()).not.toContain('data:image/png;base64,');
  });
});

describe('minor version with zombies', () => {
  it('lists the versions, reads the prior published one, asks the AI trend ONCE (legacy body), and POSTs the HTML with the chapter and the paragraph', async () => {
    const sc = scenario('v-minor-zombies-trend');
    const hook = setup(sc);
    const outcome = await run(hook, sc.ver);
    expect(callList()).toEqual([`GET ${PATH(sc, sc.ver)}`, `GET /api/products/${sc.productId}/versions`, `GET ${PATH(sc, '1.1')}`, 'POST /api/generate-regression-trend', 'POST /api/render-pdf']);
    const stored = snapshotOf(sc, sc.ver) as unknown as StoredVersionLike;
    const prior = snapshotOf(sc, '1.1') as unknown as StoredVersionLike;
    const model = useAiSettings.getState().model;
    expect(api.callsTo('POST', '/api/generate-regression-trend')[0]?.body).toEqual(JSON.parse(JSON.stringify(buildRegressionTrendBody(stored, prior, versionZombies(stored, prior), model))));
    const text = sc.trend.mode === 'ok' ? sc.trend.text : '';
    expect(sentHtml()).toBe(expectedHtml(sc, { versions: sc.versions, prior: '1.1', trendText: text }));
    expect(sentHtml()).toContain('regression-chapter');
    expect(sentHtml()).toContain('trend-paragraph');
    expect(pdfCalls()[0]?.query.get('ver')).toBe(sc.ver);
    expect(outcome).toMatchObject({ ok: true, isDraft: true, chapter: true, priorVersion: '1.1', trend: 'ok', notes: [] });
  });

  it('the selected AI model is sent as `model`; an explicit one wins', async () => {
    const sc = scenario('v-minor-zombies-trend');
    const hook = setup(sc, routesFor(sc), { model: 'gemini-test' });
    await run(hook, sc.ver);
    expect((api.callsTo('POST', '/api/generate-regression-trend')[0]?.body as { model: string }).model).toBe('gemini-test');
  });

  it('English published report with severity sort ON in the stored preference: the HTML is the sorted, un-watermarked one', async () => {
    localStorage.setItem('export-severity-sort-enabled', 'true');
    const sc = scenario('v-minor-zombies-trend-en-sorted');
    const hook = setup(sc);
    const outcome = await run(hook, sc.ver);
    expect(sentHtml()).toBe(expectedHtml(sc, { versions: sc.versions, prior: '1.1', trendText: 'English trend text.', severitySort: true }));
    expect(outcome).toMatchObject({ ok: true, isDraft: false, chapter: true });
  });

  it.each([
    ['500', { status: 500, body: { error: 'x' } }],
    ['429', { status: 429, body: { error: 'slow down' } }],
    ['501 (AI not configured)', { status: 501, body: { error: 'AI is not configured' } }],
    ['network failure', { networkError: true }],
  ] as Array<[string, Partial<MockRoute>]>)('the trend answers %s: the PDF is still produced, the chapter has the table only', async (_label, trend) => {
    const sc = scenario('v-minor-zombies-trend-500');
    const hook = setup(sc, routesFor(sc, { trend }));
    const outcome = await run(hook, sc.ver);
    expect(pdfCalls()).toHaveLength(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(sentHtml()).toBe(expectedHtml(sc, { versions: sc.versions, prior: '1.1', trendText: '' }));
    expect(sentHtml()).toContain('regression-table');
    expect(sentHtml()).not.toContain('trend-paragraph');
    expect(outcome).toMatchObject({ ok: true, chapter: true, trend: 'failed', notes: ['trendFailed'] });
  });

  it('an empty trend text (200) is not a failure: table only, no note', async () => {
    const sc = scenario('v-minor-zombies-trend-empty');
    const hook = setup(sc);
    const outcome = await run(hook, sc.ver);
    expect(sentHtml()).not.toContain('trend-paragraph');
    expect(outcome).toMatchObject({ ok: true, chapter: true, trend: 'none', notes: [] });
  });

  it('AI switched off (health said so): the trend is not even asked for; the table is still in the PDF', async () => {
    useAiSettings.setState({ aiEnabled: false });
    const sc = scenario('v-minor-zombies-trend');
    const hook = setup(sc);
    const outcome = await run(hook, sc.ver);
    expect(api.callsTo('POST', '/api/generate-regression-trend')).toHaveLength(0);
    expect(sentHtml()).toBe(expectedHtml(sc, { versions: sc.versions, prior: '1.1', trendText: '' }));
    expect(outcome).toMatchObject({ ok: true, chapter: true, trend: 'none', notes: [] });
  });
});

describe('minor version without a chapter', () => {
  it('no published version below it: no prior fetch, no trend call, no chapter', async () => {
    const sc = scenario('v-minor-no-prior');
    const hook = setup(sc);
    const outcome = await run(hook, sc.ver);
    expect(callList()).toEqual([`GET ${PATH(sc, sc.ver)}`, `GET /api/products/${sc.productId}/versions`, 'POST /api/render-pdf']);
    expect(sentHtml()).toBe(expectedHtml(sc, { versions: sc.versions }));
    expect(outcome).toMatchObject({ ok: true, chapter: false, priorVersion: null, trend: 'none', notes: [] });
  });

  it('a prior version with zero zombies: it is read, but no trend call and no chapter', async () => {
    const sc = scenario('v-minor-no-zombies');
    const hook = setup(sc);
    const outcome = await run(hook, sc.ver);
    expect(callList()).toEqual([`GET ${PATH(sc, sc.ver)}`, `GET /api/products/${sc.productId}/versions`, `GET ${PATH(sc, '1.1')}`, 'POST /api/render-pdf']);
    expect(sentHtml()).toBe(expectedHtml(sc, { versions: sc.versions, prior: '1.1' }));
    expect(outcome).toMatchObject({ ok: true, chapter: false, trend: 'none' });
  });

  it('the versions list fails: the PDF is still sent, without the chapter, with a note', async () => {
    const sc = scenario('v-versions-list-fails');
    const hook = setup(sc);
    const outcome = await run(hook, sc.ver);
    expect(callList()).toEqual([`GET ${PATH(sc, sc.ver)}`, `GET /api/products/${sc.productId}/versions`, 'POST /api/render-pdf']);
    expect(sentHtml()).toBe(expectedHtml(sc, { versions: 'fail' }));
    expect(sentHtml()).not.toContain('regression-chapter');
    expect(outcome).toMatchObject({ ok: true, chapter: false, notes: ['versionsListFailed'] });
  });

  it('the prior version cannot be read (404): the PDF is still sent, without the chapter, with a note', async () => {
    const sc = scenario('v-minor-zombies-trend');
    const hook = setup(sc, [{ url: PATH(sc, '1.1'), status: 404, body: { error: 'Version not found' } }, ...routesFor(sc)]);
    const outcome = await run(hook, sc.ver);
    expect(api.callsTo('POST', '/api/generate-regression-trend')).toHaveLength(0);
    expect(sentHtml()).toBe(expectedHtml(sc, { versions: sc.versions }));
    expect(outcome).toMatchObject({ ok: true, chapter: false, notes: ['priorFetchFailed'] });
  });
});

describe('draft and system version', () => {
  it('a draft carries the DRAFT watermark; a published version does not; the cover shows the system version', async () => {
    const draft = scenario('v-minor-zombies-trend');
    const hook = setup(draft);
    const outcome = await run(hook, draft.ver);
    expect(outcome).toMatchObject({ ok: true, isDraft: true });
    expect(sentHtml()).toContain('content: "טיוטה";');
    api.restore();

    const published = scenario('v-minor-zombies-trend-en-sorted');
    const hook2 = setup(published);
    const outcome2 = await run(hook2, published.ver);
    expect(outcome2).toMatchObject({ ok: true, isDraft: false });
    expect(sentHtml()).not.toContain('content: "טיוטה";');
    expect(sentHtml()).not.toContain('content: "DRAFT";');
  });

  it('the system version (top-level `version`) wins over the version asked for, in the HTML; the URL still carries the version asked for', async () => {
    const sc = scenario('v-system-version-differs');
    const hook = setup(sc);
    await run(hook, sc.ver);
    const sys = String(snapshotOf(sc, sc.ver).version);
    expect(sentHtml()).toContain(sys);
    expect(planVersionPdf(snapshotOf(sc, sc.ver), sc.ver, null).systemVersion).toBe(sys);
    expect(pdfCalls()[0]?.query.get('ver')).toBe(sc.ver);
  });
});

describe('roles, busy lock, cap, abort', () => {
  it('a viewer: `can` is false and nothing is requested', async () => {
    const sc = scenario('v-major');
    const hook = setup(sc, routesFor(sc), { role: 'viewer' as SessionRole });
    expect(hook.result.current.can).toBe(false);
    const outcome = await run(hook, sc.ver);
    expect(outcome).toMatchObject({ ok: false, reason: 'forbidden', errorKey: 'scr.report-live-p7.err.forbidden' });
    expect(callList()).toEqual([]);
    expect(save).not.toHaveBeenCalled();
  });

  it('an editor can', () => {
    const hook = setup(scenario('v-major'));
    expect(hook.result.current.can).toBe(true);
  });

  it('a double click while one run is on the wire is ignored: ONE POST, the second answers busy', async () => {
    const sc = scenario('v-major');
    const hook = setup(sc, routesFor(sc, { render: { delayMs: 60 } }));
    let first!: Promise<VersionPdfOutcome>;
    let second!: VersionPdfOutcome;
    await act(async () => {
      first = hook.result.current.exportVersionPdf(sc.ver);
      second = await hook.result.current.exportVersionPdf(sc.ver);
    });
    expect(second).toMatchObject({ ok: false, reason: 'busy' });
    await act(async () => {
      expect(await first).toMatchObject({ ok: true });
    });
    expect(pdfCalls()).toHaveLength(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(hook.result.current.isBusy(sc.ver)).toBe(false);
  });

  it('the busy lock is per version: another version runs at the same time; the same one is free again afterwards', async () => {
    const sc = scenario('v-versions-list-fails');
    const hook = setup(sc, routesFor(sc, { render: { delayMs: 40 } }));
    let a!: Promise<VersionPdfOutcome>;
    let b!: Promise<VersionPdfOutcome>;
    await act(async () => {
      a = hook.result.current.exportVersionPdf('1.2');
      b = hook.result.current.exportVersionPdf('1.1');
      await Promise.all([a, b]);
    });
    expect(await a).toMatchObject({ ok: true });
    expect(await b).toMatchObject({ ok: true });
    expect(pdfCalls()).toHaveLength(2);
    expect((await run(hook, '1.2')).ok).toBe(true);
  });

  it('over the 20 MB cap by the exact count: refused locally with the real sizes, nothing is POSTed', async () => {
    const sc = scenario('v-major');
    const huge = `data:image/png;base64,${'A'.repeat(21 * 1024 * 1024)}`;
    const hook = setup(sc, routesFor(sc), { loadCover: () => Promise.resolve(huge) });
    const outcome = await run(hook, sc.ver);
    expect(outcome).toMatchObject({ ok: false, reason: 'tooLarge', errorKey: 'scr.report-live-p7.err.tooLargeLocal', retryable: false });
    expect(outcome.ok === false && outcome.errorParams?.max).toBe('20.0 MB');
    expect(pdfCalls()).toHaveLength(0);
    expect(save).not.toHaveBeenCalled();
  });

  it('unmount aborts the run: nothing is saved, the outcome is "aborted" (no message)', async () => {
    const sc = scenario('v-major');
    const hook = setup(sc, routesFor(sc, { render: { delayMs: 80 } }));
    let pending!: Promise<VersionPdfOutcome>;
    act(() => {
      pending = hook.result.current.exportVersionPdf(sc.ver);
    });
    hook.unmount();
    expect(await pending).toMatchObject({ ok: false, reason: 'aborted', errorKey: null });
    expect(save).not.toHaveBeenCalled();
  });

  it('mock mode never reaches the network or the file system', async () => {
    const sc = scenario('v-major');
    const hook = setup(sc, routesFor(sc), {}, 'mock');
    const outcome = await run(hook, sc.ver);
    expect(outcome).toMatchObject({ ok: false, reason: 'unavailable' });
    expect(api.calls).toHaveLength(0);
    expect(save).not.toHaveBeenCalled();
  });
});

describe('errors', () => {
  it.each([
    ['500', { status: 500, body: { error: 'boom' } }, 'scr.report-live-p7.err.server', true],
    ['403', { status: 403, body: { error: 'Forbidden' } }, 'scr.report-live-p7.err.forbidden', false],
    ['429', { status: 429, body: { error: 'limit' } }, 'scr.report-live-p7.err.rateLimit', true],
    ['413 HTML page', { status: 413, body: '<html><title>413 Request Entity Too Large</title></html>' }, 'scr.report-live-p7.err.tooLarge', false],
    ['network', { networkError: true }, 'scr.report-live-p7.err.network', true],
  ] as Array<[string, Partial<MockRoute>, string, boolean]>)('the renderer answers %s: nothing saved, the mapped copy, retryable=%s', async (_l, render, key, retryable) => {
    const sc = scenario('v-major');
    const hook = setup(sc, routesFor(sc, { render }));
    const outcome = await run(hook, sc.ver);
    expect(outcome).toMatchObject({ ok: false, reason: 'failed', errorKey: key, retryable });
    expect(save).not.toHaveBeenCalled();
    // a retry is just another run: the lock was released
    expect(hook.result.current.isBusy(sc.ver)).toBe(false);
  });

  it('the stored version is gone (404): the "not found" copy, no list, no POST', async () => {
    const sc = scenario('v-major');
    const hook = setup(sc, [{ url: PATH(sc, sc.ver), status: 404, body: { error: 'Version not found' } }, ...routesFor(sc)]);
    const outcome = await run(hook, sc.ver);
    expect(outcome).toMatchObject({ ok: false, reason: 'failed', errorKey: 'scr.report-live-p7.versionpdf.err.notFound', retryable: false });
    expect(pdfCalls()).toHaveLength(0);
  });

  it('a failed run can be retried and then succeeds', async () => {
    const sc = scenario('v-major');
    const hook = setup(sc, [{ method: 'POST', url: '/api/render-pdf', status: 500, body: { error: 'x' }, times: 1 }, ...routesFor(sc)]);
    expect(await run(hook, sc.ver)).toMatchObject({ ok: false });
    expect(await run(hook, sc.ver)).toMatchObject({ ok: true });
    expect(pdfCalls()).toHaveLength(2);
    expect(save).toHaveBeenCalledTimes(1);
  });
});

describe('R8: the working report is untouched (decision D4)', () => {
  it('the working report document hash, revision, state object and the autosave storage are identical after the whole flow (draft, zombies, trend, chapter)', async () => {
    // a DIFFERENT report is open in the editor
    const other = corpus.cases[0]!;
    act(() => {
      expect(liveReportDoc.getState().loadSnapshot(other.snapshot, 'file').ok).toBe(true);
    });
    const before = { state: liveReportDoc.getState(), hash: docHash(liveReportDoc.getState(), 'autosave'), rev: liveReportDoc.getState().rev, json: JSON.stringify(liveReportDoc.getState().findings), storage: JSON.stringify({ ...localStorage }) };
    const sc = scenario('v-minor-zombies-trend');
    const hook = setup(sc);
    const outcome = await run(hook, sc.ver);
    expect(outcome).toMatchObject({ ok: true, chapter: true });
    const after = liveReportDoc.getState();
    expect(after).toBe(before.state);
    expect(docHash(after, 'autosave')).toBe(before.hash);
    expect(after.rev).toBe(before.rev);
    expect(JSON.stringify(after.findings)).toBe(before.json);
    expect(JSON.stringify({ ...localStorage })).toBe(before.storage);
  });

  it('rendering does not mutate what was fetched (the hook reads, never writes, the stored snapshot)', async () => {
    const sc = scenario('v-minor-zombies-trend');
    const before = JSON.stringify(sc.snapshots);
    const hook = setup(sc);
    await run(hook, sc.ver);
    expect(JSON.stringify(sc.snapshots)).toBe(before);
  });
});

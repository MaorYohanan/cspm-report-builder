import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient, resetApiClientState } from '../api/client';
import { AI_DEFAULT_MODEL, AI_MODELS, useAiSettings } from '../lib/aiSettings';
import { installFetchMock, type FetchMock, type MockRoute } from '../test/fetchMock';
import { fixtureBody, replay } from '../test/fixtures';
import { hookWrapper } from '../test/hookWrapper';
import { useBaselineCompare } from './reviewBaseline';
import { liveReportDoc, mockReportDoc } from './report';

/*
 * The live baseline / regression preview (G4): the default baseline by the legacy rule, the diff against the WORKING findings, the zombie rule,
 * and the AI trend paragraph on demand. Fetch-mock style (Phase 5): every request is listed, nothing is sent that the test did not expect.
 */
const PID = 'product-test';
const TREND_URL = '/api/generate-regression-trend';

let api: FetchMock;
beforeEach(() => {
  resetApiClientState();
  localStorage.clear();
  sessionStorage.clear();
  liveReportDoc.getState().reset();
  mockReportDoc.getState().reset();
  useAiSettings.setState({ aiEnabled: true, models: AI_MODELS, defaultModel: AI_DEFAULT_MODEL, model: AI_DEFAULT_MODEL });
  return configureApiClient({ navigateToLogin: vi.fn(), onForbidden: vi.fn() });
});
afterEach(() => {
  api?.restore();
  liveReportDoc.getState().reset();
  useAiSettings.setState({ aiEnabled: true, models: AI_MODELS, defaultModel: AI_DEFAULT_MODEL, model: AI_DEFAULT_MODEL });
});

/* ------------------------------------------------------------------ builders (synthetic data only) */
type Row = { version: string; status: 'draft' | 'published'; risk?: number };
const listRow = ({ version, status, risk = 10 }: Row) => ({ version, status, riskScore: risk, reportVersion: '1.0', savedAt: '2026-01-01T10:00:00Z', publishedAt: status === 'published' ? '2026-01-02T10:00:00Z' : null, versionNotes: '', versionType: 'minor' });
/** The list endpoint answers newest first. */
const listRoute = (rows: Row[]): MockRoute => ({ url: `/api/products/${PID}/versions`, body: [...rows].reverse().map(listRow) });

type Ex = { active: boolean; reason: string; source?: string; kind?: string };
const OPEN: Ex = { active: false, reason: '' };
const EXCLUDED: Ex = { active: true, reason: 'Synthetic reason' };
const TEMP: Ex = { active: true, reason: 'Synthetic reason', source: 'temp_excepted' };
const ACK: Ex = { active: true, reason: 'Synthetic reason', kind: 'acknowledge' };
const finding = (id: string, title: string, severity = 'high', exception: Ex = OPEN) => ({ id, title, severity, category: 'CSPM', description: 'Synthetic', impact: 'Synthetic', exception });
const detailRoute = (version: string, findings: object[], opts: { risk?: number; status?: 'draft' | 'published'; delayMs?: number } = {}): MockRoute => ({
  url: `/api/products/${PID}/versions/${version}`,
  body: { ...listRow({ version, status: opts.status ?? 'published', risk: opts.risk ?? 20 }), findings },
  ...(opts.delayMs ? { delayMs: opts.delayMs } : {}),
});
const healthOn = () => replay('health.ai-on');
const healthOff = () => replay('health.ai-off');
const meEditor = (): MockRoute => ({ url: '/api/me', body: { oauth_enabled: false, authenticated: true } });
const meViewer = (): MockRoute => ({ url: '/api/me', body: { oauth_enabled: true, authenticated: true, email: 'viewer@example.com', role: 'viewer' } });
const trendOk = (text = 'Synthetic trend paragraph.'): MockRoute => ({ method: 'POST', url: TREND_URL, body: { trend_text: text, model: 'gemini-2.5-flash' } });
const trendCalls = () => api.callsTo('POST', TREND_URL);

/** Seeds the live working report: its findings and the sidecar (product + the version it was loaded from). */
function seed(findings: object[], loadedVersion: string | null, productId: string | null = PID) {
  const doc = liveReportDoc.getState();
  doc.hydrate();
  doc.append(findings as Array<Record<string, unknown>>);
  doc.setCtx({ productId, loaded: loadedVersion ? { version: loadedVersion, status: 'draft' } : null });
}

function mount(override?: string | null, mode: 'live' | 'mock' = 'live', productId: string | null = PID) {
  return renderHook(({ v }: { v: string | null | undefined }) => useBaselineCompare(productId, v), { initialProps: { v: override }, wrapper: hookWrapper(mode).wrapper });
}
/** Waits until the editor role is known and the compare is ready. */
const ready = (r: { current: ReturnType<typeof useBaselineCompare> } | { result: { current: ReturnType<typeof useBaselineCompare> } }) => {
  const result = 'result' in r ? r.result : r;
  return waitFor(() => expect(result.current.status).toBe('ready'));
};
const detailGets = () => api.calls.filter((c) => c.method === 'GET' && /\/versions\/[^/]+$/.test(c.path)).map((c) => c.path.split('/').pop());

/* ------------------------------------------------------------------ default baseline */
describe('the default baseline: the legacy rule (highest PUBLISHED version strictly below the working version)', () => {
  it('no published version: nothing to compare with, no snapshot is fetched', async () => {
    api = installFetchMock([listRoute([{ version: '1.0', status: 'draft' }]), healthOn(), meEditor()]);
    seed([finding('A-1', 'Alpha')], '1.0');
    const { result } = mount();
    await waitFor(() => expect(result.current.status).toBe('noPublished'));
    expect(result.current).toMatchObject({ published: [], baseline: null, defaultBaseline: null, diff: null });
    expect(detailGets()).toEqual([]);
  });

  it('only a major version below a minor one: it is the default; the working major itself is not (not strictly below)', async () => {
    api = installFetchMock([listRoute([{ version: '1.0', status: 'published' }]), detailRoute('1.0', []), healthOn(), meEditor()]);
    seed([finding('A-1', 'Alpha')], '1.1');
    const first = mount();
    await ready(first);
    expect(first.result.current).toMatchObject({ defaultBaseline: '1.0', baseline: '1.0', currentVersion: '1.1' });
    first.unmount();

    // Working on the major 1.0 itself: nothing below it, so no default (the picker may still choose 1.0).
    liveReportDoc.getState().setCtx({ loaded: { version: '1.0', status: 'draft' } });
    const second = mount();
    await waitFor(() => expect(second.result.current.status).toBe('noBaseline'));
    expect(second.result.current).toMatchObject({ defaultBaseline: null, baseline: null });
    expect(second.result.current.published.map((p) => p.version)).toEqual(['1.0']);
  });

  it('a minor with several priors: the highest published one below it, versions above it are ignored', async () => {
    api = installFetchMock([
      listRoute([
        { version: '1.0', status: 'published' },
        { version: '1.1', status: 'published' },
        { version: '1.4', status: 'published' },
        { version: '2.0', status: 'published' },
      ]),
      detailRoute('1.1', []),
      healthOn(),
      meEditor(),
    ]);
    seed([finding('A-1', 'Alpha')], '1.2');
    const { result } = mount();
    await ready(result);
    expect(result.current).toMatchObject({ defaultBaseline: '1.1', baseline: '1.1' });
    expect(result.current.published.map((p) => p.version)).toEqual(['1.0', '1.1', '1.4', '2.0']);
    expect(detailGets()).toEqual(['1.1']);
  });

  it('a draft prior is skipped: the highest PUBLISHED one is the default', async () => {
    api = installFetchMock([listRoute([{ version: '1.0', status: 'published' }, { version: '1.1', status: 'draft' }]), detailRoute('1.0', []), healthOn(), meEditor()]);
    seed([finding('A-1', 'Alpha')], '1.2');
    const { result } = mount();
    await ready(result);
    expect(result.current).toMatchObject({ defaultBaseline: '1.0', baseline: '1.0' });
    expect(result.current.published.map((p) => p.version)).toEqual(['1.0']);
  });

  it('versions are numbered per environment: the default baseline is searched in the loaded version\'s own environment only (item h)', async () => {
    const env = (row: Row, environment: string) => ({ ...listRow(row), environment });
    const rows = [env({ version: '1.0', status: 'published' }, 'prod'), env({ version: '1.0', status: 'published' }, 'dev'), env({ version: '1.1', status: 'published' }, 'dev'), env({ version: '1.2', status: 'published' }, 'prod'), env({ version: '1.3', status: 'draft' }, 'dev')];
    api = installFetchMock([{ url: `/api/products/${PID}/versions`, body: [...rows].reverse() }, detailRoute('1.0', []), healthOn(), meEditor()]);
    // loaded from prod 1.2: the default is prod 1.0 (dev 1.1 is higher than it but another environment)
    seed([finding('A-1', 'Alpha')], 'prod@1.2');
    const { result } = mount();
    await ready(result);
    expect(result.current).toMatchObject({ currentVersion: 'prod@1.2', defaultBaseline: 'prod@1.0', baseline: 'prod@1.0' });
    expect(result.current.published.map((p) => p.version)).toEqual(['prod@1.0', 'dev@1.0', 'dev@1.1', 'prod@1.2']);
  });

  it('versions are numbered per environment: a report loaded from the oldest version of its environment has no default, whatever the others hold', async () => {
    const env = (row: Row, environment: string) => ({ ...listRow(row), environment });
    api = installFetchMock([{ url: `/api/products/${PID}/versions`, body: [env({ version: '1.0', status: 'published' }, 'prod'), env({ version: '1.0', status: 'published' }, 'dev'), env({ version: '2.0', status: 'published' }, 'dev')] }, healthOn(), meEditor()]);
    seed([finding('A-1', 'Alpha')], 'prod@1.0');
    const { result } = mount();
    await waitFor(() => expect(result.current.status).toBe('noBaseline'));
    expect(result.current.defaultBaseline).toBeNull();
  });

  it('a report not loaded from a version defaults to the product\'s LAST published version (user decision 2026-12-07); a report with no product is `noProduct` and sends nothing', async () => {
    api = installFetchMock([listRoute([{ version: '1.0', status: 'published' }, { version: '1.3', status: 'published' }, { version: '1.4', status: 'draft' }]), detailRoute('1.3', []), detailRoute('1.0', []), healthOn(), meEditor()]);
    seed([finding('A-1', 'Alpha')], null);
    const { result, rerender } = mount();
    await ready(result);
    expect(result.current).toMatchObject({ currentVersion: null, defaultBaseline: '1.3', baseline: '1.3' });
    // the picker still overrides the default
    rerender({ v: '1.0' });
    await ready(result);
    expect(result.current.baseline).toBe('1.0');

    const none = mount(undefined, 'live', null);
    expect(none.result.current.status).toBe('noProduct');
    expect(api.calls.some((c) => c.path === '/api/products//versions')).toBe(false);
  });

  it('mock mode: the hook is inert, no request at all', () => {
    api = installFetchMock([]);
    const { result } = mount(undefined, 'mock');
    expect(result.current.status).toBe('inactive');
    expect(result.current.trend.block).toBe('notReady');
    expect(api.calls).toEqual([]);
  });

  it('a failing list is `versionsError`, and retry reads it again', async () => {
    api = installFetchMock([{ url: `/api/products/${PID}/versions`, status: 500, body: { error: 'x' }, times: 1 }, listRoute([{ version: '1.0', status: 'published' }]), detailRoute('1.0', []), healthOn(), meEditor()]);
    seed([finding('A-1', 'Alpha')], '1.1');
    const { result } = mount();
    await waitFor(() => expect(result.current.status).toBe('versionsError'));
    act(() => result.current.retry());
    await ready(result);
  });

  it('a failing baseline snapshot is `error`, and retry reads it again', async () => {
    api = installFetchMock([listRoute([{ version: '1.0', status: 'published' }]), { url: `/api/products/${PID}/versions/1.0`, status: 500, body: { error: 'x' }, times: 1 }, detailRoute('1.0', []), healthOn(), meEditor()]);
    seed([finding('A-1', 'Alpha')], '1.1');
    const { result } = mount();
    await waitFor(() => expect(result.current.status).toBe('error'));
    act(() => result.current.retry());
    await ready(result);
  });
});

/* ------------------------------------------------------------------ the diff */
describe('the diff: the baseline snapshot against the WORKING findings', () => {
  it('counts added / fixed / changed (severity only) and unchanged; the risk is the baseline version\'s', async () => {
    api = installFetchMock([
      listRoute([{ version: '1.0', status: 'published', risk: 33 }]),
      detailRoute('1.0', [finding('A-1', 'Alpha', 'high'), finding('B-2', 'Bravo', 'medium'), finding('C-3', 'Charlie', 'low'), finding('E-5', 'Echo', 'low')], { risk: 33 }),
      healthOn(),
      meEditor(),
    ]);
    // A-1: severity raised (changed), B-2: same, D-4: new; C-3 and E-5 are gone (fixed).
    seed([finding('A-1', 'Alpha', 'critical'), finding('B-2', 'Bravo', 'medium'), finding('D-4', 'Delta', 'low')], '1.1');
    const { result } = mount();
    await ready(result);
    const diff = result.current.diff!;
    expect(diff.added.map((f) => f.id)).toEqual(['D-4']);
    expect(diff.removed.map((f) => f.id)).toEqual(['C-3', 'E-5']);
    expect(diff.changed.map((f) => f.id)).toEqual(['A-1']);
    expect(diff.unchanged).toBe(1);
    expect(result.current.baselineRisk).toBe(33);
  });

  it('follows the working report: an edit recomputes the counts without a new request', async () => {
    api = installFetchMock([listRoute([{ version: '1.0', status: 'published' }]), detailRoute('1.0', [finding('A-1', 'Alpha')]), healthOn(), meEditor()]);
    seed([finding('A-1', 'Alpha')], '1.1');
    const { result } = mount();
    await ready(result);
    expect(result.current.diff).toMatchObject({ unchanged: 1 });
    act(() => void liveReportDoc.getState().append([finding('Z-9', 'Zulu')] as Array<Record<string, unknown>>));
    await waitFor(() => expect(result.current.diff?.added.map((f) => f.id)).toEqual(['Z-9']));
    expect(detailGets()).toEqual(['1.0']);
  });

  it('works with the recorded real list and detail answers', async () => {
    const list = fixtureBody<Array<{ version: string; status: string }>>('versions.list');
    api = installFetchMock([{ url: '/api/products/product-b/versions', body: list }, replay('versions.detail'), healthOn(), meEditor()]);
    seed([finding('NEW-1', 'Synthetic new finding')], '1.2', 'product-b');
    const { result } = renderHook(() => useBaselineCompare('product-b'), { wrapper: hookWrapper('live').wrapper });
    await ready(result);
    expect(result.current.defaultBaseline).toBe('1.1');
    expect(result.current.diff?.added.map((f) => f.id)).toEqual(['NEW-1']);
  });
});

/* ------------------------------------------------------------------ zombies */
describe('zombies: excepted in the baseline (not temporary), active now, matched by trimmed lowercase title', () => {
  const zombiesOf = async (baselineFindings: object[], working: object[]) => {
    api = installFetchMock([listRoute([{ version: '1.0', status: 'published' }]), detailRoute('1.0', baselineFindings), healthOn(), meEditor()]);
    seed(working, '1.1');
    const r = mount();
    await ready(r);
    return r.result.current.zombies;
  };

  it('an excepted baseline finding that is active now is a zombie: the CURRENT finding\'s title and severity, prevStatus `הוחרג`', async () => {
    const z = await zombiesOf([finding('OLD-1', 'Open Port', 'high', EXCLUDED)], [finding('NEW-7', 'Open Port', 'critical')]);
    expect(z).toEqual([{ key: '0', id: 'NEW-7', title: 'Open Port', severity: 'critical', prevStatus: 'הוחרג' }]);
  });

  it('a temporary exception in the baseline is NOT a zombie', async () => {
    expect(await zombiesOf([finding('OLD-1', 'Open Port', 'high', TEMP)], [finding('NEW-7', 'Open Port')])).toEqual([]);
  });

  it('titles are matched trimmed and lowercased', async () => {
    const z = await zombiesOf([finding('OLD-1', '  Public BUCKET  ', 'high', EXCLUDED)], [finding('NEW-1', 'public bucket ')]);
    expect(z.map((x) => x.id)).toEqual(['NEW-1']);
  });

  it('a different title is not a match', async () => {
    expect(await zombiesOf([finding('OLD-1', 'Public bucket', 'high', EXCLUDED)], [finding('OLD-1', 'Public bucket 2')])).toEqual([]);
  });

  it('an acknowledged baseline finding counts as excepted (it is an active exception, kind acknowledge)', async () => {
    const z = await zombiesOf([finding('OLD-1', 'Weak cipher', 'medium', ACK)], [finding('NEW-1', 'Weak cipher', 'medium')]);
    expect(z.map((x) => x.title)).toEqual(['Weak cipher']);
  });

  it('a finding that is excepted NOW (excluded or acknowledged) is not a zombie', async () => {
    expect(await zombiesOf([finding('OLD-1', 'Weak cipher', 'medium', EXCLUDED), finding('OLD-2', 'Open Port', 'high', EXCLUDED)], [finding('N-1', 'Weak cipher', 'medium', EXCLUDED), finding('N-2', 'Open Port', 'high', ACK)])).toEqual([]);
  });

  it('a baseline finding that is not in the report any more is not a zombie; a never-excepted one is not either', async () => {
    expect(await zombiesOf([finding('OLD-1', 'Gone', 'high', EXCLUDED), finding('OLD-2', 'Stays open', 'high')], [finding('N-1', 'Stays open')])).toEqual([]);
  });

  it('repeated titles give one row per current finding', async () => {
    const z = await zombiesOf([finding('OLD-1', 'Dup', 'high', EXCLUDED)], [finding('N-1', 'Dup'), finding('N-2', 'Dup')]);
    expect(z.map((x) => x.id)).toEqual(['N-1', 'N-2']);
    expect(new Set(z.map((x) => x.key)).size).toBe(2);
  });
});

/* ------------------------------------------------------------------ the trend, on demand */
describe('the trend paragraph: only on request', () => {
  const base = [finding('OLD-1', 'Open Port', 'high', EXCLUDED), finding('OLD-2', 'Other', 'low')];
  const work = [finding('NEW-1', 'Open Port', 'critical'), finding('NEW-2', 'Fresh', 'low', TEMP)];
  const setup = (extra: MockRoute[] = [], opts: { working?: object[]; loaded?: string; health?: MockRoute; me?: MockRoute; baseline?: object[] } = {}) => {
    api = installFetchMock([...extra, listRoute([{ version: '1.0', status: 'published' }]), detailRoute('1.0', opts.baseline ?? base, { risk: 42 }), opts.health ?? healthOn(), opts.me ?? meEditor()]);
    seed(opts.working ?? work, opts.loaded ?? '1.1');
    return mount();
  };
  const unblocked = (r: ReturnType<typeof mount>) => waitFor(() => expect(r.result.current.trend.block).toBeNull());

  it('never sends anything by itself, however long it stays open', async () => {
    const r = setup([trendOk()]);
    await ready(r);
    await unblocked(r);
    await new Promise((res) => setTimeout(res, 50));
    expect(trendCalls()).toHaveLength(0);
    expect(r.result.current.trend).toMatchObject({ status: 'idle', text: null, applies: true });
  });

  it('run() sends exactly {prev_snapshot_data, curr_findings, zombies, model} and shows the trimmed answer', async () => {
    useAiSettings.setState({ model: 'gemini-2.5-pro' });
    const r = setup([trendOk('  A calm paragraph.  ')]);
    await ready(r);
    await unblocked(r);
    await act(async () => {
      await r.result.current.trend.run();
    });
    expect(trendCalls()).toHaveLength(1);
    expect(trendCalls()[0]?.body).toEqual({
      prev_snapshot_data: {
        riskScore: 42,
        findings: [
          { title: 'Open Port', severity: 'high', exception: { active: true, temp: false } },
          { title: 'Other', severity: 'low', exception: { active: false, temp: false } },
        ],
      },
      curr_findings: [
        { title: 'Open Port', severity: 'critical', exception: { active: false, temp: false } },
        { title: 'Fresh', severity: 'low', exception: { active: true, temp: true } },
      ],
      zombies: [{ title: 'Open Port', severity: 'critical', prevStatus: 'הוחרג' }],
      model: 'gemini-2.5-pro',
    });
    expect(Object.keys(trendCalls()[0]?.body as object).sort()).toEqual(['curr_findings', 'model', 'prev_snapshot_data', 'zombies']);
    expect(r.result.current.trend).toMatchObject({ status: 'done', text: 'A calm paragraph.', messageKey: null });
  });

  it('500 findings per list is accepted, 501 is refused before any request (block tooMany)', async () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => finding(`B-${i}`, `Filler ${i}`, 'low'));
    const ok = setup([trendOk()], { baseline: [...base, ...many(498)] });
    await ready(ok);
    await unblocked(ok);
    await act(async () => {
      await ok.result.current.trend.run();
    });
    expect(trendCalls()).toHaveLength(1);
    ok.unmount();
    api.restore();

    liveReportDoc.getState().reset();
    const over = setup([trendOk()], { baseline: [...base, ...many(499)] });
    await ready(over);
    await waitFor(() => expect(over.result.current.trend.block).toBe('tooMany'));
    await act(async () => {
      await over.result.current.trend.run();
    });
    expect(trendCalls()).toHaveLength(0);
  });

  it('too many WORKING findings is refused too', async () => {
    const many = Array.from({ length: 501 }, (_, i) => finding(`W-${i}`, `Work ${i}`, 'low'));
    const r = setup([trendOk()], { working: [finding('NEW-1', 'Open Port'), ...many] });
    await ready(r);
    await waitFor(() => expect(r.result.current.trend.block).toBe('tooMany'));
    expect(trendCalls()).toHaveLength(0);
  });

  it.each([
    [501, 'scr.api.err.notConfigured', 'notConfigured'],
    [429, 'scr.report.ai.live.err.rateLimit', 'rateLimit'],
    [502, 'scr.report.ai.live.err.upstream', 'upstream'],
  ] as const)('HTTP %i degrades to the table only (diff and zombies stay), names the problem and a retry works', async (status, key, issue) => {
    const r = setup([{ method: 'POST', url: TREND_URL, status, body: { error: 'x' }, times: 1 }, trendOk('Second time lucky.')]);
    await ready(r);
    await unblocked(r);
    await act(async () => {
      await r.result.current.trend.run();
    });
    expect(r.result.current.trend).toMatchObject({ status: 'error', issue, messageKey: key, text: null });
    expect(r.result.current.status).toBe('ready');
    expect(r.result.current.zombies).toHaveLength(1);
    expect(r.result.current.diff).not.toBeNull();
    await act(async () => {
      await r.result.current.trend.run();
    });
    expect(trendCalls()).toHaveLength(2);
    expect(r.result.current.trend).toMatchObject({ status: 'done', text: 'Second time lucky.' });
  });

  it('a network failure degrades the same way', async () => {
    const r = setup([{ method: 'POST', url: TREND_URL, networkError: true }]);
    await ready(r);
    await unblocked(r);
    await act(async () => {
      await r.result.current.trend.run();
    });
    expect(r.result.current.trend).toMatchObject({ status: 'error', issue: 'network' });
  });

  it('an empty answer is `done` with an empty text (the card says so)', async () => {
    const r = setup([trendOk('   ')]);
    await ready(r);
    await unblocked(r);
    await act(async () => {
      await r.result.current.trend.run();
    });
    expect(r.result.current.trend).toMatchObject({ status: 'done', text: '' });
  });

  it('a viewer cannot trigger it: blocked, and run() sends nothing', async () => {
    const r = setup([trendOk()], { me: meViewer() });
    await ready(r);
    await waitFor(() => expect(r.result.current.trend.block).toBe('viewer'));
    await act(async () => {
      await r.result.current.trend.run();
    });
    expect(trendCalls()).toHaveLength(0);
    expect(r.result.current.trend.status).toBe('idle');
    // The comparison itself is still readable by a viewer.
    expect(r.result.current.diff).not.toBeNull();
  });

  it('AI off on the server: blocked (aiOff), run() sends nothing', async () => {
    const r = setup([trendOk()], { health: healthOff() });
    await ready(r);
    await waitFor(() => expect(r.result.current.trend.block).toBe('aiOff'));
    await act(async () => {
      await r.result.current.trend.run();
    });
    expect(trendCalls()).toHaveLength(0);
  });

  it('while /api/health has not answered the trend waits (aiChecking), then opens', async () => {
    const r = setup([trendOk()], { health: { ...healthOn(), delayMs: 600 } });
    await ready(r);
    await waitFor(() => expect(r.result.current.trend.block).toBe('aiChecking'));
    await waitFor(() => expect(r.result.current.trend.block).toBeNull(), { timeout: 5000 });
  });

  it('a major working version never gets a trend (notMinor), however the baseline is chosen; the table stays', async () => {
    const r = setup([trendOk()], { loaded: '2.0' });
    await ready(r);
    await waitFor(() => expect(r.result.current.trend.block).toBe('notMinor'));
    expect(r.result.current.trend.applies).toBe(false);
    expect(r.result.current.zombies).toHaveLength(1);
    await act(async () => {
      await r.result.current.trend.run();
    });
    expect(trendCalls()).toHaveLength(0);
  });

  it('a report that was not loaded from a version has no trend (noVersion)', async () => {
    const r = setup([trendOk()], { loaded: '' });
    r.rerender({ v: '1.0' });
    await ready(r);
    await waitFor(() => expect(r.result.current.trend.block).toBe('noVersion'));
  });

  it('no zombie: nothing to write about (noZombies), no request (the legacy flow skips the AI too)', async () => {
    const r = setup([trendOk()], { working: [finding('NEW-1', 'Fresh')] });
    await ready(r);
    await waitFor(() => expect(r.result.current.trend.block).toBe('noZombies'));
    await act(async () => {
      await r.result.current.trend.run();
    });
    expect(trendCalls()).toHaveLength(0);
  });

  it('a second run() cancels the first: one answer is kept', async () => {
    const r = setup([{ method: 'POST', url: TREND_URL, body: { trend_text: 'First', model: 'm' }, delayMs: 40, times: 1 }, trendOk('Second')]);
    await ready(r);
    await unblocked(r);
    await act(async () => {
      void r.result.current.trend.run();
      await r.result.current.trend.run();
    });
    await waitFor(() => expect(r.result.current.trend.status).toBe('done'));
    expect(r.result.current.trend.text).toBe('Second');
  });

  it('aborts the request when the card goes away, and never updates after it', async () => {
    const signals: Array<AbortSignal | null | undefined> = [];
    const r = setup([{ ...trendOk(), delayMs: 60 }]);
    const inner = globalThis.fetch;
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('regression-trend')) signals.push(init?.signal);
      return inner(input, init);
    });
    await ready(r);
    await unblocked(r);
    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = r.result.current.trend.run();
    });
    await waitFor(() => expect(signals).toHaveLength(1));
    r.unmount();
    expect(signals[0]?.aborted).toBe(true);
    await pending;
  });
});

/* ------------------------------------------------------------------ the picker */
describe('the picker overrides the baseline for the PREVIEW only', () => {
  const two = (extra: MockRoute[] = []) => {
    api = installFetchMock([
      ...extra,
      listRoute([
        { version: '1.0', status: 'published', risk: 11 },
        { version: '1.1', status: 'published', risk: 22 },
        { version: '1.2', status: 'draft' },
      ]),
      detailRoute('1.0', [finding('A-1', 'Alpha', 'high', EXCLUDED), finding('B-2', 'Bravo')], { risk: 11 }),
      detailRoute('1.1', [finding('A-1', 'Alpha', 'high', EXCLUDED), finding('C-3', 'Charlie')], { risk: 22 }),
      healthOn(),
      meEditor(),
    ]);
    seed([finding('A-1', 'Alpha'), finding('B-2', 'Bravo'), finding('D-4', 'Delta')], '1.3');
    return mount();
  };

  it('the default is 1.1; picking 1.0 re-diffs against 1.0; the working report is untouched', async () => {
    const r = two();
    const before = JSON.stringify(liveReportDoc.getState().findings);
    await ready(r);
    expect(r.result.current).toMatchObject({ baseline: '1.1', defaultBaseline: '1.1', baselineRisk: 22 });
    expect(r.result.current.diff?.removed.map((f) => f.id)).toEqual(['C-3']);
    r.rerender({ v: '1.0' });
    await waitFor(() => expect(r.result.current.baseline).toBe('1.0'));
    await ready(r);
    expect(r.result.current.defaultBaseline).toBe('1.1');
    expect(r.result.current.baselineRisk).toBe(11);
    expect(r.result.current.diff?.added.map((f) => f.id)).toEqual(['D-4']);
    expect(r.result.current.zombies.map((z) => z.id)).toEqual(['A-1']);
    expect(JSON.stringify(liveReportDoc.getState().findings)).toBe(before);
    expect(api.calls.filter((c) => c.method !== 'GET')).toEqual([]);
  });

  it('`none` shows no comparison and fetches nothing more; a draft or unknown version is ignored (the default stays)', async () => {
    const r = two();
    await ready(r);
    const gets = detailGets().length;
    r.rerender({ v: 'none' });
    await waitFor(() => expect(r.result.current.status).toBe('none'));
    expect(r.result.current).toMatchObject({ baseline: null, diff: null, zombies: [] });
    expect(detailGets()).toHaveLength(gets);
    r.rerender({ v: '1.2' });
    await ready(r);
    expect(r.result.current.baseline).toBe('1.1');
    r.rerender({ v: '9.9' });
    await ready(r);
    expect(r.result.current.baseline).toBe('1.1');
    expect(detailGets()).not.toContain('1.2');
    expect(detailGets()).not.toContain('9.9');
  });

  it('changing the baseline discards a written paragraph (it was written for another comparison)', async () => {
    const r = two([trendOk('For 1.1')]);
    await ready(r);
    await waitFor(() => expect(r.result.current.trend.block).toBeNull());
    await act(async () => {
      await r.result.current.trend.run();
    });
    expect(r.result.current.trend).toMatchObject({ status: 'done', text: 'For 1.1' });
    r.rerender({ v: '1.0' });
    await waitFor(() => expect(r.result.current.baseline).toBe('1.0'));
    expect(r.result.current.trend.status).toBe('idle');
    expect(r.result.current.trend.text).toBeNull();
  });

  it('an edit of the working findings discards it too', async () => {
    const r = two([trendOk('Stale soon')]);
    await ready(r);
    await waitFor(() => expect(r.result.current.trend.block).toBeNull());
    await act(async () => {
      await r.result.current.trend.run();
    });
    expect(r.result.current.trend.status).toBe('done');
    act(() => void liveReportDoc.getState().append([finding('Z-9', 'Zulu')] as Array<Record<string, unknown>>));
    await waitFor(() => expect(r.result.current.trend.status).toBe('idle'));
  });
});

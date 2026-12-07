import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DiffSummaryRequest, VersionDetailRaw } from '../../api/types';
import { useAiSettings } from '../../lib/aiSettings';
import { fixtureBody } from '../../test/fixtures';
import { installLiveEnv, setupLive, T } from './_parts/live-test-utils';

/*
 * The Compare tab in LIVE mode: the pair is loaded with two GET .../versions/<v> and the diff is computed on the client with the
 * legacy rules. 1.1 is the RECORDED stored version of product-b (3 findings). 1.0 is hand-typed from it (the recorder only keeps one
 * stored version): CSPM-001 one severity lower (CHANGED), CSPM-002 identical, CSPM-003 absent (ADDED in 1.1), OLD-001 only here (REMOVED).
 */
installLiveEnv();

beforeEach(() => {
  act(() => useAiSettings.setState({ aiEnabled: true }));
});

const PATH = '/products/product-b/compare';
const v11 = () => fixtureBody<VersionDetailRaw>('versions.detail');
const v10 = (): VersionDetailRaw => {
  const base = v11();
  const [a, b] = base.findings;
  return { ...base, version: '1.0', riskScore: 15, findings: [{ ...a, severity: 'low' }, b!, { id: 'OLD-001', title: 'Old finding', severity: 'medium' }] };
};
const details = [
  { url: '/api/products/product-b/versions/1.1', body: v11() },
  { url: '/api/products/product-b/versions/1.0', body: v10() },
];
const aiOn = { url: '/api/health', body: fixtureBody('health.ai-on') };
const summaryUrl = '/api/generate-diff-summary';
const ready = () => screen.findByTestId('risk-pair');

describe('compare in live mode: the diff is computed client-side from the two stored versions', () => {
  it('loads both versions and shows risk, added / removed / changed with the legacy semantics, no demo chip', async () => {
    const { api, user } = setupLive(PATH, details);
    const pair = await ready();
    expect(pair).toHaveTextContent('15');
    expect(pair).toHaveTextContent('5');
    expect(api.callsTo('GET', '/api/products/product-b/versions/1.0')).toHaveLength(1);
    expect(api.callsTo('GET', '/api/products/product-b/versions/1.1')).toHaveLength(1);
    expect(screen.queryByTestId('demo-data-chip')).toBeNull();
    // default tab: ADDED (in the newer version only)
    expect(screen.getByTestId('diff-added-CSPM-003')).toBeInTheDocument();
    expect(screen.queryByTestId('diff-added-OLD-001')).toBeNull();
    await user.click(screen.getByRole('tab', { name: new RegExp(T('scr.product-compare.tab.removed')) }));
    expect(await screen.findByTestId('diff-removed-OLD-001')).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: new RegExp(T('scr.product-compare.tab.changed')) }));
    const row = await screen.findByTestId('diff-changed-CSPM-001');
    expect(within(row).getByText(T('scr.product-compare.field.severity'))).toBeInTheDocument();
    expect(within(row).getByText(T('severity.low'))).toBeInTheDocument(); // before
    expect(within(row).getAllByText(T('severity.high')).length).toBeGreaterThanOrEqual(1); // after (the row's own badge is the same severity)
    expect(within(row).getByText(T('kit.data.delta.bad'))).toBeInTheDocument(); // low -> high is a worsening
    // CSPM-002 is identical (unchanged), so it is in no list
    expect(screen.queryByTestId('diff-changed-CSPM-002')).toBeNull();
    expect(api.unmatched).toEqual([]);
  });

  it('says that finding ids are per-scan counters and no "open in the report" link is offered for a stored version', async () => {
    setupLive(PATH, details);
    await ready();
    expect(screen.getByTestId('diff-identity-note')).toHaveTextContent(T('scr.product-compare.idNote'));
    expect(screen.queryByRole('link', { name: new RegExp(T('scr.product-compare.openShort')) })).toBeNull();
  });

  it('swapping the pair keeps the loaded versions (no refetch) and reverses added / removed', async () => {
    const { api, user } = setupLive(PATH, details);
    await ready();
    await user.click(screen.getByRole('button', { name: T('scr.product-compare.swap') }));
    await waitFor(() => expect(screen.getByTestId('risk-pair')).toHaveTextContent(/5.*15/));
    expect(screen.getByTestId('diff-added-OLD-001')).toBeInTheDocument(); // what was removed is now added
    expect(api.callsTo('GET', '/api/products/product-b/versions/1.1')).toHaveLength(1);
  });

  it('comparing a version with itself is "no differences"', async () => {
    setupLive(`${PATH}?from=1.1&to=1.1`, details);
    expect(await screen.findByText(T('scr.product-compare.none.title'))).toBeInTheDocument();
    expect(screen.getByText(T('scr.product-compare.none.same'))).toBeInTheDocument();
  });

  it('needs two versions: one version shows the "need two" state', async () => {
    setupLive(PATH, [{ url: '/api/products/product-b/versions', body: [fixtureBody<unknown[]>('versions.list')[0]] }]);
    expect(await screen.findByText(T('scr.product-compare.need.title'))).toBeInTheDocument();
  });

  it('loading -> skeleton, then the comparison', async () => {
    setupLive(PATH, [{ url: '/api/products/product-b/versions/1.0', body: v10(), delayMs: 80 }, ...details]);
    expect(await screen.findByTestId('state-loading')).toBeInTheDocument();
    expect(await ready()).toBeInTheDocument();
  });

  it('a stored version that fails to load is the error banner of its kind, Retry recovers', async () => {
    const { api } = setupLive(PATH, [{ url: '/api/products/product-b/versions/1.0', status: 500, body: { error: 'boom' }, times: 3 }, ...details]);
    const banner = await screen.findByTestId('state-error', undefined, { timeout: 8000 });
    expect(within(banner).getByText(T('scr.api.err.server'))).toBeInTheDocument();
    api.prepend({ url: '/api/products/product-b/versions/1.0', body: v10() });
    await userEvent.click(within(banner).getByRole('button', { name: T('scr.state.retry') }));
    expect(await ready()).toBeInTheDocument();
  });
});

describe('the AI narrative (POST /api/generate-diff-summary)', () => {
  it('is requested with the legacy payload (counts, versions, risks, <= 5 added titles, the chosen model) and shown; in English a note says it is Hebrew', async () => {
    const { api } = setupLive(PATH, [aiOn, ...details, { method: 'POST', url: summaryUrl, body: { summary: 'סיכום לדוגמה של ההשוואה', model: 'gemini-2.5-flash' } }]);
    expect(await screen.findByTestId('narrative-text')).toHaveTextContent('סיכום לדוגמה של ההשוואה');
    expect(api.callsTo('POST', summaryUrl)).toHaveLength(1);
    const body = api.callsTo('POST', summaryUrl)[0]!.body as DiffSummaryRequest;
    expect(body).toEqual({
      added_count: 1,
      resolved_count: 1,
      changed_count: 1,
      risk_delta: -10,
      baseline_risk_score: 15,
      target_risk_score: 5,
      baseline_version: '1.0',
      target_version: '1.1',
      sample_titles: [v11().findings[2]!.title as string], // the title of CSPM-003, the one ADDED finding
      model: 'gemini-2.5-flash',
    });
    expect(screen.getByTestId('narrative-hebrew-note')).toBeInTheDocument();
  });

  it('a failed request hides the card silently (no error banner, no toast)', async () => {
    const { api } = setupLive(PATH, [aiOn, ...details, { method: 'POST', url: summaryUrl, status: 502, body: { error: 'Internal error' } }]);
    await ready();
    await waitFor(() => expect(api.callsTo('POST', summaryUrl)).toHaveLength(1));
    await waitFor(() => expect(screen.queryByTestId('narrative-loading')).toBeNull());
    expect(screen.queryByTestId('narrative-text')).toBeNull();
    expect(screen.queryByText(T('scr.product-compare.ai.title'))).toBeNull();
    expect(screen.queryByTestId('state-error')).toBeNull();
  });

  it('a 501 (no Gemini key) is the same silent hide', async () => {
    setupLive(PATH, [aiOn, ...details, { method: 'POST', url: summaryUrl, status: 501, body: { error: 'AI assist not configured (GEMINI_API_KEY not set)' } }]);
    await ready();
    await waitFor(() => expect(screen.queryByText(T('scr.product-compare.ai.title'))).toBeNull());
    expect(screen.queryByTestId('narrative-text')).toBeNull();
  });

  it('AI off on the server (/api/health ai_enabled false): no request at all and no card', async () => {
    const { api } = setupLive(PATH, details); // liveRoutes() answers health.ai-off by default
    await ready();
    await waitFor(() => expect(api.callsTo('GET', '/api/health').length).toBeGreaterThanOrEqual(1));
    expect(api.callsTo('POST', summaryUrl)).toHaveLength(0);
    expect(screen.queryByText(T('scr.product-compare.ai.title'))).toBeNull();
  });

  it('the server decides, not a stale store flag: /api/health ai_enabled true replaces aiEnabled false (useAiCapabilities, package E)', async () => {
    act(() => useAiSettings.setState({ aiEnabled: false }));
    const { api } = setupLive(PATH, [aiOn, ...details, { method: 'POST', url: summaryUrl, body: { summary: 'x', model: 'gemini-2.5-flash' } }]);
    await ready();
    await waitFor(() => expect(api.callsTo('POST', summaryUrl)).toHaveLength(1));
    expect(useAiSettings.getState().aiEnabled).toBe(true);
  });

});

describe('compare with versions per environment (item h)', () => {
  const row = (version: string, environment: string, savedAt: string) => ({ version, environment, reportVersion: '1.0', versionNotes: '', versionType: 'minor', status: 'published', savedAt, publishedAt: savedAt, riskScore: 5 });
  // newest saved first, as the list answers: dev 1.1, dev 1.0, prod 1.0
  const list = [row('1.1', 'dev', '2026-07-22T08:30:00Z'), row('1.0', 'dev', '2026-07-21T08:30:00Z'), row('1.0', 'prod', '2026-07-20T08:30:00Z')];

  it('the default pair is the last two versions of ONE environment, and each is read with its own ?env=', async () => {
    const { api } = setupLive(PATH, [
      { url: '/api/products/product-b/versions', body: list },
      { url: '/api/products/product-b/versions/1.1', body: { ...v11(), environment: 'dev' } },
      { url: '/api/products/product-b/versions/1.0', body: { ...v10(), environment: 'dev' } },
    ]);
    await ready();
    const gets = (v: string) => api.callsTo('GET', `/api/products/product-b/versions/${v}`).map((c) => c.query.get('env'));
    expect(gets('1.1')).toEqual(['dev']);
    expect(gets('1.0')).toEqual(['dev']); // dev's 1.0, never prod's
  });
});

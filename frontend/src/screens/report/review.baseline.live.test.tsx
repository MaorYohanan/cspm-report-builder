import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient, resetApiClientState } from '../../api/client';
import { liveReportDoc, mockReportDoc } from '../../data/report';
import { messages, type MessageKey } from '../../i18n';
import { AI_DEFAULT_MODEL, AI_MODELS, useAiSettings } from '../../lib/aiSettings';
import { initPrefs, usePrefs } from '../../lib/prefs';
import { installFetchMock, type FetchMock, type MockRoute } from '../../test/fetchMock';
import { replay } from '../../test/fixtures';
import { hookWrapper } from '../../test/hookWrapper';
import { BaselineCard } from './_parts/ReviewBaseline';

/*
 * The LIVE Baseline card of Review (G4): states, the legacy zombie columns, the trend on demand (editor only, AI on), the degraded table-only state
 * with a retry, the "main PDF does not include this" note. Fetch mock; synthetic data. The mock-mode card keeps its own tests (report-core).
 */
const T = (key: MessageKey, params: Record<string, string | number> = {}) => messages.en[key].replace(/\{(\w+)\}/g, (_m, k: string) => String(params[k] ?? `{${k}}`));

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
  act(() => usePrefs.setState({ theme: 'studio', density: 'comfortable', lang: 'en' }));
  initPrefs();
  return configureApiClient({ navigateToLogin: vi.fn(), onForbidden: vi.fn() });
});
afterEach(() => {
  api?.restore();
  liveReportDoc.getState().reset();
});

type Ex = { active: boolean; reason: string; source?: string };
const OPEN: Ex = { active: false, reason: '' };
const EXCLUDED: Ex = { active: true, reason: 'Synthetic reason' };
const finding = (id: string, title: string, severity = 'high', exception: Ex = OPEN) => ({ id, title, severity, category: 'CSPM', description: 'Synthetic', impact: 'Synthetic', exception });
const row = (version: string, status: 'draft' | 'published', risk = 10) => ({ version, status, riskScore: risk, reportVersion: '1.0', savedAt: '2026-01-01T10:00:00Z', publishedAt: status === 'published' ? '2026-01-02T10:00:00Z' : null, versionNotes: '', versionType: 'minor' });
const listRoute = (rows: Array<ReturnType<typeof row>>): MockRoute => ({ url: `/api/products/${PID}/versions`, body: [...rows].reverse() });
const detailRoute = (version: string, findings: object[], risk = 20): MockRoute => ({ url: `/api/products/${PID}/versions/${version}`, body: { ...row(version, 'published', risk), findings } });
const meViewer = (): MockRoute => ({ url: '/api/me', body: { oauth_enabled: true, authenticated: true, email: 'viewer@example.com', role: 'viewer' } });
const meEditor = (): MockRoute => ({ url: '/api/me', body: { oauth_enabled: false, authenticated: true } });
const trendOk = (text = 'Synthetic trend paragraph.'): MockRoute => ({ method: 'POST', url: TREND_URL, body: { trend_text: text, model: 'gemini-2.5-flash' } });

function seed(findings: object[], loaded: string | null, productId: string | null = PID) {
  const doc = liveReportDoc.getState();
  doc.hydrate();
  doc.append(findings as Array<Record<string, unknown>>);
  doc.setCtx({ productId, loaded: loaded ? { version: loaded, status: 'draft' } : null });
}

function open(props: { canWrite?: boolean; baseline?: string; onBaselineChange?: (v: string) => void } = {}) {
  const onBaselineChange = props.onBaselineChange ?? vi.fn();
  const user = userEvent.setup();
  const { wrapper: Wrapper } = hookWrapper('live');
  render(
    <Wrapper>
      <BaselineCard canWrite={props.canWrite ?? true} baseline={props.baseline ?? 'none'} onBaselineChange={onBaselineChange} />
    </Wrapper>,
  );
  return { user, onBaselineChange };
}

const BASE = [finding('OLD-1', 'Open Port', 'high', EXCLUDED), finding('OLD-2', 'Gone', 'low')];
const WORK = [finding('NEW-1', 'Open Port', 'critical'), finding('NEW-2', 'Fresh', 'medium')];
const standard = (extra: MockRoute[] = []) => {
  api = installFetchMock([...extra, listRoute([row('1.0', 'published', 37)]), detailRoute('1.0', BASE, 37), replay('health.ai-on'), meEditor()]);
  seed(WORK, '1.1');
};
const writeButton = () => screen.findByRole('button', { name: T('scr.report-live-p7.baseline.trendWrite') });

describe('LIVE Baseline card: states', () => {
  it('no product: says so, no request', async () => {
    api = installFetchMock([replay('health.ai-on'), meEditor()]);
    seed(WORK, null, null);
    open();
    expect(await screen.findByText(T('scr.report-live-p7.baseline.noProduct'))).toBeInTheDocument();
    expect(api.calls.some((c) => c.path.includes('/versions'))).toBe(false);
  });

  it('no published version: says so (and no picker)', async () => {
    api = installFetchMock([listRoute([row('1.0', 'draft')]), replay('health.ai-on'), meEditor()]);
    seed(WORK, '1.0');
    open();
    expect(await screen.findByText(T('scr.report-live-p7.baseline.noPublished'))).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('a failing versions list shows an error with a retry that recovers', async () => {
    api = installFetchMock([{ url: `/api/products/${PID}/versions`, status: 500, body: { error: 'x' }, times: 1 }, listRoute([row('1.0', 'published')]), detailRoute('1.0', BASE), replay('health.ai-on'), meEditor()]);
    seed(WORK, '1.1');
    const { user } = open();
    expect(await screen.findByText(T('scr.report-live-p7.baseline.versionsError'))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: T('scr.state.retry') }));
    expect(await screen.findByTestId('baseline-stats')).toBeInTheDocument();
  });

  it('a failing baseline snapshot shows an error with a retry that recovers', async () => {
    api = installFetchMock([listRoute([row('1.0', 'published')]), { url: `/api/products/${PID}/versions/1.0`, status: 500, body: { error: 'x' }, times: 1 }, detailRoute('1.0', BASE), replay('health.ai-on'), meEditor()]);
    seed(WORK, '1.1');
    const { user } = open();
    expect(await screen.findByText(T('scr.report-live-p7.baseline.error'))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: T('scr.state.retry') }));
    expect(await screen.findByTestId('baseline-stats')).toBeInTheDocument();
  });

  it('not loaded from a version: the product\'s last published version is the default baseline (user decision 2026-12-07), so the comparison is shown at once', async () => {
    api = installFetchMock([listRoute([row('1.0', 'published')]), detailRoute('1.0', BASE), replay('health.ai-on'), meEditor()]);
    seed(WORK, null);
    open();
    expect(await screen.findByTestId('baseline-stats')).toBeInTheDocument();
    expect(screen.queryByText(T('scr.report-live-p7.baseline.noVersion'))).toBeNull();
    // it is offered like any suggested baseline (the picker already shows it; "use it" confirms it)
    expect(screen.getByText(T('scr.report-live-p7.baseline.useSuggestedHint'))).toBeInTheDocument();
  });
});

describe('LIVE Baseline card: the comparison', () => {
  it('shows the real counts, the baseline risk and the zombie table with the LEGACY columns only (no "last open in / closed in")', async () => {
    standard();
    open();
    const stats = await screen.findByTestId('baseline-stats');
    // new (Fresh) 1, fixed (OLD-2 / OLD-1 are gone by id: NEW-* ids) -> both baseline ids are gone, both working ids are new.
    expect(within(stats).getByText(T('scr.report-review.baseline.new')).nextElementSibling).toHaveTextContent('2');
    expect(within(stats).getByText(T('scr.report-review.baseline.fixed')).nextElementSibling).toHaveTextContent('2');
    expect(within(stats).getByText(T('scr.report-review.baseline.changed')).nextElementSibling).toHaveTextContent('0');
    expect(within(stats).getByText(T('scr.report-review.baseline.zombies')).nextElementSibling).toHaveTextContent('1');
    expect(screen.getByText(T('scr.report-live-p7.baseline.riskBase', { risk: 37 }))).toBeInTheDocument();

    const table = screen.getByRole('table', { name: T('scr.report-review.baseline.zombiesTitle') });
    const headers = within(table).getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers).toEqual([T('findings.col.title'), T('findings.col.severity'), T('scr.report-live-p7.baseline.colPrev')]);
    expect(screen.queryByText(T('scr.report-review.baseline.lastOpen'))).toBeNull();
    expect(screen.queryByText(T('scr.report-review.baseline.closedIn'))).toBeNull();
    const cells = within(table).getAllByRole('row')[1];
    expect(cells).toHaveTextContent('Open Port');
    expect(cells).toHaveTextContent(T('scr.report-live-p7.baseline.prevExcepted'));
    expect(screen.getByText(T('scr.report-live-p7.baseline.note'))).toBeInTheDocument();
  });

  it('suggests the legacy default; one click confirms it (onBaselineChange), once confirmed the banner is gone', async () => {
    standard();
    const { user, onBaselineChange } = open();
    await screen.findByTestId('baseline-stats');
    await user.click(screen.getByRole('button', { name: T('scr.report-live-p7.baseline.useSuggested', { version: 'v1.0' }) }));
    expect(onBaselineChange).toHaveBeenCalledWith('1.0');
    await waitFor(() => expect(screen.queryByText(T('scr.report-live-p7.baseline.useSuggestedHint'))).toBeNull());
  });

  it('a viewer sees the comparison, but the picker is disabled and there is no suggestion button or trend button', async () => {
    api = installFetchMock([listRoute([row('1.0', 'published')]), detailRoute('1.0', BASE), replay('health.ai-on'), meViewer()]);
    seed(WORK, '1.1');
    open({ canWrite: false });
    await screen.findByTestId('baseline-stats');
    expect(screen.getByRole('combobox')).toBeDisabled();
    expect(screen.queryByRole('button', { name: T('scr.report-live-p7.baseline.trendWrite') })).toBeNull();
    expect(screen.queryByRole('button', { name: /Use v1.0/ })).toBeNull();
  });

  it('the confirmed choice (the baseline prop) overrides the default: only that version is fetched', async () => {
    api = installFetchMock([listRoute([row('1.0', 'published'), row('1.1', 'published')]), detailRoute('1.0', BASE), detailRoute('1.1', []), replay('health.ai-on'), meEditor()]);
    seed(WORK, '1.2');
    open({ baseline: '1.0' });
    await screen.findByTestId('baseline-stats');
    expect(api.calls.filter((c) => c.method === 'GET' && /versions\/1\.\d$/.test(c.path)).map((c) => c.path)).toEqual([`/api/products/${PID}/versions/1.0`]);
  });
});

describe('LIVE Baseline card: the AI trend, on demand', () => {
  it('nothing is sent until the click; the click writes the paragraph', async () => {
    standard([trendOk('A calm synthetic paragraph.')]);
    const { user } = open();
    await screen.findByTestId('baseline-stats');
    expect(screen.getByText(T('scr.report-live-p7.baseline.trendIdle'))).toBeInTheDocument();
    expect(api.callsTo('POST', TREND_URL)).toHaveLength(0);
    const button = await writeButton();
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    expect(await screen.findByTestId('trend-text')).toHaveTextContent('A calm synthetic paragraph.');
    expect(api.callsTo('POST', TREND_URL)).toHaveLength(1);
    expect(screen.getByRole('button', { name: T('scr.report-live-p7.baseline.trendAgain') })).toBeInTheDocument();
  });

  it('a 502 keeps the table, shows the problem with a retry, and the retry writes it', async () => {
    standard([{ method: 'POST', url: TREND_URL, status: 502, body: { error: 'x' }, times: 1 }, trendOk('Second time.')]);
    const { user } = open();
    await screen.findByTestId('baseline-stats');
    const button = await writeButton();
    await waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    const alert = await screen.findByText(T('scr.report-review.baseline.trendFail'));
    expect(alert).toBeInTheDocument();
    expect(screen.getByText(new RegExp(T('scr.report.ai.live.err.upstream').slice(0, 20)))).toBeInTheDocument();
    expect(screen.getByRole('table', { name: T('scr.report-review.baseline.zombiesTitle') })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: T('scr.state.retry') }));
    expect(await screen.findByTestId('trend-text')).toHaveTextContent('Second time.');
  });

  it('a major version: the explanation instead of a working button', async () => {
    api = installFetchMock([listRoute([row('1.0', 'published')]), detailRoute('1.0', BASE), replay('health.ai-on'), meEditor()]);
    seed(WORK, '2.0');
    open();
    await screen.findByTestId('baseline-stats');
    expect(await screen.findByText(T('scr.report-live-p7.baseline.block.notMinor', { current: 'v2.0' }))).toBeInTheDocument();
    expect(await writeButton()).toBeDisabled();
  });

  it('AI off: the button is disabled with the reason', async () => {
    api = installFetchMock([listRoute([row('1.0', 'published')]), detailRoute('1.0', BASE), replay('health.ai-off'), meEditor()]);
    seed(WORK, '1.1');
    open();
    await screen.findByTestId('baseline-stats');
    expect(await screen.findByText(T('scr.report-live-p7.baseline.block.aiOff'))).toBeInTheDocument();
    expect(await writeButton()).toBeDisabled();
    expect(api.callsTo('POST', TREND_URL)).toHaveLength(0);
  });

  it('no zombie: the reason, a disabled button', async () => {
    api = installFetchMock([listRoute([row('1.0', 'published')]), detailRoute('1.0', [finding('OLD-1', 'Only here')]), replay('health.ai-on'), meEditor()]);
    seed(WORK, '1.1');
    open();
    await screen.findByTestId('baseline-stats');
    expect(await screen.findByText(T('scr.report-live-p7.baseline.block.noZombies'))).toBeInTheDocument();
    expect(await writeButton()).toBeDisabled();
  });
});

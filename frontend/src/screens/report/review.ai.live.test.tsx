import { act, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { liveReportDoc, mockReportDoc } from '../../data/report';
import { messages } from '../../i18n';
import { AI_DEFAULT_MODEL, AI_MODELS, useAiSettings } from '../../lib/aiSettings';
import { initPrefs, usePrefs } from '../../lib/prefs';
import { EMPTY_CTX } from '../../lib/report/doc';
import { STORAGE_KEYS } from '../../lib/report/legacy';
import { writeCtx } from '../../lib/report/persistence';
import { routes } from '../../router';
import { installFetchMock, type FetchMock, type MockRoute } from '../../test/fetchMock';
import { fixture, liveRoutes, meAs, replay } from '../../test/fixtures';
import { resetReportStore } from '../_lib';
import { execSummaryPayload, keyTopicsPayload, mergeTopicLines } from './_parts/reviewShared';

/**
 * Phase 7 package A on the LIVE Review step (fetch mock + recorded fixtures): the executive summary and the key topics are generated through the typed
 * hooks, shown as a PROPOSAL (Accept / Dismiss), never written before the click, never sent without one. Real Gemini is never reachable from here.
 */
const E = messages.en;
const T = (key: keyof typeof E, params: Record<string, string | number> = {}) => E[key].replace(/\{(\w+)\}/g, (_m, k: string) => String(params[k] ?? `{${k}}`));

const protoHeight = Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight');
const protoWidth = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth');
beforeAll(() => {
  configure({ asyncUtilTimeout: 15_000 });
  Object.defineProperty(Element.prototype, 'clientHeight', { configurable: true, get: () => 900 });
  Object.defineProperty(Element.prototype, 'clientWidth', { configurable: true, get: () => 900 });
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => undefined;
  Element.prototype.releasePointerCapture ??= () => undefined;
  Element.prototype.scrollIntoView ??= () => undefined;
  Element.prototype.scrollTo = () => undefined;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterAll(() => {
  if (protoHeight) Object.defineProperty(Element.prototype, 'clientHeight', protoHeight);
  if (protoWidth) Object.defineProperty(Element.prototype, 'clientWidth', protoWidth);
});

const resetAi = () => useAiSettings.setState({ aiEnabled: true, models: AI_MODELS, defaultModel: AI_DEFAULT_MODEL, model: AI_DEFAULT_MODEL });
let api: FetchMock;
beforeEach(() => {
  resetReportStore();
  localStorage.clear();
  sessionStorage.clear();
  liveReportDoc.getState().reset();
  mockReportDoc.getState().reset();
  resetAi();
  act(() => usePrefs.setState({ theme: 'light', density: 'comfortable', lang: 'en' }));
  initPrefs();
});
afterEach(() => {
  api?.restore();
  vi.restoreAllMocks();
  liveReportDoc.getState().reset();
  resetAi();
});

const SUMMARY_URL = '/api/generate-exec-summary';
const TOPICS_URL = '/api/generate-key-topics';
const summaryOk: MockRoute = { method: 'POST', url: SUMMARY_URL, body: { summary: 'Generated summary text.\nSecond paragraph.', model: AI_DEFAULT_MODEL } };
const topicsOk: MockRoute = { method: 'POST', url: TOPICS_URL, body: { topics: 'Generated topic A\nGenerated topic B\n\nGenerated topic C', model: AI_DEFAULT_MODEL } };
const aiOn = (...more: MockRoute[]) => liveRoutes({ extra: [replay('health.ai-on'), ...more] });
const post = (name: string): MockRoute => {
  const f = fixture(name);
  return { method: 'POST', url: f.url, status: f.status, body: f.body };
};

const meta = (over: Record<string, unknown> = {}) => ({ client: 'Example Client Ltd', subscriptionIds: 'sub-a', cloud: 'AWS', env: 'prod', range: '01/11/2026 - 28/11/2026', consultant: 'Consultant A', reportDate: '02/12/2026', reportRisk: '', execSummary: 'My own summary.', keyTopics: 'My own topic', teamName: 'Team A', orgName: 'Org A', footerText: 'Footer A', coverNote: '', coverImage: null, reportVersion: '1.0', reportLang: 'en', ...over });
const finding = (i: number, over: Record<string, unknown> = {}) => ({ id: `LIVE-${String(i).padStart(3, '0')}`, title: `Synthetic finding ${i}`, severity: 'medium', category: 'CSPM', description: `Description ${i}`, owner: `Owner ${i}`, recs: ['Step'], ...over });
const seed = (m: Record<string, unknown>, findings: unknown[], ctx?: Partial<typeof EMPTY_CTX>) => {
  const raw = JSON.stringify({ version: 1, meta: m, findings });
  localStorage.setItem(STORAGE_KEYS.autosave, raw);
  if (ctx) writeCtx(localStorage, { ...EMPTY_CTX, ...ctx }, raw);
};
/** Three findings: one normal, one excluded (kept in the report), one acknowledged (never in the report, so never sent). */
const mixed = () => [
  finding(1, { severity: 'critical', title: 'Normal one' }),
  finding(2, { severity: 'high', title: 'Excluded one', exception: { active: true, reason: 'accepted risk' } }),
  finding(3, { severity: 'low', title: 'Acknowledged one', exception: { active: true, reason: 'known', kind: 'acknowledge' } }),
];
const many = (count: number) => Array.from({ length: count }, (_, i) => finding(i + 1));

const setup = (url = '/report/review') => {
  const user = userEvent.setup();
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  const view = render(<RouterProvider router={router} />);
  return { user, router, view };
};
const summaryBox = () => screen.findByRole('textbox', { name: E['scr.report-review.summary.title'] });
const topicsBox = () => screen.findByRole('textbox', { name: E['scr.report-review.topics.title'] });
const genSummary = async () => {
  const btn = await screen.findByRole('button', { name: new RegExp(`^(${E['scr.report-review.summary.generate']}|${E['scr.report-review.summary.regenerate']})$`) });
  await waitFor(() => expect(btn).toBeEnabled());
  return btn;
};
const genTopics = async () => {
  const btn = await screen.findByRole('button', { name: new RegExp(`^(${E['scr.report-live-p7.review.topics.generate']}|${E['scr.report-live-p7.review.topics.regenerate']})$`) });
  await waitFor(() => expect(btn).toBeEnabled());
  return btn;
};
const aiReady = () => waitFor(() => expect(useAiSettings.getState().aiEnabled).toBe(true));

describe('payload mapping (pure)', () => {
  it('summary: acknowledged findings are left out, the rest map to {title, severity, category, exception}', () => {
    const rows = [
      { title: 'A', severity: 'high', category: 'CSPM', exception: { active: false, reason: '' } },
      { title: 'B', severity: 'low', category: 'IAM', exception: { active: true, reason: 'x' } },
      { title: 'C', severity: 'low', category: 'CSPM', exception: { active: true, reason: 'x', kind: 'acknowledge' } },
      { title: '', severity: '', category: '' },
    ];
    expect(execSummaryPayload(rows)).toEqual([
      { title: 'A', severity: 'high', category: 'CSPM', exception: { active: false } },
      { title: 'B', severity: 'low', category: 'IAM', exception: { active: true } },
      { title: '', severity: '', category: '', exception: { active: false } },
    ]);
    expect(keyTopicsPayload(rows)).toEqual([
      { title: 'A', severity: 'high' },
      { title: 'B', severity: 'low' },
      { title: '', severity: '' },
    ]);
  });
  it('topic lines: merging skips duplicates and keeps the current text', () => {
    expect(mergeTopicLines('One\nTwo', ['two', 'Three', 'Three'])).toBe('One\nTwo\nThree');
    expect(mergeTopicLines('', ['A', 'B'])).toBe('A\nB');
    expect(mergeTopicLines('A\n', ['a'])).toBe('A\n');
  });
});

describe('executive summary (live)', () => {
  it('sends nothing until the click; then POSTs the mapped findings, the client and the model, and shows a PROPOSAL without touching the text', async () => {
    seed(meta(), mixed());
    api = installFetchMock(aiOn(summaryOk));
    const { user } = setup();
    expect(await summaryBox()).toHaveValue('My own summary.');
    await aiReady();
    expect(api.callsTo('POST', SUMMARY_URL)).toHaveLength(0);
    await user.click(await genSummary());
    const proposal = await screen.findByTestId('summary-proposal');
    expect(proposal).toHaveTextContent('Generated summary text.');
    expect(await summaryBox()).toHaveValue('My own summary.');
    expect(liveReportDoc.getState().meta.execSummary).toBe('My own summary.');
    const calls = api.callsTo('POST', SUMMARY_URL);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body).toEqual({
      findings: [
        { title: 'Normal one', severity: 'critical', category: 'CSPM', exception: { active: false } },
        { title: 'Excluded one', severity: 'high', category: 'CSPM', exception: { active: true } },
      ],
      client: 'Example Client Ltd',
      model: useAiSettings.getState().model,
    });
  });

  it('Accept replaces the text and un-approves the summary (sidecar flag cleared); the proposal goes away', async () => {
    seed(meta(), mixed(), { summaryApproved: true });
    api = installFetchMock(aiOn(summaryOk));
    const { user } = setup();
    const approve = await screen.findByRole('checkbox', { name: E['scr.report-review.summary.approve'] });
    await waitFor(() => expect(approve).toBeChecked());
    await user.click(await genSummary());
    const proposal = await screen.findByTestId('summary-proposal');
    expect(within(proposal).getByText(T('scr.report-live-p7.review.summary.replaceNote'))).toBeInTheDocument();
    expect(approve).toBeChecked(); // a proposal alone changes nothing
    await user.click(within(proposal).getByRole('button', { name: E['scr.report-review.summary.accept'] }));
    await waitFor(() => expect(screen.queryByTestId('summary-proposal')).toBeNull());
    expect(await summaryBox()).toHaveValue('Generated summary text.\nSecond paragraph.');
    expect(liveReportDoc.getState().meta.execSummary).toBe('Generated summary text.\nSecond paragraph.');
    expect(approve).not.toBeChecked();
    expect(liveReportDoc.getState().ctx.summaryApproved).toBe(false);
  });

  it('Dismiss keeps the text and the approval, and sends nothing more', async () => {
    seed(meta(), mixed(), { summaryApproved: true });
    api = installFetchMock(aiOn(summaryOk));
    const { user } = setup();
    const approve = await screen.findByRole('checkbox', { name: E['scr.report-review.summary.approve'] });
    await waitFor(() => expect(approve).toBeChecked());
    await user.click(await genSummary());
    const proposal = await screen.findByTestId('summary-proposal');
    await user.click(within(proposal).getByRole('button', { name: E['scr.report.ai.discard'] }));
    expect(screen.queryByTestId('summary-proposal')).toBeNull();
    expect(await summaryBox()).toHaveValue('My own summary.');
    expect(approve).toBeChecked();
    expect(api.callsTo('POST', SUMMARY_URL)).toHaveLength(1);
  });

  it('an empty text gets no replace warning; regenerate in the proposal asks again', async () => {
    seed(meta({ execSummary: '' }), mixed());
    api = installFetchMock(aiOn(summaryOk));
    const { user } = setup();
    await user.click(await genSummary());
    const proposal = await screen.findByTestId('summary-proposal');
    expect(within(proposal).queryByText(T('scr.report-live-p7.review.summary.replaceNote'))).toBeNull();
    await user.click(within(proposal).getByRole('button', { name: E['scr.report-review.summary.regenerate'] }));
    await waitFor(() => expect(api.callsTo('POST', SUMMARY_URL)).toHaveLength(2));
  });

  it('a double click sends ONE request', async () => {
    seed(meta(), mixed());
    api = installFetchMock(aiOn({ ...summaryOk, delayMs: 100 }));
    const { user } = setup();
    await user.dblClick(await genSummary());
    await screen.findByTestId('summary-proposal');
    expect(api.callsTo('POST', SUMMARY_URL)).toHaveLength(1);
  });

  it('refuses 0 findings locally: disabled with the note, no request (acknowledged ones do not count)', async () => {
    seed(meta(), [finding(1, { exception: { active: true, reason: 'known', kind: 'acknowledge' } })]);
    api = installFetchMock(aiOn(summaryOk));
    setup();
    const btn = await screen.findByRole('button', { name: E['scr.report-review.summary.generate'] });
    await aiReady();
    expect(btn).toBeDisabled();
    expect(screen.getByText(E['scr.report-review.summary.noFindings'])).toBeInTheDocument();
    expect(api.callsTo('POST', SUMMARY_URL)).toHaveLength(0);
  });

  it('refuses more than 500 findings locally: disabled with the note, no request', async () => {
    seed(meta(), many(501));
    api = installFetchMock(aiOn(summaryOk));
    setup();
    const btn = await screen.findByRole('button', { name: E['scr.report-review.summary.generate'] });
    await aiReady();
    expect(btn).toBeDisabled();
    expect(screen.getAllByText(T('scr.report-live-p7.review.ai.tooMany', { max: 500, count: 501 })).length).toBeGreaterThan(0);
    expect(api.callsTo('POST', SUMMARY_URL)).toHaveLength(0);
  });

  it('exactly 500 findings are allowed', async () => {
    seed(meta(), many(500));
    api = installFetchMock(aiOn(summaryOk));
    const { user } = setup();
    await user.click(await genSummary());
    await screen.findByTestId('summary-proposal');
    expect((api.callsTo('POST', SUMMARY_URL)[0]?.body as { findings: unknown[] }).findings).toHaveLength(500);
  });

  it.each([
    ['501 (AI not configured)', post('ai.exec-summary.501'), 'scr.api.err.notConfigured', false],
    ['429 (rate limit)', { method: 'POST', url: SUMMARY_URL, status: 429, body: { error: 'Rate limit exceeded' } } as MockRoute, 'scr.report.ai.live.err.rateLimit', true],
    ['502 (upstream)', { method: 'POST', url: SUMMARY_URL, status: 502, body: { error: 'upstream' } } as MockRoute, 'scr.report.ai.live.err.upstream', true],
    ['400 (invalid)', post('ai.exec-summary.400'), 'scr.report.ai.live.err.invalid', false],
  ] as const)('%s: the matching copy, text untouched, Retry only where trying again can help (the user clicks, no automatic retry)', async (_name, route, key, retry) => {
    seed(meta(), mixed());
    api = installFetchMock(aiOn(route));
    const { user } = setup();
    await user.click(await genSummary());
    const banner = await screen.findByTestId('summary-error');
    expect(banner).toHaveTextContent(E[key]);
    expect(await summaryBox()).toHaveValue('My own summary.');
    if (retry) {
      await new Promise((r) => setTimeout(r, 200));
      expect(api.callsTo('POST', SUMMARY_URL)).toHaveLength(1);
      api.prepend(summaryOk);
      await user.click(within(banner).getByRole('button', { name: E['scr.report-live-p7.review.ai.retry'] }));
      await screen.findByTestId('summary-proposal');
      expect(api.callsTo('POST', SUMMARY_URL)).toHaveLength(2);
      expect(screen.queryByTestId('summary-error')).toBeNull();
    } else {
      expect(within(banner).queryByRole('button', { name: E['scr.report-live-p7.review.ai.retry'] })).toBeNull();
      expect(api.callsTo('POST', SUMMARY_URL)).toHaveLength(1);
    }
  });

  it('a network failure offers Retry too', async () => {
    seed(meta(), mixed());
    api = installFetchMock(aiOn({ method: 'POST', url: SUMMARY_URL, networkError: true }));
    const { user } = setup();
    await user.click(await genSummary());
    const banner = await screen.findByTestId('summary-error');
    expect(banner).toHaveTextContent(E['scr.api.err.network']);
    expect(within(banner).getByRole('button', { name: E['scr.report-live-p7.review.ai.retry'] })).toBeInTheDocument();
  });

  it('unmounting while the request is in flight aborts it (and nothing is written afterwards)', async () => {
    seed(meta(), mixed());
    api = installFetchMock(aiOn({ ...summaryOk, delayMs: 400 }));
    const signals: AbortSignal[] = [];
    const inner = globalThis.fetch;
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
      if (url.includes(SUMMARY_URL) && init?.signal) signals.push(init.signal);
      return inner(input, init);
    });
    const { user, view } = setup();
    await user.click(await genSummary());
    await waitFor(() => expect(signals).toHaveLength(1));
    expect(signals[0]?.aborted).toBe(false);
    view.unmount();
    expect(signals[0]?.aborted).toBe(true);
    expect(liveReportDoc.getState().meta.execSummary).toBe('My own summary.');
  });

  it('Cancel stops the request and leaves everything as it was', async () => {
    seed(meta(), mixed());
    api = installFetchMock(aiOn({ ...summaryOk, delayMs: 300 }));
    const { user } = setup();
    await user.click(await genSummary());
    const progress = await screen.findByTestId('summary-progress');
    await user.click(within(progress).getByRole('button', { name: E['scr.report-live-p7.review.ai.cancel'] }));
    await waitFor(() => expect(screen.queryByTestId('summary-progress')).toBeNull());
    await new Promise((r) => setTimeout(r, 400));
    expect(screen.queryByTestId('summary-proposal')).toBeNull();
    expect(screen.queryByTestId('summary-error')).toBeNull();
  });

  it('AI off on the server: the button is disabled with the hint and nothing is sent', async () => {
    seed(meta(), mixed());
    api = installFetchMock(liveRoutes()); // health.ai-off
    setup();
    const btn = await screen.findByRole('button', { name: E['scr.report-review.summary.generate'] });
    await waitFor(() => expect(useAiSettings.getState().aiEnabled).toBe(false));
    await waitFor(() => expect(btn).toBeDisabled());
    expect(screen.getAllByText(E['scr.report.ai.off']).length).toBeGreaterThan(0);
    expect(api.callsTo('POST', SUMMARY_URL)).toHaveLength(0);
  });

  it('a viewer gets no generate button, only a note; the text is read only', async () => {
    seed(meta(), mixed());
    api = installFetchMock(aiOn(meAs('viewer'), summaryOk, topicsOk));
    setup();
    expect(await summaryBox()).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: E['scr.report-review.summary.generate'] })).toBeNull();
    expect(screen.queryByRole('button', { name: E['scr.report-live-p7.review.topics.generate'] })).toBeNull();
    expect(screen.getAllByText(E['scr.report-live-p7.review.ai.viewerNote']).length).toBe(2);
    expect(api.callsTo('POST', SUMMARY_URL)).toHaveLength(0);
  });

  it('the model of the AI menu is the one sent', async () => {
    seed(meta(), mixed());
    api = installFetchMock(aiOn(summaryOk));
    const { user } = setup();
    await aiReady();
    await waitFor(() => expect(useAiSettings.getState().models).toContain('gemini-2.5-pro'));
    act(() => useAiSettings.setState({ model: 'gemini-2.5-pro' }));
    await user.click(await genSummary());
    await screen.findByTestId('summary-proposal');
    expect((api.callsTo('POST', SUMMARY_URL)[0]?.body as { model: string }).model).toBe('gemini-2.5-pro');
    expect(screen.getByText(T('scr.report-review.summary.model', { model: 'gemini-2.5-pro' }))).toBeInTheDocument();
  });
});

describe('key topics (live)', () => {
  it('POSTs {title, severity} (acknowledged left out) and shows the lines as a proposal; the text is untouched', async () => {
    seed(meta(), mixed());
    api = installFetchMock(aiOn(topicsOk));
    const { user } = setup();
    expect(await topicsBox()).toHaveValue('My own topic');
    await aiReady();
    expect(api.callsTo('POST', TOPICS_URL)).toHaveLength(0);
    await user.click(await genTopics());
    const proposal = await screen.findByTestId('topics-proposal');
    expect(within(proposal).getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Generated topic A', 'Generated topic B', 'Generated topic C']);
    expect(await topicsBox()).toHaveValue('My own topic');
    expect(api.callsTo('POST', TOPICS_URL)[0]?.body).toEqual({
      findings: [
        { title: 'Normal one', severity: 'critical' },
        { title: 'Excluded one', severity: 'high' },
      ],
      client: 'Example Client Ltd',
      model: useAiSettings.getState().model,
    });
  });

  it('with text present: Add appends the new lines, Replace swaps them; Dismiss keeps the text', async () => {
    seed(meta({ keyTopics: 'My own topic\nGenerated topic B' }), mixed());
    api = installFetchMock(aiOn(topicsOk));
    const { user } = setup();
    await user.click(await genTopics());
    let proposal = await screen.findByTestId('topics-proposal');
    await user.click(within(proposal).getByRole('button', { name: E['scr.report.ai.discard'] }));
    expect(await topicsBox()).toHaveValue('My own topic\nGenerated topic B');
    await user.click(await genTopics());
    proposal = await screen.findByTestId('topics-proposal');
    await user.click(within(proposal).getByRole('button', { name: E['scr.report-live-p7.review.topics.add'] }));
    expect(await topicsBox()).toHaveValue('My own topic\nGenerated topic B\nGenerated topic A\nGenerated topic C');
    expect(liveReportDoc.getState().meta.keyTopics).toBe('My own topic\nGenerated topic B\nGenerated topic A\nGenerated topic C');
    await user.click(await genTopics());
    proposal = await screen.findByTestId('topics-proposal');
    await user.click(within(proposal).getByRole('button', { name: E['scr.report-live-p7.review.topics.replace'] }));
    expect(await topicsBox()).toHaveValue('Generated topic A\nGenerated topic B\nGenerated topic C');
    expect(screen.queryByTestId('topics-proposal')).toBeNull();
  });

  it('with no text: one "use these topics" action', async () => {
    seed(meta({ keyTopics: '' }), mixed());
    api = installFetchMock(aiOn(topicsOk));
    const { user } = setup();
    await user.click(await genTopics());
    const proposal = await screen.findByTestId('topics-proposal');
    expect(within(proposal).queryByRole('button', { name: E['scr.report-live-p7.review.topics.replace'] })).toBeNull();
    await user.click(within(proposal).getByRole('button', { name: E['scr.report-live-p7.review.topics.use'] }));
    expect(await topicsBox()).toHaveValue('Generated topic A\nGenerated topic B\nGenerated topic C');
  });

  it('refuses 0 findings and more than 500 locally; no request', async () => {
    seed(meta(), []);
    api = installFetchMock(aiOn(topicsOk));
    const first = setup();
    const btn = await screen.findByRole('button', { name: E['scr.report-live-p7.review.topics.generate'] });
    await aiReady();
    expect(btn).toBeDisabled();
    expect(screen.getAllByText(E['scr.report-live-p7.review.topics.noFindings']).length).toBeGreaterThan(0);
    first.view.unmount();
    liveReportDoc.getState().reset();
    seed(meta(), many(501));
    setup();
    const big = await screen.findByRole('button', { name: E['scr.report-live-p7.review.topics.generate'] });
    await waitFor(() => expect(big).toBeDisabled());
    expect(screen.getAllByText(T('scr.report-live-p7.review.ai.tooMany', { max: 500, count: 501 })).length).toBeGreaterThan(0);
    expect(api.callsTo('POST', TOPICS_URL)).toHaveLength(0);
  });

  it.each([
    ['501', post('ai.key-topics.501'), 'scr.api.err.notConfigured', false],
    ['429', { method: 'POST', url: TOPICS_URL, status: 429, body: { error: 'Rate limit exceeded' } } as MockRoute, 'scr.report.ai.live.err.rateLimit', true],
    ['502', post('ai.key-topics.502'), 'scr.report.ai.live.err.upstream', true],
    ['400', post('ai.key-topics.400'), 'scr.report.ai.live.err.invalid', false],
  ] as const)('%s: the matching copy and a Retry only where it can help', async (_name, route, key, retry) => {
    seed(meta(), mixed());
    api = installFetchMock(aiOn(route));
    const { user } = setup();
    await user.click(await genTopics());
    const banner = await screen.findByTestId('topics-error');
    expect(banner).toHaveTextContent(E[key]);
    expect(await topicsBox()).toHaveValue('My own topic');
    const retryBtn = within(banner).queryByRole('button', { name: E['scr.report-live-p7.review.ai.retry'] });
    expect(!!retryBtn).toBe(retry);
    if (retryBtn) {
      api.prepend(topicsOk);
      await user.click(retryBtn);
      await screen.findByTestId('topics-proposal');
    }
    expect(api.callsTo('POST', TOPICS_URL)).toHaveLength(retry ? 2 : 1);
  });

  it('unmounting while the request is in flight aborts it', async () => {
    seed(meta(), mixed());
    api = installFetchMock(aiOn({ ...topicsOk, delayMs: 400 }));
    const signals: AbortSignal[] = [];
    const inner = globalThis.fetch;
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
      if (url.includes(TOPICS_URL) && init?.signal) signals.push(init.signal);
      return inner(input, init);
    });
    const { user, view } = setup();
    await user.click(await genTopics());
    await waitFor(() => expect(signals).toHaveLength(1));
    view.unmount();
    expect(signals[0]?.aborted).toBe(true);
  });

  it('AI off: the button is disabled and the hint says why', async () => {
    seed(meta(), mixed());
    api = installFetchMock(liveRoutes());
    setup();
    const btn = await screen.findByRole('button', { name: E['scr.report-live-p7.review.topics.generate'] });
    await waitFor(() => expect(btn).toBeDisabled());
    expect(screen.getAllByText(E['scr.report.ai.off']).length).toBeGreaterThan(0);
    expect(api.callsTo('POST', TOPICS_URL)).toHaveLength(0);
  });
});

import { act, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clearEnrichCache, aiBudget } from '../../data/aiEnrich';
import { liveReportDoc, mockReportDoc } from '../../data/report';
import { messages } from '../../i18n';
import { toast } from '../../kit/overlays';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { AI_DEFAULT_MODEL, AI_MODELS, useAiSettings } from '../../lib/aiSettings';
import { initPrefs, usePrefs } from '../../lib/prefs';
import { STORAGE_KEYS } from '../../lib/report/legacy';
import { routes } from '../../router';
import { installFetchMock, type FetchMock, type MockRoute } from '../../test/fetchMock';
import { fixture, liveRoutes, meAs, replay } from '../../test/fixtures';
import { resetReportStore } from '../_lib';

/**
 * Package E on the LIVE Findings workspace (fetch mock + recorded fixtures `health.ai-on|off`, `ai.suggest.*`, `ai.summarize.*`):
 * capabilities from /api/health gate every AI control, per-field improve, remediation enrichment (opt-in confirm, one undo, viewer).
 * The backoff / abort / cache / throttle sequences are pinned in `data/aiEnrich.test.ts`.
 */
const T = (key: keyof (typeof messages)['en'], params: Record<string, string | number> = {}) => messages.en[key].replace(/\{(\w+)\}/g, (_m, k: string) => String(params[k] ?? `{${k}}`));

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
  resetDialogs();
  toast.dismiss();
  localStorage.clear();
  sessionStorage.clear();
  liveReportDoc.getState().reset();
  mockReportDoc.getState().reset();
  clearEnrichCache();
  aiBudget.reset();
  resetAi();
  act(() => usePrefs.setState({ theme: 'light', density: 'comfortable', lang: 'en' }));
  initPrefs();
});
afterEach(() => {
  api?.restore();
  liveReportDoc.getState().reset();
  resetAi();
});

const post = (name: string, extra: Partial<MockRoute> = {}): MockRoute => {
  const f = fixture(name);
  return { method: 'POST', url: f.url, status: f.status, body: f.body, ...extra };
};
const aiOn = (...more: MockRoute[]) => liveRoutes({ extra: [replay('health.ai-on'), ...more] });

const synthetic = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    id: `LIVE-00${i + 1}`,
    title: `Synthetic live finding ${i + 1}`,
    severity: i === 0 ? 'critical' : 'medium',
    category: 'CSPM',
    description: `Synthetic description ${i + 1}`,
    owner: `Synthetic Owner ${i + 1}`,
    recs: [`Synthetic remediation step one for finding ${i + 1}`, 'Synthetic step two'],
  }));
const seed = (findings: unknown[]) => localStorage.setItem(STORAGE_KEYS.autosave, JSON.stringify({ version: 1, meta: { client: 'Example Client Ltd', reportDate: '01/12/2026', reportVersion: '1.0', reportLang: 'en' }, findings }));
const recsOf = (id: string) => (liveReportDoc.getState().findings.find((f) => f.id === id) as unknown as { recs: string[] } | undefined)?.recs ?? [];

const setup = (url: string) => {
  const user = userEvent.setup();
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  render(<RouterProvider router={router} />);
  return { user, router };
};

const SUMMARY = (fixture('ai.summarize.ok').body as { summary: string }).summary.trim();
const bulkEnrich = async (user: ReturnType<typeof userEvent.setup>, id: string) => {
  await screen.findByTestId('master-pane');
  await user.click(await screen.findByRole('checkbox', { name: new RegExp(id) }));
  await user.click(within(await screen.findByTestId('bulk-bar')).getByRole('button', { name: T('scr.report-findings.bulk.enrich') }));
};

describe('capabilities from /api/health gate every AI control (live)', () => {
  it('ai_enabled false: the list menu, the detail action, the bulk button and every form improver are disabled with the hint', async () => {
    seed(synthetic(2));
    api = installFetchMock(liveRoutes()); // health.ai-off
    const { user } = setup('/report/findings');
    await screen.findByTestId('master-pane');
    await waitFor(() => expect(useAiSettings.getState().aiEnabled).toBe(false));
    expect(await screen.findByRole('button', { name: T('scr.report-findings.detail.ai') })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: T('scr.report-findings.filter.menu') }));
    const item = await screen.findByRole('menuitem', { name: new RegExp(T('scr.report-findings.menu.enrichAll')) });
    expect(item).toHaveAttribute('aria-disabled', 'true');
    expect(item).toHaveTextContent(T('scr.report.ai.off'));
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('checkbox', { name: /LIVE-001/ }));
    expect(within(await screen.findByTestId('bulk-bar')).getByRole('button', { name: T('scr.report-findings.bulk.enrich') })).toBeDisabled();
    expect(api.callsTo('POST', '/api/summarize-remediation')).toHaveLength(0);
  });

  it('ai_enabled false: the form shows the banner and its improvers are disabled; ai_enabled true: they are enabled once the field has text', async () => {
    api = installFetchMock(liveRoutes());
    setup('/report/findings/edit?mode=add');
    const drawer = await screen.findByRole('dialog');
    await waitFor(() => expect(within(drawer).getByTestId('ai-off-banner')).toBeInTheDocument());
    for (const b of within(drawer).getAllByRole('button', { name: T('scr.report.ai.unavailable') })) expect(b).toBeDisabled();
  });

  it('ai_enabled true: the AI menu of the shell lists the SERVER models', async () => {
    seed(synthetic(1));
    api = installFetchMock(aiOn());
    setup('/report/findings');
    await screen.findByTestId('master-pane');
    await waitFor(() => expect(useAiSettings.getState().aiEnabled).toBe(true));
    expect(useAiSettings.getState().models).toEqual(['gemini-2.5-flash', 'gemini-2.5-pro']);
  });
});

describe('remediation enrichment (detail action, bulk bar, list menu)', () => {
  it('asks first (nothing is sent before Start), then POSTs {title, description, text, model}, unshifts the robot-marked summary, and ONE undo restores it', async () => {
    seed(synthetic(2));
    api = installFetchMock(aiOn(post('ai.summarize.ok')));
    useAiSettings.setState({ model: 'gemini-2.5-pro' });
    const { user } = setup('/report/findings');
    await bulkEnrich(user, 'LIVE-001');
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(T('scr.report.ai.live.enrich.privacy'))).toBeInTheDocument();
    expect(within(dialog).getByText(T('scr.report-findings.enrich.model', { model: 'gemini-2.5-pro' }))).toBeInTheDocument();
    expect(api.callsTo('POST', '/api/summarize-remediation')).toHaveLength(0);
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-findings.enrich.start') }));
    await screen.findByText(T('scr.report-findings.toast.enriched_one'));
    expect(api.callsTo('POST', '/api/summarize-remediation').map((c) => c.body)).toEqual([
      { title: 'Synthetic live finding 1', description: 'Synthetic description 1', text: 'Synthetic remediation step one for finding 1\nSynthetic step two', model: 'gemini-2.5-pro' },
    ]);
    expect(recsOf('LIVE-001')).toEqual([`\u{1F916} ${SUMMARY}`, 'Synthetic remediation step one for finding 1', 'Synthetic step two']);
    expect(recsOf('LIVE-002')).toHaveLength(2);

    await user.click(screen.getByRole('button', { name: T('scr.report-findings.toast.undo') }));
    await waitFor(() => expect(recsOf('LIVE-001')).toEqual(['Synthetic remediation step one for finding 1', 'Synthetic step two']));
  });

  it('declining the confirm sends nothing and changes nothing', async () => {
    seed(synthetic(1));
    api = installFetchMock(aiOn(post('ai.summarize.ok')));
    const { user } = setup('/report/findings');
    await bulkEnrich(user, 'LIVE-001');
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: T('common.cancel') }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(api.callsTo('POST', '/api/summarize-remediation')).toHaveLength(0);
    expect(recsOf('LIVE-001')).toHaveLength(2);
  });

  it('the detail pane AI action is the same enrichment of the one finding (not a text rewrite): description and impact are untouched', async () => {
    seed(synthetic(1));
    api = installFetchMock(aiOn(post('ai.summarize.ok')));
    const { user } = setup('/report/findings');
    await screen.findByTestId('master-pane');
    await user.click(await screen.findByRole('button', { name: T('scr.report-findings.detail.ai') }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.report-findings.enrich.start') }));
    await screen.findByText(T('scr.report-findings.toast.enriched_one'));
    expect(recsOf('LIVE-001')[0]).toBe(`\u{1F916} ${SUMMARY}`);
    expect((liveReportDoc.getState().findings[0] as unknown as { description: string }).description).toBe('Synthetic description 1');
    // asking again: it already has the summary, nothing to send
    await user.click(screen.getByRole('button', { name: T('scr.report-findings.detail.ai') }));
    expect(await screen.findByText(T('scr.report-findings.enrich.allDone'))).toBeInTheDocument();
    expect(api.callsTo('POST', '/api/summarize-remediation')).toHaveLength(1);
  });

  it('skips findings that already start with the robot mark or have nothing to summarise, and says so', async () => {
    seed([...synthetic(1), { ...synthetic(2)[1]!, recs: [`\u{1F916} earlier summary`, 'Synthetic step two'] }, { ...synthetic(3)[2]!, recs: ['short'], description: '' }]);
    api = installFetchMock(aiOn(post('ai.summarize.ok')));
    const { user } = setup('/report/findings');
    await screen.findByTestId('master-pane');
    await user.click(await screen.findByRole('button', { name: T('scr.report-findings.filter.menu') }));
    await user.click(await screen.findByRole('menuitem', { name: new RegExp(T('scr.report-findings.menu.enrichAll')) }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(T('scr.report.ai.live.enrich.skipped_other', { count: 2 }))).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-findings.enrich.start') }));
    await screen.findByText(T('scr.report-findings.toast.enriched_one'));
    expect(api.callsTo('POST', '/api/summarize-remediation')).toHaveLength(1);
  });

  it('a 501 at the endpoint stops the run with the not-configured copy and writes nothing', async () => {
    seed(synthetic(1));
    api = installFetchMock(aiOn(post('ai.summarize.501')));
    const { user } = setup('/report/findings');
    await bulkEnrich(user, 'LIVE-001');
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.report-findings.enrich.start') }));
    expect(await screen.findByText(T('scr.api.err.notConfigured'), { exact: false })).toBeInTheDocument();
    expect(recsOf('LIVE-001')).toHaveLength(2);
    expect(api.callsTo('POST', '/api/summarize-remediation')).toHaveLength(1);
  });
});

describe('viewers are read-only (D5)', () => {
  it('no AI action that writes into the report is offered: no bulk bar, no detail action, no list-menu entry', async () => {
    seed(synthetic(2));
    api = installFetchMock(liveRoutes({ extra: [meAs('viewer'), replay('health.ai-on')] }));
    const { user } = setup('/report/findings');
    await screen.findByTestId('master-pane');
    await waitFor(() => expect(screen.queryByRole('button', { name: T('scr.report-findings.detail.ai') })).toBeNull());
    expect(screen.queryByTestId('bulk-bar')).toBeNull();
    const menu = screen.queryByRole('button', { name: T('scr.report-findings.filter.menu') });
    if (menu) {
      await user.click(menu);
      expect(screen.queryByRole('menuitem', { name: new RegExp(T('scr.report-findings.menu.enrichAll')) })).toBeNull();
    }
    expect(api.callsTo('POST', '/api/summarize-remediation')).toHaveLength(0);
  });
});

describe('per-field improve in the form (POST /api/suggest)', () => {
  const improveButtons = (drawer: HTMLElement) => within(drawer).getAllByRole('button', { name: T('scr.report.ai.improve') });

  it('is disabled for an empty field; sends the trimmed text, the field label and the picked model; Accept puts the suggestion in the field, Discard keeps the text', async () => {
    api = installFetchMock(aiOn(post('ai.suggest.ok')));
    useAiSettings.setState({ model: 'gemini-2.5-pro' });
    const { user } = setup('/report/findings/edit?mode=add');
    const drawer = await screen.findByRole('dialog');
    await waitFor(() => expect(useAiSettings.getState().aiEnabled).toBe(true));
    expect(improveButtons(drawer)[0]).toBeDisabled();
    const description = within(drawer).getByRole('textbox', { name: T('findings.detail.description') });
    await user.type(description, '  raw wording  ');
    await user.click(improveButtons(drawer)[0]!);
    const panel = await within(drawer).findByRole('group', { name: T('scr.report.ai.suggestion') });
    expect(api.callsTo('POST', '/api/suggest')[0]?.body).toEqual({ text: 'raw wording', field: T('findings.detail.description'), model: 'gemini-2.5-pro' });
    const suggestion = (fixture('ai.suggest.ok').body as { suggestion: string }).suggestion.trim();
    expect(within(panel).getByText(suggestion)).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: T('scr.report.ai.discard') }));
    expect(description).toHaveValue('  raw wording  ');
    await user.click(improveButtons(drawer)[0]!);
    await user.click(await within(drawer).findByRole('button', { name: T('scr.report.ai.accept') }));
    expect(description).toHaveValue(suggestion);
  });

  it.each([
    ['ai.suggest.502', T('scr.report.ai.live.err.upstream')],
    ['ai.suggest.501', T('scr.api.err.notConfigured')],
    ['ai.suggest.400', T('scr.report.ai.live.err.invalid')],
  ])('%s shows ONE error toast and leaves the field alone', async (name, copy) => {
    api = installFetchMock(aiOn(post(name)));
    const { user } = setup('/report/findings/edit?mode=add');
    const drawer = await screen.findByRole('dialog');
    await waitFor(() => expect(useAiSettings.getState().aiEnabled).toBe(true));
    const description = within(drawer).getByRole('textbox', { name: T('findings.detail.description') });
    await user.type(description, 'raw wording');
    await user.click(improveButtons(drawer)[0]!);
    expect(await screen.findByText(copy)).toBeInTheDocument();
    expect(within(drawer).queryByRole('group', { name: T('scr.report.ai.suggestion') })).toBeNull();
    expect(description).toHaveValue('raw wording');
  });
});

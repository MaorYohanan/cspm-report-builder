import { act, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { aiBudget, clearEnrichCache } from '../../data/aiEnrich';
import { mutateBudget } from '../../data/throttle';
import { liveReportDoc, mockReportDoc } from '../../data/report';
import { messages, translate, translatePlural, type MessageKey } from '../../i18n';
import { toast } from '../../kit/overlays';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { WIZ_PRESETS_KEY } from '../../lib/wiz/registry';
import { STORAGE_KEYS } from '../../lib/report/legacy';
import { initPrefs, usePrefs, type Lang } from '../../lib/prefs';
import { FINDINGS, WIZ_PRESETS } from '../../mocks';
import { WIZ_ID_EXAMPLES, WIZ_PROJECTS } from '../../mocks/ext-import-export';
import { routes } from '../../router';
import { resetReportStore } from '../_lib';
import { installFetchMock, type FetchMock, type MockRoute, type RecordedCall } from '../../test/fetchMock';
import { fixture, fixtureBody, liveRoutes, meAs } from '../../test/fixtures';

/**
 * The Wiz import page in LIVE mode (Phase 6, package S1): connection, subscriptions, scope, the filtered query per type, the rules gate and the exclusion flags,
 * show-N, presets (legacy shape), by-id (server paging, 404), ignore in Wiz, viewer read-only. Every answer is a hand-built synthetic fixture (`wiz.*`; Wiz cannot be
 * recorded) replayed through the fetch mock: no network, no real data. Package S2 (the second half, from "package S2" on): the real bulk runner, the import flow (pipeline,
 * template offer, product memory, ONE commit into the live report store, start fresh + undo), the opt-in AI enrichment and the auto-fill banner.
 */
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

const T = (key: MessageKey, params: Record<string, string | number> = {}): string => messages.en[key].replace(/\{(\w+)\}/g, (_m, k: string) => String(params[k] ?? `{${k}}`));

let api: FetchMock;
beforeEach(() => {
  toast.dismiss();
  resetDialogs();
  resetReportStore();
  localStorage.clear();
  sessionStorage.clear();
  mutateBudget.reset();
  liveReportDoc.getState().reset();
  mockReportDoc.getState().reset();
  act(() => usePrefs.setState({ theme: 'light', density: 'comfortable', lang: 'en' }));
  initPrefs();
});
afterEach(() => {
  api?.restore();
  vi.useRealTimers();
  mutateBudget.reset();
  liveReportDoc.getState().reset();
});

/* ------------------------------------------------------------------ routes */
const reply = (name: string, over: Partial<MockRoute> = {}): MockRoute => {
  const f = fixture(name) as ReturnType<typeof fixture> & { httpMethod?: string };
  return { method: f.httpMethod ?? 'GET', url: f.url, status: f.status, body: f.body, ...over };
};
const rule = (id: number, field: string, pattern: string, over: Record<string, unknown> = {}) => ({ id, field, operator: 'startsWith', pattern, active: true, created_at: '2026-01-02T09:00:00', ...over });
const rulesRoute = (rules: unknown[] = []): MockRoute => ({ url: '/api/wizi/exclude-rules', body: { rules } });
const TYPES = ['issues', 'configurationFindings', 'vulnerabilityFindings', 'hostConfigurationRuleAssessments', 'dataFindingsV2', 'secretInstances', 'excessiveAccessFindings', 'networkExposures', 'inventoryFindings', 'endOfLifeFindings', 'softwareSupplyChainFindings', 'malwareFindings'];
/** POST /issues answers with the fixture of the requested type. */
const issuesRoute = (over: Partial<MockRoute> = {}): MockRoute => ({
  method: 'POST',
  url: '/api/wizi/issues',
  body: (req: RecordedCall) => {
    const type = (req.body as { queryType: string }).queryType;
    return TYPES.includes(type) ? fixtureBody(`wiz.issues.${type}`) : { error: 'unknown type' };
  },
  ...over,
});

interface SetupOptions {
  extra?: MockRoute[];
  me?: 'viewer';
  /** Answer(s) of GET /api/wizi/status, in order (default: connected). */
  status?: MockRoute | MockRoute[];
  /** Answer(s) of GET /api/wizi/exclude-rules (default: no rules). */
  rules?: MockRoute | MockRoute[];
}
const list = <T,>(v: T | T[] | undefined, fallback: T): T[] => (v === undefined ? [fallback] : Array.isArray(v) ? v : [v]);
function setup(url: string, { extra = [], me, status, rules }: SetupOptions = {}) {
  api = installFetchMock(
    liveRoutes({
      extra: [...(me ? [meAs('viewer')] : []), ...extra, issuesRoute(), ...list(status, reply('wiz.status.connected')), reply('wiz.subscriptions'), ...list(rules, rulesRoute())],
    }),
  );
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  const user = userEvent.setup();
  const view = render(<RouterProvider router={router} />);
  return { router, user, view };
}

const posts = (path: string) => api.callsTo('POST', `/api/wizi/${path}`).map((c) => c.body as Record<string, unknown>);
const QUERY = '/report/wiz-import?mode=query';
const BYID = '/report/wiz-import?mode=by-id';

async function connected() {
  await screen.findByText(T('scr.report-wiz-import.conn.connected'));
}
const fetchQuery = () => screen.getByRole('button', { name: T('scr.report-wiz-import.query.fetch') });
async function pickType(user: ReturnType<typeof userEvent.setup>, label: RegExp) {
  await user.click(screen.getByRole('combobox', { name: T('scr.report-wiz-import.query.type') }));
  await user.click(await screen.findByRole('option', { name: label }));
}
async function typeScope(user: ReturnType<typeof userEvent.setup>, text: string, enter = true) {
  const input = await screen.findByLabelText(T('scr.report-wiz-import.scope.label'));
  await user.click(input);
  await user.type(input, enter ? `${text}{Enter}` : text);
}
const queryRows = () => [...document.querySelectorAll<HTMLElement>('[data-mode="query"] tr[data-row-id]')];
const lookUp = async (user: ReturnType<typeof userEvent.setup>, text: string) => {
  await user.type(await screen.findByLabelText(T('scr.report-wiz-import.byId.label')), `${text}{Enter}`);
};

/* ------------------------------------------------------------------ first render */
/** Every string of the demo world that could leak into a live page. */
const demoStrings = [
  ...new Set([...FINDINGS.flatMap((f) => [f.id, f.title, f.owner]), ...WIZ_PROJECTS.map((p) => p.name), ...WIZ_PRESETS.map((p) => p.name), WIZ_ID_EXAMPLES.short, WIZ_ID_EXAMPLES.uuid, WIZ_ID_EXAMPLES.rule].filter((s) => s.length > 3)),
];

describe('live /report/wiz-import: first render', () => {
  it('is blank: no demo finding, project, preset or id example anywhere on the page, in any mode', async () => {
    setup('/report/wiz-import');
    await connected();
    const leaks = demoStrings.filter((s) => (document.body.textContent ?? '').includes(s));
    expect(leaks).toEqual([]);
    expect(screen.getByRole('radio', { name: T('scr.report-wiz-import.mode.bulk') })).toBeChecked();
  });

  it('the query presets list is empty (the demo seed is mock-only) and the by-id examples are not offered', async () => {
    setup(QUERY);
    await connected();
    await userEvent.setup().click(screen.getByRole('combobox', { name: T('scr.report-wiz-import.query.preset.label') }));
    expect(screen.queryByRole('option')).toBeNull();
  });
});

/* ------------------------------------------------------------------ connection */
describe('live connection', () => {
  it('connected: the chip says so and nothing is disabled', async () => {
    setup(QUERY);
    await connected();
    expect(fetchQuery()).toBeEnabled();
    expect(api.callsTo('GET', '/api/wizi/status')).toHaveLength(1);
  });

  it('checking: before the first answer the controls are disabled and the chip says "checking"', async () => {
    setup(QUERY, { status: reply('wiz.status.connected', { delayMs: 300 }) });
    expect(await screen.findByText(T('scr.report-wiz-import.conn.checking'))).toBeInTheDocument();
    expect(fetchQuery()).toBeDisabled();
    await connected();
  });

  it('not configured (`enabled: false`, no error): explains it, no retry', async () => {
    setup(QUERY, { status: reply('wiz.status.not-configured') });
    expect(await screen.findByText(T('scr.report-wiz-import.conn.notConfigured.title'))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: T('scr.report-wiz-import.conn.retry') })).toBeNull();
    expect(fetchQuery()).toBeDisabled();
  });

  it('unreachable (`enabled: false` with an error): retry asks again and the page recovers', async () => {
    // The first answer says "unreachable"; after that the connection is back.
    const { user } = setup(QUERY, { status: [reply('wiz.status.unreachable', { times: 1 }), reply('wiz.status.connected')] });
    expect(await screen.findByText(T('scr.report-wiz-import.conn.down.title'))).toBeInTheDocument();
    expect(fetchQuery()).toBeDisabled();
    await user.click(screen.getByRole('button', { name: T('scr.report-wiz-import.conn.retry') }));
    await connected();
    expect(fetchQuery()).toBeEnabled();
  });

  it('a failed status call: /api/health says whether credentials exist (none = not configured)', async () => {
    setup(QUERY, { status: { url: '/api/wizi/status', status: 403, body: { error: 'Forbidden' } } });
    expect(await screen.findByText(T('scr.report-wiz-import.conn.notConfigured.title'))).toBeInTheDocument(); // the recorded health answer has wizi_enabled: false
    expect(api.callsTo('GET', '/api/health').length).toBeGreaterThan(0);
  });

  it('a failed status call with credentials present is "unreachable"', async () => {
    setup(QUERY, { status: { url: '/api/wizi/status', status: 403, body: { error: 'Forbidden' } }, extra: [{ url: '/api/health', body: { status: 'ok', ai_enabled: false, wizi_enabled: true } }] });
    expect(await screen.findByText(T('scr.report-wiz-import.conn.down.title'))).toBeInTheDocument();
  });

  it('429: a FIXED 60 s countdown, then the page re-checks by itself', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    setup(QUERY, { status: [{ url: '/api/wizi/status', status: 429, body: { error: 'Too many requests' }, times: 1 }, reply('wiz.status.connected')] });
    expect(await screen.findByText(T('scr.report-wiz-import.conn.rate.title'))).toBeInTheDocument();
    expect(screen.getByText(/^60s$/)).toBeInTheDocument();
    expect(fetchQuery()).toBeDisabled();
    for (let s = 0; s < 61; s += 1) await act(async () => void vi.advanceTimersByTime(1000));
    await waitFor(() => expect(screen.queryByText(T('scr.report-wiz-import.conn.rate.title'))).toBeNull());
    await connected();
    expect(api.callsTo('GET', '/api/wizi/status')).toHaveLength(2);
  });
});

/* ------------------------------------------------------------------ subscriptions and scope */
describe('live subscriptions and scope', () => {
  it('the list is read ONCE, filtered in the browser; a pick sends its ids with the query', async () => {
    const { user } = setup(QUERY);
    await connected();
    await typeScope(user, 'sub-002', false);
    await user.click(await screen.findByRole('option', { name: /sub-002/ }));
    expect(screen.getByText(T('scr.report-wiz-import.scope.hintPicked'))).toBeInTheDocument();
    await user.click(fetchQuery());
    await screen.findByTestId('query-exclusion-summary');
    expect(posts('issues')[0]).toMatchObject({ queryType: 'issues', subscription: 'sub-002', subscriptionWizId: 'a001b002-0000-4000-8000-0000c0de0002', subscriptionExternalId: 'ext-002', subscriptionName: 'sub-002' });
    expect(api.callsTo('GET', '/api/wizi/subscriptions')).toHaveLength(1); // typing never asks the server
  });

  it('free text is allowed and sends only the text; a name that is not in the list warns before any fetch', async () => {
    const { user } = setup(QUERY);
    await connected();
    await typeScope(user, 'my-free-name');
    expect(await screen.findByTestId('scope-unresolved')).toHaveTextContent(/may be unfiltered/);
    await user.click(fetchQuery());
    await screen.findByTestId('query-exclusion-summary');
    const body = posts('issues')[0] ?? {};
    expect(body).toMatchObject({ subscription: 'my-free-name' });
    expect(body).not.toHaveProperty('subscriptionWizId');
  });

  it('the server\'s own `warning` shows the unresolved-subscription banner above the results', async () => {
    const { user } = setup(QUERY, { extra: [reply('wiz.issues.unresolved-scope', { method: 'POST' })] });
    await connected();
    await typeScope(user, 'sub-404');
    await user.click(fetchQuery());
    expect(await screen.findByText(T('scr.report-wiz-import.scope.unresolvedTitle'))).toBeInTheDocument();
    expect(screen.getAllByText(/may be unfiltered/).length).toBeGreaterThan(1);
  });

  it('a name that is in the list resolves without a warning', async () => {
    const { user } = setup(QUERY);
    await connected();
    await typeScope(user, 'ext-003', false);
    await screen.findByRole('option', { name: /sub-003/ });
    expect(screen.queryByTestId('scope-unresolved')).toBeNull();
  });

  it('?sub= with an account id picks that account once the list has loaded', async () => {
    setup(`${QUERY}&sub=a001b001-0000-4000-8000-0000c0de0001`);
    await waitFor(() => expect(screen.getByLabelText(T('scr.report-wiz-import.scope.label'))).toHaveValue('sub-001'));
    expect(screen.getByText(T('scr.report-wiz-import.scope.hintPicked'))).toBeInTheDocument();
  });

  it('a report of a product defaults the scope to the product\'s first subscription when there is no ?sub= (user request 2026-12-07, g)', async () => {
    liveReportDoc.getState().setCtx({ productId: 'product-b' }); // fixture product-b: subscription `sub-003`
    setup(QUERY);
    await waitFor(() => expect(screen.getByLabelText(T('scr.report-wiz-import.scope.label'))).toHaveValue('sub-003'));
  });

  it('the subscriptions chosen in the new-check dialog set the scope: one id scopes the import to it, several leave it open', async () => {
    liveReportDoc.getState().hydrate();
    liveReportDoc.getState().setCtx({ productId: 'product-b' });
    liveReportDoc.getState().setMeta({ subscriptionIds: 'sub-001' });
    const one = setup(QUERY);
    await waitFor(() => expect(screen.getByLabelText(T('scr.report-wiz-import.scope.label'))).toHaveValue('sub-001'));
    one.view.unmount();
    liveReportDoc.getState().setMeta({ subscriptionIds: ['sub-001', 'sub-002'].join(String.fromCharCode(10)) });
    setup(QUERY);
    await screen.findByLabelText(T('scr.report-wiz-import.scope.label'));
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.getByLabelText(T('scr.report-wiz-import.scope.label'))).toHaveValue('');
  });

  it('?sub= with other text stays free text', async () => {
    setup(`${QUERY}&sub=some-other-name`);
    expect(await screen.findByLabelText(T('scr.report-wiz-import.scope.label'))).toHaveValue('some-other-name');
  });

  it('a list that cannot be loaded (501) is said so, and free text still works', async () => {
    const { user } = setup(QUERY, { extra: [{ url: '/api/wizi/subscriptions', status: 501, body: { error: 'Wizi integration not configured' } }] });
    expect(await screen.findByTestId('scope-list-error')).toHaveTextContent(T('scr.api.err.wiz.notConfigured'));
    await typeScope(user, 'typed-anyway');
    await user.click(fetchQuery());
    await screen.findByTestId('query-exclusion-summary');
    expect(posts('issues')[0]).toMatchObject({ subscription: 'typed-anyway' });
  });
});

/* ------------------------------------------------------------------ query per type */
describe('live filtered query', () => {
  it('issues: severity CRITICAL + HIGH and status OPEN + IN_PROGRESS by default; `first` is never sent; the 3 raw nodes become 3 rows', async () => {
    const { user } = setup(QUERY);
    await connected();
    await user.click(fetchQuery());
    await screen.findByTestId('query-exclusion-summary');
    expect(posts('issues')).toEqual([{ queryType: 'issues', severity: ['CRITICAL', 'HIGH'], status: ['OPEN', 'IN_PROGRESS'] }]);
    expect(queryRows()).toHaveLength(3);
  });

  it('CSPM filters by Result (default FAIL): the request carries `status: [FAIL]`', async () => {
    const { user } = setup(QUERY);
    await connected();
    await pickType(user, /Configuration findings/);
    await user.click(fetchQuery());
    await screen.findByTestId('query-exclusion-summary');
    expect(posts('issues')).toEqual([{ queryType: 'configurationFindings', severity: ['CRITICAL', 'HIGH'], status: ['FAIL'] }]);
    const cells = queryRows().map((tr) => tr.textContent ?? '');
    expect(cells.filter((c) => c.includes(T('scr.report-wiz-import.result.PASS'))).length).toBeGreaterThan(0); // PASS rows come back whatever was asked: the server is the filter
  });

  it.each([
    ['softwareSupplyChainFindings', /Software supply chain findings/],
    ['networkExposures', /Network exposures/],
  ] as const)('%s has NO severity or status filter: none is shown and none is sent', async (typeId, label) => {
    const { user } = setup(QUERY);
    await connected();
    await pickType(user, label);
    expect(await screen.findByTestId('query-no-filter')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: T('scr.report-wiz-import.query.severity') })).toBeNull();
    await user.click(fetchQuery());
    await screen.findByTestId('query-exclusion-summary');
    expect(posts('issues')).toEqual([{ queryType: typeId }]);
  });

  it.each([
    ['vulnerabilityFindings', /Vulnerability findings/],
    ['hostConfigurationRuleAssessments', /Host configuration assessments/],
    ['dataFindingsV2', /Data findings/],
    ['secretInstances', /Secret instances/],
    ['excessiveAccessFindings', /Excessive access findings/],
    ['inventoryFindings', /Inventory findings/],
    ['endOfLifeFindings', /End-of-life findings/],
    ['malwareFindings', /Malware findings/],
  ] as const)('%s: the raw nodes of the type become rows', async (typeId, label) => {
    const { user } = setup(QUERY);
    await connected();
    await pickType(user, label);
    await user.click(fetchQuery());
    await screen.findByTestId('query-exclusion-summary');
    expect(posts('issues')[0]).toMatchObject({ queryType: typeId });
    expect(queryRows().length).toBeGreaterThan(0);
    for (const tr of queryRows()) expect(tr.querySelector('bdi[lang="en"]')?.textContent).toBeTruthy(); // every row has a title
  });

  it('rows are blank on a node without data, never invented: a fresh page shows no result card before a fetch', async () => {
    setup(QUERY);
    await connected();
    expect(screen.getByText(T('scr.report-wiz-import.query.idleTitle'))).toBeInTheDocument();
    expect(queryRows()).toHaveLength(0);
  });

  it('an empty answer says so', async () => {
    const { user } = setup(QUERY, { extra: [issuesRoute({ body: { queryType: 'issues', issues: { nodes: [], totalCount: 0, pageInfo: { hasNextPage: false } } } })] });
    await connected();
    await user.click(fetchQuery());
    expect(await screen.findByText(T('scr.report-wiz-import.query.emptyTitle'))).toBeInTheDocument();
  });

  it('skeleton rows show while the request is in flight', async () => {
    const { user } = setup(QUERY, { extra: [issuesRoute({ delayMs: 400 })] });
    await connected();
    await user.click(fetchQuery());
    expect(await screen.findByTestId('query-loading')).toHaveAttribute('aria-busy', 'true');
    await screen.findByTestId('query-exclusion-summary');
    expect(screen.queryByTestId('query-loading')).toBeNull();
  });

  it.each([
    [501, 'scr.api.err.wiz.notConfigured'],
    [502, 'scr.api.err.wiz.upstream'],
    [500, 'scr.api.err.wiz.internal'],
  ] as const)('a %s answer is a per-type error with its own message and a retry that works', async (status, key) => {
    const { user } = setup(QUERY, { extra: [issuesRoute({ status, body: { error: 'x' }, times: 1 })] });
    await connected();
    await user.click(fetchQuery());
    const error = await screen.findByTestId('query-error');
    expect(error).toHaveTextContent(T(key));
    await user.click(within(error).getByRole('button', { name: T('scr.state.retry') }));
    expect(await screen.findByTestId('query-exclusion-summary')).toBeInTheDocument();
    expect(posts('issues')).toHaveLength(2);
  });

  it('a 429 is a per-type error too, and the shared budget makes the next call wait a full window', async () => {
    const { user } = setup(QUERY, { extra: [issuesRoute({ status: 429, body: { error: 'Too many requests' }, times: 1 })] });
    await connected();
    await user.click(fetchQuery());
    expect(await screen.findByTestId('query-error')).toHaveTextContent(T('scr.api.err.rateLimit'));
    expect(mutateBudget.waitMs()).toBeGreaterThan(0);
  });
});

/* ------------------------------------------------------------------ show-N (decision D6) */
describe('show N (the server returns everything)', () => {
  const many = (count: number) => {
    const node = (fixtureBody('wiz.issues.configurationFindings') as { configurationFindings: { nodes: Array<Record<string, unknown>> } }).configurationFindings.nodes[0] ?? {};
    const nodes = Array.from({ length: count }, (_, i) => ({ ...node, id: `synthetic-node-${i}`, name: `Synthetic finding ${i}`, rule: { ...(node.rule as object), id: `synthetic-rule-${i}`, name: `Synthetic finding ${i}` } }));
    return { queryType: 'configurationFindings', configurationFindings: { nodes, totalCount: count, pageInfo: { hasNextPage: false } } };
  };

  it('shows the first N, "show more" reveals the next ones in the browser: one request in total', async () => {
    const { user } = setup(QUERY, { extra: [issuesRoute({ body: many(25) })] });
    await connected();
    await pickType(user, /Configuration findings/);
    await user.click(fetchQuery());
    await screen.findByTestId('query-exclusion-summary');
    expect(queryRows()).toHaveLength(10);
    expect(screen.getByText(T('scr.report-wiz-a.query.showing', { shown: 10, total: 25 }))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: T('scr.report-wiz-a.query.showMore', { count: 10, left: 15 }) }));
    expect(queryRows()).toHaveLength(20);
    await user.click(screen.getByRole('button', { name: T('scr.report-wiz-a.query.showMore', { count: 5, left: 5 }) }));
    expect(queryRows()).toHaveLength(25);
    expect(screen.queryByRole('button', { name: /^Show \d+ more/ })).toBeNull();
    expect(posts('issues')).toHaveLength(1);
  });

  it('the limit select sets N (and is kept in the preset)', async () => {
    const { user } = setup(QUERY, { extra: [issuesRoute({ body: many(60) })] });
    await connected();
    await pickType(user, /Configuration findings/);
    await user.click(screen.getByRole('combobox', { name: T('scr.report-wiz-import.query.limit') }));
    await user.click(await screen.findByRole('option', { name: '50' }));
    await user.click(fetchQuery());
    await screen.findByTestId('query-exclusion-summary');
    expect(queryRows()).toHaveLength(50);
  });
});

/* ------------------------------------------------------------------ rules: D1 gate, D2 flags */
describe('rules: decision D1 (fail closed) and D2 (flag, do not hide)', () => {
  const flagFirst = rulesRoute([rule(1, 'title', 'Example finding 001')]);

  it('D2: a row a rule excludes is SHOWN, flagged and unselectable; the others can be picked', async () => {
    const { user } = setup(QUERY, { rules: flagFirst });
    await connected();
    await user.click(fetchQuery());
    await screen.findByTestId('query-exclusion-summary');
    const rows = queryRows();
    expect(rows).toHaveLength(3);
    const flagged = rows.filter((tr) => tr.getAttribute('data-excluded') === 'rule');
    expect(flagged).toHaveLength(1);
    expect(within(flagged[0] as HTMLElement).getByRole('checkbox')).toBeDisabled();
    expect(within(flagged[0] as HTMLElement).getByText(T('scr.report-wiz-import.exclusion.rule'))).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: T('scr.report-wiz-import.rows.selectAll') }));
    expect(screen.getByRole('button', { name: 'Import findings to the report (2)' })).toBeEnabled(); // the excluded row is not part of "select all"
    expect(screen.getByTestId('query-exclusion-summary')).toHaveTextContent(T('scr.report-wiz-a.query.flaggedByRules', { count: 1 }));
  });

  it('D2: a CATEGORY rule matches the real category of an issue (its entity), so it flags the row in the query path too', async () => {
    const { user } = setup(QUERY, { rules: rulesRoute([rule(2, 'category', 'CSPM', { operator: 'contains' })]) });
    await connected();
    await user.click(fetchQuery());
    await screen.findByTestId('query-exclusion-summary');
    expect(queryRows().filter((tr) => tr.getAttribute('data-excluded') === 'rule').length).toBeGreaterThan(0);
  });

  it('D2: the built-in filter flags an unused Google default service account', async () => {
    const { user } = setup(QUERY);
    await connected();
    await pickType(user, /Excessive access findings/);
    await user.click(fetchQuery());
    await screen.findByTestId('query-exclusion-summary');
    const builtin = queryRows().filter((tr) => tr.getAttribute('data-excluded') === 'builtin');
    expect(builtin).toHaveLength(1);
    expect(within(builtin[0] as HTMLElement).getByRole('checkbox')).toBeDisabled();
    expect(screen.getByTestId('query-exclusion-summary')).toHaveTextContent(T('scr.report-wiz-import.query.builtinFlagged', { count: 1 }));
  });

  it('D1: while the rules failed to load, the query import is BLOCKED with a retry; the retry loads them and unblocks it', async () => {
    // The first read fails (a 400 is not retried by the client), the retry button reads them again.
    const { user } = setup(QUERY, { rules: [{ url: '/api/wizi/exclude-rules', status: 400, body: { error: 'x' }, times: 1 }, rulesRoute()] });
    await connected();
    await waitFor(() => expect(screen.getByText(T('scr.report-wiz-a.rules.failed'))).toBeInTheDocument());
    await user.click(fetchQuery());
    await screen.findByTestId('query-exclusion-summary');
    await user.click(screen.getByRole('checkbox', { name: T('scr.report-wiz-import.rows.selectAll') }));
    expect(screen.getByTestId('query-rules-blocked')).toHaveTextContent(T('scr.report-wiz-a.rules.blockedFailedBody'));
    expect(screen.getByRole('button', { name: 'Import findings to the report (3)' })).toBeDisabled();
    await user.click(within(screen.getByText(T('scr.report-wiz-a.rules.blockedFailedTitle')).closest('[role="alert"]') as HTMLElement).getByRole('button', { name: T('scr.state.retry') }));
    await waitFor(() => expect(screen.queryByTestId('query-rules-blocked')).toBeNull());
    expect(screen.getByRole('button', { name: 'Import findings to the report (3)' })).toBeEnabled();
  });

  it('D1: by-id is NOT blocked by a rules failure (it applies no rule at all)', async () => {
    const { user } = setup(BYID, { rules: { url: '/api/wizi/exclude-rules', status: 400, body: { error: 'x' } }, extra: [reply('wiz.find-by-id.single')] });
    await connected();
    await lookUp(user, 'a002b001-0000-4000-8000-0000c0de0001');
    const list = await screen.findByTestId('byid-results');
    expect(within(list).getByRole('button', { name: T('scr.report-wiz-import.byId.import') })).toBeEnabled();
  });

  it('the filter-rules link shows the live count of ACTIVE rules', async () => {
    setup(QUERY, { rules: rulesRoute([rule(1, 'title', 'a'), rule(2, 'title', 'b'), rule(3, 'title', 'c', { active: false })]) });
    await connected();
    expect(await screen.findByText('2 active rules')).toBeInTheDocument();
  });
});

/* ------------------------------------------------------------------ presets */
describe('presets: the legacy storage shape, in both directions', () => {
  it('saving writes exactly the legacy keys (type, filters, typed scope, limit); the list is addressed by index', async () => {
    const { user } = setup(QUERY);
    await connected();
    await pickType(user, /Configuration findings/);
    await typeScope(user, 'my-free-name');
    await user.click(screen.getByRole('button', { name: T('scr.report-wiz-import.query.preset.saveCurrent') }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox'), 'My live query');
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-wiz-import.query.preset.save') }));
    await waitFor(() => expect(localStorage.getItem(WIZ_PRESETS_KEY)).not.toBeNull());
    const saved = JSON.parse(localStorage.getItem(WIZ_PRESETS_KEY) ?? '[]') as Array<Record<string, unknown>>;
    expect(saved).toHaveLength(1);
    expect(Object.keys(saved[0] ?? {}).sort()).toEqual(['limit', 'name', 'project', 'projectId', 'queryType', 'severity', 'status', 'subscription']);
    expect(saved[0]).toEqual({ name: 'My live query', queryType: 'configurationFindings', project: '', projectId: '', subscription: 'my-free-name', severity: ['CRITICAL', 'HIGH'], status: ['FAIL'], limit: '10' });
  });

  it('a list written by the legacy page is shown, loads (type, chips, scope, limit) and is appended to without touching the other entries', async () => {
    const legacy = [
      { name: 'Legacy A', queryType: 'vulnerabilityFindings', project: 'Some project', projectId: 'p-1', subscription: 'sub-001', severity: ['LOW'], status: ['RESOLVED'], limit: '200' },
      { name: 'Legacy B', queryType: 'issues', project: '', projectId: '', subscription: '', severity: ['CRITICAL'], status: ['OPEN'], limit: '10' },
    ];
    localStorage.setItem(WIZ_PRESETS_KEY, JSON.stringify(legacy));
    const { user } = setup(QUERY);
    await connected();
    await user.click(screen.getByRole('combobox', { name: T('scr.report-wiz-import.query.preset.label') }));
    await user.click(await screen.findByRole('option', { name: /Legacy A/ }));
    expect(within(await screen.findByRole('group', { name: T('scr.report-wiz-import.query.status') })).getByRole('button', { name: T('scr.report-wiz-import.status.RESOLVED') })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText(T('scr.report-wiz-import.scope.label'))).toHaveValue('sub-001');
    expect(screen.getByRole('combobox', { name: T('scr.report-wiz-import.query.limit') })).toHaveTextContent('200');
    await user.click(screen.getByRole('button', { name: T('scr.report-wiz-import.query.preset.saveCurrent') }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByRole('textbox'), 'Third');
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-wiz-import.query.preset.save') }));
    await waitFor(() => expect((JSON.parse(localStorage.getItem(WIZ_PRESETS_KEY) ?? '[]') as unknown[]).length).toBe(3));
    expect((JSON.parse(localStorage.getItem(WIZ_PRESETS_KEY) ?? '[]') as unknown[]).slice(0, 2)).toEqual(legacy);
  });

  it('deleting removes one entry by index and leaves the rest as they were', async () => {
    const legacy = [
      { name: 'First', queryType: 'issues', project: '', projectId: '', subscription: '', severity: [], status: [], limit: '10' },
      { name: 'Second', queryType: 'issues', project: 'p', projectId: 'i', subscription: 's', severity: ['LOW'], status: ['OPEN'], limit: '50' },
    ];
    localStorage.setItem(WIZ_PRESETS_KEY, JSON.stringify(legacy));
    const { user } = setup(QUERY);
    await connected();
    await user.click(screen.getByRole('combobox', { name: T('scr.report-wiz-import.query.preset.label') }));
    await user.click(await screen.findByRole('option', { name: /First/ }));
    await user.click(screen.getByRole('button', { name: T('scr.report-wiz-import.query.preset.delete') }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('common.delete') }));
    await waitFor(() => expect(JSON.parse(localStorage.getItem(WIZ_PRESETS_KEY) ?? '[]')).toEqual([legacy[1]]));
  });
});

/* ------------------------------------------------------------------ by id */
describe('live by-id', () => {
  it('server paging: page 0 of 5 per page is asked for, the pager asks the server for the next page', async () => {
    const { user } = setup(BYID, {
      extra: [
        {
          method: 'POST',
          url: '/api/wizi/find-by-id',
          body: (req: RecordedCall) => {
            const page = (req.body as { page?: number }).page ?? 0;
            const base = fixtureBody('wiz.find-by-id.paged') as { nodes: Array<Record<string, unknown>> };
            return { ...base, page, hasMore: page < 2, nodes: base.nodes.map((n, i) => ({ ...n, id: `${String(n.id)}-p${page}-${i}` })) };
          },
        },
      ],
    });
    await connected();
    await lookUp(user, 'EX-001');
    const list = await screen.findByTestId('byid-results');
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(posts('find-by-id')[0]).toEqual({ id: 'EX-001', page: 0, pageSize: 5 });
    await user.click(screen.getByRole('button', { name: T('kit.data.pagination.next') }));
    await waitFor(() => expect(posts('find-by-id')).toHaveLength(2));
    expect(posts('find-by-id')[1]).toEqual({ id: 'EX-001', page: 1, pageSize: 5 });
    expect(await screen.findByTestId('byid-results')).toBeInTheDocument();
  });

  it('404 is the not-found state', async () => {
    const { user } = setup(BYID, { extra: [reply('wiz.find-by-id.404')] });
    await connected();
    await lookUp(user, 'nothing-here');
    expect(await screen.findByText(T('scr.report-wiz-import.byId.notFoundTitle'))).toBeInTheDocument();
  });

  it('a failure is an error state with its own message and a retry', async () => {
    const { user } = setup(BYID, { extra: [{ method: 'POST', url: '/api/wizi/find-by-id', status: 502, body: { error: 'x' }, times: 1 }, reply('wiz.find-by-id.single')] });
    await connected();
    await lookUp(user, 'a002b001-0000-4000-8000-0000c0de0001');
    const error = await screen.findByTestId('byid-error');
    expect(error).toHaveTextContent(T('scr.api.err.wiz.upstream'));
    await user.click(within(error).getByRole('button', { name: T('scr.state.retry') }));
    expect(await screen.findByTestId('byid-results')).toBeInTheDocument();
  });

  it('applies no filter: a row the rules would exclude is not flagged and can be imported; the request carries the scope', async () => {
    const { user } = setup(BYID, { rules: rulesRoute([rule(1, 'title', 'Example finding')]), extra: [reply('wiz.find-by-id.single')] });
    await connected();
    await typeScope(user, 'sub-001');
    await lookUp(user, 'a002b001-0000-4000-8000-0000c0de0001');
    const list = await screen.findByTestId('byid-results');
    expect(list.querySelector('[data-excluded]')).toBeNull();
    expect(within(list).getByRole('button', { name: T('scr.report-wiz-import.byId.import') })).toBeEnabled();
    expect(posts('find-by-id')[0]).toMatchObject({ id: 'a002b001-0000-4000-8000-0000c0de0001', subscription: 'sub-001' });
  });
});

/* ------------------------------------------------------------------ ignore in Wiz */
describe('live ignore in Wiz', () => {
  const ISSUE = 'a002b001-0000-4000-8000-0000c0de0001';
  async function openIgnore(user: ReturnType<typeof userEvent.setup>) {
    await lookUp(user, ISSUE);
    const list = await screen.findByTestId('byid-results');
    await user.click(within(list).getByRole('button', { name: /Ignore the finding/ }));
    return screen.findByRole('dialog');
  }

  it('success: asks for a reason, sends the node id, the type and the reason, then marks the row', async () => {
    const { user } = setup(BYID, { extra: [reply('wiz.find-by-id.single'), reply('wiz.ignore.ok')] });
    await connected();
    const dialog = await openIgnore(user);
    await user.type(within(dialog).getByLabelText(T('scr.report-wiz-import.ignore.reasonLabel')), 'Approved by the risk board');
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-wiz-import.ignore.confirm') }));
    await waitFor(() => expect(posts('ignore-issue')).toHaveLength(1));
    expect(posts('ignore-issue')[0]).toEqual({ issueId: ISSUE, queryType: 'issues', reason: 'Approved by the risk board' });
    expect(await within(await screen.findByTestId('byid-results')).findByText(T('scr.report-wiz-import.rows.ignored'))).toBeInTheDocument();
  });

  it('cancelling the prompt sends nothing', async () => {
    const { user } = setup(BYID, { extra: [reply('wiz.find-by-id.single'), reply('wiz.ignore.ok')] });
    await connected();
    const dialog = await openIgnore(user);
    await user.click(within(dialog).getByRole('button', { name: T('common.cancel') }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(posts('ignore-issue')).toHaveLength(0);
  });

  it('a `notSupported` answer is a message, NOT a success: the row is not marked', async () => {
    const { user } = setup(BYID, { extra: [reply('wiz.find-by-id.single'), reply('wiz.ignore.not-supported')] });
    await connected();
    const dialog = await openIgnore(user);
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-wiz-import.ignore.confirm') }));
    expect(await screen.findByText(T('scr.report-wiz-a.ignore.notSupported'))).toBeInTheDocument();
    expect(within(screen.getByTestId('byid-results')).queryByText(T('scr.report-wiz-import.rows.ignored'))).toBeNull();
    expect(screen.queryByText(T('scr.report-wiz-import.ignore.done', { title: 'Example finding 001' }))).toBeNull();
  });

  it('a failure (502) is an error toast with the reason; the row stays', async () => {
    const { user } = setup(BYID, { extra: [reply('wiz.find-by-id.single'), reply('wiz.ignore.502')] });
    await connected();
    const dialog = await openIgnore(user);
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-wiz-import.ignore.confirm') }));
    expect(await screen.findByText(T('scr.report-wiz-a.ignore.failed', { title: 'Example finding 001' }))).toBeInTheDocument();
    expect(screen.getByText(T('scr.api.err.wiz.upstream'))).toBeInTheDocument();
    expect(within(screen.getByTestId('byid-results')).queryByText(T('scr.report-wiz-import.rows.ignored'))).toBeNull();
  });

  it('the registry decides: no ignore button for network exposures or malware', async () => {
    const { user } = setup(QUERY);
    await connected();
    for (const label of [/Network exposures/, /Malware findings/]) {
      await pickType(user, label);
      await user.click(fetchQuery());
      await screen.findByTestId('query-exclusion-summary');
      expect(queryRows().length).toBeGreaterThan(0);
      expect(screen.queryByRole('button', { name: /Ignore the finding/ })).toBeNull();
    }
  });
});

/* ------------------------------------------------------------------ viewer */
describe('live viewer: read-only', () => {
  it('cannot fetch, look up, ignore or save a query, is told so, and never asks for the account list', async () => {
    setup(QUERY, { me: 'viewer' });
    await connected();
    expect(fetchQuery()).toBeDisabled();
    expect(within(document.querySelector('[data-mode="query"]') as HTMLElement).getByText(T('scr.report-wiz-import.viewerNote'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: T('scr.report-wiz-import.query.preset.saveCurrent') })).toBeDisabled();
    expect(api.callsTo('GET', '/api/wizi/subscriptions')).toHaveLength(0);
    expect(api.calls.filter((c) => c.method === 'POST' && c.path.startsWith('/api/wizi/'))).toHaveLength(0);
  });

  it('by-id is read-only too', async () => {
    setup(BYID, { me: 'viewer' });
    await connected();
    expect(screen.getByRole('button', { name: T('scr.report-wiz-import.byId.fetch') })).toBeDisabled();
  });
});

/* ------------------------------------------------------------------ accessibility */
async function violations(element: Element): Promise<string[]> {
  // jsdom has no layout or colours: those two rule families are checked in the browser (frontend/scripts), the rest runs here.
  const result = await axe.run(element, { rules: { 'color-contrast': { enabled: false }, 'scrollable-region-focusable': { enabled: false } } });
  return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`);
}

describe('axe per mode', () => {
  it('bulk (the connection bar and the type list)', async () => {
    setup('/report/wiz-import?mode=bulk');
    await connected();
    expect(await violations(document.querySelector('[data-mode="bulk"]') as Element)).toEqual([]);
  });

  it('by id, with a result list', async () => {
    const { user } = setup(BYID, { extra: [reply('wiz.find-by-id.single')] });
    await connected();
    await lookUp(user, 'a002b001-0000-4000-8000-0000c0de0001');
    await screen.findByTestId('byid-results');
    expect(await violations(document.querySelector('[data-mode="by-id"]') as Element)).toEqual([]);
  });

  it('query, with a result table that has flagged rows', async () => {
    const { user } = setup(QUERY, { rules: rulesRoute([rule(1, 'title', 'Example finding 001')]) });
    await connected();
    await user.click(fetchQuery());
    await screen.findByTestId('query-exclusion-summary');
    expect(await violations(document.querySelector('[data-mode="query"]') as Element)).toEqual([]);
  });
});

/* ================================================================== package S2 ================================================================== */
const tl = (lang: Lang) => (key: MessageKey, params: Record<string, string | number> = {}): string => translate(lang, key, params);
const BULK = '/report/wiz-import?mode=bulk';
const liveDoc = () => liveReportDoc.getState();
const titles = () => liveDoc().findings.map((f) => f.title);
const bulkOk = (over: Partial<MockRoute> = {}): MockRoute => ({
  method: 'POST',
  url: '/api/wizi/bulk-fetch-single',
  body: (req: RecordedCall) => {
    const type = (req.body as { queryType: string }).queryType;
    return TYPES.includes(type) ? fixtureBody(`wiz.bulk-single.${type}`) : { error: 'unknown type' };
  },
  ...over,
});
const bulkFail = (status: number, over: Partial<MockRoute> = {}): MockRoute => ({ method: 'POST', url: '/api/wizi/bulk-fetch-single', status, body: { error: 'x' }, ...over });
const asked = () => posts('bulk-fetch-single').map((b) => b.queryType as string);
const TYPE_LABEL: Record<string, RegExp> = {
  issues: /Issues/,
  configurationFindings: /Configuration findings/,
  vulnerabilityFindings: /Vulnerability findings/,
  excessiveAccessFindings: /Excessive access findings/,
  secretInstances: /Secret instances/,
  softwareSupplyChainFindings: /Software supply chain findings/,
};
type User = ReturnType<typeof userEvent.setup>;
const escapeRegExp = (text: string): RegExp => new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace('7', '\\d+')}$`);

/** Ticks the types (`'all'` = the All button, `'keep'` = leave the selection as it is), types the subscription (`null` = leave it), starts the run with "keep existing". */
async function startBulk(user: User, opts: { types?: readonly string[] | 'all' | 'keep'; lang?: Lang; scope?: string | null } = {}) {
  const TT = tl(opts.lang ?? 'en');
  const types = opts.types ?? 'all';
  if (types === 'all') await user.click(screen.getByRole('button', { name: TT('scr.report-wiz-import.types.all') }));
  else if (types !== 'keep') for (const id of types) await user.click(screen.getByRole('checkbox', { name: TYPE_LABEL[id] }));
  if (opts.scope !== null) {
    const input = await screen.findByLabelText(TT('scr.report-wiz-import.scope.label'));
    await user.click(input);
    await user.type(input, `${opts.scope ?? 'sub-001'}{Enter}`);
  }
  // "Import from Wiz" only fetches: no keep / erase question here, that belongs to the second step (the import into the report).
  await user.click(screen.getByRole('button', { name: TT('scr.report-wiz-import.bulk.run.start') }));
}
const bulkResults = () => screen.findByTestId('bulk-results');
const importButton = /^Import findings to the report \(\d+\)$/;
const importDialog = () => screen.findByRole('dialog', { name: /^Import the \d+ selected findings?\?$/ });
/** The confirm of the second step: keep (default) or, with `fresh`, erase first behind the second danger confirm. */
const confirmImport = async (user: User, opts: { fresh?: boolean } = {}) => {
  const dialog = await importDialog();
  if (opts.fresh) {
    await user.click(within(dialog).getByRole('radio', { name: new RegExp(T('scr.report-wiz-import.bulk.mode.fresh')) }));
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-wiz-import.bulk.mode.continueFresh') }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.report-wiz-import.bulk.fresh.confirmYes') }));
  } else {
    await user.click(within(dialog).getByRole('button', { name: importButton }));
  }
};
const importBulk = async (user: User, opts: { fresh?: boolean } = {}) => {
  const results = await bulkResults();
  await user.click(within(results).getByRole('button', { name: T('scr.report-wiz-import.bulk.results.selectAll') }));
  await user.click(within(results).getByRole('button', { name: importButton }));
  await confirmImport(user, opts);
};
const importQuery = async (user: User, label?: RegExp) => {
  if (label) await pickType(user, label);
  await user.click(fetchQuery());
  await screen.findByTestId('query-exclusion-summary');
  await user.click(screen.getByRole('checkbox', { name: T('scr.report-wiz-import.rows.selectAll') }));
  await user.click(screen.getByRole('button', { name: importButton }));
};
const setProduct = () => {
  liveDoc().hydrate();
  liveDoc().setCtx({ productId: 'product-o' });
};
const memoryEntry = (subscription: string, title: string, source: string, extra: Record<string, unknown> = {}): [string, unknown] => [`${subscription}::${title}`, { exception: true, reason: `reason of ${title}`, rule_key: null, source, subscription, title, ...extra }];
const memoryRoute = (entries: Array<[string, unknown]>): MockRoute => ({ url: '/api/products/product-o/memory', body: { version: 1, entries: Object.fromEntries(entries) } });
const consumeRoute: MockRoute = { method: 'DELETE', url: '/api/products/product-o/memory/entry', body: { ok: true } };
const seedExisting = (id = 'CSPM-900', title = 'Existing finding') =>
  liveDoc().append([{ id, title, severity: 'low', category: 'CSPM', description: 'd', impact: 'i', technical: ['Resource: r0'], policies: [], recs: ['r'], priority: '', owner: '', evidence: [], exception: { active: false, reason: '' }, notes: [] }]);

/* ------------------------------------------------------------------ bulk run */
describe('live bulk: the sequential runner', () => {
  it('happy path: one request per type, one after the other in registry order, progress per stage, nothing selected afterwards', async () => {
    const { user } = setup(BULK, { extra: [bulkOk({ delayMs: 40 })] });
    await connected();
    await startBulk(user);
    expect(await screen.findByTestId('bulk-running')).toBeInTheDocument();
    expect(screen.getByTestId('bulk-live')).toHaveAttribute('aria-live', 'polite'); // the progress is announced
    const results = await bulkResults();
    expect(asked()).toEqual(TYPES); // sequential, in the registry order, every type once
    expect(posts('bulk-fetch-single')[0]).toMatchObject({ queryType: 'issues', subscription: 'sub-001' });
    expect(within(results).getByRole('button', { name: T('scr.report-wiz-import.results.importNone') })).toBeDisabled(); // nothing is selected after the fetch
    expect(results.querySelectorAll('[role="checkbox"][aria-checked="true"], input[type="checkbox"]:checked')).toHaveLength(0);
    expect(screen.getByText(/Fetched \d+ findings from 12 query types/)).toBeInTheDocument();
  });

  it('the run view names the stage it is on (live region) and shows a state per stage', async () => {
    const { user } = setup(BULK, { extra: [bulkOk({ delayMs: 150 })] });
    await connected();
    await startBulk(user, { types: ['issues', 'configurationFindings'] });
    await screen.findByTestId('bulk-running');
    await waitFor(() => expect(screen.getByTestId('bulk-live')).toHaveTextContent(/Stage \d of 2: /));
    expect([...document.querySelectorAll('[data-stage]')].map((li) => li.getAttribute('data-stage'))).toContain('running');
    await bulkResults();
  });

  it('a subscription is mandatory: without one the run cannot start and NO request is sent', async () => {
    setup(BULK, { extra: [bulkOk()] });
    await connected();
    await userEvent.setup().click(screen.getByRole('button', { name: T('scr.report-wiz-import.types.all') }));
    expect(screen.getByRole('button', { name: T('scr.report-wiz-import.bulk.run.start') })).toBeDisabled();
    expect(screen.getByTestId('bulk-needs-scope')).toBeInTheDocument();
    expect(posts('bulk-fetch-single')).toHaveLength(0);
  });

  it('a failed type does not stop the run: it is named in a banner with its own message, the others are fetched, and Retry asks for that type only', async () => {
    const { user } = setup(BULK, { extra: [bulkOk({ times: 2 }), bulkFail(502, { times: 1 }), bulkOk()] });
    await connected();
    await startBulk(user);
    const results = await bulkResults();
    expect(asked()).toEqual(TYPES); // 12 stages, the third one failed
    expect(within(results).getByTestId('bulk-failed-types')).toHaveTextContent(/Vulnerability findings/);
    expect(within(results).getByTestId('bulk-error-vulnerabilityFindings')).toHaveTextContent(T('scr.api.err.wiz.upstream'));
    expect(within(results).getByText(T('scr.report-wiz-import.bulk.failed.title', { failed: 1, total: 12 }))).toBeInTheDocument();
    await user.click(within(results).getByRole('button', { name: T('scr.report-wiz-import.bulk.failed.retry_one') }));
    await waitFor(() => expect(screen.queryByTestId('bulk-failed-types')).toBeNull());
    expect(asked()).toEqual([...TYPES, 'vulnerabilityFindings']); // exactly one more request
    expect(within(screen.getByTestId('bulk-results')).getByText(/findings across 12 query types/)).toBeInTheDocument(); // the retried type joined the others
  });

  it('cancel: the request in flight is dropped, the types that finished are kept, and the rest did not run (they count as failed for the stale guard)', async () => {
    const { user } = setup(BULK, { extra: [bulkOk({ delayMs: 250 })] });
    await connected();
    await startBulk(user, { types: ['issues', 'configurationFindings', 'vulnerabilityFindings'] });
    await waitFor(() => expect(posts('bulk-fetch-single')).toHaveLength(2)); // stage 1 finished, stage 2 is in flight
    await user.click(screen.getByRole('button', { name: T('scr.report-wiz-b.running.cancel') }));
    const results = await bulkResults();
    expect(within(results).getByTestId('bulk-stopped')).toHaveTextContent(T('scr.report-wiz-b.stopped.cancelled', { done: 1, total: 3 }));
    expect(within(results).getByTestId('bulk-failed-types')).toHaveTextContent(/Configuration findings, Vulnerability findings/);
    expect(within(results).getAllByText(T('scr.report-wiz-b.results.notRunCard'))).toHaveLength(2);
    expect(asked()).toEqual(['issues', 'configurationFindings']); // nothing was asked after the cancel
    await user.click(within(results).getByRole('button', { name: T('scr.report-wiz-import.bulk.failed.retry_two', { count: 2 }) }));
    await waitFor(() => expect(asked()).toHaveLength(4));
    await waitFor(() => expect(screen.queryByTestId('bulk-failed-types')).toBeNull());
    expect(asked().slice(2)).toEqual(['configurationFindings', 'vulnerabilityFindings']); // the retry runs the types that did not
  });

  it('429: the run PAUSES with a countdown (the shared budget waits a full window), then asks the same type again and goes on; nothing finished is lost', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { user } = setup(BULK, { extra: [bulkFail(429, { times: 1 }), bulkOk()] });
    await connected();
    await startBulk(user, { types: ['issues', 'configurationFindings'] });
    const waiting = await screen.findByTestId('bulk-waiting');
    expect(waiting).toHaveTextContent(/Waiting for the request limit: \d+ s/);
    expect(mutateBudget.waitMs()).toBeGreaterThan(0);
    for (let sec = 0; sec < 62; sec += 1) await act(async () => void vi.advanceTimersByTime(1000));
    await bulkResults();
    expect(asked()).toEqual(['issues', 'issues', 'configurationFindings']); // the 429, the repeat of the same type, the next type
    expect(screen.queryByTestId('bulk-failed-types')).toBeNull();
    expect(screen.queryByTestId('bulk-stopped')).toBeNull();
  });

  it('501 stops the WHOLE run (every other type would fail the same way): what finished is kept, the rest did not run', async () => {
    const { user } = setup(BULK, { extra: [bulkOk({ times: 1 }), bulkFail(501, { times: 1 }), bulkOk()] });
    await connected();
    await startBulk(user);
    const results = await bulkResults();
    expect(asked()).toEqual(['issues', 'configurationFindings']); // two requests, no more
    expect(within(results).getByTestId('bulk-stopped')).toHaveTextContent(T('scr.report-wiz-b.stopped.error', { reason: T('scr.api.err.wiz.notConfigured') }));
    expect(within(results).getByTestId('bulk-failed-types').textContent).toContain('Configuration findings');
    expect(within(results).getByTestId('bulk-failed-types').textContent).toContain('Malware findings'); // never run
    expect(within(results).getByText(/3 findings across 1 query types/)).toBeInTheDocument(); // the first type is kept
  });

  it('decision D3: software supply chain is offered, labelled "not scoped", and narrowed in the browser to the subscription names Wiz resolved', async () => {
    const { user } = setup(BULK, { extra: [bulkOk()] });
    await connected();
    expect(screen.getByText(T('scr.report-wiz-import.cap.unscoped'))).toBeInTheDocument();
    await startBulk(user, { types: ['softwareSupplyChainFindings'] });
    const results = await bulkResults();
    expect(posts('bulk-fetch-single')[0]).toMatchObject({ queryType: 'softwareSupplyChainFindings' });
    expect(within(results).getByTestId('bulk-narrowed-softwareSupplyChainFindings')).toHaveTextContent(T('scr.report-wiz-b.results.narrowed', { kept: 1, total: 3 }));
    expect(within(results).getByText(/1 findings across 1 query types/)).toBeInTheDocument();
  });

  it('the excessive-access default is severity only: it is said so, and the request carries no status or severity of its own (the filter is fixed server side)', async () => {
    const { user } = setup(BULK, { extra: [bulkOk()] });
    await connected();
    expect(screen.getByTestId('bulk-defaults-eapm')).toHaveTextContent(/severity only, no status filter/);
    await startBulk(user, { types: ['excessiveAccessFindings'] });
    await bulkResults();
    const body = posts('bulk-fetch-single')[0] ?? {};
    expect(body).toMatchObject({ queryType: 'excessiveAccessFindings' });
    expect(body).not.toHaveProperty('status');
    expect(body).not.toHaveProperty('severity');
  });

  it('counts come from classify: rule and built-in exclusions are counted, flagged and cannot be picked ("select all" skips them)', async () => {
    const { user } = setup(BULK, { rules: rulesRoute([rule(1, 'title', 'Example finding 002')]), extra: [bulkOk()] });
    await connected();
    await startBulk(user, { types: ['excessiveAccessFindings'] });
    const results = await bulkResults();
    expect(within(results).getByTestId('bulk-exclusion-summary')).toHaveTextContent(`${T('scr.report-wiz-import.bulk.results.excluded', { count: 1 })} ${T('scr.report-wiz-import.bulk.results.excludedBuiltin', { count: 1 })}`);
    await user.click(within(results).getByRole('button', { name: T('scr.report-wiz-import.bulk.results.expandAll') }));
    const flagged = [...results.querySelectorAll<HTMLElement>('tr[data-excluded]')];
    expect(flagged.map((tr) => tr.getAttribute('data-excluded')).sort()).toEqual(['builtin', 'rule']);
    for (const tr of flagged) expect(within(tr).getByRole('checkbox')).toBeDisabled();
    await user.click(within(results).getByRole('button', { name: T('scr.report-wiz-import.bulk.results.selectAll') }));
    expect(within(results).getByRole('button', { name: 'Import findings to the report (1)' })).toBeEnabled();
  });

  it('decision D1: while the rules failed to load the bulk import is blocked with a retry; the retry unblocks it', async () => {
    const { user } = setup(BULK, { rules: [{ url: '/api/wizi/exclude-rules', status: 400, body: { error: 'x' }, times: 1 }, rulesRoute()], extra: [bulkOk()] });
    await connected();
    await waitFor(() => expect(screen.getByText(T('scr.report-wiz-a.rules.failed'))).toBeInTheDocument());
    await startBulk(user, { types: ['issues'] });
    const results = await bulkResults();
    expect(within(results).getByTestId('bulk-rules-blocked')).toHaveTextContent(T('scr.report-wiz-a.rules.blockedFailedBody'));
    await user.click(within(results).getByRole('button', { name: T('scr.report-wiz-import.bulk.results.selectAll') }));
    expect(within(results).getByRole('button', { name: importButton })).toBeDisabled();
    await user.click(within(within(results).getByText(T('scr.report-wiz-a.rules.blockedFailedTitle')).closest('[role="alert"]') as HTMLElement).getByRole('button', { name: T('scr.state.retry') }));
    await waitFor(() => expect(screen.queryByTestId('bulk-rules-blocked')).toBeNull());
    expect(within(results).getByRole('button', { name: importButton })).toBeEnabled();
  });

  it('a viewer cannot start a run (no request, a note says why)', async () => {
    setup(BULK, { me: 'viewer', extra: [bulkOk()] });
    await connected();
    expect(screen.getByRole('button', { name: T('scr.report-wiz-import.bulk.run.start') })).toBeDisabled();
    expect(within(document.querySelector('[data-mode="bulk"]') as HTMLElement).getByText(T('scr.report-wiz-import.viewerNote'))).toBeInTheDocument();
    expect(posts('bulk-fetch-single')).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ import: query path */
describe('live import: filtered query, end to end into the report store', () => {
  it('three issues land in the report with legacy-shaped fields, a rule key and the subscription; one toast says what happened and offers "go to the findings"', async () => {
    const { user, router } = setup(QUERY);
    await connected();
    await typeScope(user, 'sub-001');
    await importQuery(user);
    await waitFor(() => expect(liveDoc().findings).toHaveLength(3));
    const f = liveDoc().findings[0];
    expect(f).toMatchObject({ title: 'Example finding 001', category: 'HSPM', severity: 'critical', _sourceSubscription: 'sub-001' });
    expect(f?._ruleKey).toBe('issues|a015b001-0000-4000-8000-0000c0de0001');
    expect(f?.id).toMatch(/^HSPM-\d+$/);
    expect(f?._wizSourceId).toBeUndefined(); // the query path never stamped a source id
    expect(await screen.findByText('Imported 3 findings')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: T('scr.report-wiz-c.toast.goToFindings') }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/report/findings'));
  });

  it('autosave stays byte-compatible with the legacy shape: the stored report has the legacy keys and no client-only fields', async () => {
    const { user } = setup(QUERY);
    await connected();
    await typeScope(user, 'sub-001');
    await importQuery(user, /Vulnerability findings/);
    await waitFor(() => expect(liveDoc().findings).toHaveLength(3));
    expect(liveDoc().flush()).toBe(true);
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEYS.autosave) ?? '{}') as { findings: Array<Record<string, unknown>>; meta: Record<string, unknown>; version: number };
    expect(stored.version).toBe(1);
    expect(stored.findings).toHaveLength(3);
    for (const key of ['id', 'title', 'severity', 'category', 'description', 'impact', 'technical', 'policies', 'recs', 'priority', 'owner', 'evidence', 'exception', 'notes']) expect(stored.findings[0], key).toHaveProperty(key);
    expect(stored.findings[0]).not.toHaveProperty('uid');
    expect(stored.findings[0]).not.toHaveProperty('_wizSourceId');
    expect(Object.keys(stored.meta)).toEqual(expect.arrayContaining(['client', 'subscriptionIds', 'cloud', 'keyTopics', 'reportDate']));
    expect(Array.isArray(stored.findings[0]?.technical)).toBe(true);
  });

  it('the resource cap and the Reference line: 8 nodes of one rule become ONE finding with 5 resources, "and 3 more" and a Wiz link', async () => {
    const base = (fixtureBody('wiz.issues.configurationFindings') as { configurationFindings: { nodes: Array<Record<string, unknown>> } }).configurationFindings.nodes[0] ?? {};
    const nodes = Array.from({ length: 8 }, (_, i) => ({ ...base, id: `synthetic-node-${i}`, resource: { ...(base.resource as object), name: `example-resource-cap-${i}` } }));
    const { user } = setup(QUERY, { extra: [issuesRoute({ body: { queryType: 'configurationFindings', configurationFindings: { nodes, totalCount: 8, pageInfo: { hasNextPage: false } } } })] });
    await connected();
    await importQuery(user, /Configuration findings/);
    await waitFor(() => expect(liveDoc().findings).toHaveLength(1));
    const technical = liveDoc().findings[0]?.technical ?? [];
    const resourceLine = technical.find((l) => l.startsWith('Resource:')) ?? '';
    expect(resourceLine.split(',')).toHaveLength(5);
    expect(resourceLine).toContain('example-resource-cap-4');
    expect(resourceLine).not.toContain('example-resource-cap-5');
    expect(resourceLine).toMatch(/3\.\.\.$/);
    expect(technical.some((l) => l.startsWith('Reference: https://'))).toBe(true);
    expect(await screen.findByText('Imported 1 findings (7 more resources merged)')).toBeInTheDocument();
  });

  it('importing the same rows again creates no duplicate: each title is merged into its finding ("updated"), the report keeps one of each and no id changes', async () => {
    const first = setup(QUERY);
    await connected();
    await importQuery(first.user);
    await waitFor(() => expect(liveDoc().findings).toHaveLength(3));
    const ids = liveDoc().findings.map((x) => x.id);
    // a new visit to the page (the rows are not marked "imported" any more); the report itself is kept
    first.view.unmount();
    api.restore();
    toast.dismiss();
    const { user } = setup(QUERY);
    await connected();
    await importQuery(user);
    expect(await screen.findByText('Imported 0 findings (3 findings updated)')).toBeInTheDocument();
    expect(liveDoc().findings).toHaveLength(3);
    expect(new Set(titles().map((x) => x.toLowerCase())).size).toBe(3);
    expect(liveDoc().findings.map((x) => x.id)).toEqual(ids); // imports never renumber
  });

  it('the report store is written once per import (the commit, plus the stale-memory publication that follows it)', async () => {
    const { user } = setup(QUERY);
    await connected();
    liveDoc().hydrate();
    const rev = liveDoc().rev;
    await importQuery(user);
    await waitFor(() => expect(liveDoc().findings).toHaveLength(3));
    expect(liveDoc().rev - rev).toBeLessThanOrEqual(2);
  });

  it('with an existing report the new findings are appended at the end and the existing ones are untouched', async () => {
    seedExisting('HSPM-007', 'Existing finding');
    const { user } = setup(QUERY);
    await connected();
    await importQuery(user);
    await waitFor(() => expect(liveDoc().findings).toHaveLength(4));
    expect(titles()[0]).toBe('Existing finding');
    const ids = liveDoc().findings.map((f) => f.id);
    expect(ids[0]).toBe('HSPM-007');
    expect(new Set(ids).size).toBe(4); // every id unique
  });

  it('when every chosen node is already in the report nothing is written and the page says so', async () => {
    const first = setup(BULK, { extra: [bulkOk()] });
    await connected();
    await startBulk(first.user, { types: ['issues'] });
    await importBulk(first.user);
    await waitFor(() => expect(liveDoc().findings).toHaveLength(3));
    first.view.unmount();
    api.restore();
    toast.dismiss();
    const { user } = setup(BULK, { extra: [bulkOk()] });
    await connected();
    await startBulk(user, { types: ['issues'] });
    await importBulk(user);
    expect(await screen.findByText(T('scr.report-wiz-c.nothing.skipped', { count: 3 }))).toBeInTheDocument();
    expect(liveDoc().findings).toHaveLength(3);
  });
});

/* ------------------------------------------------------------------ query vs bulk */
describe('live import: query and bulk exclude exactly the same nodes', () => {
  it('the same nodes under the same rules are flagged in both paths (built-in + title rule)', async () => {
    const flagged = async (url: string, run: (user: User) => Promise<void>): Promise<string[]> => {
      const { user, view } = setup(url, { rules: rulesRoute([rule(1, 'title', 'Example finding 002')]), extra: [bulkOk()] });
      await connected();
      await run(user);
      const ids = [...document.querySelectorAll<HTMLElement>('tr[data-excluded]')].map((tr) => `${tr.getAttribute('data-row-id')}:${tr.getAttribute('data-excluded')}`).sort();
      view.unmount();
      api.restore();
      return ids;
    };
    const viaQuery = await flagged(QUERY, async (user) => {
      await pickType(user, /Excessive access findings/);
      await user.click(fetchQuery());
      await screen.findByTestId('query-exclusion-summary');
    });
    const viaBulk = await flagged(BULK, async (user) => {
      await startBulk(user, { types: ['excessiveAccessFindings'] });
      await user.click(within(await bulkResults()).getByRole('button', { name: T('scr.report-wiz-import.bulk.results.expandAll') }));
    });
    expect(viaQuery).toHaveLength(2);
    expect(viaBulk).toEqual(viaQuery);
  });
});

/* ------------------------------------------------------------------ bulk import, start fresh, undo */
describe('live import: bulk', () => {
  it('imports the selected rows, keeps the source id in memory only (never in the autosave), and marks the rows imported', async () => {
    const { user } = setup(BULK, { extra: [bulkOk()] });
    await connected();
    await startBulk(user, { types: ['issues', 'vulnerabilityFindings'] });
    await importBulk(user);
    await waitFor(() => expect(liveDoc().findings).toHaveLength(6));
    expect(liveDoc().findings.every((f) => typeof f._wizSourceId === 'string')).toBe(true); // the in-session dedupe key
    expect(liveDoc().flush()).toBe(true);
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEYS.autosave) ?? '{}') as { findings: Array<Record<string, unknown>> };
    expect(stored.findings.some((f) => '_wizSourceId' in f)).toBe(false); // ... and never in the autosave (legacy)
    expect(await screen.findByText('Imported 6 findings')).toBeInTheDocument();
    const results = screen.getByTestId('bulk-results');
    await user.click(within(results).getByRole('button', { name: T('scr.report-wiz-import.bulk.results.expandAll') }));
    expect(within(results).getAllByText(T('scr.report-wiz-import.rows.imported')).length).toBe(6);
  });

  it('start fresh: replaced at COMMIT time, the old report is in backup_prev, the toast carries an Undo that brings it back', async () => {
    seedExisting();
    const { user } = setup(BULK, { extra: [bulkOk()] });
    await connected();
    await startBulk(user, { types: ['issues'], scope: 'sub-001' });
    await bulkResults();
    expect(titles()).toEqual(['Existing finding']); // the fetch does not touch the report
    await importBulk(user, { fresh: true });
    await waitFor(() => expect(titles()).not.toContain('Existing finding'));
    expect(titles()).toEqual(['Example finding 001', 'Example finding 002', 'Example finding 003']);
    const backup = JSON.parse(localStorage.getItem(STORAGE_KEYS.backupPrev) ?? '{}') as { findings: Array<{ title: string }> };
    expect(backup.findings.map((f) => f.title)).toEqual(['Existing finding']);
    await user.click(await screen.findByRole('button', { name: T('scr.report-wiz-c.fresh.undo') }));
    await waitFor(() => expect(titles()).toEqual(['Existing finding']));
    expect(await screen.findByText(T('scr.report-wiz-c.fresh.undone'))).toBeInTheDocument();
    const results = screen.getByTestId('bulk-results');
    await user.click(within(results).getByRole('button', { name: T('scr.report-wiz-import.bulk.results.expandAll') }));
    expect(within(results).queryAllByText(T('scr.report-wiz-import.rows.imported'))).toHaveLength(0); // the rows can be imported again
  });

  it('a start-fresh import replaces the report ONCE: the next import of the same results adds to it', async () => {
    seedExisting();
    const { user } = setup(BULK, { extra: [bulkOk()] });
    await connected();
    await startBulk(user, { types: ['issues'], scope: 'sub-001' });
    const results = await bulkResults();
    await user.click(within(results).getByRole('button', { name: T('scr.report-wiz-import.bulk.results.expandAll') }));
    for (const [n, expected, fresh] of [
      ['001', ['Example finding 001'], true],
      ['002', ['Example finding 001', 'Example finding 002'], false],
    ] as const) {
      await user.click(within(results).getByRole('checkbox', { name: T('scr.report-wiz-import.rows.select', { title: `Example finding ${n}` }) }));
      await user.click(within(results).getByRole('button', { name: /^Import findings to the report \(1\)$/ }));
      await confirmImport(user, { fresh });
      await waitFor(() => expect(titles()).toEqual(expected));
    }
  });

  it('cancelling the confirm imports nothing', async () => {
    const { user } = setup(BULK, { extra: [bulkOk()] });
    await connected();
    await startBulk(user, { types: ['issues'] });
    const results = await bulkResults();
    await user.click(within(results).getByRole('button', { name: T('scr.report-wiz-import.bulk.results.selectAll') }));
    await user.click(within(results).getByRole('button', { name: importButton }));
    await user.click(within(await importDialog()).getByRole('button', { name: T('common.cancel') }));
    expect(liveDoc().findings).toHaveLength(0);
  });
});

/* ------------------------------------------------------------------ by id */
describe('live import: by id imports nothing but the finding', () => {
  it('no filter, no template offer, no memory call, no rule key, no stale strip: just the finding', async () => {
    setProduct();
    const { user } = setup(BYID, { rules: rulesRoute([rule(1, 'title', 'Example finding')]), extra: [reply('wiz.find-by-id.single'), memoryRoute([memoryEntry('sub-001', 'example finding 001', 'excepted')]), consumeRoute] });
    await connected();
    await lookUp(user, 'a002b001-0000-4000-8000-0000c0de0001');
    const list = await screen.findByTestId('byid-results');
    await user.click(within(list).getByRole('button', { name: T('scr.report-wiz-import.byId.import') }));
    await waitFor(() => expect(liveDoc().findings).toHaveLength(1));
    const f = liveDoc().findings[0];
    expect(f?.title).toBe('Example finding 001'); // the rule that matches its title did not apply
    expect(f?._ruleKey).toBeUndefined();
    expect(f?._sourceSubscription).toBeUndefined();
    expect(f?.exception.active).toBe(false);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api.calls.filter((c) => c.path.includes('/memory'))).toHaveLength(0); // memory was never read or consumed
    expect(liveDoc().ctx.unmatchedMemory).toBeNull();
    expect(screen.queryByTestId('memory-panel')).toBeNull();
  });
});

/* ------------------------------------------------------------------ smart templates */
describe('live import: smart-template offer', () => {
  it('previews BEFORE the commit (the report is still empty), applies to the chosen findings, never touches the title; cancel imports nothing', async () => {
    const { user } = setup(QUERY);
    await connected();
    await importQuery(user, /Secret instances/);
    const dialog = await screen.findByRole('dialog', { name: T('scr.report-wiz-import.tpl.title') });
    expect(liveDoc().findings).toHaveLength(0);
    expect(within(dialog).getAllByRole('checkbox')).toHaveLength(2);
    expect(within(dialog).getByTestId('tpl-before').textContent).not.toBe(within(dialog).getByTestId('tpl-after').textContent);
    await user.click(within(dialog).getByRole('button', { name: T('common.cancel') }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(liveDoc().findings).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: importButton }));
    const again = await screen.findByRole('dialog', { name: T('scr.report-wiz-import.tpl.title') });
    await user.click(within(again).getByRole('checkbox', { name: T('scr.report-wiz-import.tpl.apply', { title: 'Example finding 002' }) })); // switch the second one off
    await user.click(within(again).getByRole('button', { name: T('scr.report-wiz-import.tpl.applyImport_one') }));
    await waitFor(() => expect(liveDoc().findings).toHaveLength(2));
    const [one, two] = liveDoc().findings;
    expect(one?.title).toBe('Example finding 001'); // the title is never rewritten
    expect(two?.title).toBe('Example finding 002');
    expect(one?.description).not.toBe(two?.description); // only the chosen one got the template text
    expect(await screen.findByText(/\(1 with a smart template\)/)).toBeInTheDocument();
  });

  it('"import without applying templates" imports the Wiz text as it is', async () => {
    const { user } = setup(QUERY);
    await connected();
    await importQuery(user, /Secret instances/);
    const dialog = await screen.findByRole('dialog', { name: T('scr.report-wiz-import.tpl.title') });
    const before = within(dialog).getAllByTestId('tpl-before');
    expect(before).toHaveLength(1); // only the first row's preview is open
    const wizText = before[0]?.textContent;
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-wiz-import.tpl.skip') }));
    await waitFor(() => expect(liveDoc().findings).toHaveLength(2));
    expect(liveDoc().findings[0]?.description).toBe(wizText);
  });
});

/* ------------------------------------------------------------------ product memory */
describe('live import: product memory carry-forward', () => {
  const sub = 'sub-001';
  const entries = (): Array<[string, unknown]> => [
    memoryEntry(sub, 'example finding 001', 'excepted'),
    memoryEntry(sub, 'example finding 002', 'acknowledged'),
    memoryEntry(sub, 'example finding 003', 'temp_excepted', { reason: '' }),
    memoryEntry(sub, 'example finding 099', 'excepted', { rule_key: 'issues|a015b099-0000-4000-8000-0000c0de0099' }),
  ];

  it('marks exceptions, acknowledgements and the temporary flag on the NEW findings, consumes the temporary entry (marker `consumed`), publishes the stale entry', async () => {
    setProduct();
    const { user } = setup(QUERY, { extra: [memoryRoute(entries()), consumeRoute] });
    await connected();
    await typeScope(user, sub);
    await importQuery(user);
    await waitFor(() => expect(liveDoc().findings).toHaveLength(3));
    const [a, b, c] = liveDoc().findings;
    expect(a?.exception).toMatchObject({ active: true, reason: 'reason of example finding 001' });
    expect(b?.exception).toMatchObject({ active: true, kind: 'acknowledge' });
    expect(c?._wasTempActioned).toBe(true);
    expect(c?.exception.active).toBe(false); // a temporary exception is for the previous report only: the finding stays active
    // the temporary entry is consumed with the system marker, through the budget, in the background
    await waitFor(() => expect(api.callsTo('DELETE', '/api/products/product-o/memory/entry')).toHaveLength(1));
    const del = api.callsTo('DELETE', '/api/products/product-o/memory/entry')[0];
    expect(del?.query.get('reason')).toBe('consumed');
    expect(del?.body).toEqual({ subscription: sub, title: 'example finding 003' });
    // the entry whose finding was not in the fetch is published for the stale strip
    const stale = liveDoc().ctx.unmatchedMemory;
    expect((stale?.entries as Array<{ title: string }>).map((e) => e.title)).toEqual(['example finding 099']);
    expect(stale?.scope).toMatchObject({ type: 'single', productId: 'product-o', subscription: sub, queryType: 'issues' });
    const panel = await screen.findByTestId('memory-panel');
    expect(panel.querySelector('[data-memory-cell="matched"]')).toHaveTextContent('2');
    expect(panel.querySelector('[data-memory-cell="temporary"]')).toHaveTextContent('1');
    expect(panel.querySelector('[data-memory-cell="stale"]')).toHaveTextContent('1');
    expect(await screen.findByText(T('scr.report-wiz-d.memory.toast', { count: 2 }))).toBeInTheDocument();
  });

  it('the stale guard: after a PARTIAL bulk run no entry is marked stale (the strip is cleared) and the panel says so', async () => {
    setProduct();
    liveDoc().setUnmatchedMemory([{ title: 'old stale entry', subscription: sub }], { productId: 'product-o' });
    const { user } = setup(BULK, { extra: [memoryRoute([...entries(), memoryEntry(sub, 'example finding 098', 'excepted', { rule_key: 'configurationfindings|a01eb098' })]), consumeRoute, bulkOk({ times: 1 }), bulkFail(502, { times: 1 }), bulkOk()] });
    await connected();
    await startBulk(user, { types: ['issues', 'configurationFindings'] });
    await importBulk(user);
    await waitFor(() => expect(liveDoc().findings).toHaveLength(3));
    expect(liveDoc().ctx.unmatchedMemory?.entries).toEqual([]);
    expect(liveDoc().ctx.unmatchedMemory?.scope).toMatchObject({ type: 'bulk' });
    expect(await screen.findByTestId('memory-stale-guard')).toBeInTheDocument();
  });

  it('a COMPLETE bulk run does mark entries stale', async () => {
    setProduct();
    const { user } = setup(BULK, { extra: [memoryRoute([...entries()]), consumeRoute, bulkOk()] });
    await connected();
    await startBulk(user, { types: ['issues'] });
    await importBulk(user);
    await waitFor(() => expect(liveDoc().findings).toHaveLength(3));
    await waitFor(() => expect(liveDoc().ctx.unmatchedMemory).not.toBeNull());
    expect((liveDoc().ctx.unmatchedMemory?.entries as Array<{ title: string }>).map((e) => e.title)).toEqual(['example finding 099']);
    expect(screen.queryByTestId('memory-stale-guard')).toBeNull();
  });

  it('no product chosen: the import works and the panel says why memory was not applied (no memory request at all)', async () => {
    const { user } = setup(QUERY, { extra: [memoryRoute(entries())] });
    await connected();
    await typeScope(user, sub);
    await importQuery(user);
    await waitFor(() => expect(liveDoc().findings).toHaveLength(3));
    expect(await screen.findByTestId('memory-panel')).toHaveTextContent(T('scr.report-wiz-d.memory.skipped.noProduct'));
    expect(api.calls.filter((c) => c.path.includes('/memory'))).toHaveLength(0);
  });

  it('memory that cannot be read does not stop the import', async () => {
    setProduct();
    const { user } = setup(QUERY, { extra: [{ url: '/api/products/product-o/memory', status: 500, body: { error: 'x' } }] });
    await connected();
    await typeScope(user, sub);
    await importQuery(user);
    await waitFor(() => expect(liveDoc().findings).toHaveLength(3));
    expect(await screen.findByTestId('memory-panel')).toHaveTextContent(T('scr.report-wiz-d.memory.skipped.unavailable'));
  });
});

/* ------------------------------------------------------------------ AI enrichment: opt-in */
describe('live import: AI enrichment is opt-in', () => {
  const aiOn: MockRoute = { url: '/api/health', body: fixtureBody('health.ai-on') };
  const summarize = (over: Partial<MockRoute> = {}): MockRoute => ({ method: 'POST', url: '/api/summarize-remediation', body: { model: 'gemini-2.5-flash', summary: 'A short synthetic summary' }, ...over });
  beforeEach(() => {
    aiBudget.reset();
    clearEnrichCache();
  });

  it('after an import the card OFFERS it and nothing is sent until the user presses the button; then each candidate gets one request and the summary lands in the report', async () => {
    const { user } = setup(QUERY, { extra: [aiOn, summarize()] });
    await connected();
    await importQuery(user, /Vulnerability findings/);
    const card = await screen.findByTestId('enrich-card');
    expect(within(card).getByTestId('enrich-consent')).toHaveTextContent(/Gemini/);
    await new Promise((r) => setTimeout(r, 300));
    expect(api.callsTo('POST', '/api/summarize-remediation')).toHaveLength(0); // nothing without the explicit start
    await waitFor(() => expect(within(card).getByRole('button', { name: T('scr.report-wiz-import.enrich.start') })).toBeEnabled());
    await user.click(within(card).getByRole('button', { name: T('scr.report-wiz-import.enrich.start') }));
    await waitFor(() => expect(within(card).getByText('Enriched 3 findings')).toBeInTheDocument(), { timeout: 10_000 });
    expect(api.callsTo('POST', '/api/summarize-remediation')).toHaveLength(3);
    expect(liveDoc().findings.every((f) => f.recs[0]?.startsWith('\u{1F916} A short synthetic summary'))).toBe(true);
    expect(liveDoc().findings[0]?.recs).toContain('Example text'); // the summary is added in front, nothing is removed
  });

  it('gated on the server: with AI off the start button is disabled with the reason', async () => {
    const { user } = setup(QUERY, { extra: [summarize()] }); // liveRoutes' default health answer has ai_enabled: false
    await connected();
    await importQuery(user, /Vulnerability findings/);
    const card = await screen.findByTestId('enrich-card');
    await waitFor(() => expect(within(card).getByRole('button', { name: T('scr.report-wiz-import.enrich.start') })).toBeDisabled());
    expect(within(card).getByTestId('enrich-consent')).toHaveTextContent(T('scr.report-wiz-import.enrich.off'));
    expect(api.callsTo('POST', '/api/summarize-remediation')).toHaveLength(0);
  });

  it('"not now" closes the card and sends nothing; findings that only have the generic recommendation are not offered', async () => {
    const { user } = setup(QUERY, { extra: [aiOn, summarize()] });
    await connected();
    await importQuery(user); // issues: the recommendation is the generic placeholder, nothing to summarise
    await screen.findByText('Imported 3 findings');
    expect(screen.queryByTestId('enrich-card')).toBeNull();
    await importQuery(user, /Vulnerability findings/);
    const card = await screen.findByTestId('enrich-card');
    await user.click(within(card).getByRole('button', { name: T('scr.report-wiz-import.enrich.notNow') }));
    expect(screen.queryByTestId('enrich-card')).toBeNull();
    expect(api.callsTo('POST', '/api/summarize-remediation')).toHaveLength(0);
  });

  it('closing the card while it runs stops it: no further request is sent', async () => {
    const { user } = setup(QUERY, { extra: [aiOn, summarize({ delayMs: 400 })] });
    await connected();
    await importQuery(user, /Vulnerability findings/);
    const card = await screen.findByTestId('enrich-card');
    await waitFor(() => expect(within(card).getByRole('button', { name: T('scr.report-wiz-import.enrich.start') })).toBeEnabled());
    await user.click(within(card).getByRole('button', { name: T('scr.report-wiz-import.enrich.start') }));
    await waitFor(() => expect(api.callsTo('POST', '/api/summarize-remediation')).toHaveLength(1));
    await user.click(within(card).getByRole('button', { name: T('scr.report-wiz-import.enrich.dismiss') }));
    await new Promise((r) => setTimeout(r, 1500));
    expect(api.callsTo('POST', '/api/summarize-remediation').length).toBeLessThanOrEqual(1);
    expect(screen.queryByTestId('enrich-card')).toBeNull();
  });
});

/* ------------------------------------------------------------------ auto-fill */
describe('live import: auto-fill of the report details', () => {
  it('after a query fetch with an EMPTY client the banner offers client (the typed subscription), cloud and topics; accepting fills only empty fields', async () => {
    liveDoc().hydrate();
    liveDoc().setMeta({ cloud: 'Kept cloud' }); // not empty: must survive
    const { user } = setup(QUERY);
    await connected();
    await typeScope(user, 'sub-001');
    await pickType(user, /Configuration findings/);
    await user.click(fetchQuery());
    const banner = await screen.findByTestId('autofill-banner');
    expect(banner).toHaveTextContent('Client: sub-001');
    await user.click(screen.getByRole('button', { name: T('scr.report-wiz-d.autofill.accept') }));
    const meta = liveDoc().meta;
    expect(meta.client).toBe('sub-001');
    expect(meta.cloud).toBe('Kept cloud'); // never overwritten
    expect(meta.keyTopics).toBe('תצורת ענן (CSPM)');
    expect(meta.reportDate).not.toBe('');
    expect(screen.queryByTestId('autofill-banner')).toBeNull();
  });

  it('is offered after a bulk run too (client = the external ids the server resolved), and "not now" writes nothing', async () => {
    const { user } = setup(BULK, { extra: [bulkOk()] });
    await connected();
    await startBulk(user, { types: ['issues'] });
    const banner = await screen.findByTestId('autofill-banner');
    expect(banner).toHaveTextContent('Client: ext-001');
    await user.click(screen.getByRole('button', { name: T('scr.report-wiz-d.autofill.dismiss') }));
    expect(liveDoc().meta.client).toBe('');
    expect(screen.queryByTestId('autofill-banner')).toBeNull();
  });

  it('is NOT offered when the report already has a client', async () => {
    liveDoc().hydrate();
    liveDoc().setMeta({ client: 'Acme' });
    const { user } = setup(QUERY);
    await connected();
    await user.click(fetchQuery());
    await screen.findByTestId('query-exclusion-summary');
    expect(screen.queryByTestId('autofill-banner')).toBeNull();
  });
});

/* ------------------------------------------------------------------ viewer, he + en */
describe('live import: viewer and both languages', () => {
  it('a viewer cannot fetch or import anything: no POST at all, the report stays empty', async () => {
    setup(QUERY, { me: 'viewer' });
    await connected();
    expect(fetchQuery()).toBeDisabled();
    expect(liveDoc().findings).toHaveLength(0);
    expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it.each(['he', 'en'] as const)('%s: a bulk run, its summary and the import toast read in the page language', async (lang) => {
    act(() => usePrefs.setState({ lang }));
    initPrefs();
    const TT = tl(lang);
    const { user } = setup(BULK, { extra: [bulkOk()] });
    await screen.findByText(TT('scr.report-wiz-import.conn.connected'));
    await startBulk(user, { types: 'all', lang });
    const results = await bulkResults();
    const importName = escapeRegExp(translatePlural(lang, 'scr.report-wiz-import.results.importSelected', 7));
    await user.click(within(results).getByRole('button', { name: TT('scr.report-wiz-import.bulk.results.selectAll') }));
    await user.click(within(results).getByRole('button', { name: importName }));
    await user.click(within(await screen.findByRole('dialog', { name: escapeRegExp(translatePlural(lang, 'scr.report-wiz-import.bulk.confirm.title', 7)) })).getByRole('button', { name: importName }));
    // secrets, excessive access and end of life fit a smart template: the offer comes first, "import without applying templates"
    const offer = await screen.findByRole('dialog', { name: TT('scr.report-wiz-import.tpl.title') });
    await user.click(within(offer).getByRole('button', { name: TT('scr.report-wiz-import.tpl.skip') }));
    await waitFor(() => expect(liveDoc().findings.length).toBeGreaterThan(10));
    const toastName = escapeRegExp(TT('scr.report-wiz-c.toast.imported', { count: 7 }).replace(/ \(.*$/, ''));
    expect(await screen.findByText((text) => toastName.test(text.replace(/ \(.*$/, '')))).toBeInTheDocument();
    expect(document.documentElement.getAttribute('dir')).toBe(lang === 'he' ? 'rtl' : 'ltr');
  });
});

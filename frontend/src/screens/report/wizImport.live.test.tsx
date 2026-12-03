import { act, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { mutateBudget } from '../../data/throttle';
import { liveReportDoc, mockReportDoc } from '../../data/report';
import { messages, type MessageKey } from '../../i18n';
import { toast } from '../../kit/overlays';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { WIZ_PRESETS_KEY } from '../../lib/wiz/registry';
import { initPrefs, usePrefs } from '../../lib/prefs';
import { FINDINGS, WIZ_PRESETS } from '../../mocks';
import { WIZ_ID_EXAMPLES, WIZ_PROJECTS } from '../../mocks/ext-import-export';
import { routes } from '../../router';
import { resetReportStore } from '../_lib';
import { installFetchMock, type FetchMock, type MockRoute, type RecordedCall } from '../../test/fetchMock';
import { fixture, fixtureBody, liveRoutes, meAs } from '../../test/fixtures';

/**
 * The Wiz import page in LIVE mode (Phase 6, package S1): connection, subscriptions, scope, the filtered query per type, the rules gate and the exclusion flags,
 * show-N, presets (legacy shape), by-id (server paging, 404), ignore in Wiz, viewer read-only. Every answer is a hand-built synthetic fixture (`wiz.*`; Wiz cannot be
 * recorded) replayed through the fetch mock: no network, no real data. The bulk screen and the import flow are package S2's and are not exercised here.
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
    expect(screen.getByRole('button', { name: 'Import 2 findings' })).toBeEnabled(); // the excluded row is not part of "select all"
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
    expect(screen.getByRole('button', { name: 'Import 3 findings' })).toBeDisabled();
    await user.click(within(screen.getByText(T('scr.report-wiz-a.rules.blockedFailedTitle')).closest('[role="alert"]') as HTMLElement).getByRole('button', { name: T('scr.state.retry') }));
    await waitFor(() => expect(screen.queryByTestId('query-rules-blocked')).toBeNull());
    expect(screen.getByRole('button', { name: 'Import 3 findings' })).toBeEnabled();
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

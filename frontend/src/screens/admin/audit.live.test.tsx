import { act, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuditEventRaw, AuditLogResponse } from '../../api/types';
import { translate, type MessageKey, type Params } from '../../i18n';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { toast } from '../../kit/overlays';
import { initPrefs, usePrefs } from '../../lib/prefs';
import { routes } from '../../router';
import { installFetchMock, type FetchMock, type MockRoute, type RecordedCall } from '../../test/fetchMock';
import { fixtureBody, liveRoutes, meAs } from '../../test/fixtures';
import { USERS } from '../../mocks';
import { presetRange, utcToday } from './_parts/audit';

/*
 * The AUDIT LOG in LIVE mode (route /admin/audit-log, ADMIN only). The default answer is the RECORDED response
 * (`audit-log.json`: 5 of 17 events, `audit-log.bad-date.json`: the 400). For paging, filters and the CSV loop a tiny
 * in-test "server" applies the same rules as audit_service.list_events (exact match, inclusive UTC days, page_size 1..100,
 * newest first) over events cloned from the recorded ones.
 */

beforeAll(() => {
  configure({ asyncUtilTimeout: 8000 });
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => undefined;
  Element.prototype.releasePointerCapture ??= () => undefined;
  Element.prototype.scrollIntoView ??= () => undefined;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

const T = (key: MessageKey, params?: Params) => translate('en', key, params);
let api: FetchMock;

beforeEach(() => {
  localStorage.clear();
  act(() => {
    usePrefs.setState({ theme: 'studio', density: 'comfortable', lang: 'en' });
  });
  initPrefs();
});

afterEach(() => {
  api?.restore();
  resetDialogs();
  toast.dismiss();
  vi.restoreAllMocks();
});

const recorded = () => fixtureBody<AuditLogResponse>('audit-log');

/** `n` events cloned from the recorded ones, newest first (ids n..1, one minute apart, UTC). */
function makeEvents(n: number, patch: (e: AuditEventRaw, i: number) => Partial<AuditEventRaw> = () => ({})): AuditEventRaw[] {
  const base = recorded().items;
  return Array.from({ length: n }, (_, i) => {
    const e = { ...base[i % base.length]!, id: n - i, timestamp: new Date(Date.UTC(2026, 10, 29, 12, 0, 0) - i * 60_000).toISOString().replace('.000Z', '.000000Z') };
    return { ...e, ...patch(e, i) };
  });
}

const TEXT_FILTERS = ['actor', 'action', 'entity_type', 'entity_id', 'product_id', 'source_ip'] as const;
const clampInt = (v: string | null, d: number, lo: number, hi: number) => {
  const x = Number.parseInt(v ?? '', 10);
  return Number.isNaN(x) ? d : Math.max(lo, Math.min(hi, x));
};

/** What audit_service.list_events does, over a fixed event list. */
function serve(events: readonly AuditEventRaw[], onCall?: (q: URLSearchParams) => void): NonNullable<MockRoute['body']> {
  return (req: RecordedCall) => {
    const q = req.query;
    onCall?.(q);
    let rows = [...events];
    for (const key of TEXT_FILTERS) {
      const v = (q.get(key) ?? '').trim();
      if (v) rows = rows.filter((e) => e[key] === v);
    }
    const from = q.get('date_from');
    const to = q.get('date_to');
    if (from) rows = rows.filter((e) => (e.timestamp ?? '').slice(0, 10) >= from);
    if (to) rows = rows.filter((e) => (e.timestamp ?? '').slice(0, 10) <= to);
    const size = clampInt(q.get('page_size'), 25, 1, 100);
    const page = clampInt(q.get('page'), 1, 1, 1e9);
    return { items: rows.slice((page - 1) * size, page * size), page, page_size: size, total: rows.length } satisfies AuditLogResponse;
  };
}

const auditRoute = (events: readonly AuditEventRaw[], extra: Partial<MockRoute> = {}): MockRoute => ({ url: '/api/admin/audit-log', body: serve(events), ...extra });

function setup(extra: readonly MockRoute[] = [], path = '/admin/audit-log') {
  api = installFetchMock(liveRoutes({ extra }));
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const user = userEvent.setup();
  render(<RouterProvider router={router} />);
  return { router, user };
}

const auditCalls = () => api.callsTo('GET', '/api/admin/audit-log');
const lastQuery = () => Object.fromEntries(auditCalls().at(-1)!.query);
const table = () => screen.findByRole('table', { name: T('scr.admin-audit.caption') });
const rows = () => [...document.querySelectorAll('tbody tr[data-row-id]')] as HTMLElement[];
const applyFilters = (user: ReturnType<typeof userEvent.setup>) => user.click(screen.getByRole('button', { name: T('scr.admin-audit.filter.apply') }));
const exportButton = () => screen.getByRole('button', { name: /^Export CSV/ });

describe('audit log in live mode: data comes from /api/admin/audit-log', () => {
  it('shows the recorded page (not the mock fixtures), the server total, no demo chip; asks for page 1 of 25', async () => {
    setup();
    await table();
    expect(rows()).toHaveLength(5);
    expect(screen.getByText(T('scr.admin-audit.meta', { count: '17' }))).toBeInTheDocument();
    expect(screen.getByText(T('scr.admin-audit.action.system.backup'))).toBeInTheDocument();
    expect(screen.getByText(T('scr.admin-audit.action.user.role_change'))).toBeInTheDocument();
    expect(screen.queryByTestId('demo-data-chip')).toBeNull();
    expect(auditCalls()).toHaveLength(1);
    expect(lastQuery()).toEqual({ page: '1', page_size: '25' }); // no filter is sent when none is set
    expect(api.unmatched).toEqual([]);
    expect(exportButton()).toHaveTextContent('Export CSV (17)');
  });

  it('loading -> skeleton, then the table', async () => {
    setup([{ url: '/api/admin/audit-log', body: recorded(), delayMs: 60 }]);
    expect(await screen.findByTestId('state-loading')).toBeInTheDocument();
    expect(await table()).toBeInTheDocument();
  });

  it('an empty log: the empty state, no filter form', async () => {
    setup([{ url: '/api/admin/audit-log', body: { items: [], page: 1, page_size: 25, total: 0 } }]);
    expect(await screen.findByTestId('state-empty')).toBeInTheDocument();
    expect(screen.queryByRole('form', { name: T('scr.admin-audit.filters') })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Export CSV/ })?.hasAttribute('disabled')).toBe(true);
  });

  it('error -> banner with the message of the error KIND (never the server text); Retry recovers', async () => {
    setup([{ url: '/api/admin/audit-log', status: 500, body: { error: 'שגיאה בטעינת יומן הביקורת' }, times: 3 }]);
    const banner = await screen.findByTestId('state-error', undefined, { timeout: 8000 });
    expect(within(banner).getByText(T('scr.api.err.server'))).toBeInTheDocument();
    expect(banner).not.toHaveTextContent('שגיאה בטעינת');
    api.prepend({ url: '/api/admin/audit-log', body: recorded() });
    await userEvent.click(within(banner).getByRole('button', { name: T('scr.state.retry') }));
    expect(await table()).toBeInTheDocument();
  });

  it('?state= and ?role= of the review phase are ignored', async () => {
    setup([], '/admin/audit-log?state=error&role=viewer');
    expect(await table()).toBeInTheDocument();
  });
});

const PERSONA = { viewer: 'u-08', editor: 'u-02' } as const;

describe('roles: admin only (the route is require_role("admin"))', () => {
  for (const role of ['viewer', 'editor'] as const) {
    it(`${role}: the access-denied state with the REAL signed-in e-mail, and no request to the log`, async () => {
      setup([meAs(role)]);
      expect(await screen.findByText(T('scr.ga.denied.title'))).toBeInTheDocument();
      expect(screen.getAllByText(`${role}@example.com`).length).toBeGreaterThan(0);
      expect(screen.queryByText(USERS.find((u) => u.id === PERSONA[role])!.email)).toBeNull(); // not the fixture persona of the mock
      expect(screen.queryByRole('table')).toBeNull();
      expect(auditCalls()).toHaveLength(0);
    });
  }

  it('admin sees the table', async () => {
    setup([meAs('admin')]);
    expect(await table()).toBeInTheDocument();
  });

  it('while the session loads there is a skeleton, not a flash of "access denied" at an admin', async () => {
    setup([{ url: '/api/me', body: { oauth_enabled: true, authenticated: true, email: 'a@example.com', role: 'admin' }, delayMs: 100 }]);
    await screen.findByTestId('state-loading', undefined, { timeout: 4000 }).catch(() => undefined);
    expect(screen.queryByText(T('scr.ga.denied.title'))).toBeNull();
    expect(await table()).toBeInTheDocument();
    expect(screen.queryByText(T('scr.ga.denied.title'))).toBeNull();
  });

  it('a 403 from the server (role demoted since the page loaded): the forbidden message and the session is re-read', async () => {
    setup([meAs('admin'), { url: '/api/admin/audit-log', status: 403, body: { error: 'Forbidden' }, delayMs: 150 }]);
    const banner = await screen.findByTestId('state-error');
    expect(within(banner).getByText(T('scr.api.err.forbidden'))).toBeInTheDocument();
    await waitFor(() => expect(api.callsTo('GET', '/api/me').length).toBeGreaterThanOrEqual(2));
  });
});

describe('filters go to the server (exact match, applied on submit)', () => {
  it('each text filter becomes its own query parameter, trimmed; Reset clears them all', async () => {
    const { user } = setup([auditRoute(makeEvents(60))]);
    await table();
    await user.type(screen.getByRole('textbox', { name: /^Actor/ }), '  anonymous ');
    await user.type(screen.getByRole('combobox', { name: /^Action/ }), 'version.publish');
    await user.type(screen.getByRole('combobox', { name: /^Entity type/ }), 'version');
    await user.type(screen.getByRole('textbox', { name: /^Entity id/ }), '1.2');
    await user.type(screen.getByRole('textbox', { name: /^Product id/ }), 'product-f');
    await user.type(screen.getByRole('textbox', { name: /^Source IP/ }), '192.0.2.1');
    expect(auditCalls()).toHaveLength(1); // nothing is requested per keystroke
    await applyFilters(user);
    await waitFor(() => expect(auditCalls()).toHaveLength(2));
    expect(lastQuery()).toEqual({ actor: 'anonymous', action: 'version.publish', entity_type: 'version', entity_id: '1.2', product_id: 'product-f', source_ip: '192.0.2.1', page: '1', page_size: '25' });
    await user.click(screen.getByRole('button', { name: T('scr.admin-audit.filter.reset') }));
    // the unfiltered query is the first one again: react-query serves it from its cache (no new request needed)
    expect(await screen.findByText(T('scr.admin-audit.meta', { count: '60' }))).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: /^Action/ })).toHaveValue('');
    expect(screen.getByRole('textbox', { name: /^Actor/ })).toHaveValue('');
  });

  it('a filtered answer shows its own total; no match is the in-table "no results" (the form stays)', async () => {
    const { user } = setup([auditRoute(makeEvents(60))]);
    await table();
    await user.type(screen.getByRole('combobox', { name: /^Action/ }), 'version.publish');
    await applyFilters(user);
    const publishes = makeEvents(60).filter((e) => e.action === 'version.publish').length;
    expect(await screen.findByText(T('scr.admin-audit.meta.filtered', { count: String(publishes) }))).toBeInTheDocument();
    await user.clear(screen.getByRole('combobox', { name: /^Action/ }));
    await user.type(screen.getByRole('combobox', { name: /^Action/ }), 'version');
    await applyFilters(user);
    expect(await screen.findByText(T('scr.ga.noResults.title'))).toBeInTheDocument(); // exact match: "version" is no action key
    expect(screen.getByRole('textbox', { name: /^Actor/ })).toBeInTheDocument();
  });

  it('the period presets send date_from / date_to as UTC days (inclusive)', async () => {
    const { user } = setup([auditRoute(makeEvents(10))]);
    await table();
    await user.click(screen.getByRole('button', { name: T('scr.admin-audit.preset.7d') }));
    await applyFilters(user);
    await waitFor(() => expect(auditCalls()).toHaveLength(2));
    const today = utcToday();
    expect(lastQuery()).toMatchObject({ date_from: presetRange('7d', today).from, date_to: today });
    expect(presetRange('7d', today).from < today).toBe(true);
  });

  it('the server 400 for a date it cannot parse is shown as the localized message under the form, which stays usable', async () => {
    const bad = { url: /date_from=/, status: 400, body: fixtureBody<{ error: string }>('audit-log.bad-date') } satisfies MockRoute;
    const { user } = setup([bad, auditRoute(makeEvents(10))]);
    await table();
    await user.click(screen.getByRole('button', { name: T('scr.admin-audit.preset.30d') }));
    await applyFilters(user);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(T('scr.admin-audit.live.badDate'));
    expect(screen.queryByText(/must be YYYY-MM-DD/)).toBeNull(); // the server text is not shown
    expect(screen.queryByTestId('state-error')).toBeNull();
    expect(screen.getByRole('button', { name: T('scr.admin-audit.filter.reset') })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: T('scr.admin-audit.filter.reset') }));
    await table();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(rows()).toHaveLength(10);
  });

  it('a failure after the first load (500 on a new filter) keeps the form and shows the error where the table was; Retry recovers', async () => {
    const { user } = setup([{ url: /action=version\.publish/, status: 500, body: { error: 'x' }, times: 3 }, auditRoute(makeEvents(10))]);
    await table();
    await user.type(screen.getByRole('combobox', { name: /^Action/ }), 'version.publish');
    await applyFilters(user);
    expect(await screen.findByText(T('scr.api.err.server'), undefined, { timeout: 8000 })).toBeInTheDocument();
    expect(screen.queryByTestId('state-error')).toBeNull(); // not the full-width state: the form is still there
    expect(screen.getByRole('combobox', { name: /^Action/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: T('scr.state.retry') }));
    await table();
  });
});

describe('server paging', () => {
  it('next page asks for page=2 and keeps the previous rows (no skeleton flash) until it arrives', async () => {
    const events = makeEvents(230);
    const { user } = setup([auditRoute(events, { delayMs: 0 })]);
    await table();
    expect(rows()).toHaveLength(25);
    expect(screen.getByText(T('scr.admin-audit.meta', { count: '230' }))).toBeInTheDocument();
    const first = rows()[0]!.dataset.rowId;
    api.prepend({ url: '/api/admin/audit-log', body: serve(events), delayMs: 120 });
    await user.click(screen.getByRole('button', { name: T('kit.data.pagination.next') }));
    expect(screen.queryByTestId('state-loading')).toBeNull();
    expect(rows()[0]!.dataset.rowId).toBe(first); // still the previous page
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    await waitFor(() => expect(rows()[0]!.dataset.rowId).toBe(String(230 - 25)));
    expect(lastQuery()).toEqual({ page: '2', page_size: '25' });
    expect(document.querySelector('[aria-busy="true"]')).toBeNull();
  });

  it('the page size select sends page_size and returns to page 1', async () => {
    const { user } = setup([auditRoute(makeEvents(230))]);
    await table();
    await user.click(screen.getByRole('button', { name: T('kit.data.pagination.next') }));
    await waitFor(() => expect(lastQuery().page).toBe('2'));
    await user.click(screen.getByRole('combobox', { name: T('scr.admin-audit.pageSize') }));
    await user.click(await screen.findByRole('option', { name: T('scr.admin-audit.pageSizeOption', { count: '100' }) }));
    await waitFor(() => expect(rows()).toHaveLength(100));
    expect(lastQuery()).toEqual({ page: '1', page_size: '100' });
  });

  it('applying a filter returns to page 1', async () => {
    const { user } = setup([auditRoute(makeEvents(230))]);
    await table();
    await user.click(screen.getByRole('button', { name: T('kit.data.pagination.next') }));
    await waitFor(() => expect(lastQuery().page).toBe('2'));
    await user.type(screen.getByRole('textbox', { name: /^Actor/ }), 'anonymous');
    await applyFilters(user);
    await waitFor(() => expect(lastQuery()).toMatchObject({ actor: 'anonymous', page: '1' }));
  });
});

describe('row detail and unknown actions', () => {
  it('expands a row: raw action key, User-Agent, null IP, details as JSON', async () => {
    const { user } = setup();
    await table();
    const first = recorded().items[0]!;
    await user.click(screen.getByRole('button', { name: T('scr.admin-audit.expand', { id: String(first.id) }) }));
    const panel = document.querySelector(`#audit-details-${first.id}`) as HTMLElement;
    expect(within(panel).getByText(T('scr.admin-audit.details.actionKey'))).toBeInTheDocument();
    expect(within(panel).getByText(first.action)).toBeInTheDocument();
    expect(within(panel).getByText(first.user_agent as string)).toBeInTheDocument();
    expect(within(panel).getByText(T('scr.admin-audit.details.noIp'))).toBeInTheDocument(); // source_ip is null on the recorded system event
    expect(panel.querySelector('pre')?.textContent).toContain('"row_counts"');
  });

  it('an action and an entity type this client does not know render RAW; plain-text and null details stay readable', async () => {
    const events = makeEvents(3, (_e, i) =>
      i === 0
        ? { action: 'template.create', entity_type: 'template', entity_id: '4', details: 'plain text detail', source_ip: '10.0.0.9' }
        : i === 1
          ? { action: 'finding.delete', entity_type: 'finding', details: null }
          : {},
    );
    const { user } = setup([auditRoute(events)]);
    await table();
    const row = rows()[0]!;
    expect(within(row).getByText('template.create')).toBeInTheDocument(); // raw key, no label and no "undefined"
    expect(within(row).getByText('template')).toBeInTheDocument();
    expect(screen.queryByText('undefined')).toBeNull();
    await user.click(screen.getByRole('button', { name: T('scr.admin-audit.expand', { id: '3' }) }));
    const panel = document.querySelector('#audit-details-3') as HTMLElement;
    expect(panel.querySelector('pre')?.textContent).toBe('plain text detail');
    expect(within(panel).queryByText(T('scr.admin-audit.details.findingDeleteCaveat'))).toBeNull();
    await user.click(screen.getByRole('button', { name: T('scr.admin-audit.expand', { id: '2' }) }));
    const del = document.querySelector('#audit-details-2') as HTMLElement;
    expect(within(del).getByText(T('scr.admin-audit.details.none'))).toBeInTheDocument();
    expect(within(del).getByText(T('scr.admin-audit.details.findingDeleteCaveat'))).toBeInTheDocument();
  });
});

describe('CSV export pages through the API', () => {
  /** jsdom has no object URLs: capture what would be downloaded. */
  function captureDownload() {
    const blobs: Blob[] = [];
    URL.createObjectURL = vi.fn((b: Blob | MediaSource) => {
      blobs.push(b as Blob);
      return 'blob:test';
    });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    return blobs;
  }
  const textOf = (b: Blob) =>
    new Promise<string>((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.readAsText(b);
    });

  it('walks page 1..n with page_size=100 and the APPLIED filters, then downloads one CSV with every row', async () => {
    const blobs = captureDownload();
    const events = makeEvents(230, (_e, i) => ({ actor: i % 2 === 0 ? 'even@example.com' : 'odd@example.com' }));
    const { user } = setup([auditRoute(events)]);
    await table();
    await user.type(screen.getByRole('textbox', { name: /^Actor/ }), 'even@example.com');
    await applyFilters(user);
    await waitFor(() => expect(exportButton()).toHaveTextContent('Export CSV (115)'));
    const before = auditCalls().length;
    await user.click(exportButton());
    expect(await screen.findByText(T('scr.admin-audit.export.done', { count: '115', requests: '2' }))).toBeInTheDocument();
    const exportCalls = auditCalls().slice(before).map((c) => Object.fromEntries(c.query));
    expect(exportCalls).toEqual([
      { actor: 'even@example.com', page: '1', page_size: '100' },
      { actor: 'even@example.com', page: '2', page_size: '100' },
    ]);
    expect(blobs).toHaveLength(1);
    const csv = await textOf(blobs[0]!);
    expect(csv.split('\r\n')).toHaveLength(116); // header + 115 rows
    expect(csv).toContain('time,actor,action,entity_type,entity_id,product_id,source_ip,user_agent,details');
    expect(csv).not.toContain('odd@example.com');
  });

  it('shows progress, and Cancel stops the loop before the next request and creates no file', async () => {
    const blobs = captureDownload();
    const { user } = setup([auditRoute(makeEvents(450), { delayMs: 0 })]);
    await table();
    api.prepend({ url: '/api/admin/audit-log', body: serve(makeEvents(450)), delayMs: 400 });
    await user.click(exportButton());
    expect(await screen.findByText(/Exporting: \d+ of 450 rows/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: T('common.cancel') }));
    expect(await screen.findByText(T('scr.admin-audit.live.exportCancelled'))).toBeInTheDocument();
    const exportRequests = auditCalls().filter((c) => c.query.get('page_size') === '100');
    expect(exportRequests.length).toBeLessThan(5);
    expect(blobs).toHaveLength(0);
    expect(exportButton()).toBeEnabled(); // the button is back
  });

  it('a rate-limit answer in the middle of the loop stops it with the localized message and no file', async () => {
    const blobs = captureDownload();
    const events = makeEvents(450);
    const { user } = setup([{ url: /page=2&page_size=100|page_size=100&page=2/, status: 429, body: { error: 'rate' } }, auditRoute(events)]);
    await table();
    await user.click(exportButton());
    expect(await screen.findByText(T('scr.api.err.rateLimit'))).toBeInTheDocument();
    expect(blobs).toHaveLength(0);
  });

  it('a very large set asks first: Cancel makes no export request, Export gathers it', async () => {
    const blobs = captureDownload();
    const events = makeEvents(2100);
    const { user } = setup([auditRoute(events)]);
    await table();
    await user.click(exportButton());
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(T('scr.admin-audit.live.exportConfirm.title', { count: '2,100' }))).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: T('common.cancel') }));
    expect(auditCalls().filter((c) => c.query.get('page_size') === '100')).toHaveLength(0);
    await user.click(exportButton());
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.admin-audit.live.exportConfirm.confirm') }));
    expect(await screen.findByText(T('scr.admin-audit.export.done', { count: '2,100', requests: '21' }), undefined, { timeout: 8000 })).toBeInTheDocument();
    expect(blobs).toHaveLength(1);
  });

  it('a set above the hard cap says so in the confirmation (only the newest rows are exported)', async () => {
    setup([{ url: '/api/admin/audit-log', body: { items: makeEvents(25), page: 1, page_size: 25, total: 25_000 } }]);
    await table();
    await userEvent.click(exportButton());
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent('20,000');
    expect(dialog).toHaveTextContent(/newest/i);
  });
});

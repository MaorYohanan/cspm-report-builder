import { act, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PipelineRowRaw } from '../../api/types';
import { resetOverdueBaseline } from '../../app/overdueScans';
import { PIPELINE_POLL_MS } from '../../data';
import { translate, type MessageKey, type Params } from '../../i18n';
import { toast } from '../../kit/overlays';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { initPrefs, usePrefs } from '../../lib/prefs';
import { routes } from '../../router';
import { installFetchMock, type FetchMock, type MockRoute } from '../../test/fetchMock';
import { fixtureBody, liveRoutes, meAs } from '../../test/fixtures';
import { useProductsStore } from '../products/_parts/store';

/*
 * The OVERVIEW in LIVE mode (route `/`): the pipeline table, status KPIs, filters, role gating, the empty / loading / error states
 * and the BL-27 overdue toast, all from the RECORDED GET /api/pipeline (and the other recorded answers) replayed by the fetch mock.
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
  resetOverdueBaseline();
  act(() => {
    usePrefs.setState({ theme: 'studio', density: 'comfortable', lang: 'en' });
    useProductsStore.getState().reset();
  });
  initPrefs();
});

afterEach(() => {
  api?.restore();
  resetDialogs();
  toast.dismiss();
  vi.useRealTimers();
});

function setup(extra: readonly MockRoute[] = [], path = '/') {
  api = installFetchMock(liveRoutes({ extra }));
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const user = userEvent.setup();
  render(<RouterProvider router={router} />);
  return { router, user };
}

const table = () => screen.findByRole('table', { name: T('scr.overview.scans.title') });
const filterGroup = () => screen.findByRole('group', { name: T('scr.overview.scans.filterLabel') });
const rowNames = (t: HTMLElement) => within(t).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('link')[0]?.textContent ?? '');
const scanButton = (product: string) => screen.findByRole('button', { name: T('scr.overview.scans.scanAria', { product }) });

describe('overview in live mode: data comes from GET /api/pipeline', () => {
  it('lists the recorded products in the server order, links them to the LIVE product pages, no demo chip, no fixture panels', async () => {
    setup();
    const t = await table();
    // status first (overdue, upcoming, never scanned) then name: the order the API returns
    expect(rowNames(t)).toEqual(['Product A', 'Product B', 'Product C', 'Product D', 'Product E']);
    expect(within(t).getByRole('link', { name: 'Product A' })).toHaveAttribute('href', '/products/product-a/versions');
    expect(screen.queryByTestId('demo-data-chip')).toBeNull(); // wired
    // the mock-only panels (report in progress, severity KPIs, charts, activity feed) are not drawn from fixtures
    expect(screen.queryByText(T('scr.overview.activity.title'))).toBeNull();
    expect(screen.queryByText(T('scr.overview.continue.eyebrow'))).toBeNull();
    expect(screen.queryByText('payments-platform')).toBeNull();
    expect(api.callsTo('GET', '/api/pipeline')).toHaveLength(1);
    expect(api.unmatched).toEqual([]);
  });

  it('shows what the API knows: last PUBLISHED version, owner, risk of that version, "never scanned" without a published version', async () => {
    setup();
    const t = await table();
    const rowA = within(t).getByRole('link', { name: 'Product A' }).closest('tr') as HTMLElement;
    expect(within(rowA).getByText('v1.0')).toBeInTheDocument();
    expect(within(rowA).getByText('Owner A')).toBeInTheDocument();
    expect(within(rowA).getByText('28')).toBeInTheDocument();
    expect(within(rowA).getByText(T('scr.pipeline.status.overdue'))).toBeInTheDocument();
    const rowD = within(t).getByRole('link', { name: 'Product D' }).closest('tr') as HTMLElement;
    expect(within(rowD).getByText(T('scr.pipeline.status.noScans'))).toBeInTheDocument();
    expect(within(rowD).queryByText('v1.0')).toBeNull(); // Product D has only a DRAFT 1.0
    expect(within(rowD).queryByText('0')).toBeNull(); // no risk claimed
  });

  it('KPI strip + filter chips + sidebar badge all carry the server counts (2 overdue, 1 upcoming, 2 never scanned)', async () => {
    const { user } = setup();
    const kpis = await screen.findByTestId('pipeline-kpis');
    expect(within(kpis).getByText(T('scr.pipeline.status.overdue')).closest('div')?.parentElement).toHaveTextContent('2');
    const group = await filterGroup();
    const chip = (label: string) => within(group).getByRole('button', { name: new RegExp(label) });
    expect(chip(T('scr.overview.scans.filter.all'))).toHaveTextContent('5');
    expect(chip('Overdue')).toHaveTextContent('2');
    expect(chip('Upcoming')).toHaveTextContent('1');
    expect(chip('Never scanned')).toHaveTextContent('2');
    expect(await screen.findAllByText(T('scr.nav.badge.overdue', { count: '2' }))).not.toHaveLength(0);
    await user.click(chip('Never scanned'));
    expect(rowNames(await table())).toEqual(['Product D', 'Product E']);
    await user.click(chip('Overdue'));
    expect(rowNames(await table())).toEqual(['Product A', 'Product B']);
  });

  it('loading -> skeleton, then the table', async () => {
    setup([{ url: '/api/pipeline', body: fixtureBody('pipeline'), delayMs: 80 }]);
    expect(await screen.findByTestId('state-loading')).toBeInTheDocument();
    expect(await table()).toBeInTheDocument();
  });

  it('empty (no products): the onboarding empty state, with the create action for an editor', async () => {
    setup([{ url: '/api/pipeline', body: [] }]);
    expect(await screen.findByText(T('scr.overview.onboarding.title'))).toBeInTheDocument();
    expect(await screen.findByRole('link', { name: T('scr.overview.onboarding.cta') })).toHaveAttribute('href', '/products');
  });

  it('error -> banner with the message of the error KIND (never the server text); Retry refetches and recovers', async () => {
    setup([{ url: '/api/pipeline', status: 500, body: { error: 'Internal server error: secret detail' }, times: 3 }]);
    const banner = await screen.findByTestId('state-error', undefined, { timeout: 8000 });
    expect(within(banner).getByText(T('scr.api.err.server'))).toBeInTheDocument();
    expect(banner).not.toHaveTextContent('secret detail');
    api.prepend({ url: '/api/pipeline', body: fixtureBody('pipeline') });
    await userEvent.click(within(banner).getByRole('button', { name: T('scr.state.retry') }));
    expect(await table()).toBeInTheDocument();
  });

  it('?state= and ?role= of the review phase are ignored in live mode', async () => {
    setup([], '/?state=error&role=viewer');
    expect(await table()).toBeInTheDocument(); // not the error preview
    expect(await scanButton('Product A')).toBeEnabled(); // admin (OAuth off), not the viewer of the URL
  });
});

describe('role gating comes from the session', () => {
  it('viewer: the scan buttons are disabled and the table says it is view-only', async () => {
    setup([meAs('viewer')]);
    await table();
    await waitFor(async () => expect(await scanButton('Product A')).toBeDisabled());
    expect(screen.getByText(T('scr.overview.scans.viewerNote'))).toBeInTheDocument();
  });

  it('editor: the scan button opens the live scan dialog with ONLY the product\'s own subscriptions', async () => {
    const { user } = setup([meAs('editor')]);
    await table();
    await waitFor(async () => expect(await scanButton('Product A')).toBeEnabled());
    await user.click(await scanButton('Product A'));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getAllByRole('checkbox')).toHaveLength(2);
    expect(within(dialog).getByText('sub-001')).toBeInTheDocument();
    expect(within(dialog).getByText('sub-002')).toBeInTheDocument();
    expect(within(dialog).queryByText('sub-003')).toBeNull(); // Product B's
    expect(within(dialog).queryByText('acme-sandbox')).toBeNull(); // a mock fixture subscription
  });
});

describe('BL-27: the pipeline is re-read every 10 minutes and the toast comes ONLY when the overdue count goes up', () => {
  const withOverdue = (n: number): PipelineRowRaw[] => {
    const rows = fixtureBody<PipelineRowRaw[]>('pipeline').map((r) => ({ ...r }));
    // 2 overdue in the recording; a third one is Product C (upcoming) turning overdue
    if (n >= 3) rows.find((r) => r.id === 'product-c')!.status = 'overdue';
    return rows;
  };
  const text = '1 product became overdue for a scan';

  it('baseline = the first answer (silent); +1 -> toast; unchanged -> silent; decrease -> silent', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // answers in order: 2 overdue (baseline), 3 overdue, 3 overdue, then the recording again (2)
    api = installFetchMock(
      liveRoutes({
        extra: [
          { url: '/api/pipeline', body: fixtureBody('pipeline'), times: 1 },
          { url: '/api/pipeline', body: withOverdue(3), times: 2 },
        ],
      }),
    );
    const router = createMemoryRouter(routes, { initialEntries: ['/'] });
    render(<RouterProvider router={router} />);
    await table();
    expect(api.callsTo('GET', '/api/pipeline')).toHaveLength(1);
    expect(screen.queryByText(text)).toBeNull(); // the first answer is only the baseline

    await act(async () => void (await vi.advanceTimersByTimeAsync(PIPELINE_POLL_MS + 50)));
    await waitFor(() => expect(api.callsTo('GET', '/api/pipeline')).toHaveLength(2));
    expect(await screen.findByText(text)).toBeInTheDocument(); // 2 -> 3
    expect(await screen.findAllByText(T('scr.nav.badge.overdue', { count: '3' }))).not.toHaveLength(0); // the badge follows

    act(() => toast.dismiss());
    await act(async () => void (await vi.advanceTimersByTimeAsync(PIPELINE_POLL_MS + 50)));
    await waitFor(() => expect(api.callsTo('GET', '/api/pipeline')).toHaveLength(3));
    expect(screen.queryByText(text)).toBeNull(); // 3 -> 3: silent

    await act(async () => void (await vi.advanceTimersByTimeAsync(PIPELINE_POLL_MS + 50)));
    await waitFor(() => expect(api.callsTo('GET', '/api/pipeline')).toHaveLength(4));
    expect(screen.queryByText(text)).toBeNull(); // 3 -> 2: silent
    expect(await screen.findAllByText(T('scr.nav.badge.overdue', { count: '2' }))).not.toHaveLength(0);
  });

  it('the bell lists the overdue scans of the live pipeline and links to the product Scans tab', async () => {
    const { user, router } = setup();
    await table();
    const bell = await screen.findByRole('button', { name: new RegExp(T('app.notifications.title')) });
    await user.click(bell);
    const item = await screen.findByRole('button', { name: new RegExp('Scan overdue: Product A') });
    expect(screen.getByText(/Scan overdue: Product B/)).toBeInTheDocument();
    expect(screen.queryByText(/Scan overdue: Product C/)).toBeNull(); // upcoming
    await user.click(item);
    await waitFor(() => expect(router.state.location.pathname).toBe('/products/product-a/scans'));
  });
});

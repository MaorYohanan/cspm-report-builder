import { act, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { SCAN_POLL, useScanJobsStore } from '../../data';
import { translate, type MessageKey, type Params } from '../../i18n';
import { toast } from '../../kit/overlays';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { initPrefs, usePrefs } from '../../lib/prefs';
import { routes } from '../../router';
import { installFetchMock, type FetchMock, type MockRoute } from '../../test/fetchMock';
import { fixtureBody, liveRoutes, meAs } from '../../test/fixtures';
import { resetOverdueBaseline } from '../../app/overdueScans';
import { useProductsStore } from './_parts/store';

/*
 * The LIVE scan flow (Overview row button and the product Scans tab): POST start-scan, poll scan-status, the error branches,
 * "Close in background" with a toast at the end. Status answers are the RECORDED scan-status fixtures; the 202 body of start-scan
 * is NOT recorded (the recorder only issues GETs), so it is HAND-TYPED here from backend/routes/pipeline.py (`start_scan`:
 * `{"snapshot_id": <int>, "version": "<next major>", "status": "fetching"}`).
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
const defaults = { ...SCAN_POLL };

beforeEach(() => {
  localStorage.clear();
  resetOverdueBaseline();
  act(() => {
    usePrefs.setState({ theme: 'studio', density: 'comfortable', lang: 'en' });
    useProductsStore.getState().reset();
    useScanJobsStore.getState().clear();
  });
  initPrefs();
  SCAN_POLL.fastMs = 30; // real timers, short delays: the polling is exercised for real
  SCAN_POLL.midMs = 30;
});

afterEach(() => {
  api?.restore();
  resetDialogs();
  toast.dismiss();
  Object.assign(SCAN_POLL, defaults);
});

const START_202 = { snapshot_id: 31, version: '2.0', status: 'fetching' };
const startRoute = (over: Partial<MockRoute> = {}): MockRoute => ({ method: 'POST', url: '/api/pipeline/product-a/start-scan', status: 202, body: START_202, ...over });
/** Product D has only an open DRAFT 1.0 (the recorded summary says so); the versions list names it (the draft is read from the list since versions are numbered per environment). */
const productDVersions: MockRoute = { url: '/api/products/product-d/versions', body: [{ savedAt: '2026-07-09T05:57:30Z', status: 'draft', version: '1.0', environment: '', versionNotes: '', versionType: 'draft', reportVersion: '1.0', riskScore: 0 }] };
const statusUrl = /^\/api\/pipeline\/product-a\/scan-status\/31$/;
const fetching = (times?: number): MockRoute => ({ url: statusUrl, body: fixtureBody('scan-status.job-fetching'), ...(times ? { times } : {}) });
const done: MockRoute = { url: statusUrl, body: fixtureBody('scan-status.job-done') };

function setup(extra: readonly MockRoute[] = [], path = '/', role: 'viewer' | 'editor' = 'editor') {
  api = installFetchMock(liveRoutes({ extra: [meAs(role), ...extra] }));
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const user = userEvent.setup();
  render(<RouterProvider router={router} />);
  return { router, user };
}

async function openDialog(user: ReturnType<typeof userEvent.setup>, product = 'Product A') {
  const btn = await screen.findByRole('button', { name: T('scr.overview.scans.scanAria', { product }) });
  await waitFor(() => expect(btn).toBeEnabled());
  await user.click(btn);
  return screen.findByRole('dialog');
}
/** The footer's own Close (the dialog's X button has the same accessible name). */
const footerClose = (d: HTMLElement) => within(d).getAllByRole('button', { name: T('scr.product-scans.modal.close') }).find((b) => b.textContent === T('scr.product-scans.modal.close'))!;
const startBtn = (d: HTMLElement) => within(d).getByRole('button', { name: T('scr.product-scans.modal.start') });

describe('start -> poll -> result (Overview row button)', () => {
  it('POSTs the product\'s subscriptions, shows the aggregate progress, then the result with rules feedback, unmatched memory and the draft link', async () => {
    const { user, router } = setup([startRoute(), fetching(2), done]);
    const dialog = await openDialog(user);
    // the recorded products list says Product A has no draft: the plan is the next Major
    await within(dialog).findByText(T('scr.product-scans.modal.willCreate', { version: '2.0' }));
    await user.click(startBtn(dialog));

    const running = await within(dialog).findByTestId('scan-running');
    expect(api.callsTo('POST', '/api/pipeline/product-a/start-scan')[0]!.body).toEqual({ subscription_ids: ['sub-001', 'sub-002'] });
    expect(await within(running).findByText(T('scr.scans.live.progress', { done: '4', total: '12' }))).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: T('scr.product-scans.modal.closeBackground') })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /cancel scan/i })).toBeNull(); // there is no cancel

    const result = await within(dialog).findByTestId('scan-result');
    expect(result).toHaveAttribute('data-status', 'done');
    expect(within(result).getByText('7')).toBeInTheDocument(); // findings_count
    expect(within(result).getByText('3')).toBeInTheDocument(); // excluded_by_rules
    // unmatched memory returned by the scan: listed read-only
    const unmatched = within(result).getByTestId('unmatched-memory');
    expect(within(unmatched).getByText('Example finding 009')).toBeInTheDocument();
    expect(within(unmatched).getByText('sub-010')).toBeInTheDocument();
    expect(within(unmatched).queryByRole('button', { name: /remove/i })).toBeNull();
    // the draft opens on the product's LIVE Versions page
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-scans.modal.openDraft', { version: '2.0' }) }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/products/product-a/versions'));
    expect(router.state.location.search).toBe('?focus=2.0');
  });

  it('a finished scan creates a draft only: the pipeline status of the product does not move (no refetch of the pipeline, still overdue)', async () => {
    const { user } = setup([startRoute(), done]);
    const dialog = await openDialog(user);
    await user.click(startBtn(dialog));
    await within(dialog).findByTestId('scan-result');
    await user.click(footerClose(dialog));
    const table = await screen.findByRole('table', { name: T('scr.overview.scans.title') });
    const row = within(table).getByRole('link', { name: 'Product A' }).closest('tr') as HTMLElement;
    expect(within(row).getByText(T('scr.pipeline.status.overdue'))).toBeInTheDocument();
    expect(api.callsTo('GET', '/api/pipeline')).toHaveLength(1);
    // what a scan DOES change is stale: the registry and the versions list are refetched
    await waitFor(() => expect(api.callsTo('GET', '/api/products').length).toBeGreaterThanOrEqual(2));
  });

  it('a scan with excluded rules / skipped rules / rules that failed to load shows them (only what the API returned)', async () => {
    const body = { ...fixtureBody<Record<string, unknown>>('scan-status.job-done'), skipped_rules: ['rule-7', 12], rules_load_failed: true, unmatched_memory: [] };
    const { user } = setup([startRoute(), { url: statusUrl, body }]);
    const dialog = await openDialog(user);
    await user.click(startBtn(dialog));
    const result = await within(dialog).findByTestId('scan-result');
    expect(within(result).getByText(T('scr.product-scans.result.rulesLoadFailed'))).toBeInTheDocument();
    expect(within(result).getByText('rule-7')).toBeInTheDocument();
    expect(within(result).getByText('12')).toBeInTheDocument();
    expect(within(result).queryByTestId('unmatched-memory')).toBeNull(); // none returned: nothing claimed
  });

  it('an error status ends FAILED; the server text is never shown', async () => {
    const { user } = setup([startRoute(), { url: statusUrl, body: fixtureBody('scan-status.db-error') }]);
    const dialog = await openDialog(user);
    await user.click(startBtn(dialog));
    const result = await within(dialog).findByTestId('scan-result');
    expect(result).toHaveAttribute('data-status', 'failed');
    expect(within(result).getByText(T('scr.product-scans.result.failedBody'))).toBeInTheDocument();
    expect(dialog).not.toHaveTextContent('Wiz request failed');
  });

  it('"Job not found" (404) while polling ends the scan as FAILED instead of polling forever', async () => {
    const { user } = setup([startRoute(), { url: statusUrl, status: 404, body: fixtureBody('scan-status.unknown') }]);
    const dialog = await openDialog(user);
    await user.click(startBtn(dialog));
    expect(await within(dialog).findByTestId('scan-result')).toHaveAttribute('data-status', 'failed');
  });

  it('stops waiting after the polling cap and says so (the draft may still appear)', async () => {
    SCAN_POLL.capMs = 250;
    const { user } = setup([startRoute(), fetching()]);
    const dialog = await openDialog(user);
    await user.click(startBtn(dialog));
    const result = await within(dialog).findByTestId('scan-result');
    expect(result).toHaveAttribute('data-status', 'timeout');
    expect(within(result).getByText(T('scr.scans.live.timeoutTitle'))).toBeInTheDocument();
    const calls = api.callsTo('GET', '/api/pipeline/product-a/scan-status/31').length;
    await new Promise((r) => setTimeout(r, 150));
    expect(api.callsTo('GET', '/api/pipeline/product-a/scan-status/31').length).toBe(calls); // polling stopped
  });
});

describe('a scan covers one environment (item h)', () => {
  it('a product that runs in one of the four stages scans it by default: the POST names it and the draft is of that environment', async () => {
    const { user } = setup([{ method: 'POST', url: '/api/pipeline/product-e/start-scan', status: 202, body: { snapshot_id: 41, version: '1.0', environment: 'dev', status: 'fetching' } }]);
    const dialog = await openDialog(user, 'Product E');
    await within(dialog).findByText(T('scr.product-scans.modal.willCreate', { version: '1.0 (dev)' }));
    await user.click(startBtn(dialog));
    await within(dialog).findByTestId('scan-running');
    expect(api.callsTo('POST', '/api/pipeline/product-e/start-scan')[0]!.body).toMatchObject({ environment: 'dev' });
  });

  it('a product without a stage sends no environment (the old body)', async () => {
    const { user } = setup([startRoute(), fetching(2), done]);
    const dialog = await openDialog(user);
    await user.click(startBtn(dialog));
    await within(dialog).findByTestId('scan-running');
    expect(api.callsTo('POST', '/api/pipeline/product-a/start-scan')[0]!.body).not.toHaveProperty('environment');
  });
});

describe('the answers of start-scan that are not 202', () => {
  it('409 draft_exists: the "finish or delete the active draft" warning, the button stays off, the draft can be opened', async () => {
    const { user, router } = setup([startRoute({ status: 409, body: { error: 'draft_exists', message: 'טיוטה פעילה קיימת. השלם או מחק אותה לפני פתיחת סריקה חדשה.' } })]);
    const dialog = await openDialog(user);
    await user.click(startBtn(dialog));
    expect(await within(dialog).findByText(T('scr.product-scans.err.draftExists.body'))).toBeInTheDocument();
    expect(dialog).not.toHaveTextContent('טיוטה פעילה'); // the Hebrew server sentence is not shown
    expect(startBtn(dialog)).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: T('scr.scans.live.openVersions') }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/products/product-a/versions'));
  });

  it('a product that already has a draft is refused up front (no request) and links the draft', async () => {
    const { user, router } = setup([startRoute(), productDVersions]);
    const dialog = await openDialog(user, 'Product D'); // only a DRAFT 1.0 in the recording
    expect(await within(dialog).findByText(T('scr.product-scans.err.draftExists.body'))).toBeInTheDocument();
    expect(startBtn(dialog)).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-scans.modal.openDraft', { version: '1.0' }) }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/products/product-d/versions'));
    expect(router.state.location.search).toBe('?focus=1.0');
    expect(api.callsTo('POST', '/api/pipeline/product-d/start-scan')).toHaveLength(0);
  });

  it.each<[string, Partial<MockRoute>, MessageKey]>([
    ['501 (Wiz not configured)', { status: 501, body: { error: 'Wiz integration not configured' } }, 'scr.product-scans.err.notConfigured.body'],
    ['400 (not the product\'s subscriptions)', { status: 400, body: { error: "subscription_ids must be a subset of the product's configured subscriptions" } }, 'scr.product-scans.err.invalidSubs.body'],
    ['429 (rate limit)', { status: 429, body: { error: 'Rate limit exceeded' } }, 'scr.api.err.rateLimit'],
    ['network failure', { networkError: true }, 'scr.product-scans.err.network.body'],
    ['500', { status: 500, body: { error: 'boom' } }, 'scr.product-scans.err.generic.body'],
  ])('%s: its own message, the button is enabled again', async (_name, route, key) => {
    const { user } = setup([startRoute(route)]);
    const dialog = await openDialog(user);
    await user.click(startBtn(dialog));
    expect(await within(dialog).findByText(T(key))).toBeInTheDocument();
    expect(startBtn(dialog)).toBeEnabled();
    expect(useScanJobsStore.getState().jobs).toHaveLength(0); // no job was registered
  });

  it('no subscription ticked: the start button is disabled and nothing is sent', async () => {
    const { user } = setup([startRoute()]);
    const dialog = await openDialog(user);
    for (const box of within(dialog).getAllByRole('checkbox')) await user.click(box);
    expect(startBtn(dialog)).toBeDisabled();
    expect(api.callsTo('POST', '/api/pipeline/product-a/start-scan')).toHaveLength(0);
  });

  it('only the ticked subscriptions are sent', async () => {
    const { user } = setup([startRoute(), done]);
    const dialog = await openDialog(user);
    await user.click(within(dialog).getAllByRole('checkbox')[1]!);
    await user.click(startBtn(dialog));
    await within(dialog).findByTestId('scan-result');
    expect(api.callsTo('POST', '/api/pipeline/product-a/start-scan')[0]!.body).toEqual({ subscription_ids: ['sub-001'] });
  });
});

describe('"Close in background": polling goes on without the dialog and the end is announced by a toast', () => {
  it('closes with an info toast; the job keeps being polled; the end toasts with an "open draft" action; polling then stops', async () => {
    const { user, router } = setup([startRoute(), fetching(4), done]);
    const dialog = await openDialog(user);
    await user.click(startBtn(dialog));
    await within(dialog).findByTestId('scan-running');
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-scans.modal.closeBackground') }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText(T('scr.scans.live.toast.background', { name: '⁨Product A⁩' }))).toBeInTheDocument();

    const toastText = T('scr.scans.live.toast.done_other', { count: '7', name: '⁨Product A⁩', version: '2.0' });
    const end = await screen.findByText(toastText);
    expect(end).toBeInTheDocument();
    const after = api.callsTo('GET', '/api/pipeline/product-a/scan-status/31').length;
    expect(after).toBeGreaterThanOrEqual(5);
    await new Promise((r) => setTimeout(r, 120));
    expect(api.callsTo('GET', '/api/pipeline/product-a/scan-status/31').length).toBe(after); // done: no more polling

    await user.click(await screen.findByRole('button', { name: T('scr.product-scans.modal.openDraft', { version: '2.0' }) }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/products/product-a/versions'));
  });

  it('a scan that ends while its dialog is open does NOT also toast', async () => {
    const { user } = setup([startRoute(), done]);
    const dialog = await openDialog(user);
    await user.click(startBtn(dialog));
    await within(dialog).findByTestId('scan-result');
    expect(screen.queryByText(/finished: 7 findings/)).toBeNull();
  });
});

describe('product Scans tab in live mode', () => {
  const PATH = '/products/product-a/scans';

  it('shows the SERVER status and due date, the session history (empty until a scan starts here) and starts a scan', async () => {
    const { user } = setup([startRoute(), done], PATH);
    expect(await screen.findByText(T('scr.scans.live.history.emptyHint'))).toBeInTheDocument();
    expect(screen.queryByTestId('demo-data-chip')).toBeNull();
    expect(screen.getAllByText(T('scr.pipeline.status.overdue')).length).toBeGreaterThan(0);
    await user.click((await screen.findAllByRole('button', { name: T('scr.product-scans.start') }))[0]!);
    const dialog = await screen.findByRole('dialog');
    await user.click(startBtn(dialog));
    await within(dialog).findByTestId('scan-result');
    await user.click(footerClose(dialog));
    // the scan is in the history table of this tab, with its draft linked to the live Versions page
    const table = await screen.findByRole('table', { name: T('scr.product-scans.history.title') });
    expect(within(table).getByText('sub-001')).toBeInTheDocument();
    expect(within(table).getByRole('link', { name: 'v2.0' })).toHaveAttribute('href', '/products/product-a/versions?focus=2.0');
    // the row opens the result drawer
    await user.click(within(table).getByRole('button', { name: /Scan results from/ }));
    const drawer = await screen.findByRole('dialog');
    expect(await within(drawer).findByTestId('scan-result')).toHaveAttribute('data-status', 'done');
  });

  it('a viewer sees the due card but no start button', async () => {
    setup([], PATH, 'viewer');
    await screen.findByText(T('scr.scans.live.history.emptyHint'));
    await waitFor(() => expect(screen.queryByRole('button', { name: T('scr.product-scans.start') })).toBeNull());
  });

  it('an open draft is shown with its link (from the registry), and the dialog refuses a new scan', async () => {
    const { user } = setup([startRoute(), productDVersions], '/products/product-d/scans');
    expect(await screen.findByText(T('scr.product-scans.due.draftOpen', { version: '1.0' }))).toBeInTheDocument();
    await user.click((await screen.findAllByRole('button', { name: T('scr.product-scans.start') }))[0]!);
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText(T('scr.product-scans.err.draftExists.body'))).toBeInTheDocument();
    expect(startBtn(dialog)).toBeDisabled();
  });

  it('error -> banner with the message of the error kind, Retry recovers', async () => {
    setup([{ url: '/api/pipeline', status: 500, body: { error: 'x' }, times: 3 }], PATH);
    const banner = await screen.findByTestId('state-error', undefined, { timeout: 8000 });
    expect(within(banner).getByText(T('scr.api.err.server'))).toBeInTheDocument();
    api.prepend({ url: '/api/pipeline', body: fixtureBody('pipeline') });
    await userEvent.click(within(banner).getByRole('button', { name: T('scr.state.retry') }));
    expect(await screen.findByText(T('scr.scans.live.history.emptyHint'))).toBeInTheDocument();
  });
});

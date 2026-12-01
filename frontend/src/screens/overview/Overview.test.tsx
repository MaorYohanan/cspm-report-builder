import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { toast } from '../../kit/overlays';
import { PIPELINE, countByScanStatus } from '../../mocks';
import { useProductsStore } from '../products/_parts/store';
import { installDom, mountScreen } from '../report/_parts-import/testHarness';
import { OVERDUE_POLL_MS } from './_parts/useOverdueMonitor';

installDom();
beforeEach(() => act(() => useProductsStore.getState().reset()));
afterEach(() => {
  resetDialogs();
  toast.dismiss();
  vi.useRealTimers();
});

const PATH = '/mock/overview/dashboard';
const store = () => useProductsStore.getState();

describe('overview: smoke per state in both languages', () => {
  const cases = (['he', 'en'] as const).flatMap((lang) => (['default', 'empty', 'loading', 'error', 'readonly'] as const).map((state) => [lang, state] as const));
  it.each(cases)('%s / %s renders', async (lang, state) => {
    const { T } = mountScreen(`${PATH}?state=${state}`, lang);
    if (state === 'default' || state === 'readonly') expect(await screen.findByRole('heading', { name: T('scr.overview.scans.title') })).toBeInTheDocument();
    if (state === 'empty') expect(await screen.findByText(T('scr.overview.onboarding.title'))).toBeInTheDocument();
    if (state === 'loading') expect(await screen.findByTestId('state-loading')).toHaveAttribute('aria-busy', 'true');
    if (state === 'error') expect(await screen.findByTestId('state-error')).toBeInTheDocument();
  });
});

describe('overview: scans table', () => {
  it('shows filter counts that match the pipeline fixtures and the sidebar badge, in the legacy vocabulary (Upcoming, Never scanned)', async () => {
    const { user, T } = mountScreen(PATH, 'en');
    const counts = countByScanStatus(PIPELINE);
    const group = await screen.findByRole('group', { name: T('scr.overview.scans.filterLabel') });
    const chip = (label: string) => within(group).getByRole('button', { name: new RegExp(label) });
    expect(chip(T('scr.overview.scans.filter.all'))).toHaveTextContent(String(PIPELINE.length));
    expect(chip('Overdue')).toHaveTextContent(String(counts.overdue));
    expect(chip('Upcoming')).toHaveTextContent(String(counts.ok));
    expect(chip('Never scanned')).toHaveTextContent(String(counts.noScans));
    // the sidebar badge of "Products" carries the same overdue number
    expect(screen.getAllByText(T('scr.nav.badge.overdue', { count: String(counts.overdue) })).length).toBeGreaterThan(0);
    await user.click(chip('Overdue'));
    const table = screen.getByRole('table', { name: T('scr.overview.scans.title') });
    expect(within(table).getAllByRole('row')).toHaveLength(counts.overdue + 1);
  });

  it('lists the last published version next to the name, and last published and next due dates', async () => {
    const { T } = mountScreen(PATH, 'en');
    const table = await screen.findByRole('table', { name: T('scr.overview.scans.title') });
    expect(within(table).getByRole('columnheader', { name: 'Last published' })).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: 'Next due' })).toBeInTheDocument();
    const row = within(table).getByRole('link', { name: 'payments-platform' }).closest('tr') as HTMLElement;
    expect(within(row).getByText('v2.0')).toBeInTheDocument();
  });

  it('orders rows like the server: status first (overdue, due this month, upcoming, never scanned), then name', async () => {
    act(() => {
      store().addProduct({ name: 'aaa-new', owner: '', ownerEmail: 'a@b.c', env: 'prod', scanFrequency: 'quarterly', subscriptionIds: ['s'] });
    });
    const { T } = mountScreen(PATH, 'en');
    const table = await screen.findByRole('table', { name: T('scr.overview.scans.title') });
    const names = within(table)
      .getAllByRole('row')
      .slice(1)
      .map((r) => within(r).getAllByRole('link')[0]?.textContent ?? '');
    const status = (name: string) => (store().products.find((p) => p.name === name)?.scanStatus ?? '') as string;
    const order = ['overdue', 'dueThisMonth', 'ok', 'noScans'];
    const ranks = names.map((n) => order.indexOf(status(n)));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
    // never scanned (no PUBLISHED version: a new product, and internal-tools with only a draft) sorts after the upcoming ones, by name
    expect(names.slice(-2)).toEqual(['aaa-new', 'internal-tools']);
    // within one status: by name
    const okNames = names.filter((n) => status(n) === 'ok');
    expect(okNames).toEqual([...okNames].sort((a, b) => a.localeCompare(b)));
  });

  it('disables the scan buttons for viewers', async () => {
    mountScreen(`${PATH}?role=viewer`);
    const buttons = await screen.findAllByRole('button', { name: /הפעלת סריקה של/ });
    expect(buttons.length).toBeGreaterThan(0);
    for (const b of buttons) expect(b).toBeDisabled();
  });

  it('states the BL-27 behaviour: checked every 10 minutes, notified when a product becomes overdue', async () => {
    const { T } = mountScreen(PATH, 'en');
    expect(await screen.findByText(T('scr.pipeline.monitor.note'))).toBeInTheDocument();
  });
});

describe('overview: new-scan dialog (the shared one: Major draft, draft_exists, close in background)', () => {
  const start = async (product: string, user: ReturnType<typeof mountScreen>['user'], T: ReturnType<typeof mountScreen>['T']) => {
    await user.click(await screen.findByRole('button', { name: T('scr.overview.scans.scanAria', { product }) }));
    return screen.findByRole('dialog');
  };

  it('a clean scan ends DONE, creates only a Major draft and leaves the pipeline row as it is until publish', async () => {
    const { user, T, router } = mountScreen(PATH);
    const before = { ...store().products.find((p) => p.id === 'customer-portal')! };
    const dialog = await start('customer-portal', user, T);
    expect(within(dialog).getByText(T('scr.product-scans.modal.willCreate', { version: '2.0' }))).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-scans.modal.start') }));
    const result = await within(dialog).findByTestId('scan-result', {}, { timeout: 9000 });
    expect(result).toHaveAttribute('data-status', 'done');
    const after = store().products.find((p) => p.id === 'customer-portal')!;
    expect(after.scanStatus).toBe(before.scanStatus);
    expect(after.lastPublishedAt).toBe(before.lastPublishedAt);
    expect(after.lastPublishedVersion).toBe('1.4');
    await user.click(within(dialog).getByRole('button', { name: new RegExp(T('scr.product-scans.modal.openDraft', { version: '2.0' })) }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/mock/products/versions'));
    expect(router.state.location.search).toContain('product=customer-portal');
    expect(router.state.location.search).toContain('focus=2.0');
  }, 20000);

  it('a scan with failed query types ends PARTIAL (never done); the table counts do not change', async () => {
    const { user, T } = mountScreen(PATH, 'en');
    const counts = countByScanStatus(PIPELINE);
    const dialog = await start('mobile-api', user, T);
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-scans.modal.start') }));
    const result = await within(dialog).findByTestId('scan-result', {}, { timeout: 9000 });
    expect(result).toHaveAttribute('data-status', 'partial');
    expect(within(result).getByText(/429/)).toBeInTheDocument();
    expect(within(result).queryByText(T('scr.product-scans.result.doneTitle'))).toBeNull();
    await user.keyboard('{Escape}');
    const group = await screen.findByRole('group', { name: T('scr.overview.scans.filterLabel') });
    expect(within(group).getByRole('button', { name: /Overdue/ })).toHaveTextContent(String(counts.overdue));
    expect(within(group).getByRole('button', { name: /Due this month/ })).toHaveTextContent(String(counts.dueThisMonth));
  }, 20000);

  it('offers only the product\'s own subscriptions and refuses with draft_exists while a draft is open', async () => {
    const { user, T } = mountScreen(PATH);
    const dialog = await start('payments-platform', user, T);
    expect(within(dialog).getByText(T('scr.product-scans.err.draftExists.body'))).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: T('scr.product-scans.modal.start') })).toBeDisabled();
    expect(within(dialog).getAllByRole('checkbox')).toHaveLength(store().products.find((p) => p.id === 'payments-platform')!.subscriptionIds.length);
    expect(within(dialog).queryByText('acme-sandbox')).toBeNull();
  });

  it('shows the 501 error (Wiz not configured) and re-enables the button', async () => {
    const { user, T } = mountScreen(`${PATH}?scanError=501`);
    const dialog = await start('customer-portal', user, T);
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-scans.modal.start') }));
    expect(await within(dialog).findByText(T('scr.product-scans.err.notConfigured.body'))).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: T('scr.product-scans.modal.start') })).toBeEnabled();
  });

  it('a failed scan (expired credentials) fails explicitly and leaves an empty draft to delete', async () => {
    const { user, T } = mountScreen(PATH, 'en');
    const dialog = await start('legacy-billing', user, T);
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-scans.modal.start') }));
    const result = await within(dialog).findByTestId('scan-result', {}, { timeout: 9000 });
    expect(result).toHaveAttribute('data-status', 'failed');
    expect(within(result).getByText(T('scr.product-scans.result.failedBody'))).toBeInTheDocument();
  }, 20000);

  it('"Close in background" closes the dialog with a toast; there is no cancel, and the scan keeps running', async () => {
    const { user, T } = mountScreen(PATH);
    const dialog = await start('customer-portal', user, T);
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-scans.modal.start') }));
    await within(dialog).findByTestId('scan-running');
    expect(within(dialog).getAllByRole('progressbar').length).toBeGreaterThan(5);
    expect(within(dialog).queryByRole('button', { name: /ביטול הסריקה/ })).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-scans.modal.closeBackground') }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(store().scans[0]?.status).toBe('running');
    expect(await screen.findByText(T('scr.product-scans.toast.background', { name: '⁨customer-portal⁩' }))).toBeInTheDocument();
  });
});

describe('overview: BL-27 overdue monitoring', () => {
  it('polls every 10 minutes and toasts ONLY when the overdue count went up', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { T } = mountScreen(PATH, 'en', (ms) => vi.advanceTimersByTime(ms));
    await screen.findByRole('heading', { name: T('scr.overview.scans.title') });
    const text = '1 product became overdue for a scan';
    // nothing changed: silent
    await act(async () => void vi.advanceTimersByTime(OVERDUE_POLL_MS));
    expect(screen.queryByText(text)).toBeNull();
    // a product becomes overdue: toast at the next poll
    act(() => {
      useProductsStore.setState({ products: store().products.map((p) => (p.id === 'data-lake' ? { ...p, lastPublishedAt: '2025-01-01' } : p)) });
    });
    expect(screen.queryByText(text)).toBeNull(); // not before the poll
    await act(async () => void vi.advanceTimersByTime(OVERDUE_POLL_MS));
    expect(await screen.findByText(text)).toBeInTheDocument();
    // same count at the next poll: no second toast
    act(() => toast.dismiss());
    await act(async () => void vi.advanceTimersByTime(OVERDUE_POLL_MS));
    expect(screen.queryByText(text)).toBeNull();
    // a decrease is silent too
    act(() => {
      useProductsStore.setState({ products: store().products.map((p) => (p.id === 'data-lake' ? { ...p, lastPublishedAt: '2026-11-24' } : p)) });
    });
    await act(async () => void vi.advanceTimersByTime(OVERDUE_POLL_MS));
    expect(screen.queryByText(text)).toBeNull();
  });
});

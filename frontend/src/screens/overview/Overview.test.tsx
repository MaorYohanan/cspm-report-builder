import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { toast } from '../../kit/overlays';
import { PIPELINE, countByScanStatus } from '../../mocks';
import { installDom, mountScreen } from '../report/_parts-import/testHarness';

installDom();
afterEach(() => {
  resetDialogs();
  toast.dismiss();
  vi.useRealTimers();
});

const PATH = '/mock/overview/dashboard';

/** Advances fake time in small steps, one React commit per step (the progress tickers read state through refs). */
async function stepTime(ms: number): Promise<void> {
  for (let t = 0; t < ms; t += 200) await act(async () => void vi.advanceTimersByTime(200));
}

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
  it('shows filter counts that match the pipeline fixtures and the sidebar badge', async () => {
    const { user, T } = mountScreen(PATH);
    const counts = countByScanStatus(PIPELINE);
    const group = await screen.findByRole('group', { name: T('scr.overview.scans.filterLabel') });
    const chip = (label: string) => within(group).getByRole('button', { name: new RegExp(label) });
    expect(chip(T('scr.overview.scans.filter.all'))).toHaveTextContent(String(PIPELINE.length));
    expect(chip(T('scr.overview.scans.filter.overdue'))).toHaveTextContent(String(counts.overdue));
    expect(chip(T('scr.overview.scans.filter.noScans'))).toHaveTextContent(String(counts.noScans));
    // the sidebar badge of "Products" carries the same overdue number
    expect(screen.getAllByText(T('scr.nav.badge.overdue', { count: String(counts.overdue) })).length).toBeGreaterThan(0);
    await user.click(chip(T('scr.overview.scans.filter.overdue')));
    const table = screen.getByRole('table', { name: T('scr.overview.scans.title') });
    expect(within(table).getAllByRole('row')).toHaveLength(counts.overdue + 1);
  });

  it('disables the scan buttons for viewers', async () => {
    mountScreen(`${PATH}?role=viewer`);
    const buttons = await screen.findAllByRole('button', { name: /הפעלת סריקה של/ });
    expect(buttons.length).toBeGreaterThan(0);
    for (const b of buttons) expect(b).toBeDisabled();
  });
});

describe('overview: new-scan modal', () => {
  const runScan = async (product: string, advance: (ms: number) => Promise<void>, user: ReturnType<typeof mountScreen>['user'], T: ReturnType<typeof mountScreen>['T']) => {
    await user.click(await screen.findByRole('button', { name: T('scr.overview.scans.scanAria', { product }) }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: T('scr.overview.scan.start') }));
    await advance(14000);
    return dialog;
  };

  it('a scan with failed query types ends PARTIAL (never done) and the draft can be opened', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const advance = stepTime;
    const { user, T, router } = mountScreen(PATH, 'he', (ms) => vi.advanceTimersByTime(ms));
    const dialog = await runScan('payments-platform', advance, user, T);
    const result = await within(dialog).findByTestId('scan-result');
    expect(result).toHaveAttribute('data-outcome', 'partial');
    expect(within(result).getByText(T('scr.overview.scan.partial.title'))).toBeInTheDocument();
    expect(within(result).queryByText(T('scr.overview.scan.done.title'))).toBeNull();
    // excluded-by-rules and skipped rules are surfaced
    expect(within(result).getByText(T('scr.overview.scan.stat.excluded'))).toBeInTheDocument();
    expect(within(result).getByText(T('scr.overview.scan.skippedRules', { count: '2' }))).toBeInTheDocument();
    // failed query types are named with their error
    expect(within(result).getByText(/429/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: T('scr.overview.scan.openDraft', { version: '2.1' }) }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/mock/report/findings'));
  });

  it('retrying only the failed types turns a partial scan into a clean one', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const advance = stepTime;
    const { user, T } = mountScreen(PATH, 'he', (ms) => vi.advanceTimersByTime(ms));
    const dialog = await runScan('payments-platform', advance, user, T);
    await within(dialog).findByTestId('scan-result');
    await user.click(within(dialog).getByRole('button', { name: T('scr.overview.scan.retryFailed', { count: '2' }) }));
    await advance(4000);
    expect(await within(dialog).findByText(T('scr.overview.scan.done.title'))).toBeInTheDocument();
  });

  it('an expired-credentials scan fails with an explicit error and no draft button', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const advance = stepTime;
    const { user, T } = mountScreen(PATH, 'en', (ms) => vi.advanceTimersByTime(ms));
    const dialog = await runScan('legacy-billing', advance, user, T);
    const result = await within(dialog).findByTestId('scan-result');
    expect(result).toHaveAttribute('data-outcome', 'failed');
    expect(within(dialog).queryByRole('button', { name: /Open draft/ })).toBeNull();
    expect(within(dialog).getByRole('button', { name: T('scr.overview.scan.retry') })).toBeInTheDocument();
  });

  it('shows live progress per query type while running', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const advance = stepTime;
    const { user, T } = mountScreen(PATH, 'he', (ms) => vi.advanceTimersByTime(ms));
    await user.click(await screen.findByRole('button', { name: T('scr.overview.scans.scanAria', { product: 'customer-portal' }) }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: T('scr.overview.scan.start') }));
    await advance(800);
    const running = await within(dialog).findByTestId('scan-running');
    expect(within(running).getAllByRole('progressbar').length).toBeGreaterThan(5);
    expect(within(running).getByRole('status')).toBeInTheDocument();
  });
});

import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { messages, type MessageKey } from '../../../i18n';
import { initPrefs, usePrefs, type Lang } from '../../../lib/prefs';
import { liveReportPorts } from '../../../data/report/ports';
import { FINDINGS } from '../../../mocks';
import { installFetchMock, type FetchMock } from '../../../test/fetchMock';
import { replay } from '../../../test/fixtures';
import { DuplicatesDialog, type DetectFn } from './DuplicatesDialog';
import { toWork, type WorkFinding } from './model';

const T = (key: MessageKey, params: Record<string, string | number> = {}, lang: Lang = 'he') => messages[lang][key].replace(/\{(\w+)\}/g, (_m, k: string) => String(params[k] ?? `{${k}}`));

beforeEach(() => {
  act(() => usePrefs.setState({ theme: 'studio', density: 'comfortable', lang: 'he' }));
  initPrefs();
});

const wf = (id: string, title: string, extra: Partial<WorkFinding> = {}): WorkFinding => ({ ...toWork(FINDINGS[0]!), id, title, ...extra });
/** The four findings of the recorded pairs (`dupes.pairs`): CSPM-001 / 002 and CSPM-003 / 004, titles as the saved snapshot has them. */
const reportFor = (titles: Record<string, string>): WorkFinding[] => Object.entries(titles).map(([id, title]) => wf(id, title));
const PAIRS_REPORT = { 'CSPM-001': 'Example finding 010', 'CSPM-002': 'Example finding 020', 'CSPM-003': 'Example finding 011', 'CSPM-004': 'Example finding 021' };

let api: FetchMock;
afterEach(() => api?.restore());

/** The LIVE port over the recorded answers: the dialog gets exactly what the real route sends. */
const livePort =
  (productId: string): DetectFn =>
  (opts) =>
    liveReportPorts.duplicates.detect(productId, opts);

const DETECT_PATH = /\/api\/products\/[^/]+\/findings\/detect-duplicates/;
const mockApi = (...routes: Parameters<typeof replay>[]) => (api = installFetchMock(routes.map(([name, o]) => replay(name, { url: DETECT_PATH, ...o }))));

function open(props: Partial<Parameters<typeof DuplicatesDialog>[0]> & { detect: DetectFn }) {
  const onKeep = vi.fn();
  const onClose = vi.fn();
  const onResult = vi.fn();
  const user = userEvent.setup();
  render(<DuplicatesDialog findings={reportFor(PAIRS_REPORT)} onKeep={onKeep} onClose={onClose} onResult={onResult} {...props} />);
  return { user, onKeep, onClose, onResult };
}
const dialog = () => screen.findByRole('dialog', { name: T('scr.report-findings.dup.dialogTitle') });

describe('DuplicatesDialog: the recorded answers of detect-duplicates', () => {
  it('loads, notes that only the SAVED version is checked and walks the pairs: Keep A removes B, Keep B removes A, Skip leaves both', async () => {
    mockApi(['dupes.pairs', {}]);
    const { user, onKeep, onResult } = open({ detect: livePort('product-s') });
    expect(await screen.findByTestId('dup-loading')).toBeInTheDocument();
    const d = await dialog();
    expect(await within(d).findByTestId('dup-saved-only')).toHaveTextContent(T('scr.report-findings.dup.savedOnly'));
    expect(onResult).toHaveBeenCalledTimes(1);
    expect(onResult.mock.calls[0]![0]).toHaveLength(2);
    expect(within(d).getByText(T('scr.report-findings.dup.progress', { current: '1', total: '2' }))).toBeInTheDocument();
    expect(within(d).getByText(T('scr.report-findings.dup.similarity', { pct: '93%' }))).toBeInTheDocument();
    expect(within(d).getAllByText('Example finding 010').length).toBeGreaterThan(0);

    await user.click(within(d).getByRole('button', { name: T('scr.report-findings.dup.keepA') }));
    expect(onKeep).toHaveBeenLastCalledWith('CSPM-001', 'CSPM-002');
    expect(within(d).getByText(T('scr.report-findings.dup.progress', { current: '2', total: '2' }))).toBeInTheDocument();

    await user.click(within(d).getByRole('button', { name: T('scr.report-findings.dup.keepB') }));
    expect(onKeep).toHaveBeenLastCalledWith('CSPM-004', 'CSPM-003');
    expect(within(d).getByText(T('scr.report-findings.dup.none'))).toBeInTheDocument();
    expect(onKeep).toHaveBeenCalledTimes(2);
  });

  it('Skip moves on without removing anything', async () => {
    mockApi(['dupes.pairs', {}]);
    const { user, onKeep } = open({ detect: livePort('product-s') });
    const d = await dialog();
    await user.click(await within(d).findByRole('button', { name: T('scr.report-findings.dup.skip') }));
    await user.click(within(d).getByRole('button', { name: T('scr.report-findings.dup.skip') }));
    expect(within(d).getByText(T('scr.report-findings.dup.none'))).toBeInTheDocument();
    expect(onKeep).not.toHaveBeenCalled();
  });

  it('no saved version: the server answers "No snapshot found" and the dialog says what is needed', async () => {
    mockApi(['dupes.no-snapshot', {}]);
    open({ detect: livePort('product-e') });
    const d = await dialog();
    expect(await within(d).findByText(T('scr.report-live-f.dup.empty.title'))).toBeInTheDocument();
    expect(within(d).getByText(T('scr.report-findings.menu.duplicatesBlocked.noSnapshot'))).toBeInTheDocument();
    expect(within(d).queryByTestId('dup-warnings')).toBeNull(); // the two "nothing to analyse" sentences are not repeated as warnings
  });

  it('fewer than two findings in the saved version says so', async () => {
    mockApi(['dupes.too-few', {}]);
    open({ detect: livePort('product-q') });
    const d = await dialog();
    expect(await within(d).findByText(T('scr.report-findings.menu.duplicatesBlocked.tooFew'))).toBeInTheDocument();
  });

  it('no pairs at all: "no duplicates found" with the 85% similarity note', async () => {
    api = installFetchMock([{ url: DETECT_PATH, body: { pairs: [], warnings: [] } }]);
    const { onResult } = open({ detect: livePort('product-s') });
    const d = await dialog();
    expect(await within(d).findByText(T('scr.report-live-f.dup.empty.title'))).toBeInTheDocument();
    expect(within(d).getByText(/85%/)).toBeInTheDocument();
    expect(onResult).toHaveBeenCalledWith([]);
  });

  it('a large product asks first (counts per category, the 150 limit), then repeats the call with ?confirmed=true and lists the warnings', async () => {
    api = installFetchMock([replay('dupes.pairs.confirmed', { url: /detect-duplicates\?confirmed=true$/ }), replay('dupes.requires-confirmation', { url: /detect-duplicates$/ })]);
    const { user } = open({ detect: livePort('product-r'), findings: reportFor({ 'CSPM-001': 'Example finding 022', 'CSPM-002': 'Example finding 023' }) });
    const confirm = await screen.findByTestId('dup-confirm');
    expect(confirm).toHaveTextContent('CSPM');
    expect(confirm).toHaveTextContent(T('scr.report-findings.dup.large.count', { count: '151' }));
    expect(confirm).toHaveTextContent(T('scr.report-live-f.dup.large.limit'));
    expect(api.calls).toHaveLength(1);
    expect(api.calls[0]!.query.get('confirmed')).toBeNull();

    await user.click(within(confirm).getByRole('button', { name: T('scr.report-findings.dup.large.continue') }));
    const warnings = await screen.findByTestId('dup-warnings');
    expect(warnings).toHaveTextContent('Analysis limited to first 150 findings in CSPM (151 total)');
    expect(api.calls).toHaveLength(2);
    expect(api.calls[1]!.query.get('confirmed')).toBe('true');
    expect(screen.getByRole('button', { name: T('scr.report-findings.dup.keepA') })).toBeEnabled();
  });

  it('cancelling the confirmation closes the dialog and never runs the analysis', async () => {
    api = installFetchMock([replay('dupes.requires-confirmation', { url: DETECT_PATH })]);
    const { user, onClose } = open({ detect: livePort('product-r') });
    const confirm = await screen.findByTestId('dup-confirm');
    await user.click(within(confirm).getByRole('button', { name: T('common.cancel') }));
    expect(onClose).toHaveBeenCalled();
    expect(api.calls).toHaveLength(1);
  });

  it('501 (no AI key): its own copy and no pointless retry button', async () => {
    mockApi(['dupes.501-no-key', {}]);
    open({ detect: livePort('product-s') });
    const err = await screen.findByTestId('dup-error');
    expect(err).toHaveTextContent(T('scr.report-live-f.dup.error.notConfigured'));
    expect(within(err).queryByRole('button', { name: T('scr.state.retry') })).toBeNull();
    expect(within(err).getByRole('button', { name: T('common.close') })).toBeInTheDocument();
  });

  it('502 (service error): its own copy and Retry runs the request again', async () => {
    mockApi(['dupes.502-service-error', { times: 1 }], ['dupes.pairs', {}]);
    const { user } = open({ detect: livePort('product-s') });
    const err = await screen.findByTestId('dup-error');
    expect(err).toHaveTextContent(T('scr.report-live-f.dup.error.upstream'));
    await user.click(within(err).getByRole('button', { name: T('scr.state.retry') }));
    expect(await screen.findByTestId('dup-saved-only')).toBeInTheDocument();
    expect(api.calls).toHaveLength(2);
  });

  it.each([
    ['400 (the server rejected the request)', { status: 400, body: { error: 'bad' } }, 'scr.report-live-f.dup.error.invalid'],
    ['404 (unknown product)', { status: 404, body: { error: 'Product not found' } }, 'scr.report-live-f.dup.error.notFound'],
    ['403 (role)', { status: 403, body: { error: 'Forbidden' } }, 'scr.report-live-f.dup.error.forbidden'],
    ['429 (rate limit)', { status: 429, body: { error: 'slow down' } }, 'scr.report-live-f.dup.error.rateLimit'],
    ['no connection', { networkError: true }, 'scr.report-live-f.dup.error.network'],
    ['any other status', { status: 418, body: { error: 'teapot' } }, 'scr.report-findings.dup.error.body'],
  ] as const)('%s has its own copy', async (_name, route, key) => {
    api = installFetchMock([{ url: DETECT_PATH, ...route }]);
    open({ detect: livePort('x') });
    expect(await screen.findByTestId('dup-error')).toHaveTextContent(T(key as MessageKey));
  });
});

describe('DuplicatesDialog: stale pairs and roles', () => {
  it('a pair whose finding was RETITLED or RENUMBERED since the saved version is stale: shown from the saved data, can only be skipped', async () => {
    mockApi(['dupes.pairs', {}]);
    // CSPM-002 now holds a different finding (same id, other title); CSPM-003 / 004 are untouched.
    const { user, onKeep } = open({ detect: livePort('product-s'), findings: reportFor({ ...PAIRS_REPORT, 'CSPM-002': 'A completely different finding' }) });
    const d = await dialog();
    expect(await within(d).findByTestId('dup-stale')).toHaveTextContent(T('scr.report-live-f.dup.stale.title'));
    expect(within(d).getByTestId('dup-stale-badge')).toBeInTheDocument();
    expect(within(d).getAllByText('Example finding 020').length).toBeGreaterThan(0); // the SAVED title is what is shown
    expect(within(d).queryByRole('button', { name: T('scr.report-findings.dup.keepA') })).toBeNull();
    expect(within(d).queryByRole('button', { name: T('scr.report-findings.dup.keepB') })).toBeNull();
    await user.click(within(d).getByRole('button', { name: T('scr.report-findings.dup.skip') }));
    // the second pair is still live
    expect(within(d).queryByTestId('dup-stale')).toBeNull();
    await user.click(within(d).getByRole('button', { name: T('scr.report-findings.dup.keepA') }));
    expect(onKeep).toHaveBeenCalledExactlyOnceWith('CSPM-003', 'CSPM-004');
  });

  it('a pair with a finding that was deleted from the report is stale too', async () => {
    mockApi(['dupes.pairs', {}]);
    const { 'CSPM-001': _gone, ...rest } = PAIRS_REPORT;
    void _gone;
    open({ detect: livePort('product-s'), findings: reportFor(rest) });
    expect(await screen.findByTestId('dup-stale')).toBeInTheDocument();
  });

  it('after Keep removed a finding from the report, a later pair that mentions it turns stale (no deleting twice)', async () => {
    const pairs = {
      pairs: [
        { findingA: { id: 'A-1', title: 'T1' }, findingB: { id: 'A-2', title: 'T2' }, similarity: 0.9 },
        { findingA: { id: 'A-2', title: 'T2' }, findingB: { id: 'A-3', title: 'T3' }, similarity: 0.88 },
      ],
      warnings: [],
    };
    api = installFetchMock([{ url: DETECT_PATH, body: pairs }]);
    const detect = livePort('p');
    const items = reportFor({ 'A-1': 'T1', 'A-2': 'T2', 'A-3': 'T3' });
    const onKeep = vi.fn();
    const user = userEvent.setup();
    const { rerender } = render(<DuplicatesDialog findings={items} detect={detect} onKeep={onKeep} onClose={() => undefined} />);
    const d = await dialog();
    await user.click(await within(d).findByRole('button', { name: T('scr.report-findings.dup.keepA') }));
    expect(onKeep).toHaveBeenCalledWith('A-1', 'A-2');
    rerender(<DuplicatesDialog findings={items.filter((f) => f.id !== 'A-2')} detect={detect} onKeep={onKeep} onClose={() => undefined} />);
    expect(await within(d).findByTestId('dup-stale')).toBeInTheDocument();
    expect(within(d).queryByRole('button', { name: T('scr.report-findings.dup.keepB') })).toBeNull();
  });

  it('a viewer reads the pair but cannot merge (Keep disabled, explanation shown); Skip still works', async () => {
    mockApi(['dupes.pairs', {}]);
    const { user, onKeep } = open({ detect: livePort('product-s'), canMerge: false });
    const d = await dialog();
    expect(await within(d).findByTestId('dup-readonly')).toHaveTextContent(T('scr.report-live-f.dup.readOnly'));
    const keepA = within(d).getByRole('button', { name: T('scr.report-findings.dup.keepA') });
    expect(keepA).toBeDisabled();
    expect(within(d).getByRole('button', { name: T('scr.report-findings.dup.keepB') })).toBeDisabled();
    await user.click(keepA);
    expect(onKeep).not.toHaveBeenCalled();
    await user.click(within(d).getByRole('button', { name: T('scr.report-findings.dup.skip') }));
    expect(within(d).getByText(T('scr.report-findings.dup.progress', { current: '2', total: '2' }))).toBeInTheDocument();
  });

  it('closing the dialog aborts the request in flight', async () => {
    let signal: AbortSignal | undefined;
    const detect: DetectFn = (opts) => {
      signal = opts.signal;
      return new Promise(() => undefined);
    };
    const { unmount } = render(<DuplicatesDialog findings={[]} detect={detect} onKeep={() => undefined} onClose={() => undefined} />);
    await waitFor(() => expect(signal).toBeDefined());
    expect(signal!.aborted).toBe(false);
    unmount();
    expect(signal!.aborted).toBe(true);
  });
});

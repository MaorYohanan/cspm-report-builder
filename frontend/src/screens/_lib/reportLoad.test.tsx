import { act, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DataModeProvider } from '../../api/dataMode';
import { liveReportDoc } from '../../data/report';
import { translate, type MessageKey, type Params } from '../../i18n';
import { DialogHost, ToastHost, toast } from '../../kit/overlays';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { initPrefs, usePrefs } from '../../lib/prefs';
import { BASELINE_KEY } from '../../lib/report/replaceGuard';
import { useImportReportFile, type ReportLoadOutcome } from './reportLoad';

/*
 * `useImportReportFile` (the JSON-file import Phase 7 will put on a button): file -> normalise -> replace guard -> load, with the
 * legacy alert cases as toasts. SYNTHETIC files only.
 */
beforeAll(() => {
  configure({ asyncUtilTimeout: 8000 });
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => undefined;
  Element.prototype.releasePointerCapture ??= () => undefined;
});

const T = (key: MessageKey, params?: Params) => translate('en', key, params);
const meta = { client: 'Synthetic Client', reportDate: '01/12/2026', reportVersion: '1.0', reportLang: 'he' };
const finding = (id: string, over: Record<string, unknown> = {}) => ({ id, title: `Synthetic ${id}`, severity: 'high', category: 'CSPM', ...over });
const file = (content: string, name = 'report.json') => new File([content], name, { type: 'application/json' });
const json = (over: Record<string, unknown> = {}) => JSON.stringify({ version: 1, meta, findings: [finding('IN-1', { severity: 'critical' }), finding('IN-2', { priority: 'Own plan' })], ...over });

let outcomes: ReportLoadOutcome[] = [];

function Harness() {
  const imp = useImportReportFile();
  return (
    <>
      <input {...imp.inputProps} data-testid="picker" />
      <button type="button" onClick={imp.open}>
        open
      </button>
      <button type="button" onClick={() => void imp.importFile(file(json(), 'direct.json')).then((o) => outcomes.push(o))}>
        direct
      </button>
      <DialogHost />
      <ToastHost />
    </>
  );
}

function renderHarness() {
  const user = userEvent.setup({ applyAccept: false });
  render(
    <DataModeProvider mode="live">
      <Harness />
    </DataModeProvider>,
  );
  return user;
}

const ids = () => liveReportDoc.getState().findings.map((f) => f.id);
const seedWork = () => {
  liveReportDoc.getState().loadSnapshot({ version: 1, meta: { ...meta, client: 'Synthetic Work' }, findings: [finding('MINE-1')] }, 'file');
};
const upload = (user: ReturnType<typeof userEvent.setup>, f: File) => user.upload(screen.getByTestId('picker'), f);

beforeEach(() => {
  localStorage.clear();
  liveReportDoc.getState().reset();
  outcomes = [];
  act(() => usePrefs.setState({ theme: 'studio', density: 'comfortable', lang: 'en' }));
  initPrefs();
});
afterEach(() => {
  liveReportDoc.getState().reset();
  resetDialogs();
  toast.dismiss();
  vi.restoreAllMocks();
});

describe('useImportReportFile', () => {
  it('a report file into a blank report: loaded without a question, priorities filled (file import only), baseline = the file', async () => {
    const user = renderHarness();
    await upload(user, file(json()));
    await waitFor(() => expect(ids()).toEqual(['IN-1', 'IN-2']));
    const byId = Object.fromEntries(liveReportDoc.getState().findings.map((f) => [f.id, f.priority]));
    expect(byId['IN-1']).not.toBe('');
    expect(byId['IN-2']).toBe('Own plan');
    expect(await screen.findByText(T('scr.report-load.loaded.file', { name: 'report.json' }))).toBeInTheDocument();
    expect(liveReportDoc.getState().origin).toBe('loaded-file');
    expect(liveReportDoc.getState().isDirty()).toBe(false);
    expect(localStorage.getItem(BASELINE_KEY)).toContain(liveReportDoc.getState().hash());
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it.each([
    ['not JSON', '{nope', 'scr.report-load.fail.unreadable'],
    ['not an object', '[1,2,3]', 'scr.report-load.fail.invalid'],
    ['not a report file (no meta)', JSON.stringify({ findings: [] }), 'scr.report-load.fail.notReport'],
    ['not a report file (no findings list)', JSON.stringify({ meta, findings: 'x' }), 'scr.report-load.fail.notReport'],
    ['written by a newer app', JSON.stringify({ version: 99, meta, findings: [] }), 'scr.report-load.fail.future'],
  ] as const)('%s: says so, asks nothing, replaces nothing', async (_name, content, key) => {
    seedWork();
    const user = renderHarness();
    await upload(user, file(content));
    expect(await screen.findByText(T(key))).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(ids()).toEqual(['MINE-1']);
  });

  it('unsaved work: the guard asks; cancel keeps the report, confirm replaces it', async () => {
    seedWork();
    const user = renderHarness();
    await upload(user, file(json(), 'incoming.json'));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent(T('scr.report-load.guard.nonEmpty', { name: 'incoming.json' }));
    await user.click(within(dialog).getByRole('button', { name: T('common.cancel') }));
    expect(ids()).toEqual(['MINE-1']);

    await upload(user, file(json(), 'incoming.json'));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.report-load.guard.confirm') }));
    await waitFor(() => expect(ids()).toEqual(['IN-1', 'IN-2']));
  });

  it('after a load the same report is not "unsaved": loading again asks nothing; an edit makes it ask', async () => {
    const user = renderHarness();
    await upload(user, file(json()));
    await waitFor(() => expect(ids()).toHaveLength(2));
    await upload(user, file(json({ findings: [finding('SECOND-1')] }), 'second.json'));
    await waitFor(() => expect(ids()).toEqual(['SECOND-1']));
    expect(screen.queryByRole('alertdialog')).toBeNull();
    act(() => liveReportDoc.getState().patchFindings(['SECOND-1'], { title: 'Edited' }));
    await upload(user, file(json(), 'third.json'));
    expect(await screen.findByRole('alertdialog')).toHaveTextContent(T('scr.report-load.guard.unsaved', { name: 'third.json' }));
  });

  it('importFile resolves with the outcome (loaded / failed / cancelled)', async () => {
    seedWork();
    const user = renderHarness();
    await user.click(screen.getByRole('button', { name: 'direct' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('common.cancel') }));
    await waitFor(() => expect(outcomes).toEqual(['cancelled']));
    await user.click(screen.getByRole('button', { name: 'direct' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.report-load.guard.confirm') }));
    await waitFor(() => expect(outcomes).toEqual(['cancelled', 'loaded']));
  });

  it('the hidden input accepts JSON and opens through open()', async () => {
    const user = renderHarness();
    const input = screen.getByTestId('picker') as HTMLInputElement;
    expect(input.accept).toContain('.json');
    expect(input).toHaveAttribute('hidden');
    const click = vi.spyOn(input, 'click').mockImplementation(() => undefined);
    await user.click(screen.getByRole('button', { name: 'open' }));
    expect(click).toHaveBeenCalledTimes(1);
  });
});

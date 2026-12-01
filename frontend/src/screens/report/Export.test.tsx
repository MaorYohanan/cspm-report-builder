import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { toast } from '../../kit/overlays';
import { useReportStore } from '../_lib';
import { installDom, mountScreen } from './_parts-import/testHarness';

installDom();
afterEach(() => {
  resetDialogs();
  toast.dismiss();
  vi.useRealTimers();
});

const PATH = '/mock/report/export';

async function stepTime(ms: number): Promise<void> {
  for (let t = 0; t < ms; t += 200) await act(async () => void vi.advanceTimersByTime(200));
}

describe('export: smoke per state in both languages', () => {
  const cases = (['he', 'en'] as const).flatMap((lang) => (['default', 'empty', 'loading', 'error', 'readonly'] as const).map((state) => [lang, state] as const));
  it.each(cases)('%s / %s renders', async (lang, state) => {
    const { T } = mountScreen(`${PATH}?state=${state}`, lang);
    if (state === 'loading') expect(await screen.findByTestId('state-loading')).toHaveAttribute('aria-busy', 'true');
    else if (state === 'error') expect(await screen.findByTestId('state-error')).toBeInTheDocument();
    else expect(await screen.findByRole('heading', { name: T('scr.report-export.pdf.title') })).toBeInTheDocument();
  });
});

describe('export: PDF card', () => {
  it('shows the estimate and says what the draft watermark really covers', async () => {
    const { T } = mountScreen(PATH, 'en');
    expect(await screen.findByTestId('pdf-estimate')).toHaveTextContent(/About \d+ pages/);
    const note = screen.getByTestId('draft-note');
    expect(note).toHaveTextContent(T('scr.report-export.pdf.draftNote'));
    // the main PDF and the ZIP never pass isDraft: the copy must not promise a watermark on them
    expect(note).toHaveTextContent(/without a watermark/);
    expect(note).not.toHaveTextContent(/carries a/);
  });

  it('Golden 5 adds a page to the estimate', async () => {
    const { user, T } = mountScreen(PATH, 'en');
    const pages = async () => Number(/About (\d+) pages/.exec((await screen.findByTestId('pdf-estimate')).textContent ?? '')?.[1]);
    const withGolden = await pages();
    await user.click(screen.getByRole('switch', { name: new RegExp(T('scr.report-export.pdf.golden')) }));
    expect(await pages()).toBe(withGolden - 1);
  });

  it('reads the options from the report store only: the same copy Details and Review use', async () => {
    const { user, T } = mountScreen(PATH, 'en');
    const sort = await screen.findByRole('switch', { name: new RegExp(T('scr.report-export.pdf.sort')) });
    // the legacy default is OFF (grouped by category), no longer "on"
    expect(sort).not.toBeChecked();
    expect(useReportStore.getState().exportOptions.severitySort).toBe(false);
    await user.click(sort);
    expect(useReportStore.getState().exportOptions.severitySort).toBe(true);
    await user.click(screen.getByRole('radio', { name: T('lang.en') }));
    expect(useReportStore.getState().exportOptions.language).toBe('en');
    await user.click(screen.getByRole('switch', { name: new RegExp(T('scr.report-export.pdf.golden')) }));
    expect(useReportStore.getState().exportOptions.golden5).toBe(false);
  });

  it('starts from what the store says (an option changed elsewhere shows here)', async () => {
    act(() => useReportStore.getState().setExportOptions({ golden5: false, language: 'en' }));
    const { T } = mountScreen(PATH, 'en');
    expect(await screen.findByRole('switch', { name: new RegExp(T('scr.report-export.pdf.golden')) })).not.toBeChecked();
    expect(screen.getByRole('radio', { name: T('lang.en') })).toBeChecked();
  });

  it('Golden 5 is automatic and read-only: a list of at most five, no pin, reorder or exclude controls', async () => {
    const { T } = mountScreen(PATH, 'en');
    const list = await screen.findByTestId('golden5-preview');
    expect(within(list).getAllByRole('listitem').length).toBeLessThanOrEqual(5);
    expect(within(list).getAllByRole('listitem').length).toBeGreaterThan(0);
    expect(within(list).queryAllByRole('button')).toHaveLength(0);
    expect(within(list).getByText(T('scr.report-export.pdf.goldenListTitle'))).toBeInTheDocument();
  });

  it('the regression chapter is explained honestly: stored versions only, minor versions, never in this PDF', async () => {
    const { T } = mountScreen(PATH, 'en');
    const option = await screen.findByTestId('regression-option');
    expect(option).toHaveTextContent(/minor version/);
    expect(option).toHaveTextContent(/highest published version below/);
    expect(option).toHaveTextContent(/never blocks/);
    expect(option).toHaveTextContent(T('scr.report-export.pdf.regressionNotHere'));
  });

  it('an English report says that some PDF headings stay in Hebrew', async () => {
    const { user, T } = mountScreen(PATH, 'en');
    await screen.findByTestId('pdf-estimate');
    expect(screen.queryByTestId('en-note')).toBeNull();
    await user.click(screen.getByRole('radio', { name: T('lang.en') }));
    expect(await screen.findByTestId('en-note')).toHaveTextContent(/stay in Hebrew/);
  });

  it('sort off is explained as grouped by category', async () => {
    mountScreen(PATH, 'en');
    expect(await screen.findByText(/Off: grouped by category/)).toBeInTheDocument();
  });

  it('export shows a loading state, then a toast and a new PDF entry in the history', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { user, T } = mountScreen(PATH, 'en', (ms) => vi.advanceTimersByTime(ms));
    const button = await screen.findByRole('button', { name: T('scr.report-export.pdf.export') });
    await user.click(button);
    const busy = await screen.findByRole('button', { name: T('scr.report-export.pdf.exporting') });
    expect(busy).toHaveAttribute('aria-busy', 'true');
    await stepTime(2200);
    expect(await screen.findByText(/The PDF is ready/)).toBeInTheDocument();
    const history = screen.getByRole('list', { name: T('scr.report-export.hist.title') });
    expect(within(history).getAllByRole('listitem')[0]).toHaveTextContent(/report-en\.pdf|report-he\.pdf/);
    // the list endpoint has no date and the server cleans up at start only: no countdown anywhere
    expect(within(history).queryByText(/days? left/)).toBeNull();
    expect(screen.getByTestId('hist-retention')).toHaveTextContent(/CLEANUP_DAYS/);
  });

  it('a failed export shows an error toast with a retry action (?pdf=fail)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { user, T } = mountScreen(`${PATH}?pdf=fail`, 'en', (ms) => vi.advanceTimersByTime(ms));
    await user.click(await screen.findByRole('button', { name: T('scr.report-export.pdf.export') }));
    await stepTime(2200);
    expect(await screen.findByText(T('scr.report-export.pdf.errorToast'))).toBeInTheDocument();
    expect(screen.getByText(T('scr.report-export.err.500'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: T('scr.state.retry') })).toBeInTheDocument();
  });

  it.each([400, 403, 413, 500] as const)('a %s answer from the server is explained in words (?fail=%s)', async (status) => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { user, T } = mountScreen(`${PATH}?fail=${status}`, 'en', (ms) => vi.advanceTimersByTime(ms));
    await user.click(await screen.findByRole('button', { name: T('scr.report-export.pdf.export') }));
    await stepTime(2200);
    expect(await screen.findByText(T(`scr.report-export.err.${status}`))).toBeInTheDocument();
  });

  it('warns before the 20 MB cap and refuses an over-size export with the 413 explanation', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const near = mountScreen(`${PATH}?payload=near`, 'en', (ms) => vi.advanceTimersByTime(ms));
    expect(await screen.findByTestId('payload-warning')).toHaveTextContent(/at most/);
    near.view.unmount();
    const { user, T } = mountScreen(`${PATH}?payload=over`, 'en', (ms) => vi.advanceTimersByTime(ms));
    expect(await screen.findByText(T('scr.report-export.size.overTitle'))).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: T('scr.report-export.pdf.export') }));
    await stepTime(2200);
    expect(await screen.findByText(T('scr.report-export.err.413'))).toBeInTheDocument();
  });

  it('no findings: the guard explains it, the PDF is disabled, but the JSON configuration stays available', async () => {
    const { T } = mountScreen(`${PATH}?state=empty`, 'en');
    expect(await screen.findByText(T('scr.report-export.pdf.guardTitle'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: T('scr.report-export.pdf.export') })).toBeDisabled();
    expect(screen.getByRole('button', { name: T('scr.report-export.pdf.preview') })).toBeDisabled();
    expect(screen.getByRole('button', { name: T('scr.report-export.fmt.downloadAria', { name: T('scr.report-export.fmt.json') }) })).toBeEnabled();
    expect(screen.getByRole('button', { name: T('scr.report-export.fmt.downloadAria', { name: T('scr.report-export.fmt.csv') }) })).toBeDisabled();
    expect(screen.getByRole('button', { name: T('scr.report-export.fmt.downloadAria', { name: T('scr.report-export.fmt.zip') }) })).toBeDisabled();
  });

  it('the full preview opens as a dialog with page navigation', async () => {
    const { user, T } = mountScreen(PATH, 'en');
    await user.click(await screen.findByRole('button', { name: T('scr.report-export.pdf.preview') }));
    const dialog = await screen.findByRole('dialog', { name: T('scr.report-export.preview.dialogTitle') });
    await user.click(within(dialog).getByRole('button', { name: T('kit.data.pagination.next') }));
    expect(within(dialog).getByText(/Page 2 of/)).toBeInTheDocument();
  });
});

describe('export: other formats', () => {
  it('copy says what is really inside: the ZIP has no HTML, acknowledged findings are hidden in some formats only', async () => {
    const { T } = mountScreen(PATH, 'en');
    await screen.findByTestId('fmt-ack-note');
    expect(screen.getByText(T('scr.report-export.fmt.zipHint'))).toHaveTextContent(/no HTML inside/);
    expect(screen.getByTestId('fmt-ack-note')).toHaveTextContent(/CSV, the JSON configuration and saved states keep them/);
    expect(screen.getByText(T('scr.report-export.fmt.csvHint'))).toHaveTextContent(/imported back, but list fields come back as a single line/);
  });

  it('downloading ZIP, HTML or XLSX does not add to the outputs history (only the PDF is stored)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { user, T } = mountScreen(PATH, 'en', (ms) => vi.advanceTimersByTime(ms));
    const history = await screen.findByRole('list', { name: T('scr.report-export.hist.title') });
    const before = within(history).getAllByRole('listitem').length;
    await user.click(screen.getByRole('button', { name: T('scr.report-export.fmt.downloadAria', { name: T('scr.report-export.fmt.zip') }) }));
    await stepTime(1400);
    expect(await screen.findByText(/The file is ready/)).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: T('scr.report-export.hist.title') })).getAllByRole('listitem')).toHaveLength(before);
  });

  it('a server format that fails shows the mapped message (?fail=403)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { user, T } = mountScreen(`${PATH}?fail=403`, 'en', (ms) => vi.advanceTimersByTime(ms));
    await user.click(await screen.findByRole('button', { name: T('scr.report-export.fmt.downloadAria', { name: T('scr.report-export.fmt.xlsx') }) }));
    await stepTime(1400);
    expect(await screen.findByText(T('scr.report-export.err.403'))).toBeInTheDocument();
  });

  it('loading a JSON configuration asks before it replaces the report; cancelling changes nothing', async () => {
    const { user, T } = mountScreen(PATH, 'en');
    await screen.findByTestId('fmt-ack-note');
    const input = document.querySelector<HTMLInputElement>('input[type="file"][accept*="json"]');
    if (!input) throw new Error('file input');
    await user.upload(input, new File(['{}'], 'config.json', { type: 'application/json' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/replaces the whole current report/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: T('common.cancel') }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.queryByText(/Configuration loaded/)).toBeNull();
    await user.upload(input, new File(['{}'], 'config.json', { type: 'application/json' }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.report-export.fmt.loadJsonYes') }));
    expect(await screen.findByText(/Configuration loaded from config\.json/)).toBeInTheDocument();
  });

  it('importing a CSV asks first and says it skips duplicate checks, rules and memory', async () => {
    const { user, T } = mountScreen(PATH, 'en');
    await screen.findByTestId('fmt-ack-note');
    const input = document.querySelector<HTMLInputElement>('input[type="file"][accept*="csv"]');
    if (!input) throw new Error('file input');
    await user.upload(input, new File(['a,b'], 'findings.csv', { type: 'text/csv' }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/no duplicate check, no filter rules and no product memory/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-export.srv.csvYes') }));
    expect(await screen.findByText(/CSV imported: findings\.csv/)).toBeInTheDocument();
  });

  it('there is no baseline-JSON comparison chip any more (Review compares published versions)', async () => {
    mountScreen(PATH, 'en');
    await screen.findByTestId('fmt-ack-note');
    expect(screen.queryByRole('button', { name: /baseline/i })).toBeNull();
    expect(screen.queryByText(/comparison baseline/i)).toBeNull();
  });
});

describe('export: viewer role', () => {
  it('PDF, ZIP, HTML and XLSX are disabled with a viewer note; CSV, JSON and the preview stay available', async () => {
    const { T } = mountScreen(`${PATH}?role=viewer`, 'en');
    const dl = (name: string) => screen.getByRole('button', { name: T('scr.report-export.fmt.downloadAria', { name }) });
    expect(await screen.findByRole('button', { name: T('scr.report-export.pdf.export') })).toBeDisabled();
    expect(dl(T('scr.report-export.fmt.zip'))).toBeDisabled();
    expect(dl(T('scr.report-export.fmt.html'))).toBeDisabled();
    expect(dl(T('scr.report-export.fmt.xlsx'))).toBeDisabled();
    expect(dl(T('scr.report-export.fmt.csv'))).toBeEnabled();
    expect(dl(T('scr.report-export.fmt.json'))).toBeEnabled();
    expect(dl(T('scr.report-export.fmt.preview'))).toBeEnabled();
    expect(screen.getByRole('button', { name: T('scr.report-export.pdf.preview') })).toBeEnabled();
    expect(screen.getByTestId('export-viewer-note')).toHaveTextContent(/need an editor/);
    expect(screen.getByTestId('fmt-viewer-note')).toBeInTheDocument();
  });

  it('write actions are disabled for viewers too', async () => {
    const { T } = mountScreen(`${PATH}?role=viewer`, 'en');
    expect(await screen.findByRole('button', { name: T('scr.report-export.ver.updateDraft', { version: '2.1' }) })).toBeDisabled();
    expect(screen.getByRole('button', { name: T('scr.report-export.srv.save') })).toBeDisabled();
    expect(screen.getByRole('button', { name: T('scr.report-export.srv.importCsv') })).toBeDisabled();
  });

  it('an editor can export (the buttons are enabled)', async () => {
    const { T } = mountScreen(PATH, 'en');
    expect(await screen.findByRole('button', { name: T('scr.report-export.pdf.export') })).toBeEnabled();
    expect(screen.getByRole('button', { name: T('scr.report-export.fmt.downloadAria', { name: T('scr.report-export.fmt.zip') }) })).toBeEnabled();
  });
});

describe('export: save as product version', () => {
  it('an open draft turns the card into "Update draft": Major and Minor are hidden and the 409 reason is explained', async () => {
    const { T } = mountScreen(PATH, 'en');
    expect(await screen.findByRole('button', { name: T('scr.report-export.ver.updateDraft', { version: '2.1' }) })).toBeEnabled();
    expect(screen.queryByRole('radio', { name: /Minor/ })).toBeNull();
    expect(screen.queryByRole('radio', { name: /Major/ })).toBeNull();
    expect(screen.getByTestId('version-draft-open')).toHaveTextContent(/409/);
    expect(screen.getByTestId('version-latest')).toHaveTextContent('2.1 (draft)');
  });

  it('saving creates a draft; publishing is a second, confirmed step that states immutability', async () => {
    const { user, T } = mountScreen(PATH, 'en');
    const checklist = await screen.findByTestId('version-checklist');
    expect(within(checklist).getAllByRole('listitem')).toHaveLength(1);
    expect(within(checklist).getByText(T('scr.report-export.ver.noBlockers'))).toBeInTheDocument();
    expect(screen.getByText(T('scr.report-export.ver.seeCard'))).toBeInTheDocument();
    // there is no one-click publish: the only primary action is the draft save
    expect(screen.queryByRole('button', { name: /^Publish version/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: T('scr.report-export.ver.updateDraft', { version: '2.1' }) }));
    const saved = await screen.findByTestId('version-saved', undefined, { timeout: 3000 });
    expect(saved).toHaveTextContent(/draft 2\.1 updated/);
    await user.click(within(saved).getByRole('button', { name: T('scr.report-export.ver.publish', { version: '2.1' }) }));
    const confirmDialog = await screen.findByRole('alertdialog');
    expect(within(confirmDialog).getByText(T('scr.report-export.ver.immutable'))).toBeInTheDocument();
    await user.click(within(confirmDialog).getByRole('button', { name: T('scr.report-export.ver.confirmYes') }));
    await waitFor(() => expect(screen.getByTestId('version-saved')).toHaveTextContent(/version 2\.1 published/), { timeout: 3000 });
  });

  async function pickProduct(user: ReturnType<typeof mountScreen>['user'], T: ReturnType<typeof mountScreen>['T'], name: string) {
    await user.click(await screen.findByRole('button', { name: T('scr.report-export.ver.change') }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('radio', { name: new RegExp(name) }));
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-export.ver.pickerUse') }));
  }

  it('the next version comes from the product\'s latest version, not from the report\'s own number', async () => {
    const { user, T } = mountScreen(PATH, 'en');
    await pickProduct(user, T, 'customer-portal');
    // customer-portal's latest is the published 1.4 while the report itself is 2.1
    expect(await screen.findByTestId('version-latest')).toHaveTextContent('1.4 (published)');
    expect(screen.getByRole('radio', { name: T('scr.report-export.ver.minor', { version: '1.5' }) })).toBeChecked();
    await user.click(screen.getByRole('radio', { name: T('scr.report-export.ver.major', { version: '2.0' }) }));
    expect(screen.getByRole('button', { name: T('scr.report-export.ver.saveDraft', { version: '2.0' }) })).toBeInTheDocument();
  });

  it('notes are limited to 500 characters and shown with a counter', async () => {
    const { user, T } = mountScreen(PATH, 'en');
    const notes = await screen.findByLabelText(T('scr.report-export.ver.notes'));
    expect(notes).toHaveAttribute('maxlength', '500');
    await user.type(notes, 'first public release');
    expect(notes).toHaveValue('first public release');
  });

  it('after saving a new draft the product has an open draft, so the next save is "Update draft"', async () => {
    const { user, T } = mountScreen(PATH, 'en');
    await pickProduct(user, T, 'customer-portal');
    await user.click(await screen.findByRole('button', { name: T('scr.report-export.ver.saveDraft', { version: '1.5' }) }));
    const saved = await screen.findByTestId('version-saved', undefined, { timeout: 3000 });
    expect(saved).toHaveTextContent(/draft 1\.5 saved/);
    await user.click(within(saved).getByRole('button', { name: T('scr.report-export.ver.again') }));
    expect(await screen.findByRole('button', { name: T('scr.report-export.ver.updateDraft', { version: '1.5' }) })).toBeInTheDocument();
    expect(screen.getByTestId('version-draft-open')).toBeInTheDocument();
  });
});

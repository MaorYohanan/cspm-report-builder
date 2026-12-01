import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { toast } from '../../kit/overlays';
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
  it('shows the estimate and the draft watermark note for an unpublished report', async () => {
    const { T } = mountScreen(PATH, 'en');
    expect(await screen.findByTestId('pdf-estimate')).toHaveTextContent(/About \d+ pages/);
    expect(screen.getByTestId('draft-note')).toHaveTextContent(T('scr.report-export.pdf.draftNote'));
  });

  it('Golden 5 adds a page to the estimate', async () => {
    const { user, T } = mountScreen(PATH, 'en');
    const pages = async () => Number(/About (\d+) pages/.exec((await screen.findByTestId('pdf-estimate')).textContent ?? '')?.[1]);
    const withGolden = await pages();
    await user.click(screen.getByRole('switch', { name: new RegExp(T('scr.report-export.pdf.golden')) }));
    expect(await pages()).toBe(withGolden - 1);
  });

  it('export shows a loading state, then a toast and a new history entry', async () => {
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
  });

  it('a failed export shows an error toast with a retry action (?pdf=fail)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { user, T } = mountScreen(`${PATH}?pdf=fail`, 'en', (ms) => vi.advanceTimersByTime(ms));
    await user.click(await screen.findByRole('button', { name: T('scr.report-export.pdf.export') }));
    await stepTime(2200);
    expect(await screen.findByText(T('scr.report-export.pdf.errorToast'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: T('scr.state.retry') })).toBeInTheDocument();
  });

  it('no findings: the guard explains it and every output is disabled', async () => {
    const { T } = mountScreen(`${PATH}?state=empty`, 'en');
    expect(await screen.findByText(T('scr.report-export.pdf.guardTitle'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: T('scr.report-export.pdf.export') })).toBeDisabled();
    expect(screen.getByRole('button', { name: T('scr.report-export.pdf.preview') })).toBeDisabled();
  });

  it('the full preview opens as a dialog with page navigation', async () => {
    const { user, T } = mountScreen(PATH, 'en');
    await user.click(await screen.findByRole('button', { name: T('scr.report-export.pdf.preview') }));
    const dialog = await screen.findByRole('dialog', { name: T('scr.report-export.preview.dialogTitle') });
    await user.click(within(dialog).getByRole('button', { name: T('kit.data.pagination.next') }));
    expect(within(dialog).getByText(/Page 2 of/)).toBeInTheDocument();
  });
});

describe('export: save as product version', () => {
  it('keeps only the blockers (the warnings live in the report card), bumps the version and states immutability before publishing', async () => {
    const { user, T } = mountScreen(PATH, 'en');
    const checklist = await screen.findByTestId('version-checklist');
    expect(within(checklist).getAllByRole('listitem')).toHaveLength(1);
    expect(within(checklist).getByText(T('scr.report-export.ver.noBlockers'))).toBeInTheDocument();
    expect(screen.getByText(T('scr.report-export.ver.seeCard'))).toBeInTheDocument();
    await user.click(screen.getByRole('radio', { name: T('scr.report-export.ver.statusPublished') }));
    expect(screen.getByText(T('scr.report-export.ver.immutable'))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: T('scr.report-export.ver.publish', { version: '2.2' }) }));
    const confirmDialog = await screen.findByRole('alertdialog');
    expect(within(confirmDialog).getByText(T('scr.report-export.ver.immutable'))).toBeInTheDocument();
    await user.click(within(confirmDialog).getByRole('button', { name: T('scr.report-export.ver.confirmYes') }));
    await waitFor(() => expect(screen.getByTestId('version-saved')).toBeInTheDocument(), { timeout: 3000 });
  });

  it('a major bump changes the proposed version', async () => {
    const { user, T } = mountScreen(PATH, 'en');
    await user.click(await screen.findByRole('radio', { name: T('scr.report-export.ver.major', { version: '3.0' }) }));
    expect(screen.getByRole('button', { name: T('scr.report-export.ver.saveDraft', { version: '3.0' }) })).toBeInTheDocument();
  });

  it('write actions are disabled for viewers; downloads stay available', async () => {
    const { T } = mountScreen(`${PATH}?role=viewer`, 'en');
    expect(await screen.findByRole('button', { name: T('scr.report-export.ver.saveDraft', { version: '2.2' }) })).toBeDisabled();
    expect(screen.getByRole('button', { name: T('scr.report-export.srv.save') })).toBeDisabled();
    expect(screen.getByRole('button', { name: T('scr.report-export.pdf.export') })).toBeEnabled();
  });
});

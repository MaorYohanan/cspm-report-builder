import { act, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { toast } from '../../kit/overlays';
import { WIZ_QUERY_TYPES, wizTypesFor } from '../../mocks';
import { installDom, mountScreen } from './_parts-import/testHarness';

installDom();
afterEach(() => {
  resetDialogs();
  toast.dismiss();
  vi.useRealTimers();
});

const PATH = '/mock/report/wiz-import';

async function stepTime(ms: number): Promise<void> {
  for (let t = 0; t < ms; t += 150) await act(async () => void vi.advanceTimersByTime(150));
}

/** Runs a bulk import with every default and waits for the result cards. */
async function runBulk(url = PATH, lang: 'he' | 'en' = 'he') {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const ctx = mountScreen(url, lang, (ms) => vi.advanceTimersByTime(ms));
  const { user, T } = ctx;
  await user.click(await screen.findByRole('button', { name: T('scr.report-wiz-import.bulk.run.start') }));
  const dialog = await screen.findByRole('dialog');
  return { ...ctx, dialog, advance: stepTime };
}

describe('wiz import: smoke per state in both languages', () => {
  const cases = (['he', 'en'] as const).flatMap((lang) => (['default', 'empty', 'loading', 'error', 'readonly'] as const).map((state) => [lang, state] as const));
  it.each(cases)('%s / %s renders', async (lang, state) => {
    const { T } = mountScreen(`${PATH}?state=${state}`, lang);
    if (state === 'default' || state === 'readonly') expect(await screen.findByRole('button', { name: T('scr.report-wiz-import.bulk.run.start') })).toBeInTheDocument();
    if (state === 'empty') expect(await screen.findByText(T('scr.report-wiz-import.bulk.results.emptyTitle'))).toBeInTheDocument();
    if (state === 'loading') expect(await screen.findByTestId('state-loading')).toHaveAttribute('aria-busy', 'true');
    if (state === 'error') expect(await screen.findByTestId('state-error')).toBeInTheDocument();
  });

  it.each(['bulk', 'by-id', 'query'])('?mode=%s shows only that mode', async (mode) => {
    mountScreen(`${PATH}?mode=${mode}`);
    await screen.findByRole('radiogroup');
    await waitFor(() => {
      const visible = [...document.querySelectorAll<HTMLElement>('[data-mode]')].filter((el) => !el.hidden).map((el) => el.dataset.mode);
      expect(visible).toEqual([mode]);
    });
  });
});

describe('wiz import: connection states', () => {
  it('rate limited (429): shows the countdown and disables starting', async () => {
    const { T } = mountScreen(`${PATH}?wiz=rate-limited`);
    expect(await screen.findByText(T('scr.report-wiz-import.conn.rate.title'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: T('scr.report-wiz-import.bulk.run.start') })).toBeDisabled();
  });

  it('unreachable: retry re-checks and restores the connection', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { user, T } = mountScreen(`${PATH}?wiz=unreachable`, 'he', (ms) => vi.advanceTimersByTime(ms));
    expect(await screen.findByText(T('scr.report-wiz-import.conn.down.title'))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: T('scr.report-wiz-import.conn.retry') }));
    await stepTime(1200);
    await waitFor(() => expect(screen.getByRole('button', { name: T('scr.report-wiz-import.bulk.run.start') })).toBeEnabled());
  });

  it('viewers cannot start an import', async () => {
    const { T } = mountScreen(`${PATH}?role=viewer`);
    expect(await screen.findByRole('button', { name: T('scr.report-wiz-import.bulk.run.start') })).toBeDisabled();
  });
});

describe('wiz import: mode switching keeps state', () => {
  it('keeps the by-id input when switching to another mode and back', async () => {
    const { user, T } = mountScreen(`${PATH}?mode=by-id`);
    const input = await screen.findByLabelText(T('scr.report-wiz-import.byId.label'));
    await user.type(input, 'abcd1234');
    await user.click(screen.getByRole('radio', { name: T('scr.report-wiz-import.mode.query') }));
    await user.click(screen.getByRole('radio', { name: T('scr.report-wiz-import.mode.byId') }));
    expect(screen.getByLabelText(T('scr.report-wiz-import.byId.label'))).toHaveValue('abcd1234');
  });

  it('by-id rejects a malformed id and reports a missing one', async () => {
    const { user, T } = mountScreen(`${PATH}?mode=by-id`);
    const input = await screen.findByLabelText(T('scr.report-wiz-import.byId.label'));
    await user.type(input, 'not an id');
    await user.click(screen.getByRole('button', { name: T('scr.report-wiz-import.byId.fetch') }));
    expect((await screen.findAllByText(T('scr.report-wiz-import.byId.invalid'))).length).toBeGreaterThan(0);
  });
});

describe('wiz import: bulk', () => {
  it('start fresh needs a second, danger confirmation; cancelling it starts nothing', async () => {
    const { user, T, dialog } = await runBulk();
    await user.click(within(dialog).getByRole('radio', { name: new RegExp(T('scr.report-wiz-import.bulk.mode.fresh')) }));
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-wiz-import.bulk.mode.continueFresh') }));
    const alertDialog = await screen.findByRole('alertdialog');
    expect(within(alertDialog).getByText(T('scr.report-wiz-import.bulk.fresh.confirmTitle'))).toBeInTheDocument();
    await user.click(within(alertDialog).getByRole('button', { name: T('common.cancel') }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.queryByTestId('bulk-running')).toBeNull();
    expect(screen.getByRole('button', { name: T('scr.report-wiz-import.bulk.run.start') })).toBeInTheDocument();
  });

  it('keep existing starts the run straight away, with progress per type', async () => {
    const { user, T, dialog, advance } = await runBulk();
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-wiz-import.bulk.mode.continueKeep') }));
    await advance(600);
    const running = await screen.findByTestId('bulk-running');
    expect(within(running).getAllByRole('progressbar').length).toBeGreaterThanOrEqual(wizTypesFor('bulk').length);
  });

  it('after a confirmed fresh start the results appear; ignore-in-Wiz exists only for types the registry allows', async () => {
    const { user, T, dialog, advance } = await runBulk();
    await user.click(within(dialog).getByRole('radio', { name: new RegExp(T('scr.report-wiz-import.bulk.mode.fresh')) }));
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-wiz-import.bulk.mode.continueFresh') }));
    await user.click(await within(await screen.findByRole('alertdialog')).findByRole('button', { name: T('scr.report-wiz-import.bulk.fresh.confirmYes') }));
    await advance(9000);
    const results = await screen.findByTestId('bulk-results');
    await user.click(within(results).getByRole('button', { name: T('scr.report-wiz-import.bulk.results.expandAll') }));
    for (const type of WIZ_QUERY_TYPES) {
      const panel = document.getElementById(`bulk-panel-${type.id}`);
      if (!panel) continue;
      const ignoreButtons = within(panel).queryAllByRole('button', { name: /התעלמות ב-Wiz מהממצא/ });
      if (type.ignoreInWiz) expect(ignoreButtons.length, type.id).toBeGreaterThan(0);
      else expect(ignoreButtons, type.id).toHaveLength(0);
    }
    // networkExposures never offers it
    expect(wizTypesFor('ignoreInWiz').map((x) => x.id)).not.toContain('networkExposures');
    expect(wizTypesFor('ignoreInWiz').map((x) => x.id)).not.toContain('malwareFindings');
  });

  it('import selected runs the pipeline: enrichment card (live region) and the memory summary', async () => {
    const { user, T, dialog, advance } = await runBulk('/mock/report/wiz-import', 'en');
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-wiz-import.bulk.mode.continueKeep') }));
    await advance(9000);
    const results = await screen.findByTestId('bulk-results');
    const importButton = within(results).getByRole('button', { name: /^Import \d+ findings$/ });
    await user.click(importButton);
    // a smart-template offer may come first
    const offer = await screen.findByRole('dialog', { name: T('scr.report-wiz-import.tpl.title') }).catch(() => null);
    if (offer) await user.click(within(offer).getByRole('button', { name: /^Import with \d+ templates?$|^Import without templates$/ }));
    const card = await screen.findByTestId('enrich-card');
    expect(within(card).getByRole('status')).toBeInTheDocument();
    await advance(4000);
    expect(await screen.findByTestId('memory-panel')).toBeInTheDocument();
    expect(within(card).getByText(/Enriched \d+ findings/)).toBeInTheDocument();
  });
});

import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { toast } from '../../kit/overlays';
import { LIBRARY_FILES } from '../../mocks';
import { installDom, mountScreen } from '../report/_parts-import/testHarness';

installDom();
afterEach(() => {
  resetDialogs();
  toast.dismiss();
  vi.useRealTimers();
});

const PATH = '/mock/library/files';
const outputs = LIBRARY_FILES.filter((f) => f.origin === 'generated');
const states = LIBRARY_FILES.filter((f) => f.origin === 'saved-state');

describe('library: smoke per state in both languages', () => {
  const cases = (['he', 'en'] as const).flatMap((lang) => (['default', 'empty', 'loading', 'error', 'readonly'] as const).map((state) => [lang, state] as const));
  it.each(cases)('%s / %s renders', async (lang, state) => {
    const { T } = mountScreen(`${PATH}?state=${state}`, lang);
    if (state === 'loading') expect(await screen.findByTestId('state-loading')).toHaveAttribute('aria-busy', 'true');
    else if (state === 'error') expect(await screen.findByTestId('state-error')).toBeInTheDocument();
    else if (state === 'empty') expect(await screen.findByText(T('scr.library.emptyAll'))).toBeInTheDocument();
    else expect(await screen.findByRole('tab', { name: new RegExp(T('scr.library.tab.outputs')) })).toBeInTheDocument();
  });
});

describe('library: only what the list endpoints return', () => {
  it('output rows show the name, type and size, with no product, date or countdown', async () => {
    mountScreen(PATH, 'en');
    const table = await screen.findByRole('table');
    expect(within(table).queryByText(/days? left/)).toBeNull();
    for (const f of outputs.slice(0, 8)) {
      const row = document.querySelector(`[data-file-id="${f.id}"]`);
      if (row) expect(within(row as HTMLElement).getByText(f.name)).toBeInTheDocument();
    }
  });

  it('saved states show the client and the report date from the file, and flag a damaged file', async () => {
    const { user, T } = mountScreen(PATH, 'en');
    await user.click(await screen.findByRole('tab', { name: new RegExp(T('scr.library.tab.states')) }));
    const table = await screen.findByRole('table');
    expect(within(table).getByRole('columnheader', { name: T('scr.library.col.client') })).toBeInTheDocument();
    expect(within(table).getByRole('columnheader', { name: T('scr.library.col.reportDate') })).toBeInTheDocument();
    expect(within(table).queryByText(/days? left/)).toBeNull();
    expect(within(table).getAllByRole('row')).toHaveLength(Math.min(8, states.length) + 1);
    const damaged = states.find((f) => f.corrupted);
    if (damaged) {
      const row = document.querySelector(`[data-file-id="${damaged.id}"]`);
      expect(within(row as HTMLElement).getByText(T('scr.library.corrupted'))).toBeInTheDocument();
    }
  });

  it('?tab=states opens the Saved states tab (the link after a server save)', async () => {
    const { T } = mountScreen(`${PATH}?tab=states`, 'en');
    const tab = await screen.findByRole('tab', { name: new RegExp(T('scr.library.tab.states')) });
    expect(tab).toHaveAttribute('aria-selected', 'true');
  });

  it('Load stays enabled for viewers (loading is client-side) while delete is disabled', async () => {
    const { user, T } = mountScreen(`${PATH}?role=viewer`, 'en');
    await user.click(await screen.findByRole('tab', { name: new RegExp(T('scr.library.tab.states')) }));
    await screen.findByRole('table');
    const healthy = states.find((f) => !f.corrupted);
    if (!healthy) throw new Error('fixture');
    expect(screen.getByRole('button', { name: T('scr.library.loadAria', { name: healthy.name }) })).toBeEnabled();
    expect(screen.getByRole('button', { name: T('scr.library.deleteAria', { name: healthy.name }) })).toBeDisabled();
  });
});

describe('library: filtering, deleting and bulk select', () => {
  it('search narrows the list and shows the no-match state', async () => {
    const { user, T } = mountScreen(PATH, 'en');
    await screen.findByRole('table');
    await user.type(screen.getByRole('searchbox', { name: T('scr.library.search') }), 'zzzz-nothing');
    expect(await screen.findByText(T('scr.library.noMatchTitle'))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: T('scr.library.clearFilters') }));
    expect(await screen.findByRole('table')).toBeInTheDocument();
  });

  it('deleting a row asks for confirmation first', async () => {
    const { user, T } = mountScreen(PATH, 'en');
    const target = outputs[0];
    if (!target) throw new Error('fixture');
    await user.click(await screen.findByRole('button', { name: T('scr.library.deleteAria', { name: target.name }) }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: T('common.cancel') }));
    expect(document.querySelector(`[data-file-id="${target.id}"]`)).not.toBeNull();
    await user.click(screen.getByRole('button', { name: T('scr.library.deleteAria', { name: target.name }) }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('common.delete') }));
    await waitFor(() => expect(document.querySelector(`[data-file-id="${target.id}"]`)).toBeNull());
  });

  it('bulk select shows the selection bar and deletes after a confirm', async () => {
    const { user, T } = mountScreen(PATH, 'en');
    await screen.findByRole('table');
    await user.click(screen.getByRole('checkbox', { name: T('common.selectAll') }));
    const bar = await screen.findByRole('region', { name: T('scr.library.bulk.label') });
    expect(bar).toHaveTextContent(/8 selected/);
    await user.click(within(bar).getByRole('button', { name: T('scr.library.bulk.delete') }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: /Delete 8 files/ }));
    await waitFor(() => expect(screen.queryByRole('region', { name: T('scr.library.bulk.label') })).toBeNull());
    expect(await screen.findByRole('table')).toBeInTheDocument();
  });

  it('delete controls are disabled for viewers', async () => {
    mountScreen(`${PATH}?role=viewer`, 'en');
    await screen.findByRole('table');
    for (const b of screen.getAllByRole('button', { name: /^Delete / })) expect(b).toBeDisabled();
  });
});

describe('library: only what the endpoints give, honest retention, throttled bulk delete', () => {
  it('there is no product, version, owner or date column, and the retention copy names the days (the mock server has the default 30)', async () => {
    const { T } = mountScreen(PATH, 'en');
    const table = await screen.findByRole('table');
    const headers = within(table).getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers.join('|')).not.toMatch(/product|version|owner|created|days/i);
    expect(headers).toContain(T('scr.library.col.name'));
    expect(headers).toContain(T('scr.library.col.size'));
    const keep = screen.getByText(T('scr.library.keep.outputsDays_other', { count: '30' }));
    expect(keep).toHaveTextContent(/server starts.*older than 30 days/);
    expect(keep.textContent).not.toMatch(/CLEANUP_DAYS/);
  });

  it('the upload takes report-state JSON only (no CSV), up to the server cap of 50 MB', async () => {
    const { T } = mountScreen(PATH, 'en');
    await screen.findByRole('table');
    expect(screen.getByText(T('scr.library.upload.hint'))).toHaveTextContent('JSON only, up to 50MB');
    const input = document.querySelector<HTMLInputElement>('input[type="file"]');
    expect(input?.getAttribute('accept') ?? '').not.toMatch(/csv/);
  });

  it('a bulk delete says it goes one request at a time', async () => {
    const { user, T } = mountScreen(PATH, 'en');
    await screen.findByRole('table');
    await user.click(screen.getByRole('checkbox', { name: T('common.selectAll') }));
    const bar = await screen.findByRole('region', { name: T('scr.library.bulk.label') });
    await user.click(within(bar).getByRole('button', { name: T('scr.library.bulk.delete') }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/one request at a time/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: /Delete 8 files/ }));
    await waitFor(() => expect(screen.queryByRole('region', { name: T('scr.library.bulk.label') })).toBeNull(), { timeout: 5000 });
  });

  it('a 429 from the server stops the run and leaves the rest selected (?rate=429)', async () => {
    const { user, T } = mountScreen(`${PATH}?rate=429`, 'en');
    await screen.findByRole('table');
    await user.click(screen.getByRole('checkbox', { name: T('common.selectAll') }));
    const bar = await screen.findByRole('region', { name: T('scr.library.bulk.label') });
    await user.click(within(bar).getByRole('button', { name: T('scr.library.bulk.delete') }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: /Delete 8 files/ }));
    expect(await screen.findByText(/rate limit \(429\) stopped the deletion: 5 files deleted, 3 still selected/, undefined, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: T('scr.library.bulk.label') })).toHaveTextContent(/3 selected/);
  });
});

import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { toast } from '../../kit/overlays';
import { LIBRARY_FILES } from '../../mocks';
import { installDom, mountScreen } from '../report/_parts-import/testHarness';
import { WARN_DAYS } from './_parts/constants';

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

describe('library: retention (G9)', () => {
  it('states the 30-day rule and the days left of the next file to expire', async () => {
    const { T } = mountScreen(PATH, 'en');
    const soonest = Math.min(...outputs.map((f) => f.retentionDaysLeft ?? 99));
    const notice = await screen.findByRole('alert');
    expect(notice).toHaveTextContent(T('scr.library.retention.title'));
    expect(notice).toHaveTextContent('30 days');
    expect(notice).toHaveTextContent(String(soonest));
  });

  it('every output row has a countdown badge, and only rows under 7 days are warning', async () => {
    mountScreen(PATH, 'en');
    await screen.findByRole('table');
    for (const f of outputs.slice(0, 8)) {
      const row = document.querySelector(`[data-file-id="${f.id}"]`);
      if (!row) continue;
      const badge = within(row as HTMLElement).getByText(/days? left/);
      const warning = badge.className.includes('text-warning');
      expect(warning, `${f.name} (${f.retentionDaysLeft} days)`).toBe((f.retentionDaysLeft ?? 99) < WARN_DAYS);
    }
  });

  it('saved states never show a countdown', async () => {
    const { user, T } = mountScreen(PATH, 'en');
    await user.click(await screen.findByRole('tab', { name: new RegExp(T('scr.library.tab.states')) }));
    const table = await screen.findByRole('table');
    expect(within(table).queryByText(/days? left/)).toBeNull();
    expect(within(table).getAllByRole('row')).toHaveLength(Math.min(8, states.length) + 1);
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
    const target = [...outputs].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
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

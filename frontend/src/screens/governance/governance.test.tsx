import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { EXCEPTIONS, FILTER_RULES, MEMORY_ENTRIES } from '../../mocks';
import { Exceptions } from './Exceptions';
import { FilterRules } from './FilterRules';
import { Memory } from './Memory';
import { renderScreen } from './_parts/common/testUtils';

afterEach(() => resetDialogs());

const SCREENS = [
  { name: 'Exceptions', Component: Exceptions, path: '/mock/governance/exceptions' },
  { name: 'FilterRules', Component: FilterRules, path: '/mock/governance/filter-rules' },
  { name: 'Memory', Component: Memory, path: '/mock/governance/memory' },
] as const;
const STATES = ['default', 'empty', 'loading', 'error', 'readonly'] as const;

describe.each(SCREENS)('$name: every state renders in both languages', ({ Component, path }) => {
  for (const lang of ['he', 'en'] as const) {
    for (const state of STATES) {
      it(`${state} / ${lang}`, () => {
        renderScreen(<Component />, { route: `${path}?state=${state}`, lang });
        expect(document.documentElement.dir).toBe(lang === 'he' ? 'rtl' : 'ltr');
        if (state === 'loading') expect(screen.getByTestId('state-loading')).toBeInTheDocument();
        else if (state === 'error') expect(screen.getByTestId('state-error')).toBeInTheDocument();
        else if (state === 'empty') expect(screen.getByTestId('state-empty')).toBeInTheDocument();
        else expect(screen.getAllByRole('table').length).toBeGreaterThan(0);
        if (state === 'readonly') expect(screen.getAllByRole('status').some((n) => /view-only|צפייה בלבד/i.test(n.textContent ?? ''))).toBe(true);
      });
    }
  }
});

describe('Exceptions', () => {
  it('lists the cross-product exceptions with kind counts, filters, refresh and paging', async () => {
    const { user } = renderScreen(<Exceptions />, { route: '/mock/governance/exceptions', lang: 'en' });
    const kinds = screen.getByRole('group', { name: 'Exception kind' });
    expect(within(kinds).getAllByRole('button')).toHaveLength(3);
    expect(screen.getByText(`${EXCEPTIONS.length} total`)).toBeInTheDocument();
    const temporary = EXCEPTIONS.filter((e) => e.kind === 'temporary').length;
    await user.click(within(kinds).getByRole('button', { name: new RegExp(String.raw`Temporary\s*${temporary}`) }));
    expect(screen.getByText(`${temporary} of ${EXCEPTIONS.length} shown`)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    await user.type(screen.getByRole('searchbox', { name: 'Search exceptions' }), 'zzz-nothing');
    expect(screen.getByText('No results')).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Clear filters' })[0] as HTMLElement);
    expect(screen.getByRole('navigation', { name: /pagination/i })).toBeInTheDocument();
  });

  it('refresh shows a busy state, then confirms with a toast and a new time', async () => {
    const { user } = renderScreen(<Exceptions />, { route: '/mock/governance/exceptions', lang: 'en' });
    const button = screen.getByRole('button', { name: 'Refresh' });
    await user.click(button);
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(await screen.findByText('The list was updated', {}, { timeout: 3000 })).toBeInTheDocument();
  });

  it('shows the kind help in a popover', async () => {
    const { user } = renderScreen(<Exceptions />, { route: '/mock/governance/exceptions', lang: 'en' });
    await user.click(screen.getByRole('button', { name: 'What do the kinds mean?' }));
    const pop = await screen.findByRole('dialog', { name: 'Explanation of the exception kinds' });
    expect(within(pop).getByText(/comes back active/)).toBeInTheDocument();
  });
});

describe('FilterRules', () => {
  const open = (qs: string) => renderScreen(<FilterRules />, { route: `/mock/governance/filter-rules${qs}`, lang: 'en' });

  it('shows the active count, how rules apply, hits, the broken rule and the presets placeholder', () => {
    open('');
    const active = FILTER_RULES.filter((r) => r.active).length;
    expect(screen.getByText(`${active} of ${FILTER_RULES.length} active`)).toBeInTheDocument();
    expect(screen.getByText(/future Wiz imports and to server scans/)).toBeInTheDocument();
    expect(screen.getAllByText('Invalid expression: skipped by scans')).toHaveLength(1);
    expect(screen.getByText('Rule presets')).toBeInTheDocument();
    expect(screen.getByText('Coming soon')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /preset/i })).toBeNull(); // no fake behaviour
  });

  it('patterns are shown LTR and the pattern inputs of the drawer are dir=ltr (one for single, two for pair types)', async () => {
    const { user } = open('');
    for (const pill of document.querySelectorAll('.mono-pill bdi')) expect(pill).toHaveAttribute('dir', 'ltr');
    await user.click(screen.getByRole('button', { name: 'New rule' }));
    const dialog = await screen.findByRole('dialog', { name: 'New filter rule' });
    const single = within(dialog).getByRole('textbox', { name: /Title pattern/ });
    expect(single).toHaveAttribute('dir', 'ltr');
    expect(within(dialog).queryByRole('textbox', { name: /Path pattern/ })).toBeNull();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('edit of a pair rule shows both patterns, both LTR', async () => {
    open('?open=rule-004');
    const dialog = await screen.findByRole('dialog', { name: 'Edit filter rule' });
    const title = within(dialog).getByRole('textbox', { name: /Title pattern/ });
    const path = within(dialog).getByRole('textbox', { name: /Path pattern/ });
    expect(title).toHaveValue('Example credentials found');
    expect(path).toHaveValue('docs/');
    expect(title).toHaveAttribute('dir', 'ltr');
    expect(path).toHaveAttribute('dir', 'ltr');
  });

  it('explains an unsafe regex instead of saving it, and previews the match count for a safe one', async () => {
    const { user } = open('?open=new');
    const dialog = await screen.findByRole('dialog', { name: 'New filter rule' });
    await user.click(within(dialog).getByRole('radio', { name: 'Regex' }));
    const input = within(dialog).getByRole('textbox', { name: /Title pattern/ });
    fireEvent.change(input, { target: { value: '(a+)+' } });
    await user.click(within(dialog).getByRole('button', { name: 'Add rule' }));
    expect(await within(dialog).findByText(/can freeze a scan and is rejected/)).toBeInTheDocument();
    expect(screen.getByText('Fix the pattern to see how many findings the rule would exclude.')).toBeInTheDocument();
    expect(FILTER_RULES.some((r) => r.pattern === '(a+)+')).toBe(false);

    fireEvent.change(input, { target: { value: '^Service account' } });
    const preview = await within(dialog).findByTestId('rule-preview');
    expect(preview.textContent).toMatch(/would have excluded \d+ of the 60 findings/);
  });

  it('409 duplicate flow: warns case-insensitively, and offers to enable the existing disabled rule', async () => {
    const { user } = open('?open=new');
    const dialog = await screen.findByRole('dialog', { name: 'New filter rule' });
    await user.click(within(dialog).getByRole('radio', { name: 'Contains' }));
    // an ACTIVE twin (rule-009, "billing export"): warning only
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Title pattern/ }), { target: { value: 'BILLING EXPORT' } });
    await user.click(within(dialog).getByRole('button', { name: 'Add rule' }));
    expect(await within(dialog).findByText('An identical rule already exists', {}, { timeout: 2000 })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Enable the existing rule' })).toBeNull();
    expect(within(dialog).getByText(/already active/)).toBeInTheDocument();
  });

  it('409 with a DISABLED twin offers the enable action, which enables it and closes the drawer', async () => {
    const { user } = open('?open=new');
    const dialog = await screen.findByRole('dialog', { name: 'New filter rule' });
    // Select the "Category" type through the listbox, then the disabled twin rule-003 (category contains EOLM).
    await user.click(within(dialog).getByRole('combobox', { name: /Field type/ }));
    await user.click(await screen.findByRole('option', { name: 'Category' }));
    await user.click(within(dialog).getByRole('radio', { name: 'Contains' }));
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Category pattern/ }), { target: { value: 'eolm' } });
    await user.click(within(dialog).getByRole('button', { name: 'Add rule' }));
    const enable = await within(dialog).findByRole('button', { name: 'Enable the existing rule' }, { timeout: 2000 });
    await user.click(enable);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New filter rule' })).toBeNull());
    const row = document.querySelector('[data-row-id="rule-003"]') as HTMLElement;
    expect(within(row).getByRole('switch')).toBeChecked();
  });

  it('toggles optimistically and rolls back when the server refuses (broken regex cannot be enabled)', async () => {
    const { user } = open('');
    const row = () => document.querySelector('[data-row-id="rule-007"]') as HTMLElement;
    const sw = () => within(row()).getByRole('switch');
    expect(sw()).toBeChecked();
    await user.click(sw()); // disable: accepted
    expect(sw()).not.toBeChecked();
    await user.click(sw()); // enable: flips at once...
    expect(sw()).toBeChecked();
    // ...and is rolled back with an error toast
    await waitFor(() => expect(sw()).not.toBeChecked(), { timeout: 2000 });
    expect(await screen.findByText(/Enabling was refused/)).toBeInTheDocument();
  });

  it('deleting asks for a danger confirm, and cancelling keeps the rule', async () => {
    const { user } = open('');
    const count = () => document.querySelectorAll('tbody tr[data-row-id]').length;
    const before = count();
    await user.click(screen.getByRole('button', { name: /Delete the rule billing export/ }));
    const confirmDialog = await screen.findByRole('alertdialog', { name: 'Delete this rule?' });
    await user.click(within(confirmDialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(count()).toBe(before);
    await user.click(screen.getByRole('button', { name: /Delete the rule billing export/ }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(count()).toBe(before - 1));
  });

  it('bulk enable / disable acts on the selected rules', async () => {
    const { user } = open('');
    await user.click(screen.getByRole('checkbox', { name: /Select the rule billing export/ }));
    await user.click(screen.getByRole('checkbox', { name: /Select the rule Default network exists/ }));
    const bar = screen.getByRole('region', { name: 'Actions for the selected rules' });
    expect(within(bar).getByText('2 selected')).toBeInTheDocument();
    await user.click(within(bar).getByRole('button', { name: 'Disable' }));
    for (const id of ['rule-009', 'rule-001']) expect(within(document.querySelector(`[data-row-id="${id}"]`) as HTMLElement).getByRole('switch')).not.toBeChecked();
  });

  it('viewers get no write controls: no new rule, no selection, disabled switches, no edit/delete', () => {
    open('?role=viewer');
    expect(screen.queryByRole('button', { name: 'New rule' })).toBeNull();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    for (const sw of screen.getAllByRole('switch')) expect(sw).toBeDisabled();
    expect(screen.queryByRole('button', { name: /Edit the rule/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Delete the rule/ })).toBeNull();
  });
});

describe('Memory', () => {
  const open = (qs = '') => renderScreen(<Memory />, { route: `/mock/governance/memory${qs}`, lang: 'en' });
  const stale = MEMORY_ENTRIES.filter((e) => e.status === 'stale');

  it('shows summary cards, the explanatory banner and status filters with counts', () => {
    open();
    const summary = screen.getByRole('group', { name: 'Memory summary' });
    expect(within(summary).getByText('Total entries')).toBeInTheDocument();
    expect(within(summary).getByText(String(MEMORY_ENTRIES.length))).toBeInTheDocument();
    expect(within(summary).getByText('Loose matches')).toBeInTheDocument();
    expect(screen.getByText('How memory works')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Entry status' })).toBeInTheDocument();
  });

  it('has no header "remove stale" action and no hidden select-only-stale control; the status filter has counts', () => {
    open();
    expect(screen.queryByRole('button', { name: /Remove stale/ })).toBeNull();
    expect(screen.queryByText(/select all stale/i)).toBeNull();
    const chips = screen.getByRole('group', { name: 'Entry status' });
    const label = (b: HTMLElement) => (b.textContent ?? '').replace(/(\D)(\d+)$/, '$1 $2');
    expect(within(chips).getAllByRole('button').map(label)).toEqual([
      `All ${MEMORY_ENTRIES.length}`,
      `Active ${MEMORY_ENTRIES.filter((e) => e.status === 'active').length}`,
      `Stale ${stale.length}`,
      `Temporary consumed ${MEMORY_ENTRIES.filter((e) => e.status === 'tempConsumed').length}`,
      `Loosely matched ${MEMORY_ENTRIES.filter((e) => e.looseMatch).length}`,
    ]);
  });

  it('the clean-up banner reviews the stale entries: filter + selection + bulk bar focus, then removes only them after a confirm', async () => {
    const { user } = open();
    const rows = () => document.querySelectorAll('tbody tr[data-row-id]').length;
    const before = rows();
    expect(screen.getByText(`${stale.length} entries were not seen in the last scan (stale).`)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Review stale entries' }));
    expect(rows()).toBe(stale.length);
    const bar = screen.getByRole('region', { name: 'Actions on the selected entries' });
    await waitFor(() => expect(bar).toHaveFocus());
    expect(within(bar).getByText(`${stale.length} entries selected`)).toBeInTheDocument();
    await user.click(within(bar).getByRole('button', { name: `Remove ${stale.length} selected` }));
    const dialog = await screen.findByRole('alertdialog', { name: `Remove ${stale.length} entries from memory?` });
    expect(within(dialog).getByText(`In the selection: ${stale.length} stale.`)).toBeInTheDocument();
    expect(within(dialog).getByText(/Low risk/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(rows()).toBe(stale.length);
    await user.click(within(bar).getByRole('button', { name: `Remove ${stale.length} selected` }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: `Remove ${stale.length} entries` }));
    await waitFor(() => expect(rows()).toBe(MEMORY_ENTRIES.length - stale.length));
    expect(await screen.findByRole('button', { name: 'Undo' })).toBeInTheDocument();
    expect(before).toBe(MEMORY_ENTRIES.length);
    // no stale entries left: the suggestion is gone
    expect(screen.queryByText(/not seen in the last scan \(stale\)/)).toBeNull();
  });

  it('the clean-up banner is dismissible', async () => {
    const { user } = open();
    await user.click(screen.getByRole('button', { name: 'Dismiss the suggestion' }));
    expect(screen.queryByText(/not seen in the last scan \(stale\)/)).toBeNull();
  });

  it('bulk selection is labelled with the selection count; an active entry gets the strong consequence and Cancel focus; only the selection goes', async () => {
    const { user } = open();
    const active = MEMORY_ENTRIES.find((e) => e.status === 'active');
    const consumed = MEMORY_ENTRIES.find((e) => e.status === 'tempConsumed');
    await user.click(screen.getByRole('checkbox', { name: `Select the entry ${active?.ruleKey}` }));
    await user.click(screen.getByRole('checkbox', { name: `Select the entry ${consumed?.ruleKey}` }));
    const bar = screen.getByRole('region', { name: 'Actions on the selected entries' });
    expect(within(bar).queryByText(/not-active|only stale/i)).toBeNull();
    await user.click(within(bar).getByRole('button', { name: 'Remove 2 selected' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Remove 2 entries from memory?' });
    expect(dialog).toHaveTextContent(active?.ruleKey ?? '');
    expect(within(dialog).getByText('In the selection: 1 active, 1 temporary-consumed.')).toBeInTheDocument();
    expect(within(dialog).getByText(/1 of them is active: its finding will reappear as active in the next report/)).toBeInTheDocument();
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus());
    await user.click(within(dialog).getByRole('button', { name: 'Remove 2 entries' }));
    await waitFor(() => expect(document.querySelectorAll('tbody tr[data-row-id]').length).toBe(MEMORY_ENTRIES.length - 2));
    expect(screen.queryByRole('checkbox', { name: `Select the entry ${active?.ruleKey}` })).toBeNull();
    expect(screen.queryByRole('checkbox', { name: `Select the entry ${consumed?.ruleKey}` })).toBeNull();
  });

  it('selecting every row and removing says how the selection splits by status', async () => {
    const { user } = open();
    await user.click(screen.getByRole('checkbox', { name: 'Select all rows' }));
    const bar = screen.getByRole('region', { name: 'Actions on the selected entries' });
    await user.click(within(bar).getByRole('button', { name: `Remove ${MEMORY_ENTRIES.length} selected` }));
    const dialog = await screen.findByRole('alertdialog');
    const n = (s: string) => MEMORY_ENTRIES.filter((e) => e.status === s).length;
    expect(within(dialog).getByText(`In the selection: ${n('stale')} stale, ${n('active')} active, ${n('tempConsumed')} temporary-consumed.`)).toBeInTheDocument();
  });

  it('opens the detail drawer with history and removes from there', async () => {
    const { user } = open('?open=mem-001');
    const drawer = await screen.findByRole('dialog', { name: 'Memory entry details' });
    expect(within(drawer).getByText('History')).toBeInTheDocument();
    expect(within(drawer).getByText('Entry created')).toBeInTheDocument();
    expect(within(drawer).getByText(/was not seen in the latest scan/)).toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: 'Remove entry' }));
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
  });

  it('viewers can browse but not remove: no clean-up banner, no checkboxes', () => {
    open('?role=viewer');
    expect(screen.queryByRole('button', { name: 'Review stale entries' })).toBeNull();
    expect(screen.queryByText(/not seen in the last scan \(stale\)/)).toBeNull();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
  });
});

import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { EXCEPTIONS, FILTER_RULES, MEMORY_ENTRIES, PRODUCTS_WITHOUT_PUBLISHED, PRODUCT_BY_ID } from '../../mocks';
import { memoryTitle } from '../../mocks/ext-products';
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
    const temporary = EXCEPTIONS.filter((e) => e.temporary).length;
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

  it('says it lists PUBLISHED versions only, shows the Category column and no author, report version or exception date', () => {
    renderScreen(<Exceptions />, { route: '/mock/governance/exceptions', lang: 'en' });
    expect(screen.getByText(/latest published version of each product/)).toBeInTheDocument();
    expect(screen.getByText(/Drafts are not included/)).toBeInTheDocument();
    const headers = screen.getAllByRole('columnheader').map((h) => (h.textContent ?? '').trim());
    expect(headers).toEqual(expect.arrayContaining(['Kind', 'Finding', 'Severity', 'Category', 'Product', 'Reason', 'Published']));
    expect(headers.join('|')).not.toMatch(/Set by|Author|Report version/);
    expect(screen.queryByText(/report \d/i)).toBeNull();
  });

  it('lists products without a published version in a footnote (the legacy placeholder rows)', () => {
    renderScreen(<Exceptions />, { route: '/mock/governance/exceptions', lang: 'en' });
    const note = screen.getByTestId('no-published');
    expect(PRODUCTS_WITHOUT_PUBLISHED.length).toBeGreaterThan(0);
    for (const id of PRODUCTS_WITHOUT_PUBLISHED) expect(note).toHaveTextContent(PRODUCT_BY_ID.get(id)?.name ?? id);
    expect(note).toHaveTextContent('No published version, so there are no exceptions to show for');
  });

  it('models temporary as a flag on an excluded or acknowledged exception and filters by it', async () => {
    const { user } = renderScreen(<Exceptions />, { route: '/mock/governance/exceptions', lang: 'en' });
    const kinds = screen.getByRole('group', { name: 'Exception kind' });
    const temporary = EXCEPTIONS.filter((e) => e.temporary);
    expect(temporary.some((e) => e.kind === 'exclude') && temporary.some((e) => e.kind === 'acknowledge')).toBe(true);
    await user.click(within(kinds).getByRole('button', { name: new RegExp(String.raw`Temporary\s*${temporary.length}`) }));
    const rows = [...document.querySelectorAll('tbody tr')];
    expect(rows.length).toBe(Math.min(temporary.length, 15));
    for (const row of rows) expect(within(row as HTMLElement).getByText('Temporary')).toBeInTheDocument();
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

  it('shows the active count, how rules apply (and that import by ID applies none), the broken rule and the presets placeholder', () => {
    open('');
    const active = FILTER_RULES.filter((r) => r.active).length;
    expect(screen.getByText(`${active} of ${FILTER_RULES.length} active`)).toBeInTheDocument();
    expect(screen.getByText(/future Wiz imports and to server scans/)).toBeInTheDocument();
    expect(screen.getByText('Import by finding ID applies no filter rules.')).toBeInTheDocument();
    expect(screen.getAllByText('Invalid expression: skipped by scans')).toHaveLength(1);
    expect(screen.getByText('Rule presets')).toBeInTheDocument();
    expect(screen.getByText('Coming soon')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /preset/i })).toBeNull(); // no fake behaviour
  });

  it('keeps only the fields the backend stores: no hits, scope, note or author', async () => {
    const { user } = open('');
    const headers = screen.getAllByRole('columnheader').map((h) => (h.textContent ?? '').trim());
    expect(headers.join('|')).not.toMatch(/Hits|Scope/);
    expect(screen.queryByText(/findings excluded in the latest scan/)).toBeNull();
    expect(screen.queryByText(/Product:/)).toBeNull();
    await user.click(screen.getByRole('button', { name: 'New rule' }));
    const dialog = await screen.findByRole('dialog', { name: 'New filter rule' });
    expect(within(dialog).queryByLabelText(/^Scope/)).toBeNull();
    expect(within(dialog).queryByLabelText(/^Note/)).toBeNull();
    // the legacy path type is never offered for a NEW rule
    await user.click(within(dialog).getByRole('combobox', { name: /Field type/ }));
    expect(screen.queryByRole('option', { name: 'Path (legacy)' })).toBeNull();
  });

  it('keeps a legacy path rule as an editable, disableable, deletable legacy type', async () => {
    const { user } = open('?open=rule-013');
    const dialog = await screen.findByRole('dialog', { name: 'Edit filter rule' });
    expect(within(dialog).getByRole('combobox', { name: /Field type/ })).toHaveTextContent('Path (legacy)');
    expect(within(dialog).getByText(/Legacy rule: matches the file or secret path alone/)).toBeInTheDocument();
    expect(within(dialog).getByRole('textbox', { name: /Path pattern/ })).toHaveValue('vendor/');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const row = document.querySelector('[data-row-id="rule-013"]') as HTMLElement;
    expect(within(row).getByText('Path (legacy)')).toBeInTheDocument();
    await user.click(within(row).getByRole('switch'));
    expect(within(row).getByRole('switch')).not.toBeChecked();
    expect(within(row).getByRole('button', { name: /Delete the rule vendor\// })).toBeInTheDocument();
  });

  it('rejects a pair rule whose title and values together exceed 4000 characters (stored as one JSON text); 600 characters are fine', async () => {
    const { user } = open('?open=new');
    const dialog = await screen.findByRole('dialog', { name: 'New filter rule' });
    await user.click(within(dialog).getByRole('combobox', { name: /Field type/ }));
    await user.click(await screen.findByRole('option', { name: 'Title + path' }));
    fireEvent.change(within(dialog).getByRole('textbox', { name: /Title pattern/ }), { target: { value: 'a'.repeat(400) } });
    fireEvent.change(within(dialog).getByRole('textbox', { name: /^Path 1$/ }), { target: { value: 'b'.repeat(400) } });
    expect(within(dialog).queryByText(/limited to 4000 characters/)).toBeNull(); // 800 characters: fine
    for (let i = 2; i <= 12; i += 1) {
      await user.click(within(dialog).getByRole('button', { name: 'Add value' }));
      fireEvent.change(within(dialog).getByRole('textbox', { name: new RegExp(`^Path ${i}$`) }), { target: { value: String(i).padEnd(400, 'b') } });
    }
    expect(await within(dialog).findByText(/stored together as one JSON text, limited to 4000 characters/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Add rule' }));
    expect(within(dialog).getByText(/limited to 4000 characters/)).toBeInTheDocument(); // still open
  });

  it('a pair rule takes several values, each with its own method: add and remove rows', async () => {
    const { user } = open('?open=new');
    const dialog = await screen.findByRole('dialog', { name: 'New filter rule' });
    await user.click(within(dialog).getByRole('combobox', { name: /Field type/ }));
    await user.click(await screen.findByRole('option', { name: 'Title + path' }));
    expect(within(dialog).getAllByRole('textbox', { name: /^Path \d+$/ })).toHaveLength(1);
    expect(within(dialog).getByRole('button', { name: 'Remove value 1' })).toBeDisabled(); // the last value cannot be removed
    await user.click(within(dialog).getByRole('button', { name: 'Add value' }));
    expect(within(dialog).getAllByRole('textbox', { name: /^Path \d+$/ })).toHaveLength(2);
    await user.click(within(dialog).getByRole('combobox', { name: 'Method of value 2' }));
    await user.click(await screen.findByRole('option', { name: 'Regex' }));
    expect(within(dialog).getByRole('combobox', { name: 'Method of value 2' })).toHaveTextContent('Regex');
    expect(within(dialog).getByRole('combobox', { name: 'Method of value 1' })).not.toHaveTextContent('Regex');
    await user.click(within(dialog).getByRole('button', { name: 'Remove value 1' }));
    expect(within(dialog).getAllByRole('textbox', { name: /^Path \d+$/ })).toHaveLength(1);
    expect(within(dialog).getByRole('combobox', { name: 'Method of value 1' })).toHaveTextContent('Regex'); // the surviving row kept its method
  });

  it('patterns are shown LTR and the pattern inputs of the drawer are dir=ltr (one for single, two for pair types)', async () => {
    const { user } = open('');
    for (const pill of document.querySelectorAll('.mono-pill bdi')) expect(pill).toHaveAttribute('dir', 'ltr');
    await user.click(screen.getByRole('button', { name: 'New rule' }));
    const dialog = await screen.findByRole('dialog', { name: 'New filter rule' });
    const single = within(dialog).getByRole('textbox', { name: /Title pattern/ });
    expect(single).toHaveAttribute('dir', 'ltr');
    expect(within(dialog).queryByRole('textbox', { name: /^Path 1$/ })).toBeNull();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('edit of a pair rule shows both patterns, both LTR', async () => {
    open('?open=rule-004');
    const dialog = await screen.findByRole('dialog', { name: 'Edit filter rule' });
    const title = within(dialog).getByRole('textbox', { name: /Title pattern/ });
    const path = within(dialog).getByRole('textbox', { name: /^Path 1$/ });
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

  it('a broken regex can be switched off but not back on: the server (the mock hook) refuses, the switch stays off and a toast says why', async () => {
    const { user } = open('');
    const row = () => document.querySelector('[data-row-id="rule-007"]') as HTMLElement;
    const sw = () => within(row()).getByRole('switch');
    expect(sw()).toBeChecked();
    await user.click(sw()); // disable: accepted
    await waitFor(() => expect(sw()).not.toBeChecked());
    await user.click(sw()); // enable: refused (400 regex_unsafe)
    expect(await screen.findByText(/Enabling was refused/)).toBeInTheDocument();
    expect(sw()).not.toBeChecked();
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
  const rows = () => document.querySelectorAll('tbody tr[data-row-id]').length;
  const ofKind = (source: (typeof MEMORY_ENTRIES)[number]['source']) => MEMORY_ENTRIES.filter((e) => e.source === source);
  const firstPage = Math.min(MEMORY_ENTRIES.length, 20);

  it('shows summary cards (total + kinds), the explanatory banner and kind filters with counts', () => {
    open();
    const summary = screen.getByRole('group', { name: 'Memory summary' });
    expect(within(summary).getByText('Total entries')).toBeInTheDocument();
    expect(within(summary).getByText(String(MEMORY_ENTRIES.length))).toBeInTheDocument();
    expect(within(summary).getByText('Exclude')).toBeInTheDocument();
    expect(within(summary).getByText('Acknowledge')).toBeInTheDocument();
    expect(within(summary).getByText('Temporary')).toBeInTheDocument();
    expect(within(summary).getByText('Dropped')).toBeInTheDocument(); // the 4th backend kind
    expect(within(summary).getByText('silently dropped on the next import')).toBeInTheDocument();
    // no invented status / loose-match concepts
    expect(screen.queryByText(/Loose match|Stale/i)).toBeNull();
    expect(screen.queryByText('Last seen')).toBeNull();
    expect(screen.getByText('How memory works')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Entry kind' })).toBeInTheDocument();
  });

  it('the kind filter has counts backed by the stored source and narrows the table', async () => {
    const { user } = open();
    const chips = screen.getByRole('group', { name: 'Entry kind' });
    const label = (b: HTMLElement) => (b.textContent ?? '').replace(/(\D)(\d+)$/, '$1 $2');
    expect(within(chips).getAllByRole('button').map(label)).toEqual([
      `All ${MEMORY_ENTRIES.length}`,
      `Exclude ${ofKind('excepted').length}`,
      `Acknowledge ${ofKind('acknowledged').length}`,
      `Dropped ${ofKind('deleted').length}`,
      `Temporary ${ofKind('temp_excepted').length}`,
    ]);
    await user.click(within(chips).getByRole('button', { name: /^Dropped/ }));
    expect(rows()).toBe(ofKind('deleted').length);
    await user.click(within(chips).getByRole('button', { name: /^Dropped/ }));
    expect(rows()).toBe(firstPage);
  });

  it('the source filter lists the four backend sources', async () => {
    const { user } = open();
    await user.click(screen.getByRole('combobox', { name: 'Filter by source' }));
    for (const name of ['Exception', 'Acknowledged', 'Deleted', 'Temporary exception']) expect(await screen.findByRole('option', { name })).toBeInTheDocument();
  });

  it('explains the 2000-entry cap with the 429 copy and that unmatched entries live in the scan result, not here', () => {
    open();
    expect(screen.getByText(/at most 2,000 entries\. At the limit the server refuses a new one \(429, "Memory limit reached"\)/)).toBeInTheDocument();
    expect(screen.getByText(/reported in that scan's result and are not stored/)).toBeInTheDocument();
    expect(screen.queryByText('A product reached the memory limit')).toBeNull(); // no product is at the cap in the fixtures
  });

  it('has no clean-up banner and no remove-stale action', () => {
    open();
    expect(screen.queryByTestId('stale-cleanup-banner')).toBeNull();
    expect(screen.queryByRole('button', { name: /Remove stale|Review stale/ })).toBeNull();
  });

  it('bulk removal is labelled with the selection count, always a danger confirm that focuses Cancel; only the selection goes, with no Undo (the API cannot restore)', async () => {
    const { user } = open();
    const a = ofKind('excepted')[0];
    const b = ofKind('temp_excepted')[0];
    if (!a || !b) throw new Error('mock data needs an excepted and a temporary entry');
    await user.click(screen.getByRole('checkbox', { name: `Select the entry ${memoryTitle(a)}` }));
    await user.click(screen.getByRole('checkbox', { name: `Select the entry ${memoryTitle(b)}` }));
    const bar = screen.getByRole('region', { name: 'Actions on the selected entries' });
    await user.click(within(bar).getByRole('button', { name: 'Remove 2 selected' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Remove 2 entries from memory?' });
    expect(dialog).toHaveTextContent(memoryTitle(a));
    // removal also clears same-rule / same-source entries: the copy says "up to N", never exactly N
    expect(within(dialog).getByText(/also clears other entries with the same rule key and the same source in the same subscription, so the removal can reach up to 2 entries; it is never guaranteed to be exactly the 2 selected/)).toBeInTheDocument();
    expect(within(bar).getByTestId('bulk-sweep-hint')).toBeInTheDocument();
    expect(within(dialog).getByText('In the selection: Exclude: 1, Temporary: 1.')).toBeInTheDocument();
    expect(within(dialog).getByText(/Their findings will reappear as active in the next report/)).toBeInTheDocument();
    expect(within(dialog).queryByText(/of them are active|Low risk/)).toBeNull();
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus());
    await user.click(within(dialog).getByRole('button', { name: 'Remove 2 entries' }));
    await waitFor(() => expect(rows()).toBe(Math.min(MEMORY_ENTRIES.length - 2, 20)));
    expect(screen.queryByRole('checkbox', { name: `Select the entry ${memoryTitle(a)}` })).toBeNull();
    expect(await screen.findByText('2 entries removed')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('selecting every row and removing says how the selection splits by kind', async () => {
    const { user } = open();
    await user.click(screen.getByRole('checkbox', { name: 'Select all rows' }));
    const bar = screen.getByRole('region', { name: 'Actions on the selected entries' });
    await user.click(within(bar).getByRole('button', { name: `Remove ${firstPage} selected` }));
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(/^In the selection: Exclude: \d+/)).toBeInTheDocument();
  });

  it('opens the detail drawer with the kind, source, reason and the optional match key, and removes from there', async () => {
    const { user } = open('?open=mem-001');
    const drawer = await screen.findByRole('dialog', { name: 'Memory entry details' });
    expect(within(drawer).getByText('Match key')).toBeInTheDocument();
    expect(within(drawer).getByText('configurationfindings|svc-owner-role')).toBeInTheDocument();
    expect(within(drawer).getByText(/stays in the PDF with an exception banner/)).toBeInTheDocument();
    expect(within(drawer).queryByText(/History|Last seen|Created/)).toBeNull();
    await user.click(within(drawer).getByRole('button', { name: 'Remove entry' }));
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
  });

  it('the drawer omits the match key when the entry has none', async () => {
    open('?open=mem-002');
    const drawer = await screen.findByRole('dialog', { name: 'Memory entry details' });
    expect(within(drawer).queryByText('Match key')).toBeNull();
    expect(within(drawer).getByText(/hidden from the PDF/)).toBeInTheDocument();
  });

  it('viewers can browse but not remove: no checkboxes and no remove button in the drawer', async () => {
    open('?role=viewer&open=mem-001');
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    const drawer = await screen.findByRole('dialog', { name: 'Memory entry details' });
    expect(within(drawer).queryByRole('button', { name: 'Remove entry' })).toBeNull();
  });
});

"""One-off: revised governance memory tests (kept for the record)."""
p = 'src/screens/governance/governance.test.tsx'
s = open(p, encoding='utf-8', newline='').read()
nl = '\r\n' if '\r\n' in s else '\n'
s = s.replace('\r\n', '\n')
a = s.index("  it('removes stale entries only after a danger confirm")
b = s.index("  it('opens the detail drawer with history and removes from there'")
new = r'''  it('has no header "remove stale" action and no hidden select-only-stale control; the status filter has counts', () => {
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

'''
s = s[:a] + new + s[b:]
old = """  it('viewers can browse but not remove', () => {
    open('?role=viewer');
    expect(screen.queryByRole('button', { name: /Remove stale/ })).toBeNull();"""
assert old in s
s = s.replace(old, """  it('viewers can browse but not remove: no clean-up banner, no checkboxes', () => {
    open('?role=viewer');
    expect(screen.queryByRole('button', { name: 'Review stale entries' })).toBeNull();
    expect(screen.queryByText(/not seen in the last scan \\(stale\\)/)).toBeNull();""")
open(p, 'w', encoding='utf-8', newline='').write(s.replace('\n', nl))
print('ok')

"""One-off: replace the product memory bulk test with the revised memory tests (kept for the record)."""
p = 'src/screens/products/products.test.tsx'
s = open(p, encoding='utf-8', newline='').read()
nl = '\r\n' if '\r\n' in s else '\n'
s = s.replace('\r\n', '\n')
a = s.index("  it('bulk-removes stale entries after a danger confirmation; active entries are never touched'")
b = s.index("  it('mark reviewed turns a loose match")
new = r'''  const barOf = () => screen.findByTestId('bulk-bar');
  const pick = async (user: ReturnType<typeof userEvent.setup>, ...ids: string[]) => {
    for (const id of ids) await user.click(within(screen.getByTestId(`memory-row-${id}`)).getByRole('checkbox'));
  };

  it('has no hidden "select only the not-active" control; the status filter has counts and the header select-all is tri-state', async () => {
    const { user } = setup(MEMORY, 'en');
    await screen.findByText(T('scr.product-memory.help.title'));
    expect(screen.queryByText(/select all stale/i)).toBeNull();
    const chips = screen.getByRole('group', { name: T('scr.product-memory.filter.status') });
    expect(within(chips).getAllByRole('button').map((b) => b.textContent?.replace(/\s+/g, ' ').trim())).toEqual(['All 9', 'Active 6', 'Stale 2', 'Temporary consumed 1', 'Loosely matched 4']);
    const header = screen.getByRole('checkbox', { name: T('common.selectAll') });
    await pick(user, 'mem-008');
    expect(header).toHaveAttribute('aria-checked', 'mixed');
    await user.click(header);
    expect(header).toBeChecked();
    expect(within(await barOf()).getByText(T('scr.memory-ui.bulk.selected_other', { count: '9' }))).toBeInTheDocument();
    await user.click(header);
    expect(header).not.toBeChecked();
    expect(screen.queryByTestId('bulk-bar')).toBeNull();
    // the bulk action only ever targets what is visible: under the Stale chip that is the 2 stale rows
    await user.click(within(chips).getByRole('button', { name: /^Stale/ }));
    await user.click(header);
    expect(within(await barOf()).getByRole('button', { name: T('scr.memory-ui.bulk.remove_other', { count: '2' }) })).toBeInTheDocument();
  });

  it('the bulk action is labelled with the selection count and removes exactly the selection', async () => {
    const { user } = setup(MEMORY, 'en');
    await screen.findByText(T('scr.product-memory.help.title'));
    await pick(user, 'mem-001', 'mem-006');
    const bar = await barOf();
    expect(within(bar).getByRole('button', { name: 'Remove 2 selected' })).toBeInTheDocument();
    expect(within(bar).queryByText(/not-active|only stale/i)).toBeNull();
    await user.click(within(bar).getByRole('button', { name: 'Remove 2 selected' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Remove 2 entries from memory?' });
    expect(within(dialog).getByText('In the selection: 1 stale, 1 temporary-consumed.')).toBeInTheDocument();
    // stale and consumed only: the softer wording and no "reappear as active" warning
    expect(within(dialog).getByText(T('scr.memory-ui.confirm.lowRisk'))).toBeInTheDocument();
    expect(within(dialog).queryByText(/will reappear as active/)).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Remove 2 entries' }));
    await waitFor(() => expect(rowsOf()).toHaveLength(7));
    const left = useProductsStore.getState().memory.filter((m) => m.productId === 'payments-platform').map((m) => m.id);
    expect(left).not.toContain('mem-001');
    expect(left).not.toContain('mem-006');
    expect(left).toContain('mem-009'); // the other stale entry was not selected, so it stays
    expect(left).toHaveLength(7);
  });

  it('selecting everything summarises the statuses and warns, in a danger confirm that focuses Cancel, that active findings come back', async () => {
    const { user } = setup(MEMORY, 'en');
    await screen.findByText(T('scr.product-memory.help.title'));
    await user.click(screen.getByRole('checkbox', { name: T('common.selectAll') }));
    const bar = await barOf();
    await user.click(within(bar).getByRole('button', { name: 'Remove 9 selected' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Remove 9 entries from memory?' });
    expect(within(dialog).getByText('In the selection: 2 stale, 6 active, 1 temporary-consumed.')).toBeInTheDocument();
    expect(within(dialog).getByText(/6 of them are active: their findings will reappear as active in the next report/)).toBeInTheDocument();
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus());
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(rowsOf()).toHaveLength(9);
    expect(useProductsStore.getState().memory.filter((m) => m.productId === 'payments-platform')).toHaveLength(9);
  });

  it('the clean-up banner shows the stale count, applies the Stale filter, selects them and focuses the bulk bar; nothing is removed', async () => {
    const { user } = setup(MEMORY, 'en');
    await screen.findByText(T('scr.product-memory.help.title'));
    expect(screen.getByText('2 entries were not seen in the last scan (stale).')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Review stale entries' }));
    expect(rowsOf()).toHaveLength(2);
    const bar = await barOf();
    expect(within(bar).getByRole('button', { name: 'Remove 2 selected' })).toBeInTheDocument();
    await waitFor(() => expect(bar).toHaveFocus());
    expect(useProductsStore.getState().memory.filter((m) => m.productId === 'payments-platform')).toHaveLength(9);
    // deselecting one narrows the bulk action to the rest
    await pick(user, 'mem-001');
    expect(within(bar).getByRole('button', { name: 'Remove 1 selected' })).toBeInTheDocument();
  });

  it('the clean-up banner is dismissible', async () => {
    const { user } = setup(MEMORY, 'en');
    await screen.findByText(T('scr.product-memory.help.title'));
    await user.click(screen.getByRole('button', { name: 'Dismiss the suggestion' }));
    expect(screen.queryByText(/not seen in the last scan \(stale\)/)).toBeNull();
  });

  it('shows no clean-up banner at all when there are no stale entries', async () => {
    act(() => useProductsStore.getState().removeMemory(['mem-001', 'mem-009']));
    setup(MEMORY, 'en');
    await screen.findByText(T('scr.product-memory.help.title'));
    expect(rowsOf()).toHaveLength(7);
    expect(screen.queryByText(/not seen in the last scan \(stale\)/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Review stale entries' })).toBeNull();
  });

'''
s = s[:a] + new + s[b:]
old = """  it('is read-only for viewers: no selection, no edit or remove', async () => {
    const { user } = setup(`${MEMORY}?role=viewer`);
    await screen.findByText(T('scr.product-memory.help.title'));
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);"""
assert old in s
s = s.replace(old, """  it('is read-only for viewers: no selection, no clean-up banner, no edit or remove', async () => {
    const { user } = setup(`${MEMORY}?role=viewer`);
    await screen.findByText(T('scr.product-memory.help.title'));
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: T('scr.memory-ui.cleanup.review') })).toBeNull();
    expect(screen.queryByTestId('bulk-bar')).toBeNull();""")
open(p, 'w', encoding='utf-8', newline='').write(s.replace('\n', nl))
print('ok')

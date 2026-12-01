import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePrefs } from '../../lib/prefs';
import { DataTable, type DataTableColumn, type DataTableProps } from './DataTable';

interface Row {
  id: string;
  name: string;
  sev: 'critical' | 'high' | 'low';
}

const DATA: Row[] = Array.from({ length: 30 }, (_, i) => ({
  id: `R-${String(i + 1).padStart(2, '0')}`,
  name: `Name ${String.fromCharCode(90 - (i % 26))}${i}`,
  sev: i < 4 ? 'critical' : i < 14 ? 'high' : 'low',
}));

const COLUMNS: DataTableColumn<Row>[] = [
  { id: 'id', header: 'ID', width: '80px', sortValue: (r) => r.id, cell: (r) => <span>{r.id}</span> },
  { id: 'name', header: 'Name', sortValue: (r) => r.name, cell: (r) => <span>{r.name}</span> },
];

// jsdom has no layout: give the virtualizer a viewport.
const protoHeight = Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight');
const protoWidth = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth');
beforeAll(() => {
  Object.defineProperty(Element.prototype, 'clientHeight', { configurable: true, get: () => 900 });
  Object.defineProperty(Element.prototype, 'clientWidth', { configurable: true, get: () => 900 });
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  Element.prototype.scrollTo = () => undefined;
});
afterAll(() => {
  if (protoHeight) Object.defineProperty(Element.prototype, 'clientHeight', protoHeight);
  if (protoWidth) Object.defineProperty(Element.prototype, 'clientWidth', protoWidth);
});
beforeEach(() => {
  act(() => usePrefs.setState({ lang: 'en' }));
});

function Harness(props: Partial<DataTableProps<Row>>) {
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  return (
    <DataTable<Row>
      ariaLabel="Findings"
      data={DATA}
      columns={COLUMNS}
      getRowId={(r) => r.id}
      selectable
      selectedIds={selected}
      onSelectedIdsChange={setSelected}
      {...props}
    />
  );
}

const rowIds = () => [...document.querySelectorAll('[data-row-id]')].map((r) => r.getAttribute('data-row-id'));
const checkbox = (id: string) => screen.getByRole('checkbox', { name: `Select row ${id}` });

describe('DataTable', () => {
  it('renders a labelled grid with a virtualized window of rows', () => {
    render(<Harness />);
    const grid = screen.getByRole('grid', { name: 'Findings' });
    expect(grid).toHaveAttribute('aria-multiselectable', 'true');
    expect(grid).toHaveAttribute('aria-rowcount', '31');
    expect(rowIds()[0]).toBe('R-01');
  });

  it('selects a range with shift+click', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(checkbox('R-02'));
    await user.keyboard('{Shift>}');
    await user.click(checkbox('R-05'));
    await user.keyboard('{/Shift}');
    const checked = screen.getAllByRole('checkbox', { checked: true }).map((c) => c.getAttribute('aria-label'));
    expect(checked).toEqual(['Select row R-02', 'Select row R-03', 'Select row R-04', 'Select row R-05']);
  });

  it('select-all is indeterminate for a partial selection and toggles all / none', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const all = screen.getByRole('checkbox', { name: 'Select all rows' }) as HTMLInputElement;
    expect(all.indeterminate).toBe(false);
    await user.click(checkbox('R-01'));
    expect(all.indeterminate).toBe(true);
    await user.click(all);
    expect(all.indeterminate).toBe(false);
    expect(all.checked).toBe(true);
    expect(checkbox('R-07')).toBeChecked();
    await user.click(all);
    expect(all.checked).toBe(false);
    expect(checkbox('R-07')).not.toBeChecked();
  });

  it('sort toggles ascending, descending, then back to source order', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const header = screen.getByRole('columnheader', { name: /Name/ });
    const button = within(header).getByRole('button');
    expect(header).toHaveAttribute('aria-sort', 'none');
    await user.click(button);
    expect(header).toHaveAttribute('aria-sort', 'ascending');
    const asc = rowIds();
    expect(asc[0]).not.toBe('R-01');
    await user.click(button);
    expect(header).toHaveAttribute('aria-sort', 'descending');
    expect(rowIds()[0]).not.toBe(asc[0]);
    await user.click(button);
    expect(header).toHaveAttribute('aria-sort', 'none');
    expect(rowIds()[0]).toBe('R-01');
  });

  it('keyboard: J/K move the active row, X toggles selection, Enter activates, Escape clears', async () => {
    const user = userEvent.setup();
    const onActivate = vi.fn();
    render(<Harness onRowActivate={onActivate} />);
    const grid = screen.getByRole('grid');
    grid.focus();
    await user.keyboard('j');
    const first = grid.getAttribute('aria-activedescendant');
    expect(first).toBeTruthy();
    expect(document.getElementById(first as string)).toHaveAttribute('data-row-id', 'R-01');
    await user.keyboard('jj');
    expect(document.getElementById(grid.getAttribute('aria-activedescendant') as string)).toHaveAttribute('data-row-id', 'R-03');
    await user.keyboard('k');
    expect(document.getElementById(grid.getAttribute('aria-activedescendant') as string)).toHaveAttribute('data-row-id', 'R-02');
    await user.keyboard('x');
    expect(checkbox('R-02')).toBeChecked();
    await user.keyboard('{ArrowDown}x');
    expect(checkbox('R-03')).toBeChecked();
    await user.keyboard('{Enter}');
    expect(onActivate).toHaveBeenCalledWith(expect.objectContaining({ id: 'R-03' }));
    await user.keyboard('{Escape}');
    expect(screen.queryAllByRole('checkbox', { checked: true })).toHaveLength(0);
  });

  it('shift+arrow extends the selection and Ctrl+A selects everything', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    screen.getByRole('grid').focus();
    await user.keyboard('j');
    await user.keyboard('{Shift>}{ArrowDown}{ArrowDown}{/Shift}');
    expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(3);
    await user.keyboard('{Control>}a{/Control}');
    expect((screen.getByRole('checkbox', { name: 'Select all rows' }) as HTMLInputElement).checked).toBe(true);
  });

  it('shortcuts typed in other controls do not move the table', async () => {
    const user = userEvent.setup();
    render(
      <>
        <input aria-label="query" />
        <Harness globalShortcuts />
      </>,
    );
    await user.click(screen.getByLabelText('query'));
    await user.keyboard('jjj');
    expect(screen.getByRole('grid')).not.toHaveAttribute('aria-activedescendant');
  });

  it('groups rows with a header showing the count, and "n of total" when totals are known', () => {
    render(
      <Harness
        groupBy={{
          getKey: (r) => r.sev,
          order: ['critical', 'high', 'low'],
          renderLabel: (k) => <span>{k}</span>,
          totals: { critical: 6, high: 10, low: 16 },
        }}
      />,
    );
    const rows = screen.getAllByRole('row');
    const headers = rows.filter((r) => !r.hasAttribute('data-row-id') && /critical|high|low/.test(r.textContent ?? ''));
    expect(headers[0]).toHaveTextContent('critical');
    expect(headers[0]).toHaveTextContent('4 of 6');
    expect(headers[1]).toHaveTextContent('high');
    expect(headers[1]).toHaveTextContent('10');
    expect(headers[1]).not.toHaveTextContent('of');
  });

  it('shows an empty state and a busy skeleton', () => {
    const { rerender } = render(<Harness data={[]} emptyState={<p>Nothing here</p>} />);
    expect(screen.getByText('Nothing here')).toBeInTheDocument();
    rerender(<Harness loading />);
    expect(screen.getByRole('grid')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('Loading');
    expect(document.querySelectorAll('[data-row-id]')).toHaveLength(0);
  });

  it('marks dimmed rows and draws the edge bar slot', () => {
    render(<Harness isRowDimmed={(r) => r.id === 'R-01'} rowEdge={() => 'bg-sev-high-solid'} />);
    expect(document.querySelector('[data-row-id="R-01"]')).toHaveAttribute('data-dimmed', 'true');
    expect(document.querySelector('[data-row-id="R-02"]')).not.toHaveAttribute('data-dimmed');
    expect(document.querySelector('[data-row-id="R-01"] .bg-sev-high-solid')).toBeInTheDocument();
  });

  it('row states: every row is a .row-state; dimmed rows do not reuse the group-header surface; selected rows expose the state attributes the CSS keys on', async () => {
    const user = userEvent.setup();
    render(<Harness isRowDimmed={(r) => r.id === 'R-03'} rowEdge={() => 'bg-sev-high-solid'} />);
    const row = (id: string) => document.querySelector(`[data-row-id="${id}"]`) as HTMLElement;
    for (const id of ['R-01', 'R-03']) expect(row(id)).toHaveClass('row-state');
    // dimmed: dashed rule + dimmed text, and no hand-written bg (the surface comes from .row-state[data-dimmed])
    expect(row('R-03')).toHaveClass('border-dashed', 'text-dimmed');
    expect(row('R-03').className.split(' ').filter((c) => c === 'bg-sunken' || c.startsWith('hover:bg-'))).toEqual([]);
    expect(row('R-01')).toHaveClass('text-ink');
    // an edge bar shifts the state indicator inward so the severity edge stays visible
    expect(row('R-01')).toHaveClass('[--row-bar-offset:3px]');
    // selected via checkbox and via active row
    expect(row('R-01')).not.toHaveAttribute('data-selected');
    await user.click(checkbox('R-01'));
    expect(row('R-01')).toHaveAttribute('aria-selected', 'true');
    expect(row('R-01')).toHaveAttribute('data-selected', 'true');
    await user.click(row('R-02'));
    expect(row('R-02')).toHaveAttribute('aria-current', 'true');
  });

  it('group headers are bars: .row-group, no checkbox, no row class, not reachable as a row id', () => {
    render(
      <Harness
        groupBy={{ getKey: (r) => r.sev, order: ['critical', 'high', 'low'], renderLabel: (k) => <span>{k}</span> }}
      />,
    );
    const header = document.querySelector('[data-group-header="critical"]') as HTMLElement;
    expect(header).toBeInTheDocument();
    expect(header).toHaveClass('row-group');
    expect(header).not.toHaveClass('row-state');
    expect(header.className).not.toMatch(/hover:/);
    expect(within(header).queryByRole('checkbox')).toBeNull();
    expect(header).not.toHaveAttribute('data-row-id');
  });
});

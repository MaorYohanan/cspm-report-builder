import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type DragEvent as ReactDragEvent, type ReactNode } from 'react';
import { createColumnHelper, createSortedRowModel, rowSortingFeature, sortFn_alphanumeric, sortFn_basic, tableFeatures, useTable, type Row, type SortingState } from '@tanstack/react-table';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useI18n } from '../../i18n';
import { Icon } from '../layout/Icon';
import { cx } from '../shared/cx';
import { Skeleton } from './Feedback';
import { isTypingTarget } from '../shared/isTypingTarget';
import { useControllable } from '../shared/useControllable';
import { useRowHeight } from './hooks';

const features = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic },
});

export interface DataTableColumn<T extends object> {
  id: string;
  /** Header content (also the accessible column name). */
  header: ReactNode;
  /** Cell renderer. */
  cell: (row: T) => ReactNode;
  /** Makes the column sortable by this value. */
  sortValue?: (row: T) => string | number;
  /** CSS grid track, e.g. `92px` or `minmax(0,1fr)` (default). */
  width?: string;
  align?: 'start' | 'center' | 'end';
  cellClassName?: string;
}

export interface GroupHeaderInfo {
  key: string;
  count: number;
  /** Count before filtering, when known (`groupBy.totals`). */
  total?: number;
  selected: number;
}

export interface DataTableGroupBy<T extends object> {
  getKey: (row: T) => string;
  /** Group label (e.g. a SeverityBadge). */
  renderLabel: (key: string) => ReactNode;
  /** Explicit group order; otherwise groups appear in first-seen order of the sorted rows. */
  order?: readonly string[];
  /** Unfiltered group sizes, enabling the "n of total" count. */
  totals?: Readonly<Record<string, number>>;
}

export interface DataTableProps<T extends object> {
  data: T[];
  columns: DataTableColumn<T>[];
  getRowId: (row: T) => string;
  /** Accessible name of the table. */
  ariaLabel: string;
  /** Per-row accessible label used by the row checkbox (defaults to the row id). */
  getRowLabel?: (row: T) => string;
  selectable?: boolean;
  selectedIds?: ReadonlySet<string>;
  onSelectedIdsChange?: (ids: ReadonlySet<string>) => void;
  activeId?: string | null;
  onActiveIdChange?: (id: string | null) => void;
  /** Enter on the active row, or double-click. */
  onRowActivate?: (row: T) => void;
  defaultSorting?: SortingState;
  onSortingChange?: (sorting: SortingState) => void;
  groupBy?: DataTableGroupBy<T>;
  /** Tailwind background class for the per-row edge bar at the inline-start (e.g. severity colour). */
  rowEdge?: (row: T) => string | undefined;
  isRowDimmed?: (row: T) => boolean;
  loading?: boolean;
  /** Shown when there are no rows and not loading. */
  emptyState?: ReactNode;
  /** Also react to J/K/X/arrows when focus is elsewhere on the page (not while typing). */
  globalShortcuts?: boolean;
  /** Override the density-driven row height (px). */
  rowHeight?: number;
  /** Makes the column headers draggable: called with the dragged column id and the id of the header it was dropped on. */
  onColumnReorder?: (fromId: string, toId: string) => void;
  /** Control rendered in an extra narrow column at the inline-end of the header row (e.g. a column-settings button). */
  headerAction?: ReactNode;
  className?: string;
}

const HEADER_ACTION_W = '36px';

type RowT<T extends object> = Row<typeof features, T>;
type Item<T extends object> = { kind: 'group'; key: string; count: number; total?: number } | { kind: 'row'; row: RowT<T>; groupKey?: string };

const GROUP_H = 34;
const SKELETON_ROWS = 8;
const ALIGN = { start: 'justify-start text-start', center: 'justify-center text-center', end: 'justify-end text-end' } as const;

function SortHeader({ children, sorted, onClick, align }: { children: ReactNode; sorted: false | 'asc' | 'desc'; onClick: () => void; align: keyof typeof ALIGN }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx('flex min-h-8 w-full items-center gap-1 rounded-sm text-xs font-semibold text-muted hover:text-heading', ALIGN[align])}
    >
      {children}
      <Icon name={sorted === 'asc' ? 'arrow-up' : sorted === 'desc' ? 'arrow-down' : 'sort'} width={12} height={12} className={sorted ? 'text-heading' : 'text-subtle'} />
    </button>
  );
}

interface DataRowProps<T extends object> {
  domId: string;
  id: string;
  original: T;
  ariaRowIndex: number;
  start: number;
  size: number;
  selectable: boolean;
  isActive: boolean;
  isSelected: boolean;
  dimmed: boolean;
  edge: string | undefined;
  label: string;
  columns: DataTableColumn<T>[];
  template: string;
  onActivateRow: (id: string) => void;
  onToggle: (id: string, checked: boolean, shift: boolean) => void;
  onOpen: ((row: T) => void) | undefined;
}

/** One body row. Memoized: while scrolling, rows that stay on screen keep identical props and are not re-rendered. */
function DataRowInner<T extends object>({ domId, id, original, ariaRowIndex, start, size, selectable, isActive, isSelected, dimmed, edge, label, columns, template, onActivateRow, onToggle, onOpen }: DataRowProps<T>) {
  const { t } = useI18n();
  return (
    <div
      id={domId}
      role="row"
      aria-rowindex={ariaRowIndex}
      aria-selected={selectable ? isSelected : undefined}
      aria-current={isActive ? 'true' : undefined}
      data-row-id={id}
      data-dimmed={dimmed ? 'true' : undefined}
      data-selected={isSelected ? 'true' : undefined}
      onClick={() => onActivateRow(id)}
      onDoubleClick={onOpen ? () => onOpen(original) : undefined}
      // Surface, bar and outline per state come from .row-state (src/styles/rows.css): hover = wash + thin bar,
      // selected / active = tint + heavy accent bar, dimmed = recessed surface + dashed rule. No bg-* classes here on purpose.
      className={cx(
        'row-state absolute inset-x-0 top-0 grid cursor-default items-center gap-x-3 border-b border-hairline ps-3 pe-3 group-focus-visible/grid:aria-[current=true]:ring-2 group-focus-visible/grid:aria-[current=true]:ring-focus group-focus-visible/grid:aria-[current=true]:ring-inset',
        dimmed ? 'border-dashed text-dimmed' : 'text-ink',
        edge && '[--row-bar-offset:3px]',
      )}
      style={{ blockSize: size, transform: `translateY(${start}px)`, gridTemplateColumns: template }}
    >
      {edge && <span aria-hidden="true" className={cx('absolute inset-y-0 start-0 w-[3px]', edge)} />}
      {selectable && (
        <div role="gridcell" className="flex items-center">
          <input
            type="checkbox"
            tabIndex={-1}
            className="size-4 accent-accent"
            aria-label={`${t('common.selectRow')} ${label}`}
            checked={isSelected}
            onClick={(e) => e.stopPropagation()}
            onChange={(e) => {
              onToggle(id, e.target.checked, 'shiftKey' in e.nativeEvent && (e.nativeEvent as MouseEvent).shiftKey === true);
            }}
          />
        </div>
      )}
      {columns.map((c) => (
        <div key={c.id} role="gridcell" className={cx('flex min-w-0', ALIGN[c.align ?? 'start'], c.cellClassName)}>
          {c.cell(original)}
        </div>
      ))}
    </div>
  );
}
const DataRow = memo(DataRowInner) as typeof DataRowInner;

/**
 * Virtualized, sortable, selectable grid (TanStack Table + Virtual). Generic over the row type; columns are defined by
 * the caller. Keyboard (when the grid has focus, or anywhere with `globalShortcuts`): J/ArrowDown and K/ArrowUp move
 * the active row (Shift extends the selection), X/Space toggles it, Enter activates, Home/End jump, Ctrl+A selects all.
 * J/K/X also match the physical keys, so they work with a Hebrew keyboard layout. The active row is exposed with
 * aria-activedescendant (no roving tabindex: 3,000 rows would be 3,000 tab stops).
 */
export function DataTable<T extends object>({
  data,
  columns,
  getRowId,
  ariaLabel,
  getRowLabel,
  selectable,
  selectedIds,
  onSelectedIdsChange,
  activeId,
  onActiveIdChange,
  onRowActivate,
  defaultSorting = [],
  onSortingChange,
  groupBy,
  rowEdge,
  isRowDimmed,
  loading,
  emptyState,
  globalShortcuts,
  rowHeight,
  onColumnReorder,
  headerAction,
  className,
}: DataTableProps<T>) {
  const { t, n } = useI18n();
  const uid = useId();
  const [dragCol, setDragCol] = useState<string | null>(null);
  const [overCol, setOverCol] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const selectAllRef = useRef<HTMLInputElement>(null);
  const anchorRef = useRef<string | null>(null);
  const densityH = useRowHeight();
  const rowH = rowHeight ?? densityH;

  const [selected, setSelected] = useControllable<ReadonlySet<string>>(selectedIds, new Set<string>(), onSelectedIdsChange);
  const [active, setActive] = useControllable<string | null>(activeId, null, onActiveIdChange);
  const [sorting, setSortingState] = useState<SortingState>(defaultSorting);
  const setSorting = useCallback(
    (next: SortingState) => {
      setSortingState(next);
      onSortingChange?.(next);
    },
    [onSortingChange],
  );

  const tableColumns = useMemo(() => {
    const helper = createColumnHelper<typeof features, T>();
    return helper.columns(
      columns.map((c) =>
        c.sortValue
          ? helper.accessor((row: T) => c.sortValue?.(row) ?? '', { id: c.id, sortFn: 'alphanumeric' })
          : helper.display({ id: c.id, enableSorting: false }),
      ),
    );
  }, [columns]);

  const table = useTable({
    features,
    columns: tableColumns,
    data,
    getRowId: (row) => getRowId(row),
    state: { sorting },
    onSortingChange: (updater) => setSorting(typeof updater === 'function' ? updater(sorting) : updater),
  });

  const rows = table.getRowModel().rows;

  const items = useMemo<Item<T>[]>(() => {
    if (!groupBy) return rows.map((row) => ({ kind: 'row', row }));
    const buckets = new Map<string, RowT<T>[]>();
    for (const row of rows) {
      const k = groupBy.getKey(row.original);
      const b = buckets.get(k);
      if (b) b.push(row);
      else buckets.set(k, [row]);
    }
    const keys = [...buckets.keys()];
    if (groupBy.order) {
      const rank = (k: string) => {
        const i = groupBy.order?.indexOf(k) ?? -1;
        return i < 0 ? Number.MAX_SAFE_INTEGER : i;
      };
      keys.sort((a, b) => rank(a) - rank(b));
    }
    const out: Item<T>[] = [];
    for (const k of keys) {
      const bucket = buckets.get(k) ?? [];
      const total = groupBy.totals?.[k];
      out.push({ kind: 'group', key: k, count: bucket.length, ...(total !== undefined ? { total } : {}) });
      for (const row of bucket) out.push({ kind: 'row', row, groupKey: k });
    }
    return out;
  }, [rows, groupBy]);

  // Display order of row ids (grouping may reorder) and item index per row id.
  const { orderedIds, itemIndexById } = useMemo(() => {
    const ids: string[] = [];
    const map = new Map<string, number>();
    items.forEach((it, i) => {
      if (it.kind === 'row') {
        ids.push(it.row.id);
        map.set(it.row.id, i);
      }
    });
    return { orderedIds: ids, itemIndexById: map };
  }, [items]);

  const groupSelected = useMemo(() => {
    const m = new Map<string, number>();
    if (!groupBy) return m;
    for (const it of items) if (it.kind === 'row' && it.groupKey !== undefined && selected.has(it.row.id)) m.set(it.groupKey, (m.get(it.groupKey) ?? 0) + 1);
    return m;
  }, [items, selected, groupBy]);

  // React Compiler lint flags useVirtualizer (returns unmemoizable functions): the component is simply not auto-memoized.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => (items[i]?.kind === 'group' ? GROUP_H : rowH),
    getItemKey: (i) => {
      const it = items[i];
      return it ? (it.kind === 'group' ? `g:${it.key}` : `r:${it.row.id}`) : i;
    },
    overscan: 5,
  });
  useEffect(() => {
    virtualizer.measure();
  }, [rowH, groupBy, virtualizer]);

  // Group header content: label (e.g. severity badge) + count (+ selected count). A bar, not a row: no hover, no checkbox.
  const groupBar = (it: Extract<Item<T>, { kind: 'group' }>) => {
    const sel = groupSelected.get(it.key) ?? 0;
    return (
      <>
        {groupBy?.renderLabel(it.key)}
        <span className="text-xs font-semibold tracking-wide text-muted uppercase tabular-nums">
          {it.total !== undefined && it.total !== it.count ? t('kit.data.table.groupOf', { count: n(it.count), total: n(it.total) }) : n(it.count)}
        </span>
        {sel > 0 && <span className="text-xs font-semibold text-accent tabular-nums">{t('kit.data.table.groupSelected', { count: n(sel) })}</span>}
      </>
    );
  };

  // Sticky group bar: which group is at the top of the viewport, and has its real header scrolled out?
  const groupLayout = useMemo(() => {
    const starts: number[] = [];
    const headerOf: number[] = [];
    let y = 0;
    let header = -1;
    items.forEach((it, i) => {
      starts.push(y);
      if (it.kind === 'group') header = i;
      headerOf.push(header);
      y += it.kind === 'group' ? GROUP_H : rowH;
    });
    return { starts, headerOf };
  }, [items, rowH]);
  const scrollTop = virtualizer.scrollOffset ?? 0;
  const topItem = virtualizer.getVirtualItems().find((v) => v.end > scrollTop);
  const stickyIndex = groupBy && topItem ? (groupLayout.headerOf[topItem.index] ?? -1) : -1;
  const stickyItem = stickyIndex >= 0 ? items[stickyIndex] : undefined;
  const sticky = stickyItem && stickyItem.kind === 'group' && scrollTop > (groupLayout.starts[stickyIndex] ?? 0) ? stickyItem : null;

  const selectedCount = selected.size;
  const allSelected = orderedIds.length > 0 && selectedCount >= orderedIds.length && orderedIds.every((id) => selected.has(id));
  const someSelected = selectedCount > 0 && !allSelected;
  useEffect(() => {
    if (selectAllRef.current) selectAllRef.current.indeterminate = someSelected;
  }, [someSelected]);

  const toggleAll = () => setSelected(allSelected ? new Set<string>() : new Set(orderedIds));

  const selectRange = useCallback(
    (from: string, to: string, value: boolean) => {
      const a = orderedIds.indexOf(from);
      const b = orderedIds.indexOf(to);
      if (a < 0 || b < 0) return false;
      const next = new Set(selected);
      for (const id of orderedIds.slice(Math.min(a, b), Math.max(a, b) + 1)) {
        if (value) next.add(id);
        else next.delete(id);
      }
      setSelected(next);
      return true;
    },
    [orderedIds, selected, setSelected],
  );

  const toggleRow = useCallback(
    (id: string, value: boolean, shift: boolean) => {
      const anchor = anchorRef.current;
      if (!(shift && anchor && anchor !== id && selectRange(anchor, id, value))) {
        const next = new Set(selected);
        if (value) next.add(id);
        else next.delete(id);
        setSelected(next);
      }
      anchorRef.current = id;
    },
    [selected, selectRange, setSelected],
  );

  // Row callbacks are kept referentially stable (latest closure via ref) so memoized rows are not invalidated.
  const toggleRowRef = useRef(toggleRow);
  const setActiveRef = useRef(setActive);
  useEffect(() => {
    toggleRowRef.current = toggleRow;
    setActiveRef.current = setActive;
  });
  const onToggle = useCallback((id: string, checked: boolean, shift: boolean) => {
    toggleRowRef.current(id, checked, shift);
    scrollRef.current?.focus({ preventScroll: true });
  }, []);
  const onRowClick = useCallback((id: string) => {
    setActiveRef.current(id);
    anchorRef.current = id;
  }, []);

  const moveTo = useCallback(
    (id: string) => {
      setActive(id);
      const idx = itemIndexById.get(id);
      if (idx !== undefined) virtualizer.scrollToIndex(idx, { align: 'auto' });
    },
    [itemIndexById, setActive, virtualizer],
  );

  const move = useCallback(
    (delta: number | 'first' | 'last', extend: boolean) => {
      if (orderedIds.length === 0) return;
      const cur = active ? orderedIds.indexOf(active) : -1;
      const target = delta === 'first' ? 0 : delta === 'last' ? orderedIds.length - 1 : Math.max(0, Math.min(orderedIds.length - 1, (cur < 0 ? (delta > 0 ? -1 : orderedIds.length) : cur) + delta));
      const id = orderedIds[target];
      if (id === undefined) return;
      if (extend && selectable) {
        const anchor = anchorRef.current ?? active ?? id;
        selectRange(anchor, id, true);
        anchorRef.current = anchor;
      }
      moveTo(id);
    },
    [active, moveTo, orderedIds, selectRange, selectable],
  );

  const handleKey = useCallback(
    (e: KeyboardEvent | React.KeyboardEvent) => {
      if (e.altKey) return;
      const key = e.key;
      const code = e.code;
      if (e.ctrlKey || e.metaKey) {
        if (selectable && (key.toLowerCase() === 'a' || code === 'KeyA')) {
          e.preventDefault();
          setSelected(new Set(orderedIds));
        }
        return;
      }
      if (key === 'ArrowDown' || key === 'j' || key === 'J' || code === 'KeyJ') {
        e.preventDefault();
        move(1, e.shiftKey);
      } else if (key === 'ArrowUp' || key === 'k' || key === 'K' || code === 'KeyK') {
        e.preventDefault();
        move(-1, e.shiftKey);
      } else if (key === 'Home') {
        e.preventDefault();
        move('first', e.shiftKey);
      } else if (key === 'End') {
        e.preventDefault();
        move('last', e.shiftKey);
      } else if (selectable && active && (key === 'x' || key === 'X' || code === 'KeyX' || key === ' ')) {
        e.preventDefault();
        toggleRow(active, !selected.has(active), false);
      } else if (key === 'Enter' && active) {
        const row = rows.find((r) => r.id === active);
        if (row && onRowActivate) {
          e.preventDefault();
          onRowActivate(row.original);
        }
      } else if (key === 'Escape') {
        if (selectedCount > 0) setSelected(new Set());
        else if (active) setActive(null);
      }
    },
    [active, move, onRowActivate, orderedIds, rows, selectable, selected, selectedCount, setActive, setSelected, toggleRow],
  );

  useEffect(() => {
    if (!globalShortcuts) return;
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target) || scrollRef.current?.contains(e.target as Node)) return;
      if (e.target instanceof HTMLElement && e.target.closest('[role="dialog"],[role="menu"],button,a,[role="tab"]')) return;
      handleKey(e);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [globalShortcuts, handleKey]);

  const sortOf = (id: string): false | 'asc' | 'desc' => {
    const s = sorting.find((x) => x.id === id);
    return s ? (s.desc ? 'desc' : 'asc') : false;
  };
  // none -> asc -> desc -> none
  const toggleSort = (id: string) => {
    const cur = sortOf(id);
    setSorting(cur === false ? [{ id, desc: false }] : cur === 'asc' ? [{ id, desc: true }] : []);
  };

  const template = `${selectable ? '40px ' : ''}${columns.map((c) => c.width ?? 'minmax(0,1fr)').join(' ')}${headerAction ? ` ${HEADER_ACTION_W}` : ''}`;
  const colCount = columns.length + (selectable ? 1 : 0) + (headerAction ? 1 : 0);
  const endDrag = () => {
    setDragCol(null);
    setOverCol(null);
  };
  const rowId = (id: string) => `${uid}-r-${id}`;
  const showEmpty = !loading && rows.length === 0;

  return (
    <div className={cx('flex min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border border-hairline bg-surface', className)}>
      {loading && (
        <span role="status" className="sr-only">
          {t('common.loading')}
        </span>
      )}
      <div
        ref={scrollRef}
        role="grid"
        tabIndex={0}
        aria-label={ariaLabel}
        aria-rowcount={items.length + 1}
        aria-colcount={colCount}
        aria-multiselectable={selectable ? true : undefined}
        aria-busy={loading ? true : undefined}
        aria-activedescendant={active && itemIndexById.has(active) ? rowId(active) : undefined}
        aria-keyshortcuts="j k x"
        onKeyDown={(e) => {
          if (e.target === e.currentTarget) handleKey(e);
        }}
        className="group/grid relative min-h-0 flex-1 overflow-auto focus-visible:outline-offset-[-3px]"
      >
        <div role="rowgroup" className="sticky top-0 z-sticky border-b border-hairline bg-surface">
          <div role="row" aria-rowindex={1} className="grid h-9 items-center gap-x-3 ps-3 pe-3" style={{ gridTemplateColumns: template }}>
            {selectable && (
              <div role="columnheader" className="flex items-center">
                <input
                  ref={selectAllRef}
                  type="checkbox"
                  className="size-4 accent-accent"
                  aria-label={t('common.selectAll')}
                  checked={allSelected}
                  disabled={orderedIds.length === 0}
                  onChange={toggleAll}
                />
              </div>
            )}
            {columns.map((c) => {
              const sorted = c.sortValue ? sortOf(c.id) : false;
              return (
                <div
                  key={c.id}
                  role="columnheader"
                  data-col={c.id}
                  aria-sort={c.sortValue ? (sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : 'none') : undefined}
                  className={cx('min-w-0 rounded-sm', onColumnReorder && 'cursor-grab active:cursor-grabbing', dragCol === c.id && 'opacity-50', overCol === c.id && dragCol !== c.id && 'bg-[var(--bg-selected)]')}
                  {...(onColumnReorder
                    ? {
                        draggable: true,
                        onDragStart: (e: ReactDragEvent) => {
                          setDragCol(c.id);
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', c.id);
                        },
                        onDragOver: (e: ReactDragEvent) => {
                          if (!dragCol || dragCol === c.id) return;
                          e.preventDefault();
                          e.dataTransfer.dropEffect = 'move';
                          if (overCol !== c.id) setOverCol(c.id);
                        },
                        onDrop: (e: ReactDragEvent) => {
                          e.preventDefault();
                          if (dragCol && dragCol !== c.id) onColumnReorder(dragCol, c.id);
                          endDrag();
                        },
                        onDragEnd: endDrag,
                      }
                    : {})}
                >
                  {c.sortValue ? (
                    <SortHeader sorted={sorted} onClick={() => toggleSort(c.id)} align={c.align ?? 'start'}>
                      {c.header}
                    </SortHeader>
                  ) : (
                    <div className={cx('flex text-xs font-semibold text-muted', ALIGN[c.align ?? 'start'])}>{c.header}</div>
                  )}
                </div>
              );
            })}
            {headerAction && (
              <div role="columnheader" className="flex items-center justify-center">
                {headerAction}
              </div>
            )}
          </div>
        </div>

        {loading && (
          <div role="rowgroup">
            {Array.from({ length: SKELETON_ROWS }, (_, i) => (
              <div key={i} aria-hidden="true" className="grid items-center gap-x-3 border-b border-hairline ps-3 pe-3" style={{ gridTemplateColumns: template, blockSize: rowH }}>
                {Array.from({ length: colCount }, (_, j) => (
                  <Skeleton key={j} className={cx('h-3', selectable && j === 0 ? 'size-4' : j % 3 === 0 ? 'w-2/3' : 'w-full')} />
                ))}
              </div>
            ))}
          </div>
        )}

        {showEmpty && (
          <div role="rowgroup">
            <div role="row" aria-rowindex={2}>
              <div role="gridcell" aria-colspan={colCount}>
                {emptyState ?? <p className="px-4 py-10 text-center text-md text-muted">{t('common.empty')}</p>}
              </div>
            </div>
          </div>
        )}

        {!loading && !showEmpty && (
          <div role="rowgroup" className="relative" style={{ blockSize: virtualizer.getTotalSize() }}>
            {sticky && (
              // Visual duplicate of the current group's header, pinned under the column header while its real header is scrolled away.
              <div aria-hidden="true" data-sticky-group={sticky.key} className="pointer-events-none sticky top-9 z-sticky h-0">
                <div className="row-group absolute inset-x-0 top-0 flex items-center ps-3 pe-3" style={{ blockSize: GROUP_H }}>
                  <div className="flex min-w-0 items-center gap-3">{groupBar(sticky)}</div>
                </div>
              </div>
            )}
            {virtualizer.getVirtualItems().map((v) => {
              const it = items[v.index];
              if (!it) return null;
              const pos = { blockSize: v.size, transform: `translateY(${v.start}px)` };
              if (it.kind === 'group') {
                return (
                  <div key={v.key} role="row" aria-rowindex={v.index + 2} data-group-header={it.key} className="row-group absolute inset-x-0 top-0 flex items-center ps-3 pe-3" style={pos}>
                    <div role="gridcell" aria-colspan={colCount} className="flex min-w-0 items-center gap-3">
                      {groupBar(it)}
                    </div>
                  </div>
                );
              }
              const original = it.row.original;
              const id = it.row.id;
              return (
                <DataRow<T>
                  key={v.key}
                  domId={rowId(id)}
                  id={id}
                  original={original}
                  ariaRowIndex={v.index + 2}
                  start={v.start}
                  size={v.size}
                  selectable={selectable === true}
                  isActive={id === active}
                  isSelected={selected.has(id)}
                  dimmed={isRowDimmed?.(original) ?? false}
                  edge={rowEdge?.(original)}
                  label={getRowLabel ? getRowLabel(original) : id}
                  columns={columns}
                  template={template}
                  onActivateRow={onRowClick}
                  onToggle={onToggle}
                  onOpen={onRowActivate}
                />
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

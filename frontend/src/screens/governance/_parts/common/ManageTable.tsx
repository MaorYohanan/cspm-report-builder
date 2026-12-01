import { Fragment, type ReactNode } from 'react';
import { useI18n } from '../../../../i18n';
import { Skeleton } from '../../../../kit/data';
import { Checkbox } from '../../../../kit/forms';
import { Icon } from '../../../../kit/layout';
import { cx } from '../../../../kit/shared/cx';
import type { SortState } from './hooks';

export interface MColumn<T> {
  id: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  /** Sortable column (the screen owns the sorting through usePagedSorted). */
  sortable?: boolean;
  align?: 'start' | 'center' | 'end';
  /** Width/visibility classes of the th and td. */
  className?: string;
  /** Visually hidden header text for icon-only columns (row actions). */
  srOnlyHeader?: boolean;
}

export interface ManageTableProps<T> {
  rows: readonly T[];
  columns: readonly MColumn<T>[];
  getRowId: (row: T) => string;
  /** Accessible name of the table. */
  caption: string;
  selectable?: boolean;
  selected?: ReadonlySet<string>;
  onSelectedChange?: (ids: ReadonlySet<string>) => void;
  getRowLabel?: (row: T) => string;
  sort?: SortState | null;
  onSort?: (id: string) => void;
  /** Dimmed row (disabled rule, stale entry ...): muted text on a sunken background, never opacity. */
  isDimmed?: (row: T) => boolean;
  /** Row that is currently open in a drawer. */
  isActive?: (row: T) => boolean;
  /** Content below the rows, inside the frame (pagination, totals). */
  footer?: ReactNode;
  empty?: ReactNode;
  /** Rows that show an extra full-width panel below them (audit details). */
  expanded?: ReadonlySet<string>;
  renderExpanded?: (row: T) => ReactNode;
  className?: string;
}

const ALIGN = { start: 'text-start', center: 'text-center', end: 'text-end' } as const;

/**
 * Semantic management table (real <table>: row actions, switches and menus live in cells, which a virtualized
 * grid cannot host). Sortable headers are buttons with aria-sort, rows may be selectable, density follows the
 * `--pad-block` token so compact mode really is compact.
 */
export function ManageTable<T>({ rows, columns, getRowId, caption, selectable, selected, onSelectedChange, getRowLabel, sort, onSort, isDimmed, isActive, footer, empty, expanded, renderExpanded, className }: ManageTableProps<T>) {
  const { t } = useI18n();
  const sel = selected ?? new Set<string>();
  const ids = rows.map(getRowId);
  const allOn = ids.length > 0 && ids.every((id) => sel.has(id));
  const someOn = !allOn && ids.some((id) => sel.has(id));
  const toggleAll = () => {
    const next = new Set(sel);
    for (const id of ids) {
      if (allOn) next.delete(id);
      else next.add(id);
    }
    onSelectedChange?.(next);
  };
  const toggleOne = (id: string, on: boolean) => {
    const next = new Set(sel);
    if (on) next.add(id);
    else next.delete(id);
    onSelectedChange?.(next);
  };
  return (
    <div className={cx('min-w-0 overflow-hidden rounded-lg border border-hairline bg-surface shadow-1', className)}>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-md">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr className="border-b border-hairline bg-sunken">
              {selectable && (
                <th scope="col" className="w-11 py-2 ps-4 pe-0">
                  <Checkbox aria-label={t('common.selectAll')} checked={allOn ? true : someOn ? 'indeterminate' : false} onCheckedChange={toggleAll} disabled={rows.length === 0} />
                </th>
              )}
              {columns.map((c) => {
                const active = sort?.id === c.id ? sort : null;
                return (
                  <th
                    key={c.id}
                    scope="col"
                    aria-sort={c.sortable ? (active ? (active.dir === 'asc' ? 'ascending' : 'descending') : 'none') : undefined}
                    className={cx('px-4 py-2 text-xs font-semibold text-muted', ALIGN[c.align ?? 'start'], c.className)}
                  >
                    {c.srOnlyHeader ? (
                      <span className="sr-only">{c.header}</span>
                    ) : c.sortable && onSort ? (
                      <button
                        type="button"
                        onClick={() => onSort(c.id)}
                        className={cx('kit-focus -mx-1 inline-flex min-h-7 items-center gap-1 rounded-sm px-1 text-xs font-semibold [--kit-radius:var(--radius-sm)] hover:text-heading', active ? 'text-heading' : 'text-muted')}
                      >
                        {c.header}
                        <Icon name={active ? (active.dir === 'asc' ? 'arrow-up' : 'arrow-down') : 'sort'} width={12} height={12} className={active ? 'text-heading' : 'text-subtle'} />
                      </button>
                    ) : (
                      c.header
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length + (selectable ? 1 : 0)}>{empty}</td>
              </tr>
            ) : (
              rows.map((row) => {
                const id = getRowId(row);
                const dimmed = isDimmed?.(row) ?? false;
                const picked = sel.has(id);
                const open = expanded?.has(id) && renderExpanded;
                return (
                  <Fragment key={id}>
                  <tr
                    data-row-id={id}
                    data-dimmed={dimmed || undefined}
                    aria-selected={selectable ? picked : undefined}
                    className={cx(
                      'border-b border-hairline transition-colors duration-[var(--dur-fast)] last:border-b-0',
                      isActive?.(row) ? 'bg-selected' : picked ? 'bg-accent-tint' : dimmed ? 'bg-sunken text-dimmed' : 'hover:bg-hover',
                    )}
                  >
                    {selectable && (
                      <td className="w-11 ps-4 pe-0 align-middle">
                        <Checkbox aria-label={getRowLabel ? getRowLabel(row) : id} checked={picked} onCheckedChange={(on) => toggleOne(id, on)} />
                      </td>
                    )}
                    {columns.map((c) => (
                      <td key={c.id} className={cx('px-4 py-[var(--pad-block)] align-middle', dimmed ? 'text-dimmed' : 'text-ink', ALIGN[c.align ?? 'start'], c.className)}>
                        {c.cell(row)}
                      </td>
                    ))}
                  </tr>
                  {open && (
                    <tr className="border-b border-hairline bg-sunken last:border-b-0">
                      <td colSpan={columns.length + (selectable ? 1 : 0)} className="px-4 py-4">
                        {renderExpanded(row)}
                      </td>
                    </tr>
                  )}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {footer && <div className="border-t border-hairline bg-surface px-4 py-3">{footer}</div>}
    </div>
  );
}

/** Table-shaped loading skeleton (screens pass it to StateGate). */
export function TableSkeleton({ rows = 8, cols = 5, label }: { rows?: number; cols?: number; label: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} data-testid="state-loading" className="overflow-hidden rounded-lg border border-hairline bg-surface">
      <div aria-hidden="true" className="flex gap-6 border-b border-hairline bg-sunken px-4 py-3">
        {Array.from({ length: cols }, (_, i) => (
          <Skeleton key={i} className="h-3 w-20" />
        ))}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} aria-hidden="true" className="flex items-center gap-6 border-b border-hairline px-4 py-4 last:border-b-0">
          {Array.from({ length: cols }, (_, c) => (
            <Skeleton key={c} className={cx('h-3', c === 1 ? 'w-1/3' : c === 0 ? 'w-16' : 'w-24')} />
          ))}
        </div>
      ))}
      <span className="sr-only">{label}</span>
    </div>
  );
}

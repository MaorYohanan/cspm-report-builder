import type { ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { Icon } from '../layout/Icon';
import { cx } from '../shared/cx';

export interface TableColumn<T> {
  id: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  align?: 'start' | 'center' | 'end';
  /** Class for the column's th/td (e.g. width, or `max-lg:hidden` to drop the column on narrow screens). */
  className?: string;
  /** The header becomes a button that sorts by this column (the caller sorts the data: see `sort` / `onSortChange`). */
  sortable?: boolean;
  /** Direction of the first click on this column (default `asc`; numbers like risk usually want `desc`). */
  firstDir?: SortDir;
}

export type SortDir = 'asc' | 'desc';
export interface TableSort {
  id: string;
  dir: SortDir;
}

export interface TableProps<T> {
  data: T[];
  columns: TableColumn<T>[];
  getRowId: (row: T) => string;
  /** Accessible name (rendered as a visually hidden caption). */
  caption: string;
  onRowClick?: (row: T) => void;
  /** Hidden / excluded rows: recessed surface, dimmed text, dashed rule (same look as DataTable). */
  isRowDimmed?: (row: T) => boolean;
  emptyState?: ReactNode;
  className?: string;
  /** Current sort (a column id + direction) and its change handler: sortable headers click through `onSortChange`. */
  sort?: TableSort | null;
  onSortChange?: (next: TableSort) => void;
}

const ALIGN = { start: 'text-start', center: 'text-center', end: 'text-end' } as const;

/** Static semantic table for short lists (e.g. scans due). Long or selectable lists use DataTable. */
export function Table<T>({ data, columns, getRowId, caption, onRowClick, isRowDimmed, emptyState, className, sort, onSortChange }: TableProps<T>) {
  const { t } = useI18n();
  /** First click on a column sorts in its `firstDir`; the next clicks flip the direction. */
  const nextSort = (c: TableColumn<T>): TableSort => (sort?.id === c.id ? { id: c.id, dir: sort.dir === 'asc' ? 'desc' : 'asc' } : { id: c.id, dir: c.firstDir ?? 'asc' });
  return (
    <div className={cx('overflow-x-auto', className)}>
      <table className="w-full border-collapse text-md">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-hairline-strong bg-group-header">
            {columns.map((c) => {
              const sortable = c.sortable === true && onSortChange !== undefined;
              const dir = sortable && sort?.id === c.id ? sort.dir : null;
              return (
                <th
                  key={c.id}
                  scope="col"
                  {...(sortable ? { 'aria-sort': dir === 'asc' ? ('ascending' as const) : dir === 'desc' ? ('descending' as const) : ('none' as const) } : {})}
                  className={cx('px-4 py-2 text-xs font-semibold text-muted', ALIGN[c.align ?? 'start'], c.className)}
                >
                  {sortable ? (
                    <button
                      type="button"
                      onClick={() => onSortChange(nextSort(c))}
                      className={cx('kit-focus -mx-1 inline-flex min-h-8 items-center gap-1 rounded-sm px-1 font-semibold hover:text-heading', dir ? 'text-heading' : 'text-muted')}
                    >
                      {c.header}
                      <Icon name={dir === 'asc' ? 'arrow-up' : dir === 'desc' ? 'arrow-down' : 'sort'} width={12} height={12} className={dir ? 'text-heading' : 'text-subtle'} />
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
          {data.length === 0 ? (
            <tr>
              <td colSpan={columns.length}>{emptyState ?? <p className="px-4 py-8 text-center text-md text-muted">{t('common.empty')}</p>}</td>
            </tr>
          ) : (
            data.map((row) => {
              const dimmed = isRowDimmed?.(row) ?? false;
              return (
                <tr
                  key={getRowId(row)}
                  data-dimmed={dimmed ? 'true' : undefined}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  // .row-state: hover wash + thin bar, dimmed surface (src/styles/rows.css). Static rows opt out of hover.
                  className={cx('row-state border-b border-hairline last:border-b-0', onRowClick ? 'cursor-pointer' : 'row-static', dimmed && 'border-dashed')}
                >
                  {columns.map((c) => (
                    <td key={c.id} className={cx('px-4 py-3 align-middle', dimmed ? 'text-dimmed' : 'text-ink', ALIGN[c.align ?? 'start'], c.className)}>
                      {c.cell(row)}
                    </td>
                  ))}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}

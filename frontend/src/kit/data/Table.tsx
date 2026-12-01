import type { ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { cx } from '../shared/cx';

export interface TableColumn<T> {
  id: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  align?: 'start' | 'center' | 'end';
  /** Class for the column's th/td (e.g. width). */
  className?: string;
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
}

const ALIGN = { start: 'text-start', center: 'text-center', end: 'text-end' } as const;

/** Static semantic table for short lists (e.g. scans due). Long or selectable lists use DataTable. */
export function Table<T>({ data, columns, getRowId, caption, onRowClick, isRowDimmed, emptyState, className }: TableProps<T>) {
  const { t } = useI18n();
  return (
    <div className={cx('overflow-x-auto', className)}>
      <table className="w-full border-collapse text-md">
        <caption className="sr-only">{caption}</caption>
        <thead>
          <tr className="border-b border-hairline-strong bg-group-header">
            {columns.map((c) => (
              <th key={c.id} scope="col" className={cx('px-4 py-2 text-xs font-semibold text-muted', ALIGN[c.align ?? 'start'], c.className)}>
                {c.header}
              </th>
            ))}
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

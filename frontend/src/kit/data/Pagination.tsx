import { useI18n } from '../../i18n';
import { Icon } from '../layout/Icon';
import { cx } from '../shared/cx';
import { pageList } from './pageList';

export interface PaginationProps {
  /** Current page, 1-based. */
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
  /** With `total` and `pageSize`, a "21-40 of 97" summary is shown. */
  total?: number;
  pageSize?: number;
  /** Pages shown on each side of the current one. */
  siblings?: number;
  className?: string;
}

const BTN =
  'inline-grid min-h-[var(--control-h-sm)] min-w-[var(--control-h-sm)] place-items-center rounded-md px-2 text-sm font-medium text-ink tabular-nums transition-colors duration-[var(--dur-fast)] enabled:hover:bg-hover disabled:text-subtle disabled:opacity-60';

export function Pagination({ page, pageCount, onPageChange, total, pageSize, siblings = 1, className }: PaginationProps) {
  const { t, n } = useI18n();
  const go = (p: number) => onPageChange(Math.max(1, Math.min(pageCount, p)));
  return (
    <nav aria-label={t('kit.data.pagination.label')} className={cx('flex flex-wrap items-center justify-between gap-3', className)}>
      {total !== undefined && pageSize !== undefined ? (
        <p className="text-sm text-muted tabular-nums">
          {t('kit.data.pagination.summary', { from: n((page - 1) * pageSize + 1), to: n(Math.min(total, page * pageSize)), total: n(total) })}
        </p>
      ) : (
        <span />
      )}
      <ul className="flex items-center gap-1">
        <li>
          <button type="button" className={BTN} disabled={page <= 1} onClick={() => go(page - 1)} aria-label={t('kit.data.pagination.prev')}>
            <Icon name="chevron" directional className="rotate-180" width={16} height={16} />
          </button>
        </li>
        {pageList(page, pageCount, siblings).map((p) =>
          typeof p === 'string' ? (
            <li key={p} aria-hidden="true" className="px-1 text-muted">
              …
            </li>
          ) : (
            <li key={p}>
              <button
                type="button"
                className={cx(BTN, p === page && 'bg-accent text-on-accent enabled:hover:bg-accent-hover')}
                aria-current={p === page ? 'page' : undefined}
                aria-label={t('kit.data.pagination.page', { page: n(p) })}
                onClick={() => go(p)}
              >
                {n(p)}
              </button>
            </li>
          ),
        )}
        <li>
          <button type="button" className={BTN} disabled={page >= pageCount} onClick={() => go(page + 1)} aria-label={t('kit.data.pagination.next')}>
            <Icon name="chevron" directional width={16} height={16} />
          </button>
        </li>
      </ul>
    </nav>
  );
}

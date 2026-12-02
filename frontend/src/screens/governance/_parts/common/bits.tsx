import type { ReactNode } from 'react';
import { useHrefFor } from '../../../../app/hrefFor';
import { useI18n } from '../../../../i18n';
import { Banner, EmptyState } from '../../../../kit/data';
import { Button, IconButton } from '../../../../kit/forms';
import { AppLink } from '../../../../kit/layout';
import { DropdownMenu, type MenuEntry } from '../../../../kit/overlays';
import { cx } from '../../../../kit/shared/cx';
import { PRODUCT_BY_ID } from '../../../../mocks';
import { GIcon } from './GIcon';

/** Technical text (patterns, ids, IPs, file names): mono, always LTR, isolated from the surrounding RTL text. */
export function Mono({ children, className, wrap, 'data-testid': testId }: { children: ReactNode; className?: string; wrap?: boolean; 'data-testid'?: string }) {
  return (
    <bdi dir="ltr" data-testid={testId} className={cx('font-mono text-sm', wrap ? 'break-all' : 'whitespace-nowrap', className)}>
      {children}
    </bdi>
  );
}

/** English (Wiz) title in a flex-start LTR span: aligned to the start edge in both languages, truncated at its end. */
export function LtrTitle({ children, className, lines = 1 }: { children: ReactNode; className?: string; lines?: 1 | 2 }) {
  return (
    <span className="flex min-w-0">
      <span dir="ltr" title={typeof children === 'string' ? children : undefined} className={cx('min-w-0 text-start', lines === 1 ? 'truncate' : 'line-clamp-2', className)}>
        {children}
      </span>
    </span>
  );
}

/** Product name linking to its page (`/mock/products/versions?product=`). */
export function ProductLink({ id, name, className, dimmed }: { id: string; /** Live data carries the name; without it the mock catalogue (then the id) is used. */ name?: string; className?: string; dimmed?: boolean }) {
  const hrefFor = useHrefFor();
  const product = PRODUCT_BY_ID.get(id);
  // On a dimmed (sunken) row the accent colour can miss 4.5:1 in some themes: use the contrast-checked dimmed text, underlined so it still reads as a link.
  return (
    <AppLink to={hrefFor('product-versions', { productId: id })} className={cx('kit-focus rounded-sm font-medium underline-offset-2 [--kit-radius:var(--radius-sm)]', dimmed ? 'text-dimmed underline hover:text-heading' : 'text-accent hover:text-accent-hover hover:underline', className)}>
      <bdi dir="auto">{name ?? product?.name ?? id}</bdi>
    </AppLink>
  );
}

/** Initials avatar (decorative) + name + optional secondary line. */
export function PersonCell({ name, sub }: { name: string; sub?: ReactNode }) {
  const initials = name
    .split(/\s+/)
    .map((w) => w[0] ?? '')
    .join('')
    .slice(0, 2);
  return (
    <span className="flex min-w-0 items-center gap-3">
      <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-pill bg-accent-tint text-xs font-bold text-accent">
        {initials}
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-start font-medium text-heading">
          <bdi dir="auto">{name}</bdi>
        </span>
        {sub && <span className="truncate text-start text-xs text-muted">{sub}</span>}
      </span>
    </span>
  );
}

/** "n results" + clear filters, shown above a filtered table. */
export function ResultsBar({ count, total, onClear, extra }: { count: number; total: number; onClear?: () => void; extra?: ReactNode }) {
  const { t, n } = useI18n();
  const filtered = count !== total;
  return (
    <div className="flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted" aria-live="polite">
      <span className="tabular-nums">{filtered ? t('scr.ga.results.filtered', { count: n(count), total: n(total) }) : t('scr.ga.results.all', { total: n(total) })}</span>
      {filtered && onClear && (
        <button type="button" onClick={onClear} className="kit-focus rounded-sm font-medium text-accent underline underline-offset-2 hover:text-accent-hover">
          {t('scr.ga.results.clear')}
        </button>
      )}
      {extra}
    </div>
  );
}

/** Inside-the-table message when filters match nothing. */
export function NoResults({ onClear }: { onClear: () => void }) {
  const { t } = useI18n();
  return (
    <EmptyState
      compact
      icon="search-empty"
      title={t('scr.ga.noResults.title')}
      hint={t('scr.ga.noResults.hint')}
      actions={
        <Button size="sm" variant="secondary" onClick={onClear}>
          {t('scr.ga.results.clear')}
        </Button>
      }
    />
  );
}

/** Row "more" menu (kebab) with an accessible name that includes the row. */
export function RowMenu({ label, items }: { label: string; items: readonly MenuEntry[] }) {
  return (
    <DropdownMenu
      align="end"
      aria-label={label}
      items={items}
      trigger={
        <IconButton size="sm" aria-label={label}>
          <GIcon name="more" size={18} />
        </IconButton>
      }
    />
  );
}

/** Toolbar frame shared by every list screen: filters on one wrapped row inside a quiet panel. */
export function Toolbar({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx('flex flex-wrap items-center gap-3', className)}>{children}</div>;
}

/** Shown to viewers on a screen whose write controls are hidden (the `readonly` state has its own banner). */
export function ViewerNote() {
  const { t } = useI18n();
  return <Banner tone="info">{t('scr.ga.readonly.note')}</Banner>;
}

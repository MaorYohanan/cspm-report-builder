import type { ButtonHTMLAttributes, ElementType, ReactNode, Ref } from 'react';
import { useI18n } from '../../i18n';
import { cx } from '../shared/cx';
import { Keycap } from '../data/badges';
import { AppLink } from './AppLink';
import { Icon } from './Icon';

export interface BreadcrumbItem {
  label: string;
  to?: string;
  /** Replaces the label / link of this item with custom content (e.g. the report step menu). It carries its own current-page marking. */
  node?: ReactNode;
}

/** Location trail; the last item is the current page (aria-current). Separators are decorative and mirror in RTL. */
export function Breadcrumb({ items, label, className }: { items: BreadcrumbItem[]; /** Overrides the nav landmark name when several breadcrumbs share a page. */ label?: string; className?: string }) {
  const { t } = useI18n();
  return (
    <nav aria-label={label ?? t('kit.layout.breadcrumb')} className={className}>
      <ol className="flex items-center gap-1.5 text-xs text-muted">
        {items.map((item, i) => {
          const last = i === items.length - 1;
          return (
            <li key={`${item.label}-${i}`} className="flex items-center gap-1.5">
              {item.node ? (
                item.node
              ) : item.to && !last ? (
                <AppLink to={item.to} className="rounded-xs hover:text-heading hover:underline">
                  {item.label}
                </AppLink>
              ) : (
                <span aria-current={last ? 'page' : undefined}>{item.label}</span>
              )}
              {!last && <Icon name="chevron" directional width={12} height={12} className="text-subtle" />}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export interface SearchTriggerProps {
  onOpenPalette?: () => void;
  className?: string;
}

/** Looks like a search field but is a button: opens the command palette. Shows the Ctrl K shortcut. */
export function SearchTrigger({ onOpenPalette, className }: SearchTriggerProps) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      onClick={onOpenPalette}
      aria-keyshortcuts="Control+K Meta+K"
      className={cx(
        'flex min-h-[var(--control-h)] w-full max-w-md items-center gap-2 rounded-md border border-control bg-input px-3 text-start text-md text-muted transition-colors duration-[var(--dur-fast)] hover:bg-hover',
        className,
      )}
    >
      <Icon name="search" width={18} height={18} />
      <span className="min-w-0 flex-1 truncate">{t('kit.layout.search.placeholder')}</span>
      <span className="ltr flex shrink-0 items-center gap-1" aria-hidden="true">
        <Keycap>Ctrl</Keycap>
        <Keycap>K</Keycap>
      </span>
    </button>
  );
}

export type SaveState = 'idle' | 'saving' | 'saved' | 'error';

export interface SaveStatusProps {
  state: SaveState;
  /** Time of the last save: a Date (formatted per locale) or a pre-formatted string. */
  savedAt?: Date | number | string;
  onRetry?: () => void;
  className?: string;
}

/** Autosave indicator (replaces the legacy dot): saving / saved HH:MM / error with retry. Polite live region. */
export function SaveStatus({ state, savedAt, onRetry, className }: SaveStatusProps) {
  const { t, date } = useI18n();
  const time = savedAt === undefined ? '' : typeof savedAt === 'string' ? savedAt : date(savedAt, { timeStyle: 'short' });
  return (
    <span role="status" className={cx('inline-flex items-center gap-1.5 text-sm text-muted', className)}>
      {state === 'saving' && (
        <>
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" aria-hidden="true" className="animate-spin">
            <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
          </svg>
          {t('kit.layout.save.saving')}
        </>
      )}
      {state === 'saved' && (
        <>
          <Icon name="check" width={14} height={14} className="text-success" />
          {t('kit.layout.save.saved', { time })}
        </>
      )}
      {state === 'error' && (
        <>
          <Icon name="alert-triangle" width={14} height={14} className="text-danger" />
          <span className="text-danger">{t('kit.layout.save.error')}</span>
          {onRetry && (
            <button type="button" onClick={onRetry} className="rounded-xs font-medium text-accent underline underline-offset-2 hover:text-accent-hover">
              {t('kit.layout.save.retry')}
            </button>
          )}
        </>
      )}
    </span>
  );
}

export interface NotificationsBellProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  count?: number;
  /** Forwarded so the bell can be a Popover / Radix trigger (React 19: ref is a plain prop). */
  ref?: Ref<HTMLButtonElement>;
}

/** Bell button with an unread-count badge. The badge number is part of the accessible name. */
export function NotificationsBell({ count = 0, className, ref, ...rest }: NotificationsBellProps) {
  const { t, n } = useI18n();
  return (
    <button
      type="button"
      ref={ref}
      {...rest}
      aria-label={count > 0 ? t('kit.layout.topbar.notificationsCount', { count: n(count) }) : t('kit.layout.topbar.notifications')}
      className={cx('relative grid size-9 shrink-0 place-items-center rounded-md text-ink hover:bg-hover', className)}
    >
      <Icon name="bell" />
      {count > 0 && (
        <span aria-hidden="true" className="absolute -top-0.5 -end-0.5 grid h-4 min-w-4 place-items-center rounded-pill bg-danger px-1 text-xs leading-none font-bold text-on-accent tabular-nums">
          <bdi dir="ltr">{count > 99 ? '99+' : n(count)}</bdi>
        </span>
      )}
    </button>
  );
}

export interface TopbarProps {
  title: ReactNode;
  breadcrumb?: BreadcrumbItem[];
  /** Overrides the breadcrumb landmark name (needed only when several topbars share a page). */
  breadcrumbLabel?: string;
  /** Next to the title (e.g. a draft StateBadge). */
  titleBadge?: ReactNode;
  /** Centre slot: normally a SearchTrigger. */
  search?: ReactNode;
  /** Save-status slot (SaveStatus). */
  saveStatus?: ReactNode;
  /** Notifications slot (NotificationsBell). */
  notifications?: ReactNode;
  /** One contextual primary action (e.g. "Export PDF"). */
  primaryAction?: ReactNode;
  /** h1 for the app shell; use 2 when the topbar is rendered inside another page (galleries). */
  headingLevel?: 1 | 2;
  /**
   * The page draws its own h1 (report steps: the step header), so the topbar keeps only the breadcrumb and the badge.
   * The title is then not rendered at all: exactly one h1 per page.
   */
  hideTitle?: boolean;
  className?: string;
}

export function Topbar({ title, breadcrumb, breadcrumbLabel, titleBadge, search, saveStatus, notifications, primaryAction, headingLevel = 1, hideTitle = false, className }: TopbarProps) {
  const Heading = `h${headingLevel}` as ElementType;
  return (
    <header className={cx('flex h-[var(--topbar-h)] shrink-0 items-center gap-4 border-b border-hairline bg-surface px-6', className)}>
      <div className="min-w-0 flex-[1_1_0]">
        {hideTitle ? (
          <div className="flex min-w-0 items-center gap-3">
            {breadcrumb && breadcrumb.length > 0 && <Breadcrumb items={breadcrumb} className="min-w-0" {...(breadcrumbLabel ? { label: breadcrumbLabel } : {})} />}
            {titleBadge}
          </div>
        ) : (
          <>
            {breadcrumb && breadcrumb.length > 0 && <Breadcrumb items={breadcrumb} {...(breadcrumbLabel ? { label: breadcrumbLabel } : {})} />}
            <div className="flex min-w-0 items-center gap-2">
              <Heading className="truncate text-lg leading-tight font-semibold text-heading">{title}</Heading>
              {titleBadge}
            </div>
          </>
        )}
      </div>
      <div className="flex min-w-0 flex-[1.2_1_0] justify-center">{search}</div>
      <div className="flex shrink-0 items-center gap-3">
        {saveStatus}
        {notifications}
        {primaryAction}
      </div>
    </header>
  );
}

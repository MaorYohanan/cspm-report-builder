import * as Tooltip from '@radix-ui/react-tooltip';
import type { ElementType, ReactNode } from 'react';
import { NavLink } from 'react-router';
import { useI18n } from '../../i18n';
import { cx } from '../shared/cx';
import { Icon, type IconName } from './Icon';

export interface SidebarBadge {
  value: number;
  /** `danger` = needs attention (overdue scans); `neutral` = plain count. */
  tone: 'danger' | 'neutral';
  /** Spoken description, e.g. "2 overdue scans" (the visible number alone is not enough for a screen reader). */
  label: string;
}

export interface SidebarItem {
  id: string;
  to: string;
  label: string;
  icon: IconName;
  end?: boolean;
  badge?: SidebarBadge;
  /** Hidden unless the `isAdmin` prop is true. */
  adminOnly?: boolean;
  /** Pinned to the bottom group above the profile entry. */
  pinned?: boolean;
}

export interface SidebarProps {
  items: SidebarItem[];
  isAdmin?: boolean;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  brand: { title: string; mark?: string };
  /** Accessible name of the nav landmark. */
  navLabel: string;
  /** Slot at the bottom (ProfileMenu). */
  footer?: ReactNode;
  /**
   * Controlled mode (no router needed): the item with this id is marked current and clicks call `onNavigate`
   * instead of navigating. Used by framed previews and isolated tests. Without it, items are router NavLinks.
   */
  activeId?: string;
  onNavigate?: (item: SidebarItem) => void;
  /** `div` when the sidebar is embedded in a page (framed previews): avoids a nested complementary landmark. */
  as?: 'aside' | 'div';
}

function Badge({ badge, collapsed }: { badge: SidebarBadge; collapsed: boolean }) {
  const { n } = useI18n();
  return (
    <span
      className={cx(
        'inline-grid h-5 min-w-5 place-items-center rounded-pill px-1.5 text-xs leading-none font-bold tabular-nums',
        badge.tone === 'danger' ? 'bg-sidebar-badge-danger text-sidebar-badge-danger-fg' : 'bg-sidebar-badge-neutral text-sidebar-badge-neutral-fg',
        // Rail: the badge sits ABOVE the icon (its box ends before the icon box starts), so it never covers the glyph.
        collapsed ? 'absolute -top-2.5 end-0 h-4 min-w-4 border-2 border-sidebar px-1 text-[10px]' : 'ms-auto',
      )}
    >
      <span aria-hidden="true">{n(badge.value)}</span>
      <span className="sr-only">{badge.label}</span>
    </span>
  );
}

// Hover = wash + thin 2px bar in the chrome text colour; active = stronger fill + the 3px amber indicator (a different
// token), so "the pointer is here" and "this is the current page" can never be mistaken for each other.
const LINK_BASE =
  'relative flex min-h-10 items-center gap-3 rounded-md px-3 text-md font-medium transition-colors duration-[var(--dur-fast)] hover:bg-sidebar-hover ' +
  "before:pointer-events-none before:absolute before:inset-y-2 before:start-0 before:w-0 before:rounded-pill before:bg-sidebar-text before:content-[''] hover:before:w-0.5 aria-[current=page]:before:hidden";

function EntryBody({ item, collapsed, isActive }: { item: SidebarItem; collapsed: boolean; isActive: boolean }) {
  return (
    <>
      {isActive && <span aria-hidden="true" className="absolute inset-y-2 start-0 w-[3px] rounded-pill bg-sidebar-indicator" />}
      <span className="grid place-items-center">
        <Icon name={item.icon} />
      </span>
      {collapsed && item.badge && <Badge badge={item.badge} collapsed />}
      <span className={collapsed ? 'sr-only' : 'min-w-0 truncate'}>{item.label}</span>
      {!collapsed && item.badge && <Badge badge={item.badge} collapsed={false} />}
    </>
  );
}

function NavEntry({ item, collapsed, activeId, onNavigate }: { item: SidebarItem; collapsed: boolean; activeId: string | undefined; onNavigate: ((item: SidebarItem) => void) | undefined }) {
  const controlled = activeId !== undefined;
  const link = controlled ? (
    <a
      href={item.to}
      aria-current={activeId === item.id ? 'page' : undefined}
      onClick={(e) => {
        e.preventDefault();
        onNavigate?.(item);
      }}
      className={cx(LINK_BASE, collapsed && 'justify-center px-0', activeId === item.id && 'bg-sidebar-active text-sidebar-strong')}
    >
      <EntryBody item={item} collapsed={collapsed} isActive={activeId === item.id} />
    </a>
  ) : (
    <NavLink
      to={item.to}
      end={item.end}
      className={({ isActive }) => cx(LINK_BASE, collapsed && 'justify-center px-0', isActive && 'bg-sidebar-active text-sidebar-strong')}
    >
      {({ isActive }) => <EntryBody item={item} collapsed={collapsed} isActive={isActive} />}
    </NavLink>
  );
  if (!collapsed) return link;
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>{link}</Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content side="top" sideOffset={6} className="z-dropdown rounded-sm border border-hairline bg-raised px-2 py-1 text-xs font-medium text-ink shadow-2">
          {item.label}
        </Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}

/** Flat navy sidebar, collapsible to an icon rail. Active item has a fill and an indicator bar at the inline-start. */
export function Sidebar({ items, isAdmin = false, collapsed, onToggleCollapsed, brand, navLabel, footer, activeId, onNavigate, as = 'aside' }: SidebarProps) {
  const Root: ElementType = as;
  const { t } = useI18n();
  const visible = items.filter((i) => !i.adminOnly || isAdmin);
  const main = visible.filter((i) => !i.pinned);
  const pinned = visible.filter((i) => i.pinned);
  const toggleLabel = collapsed ? t('kit.layout.sidebar.expand') : t('kit.layout.sidebar.collapse');
  return (
    <Tooltip.Provider delayDuration={300}>
      <Root data-collapsed={collapsed ? 'true' : 'false'} className="chrome flex min-h-0 flex-col bg-sidebar text-sidebar-text">
        <div className={cx('flex h-[var(--topbar-h)] shrink-0 items-center gap-2', collapsed ? 'justify-center px-2' : 'ps-5 pe-3')}>
          {!collapsed && (
            <>
              <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-md bg-sidebar-active text-sm font-bold text-sidebar-strong">
                {brand.mark ?? 'W'}
              </span>
              <span className="line-clamp-2 min-w-0 flex-1 text-md leading-tight font-semibold text-sidebar-strong">{brand.title}</span>
            </>
          )}
          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-label={toggleLabel}
            aria-expanded={!collapsed}
            className="grid size-8 shrink-0 place-items-center rounded-md text-sidebar-muted hover:bg-sidebar-hover hover:text-sidebar-strong"
          >
            <Icon name="panel-start" directional width={18} height={18} />
          </button>
        </div>
        <nav aria-label={navLabel} className={cx('flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3', collapsed ? 'pt-4 pb-2' : 'py-2')}>
          {main.map((item) => (
            <NavEntry key={item.id} item={item} collapsed={collapsed} activeId={activeId} onNavigate={onNavigate} />
          ))}
          {pinned.length > 0 && (
            <div className="mt-auto flex flex-col gap-1 border-t border-sidebar-border pt-2">
              {pinned.map((item) => (
                <NavEntry key={item.id} item={item} collapsed={collapsed} activeId={activeId} onNavigate={onNavigate} />
              ))}
            </div>
          )}
        </nav>
        {footer && <div className="shrink-0 p-3">{footer}</div>}
      </Root>
    </Tooltip.Provider>
  );
}

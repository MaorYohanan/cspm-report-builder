import { DirectionProvider } from '@radix-ui/react-direction';
import { useCallback, useEffect, useMemo, useRef, type ReactNode, type WheelEvent } from 'react';
import { Outlet, useLocation } from 'react-router';
import { useI18n, type MessageKey } from '../../i18n';
import { cx } from '../shared/cx';
import { useStoredString } from './hooks';
import type { IconName } from './Icon';
import { ProfileMenu, type ProfileMenuProps } from './ProfileMenu';
import { Sidebar, type SidebarItem } from './Sidebar';
import { SearchTrigger, Topbar, type TopbarProps } from './Topbar';

export interface AppShellLayoutProps {
  navItems: SidebarItem[];
  /** Shows `adminOnly` items. Role gating is the caller's job; this only controls visibility. */
  isAdmin?: boolean;
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  profile: Omit<ProfileMenuProps, 'collapsed'>;
  topbar: TopbarProps;
  /** When given, the topbar shows a SearchTrigger and Ctrl/Cmd+K calls it. */
  onOpenPalette?: () => void;
  /** Controlled navigation (see Sidebar): used by framed previews; the real shell leaves these unset. */
  activeId?: string;
  onNavigate?: (item: SidebarItem) => void;
  /** Override of the nav landmark name (framed previews must be unique on the page). */
  navLabel?: string;
  /**
   * Embed the shell inside another page (gallery preview): fills the parent instead of the viewport, and uses
   * non-landmark elements (no nested main/complementary), no skip link, no global shortcut.
   */
  framed?: boolean;
  /** Extra classes of the scrolling main element (e.g. `scroll-pb-20` so focus never lands under a sticky bottom bar). */
  mainClassName?: string;
  className?: string;
  children?: ReactNode;
}

/** True when `el` (or an ancestor below `stop`) is a vertical scroller that can still consume a wheel of `dy`. */
function canScrollVertically(el: Element | null, stop: Element, dy: number): boolean {
  for (let n = el; n && n !== stop; n = n.parentElement) {
    const { overflowY } = getComputedStyle(n);
    if (!/(auto|scroll)/.test(overflowY) || n.scrollHeight <= n.clientHeight) continue;
    if (dy > 0 ? n.scrollTop + n.clientHeight < n.scrollHeight - 1 : n.scrollTop > 0) return true;
  }
  return false;
}

/** Presentational shell: navy sidebar + topbar + scrolling main. Router-agnostic apart from NavLink in the sidebar. */
export function AppShellLayout({ navItems, isAdmin = false, collapsed, onCollapsedChange, profile, topbar, onOpenPalette, navLabel, activeId, onNavigate, framed, mainClassName, className, children }: AppShellLayoutProps) {
  const { dir, t } = useI18n();
  const mainRef = useRef<HTMLElement | null>(null);

  /*
   * The sidebar and topbar are not scrollers, so a wheel over them used to fall through to the document (blank page).
   * Forward it to the content area instead, unless something under the pointer can scroll by itself.
   */
  const forwardWheel = useCallback(
    (e: WheelEvent<HTMLDivElement>) => {
      const main = mainRef.current;
      if (framed || !main || e.ctrlKey || Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
      if (main.contains(e.target as Node) || canScrollVertically(e.target as Element, e.currentTarget, e.deltaY)) return;
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? main.clientHeight : 1;
      main.scrollBy({ top: e.deltaY * unit });
    },
    [framed],
  );

  useEffect(() => {
    if (framed || !onOpenPalette) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key.toLowerCase() === 'k' || e.code === 'KeyK')) {
        e.preventDefault();
        onOpenPalette();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [framed, onOpenPalette]);

  const Main = framed ? 'div' : 'main';
  return (
    <DirectionProvider dir={dir}>
      {!framed && (
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:start-3 focus:top-3 focus:z-toast focus:rounded-md focus:bg-accent focus:px-4 focus:py-2 focus:text-on-accent"
        >
          {t('app.skipToContent')}
        </a>
      )}
      <div
        onWheel={forwardWheel}
        className={cx(
          'grid overflow-hidden bg-base',
          framed ? 'h-full' : 'h-screen',
          collapsed ? 'grid-cols-[var(--sidebar-rail-w)_minmax(0,1fr)]' : 'grid-cols-[var(--sidebar-w)_minmax(0,1fr)]',
          className,
        )}
      >
        <Sidebar
          as={framed ? 'div' : 'aside'}
          items={navItems}
          isAdmin={isAdmin}
          {...(activeId !== undefined ? { activeId } : {})}
          {...(onNavigate ? { onNavigate } : {})}
          collapsed={collapsed}
          onToggleCollapsed={() => onCollapsedChange(!collapsed)}
          brand={{ title: t('app.title') }}
          navLabel={navLabel ?? t('nav.label')}
          footer={<ProfileMenu {...profile} collapsed={collapsed} />}
        />
        <div className="flex min-h-0 min-w-0 flex-col">
          <Topbar
            {...topbar}
            headingLevel={framed ? 2 : 1}
            search={topbar.search ?? (onOpenPalette ? <SearchTrigger onOpenPalette={onOpenPalette} /> : undefined)}
          />
          {/* `relative` makes the scroller the containing block of absolutely positioned descendants (sr-only inputs, badges): they scroll
            and clip with the content instead of stretching the document. `overscroll-contain` stops scroll chaining to the page. */}
          <Main
            ref={(el: HTMLElement | null) => {
              mainRef.current = el;
            }}
            id={framed ? undefined : 'main'}
            tabIndex={0}
            className={cx('relative min-h-0 flex-1 overflow-auto overscroll-contain focus-visible:outline-offset-[-3px]', mainClassName)}
          >
            {children}
          </Main>
        </div>
      </div>
    </DirectionProvider>
  );
}

const NAV: Array<{ id: string; to: string; key: MessageKey; icon: IconName; end?: boolean; adminOnly?: boolean; pinned?: boolean }> = [
  { id: 'overview', to: '/', key: 'nav.overview', icon: 'overview', end: true },
  { id: 'report', to: '/report/findings', key: 'nav.report', icon: 'report' },
  { id: 'products', to: '/products', key: 'nav.products', icon: 'products' },
  { id: 'governance', to: '/governance', key: 'nav.governance', icon: 'governance' },
  { id: 'library', to: '/library', key: 'nav.library', icon: 'library' },
  { id: 'admin', to: '/admin', key: 'nav.admin', icon: 'admin', adminOnly: true, pinned: true },
];

/** Breadcrumb trail per route (message keys); the last key is the page title. */
const ROUTES: Record<string, MessageKey[]> = {
  '/': ['nav.overview'],
  '/report/findings': ['nav.report', 'steps.findings'],
  '/products': ['nav.products'],
  '/governance': ['nav.governance'],
  '/library': ['nav.library'],
  '/admin': ['nav.admin'],
  '/_spike': ['nav.kit', 'nav.spike'],
  '/_screens': ['scr.index.title'],
  '/_kit': ['nav.kit'],
  '/_kit/forms': ['nav.kit', 'kit.layout.title.forms'],
  '/_kit/overlays': ['nav.kit', 'kit.layout.title.overlays'],
  '/_kit/data': ['nav.kit', 'kit.layout.title.data'],
  '/_kit/layout': ['nav.kit', 'kit.layout.title.layout'],
};

const TRAIL_PARENT: Partial<Record<MessageKey, string>> = { 'nav.kit': '/_kit', 'nav.report': '/report/findings' };

export interface AppShellProps {
  isAdmin?: boolean;
  onOpenPalette?: () => void;
  onShowShortcuts?: () => void;
  /** Topbar slots owned by the app (save status, notifications bell, primary action). */
  topbarSlots?: Pick<TopbarProps, 'saveStatus' | 'notifications' | 'primaryAction' | 'titleBadge'>;
}

/** Route-bound shell used by the router: sidebar state persists under `cspm2_sidebar`; content comes from <Outlet/>. */
export function AppShell({ isAdmin = true, onOpenPalette, onShowShortcuts, topbarSlots }: AppShellProps) {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const [state, setState] = useStoredString('cspm2_sidebar', 'open');
  const navItems = useMemo<SidebarItem[]>(() => NAV.map(({ key, ...rest }) => ({ ...rest, label: t(key) })), [t]);

  const trail = ROUTES[pathname];
  const title = trail ? t(trail[trail.length - 1] as MessageKey) : pathname.replace(/^\//, '');
  const breadcrumb =
    trail && trail.length > 1
      ? trail.map((key, i) => {
          const to = TRAIL_PARENT[key];
          return { label: t(key), ...(i < trail.length - 1 && to ? { to } : {}) };
        })
      : undefined;

  return (
    <AppShellLayout
      navItems={navItems}
      isAdmin={isAdmin}
      collapsed={state === 'collapsed'}
      onCollapsedChange={(c) => setState(c ? 'collapsed' : 'open')}
      profile={{ name: t('kit.layout.profile.guest'), ...(onShowShortcuts ? { onShowShortcuts } : {}) }}
      topbar={{ title, ...(breadcrumb ? { breadcrumb } : {}), ...topbarSlots }}
      {...(onOpenPalette ? { onOpenPalette } : {})}
    >
      <Outlet />
    </AppShellLayout>
  );
}

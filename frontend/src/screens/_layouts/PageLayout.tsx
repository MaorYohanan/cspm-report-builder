import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { useDataMode } from '../../api/dataMode';
import { viewAsOptions } from '../../api/viewAs';
import { useSession } from '../../api/session';
import { DEMO_TOOLS } from '../../app/demo';
import { BackendUnreachableBanner } from '../../app/BackendUnreachableBanner';
import { DemoDataChip } from '../../app/DemoDataChip';
import { useShowDemoChip } from '../../app/useShowDemoChip';
import { useHrefFor, type HrefFn } from '../../app/hrefFor';
import { useOverdueCount } from '../../app/overdueScans';
import { useShellChrome } from '../../app/useShellChrome';
import { messageKeyOf } from '../../api/errorMessages';
import { useI18n } from '../../i18n';
import { Badge } from '../../kit/data';
import { confirm, toast } from '../../kit/overlays';
import { AppShellLayout, Icon, LinkButton, PageHeader, SectionTabs, useKeepParams, useStoredString, type ProfileMenuSection, type SectionTab, type SidebarItem, type TopbarProps } from '../../kit/layout';
import { cx } from '../../kit/shared/cx';
import { ROLE_INFO, loc } from '../../mocks';
import { findScreenByPath, type ScreenArea } from '../registry';
import { useAccount } from '../../data';
import { signOutAndClear } from '../../data/report/signOut';
import { ChangePasswordDialog } from '../_shared-password';
import { useReportFacts, useReportFindingCount } from '../_lib/useReportFacts';
import { useProductParam } from '../_lib/useProductParam';
import { useScreenState } from '../_lib/useScreenState';
import { MOCK_NAV, RELATED, SECTIONS, buildTrail, rememberReportStep, sidebarTarget } from './nav';

export type PageWidth = 'narrow' | 'default' | 'wide' | 'full';

const MAX_W: Record<PageWidth, string> = {
  narrow: 'max-w-3xl',
  default: 'max-w-6xl',
  wide: 'max-w-[1440px]',
  full: 'max-w-none',
};

/** Horizontal padding of the content column, reused by the strip and the bottom bar so every edge lines up. */
const EDGE: Record<PageWidth, string> = {
  narrow: 'px-8',
  default: 'px-8',
  wide: 'px-8',
  full: 'px-6',
};

export interface PageLayoutProps {
  /** In-page heading (PageHeader). Defaults to the registry title of the route. */
  title?: ReactNode;
  description?: ReactNode;
  /** Small row under the title (counts, badges). */
  meta?: ReactNode;
  /** Inline-end action slot of the PageHeader. */
  actions?: ReactNode;
  /** Content width cap: narrow 768, default 1152, wide 1440, full unlimited. */
  width?: PageWidth;
  /** Content fills the viewport height (master-detail screens scroll inside their panes instead of the page). */
  fill?: boolean;
  /** false = no PageHeader (the screen draws its own header). */
  header?: boolean;
  /** Topbar overrides: badge next to the title, the one contextual primary action, a custom breadcrumb. */
  topbar?: Partial<Pick<TopbarProps, 'title' | 'titleBadge' | 'primaryAction' | 'breadcrumb' | 'saveStatus' | 'hideTitle'>> & {
    /** Replaces the LAST breadcrumb segment (the current page) with custom content, e.g. the report step menu. */
    currentCrumb?: ReactNode;
  };
  /** Full-width slot between the topbar and the content. */
  above?: ReactNode;
  /** Slim band under the topbar whose content lines up with the page content edges (ReportLayout: the step strip). */
  strip?: ReactNode;
  /** Sticky band at the bottom of the content area, aligned like `strip` (ReportLayout: the Back / Next bar). It is in flow, so content never hides under it. */
  bottom?: ReactNode;
  /** Hide the "demo data" chip (an expanded workspace gives every pixel to the content). The unreachable-server banner always stays. */
  hideDemoChip?: boolean;
  /** Extra classes of the scrolling main element (e.g. scroll padding for a sticky bottom bar). */
  mainClassName?: string;
  /** Slot at the inline-end of the content (a <PreviewRail>). */
  rail?: ReactNode;
  className?: string;
  children: ReactNode;
}

/** Sidebar items of the mock app with live badges (findings in the report, overdue scans). */
function useNavItems(hrefFor: HrefFn): SidebarItem[] {
  const { t, n } = useI18n();
  const { href } = useKeepParams();
  // Same source as the bell and the Overview: the products store (status from the last PUBLISHED version), never the static fixtures.
  const overdue = useOverdueCount();
  const findingCount = useReportFindingCount();
  const live = useDataMode() === 'live';
  return useMemo(() => {
    return MOCK_NAV.map<SidebarItem>((item) => ({
      id: item.id,
      // Each item lands on its first page; the report item resumes the step the user was on. The reviewer's ?role/?state ride along.
      to: href(sidebarTarget(item.id, hrefFor)),
      label: t(item.key),
      icon: item.icon,
      ...(item.adminOnly ? { adminOnly: true } : {}),
      ...(item.pinned ? { pinned: true } : {}),
      ...(item.id === 'report' && !(live && findingCount === 0) ? { badge: { value: findingCount, tone: 'neutral' as const, label: t('scr.nav.badge.findings', { count: n(findingCount) }) } } : {}),
      ...(item.id === 'products' && overdue > 0 ? { badge: { value: overdue, tone: 'danger' as const, label: t('scr.nav.badge.overdue', { count: n(overdue) }) } } : {}),
    }));
  }, [t, n, href, overdue, hrefFor, findingCount, live]);
}

/**
 * Page shell of every `app` screen: AppShell (sidebar with the active area derived from the route, topbar with
 * breadcrumb, search/palette, save status, notifications), a PageHeader (title / description / actions) and padded,
 * width-capped content. Screens only fill `children`.
 */
export function PageLayout({ title, description, meta, actions, width = 'default', fill = false, header = true, topbar, above, strip, bottom, hideDemoChip = false, mainClassName, rail, className, children }: PageLayoutProps) {
  const { t, lang } = useI18n();
  const { navigate } = useKeepParams();
  const { pathname, search } = useLocation();
  const { role, isAdmin, canWrite } = useScreenState();
  const { product } = useProductParam();
  const dataMode = useDataMode();
  const session = useSession();
  const hrefFor = useHrefFor();
  const chrome = useShellChrome();
  const facts = useReportFacts();
  const [sidebar, setSidebar] = useStoredString('cspm2_sidebar', 'open');
  const navItems = useNavItems(hrefFor);
  const [changingPassword, setChangingPassword] = useState(false);
  const account = useAccount();

  const screen = findScreenByPath(pathname);
  const showDemoChip = useShowDemoChip(screen?.id);
  const area: ScreenArea | undefined = screen?.area;
  const screenTitle = screen ? loc(screen.title, lang) : pathname;
  // Live mode with no session answer (server down / still loading): never present a made-up role.
  const roleKnown = dataMode !== 'live' || session.role !== null;
  const roleInfo = roleKnown ? ROLE_INFO.find((r) => r.id === role) : undefined;
  const roleName = (id: string) => loc(ROLE_INFO.find((r) => r.id === id)?.label ?? { he: id, en: id }, lang);

  useEffect(() => {
    if (screen) rememberReportStep(screen.id);
  }, [screen]);

  const trail = screen ? buildTrail(screen, { areaLabel: t(`scr.area.${screen.area}`), title: (s) => loc(s.title, lang), product: { id: product.id, name: product.name }, href: hrefFor }) : undefined;
  // A non-admin on an admin address sees the denied page: no trail that spells out the area they cannot enter.
  const crumb = topbar?.currentCrumb;
  const withCrumb = trail && crumb ? trail.map((item, i) => (i === trail.length - 1 ? { ...item, node: crumb } : item)) : trail;
  const breadcrumb = topbar?.breadcrumb ?? (area === 'admin' && !isAdmin ? undefined : withCrumb);
  const titleBadge = topbar?.titleBadge ?? (area === 'report' ? <Badge tone="neutral">{t('scr.report.draftBadge', { version: facts.version })}</Badge> : undefined);
  const saveStatus = topbar?.saveStatus ?? (area === 'report' ? chrome.topbarSlots.saveStatus : undefined);

  // Secondary navigation of multi-page areas (Governance, Admin). The admin strip never shows to non-admins (they get the denied page).
  const section = area ? SECTIONS[area] : undefined;
  const sectionTabs: SectionTab[] | undefined = header && section && (area !== 'admin' || isAdmin) ? section.tabs.map((d) => ({ id: d.screenId, label: t(d.key), to: hrefFor(d.screenId) })) : undefined;

  // Contextual cross-links to pages that belong together but are not siblings (see RELATED in nav.ts).
  const related = (screen ? RELATED[screen.id] : undefined)?.filter((l) => !l.needsWrite || canWrite);
  const headerActions =
    header && (actions || (related && related.length > 0)) ? (
      <>
        {actions}
        {related && related.length > 0 && (
          <nav aria-label={t('scr.nav.related.label')} className="flex items-center gap-1">
            {related.map((l) => (
              <LinkButton key={l.key} to={l.to({ productId: product.id }, hrefFor)} variant="ghost" size="sm" iconEnd={<Icon name="chevron" directional width={14} height={14} />}>
                {t(l.key)}
              </LinkButton>
            ))}
          </nav>
        )}
      </>
    ) : undefined;

  // "View as": a user sees their highest permission only and, when they have weaker ones too, can preview the app as any of them
  // whenever they like (display only: the server keeps enforcing the real role). A viewer has nothing to switch to, so no section.
  const viewAsRoles = dataMode === 'live' ? viewAsOptions(session.realRole) : [];
  const viewAsSection: ProfileMenuSection[] =
    viewAsRoles.length > 1
      ? [
          {
            id: 'view-as',
            heading: t('scr.nav.viewAs.heading'),
            links: viewAsRoles.map((r) => ({
              id: `viewas-${r}`,
              label: r === session.realRole ? t('scr.nav.viewAs.yours', { role: roleName(r) }) : roleName(r),
              onSelect: () => session.setViewAs(r === session.realRole ? null : r),
              current: r === role,
            })),
          },
        ]
      : [];

  // Demo-only tools (mock phase): preview another role without typing ?role=, and the way back to the screens index.
  const demoSections: ProfileMenuSection[] = DEMO_TOOLS
    ? [
        {
          id: 'demo',
          heading: t('scr.nav.demo.heading'),
          links: [
            // `?role=` is read in mock mode only: in live mode the real "View as" section above does this job.
            ...(dataMode === 'live'
              ? []
              : ROLE_INFO.map((r) => {
                  const params = new URLSearchParams(search);
                  params.set('role', r.id);
                  return { id: `role-${r.id}`, label: t('scr.nav.demo.viewAs', { role: loc(r.label, lang) }), to: `${pathname}?${params.toString()}`, current: role === r.id };
                })),
            { id: 'screens', label: t('scr.nav.demo.screens'), to: '/_screens' },
          ],
        },
      ]
    : [];
  const profileSections = [...viewAsSection, ...demoSections];
  // Local password sign-in: "Change password" under the same condition as Sign out (live: signed in; mock: a demo). A live session that does not
  // say `has_password` (an older server) asks for the current password; the server ignores it for a Google-only account anyway.
  const signedInLive = dataMode === 'live' && session.oauthEnabled && session.status === 'signedIn';
  const canChangePassword = dataMode !== 'live' || signedInLive;
  // "Sign out of other devices": ends every OTHER session of this account (server-side, `session_epoch`); this tab stays signed in.
  const signOutOthers = async () => {
    const ok = await confirm({ title: t('scr.session.others.title'), message: t('scr.session.others.body'), confirmLabel: t('scr.session.others.confirm') });
    if (!ok) return;
    try {
      await account.signOutOtherDevices();
      toast.success(t('scr.session.others.toast'));
    } catch (e) {
      toast.error(t(messageKeyOf(e)));
    }
  };

  return (
    <AppShellLayout
      navItems={navItems}
      isAdmin={isAdmin}
      collapsed={sidebar === 'collapsed'}
      onCollapsedChange={(c) => setSidebar(c ? 'collapsed' : 'open')}
      activeId={area ?? ''}
      onNavigate={(item) => navigate(item.to)}
      onOpenPalette={chrome.onOpenPalette}
      {...(mainClassName ? { mainClassName } : {})}
      profile={{
        // Live data mode: the real signed-in user (e-mail + role), Sign out = the server route (hidden when OAuth is off).
        name: dataMode === 'live' ? (session.email ?? t(session.status === 'error' ? 'scr.session.offline.name' : 'kit.layout.profile.guest')) : 'דנה כהן',
        ...(roleInfo ? { role: session.viewingAs ? t('scr.nav.viewAs.line', { role: loc(roleInfo.label, lang) }) : loc(roleInfo.label, lang) } : {}),
        onShowShortcuts: chrome.onShowShortcuts,
        ...(canChangePassword ? { onChangePassword: () => setChangingPassword(true) } : {}),
        ...(canChangePassword ? { onSignOutOthers: () => void signOutOthers() } : {}),
        ...(dataMode === 'live'
          ? signedInLive
            ? { onLogout: () => void signOutAndClear() }
            : {}
          : { onLogout: () => navigate('/mock/auth/login') }),
        ...(profileSections.length > 0 ? { sections: profileSections } : {}),
      }}
      topbar={{
        title: topbar?.title ?? screenTitle,
        ...(breadcrumb ? { breadcrumb } : {}),
        ...(titleBadge ? { titleBadge } : {}),
        ...(saveStatus ? { saveStatus } : {}),
        notifications: chrome.topbarSlots.notifications,
        ...(topbar?.primaryAction ? { primaryAction: topbar.primaryAction } : {}),
        ...(topbar?.hideTitle ? { hideTitle: true } : {}),
      }}
    >
      <div className={cx('flex flex-col', fill ? 'h-full' : 'min-h-full')}>
        {above}
        {strip && (
          <div className="shrink-0 border-b border-hairline bg-surface" data-testid="page-strip">
            <div className={cx('mx-auto w-full', MAX_W[width], EDGE[width])}>{strip}</div>
          </div>
        )}
        <div className={cx('flex flex-1', fill && 'min-h-0')}>
          <div className={cx('flex min-w-0 flex-1 flex-col', fill && 'min-h-0')}>
            <div className={cx('mx-auto flex w-full flex-col gap-6 px-8 py-6', MAX_W[width], fill && 'min-h-0 flex-1', className)}>
              <BackendUnreachableBanner />
              {showDemoChip && !hideDemoChip && <DemoDataChip />}
              {header && <PageHeader title={title ?? screenTitle} {...(description ? { subtitle: description } : {})} {...(meta ? { meta } : {})} {...(headerActions ? { actions: headerActions } : {})} />}
              {sectionTabs && section && <SectionTabs tabs={sectionTabs} activeId={screen?.id} label={t(section.label)} className="-mt-2" />}
              {children}
            </div>
          </div>
          {rail}
        </div>
        {bottom && (
          <div className="sticky bottom-0 z-sticky shrink-0 border-t border-hairline bg-surface" data-testid="page-bottom">
            <div className={cx('mx-auto w-full', MAX_W[width], EDGE[width])}>{bottom}</div>
          </div>
        )}
      </div>
      <ChangePasswordDialog open={changingPassword && canChangePassword} onClose={() => setChangingPassword(false)} hasPassword={dataMode === 'live' ? session.hasPassword !== false : true} email={dataMode === 'live' ? session.email : null} />
    </AppShellLayout>
  );
}

import { mockHref, type HrefFn } from '../../app/hrefFor';
import type { MessageKey } from '../../i18n';
import type { BreadcrumbItem, IconName } from '../../kit/layout';
import { SCREEN_BY_ID, areaEntry, screensOfArea, type ScreenArea, type ScreenDef } from '../registry';
import { REPORT_STEP_PATHS, type ReportStepId } from './reportSteps';

/**
 * THE navigation model of the app. It is data, so the shell, the section tabs, the breadcrumbs, the command palette,
 * the crawl test and `.plan/ui-upgrade/navigation-map.md` all read the same structure. The router will gain real auth
 * and data later; this structure is the real product's navigation and stays.
 */

/* ------------------------------------------------------------------ sidebar */
/** Sidebar of the mock app: the same six items as the real shell, routed under /mock. */
export interface MockNavItem {
  id: ScreenArea;
  key: MessageKey;
  icon: IconName;
  adminOnly?: boolean;
  pinned?: boolean;
}

export const MOCK_NAV: readonly MockNavItem[] = [
  { id: 'overview', key: 'nav.overview', icon: 'overview' },
  { id: 'report', key: 'nav.report', icon: 'report' },
  { id: 'products', key: 'nav.products', icon: 'products' },
  { id: 'governance', key: 'nav.governance', icon: 'governance' },
  { id: 'library', key: 'nav.library', icon: 'library' },
  { id: 'admin', key: 'nav.admin', icon: 'admin', adminOnly: true, pinned: true },
];

/** Landing screen of an area (Governance -> Exceptions, Admin -> Users, Products -> Registry, Current report -> Findings). */
/** `href` resolves the address in the current shell mode (default: the mock address, so pure callers and tests are unchanged). */
export const areaTarget = (area: ScreenArea, href: HrefFn = mockHref): string => href(areaEntry(area).id);

/* ------------------------------------------------------------------ current report: remember the step the user is on */
const STEP_KEY = 'cspm2_report_step';
/** Pages that belong to a step of the report without being a step: they keep the step they hang off. */
const STEP_OF_SCREEN: Record<string, ReportStepId> = {
  'report-details': 'details',
  'report-findings': 'findings',
  'report-finding-edit': 'findings',
  'report-wiz-import': 'findings',
  'report-review': 'review',
  'report-export': 'export',
};

export function rememberReportStep(screenId: string): void {
  const step = STEP_OF_SCREEN[screenId];
  if (!step) return;
  try {
    sessionStorage.setItem(STEP_KEY, step);
  } catch {
    /* storage unavailable: the sidebar falls back to Findings */
  }
}

/** Target of the "Current report" sidebar item: the step the user last worked on (Findings when there is none). */
export function sidebarTarget(area: ScreenArea, href: HrefFn = mockHref): string {
  if (area !== 'report') return areaTarget(area, href);
  try {
    const step = sessionStorage.getItem(STEP_KEY);
    if (step && step in REPORT_STEP_PATHS) return href(`report-${step}`);
  } catch {
    /* ignore */
  }
  return areaTarget('report', href);
}

/* ------------------------------------------------------------------ section tabs */
export interface SectionTabDef {
  screenId: string;
  key: MessageKey;
}

export interface SectionDef {
  area: ScreenArea;
  /** Accessible name of the tab strip (a unique nav landmark). */
  label: MessageKey;
  tabs: readonly SectionTabDef[];
}

/** Multi-page areas. Every tab is a registry screen and a real route. */
export const SECTIONS: Partial<Record<ScreenArea, SectionDef>> = {
  governance: {
    area: 'governance',
    label: 'scr.nav.sections.governance',
    tabs: [
      { screenId: 'gov-exceptions', key: 'scr.nav.tab.exceptions' },
      { screenId: 'gov-filter-rules', key: 'scr.nav.tab.filterRules' },
      { screenId: 'gov-memory', key: 'scr.nav.tab.memory' },
    ],
  },
  admin: {
    area: 'admin',
    label: 'scr.nav.sections.admin',
    tabs: [
      { screenId: 'admin-users', key: 'scr.nav.tab.users' },
      { screenId: 'admin-templates', key: 'scr.nav.tab.templates' },
      { screenId: 'admin-audit', key: 'scr.nav.tab.audit' },
      { screenId: 'admin-backup', key: 'scr.nav.tab.backup' },
    ],
  },
};

/** The product page's own tabs (ProductLayout): each keeps `?product=` in the URL. */
export const PRODUCT_TABS: readonly SectionTabDef[] = [
  { screenId: 'product-versions', key: 'scr.product.tab.versions' },
  { screenId: 'product-compare', key: 'scr.product.tab.compare' },
  { screenId: 'product-memory', key: 'scr.product.tab.memory' },
  { screenId: 'product-scans', key: 'scr.product.tab.scans' },
  { screenId: 'product-settings', key: 'scr.product.tab.settings' },
];

export const isProductPage = (screenId: string): boolean => PRODUCT_TABS.some((t) => t.screenId === screenId);

export function pathOf(screenId: string): string {
  const s = SCREEN_BY_ID.get(screenId);
  if (!s) throw new Error(`unknown screen ${screenId}`);
  return s.path;
}

/* ------------------------------------------------------------------ breadcrumbs */
/** Side pages that hang off another page: their trail goes through the parent. */
const PARENT_SCREEN: Record<string, string> = {
  'report-wiz-import': 'report-findings',
  'report-finding-edit': 'report-findings',
};

export interface TrailLabels {
  areaLabel: string;
  title: (s: ScreenDef) => string;
  product?: { id: string; name: string };
  /** Link resolver of the current shell mode (default: mock addresses). */
  href?: HrefFn;
}

/**
 * Area > Page trail with real links (product pages: Products > product > page). Areas with a single page (Overview,
 * Library) and the auth pages have no trail: the page title already is the whole hierarchy.
 */
export function buildTrail(screen: ScreenDef, labels: TrailLabels): BreadcrumbItem[] | undefined {
  const { area } = screen;
  if (area === 'auth' || screensOfArea(area).length <= 1) return undefined;
  const href = labels.href ?? mockHref;
  const items: BreadcrumbItem[] = [{ label: labels.areaLabel, to: areaTarget(area, href) }];
  if (isProductPage(screen.id) && labels.product) {
    items.push({ label: labels.product.name, to: href('product-versions', { productId: labels.product.id }) });
  }
  const parent = PARENT_SCREEN[screen.id] ? SCREEN_BY_ID.get(PARENT_SCREEN[screen.id]!) : undefined;
  if (parent) items.push({ label: labels.title(parent), to: href(parent.id) });
  items.push({ label: labels.title(screen) });
  return items;
}

/* ------------------------------------------------------------------ related pages (contextual cross-links) */
export interface RelatedContext {
  productId: string;
}

export interface RelatedLink {
  key: MessageKey;
  to: (ctx: RelatedContext, href: HrefFn) => string;
  /** Hidden from read-only roles (the target page is a write flow). */
  needsWrite?: boolean;
}

const WIZ_IMPORT: RelatedLink = { key: 'scr.nav.related.wizImport', to: (_ctx, href) => href('report-wiz-import'), needsWrite: true };

/**
 * Cross-links between pages that belong together but are not siblings in a tab strip. Rendered by PageLayout in the
 * header, in the same place on every screen. (Links that live inside a screen's own content stay in that screen.)
 */
export const RELATED: Readonly<Record<string, readonly RelatedLink[]>> = {
  'report-details': [WIZ_IMPORT],
  'report-review': [WIZ_IMPORT],
  'gov-filter-rules': [WIZ_IMPORT],
  'gov-memory': [{ key: 'scr.nav.related.productMemory', to: ({ productId }, href) => href('product-memory', { productId }) }],
  'product-memory': [{ key: 'scr.nav.related.govMemory', to: ({ productId }, href) => href('gov-memory', { productId }) }],
};

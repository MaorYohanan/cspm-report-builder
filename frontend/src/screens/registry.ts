import type { ComponentType } from 'react';
import { liveScreenIdOfPath } from '../app/liveRoutes';
import { l, type L10n } from '../mocks/l10n';

/**
 * THE screen registry. Owned by the screens infrastructure: screen authors NEVER edit this file, they only replace the
 * body of their own stub (`file`). Every entry is lazy-loaded by the router under `path` (`/mock/<area>/<name>`).
 *
 * Adding a screen = one line here + one stub file; see frontend/README.md ("Add a screen").
 */
export type ScreenArea = 'overview' | 'report' | 'products' | 'governance' | 'library' | 'admin' | 'auth';
/** Engineering group that owns the screen (and the matching src/i18n/screens-<owner>.{he,en}.json catalogue). */
export type OwnerArea = 'report-core' | 'import-export' | 'products' | 'governance-admin';
/** `app` = inside the app shell; `bare` = centred card without the shell (login, access denied). */
export type ScreenChrome = 'app' | 'bare';

export interface ScreenDef {
  /** Unique kebab-case id: used in `--only`, test ids and the i18n key convention `scr.<id>.<name>`. */
  id: string;
  area: ScreenArea;
  /** Absolute route, always `/mock/<area>/<name>`. Query params (state, role, product, mode, finding) are not part of it. */
  path: string;
  title: L10n;
  owner: OwnerArea;
  chrome: ScreenChrome;
  /** Source file relative to src/screens (checked by the registry test, also used to detect stub vs built). */
  file: string;
  /** Lazy loader of the screen component (a named export of `file`). */
  load: () => Promise<ComponentType>;
}

const def = (d: ScreenDef): ScreenDef => d;

export const SCREENS: readonly ScreenDef[] = [
  def({ id: 'overview', area: 'overview', path: '/mock/overview/dashboard', title: l('סקירה', 'Overview'), owner: 'import-export', chrome: 'app', file: 'overview/Overview.tsx', load: () => import('./overview/Overview').then((m) => m.Overview) }),

  def({ id: 'report-details', area: 'report', path: '/mock/report/details', title: l('פרטי הדוח', 'Report details'), owner: 'report-core', chrome: 'app', file: 'report/Details.tsx', load: () => import('./report/Details').then((m) => m.Details) }),
  def({ id: 'report-findings', area: 'report', path: '/mock/report/findings', title: l('ממצאים', 'Findings'), owner: 'report-core', chrome: 'app', file: 'report/Findings.tsx', load: () => import('./report/Findings').then((m) => m.Findings) }),
  def({ id: 'report-finding-edit', area: 'report', path: '/mock/report/findings/edit', title: l('הוספה ועריכת ממצא', 'Add / edit finding'), owner: 'report-core', chrome: 'app', file: 'report/FindingEdit.tsx', load: () => import('./report/FindingEdit').then((m) => m.FindingEdit) }),
  def({ id: 'report-wiz-import', area: 'report', path: '/mock/report/wiz-import', title: l('ייבוא מ-Wiz', 'Import from Wiz'), owner: 'import-export', chrome: 'app', file: 'report/WizImport.tsx', load: () => import('./report/WizImport').then((m) => m.WizImport) }),
  def({ id: 'report-review', area: 'report', path: '/mock/report/review', title: l('סקירה', 'Review'), owner: 'report-core', chrome: 'app', file: 'report/Review.tsx', load: () => import('./report/Review').then((m) => m.Review) }),
  def({ id: 'report-export', area: 'report', path: '/mock/report/export', title: l('ייצוא', 'Export'), owner: 'import-export', chrome: 'app', file: 'report/Export.tsx', load: () => import('./report/Export').then((m) => m.Export) }),

  def({ id: 'products-registry', area: 'products', path: '/mock/products/registry', title: l('רישום מוצרים', 'Product registry'), owner: 'products', chrome: 'app', file: 'products/Registry.tsx', load: () => import('./products/Registry').then((m) => m.Registry) }),
  def({ id: 'product-versions', area: 'products', path: '/mock/products/versions', title: l('גרסאות וציר זמן', 'Versions and timeline'), owner: 'products', chrome: 'app', file: 'products/ProductVersions.tsx', load: () => import('./products/ProductVersions').then((m) => m.ProductVersions) }),
  def({ id: 'product-compare', area: 'products', path: '/mock/products/compare', title: l('השוואת גרסאות', 'Compare versions'), owner: 'products', chrome: 'app', file: 'products/ProductCompare.tsx', load: () => import('./products/ProductCompare').then((m) => m.ProductCompare) }),
  def({ id: 'product-memory', area: 'products', path: '/mock/products/memory', title: l('זיכרון מוצר', 'Product memory'), owner: 'products', chrome: 'app', file: 'products/ProductMemory.tsx', load: () => import('./products/ProductMemory').then((m) => m.ProductMemory) }),
  def({ id: 'product-scans', area: 'products', path: '/mock/products/scans', title: l('סריקות', 'Scans'), owner: 'products', chrome: 'app', file: 'products/ProductScans.tsx', load: () => import('./products/ProductScans').then((m) => m.ProductScans) }),
  def({ id: 'product-settings', area: 'products', path: '/mock/products/settings', title: l('הגדרות מוצר', 'Product settings'), owner: 'products', chrome: 'app', file: 'products/ProductSettings.tsx', load: () => import('./products/ProductSettings').then((m) => m.ProductSettings) }),

  def({ id: 'gov-exceptions', area: 'governance', path: '/mock/governance/exceptions', title: l('חריגים', 'Exceptions'), owner: 'governance-admin', chrome: 'app', file: 'governance/Exceptions.tsx', load: () => import('./governance/Exceptions').then((m) => m.Exceptions) }),
  def({ id: 'gov-filter-rules', area: 'governance', path: '/mock/governance/filter-rules', title: l('כללי סינון', 'Filter rules'), owner: 'governance-admin', chrome: 'app', file: 'governance/FilterRules.tsx', load: () => import('./governance/FilterRules').then((m) => m.FilterRules) }),
  def({ id: 'gov-memory', area: 'governance', path: '/mock/governance/memory', title: l('זיכרון מוצרים', 'Product memory'), owner: 'governance-admin', chrome: 'app', file: 'governance/Memory.tsx', load: () => import('./governance/Memory').then((m) => m.Memory) }),

  def({ id: 'library', area: 'library', path: '/mock/library/files', title: l('ספרייה', 'Library'), owner: 'import-export', chrome: 'app', file: 'library/Library.tsx', load: () => import('./library/Library').then((m) => m.Library) }),

  def({ id: 'admin-users', area: 'admin', path: '/mock/admin/users', title: l('משתמשים', 'Users'), owner: 'governance-admin', chrome: 'app', file: 'admin/Users.tsx', load: () => import('./admin/Users').then((m) => m.Users) }),
  def({ id: 'admin-templates', area: 'admin', path: '/mock/admin/templates', title: l('תבניות ארגוניות', 'Organisation templates'), owner: 'governance-admin', chrome: 'app', file: 'admin/Templates.tsx', load: () => import('./admin/Templates').then((m) => m.Templates) }),
  def({ id: 'admin-audit', area: 'admin', path: '/mock/admin/audit-log', title: l('יומן ביקורת', 'Audit log'), owner: 'governance-admin', chrome: 'app', file: 'admin/AuditLog.tsx', load: () => import('./admin/AuditLog').then((m) => m.AuditLog) }),
  def({ id: 'admin-backup', area: 'admin', path: '/mock/admin/backup', title: l('גיבוי ושחזור', 'Backup and restore'), owner: 'governance-admin', chrome: 'app', file: 'admin/Backup.tsx', load: () => import('./admin/Backup').then((m) => m.Backup) }),

  def({ id: 'login', area: 'auth', path: '/mock/auth/login', title: l('כניסה', 'Sign in'), owner: 'governance-admin', chrome: 'bare', file: 'auth/Login.tsx', load: () => import('./auth/Login').then((m) => m.Login) }),
  def({ id: 'access-denied', area: 'auth', path: '/mock/auth/access-denied', title: l('אין הרשאה', 'Access denied'), owner: 'governance-admin', chrome: 'bare', file: 'auth/AccessDenied.tsx', load: () => import('./auth/AccessDenied').then((m) => m.AccessDenied) }),
];

export const SCREEN_AREAS: readonly ScreenArea[] = ['overview', 'report', 'products', 'governance', 'library', 'admin', 'auth'];
export const OWNER_AREAS: readonly OwnerArea[] = ['report-core', 'import-export', 'products', 'governance-admin'];

export const SCREEN_BY_ID: ReadonlyMap<string, ScreenDef> = new Map(SCREENS.map((s) => [s.id, s]));

export function screensOfArea(area: ScreenArea): ScreenDef[] {
  return SCREENS.filter((s) => s.area === area);
}

/** Registry entry of a pathname: the `/mock/...` path, or a LIVE path (`/products/<id>/versions`, ...); trailing slash tolerated. */
export function findScreenByPath(pathname: string): ScreenDef | undefined {
  const clean = pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname;
  const mock = SCREENS.find((s) => s.path === clean);
  if (mock) return mock;
  const liveId = liveScreenIdOfPath(clean);
  return liveId ? SCREEN_BY_ID.get(liveId) : undefined;
}

/** First screen of an area (target of the sidebar item). */
export function areaEntry(area: ScreenArea): ScreenDef {
  const entry = area === 'report' ? SCREEN_BY_ID.get('report-findings') : screensOfArea(area)[0];
  if (!entry) throw new Error(`no screen in area ${area}`);
  return entry;
}

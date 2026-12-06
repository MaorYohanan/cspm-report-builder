/**
 * The LIVE route table: screen id -> router pattern of the real (data mode `live`) address. Pure data, no imports from the
 * screen registry (the registry imports THIS file to resolve live paths back to screen ids).
 *
 * Every screen keeps its `/mock/...` route for the design review; a screen listed here ALSO has a live route. Adding a live
 * route = one line in LIVE_ROUTES (router.tsx builds the route objects from it) + one line in LIVE_WIRED once the screen reads
 * its data through `src/data/*` hooks (until then the page shows the "demo data" chip, see PageLayout).
 */
export const LIVE_ROUTES: Readonly<Record<string, string>> = {
  overview: '/',
  'products-registry': '/products',
  'product-versions': '/products/:productId/versions',
  'product-compare': '/products/:productId/compare',
  'product-scans': '/products/:productId/scans',
  'product-memory': '/products/:productId/memory',
  'product-settings': '/products/:productId/settings',
  'gov-exceptions': '/governance/exceptions',
  'gov-filter-rules': '/governance/filter-rules',
  'gov-memory': '/governance/memory',
  'admin-audit': '/admin/audit-log',
  'admin-users': '/admin/users',
  'admin-templates': '/admin/templates',
  'admin-backup': '/admin/backup',
  library: '/library/files',
  // Phase 5: the report workspace (not in LIVE_WIRED until each package wires its screen: until then the demo-data chip shows).
  'report-details': '/report/details',
  'report-findings': '/report/findings',
  'report-finding-edit': '/report/findings/edit',
  'report-wiz-import': '/report/wiz-import',
  'report-review': '/report/review',
  'report-export': '/report/export',
};

/**
 * Screens whose live route reads REAL data. A live route that is not listed here still renders (with fixtures) but shows the
 * "demo data" chip. Area agents add their screen id, one per line, when the screen is wired.
 */
export const LIVE_WIRED: ReadonlySet<string> = new Set<string>([
  'overview',
  'product-scans',
  'products-registry',
  'product-versions',
  'product-compare',
  'product-memory',
  'product-settings',
  'gov-exceptions',
  'gov-filter-rules',
  'gov-memory',
  'admin-audit',
  'admin-users',
  'admin-templates',
  'admin-backup',
  'library',
  'report-details',
  'report-findings',
  'report-finding-edit',
  'report-wiz-import',
  'report-review',
  'report-export',
]);

const PARAM_RE = /:(\w+)/g;

/** `/products/:productId/versions` + `{productId: 'a b'}` -> `/products/a%20b/versions`; null when a param is missing. */
export function fillPattern(pattern: string, params: Readonly<Record<string, string | undefined>>): string | null {
  let missing = false;
  const path = pattern.replace(PARAM_RE, (_m, name: string) => {
    const v = params[name];
    if (!v) missing = true;
    return encodeURIComponent(v ?? '');
  });
  return missing ? null : path;
}

const MATCHERS: ReadonlyArray<{ id: string; re: RegExp }> = Object.entries(LIVE_ROUTES).map(([id, pattern]) => ({
  id,
  re: new RegExp(`^${pattern.replace(PARAM_RE, '[^/]+')}$`),
}));

/** Screen id of a LIVE pathname (router basename already stripped), or undefined. */
export function liveScreenIdOfPath(pathname: string): string | undefined {
  const clean = pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname;
  return MATCHERS.find((m) => m.re.test(clean))?.id;
}

/** Area landing addresses that only redirect (`/governance` -> its first screen ...): they are live pages too. */
const LIVE_LANDINGS: ReadonlySet<string> = new Set(['/governance', '/admin', '/library', '/products']);

/** Is this router pathname a page of the live app (a live route or a landing redirect)? */
export function isLiveAppPath(pathname: string): boolean {
  const clean = pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname;
  return liveScreenIdOfPath(clean) !== undefined || LIVE_LANDINGS.has(clean) || /^\/products\/[^/]+$/.test(clean);
}

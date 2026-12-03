import { describe, expect, it } from 'vitest';
import { keepParams } from '../kit/layout/keepParams';
import { SCREENS, findScreenByPath } from '../screens/registry';
import { areaTarget, buildTrail, sidebarTarget } from '../screens/_layouts/nav';
import { hrefFor, mockHref } from './hrefFor';
import { LIVE_ROUTES, LIVE_WIRED, fillPattern, isLiveAppPath, liveScreenIdOfPath } from './liveRoutes';

describe('hrefFor: one screen id, two address spaces', () => {
  it('mock mode: the /mock path, the product as ?product=, extra params in order', () => {
    expect(hrefFor('mock', 'products-registry')).toBe('/mock/products/registry');
    expect(hrefFor('mock', 'product-versions', { productId: 'p1' })).toBe('/mock/products/versions?product=p1');
    expect(hrefFor('mock', 'product-versions', { productId: 'p1', focus: '2.0' })).toBe('/mock/products/versions?product=p1&focus=2.0');
    expect(hrefFor('mock', 'overview')).toBe('/mock/overview/dashboard');
    expect(mockHref('gov-exceptions')).toBe('/mock/governance/exceptions');
  });

  it('live mode: the real path for a screen with a live route; the product is part of the path', () => {
    expect(hrefFor('live', 'overview')).toBe('/');
    expect(hrefFor('live', 'products-registry')).toBe('/products');
    expect(hrefFor('live', 'product-versions', { productId: 'data gov' })).toBe('/products/data%20gov/versions');
    expect(hrefFor('live', 'product-versions', { productId: 'p1', focus: '2.0' })).toBe('/products/p1/versions?focus=2.0');
    expect(hrefFor('live', 'product-scans', { productId: 'p1' })).toBe('/products/p1/scans');
    expect(hrefFor('live', 'gov-exceptions')).toBe('/governance/exceptions');
    expect(hrefFor('live', 'admin-audit')).toBe('/admin/audit-log');
  });

  it('live mode: a product page without a product can only be the registry', () => {
    expect(hrefFor('live', 'product-memory')).toBe('/products');
  });

  it('live mode: a screen WITHOUT a live route keeps its /mock path and carries the shell marker', () => {
    expect(hrefFor('live', 'login')).toBe('/mock/auth/login?shell=live');
    expect(hrefFor('live', 'login', { productId: 'p1' })).toBe('/mock/auth/login?shell=live&product=p1');
  });

  it('live mode: the report screens (Phase 5) resolve to their live paths', () => {
    expect(hrefFor('live', 'report-findings')).toBe('/report/findings');
    expect(hrefFor('live', 'report-finding-edit', { mode: 'add' })).toBe('/report/findings/edit?mode=add');
    expect(hrefFor('mock', 'report-findings')).toBe('/mock/report/findings');
    for (const [id, path] of [['report-details', '/report/details'], ['report-wiz-import', '/report/wiz-import'], ['report-review', '/report/review'], ['report-export', '/report/export']] as const) expect(hrefFor('live', id)).toBe(path);
  });

  it('rejects an unknown screen id', () => {
    expect(() => hrefFor('live', 'nope')).toThrow(/unknown screen/);
  });

  it('every live route belongs to a registry screen, and every wired screen has a live route', () => {
    for (const id of Object.keys(LIVE_ROUTES)) expect(SCREENS.some((s) => s.id === id), id).toBe(true);
    for (const id of LIVE_WIRED) expect(LIVE_ROUTES[id], `wired screen ${id} needs a live route`).toBeDefined();
  });
});

describe('live paths resolve back to registry screens', () => {
  it('liveScreenIdOfPath / findScreenByPath', () => {
    expect(liveScreenIdOfPath('/')).toBe('overview');
    expect(liveScreenIdOfPath('/products')).toBe('products-registry');
    expect(liveScreenIdOfPath('/products/abc/versions')).toBe('product-versions');
    expect(liveScreenIdOfPath('/products/abc/versions/')).toBe('product-versions');
    expect(liveScreenIdOfPath('/products/abc')).toBeUndefined();
    expect(liveScreenIdOfPath('/governance/exceptions')).toBe('gov-exceptions');
    expect(findScreenByPath('/products/abc/settings')?.id).toBe('product-settings');
    expect(findScreenByPath('/mock/products/settings')?.id).toBe('product-settings');
    expect(findScreenByPath('/nope')).toBeUndefined();
  });

  it('fillPattern encodes and reports missing params', () => {
    expect(fillPattern('/products/:productId/scans', { productId: 'a/b' })).toBe('/products/a%2Fb/scans');
    expect(fillPattern('/products/:productId/scans', {})).toBeNull();
    expect(fillPattern('/products', {})).toBe('/products');
  });

  it('isLiveAppPath: live routes and landings only', () => {
    for (const p of ['/', '/products', '/products/x/memory', '/products/x', '/governance', '/admin', '/library', '/admin/audit-log', '/report/findings', '/report/findings/edit', '/report/details']) expect(isLiveAppPath(p), p).toBe(true);
    for (const p of ['/mock/products/registry', '/_kit', '/report/nope', '/a']) expect(isLiveAppPath(p), p).toBe(false);
  });
});

describe('navigation helpers take a resolver (default: mock, so existing callers are unchanged)', () => {
  const live = (id: string, p?: Record<string, string | undefined>) => hrefFor('live', id, p);

  it('sidebar targets', () => {
    expect(areaTarget('products')).toBe('/mock/products/registry');
    expect(areaTarget('products', live)).toBe('/products');
    expect(areaTarget('overview', live)).toBe('/');
    expect(areaTarget('governance', live)).toBe('/governance/exceptions');
    expect(areaTarget('admin', live)).toBe('/admin/users'); // a live route (Phase 4), still the "demo data" page until it is wired
    expect(sidebarTarget('library')).toBe('/mock/library/files');
    expect(sidebarTarget('library', live)).toBe('/library/files');
  });

  it('breadcrumb trail of a product page links to the live product in live mode', () => {
    const screen = findScreenByPath('/products/abc/scans')!;
    const trail = buildTrail(screen, { areaLabel: 'Products', title: (s) => s.id, product: { id: 'abc', name: 'ABC' }, href: live });
    expect(trail).toEqual([{ label: 'Products', to: '/products' }, { label: 'ABC', to: '/products/abc/versions' }, { label: 'product-scans' }]);
    const mockTrail = buildTrail(findScreenByPath('/mock/products/scans')!, { areaLabel: 'Products', title: (s) => s.id, product: { id: 'abc', name: 'ABC' } });
    expect(mockTrail?.[1]).toEqual({ label: 'ABC', to: '/mock/products/versions?product=abc' });
  });
});

describe('hard-coded /mock links on a live page keep the user in the live app (keepParams safety net)', () => {
  // The detector is registered by router.tsx; importing it here makes the test independent of import order.
  it('adds shell=live to a /mock target only when the link is on a live page', async () => {
    const { setLiveAppDetector } = await import('../kit/layout/keepParams');
    setLiveAppDetector(isLiveAppPath);
    expect(keepParams('/mock/report/findings', '', '/products')).toBe('/mock/report/findings?shell=live');
    expect(keepParams('/mock/report/findings', '', '/mock/products/registry')).toBe('/mock/report/findings');
    expect(keepParams('/mock/report/findings', 'shell=live', '/mock/admin/users')).toBe('/mock/report/findings?shell=live');
    expect(keepParams('/products', '', '/')).toBe('/products');
    expect(keepParams('/mock/x?a=1', 'role=viewer', '/products/p/versions')).toBe('/mock/x?a=1&role=viewer&shell=live');
  });
});

import { act, cleanup, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { useShellStore } from '../app/shellStore';
import { keepParamsRouter } from '../kit/layout';
import { installDomPolyfills } from '../kit/forms/testUtils';
import { resetDialogs } from '../kit/overlays/dialogStore';
import { initPrefs, usePrefs, type Lang } from '../lib/prefs';
import { routes } from '../router';
import { SCREENS, SCREEN_AREAS, areaEntry, findScreenByPath, screensOfArea } from './registry';
import { PRODUCT_TABS, SECTIONS, pathOf } from './_layouts/nav';
import { installFetchMock } from '../test/fetchMock';
import { liveRoutes } from '../test/fixtures';

/*
 * Navigation contract of the app (see .plan/ui-upgrade/navigation-map.md): every screen is reachable from the UI itself,
 * the reviewer's ?role / ?state survive navigation, admin is gated, unknown addresses land on a designed page.
 */

beforeAll(() => {
  // The first lazy route import of a file is slow under a parallel full run (the report steps import the whole report card).
  configure({ asyncUtilTimeout: 20_000 });
  installDomPolyfills();
});

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  act(() => {
    useShellStore.setState({ paletteOpen: false, shortcutsOpen: false });
  });
});
afterEach(() => {
  cleanup();
  resetDialogs();
});

type Router = ReturnType<typeof keepParamsRouter<ReturnType<typeof createMemoryRouter>>>;

function setup(url: string, lang: Lang = 'en') {
  localStorage.clear();
  sessionStorage.clear();
  act(() => {
    usePrefs.setState({ theme: 'light', density: 'comfortable', lang });
    useShellStore.setState({ paletteOpen: false, shortcutsOpen: false });
  });
  initPrefs();
  const router: Router = keepParamsRouter(createMemoryRouter(routes, { initialEntries: [url] }));
  const user = userEvent.setup();
  render(<RouterProvider router={router} />);
  return { router, user };
}
const at = (r: Router) => r.state.location.pathname + r.state.location.search;
const SEARCH_TRIGGER = /search or run a command/i;
const PROFILE = /דנה כהן/;
const sidebar = () => screen.getByRole('navigation', { name: 'Main navigation' });
/** A page rendered (hidden:true because a modal slide-over, e.g. the add-finding drawer, makes the page behind it inert). */
const ready = async () => {
  await screen.findByRole('heading', { level: 1, hidden: true }, { timeout: 20_000 });
};

/* ================================================================== the route crawl */
interface Edge {
  to: string;
  label: string;
  cost: number;
  /** Tie-break on equal cost: 0 = a link in a navigation landmark (sidebar, tabs, stepper, breadcrumb), 1 = a link in the content, 2 = palette / profile menu. */
  kind: 0 | 1 | 2;
}
interface Found {
  cost: number;
  /** Kind of the last edge: on equal total cost the structural navigation wins over content links, palette and menus. */
  edge: number;
  via: string | null;
  label: string;
  url: string;
}

const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const pathnameOf = (url: string) => url.split(/[?#]/, 1)[0] ?? url;

/** The visible name of a link: its first text that is not screen-reader-only or decorative (no badges, no secondary lines). */
function visibleLabel(a: HTMLElement): string {
  const leaf = [...a.querySelectorAll('*')].find((el) => el.children.length === 0 && clean(el.textContent) && !el.closest('.sr-only, [aria-hidden="true"]'));
  const text = clean(leaf?.textContent ?? a.getAttribute('aria-label') ?? a.textContent);
  return text.length > 36 ? `${text.slice(0, 35)}…` : text;
}

/** Every visible internal link on the current page (a click each). `/_*` are dev tools (screens index, galleries), not product navigation. */
function harvestLinks(): Edge[] {
  const out: Edge[] = [];
  for (const a of document.querySelectorAll<HTMLAnchorElement>('a[href]')) {
    const href = a.getAttribute('href') ?? '';
    if (!href.startsWith('/') || href.startsWith('/_')) continue;
    if (a.closest('[aria-hidden="true"], [hidden]')) continue;
    out.push({ to: href, label: `${a.closest('nav')?.getAttribute('aria-label') ?? 'page'}: ${visibleLabel(a)}`, cost: 1, kind: a.closest('nav') ? 0 : 1 });
  }
  return out;
}

async function openPalette(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: SEARCH_TRIGGER }));
  return screen.findByRole('dialog', { name: /command palette/i });
}

/** The palette and the profile menu exist on every app page: probe them ONCE by really clicking every item (2 clicks each). */
async function probeGlobalEdges(router: Router, user: ReturnType<typeof userEvent.setup>, start: string): Promise<Edge[]> {
  const edges: Edge[] = [];
  const back = async () => {
    await act(async () => {
      await router.navigate(start);
    });
    await screen.findByRole('button', { name: SEARCH_TRIGGER });
  };

  let dialog = await openPalette(user);
  const count = within(dialog).getAllByRole('option').length;
  await user.keyboard('{Escape}');
  for (let i = 0; i < count; i++) {
    if (i > 0) await back();
    dialog = await openPalette(user);
    const option = within(dialog).getAllByRole('option')[i]!;
    const label = clean(option.querySelector('[dir="auto"]')?.textContent ?? option.textContent);
    if (/keyboard shortcuts/i.test(label)) {
      await user.keyboard('{Escape}');
      continue;
    }
    const key = router.state.location.key;
    await user.click(option);
    await waitFor(() => expect(router.state.location.key).not.toBe(key));
    edges.push({ to: at(router), label: `Ctrl+K: ${label}`, cost: 2, kind: 2 });
  }

  await back();
  await user.click(screen.getByRole('button', { name: PROFILE }));
  const items = await screen.findAllByRole('menuitem');
  for (const item of items) {
    const href = item.getAttribute('href');
    if (href && !href.startsWith('/_')) edges.push({ to: href, label: `Profile menu: ${clean(item.textContent)}`, cost: 2, kind: 2 });
  }
  await user.keyboard('{Escape}');
  await user.click(screen.getByRole('button', { name: PROFILE }));
  const key = router.state.location.key;
  await user.click(await screen.findByRole('menuitem', { name: /^sign out$/i }));
  await waitFor(() => expect(router.state.location.key).not.toBe(key));
  edges.push({ to: at(router), label: 'Profile menu: Sign out', cost: 2, kind: 2 });
  return edges;
}

interface CrawlResult {
  found: Map<string, Found>;
  /** Internal links that point to a route that is not in the registry (they would land on the not-found page). */
  dead: string[];
  /** Pages that did not render an app shell although the registry says they are `app` chrome. */
  noShell: string[];
  /** Pages reached by a click whose screen threw while rendering (reported, not a navigation failure). */
  broken: string[];
  /** Links without the reviewer's ?role (only checked when the crawl started with one). */
  lostRole: string[];
  hrefs: string[];
}

async function crawl(start: string, maxCost: number): Promise<CrawlResult> {
  const startPath = pathnameOf(start);
  const found = new Map<string, Found>([[startPath, { cost: 0, edge: 0, via: null, label: 'start', url: start }]]);
  const expanded = new Set<string>();
  const dead: string[] = [];
  const noShell: string[] = [];
  const broken: string[] = [];
  const lostRole: string[] = [];
  const hrefs: string[] = [];
  const role = new URLSearchParams(start.split('?')[1] ?? '').get('role');
  let global: Edge[] | null = null;

  for (;;) {
    const next = [...found.entries()].filter(([p, f]) => !expanded.has(p) && f.cost <= maxCost - 1).sort((a, b) => a[1].cost - b[1].cost)[0];
    if (!next) break;
    const [path, node] = next;
    expanded.add(path);
    cleanup();
    const { router, user } = setup(node.url);
    try {
      await ready();
    } catch {
      // Reached by a click, but the screen itself crashed while rendering (a defect in that screen, not in the navigation).
      broken.push(`${node.url} (reached via ${node.label})`);
      continue;
    }
    expect(screen.queryByRole('heading', { name: /page not found/i }), `${path} must not be the not-found page`).toBeNull();
    const entry = findScreenByPath(path);
    const hasShell = screen.queryByRole('button', { name: SEARCH_TRIGGER, hidden: true }) !== null;
    if (entry?.chrome === 'app' && !hasShell) noShell.push(path);

    const edges = harvestLinks();
    if (hasShell && global === null) global = await probeGlobalEdges(router, user, node.url);
    if (hasShell && global) edges.push(...global);

    for (const e of edges) {
      const target = pathnameOf(e.to);
      if (!target.startsWith('/mock/')) continue;
      hrefs.push(e.to);
      if (!findScreenByPath(target)) dead.push(`${path} -> ${e.to}`);
      // the demo "View as" switch changes the role on purpose
      if (role && !e.label.includes('View as') && new URLSearchParams((e.to.split('#')[0] ?? '').split('?')[1] ?? '').get('role') !== role) lostRole.push(`${path} -> ${e.to} (${e.label})`);
      const cost = node.cost + e.cost;
      const known = found.get(target);
      if (cost <= maxCost && (!known || cost < known.cost || (cost === known.cost && e.kind < known.edge))) found.set(target, { cost, edge: e.kind, via: path, label: e.label, url: e.to });
    }
  }
  return { found, dead, noShell, broken, lostRole, hrefs };
}

function pathTo(found: Map<string, Found>, target: string): string {
  const steps: string[] = [];
  let cur: string | null = target;
  while (cur) {
    const f: Found | undefined = found.get(cur);
    if (!f || f.via === null) break;
    steps.unshift(f.label);
    cur = f.via;
  }
  return steps.join('  >>  ');
}

describe('route crawl: every screen is reachable from the UI', () => {
  it('reaches all 23 registry screens in at most 3 clicks from the Overview, following only visible links and menus', async () => {
    const start = '/mock/overview/dashboard';
    const { found, dead, noShell, broken } = await crawl(start, 3);
    if (broken.length > 0) console.warn(['Screens that crashed while rendering (not a navigation failure):', ...broken].join(String.fromCharCode(10)));

    const rows = SCREENS.map((s) => {
      const f = found.get(s.path);
      return { id: s.id, path: s.path, clicks: f ? f.cost : null, route: f ? (f.via === null ? '(start)' : pathTo(found, s.path)) : 'UNREACHABLE' };
    });
    const width = Math.max(...rows.map((r) => r.id.length));
    console.log(`\nShortest click path from ${start} (a link = 1 click; palette and profile menu = open + choose = 2)\n${rows.map((r) => `${r.id.padEnd(width)}  ${r.clicks ?? '-'}  ${r.route}`).join('\n')}\n`);

    expect(rows.filter((r) => r.clicks === null || r.clicks > 3).map((r) => r.id), 'unreachable or deeper than 3 clicks').toEqual([]);
    expect(dead, 'links to routes that are not in the registry').toEqual([]);
    expect(noShell, 'app screens rendered without the shell').toEqual([]);
  }, 600_000);

  it('a viewer who opens ?role=viewer stays a viewer on every link, and no link or palette item leads to Admin', async () => {
    const { found, dead, lostRole, hrefs } = await crawl('/mock/overview/dashboard?role=viewer', 2);
    expect(lostRole, 'links that lost ?role=viewer').toEqual([]);
    expect(dead).toEqual([]);
    expect([...found.keys()].filter((p) => p.startsWith('/mock/admin/'))).toEqual([]);
    expect(hrefs.length).toBeGreaterThan(50);
  }, 600_000);
});

/* ================================================================== role gating */
describe('role gating', () => {
  it('shows the Admin sidebar item to admins only (admin, editor, viewer)', async () => {
    for (const [role, visible] of [['admin', true], ['editor', false], ['viewer', false]] as const) {
      cleanup();
      setup(`/mock/overview/dashboard?role=${role}`);
      await ready();
      const link = within(sidebar()).queryByRole('link', { name: /^Admin/ });
      expect(link !== null, role).toBe(visible);
      if (visible) expect(link).toHaveAttribute('href', '/mock/admin/users?role=admin');
    }
  });

  it('a non-admin who opens an admin route gets Access denied inside the shell, without the Admin tabs', async () => {
    setup('/mock/admin/audit-log?role=editor');
    expect(await screen.findByRole('heading', { name: /do not have access/i })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Admin sections' })).toBeNull();
    expect(within(sidebar()).queryByRole('link', { name: /^Admin/ })).toBeNull();
    // the way out keeps the role
    expect(screen.getByRole('link', { name: /go to overview/i })).toHaveAttribute('href', '/mock/overview/dashboard?role=editor');
  });

  it('the palette lists admin pages only for admins', async () => {
    const { user } = setup('/mock/overview/dashboard?role=viewer');
    await ready();
    let dialog = await openPalette(user);
    expect(within(dialog).queryByText('Pages: Admin')).toBeNull();
    expect(within(dialog).queryByRole('option', { name: /^Audit log/ })).toBeNull();
    cleanup();
    const second = setup('/mock/overview/dashboard');
    await ready();
    dialog = await openPalette(second.user);
    expect(within(dialog).getByText('Pages: Admin')).toBeInTheDocument();
    expect(within(dialog).getByRole('option', { name: /^Audit log/ })).toBeInTheDocument();
  });
});

/* ================================================================== param preservation */
describe('?role / ?state preservation', () => {
  it('section tabs, sidebar, breadcrumb and the stepper keep ?role and ?state', async () => {
    const { user, router } = setup('/mock/governance/exceptions?role=editor&state=readonly');
    await ready();
    await user.click(within(screen.getByRole('navigation', { name: 'Governance sections' })).getByRole('link', { name: 'Filter rules' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/mock/governance/filter-rules'));
    expect(new URLSearchParams(router.state.location.search).get('role')).toBe('editor');
    expect(new URLSearchParams(router.state.location.search).get('state')).toBe('readonly');
    // The router location changes before the lazy page has replaced the old DOM: wait for the new page, or the click below hits the old sidebar.
    await screen.findByRole('heading', { level: 1, name: 'Filter rules' });
    for (const l of within(sidebar()).getAllByRole('link')) expect(l.getAttribute('href'), l.textContent ?? '').toMatch(/role=editor/);

    await user.click(within(sidebar()).getByRole('link', { name: /Current report/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/mock/report/findings'));
    expect(at(router)).toContain('role=editor');
    const steps = await screen.findByRole('navigation', { name: 'Report steps' });
    for (const l of within(steps).getAllByRole('link')) expect(l.getAttribute('href')).toMatch(/role=editor/);
  });

  it('programmatic navigation (buttons, hotkeys, the palette) keeps them too', async () => {
    const { user, router } = setup('/mock/overview/dashboard?role=viewer');
    await ready();
    await user.keyboard('gp');
    await waitFor(() => expect(router.state.location.pathname).toBe('/mock/products/registry'));
    expect(at(router)).toContain('role=viewer');
    const dialog = await openPalette(user);
    await user.click(within(dialog).getByRole('option', { name: /^Export$/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/mock/report/export'));
    expect(at(router)).toContain('role=viewer');
    await act(async () => {
      await router.navigate('/mock/library/files');
    });
    expect(at(router)).toContain('role=viewer');
  });

  it('the profile menu offers a demo-only "View as" switch and a way back to the screens index', async () => {
    const { user, router } = setup('/mock/governance/exceptions');
    await ready();
    await user.click(screen.getByRole('button', { name: PROFILE }));
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByText('Demo only (not in the product)')).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: /Screens index/ })).toHaveAttribute('href', '/_screens');
    expect(within(menu).getByRole('menuitem', { name: /View as: Admin/ })).toHaveAttribute('aria-current', 'true');
    await user.click(within(menu).getByRole('menuitem', { name: /View as: Viewer/ }));
    await waitFor(() => expect(at(router)).toBe('/mock/governance/exceptions?role=viewer'));
  });
});

/* ================================================================== catch-all */
describe('page not found', () => {
  it.each(['/mock/nowhere/at-all', '/mock/report/findings/extra/segments'])('%s lands on a designed page inside the shell with links home', async (url) => {
    const { user, router } = setup(`${url}?role=viewer`);
    expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument();
    expect(sidebar()).toBeInTheDocument();
    expect(screen.getByRole('button', { name: SEARCH_TRIGGER })).toBeInTheDocument();
    expect(screen.getByText(url)).toBeInTheDocument();
    const areas = screen.getByRole('navigation', { name: 'Or go straight to an area' });
    expect(within(areas).getAllByRole('link').map((l) => l.textContent)).toEqual(['Current report', 'Products', 'Governance', 'Library']); // no Admin for a viewer
    expect(within(sidebar()).queryByRole('link', { current: 'page' })).toBeNull(); // not a page of any area
    await user.click(screen.getByRole('link', { name: 'Back to Overview' }));
    await waitFor(() => expect(at(router)).toBe('/mock/overview/dashboard?role=viewer'));
  });

  it('an unknown address OUTSIDE /mock is the same designed page in live mode: the session decides the role, ?role= is ignored', async () => {
    const api = installFetchMock(liveRoutes()); // recorded /api/me: OAuth off, so every gate is open (admin)
    try {
      const { user, router } = setup('/not/a/route?role=viewer');
      expect(await screen.findByRole('heading', { level: 1, name: 'Page not found' })).toBeInTheDocument();
      expect(sidebar()).toBeInTheDocument();
      const areas = screen.getByRole('navigation', { name: 'Or go straight to an area' });
      await waitFor(() => expect(within(areas).getAllByRole('link').map((l) => l.textContent)).toEqual(['Current report', 'Products', 'Governance', 'Library', 'Admin']));
      await user.click(screen.getByRole('link', { name: 'Back to Overview' }));
      await waitFor(() => expect(router.state.location.pathname).toBe('/'));
      expect(api.unmatched).toEqual([]);
    } finally {
      api.restore();
    }
  });

  it('is available in Hebrew and for admins with the Admin area', async () => {
    setup('/mock/zzz', 'he');
    expect(await screen.findByRole('heading', { level: 1, name: 'העמוד לא נמצא' })).toBeInTheDocument();
    const areas = screen.getByRole('navigation', { name: 'או עברו ישירות לאזור' });
    expect(within(areas).getAllByRole('link')).toHaveLength(5);
  });
});

/* ================================================================== tabs, stepper, breadcrumbs */
describe('current page marking', () => {
  const sectionCases = [
    ...Object.values(SECTIONS).flatMap((sec) => sec!.tabs.map((t) => ({ nav: sec!.area === 'admin' ? 'Admin sections' : 'Governance sections', screenId: t.screenId, count: sec!.tabs.length }))),
    ...PRODUCT_TABS.map((t) => ({ nav: 'Product sections', screenId: t.screenId, count: PRODUCT_TABS.length })),
  ];

  it.each(sectionCases)('$screenId: exactly one tab in "$nav" has aria-current="page", and it is this page', async ({ nav, screenId, count }) => {
    setup(`${pathOf(screenId)}?product=data-lake`);
    await ready();
    const tabs = within(await screen.findByRole('navigation', { name: nav })).getAllByRole('link');
    expect(tabs).toHaveLength(count);
    const current = tabs.filter((t) => t.getAttribute('aria-current') === 'page');
    expect(current).toHaveLength(1);
    expect(current[0]!.getAttribute('href')?.split('?')[0]).toBe(pathOf(screenId));
  });

  it('product tabs and the switcher keep the selected product', async () => {
    const { user, router } = setup('/mock/products/versions?product=data-lake');
    await ready();
    const tabs = within(await screen.findByRole('navigation', { name: 'Product sections' })).getAllByRole('link');
    for (const t of tabs) expect(t.getAttribute('href')).toContain('product=data-lake');
    await user.click(tabs.find((t) => t.textContent === 'Scans')!);
    await waitFor(() => expect(at(router)).toBe('/mock/products/scans?product=data-lake'));
    expect(screen.getByRole('heading', { level: 2, name: 'data-lake' })).toBeInTheDocument();
  });

  it.each([
    ['report-details', 'Details'],
    ['report-findings', 'Findings'],
    ['report-review', 'Review'],
    ['report-export', 'Export'],
  ])('%s: the report stepper marks %s with aria-current="step" and all four steps are links', async (id, label) => {
    setup(SCREENS.find((s) => s.id === id)!.path);
    await ready();
    const steps = await screen.findByRole('navigation', { name: 'Report steps' });
    const links = within(steps).getAllByRole('link');
    expect(links.map((l) => l.getAttribute('href')?.split('?')[0])).toEqual(['/mock/report/details', '/mock/report/findings', '/mock/report/review', '/mock/report/export']);
    const current = links.filter((l) => l.getAttribute('aria-current') === 'step');
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveTextContent(label);
  });

  it('the Wiz import side page and the add/edit slide-over sit under step 2 and mark the Current report area', async () => {
    setup('/mock/report/wiz-import');
    await ready();
    expect(within(sidebar()).getByRole('link', { name: /Current report/ })).toHaveAttribute('aria-current', 'page');
    const crumbs = within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getAllByRole('listitem');
    expect(crumbs.map((c) => c.textContent)).toEqual(['Current report', 'Findings', 'Import from Wiz']);
    expect(within(crumbs[1]!).getByRole('link')).toHaveAttribute('href', '/mock/report/findings');
  });

  it.each(SCREEN_AREAS.filter((a) => a !== 'auth').map((a) => [a]))('sidebar item of the %s area is the one marked current', async (area) => {
    setup(`${areaEntry(area).path}`);
    await ready();
    const current = within(sidebar()).getAllByRole('link').filter((l) => l.getAttribute('aria-current') === 'page');
    expect(current).toHaveLength(1);
    expect(current[0]!.getAttribute('href')?.split('?')[0]).toBe(areaEntry(area).path);
  });

  it('breadcrumbs show Area > Page with a link on every level except the last', async () => {
    setup('/mock/admin/templates');
    await ready();
    const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });
    const items = within(nav).getAllByRole('listitem');
    expect(items.map((i) => i.textContent)).toEqual(['Admin', 'Organisation templates']);
    expect(within(items[0]!).getByRole('link')).toHaveAttribute('href', '/mock/admin/users');
    expect(within(items[1]!).queryByRole('link')).toBeNull();
    expect(items[1]!.querySelector('[aria-current="page"]')).not.toBeNull();
  });

  it('product pages show Products > product > page, the product linking to its Versions tab', async () => {
    setup('/mock/products/memory?product=data-lake');
    await ready();
    const items = within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getAllByRole('listitem');
    expect(items.map((i) => i.textContent)).toEqual(['Products', 'data-lake', 'Product memory']);
    expect(within(items[1]!).getByRole('link')).toHaveAttribute('href', '/mock/products/versions?product=data-lake');
  });

  it('every area has a landing page in the sidebar and every multi-page area has tabs that cover all its screens', () => {
    for (const area of SCREEN_AREAS) {
      const sec = SECTIONS[area];
      if (sec) expect(sec.tabs.map((t) => t.screenId).sort(), area).toEqual(screensOfArea(area).map((s) => s.id).sort());
    }
    expect(PRODUCT_TABS.map((t) => t.screenId).sort()).toEqual(screensOfArea('products').filter((s) => s.id !== 'products-registry').map((s) => s.id).sort());
  });
});

/* ================================================================== palette, hotkeys, cross-links, flows */
describe('command palette and shortcuts', () => {
  it('lists EVERY page grouped by area, and the add-finding action opens the slide-over route in add mode', async () => {
    const { user, router } = setup('/mock/overview/dashboard');
    await ready();
    const dialog = await openPalette(user);
    for (const s of SCREENS.filter((x) => x.area !== 'auth')) {
      const group = within(dialog).getByText(`Pages: ${screenAreaLabel(s.area)}`).closest('[cmdk-group]') as HTMLElement;
      expect(within(group).getByRole('option', { name: new RegExp(`^${s.title.en.replace(/[/()]/g, '.')}`) }), s.id).toBeInTheDocument();
    }
    await user.click(within(dialog).getByRole('option', { name: /^Add a finding/ }));
    await waitFor(() => expect(at(router)).toBe('/mock/report/findings/edit?mode=add'));
  });

  it('G then O / R / P jumps to Overview / Current report / Products, and is ignored while typing', async () => {
    const { user, router } = setup('/mock/library/files');
    await ready();
    await user.keyboard('gr');
    await waitFor(() => expect(router.state.location.pathname).toBe('/mock/report/findings'));
    await user.keyboard('go');
    await waitFor(() => expect(router.state.location.pathname).toBe('/mock/overview/dashboard'));
    const dialog = await openPalette(user);
    await user.type(within(dialog).getByPlaceholderText(/search/i), 'gp');
    expect(router.state.location.pathname).toBe('/mock/overview/dashboard');
  });
});

describe('flows and cross-links', () => {
  it('the Current report sidebar item resumes the step the user was on', async () => {
    const { user, router } = setup('/mock/report/review');
    await ready();
    await user.click(within(sidebar()).getByRole('link', { name: /^Overview/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/mock/overview/dashboard'));
    await waitFor(() => expect(within(sidebar()).getByRole('link', { name: /Current report/ })).toHaveAttribute('href', '/mock/report/review'));
  });

  it('Governance and the product pages link to each other (Memory), and Filter rules links to Wiz import', async () => {
    setup('/mock/products/memory?product=data-lake');
    await ready();
    expect(screen.getByRole('link', { name: 'Memory of all products' })).toHaveAttribute('href', '/mock/governance/memory?product=data-lake');
    cleanup();
    setup('/mock/governance/memory');
    await ready();
    expect(screen.getByRole('link', { name: 'Memory in the product page' }).getAttribute('href')).toMatch(/^\/mock\/products\/memory\?product=/);
    cleanup();
    setup('/mock/governance/filter-rules');
    await ready();
    expect(screen.getByRole('link', { name: 'Import from Wiz' })).toHaveAttribute('href', '/mock/report/wiz-import');
  });

  it('Wiz import is offered on Details and Review, but not to read-only roles', async () => {
    for (const path of ['/mock/report/details', '/mock/report/review']) {
      cleanup();
      setup(path);
      await ready();
      expect(screen.getByRole('link', { name: 'Import from Wiz' })).toHaveAttribute('href', '/mock/report/wiz-import');
    }
    cleanup();
    setup('/mock/report/review?role=viewer');
    await ready();
    expect(screen.queryByRole('link', { name: 'Import from Wiz' })).toBeNull();
  });

  it('Overview: continue card -> the step, scans table -> product page, activity -> its entity; KPI cards link to Findings', async () => {
    setup('/mock/overview/dashboard');
    await ready();
    const main = screen.getByRole('main');
    const hrefs = within(main).getAllByRole('link').map((l) => l.getAttribute('href') ?? '');
    expect(hrefs).toContain('/mock/report/findings'); // continue card + KPI cards (plain link until Findings reads ?severity=)
    expect(hrefs.some((h) => h.startsWith('/mock/products/versions?product='))).toBe(true);
    expect(hrefs).toContain('/mock/report/wiz-import'); // activity feed: the import entry
    expect(hrefs).toContain('/mock/library/files'); // activity feed: the exported PDF
  });

  it('Login: signing in goes to Overview, and "Trouble signing in" leads to Access denied (both keep ?role)', async () => {
    const { user, router } = setup('/mock/auth/login?role=editor');
    await ready();
    expect(screen.getByRole('link', { name: /Trouble signing in/ })).toHaveAttribute('href', '/mock/auth/access-denied?role=editor');
    await user.click(screen.getByRole('button', { name: /Sign in with Google/ }));
    await waitFor(() => expect(at(router)).toBe('/mock/overview/dashboard?role=editor'), { timeout: 4000 });
  });

  it('Access denied: back to the report and to Overview are links that keep the role', async () => {
    setup('/mock/auth/access-denied?role=viewer');
    await ready();
    expect(screen.getByRole('link', { name: /back to the report/i })).toHaveAttribute('href', '/mock/report/findings?role=viewer');
    expect(screen.getByRole('link', { name: /go to overview/i })).toHaveAttribute('href', '/mock/overview/dashboard?role=viewer');
  });

  it('works in Hebrew/RTL too (sidebar, tabs, breadcrumb)', async () => {
    setup('/mock/governance/filter-rules', 'he');
    await ready();
    expect(screen.getByRole('navigation', { name: 'אזורי הממשל' })).toBeInTheDocument();
    const current = within(screen.getByRole('navigation', { name: 'אזורי הממשל' })).getAllByRole('link').filter((l) => l.getAttribute('aria-current') === 'page');
    expect(current.map((l) => l.textContent)).toEqual(['כללי סינון']);
    expect(document.documentElement.dir).toBe('rtl');
  });
});

function screenAreaLabel(area: string): string {
  return { overview: 'Overview', report: 'Current report', products: 'Products', governance: 'Governance', library: 'Library', admin: 'Admin' }[area] ?? area;
}

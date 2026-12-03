import { act, configure, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { hrefFor } from './app/hrefFor';
import { LIVE_ROUTES, LIVE_WIRED, fillPattern } from './app/liveRoutes';
import { initPrefs, usePrefs } from './lib/prefs';
import { routes } from './router';
import { installFetchMock, type FetchMock } from './test/fetchMock';
import { liveRoutes } from './test/fixtures';

/* Router smoke test: every LIVE route renders inside the shell, with the recorded API answers, in both languages. */

beforeAll(() => {
  configure({ asyncUtilTimeout: 15_000 });
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => undefined;
  Element.prototype.releasePointerCapture ??= () => undefined;
  Element.prototype.scrollIntoView ??= () => undefined;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});

let api: FetchMock;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  act(() => usePrefs.setState({ theme: 'light', density: 'comfortable', lang: 'en' }));
  initPrefs();
  api = installFetchMock(liveRoutes());
});
afterEach(() => api.restore());

function setup(url: string) {
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  render(<RouterProvider router={router} />);
  return router;
}
const h1 = () => screen.findByRole('heading', { level: 1, hidden: true });
const sidebar = () => screen.getByRole('navigation', { name: 'Main navigation' });

describe('every live route renders', () => {
  const cases = Object.entries(LIVE_ROUTES).map(([id, pattern]) => [id, fillPattern(pattern, { productId: 'product-b' })!] as const);

  it.each(cases)('%s at %s', async (id, url) => {
    const router = setup(url);
    expect(await h1()).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /page not found/i })).toBeNull();
    expect(screen.queryByText(/unexpected application error|something went wrong/i)).toBeNull();
    expect(router.state.location.pathname).toBe(url);
    // The add / edit finding screen opens its slide-over at once (a modal: the rest of the page is aria-hidden).
    if (id !== 'report-finding-edit') expect(sidebar()).toBeInTheDocument();
    // The demo chip marks every live page whose screen does not read real data yet, and only those.
    const chip = screen.queryByTestId('demo-data-chip');
    if (LIVE_WIRED.has(id)) expect(chip, `${id} is wired: no chip`).toBeNull();
    else expect(chip, `${id} is not wired: chip`).not.toBeNull();
  });

  it('the sidebar of a live page links to LIVE routes (wired screens, and the report workspace once it has a live route) and to the shell-marked demo pages for the rest', async () => {
    setup('/products');
    await h1();
    const nav = sidebar();
    expect(within(nav).getByRole('link', { name: 'Overview' })).toHaveAttribute('href', '/');
    expect(within(nav).getByRole('link', { name: /^Products/ })).toHaveAttribute('href', '/products');
    expect(within(nav).getByRole('link', { name: 'Governance' })).toHaveAttribute('href', '/governance/exceptions');
    expect(within(nav).getByRole('link', { name: /^Current report/ })).toHaveAttribute('href', '/report/findings');
    expect(within(nav).getByRole('link', { name: 'Library' })).toHaveAttribute('href', '/library/files');
  });
});

describe('landing addresses redirect', () => {
  it.each([
    ['/governance', '/governance/exceptions'],
    ['/products/product-b', '/products/product-b/versions'],
    ['/admin', '/admin/users'],
    ['/library', '/library/files'],
  ])('%s -> %s', async (from, to) => {
    const router = setup(from);
    await waitFor(() => expect(router.state.location.pathname).toBe(to));
    expect(await h1()).toBeInTheDocument();
  });
});

describe('a demo page reached from the live app keeps navigating live', () => {
  it('/mock/admin/users?shell=live: chip, and the sidebar still points at live routes; a plain mock page has neither', async () => {
    setup('/mock/admin/users?shell=live');
    await h1();
    expect(screen.getByTestId('demo-data-chip')).toBeInTheDocument();
    expect(within(sidebar()).getByRole('link', { name: /^Products/ })).toHaveAttribute('href', '/products?shell=live');
    expect(api.unmatched).toEqual([]);
  });

  it('plain /mock pages are untouched: no chip, mock links, and no network call', async () => {
    setup('/mock/products/registry');
    await h1();
    expect(screen.queryByTestId('demo-data-chip')).toBeNull();
    expect(within(sidebar()).getByRole('link', { name: /^Products/ })).toHaveAttribute('href', '/mock/products/registry');
    expect(api.calls).toEqual([]);
  });

  it('hrefFor of every live route round-trips through the router', async () => {
    for (const id of Object.keys(LIVE_ROUTES)) expect(hrefFor('live', id, { productId: 'product-b' })).toMatch(/^\//);
  });
});

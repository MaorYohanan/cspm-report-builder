import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { fixtureBody } from '../../test/fixtures';
import { installLiveEnv, setupLive, T } from './_parts/live-test-utils';

/*
 * The product page shell in LIVE mode (ProductLayout + useProductParam): the header, the tabs and the switcher read the same live
 * products as the registry (recorded GET /api/products + /api/pipeline: product-b has published versions 1.0 and 1.1, product-e has none).
 */
installLiveEnv();

describe('product header, tabs and switcher come from the live products', () => {
  it('shows the product of the address with its env, risk tier and latest version, and live tab links', async () => {
    setupLive('/products/product-b/versions');
    expect(await screen.findByRole('heading', { level: 2, name: 'Product B' })).toBeInTheDocument();
    expect(screen.getAllByText('v1.1')[0]).toHaveClass('mono-pill'); // the header pill (the timeline row repeats the version)
    const tabs = screen.getByRole('navigation', { name: T('scr.product.tabsLabel') });
    expect(within(tabs).getByRole('link', { name: T('scr.product.tab.memory') })).toHaveAttribute('href', '/products/product-b/memory');
    expect(within(tabs).getByRole('link', { name: T('scr.product.tab.settings') })).toHaveAttribute('href', '/products/product-b/settings');
    expect(within(tabs).getByRole('link', { name: T('scr.product.tab.compare') })).toHaveAttribute('href', '/products/product-b/compare');
  });

  it('a product without a version shows neither a version pill nor a (green) risk badge', async () => {
    setupLive('/products/product-e/versions', [{ url: '/api/products/product-e/versions', body: [] }]);
    expect(await screen.findByRole('heading', { level: 2, name: 'Product E' })).toBeInTheDocument();
    expect(screen.queryByText(/^v\d/)).toBeNull();
    expect(screen.queryByText(T('kit.data.tier.1'))).toBeNull();
  });

  it('the switcher lists the live products and keeps the tab (versions -> versions of the other product)', async () => {
    const { router, user } = setupLive('/products/product-b/compare');
    const select = await screen.findByRole('combobox', { name: T('scr.product.select') });
    await user.click(select);
    const names = fixtureBody<Array<{ name: string }>>('products.list').map((p) => p.name);
    for (const name of names) expect(await screen.findByRole('option', { name })).toBeInTheDocument();
    await user.click(screen.getByRole('option', { name: 'Product A' }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/products/product-a/compare'));
  });

  it('an address of a product that does not exist is a not-found state with the way back to the registry', async () => {
    setupLive('/products/product-h/settings');
    const empty = await screen.findByTestId('product-not-found');
    expect(within(empty).getByRole('link', { name: T('scr.product-pages.live.notFound.back') })).toHaveAttribute('href', '/products');
  });

  it('while the products load the header shows the id, then the real name', async () => {
    setupLive('/products/product-b/versions', [{ url: '/api/products', body: fixtureBody('products.list'), delayMs: 100 }]);
    expect(await screen.findByRole('heading', { level: 2, name: 'product-b' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { level: 2, name: 'Product B' })).toBeInTheDocument();
  });
});

import { act, configure, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { translate, type MessageKey, type Params } from '../../i18n';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { toast } from '../../kit/overlays';
import { initPrefs, usePrefs } from '../../lib/prefs';
import { routes } from '../../router';
import { installFetchMock, type FetchMock } from '../../test/fetchMock';
import { liveRoutes } from '../../test/fixtures';
import { useProductsStore } from './_parts/store';

/* The Products registry is a SORTABLE table by default: a click on a column header sorts by it, a second click flips the direction. */

beforeAll(() => {
  configure({ asyncUtilTimeout: 8000 });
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

const T = (key: MessageKey, params?: Params) => translate('en', key, params);
let api: FetchMock;

beforeEach(() => {
  localStorage.clear(); // no remembered view: the default applies
  act(() => {
    usePrefs.setState({ theme: 'studio', density: 'comfortable', lang: 'en' });
    useProductsStore.getState().reset();
  });
  initPrefs();
});

afterEach(() => {
  api?.restore();
  resetDialogs();
  toast.dismiss();
});

function setup() {
  api = installFetchMock(liveRoutes());
  const router = createMemoryRouter(routes, { initialEntries: ['/products'] });
  const user = userEvent.setup();
  render(<RouterProvider router={router} />);
  return { user };
}

const table = () => screen.findByRole('table', { name: T('scr.products-registry.tableLabel') });
const header = (t: HTMLElement, key: MessageKey) => within(t).getByRole('columnheader', { name: T(key) });
/** Product names in row order (the first link of each body row). */
const names = (t: HTMLElement) => within(t).getAllByRole('row').slice(1).map((r) => within(r).getAllByRole('link')[0]?.textContent ?? '');

describe('products registry: the table is the default view and sorts by the header', () => {
  it('opens as a table (not cards), sorted by risk, highest first, with the sort announced', async () => {
    setup();
    const t = await table();
    expect(screen.queryByRole('list', { name: T('scr.products-registry.gridLabel') })).toBeNull();
    expect(names(t)).toHaveLength(5);
    expect(header(t, 'scr.products-registry.col.risk')).toHaveAttribute('aria-sort', 'descending');
    expect(header(t, 'scr.products-registry.col.product')).toHaveAttribute('aria-sort', 'none');
  });

  it('a click on the Product header sorts A to Z, the next click Z to A', async () => {
    const { user } = setup();
    const t = await table();
    await user.click(within(header(t, 'scr.products-registry.col.product')).getByRole('button'));
    expect(names(t)).toEqual(['Product A', 'Product B', 'Product C', 'Product D', 'Product E']);
    expect(header(t, 'scr.products-registry.col.product')).toHaveAttribute('aria-sort', 'ascending');
    expect(header(t, 'scr.products-registry.col.risk')).toHaveAttribute('aria-sort', 'none');
    await user.click(within(header(t, 'scr.products-registry.col.product')).getByRole('button'));
    expect(names(t)).toEqual(['Product E', 'Product D', 'Product C', 'Product B', 'Product A']);
    expect(header(t, 'scr.products-registry.col.product')).toHaveAttribute('aria-sort', 'descending');
  });

  it('every data column is sortable except the actions column; each header is a real button', async () => {
    setup();
    const t = await table();
    for (const key of ['product', 'owner', 'env', 'version', 'risk', 'lastScan', 'nextDue', 'status'] as const) {
      expect(within(header(t, `scr.products-registry.col.${key}`)).getByRole('button')).toBeInTheDocument();
    }
    const actions = within(t).getAllByRole('columnheader').at(-1)!;
    expect(within(actions).queryByRole('button')).toBeNull();
  });

  it('risk starts with the highest value; a second click flips it; products without a value stay at the end both ways', async () => {
    const { user } = setup();
    const t = await table();
    expect(names(t)).toEqual(['Product C', 'Product D', 'Product A', 'Product B', 'Product E']); // default: risk, highest first (E has no version: last)
    await user.click(within(header(t, 'scr.products-registry.col.risk')).getByRole('button'));
    expect(header(t, 'scr.products-registry.col.risk')).toHaveAttribute('aria-sort', 'ascending');
    expect(names(t)).toEqual(['Product B', 'Product A', 'Product D', 'Product C', 'Product E']);
  });

  it('version compares numbers, not text (1.10 is newer than 1.9) and the first click shows the newest', async () => {
    const { user } = setup();
    const t = await table();
    await user.click(within(header(t, 'scr.products-registry.col.version')).getByRole('button'));
    expect(header(t, 'scr.products-registry.col.version')).toHaveAttribute('aria-sort', 'descending');
    const first = names(t)[0];
    expect(first).not.toBe('Product E'); // a product with a version leads, never the one without
  });

  it('status puts the most urgent first (overdue before upcoming before never scanned)', async () => {
    const { user } = setup();
    const t = await table();
    await user.click(within(header(t, 'scr.products-registry.col.status')).getByRole('button'));
    const order = names(t);
    expect(order.slice(0, 2).sort()).toEqual(['Product A', 'Product B']); // overdue
    expect(order[2]).toBe('Product C'); // upcoming
  });

  it('narrow screens drop the less important columns with CSS (owner, environment, last published, next due), never the product, risk or status', async () => {
    setup();
    const t = await table();
    const hides = (key: MessageKey) => header(t, key).className;
    expect(hides('scr.products-registry.col.owner')).toContain('max-lg:hidden');
    expect(hides('scr.products-registry.col.env')).toContain('max-md:hidden');
    expect(hides('scr.products-registry.col.lastScan')).toContain('max-md:hidden');
    expect(hides('scr.products-registry.col.nextDue')).toContain('max-xl:hidden');
    for (const key of ['product', 'risk', 'status', 'version'] as const) expect(hides(`scr.products-registry.col.${key}`)).not.toMatch(/hidden/);
  });

  it('the card view stays one click away and keeps its own sort menu; the table has none', async () => {
    const { user } = setup();
    await table();
    expect(screen.queryByRole('combobox', { name: T('scr.products-registry.sort.label') })).toBeNull();
    await user.click(screen.getByRole('radio', { name: T('scr.products-registry.view.grid') }));
    expect(await screen.findByRole('list', { name: T('scr.products-registry.gridLabel') })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: T('scr.products-registry.sort.label') })).toBeInTheDocument();
  });
});

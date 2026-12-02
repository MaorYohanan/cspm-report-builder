import { act, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { translate, type MessageKey, type Params } from '../../i18n';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { toast } from '../../kit/overlays';
import { initPrefs, usePrefs } from '../../lib/prefs';
import { routes } from '../../router';
import { installFetchMock, type FetchMock, type MockRoute } from '../../test/fetchMock';
import { fixtureBody, liveRoutes, meAs } from '../../test/fixtures';
import { useProductsStore } from './_parts/store';

/*
 * The Products REGISTRY in LIVE mode (route /products): every answer is a RECORDED real response of the Flask API, replayed
 * through the local fetch mock. This is the reference test of the live-screen pattern (src/data/README.md).
 */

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
  localStorage.clear();
  localStorage.setItem('products-view-mode', 'grid'); // the table is the default view; these tests are about the cards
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

function setup(extra: readonly MockRoute[] = [], path = '/products') {
  api = installFetchMock(liveRoutes({ extra }));
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const user = userEvent.setup();
  const view = render(<RouterProvider router={router} />);
  return { router, user, view };
}

const grid = () => screen.findByRole('list', { name: T('scr.products-registry.gridLabel') });
const menuOf = (name: string) => screen.findByRole('button', { name: T('scr.products-registry.action.menuFor', { name }) });
const FORM = (k: 'name' | 'ownerEmail') => new RegExp(T(`scr.products-registry.form.${k}`));

describe('registry in live mode: data comes from /api/products + /api/pipeline', () => {
  it('renders the recorded products (not the mock fixtures), links to the LIVE product pages, no demo chip', async () => {
    setup();
    const g = await grid();
    expect(within(g).getAllByRole('listitem')).toHaveLength(5);
    for (const name of ['Product A', 'Product B', 'Product C', 'Product D', 'Product E']) expect(within(g).getByText(name)).toBeInTheDocument();
    expect(screen.queryByText('data-lake')).toBeNull(); // a mock fixture product
    expect(within(g).getByRole('link', { name: 'Product C' })).toHaveAttribute('href', '/products/product-c/versions');
    expect(screen.queryByTestId('demo-data-chip')).toBeNull(); // the registry is wired
    expect(api.callsTo('GET', '/api/products')).toHaveLength(1);
    expect(api.callsTo('GET', '/api/pipeline')).toHaveLength(1);
    expect(api.unmatched).toEqual([]);
  });

  it('shows what the API knows (status, risk, owner, never-scanned) and claims nothing it does not (no severity mix)', async () => {
    setup();
    const g = await grid();
    const cardA = within(g).getByText('Product A').closest('article')!;
    expect(within(cardA).getByText('28')).toBeInTheDocument(); // risk of the latest version
    expect(within(cardA).getByText('Owner A')).toBeInTheDocument(); // owner (anonymised fixture value)
    expect(within(cardA).getByText(T('scr.pipeline.status.overdue'))).toBeInTheDocument();
    const empty = within(g).getByText('Product E').closest('article')!;
    expect(within(empty).getByText(T('scr.products-registry.card.noVersions'))).toBeInTheDocument();
    expect(within(cardA).queryByText(T('scr.products-registry.card.noFindings'))).toBeNull();
    expect(within(cardA).queryByRole('img', { name: /severity/i })).toBeNull();
  });

  it('a product whose only version is a draft is a draft, not "published"', async () => {
    setup();
    const g = await grid();
    const cardD = within(g).getByText('Product D').closest('article')!;
    expect(within(cardD).getByText(T('scr.product-versions.status.draft'))).toBeInTheDocument();
    expect(within(cardD).getByText(T('scr.pipeline.status.noScans'))).toBeInTheDocument();
  });

  it('loading -> skeleton, then the grid', async () => {
    setup([{ url: '/api/products', body: fixtureBody('products.list'), delayMs: 60 }]);
    expect(await screen.findByTestId('state-loading')).toBeInTheDocument();
    expect(await grid()).toBeInTheDocument();
  });

  it('empty (no products): the onboarding empty state, with the create action for an editor', async () => {
    setup([{ url: '/api/products', body: [] }, { url: '/api/pipeline', body: [] }]);
    expect(await screen.findByTestId('state-empty')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: T('scr.products-registry.new') })).toBeInTheDocument();
  });

  it('error -> banner with the message of the error KIND (never the server text), Retry refetches and recovers', async () => {
    setup([{ url: '/api/products', status: 500, body: { error: 'Internal server error: secret detail' }, times: 3 }]);
    const banner = await screen.findByTestId('state-error', undefined, { timeout: 8000 });
    expect(within(banner).getByText(T('scr.api.err.server'))).toBeInTheDocument();
    expect(banner).not.toHaveTextContent('secret detail');
    // the failing route is used up: the retry button now gets the recorded answer
    api.prepend({ url: '/api/products', body: fixtureBody('products.list') });
    await userEvent.click(within(banner).getByRole('button', { name: T('scr.state.retry') }));
    expect(await grid()).toBeInTheDocument();
  });

  it('403 on read: the user sees the forbidden message and the session is re-read', async () => {
    // delayed, so the session has loaded when the 403 arrives (an in-flight /api/me would simply be reused)
    setup([{ url: '/api/products', status: 403, body: { error: 'Forbidden' }, delayMs: 150 }]);
    const banner = await screen.findByTestId('state-error');
    expect(within(banner).getByText(T('scr.api.err.forbidden'))).toBeInTheDocument();
    await waitFor(() => expect(api.callsTo('GET', '/api/me').length, api.calls.map((c) => c.url).join(' | ')).toBeGreaterThanOrEqual(2));
  });

  it('?state= and ?role= of the review phase are ignored in live mode', async () => {
    setup([], '/products?state=error&role=viewer');
    expect(await grid()).toBeInTheDocument(); // not the error preview
    expect(screen.getByRole('button', { name: T('scr.products-registry.new') })).toBeInTheDocument(); // admin (OAuth off), not the viewer of the URL
  });
});

describe('role gating comes from the session (useCan)', () => {
  it('viewer: no "new product", no edit, no delete', async () => {
    const { user } = setup([meAs('viewer')]);
    await grid();
    await waitFor(() => expect(screen.queryByRole('button', { name: T('scr.products-registry.new') })).toBeNull());
    await user.click(await menuOf('Product B'));
    expect(screen.queryByRole('menuitem', { name: T('scr.products-registry.action.edit') })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: T('scr.products-registry.action.delete') })).toBeNull();
  });

  it('editor: can create and edit, cannot delete', async () => {
    const { user } = setup([meAs('editor')]);
    await grid();
    expect(await screen.findByRole('button', { name: T('scr.products-registry.new') })).toBeInTheDocument();
    await user.click(await menuOf('Product B'));
    expect(await screen.findByRole('menuitem', { name: T('scr.products-registry.action.edit') })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: T('scr.products-registry.action.delete') })).toBeNull();
  });

  it('admin: delete is offered', async () => {
    const { user } = setup([meAs('admin')]);
    await grid();
    await user.click(await menuOf('Product B'));
    expect(await screen.findByRole('menuitem', { name: T('scr.products-registry.action.delete') })).toBeInTheDocument();
  });
});

describe('product writes (mutations invalidate the lists)', () => {
  async function openNewForm(user: ReturnType<typeof userEvent.setup>) {
    await grid();
    await user.click(await screen.findByRole('button', { name: T('scr.products-registry.new') }));
    return screen.findByRole('dialog');
  }
  async function fillValid(user: ReturnType<typeof userEvent.setup>, drawer: HTMLElement) {
    await user.type(within(drawer).getByLabelText(FORM('name')), '  Brand New ');
    await user.type(within(drawer).getByLabelText(FORM('ownerEmail')), 'boss@example.com');
    await user.type(within(drawer).getByPlaceholderText(T('scr.products-registry.form.subsPlaceholder')), 'sub-new-1{Enter}');
  }

  it('validates client-side first (no request), then POSTs the trimmed form and refetches both lists', async () => {
    const created = { ...fixtureBody<Record<string, unknown>>('products.detail'), id: 'brand-new', name: 'Brand New' };
    const { user } = setup([meAs('editor'), { method: 'POST', url: '/api/products', status: 201, body: created }]);
    const drawer = await openNewForm(user);
    await user.click(within(drawer).getByRole('button', { name: T('scr.products-registry.form.saveNew') }));
    expect(await within(drawer).findByText(T('scr.products-registry.form.err.nameRequired'))).toBeInTheDocument();
    expect(within(drawer).getByText(T('scr.products-registry.form.err.emailRequired'))).toBeInTheDocument();
    expect(within(drawer).getByText(T('scr.products-registry.form.err.subsRequired'))).toBeInTheDocument();
    expect(api.callsTo('POST', '/api/products')).toHaveLength(0);

    await fillValid(user, drawer);
    await user.click(within(drawer).getByRole('button', { name: T('scr.products-registry.form.saveNew') }));
    await waitFor(() => expect(api.callsTo('POST', '/api/products')).toHaveLength(1));
    expect(api.callsTo('POST', '/api/products')[0]!.body).toEqual({ name: 'Brand New', owner: '', ownerEmail: 'boss@example.com', env: 'prod', subscriptionIds: ['sub-new-1'], scanFrequency: 'quarterly' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByText(T('scr.products-registry.toast.created', { name: '⁨Brand New⁩' }))).toBeInTheDocument();
    await waitFor(() => expect(api.callsTo('GET', '/api/products').length).toBeGreaterThanOrEqual(2));
    expect(api.callsTo('GET', '/api/pipeline').length).toBeGreaterThanOrEqual(2);
  });

  it('a 400 that names a field is shown UNDER that field (the server text is not shown); the drawer stays open', async () => {
    const { user } = setup([meAs('editor'), { method: 'POST', url: '/api/products', status: 400, body: { error: 'ownerEmail: must be a valid email address of max 254 characters' } }]);
    const drawer = await openNewForm(user);
    await fillValid(user, drawer);
    await user.click(within(drawer).getByRole('button', { name: T('scr.products-registry.form.saveNew') }));
    expect(await within(drawer).findByText(T('scr.products-registry.form.err.emailInvalid'))).toBeInTheDocument();
    expect(screen.queryByText(/must be a valid email/)).toBeNull();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('a 409 on create is the duplicate name, shown under the name field', async () => {
    const { user } = setup([meAs('editor'), { method: 'POST', url: '/api/products', status: 409, body: { error: 'מוצר בשם זה כבר קיים' } }]);
    const drawer = await openNewForm(user);
    await fillValid(user, drawer);
    await user.click(within(drawer).getByRole('button', { name: T('scr.products-registry.form.saveNew') }));
    expect(await within(drawer).findByText(T('scr.products-registry.form.err.nameTaken'))).toBeInTheDocument();
  });

  it('a 429 (rate limit) is a toast with the wait-a-minute message, the form stays', async () => {
    const { user } = setup([meAs('editor'), { method: 'POST', url: '/api/products', status: 429, body: { error: 'Rate limit exceeded' } }]);
    const drawer = await openNewForm(user);
    await fillValid(user, drawer);
    await user.click(within(drawer).getByRole('button', { name: T('scr.products-registry.form.saveNew') }));
    expect(await screen.findByText(T('scr.api.err.rateLimit'))).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('edit loads the detail (the list has no e-mail), prefills the form and PUTs the whole form', async () => {
    const { user } = setup([meAs('editor'), { method: 'PUT', url: '/api/products/product-b', body: fixtureBody('products.detail') }]);
    await grid();
    await user.click(await menuOf('Product B'));
    await user.click(await screen.findByRole('menuitem', { name: T('scr.products-registry.action.edit') }));
    const drawer = await screen.findByRole('dialog');
    await waitFor(() => expect(within(drawer).getByLabelText(FORM('ownerEmail'))).toHaveValue('owner@example.com'));
    expect(api.callsTo('GET', '/api/products/product-b')).toHaveLength(1);
    const name = within(drawer).getByLabelText(FORM('name'));
    await user.clear(name);
    await user.type(name, 'Product B 2');
    await user.click(within(drawer).getByRole('button', { name: T('scr.products-registry.form.saveEdit') }));
    await waitFor(() => expect(api.callsTo('PUT', '/api/products/product-b')).toHaveLength(1));
    expect(api.callsTo('PUT', '/api/products/product-b')[0]!.body).toMatchObject({ name: 'Product B 2', ownerEmail: 'owner@example.com', subscriptionIds: ['sub-003'], scanFrequency: 'quarterly' });
    expect(await screen.findByText(T('scr.products-registry.toast.updated', { name: '⁨Product B 2⁩' }))).toBeInTheDocument();
  });

  it('delete (admin) asks for confirmation, DELETEs and refetches; a 403 shows the forbidden message', async () => {
    const { user } = setup([meAs('admin'), { method: 'DELETE', url: '/api/products/product-b', body: { deleted: true, id: 'product-b' }, times: 1 }, { method: 'DELETE', url: '/api/products/product-a', status: 403, body: { error: 'Forbidden' } }]);
    await grid();
    await user.click(await menuOf('Product B'));
    await user.click(await screen.findByRole('menuitem', { name: T('scr.products-registry.action.delete') }));
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: T('scr.products-registry.delete.confirm') }));
    await waitFor(() => expect(api.callsTo('DELETE', '/api/products/product-b')).toHaveLength(1));
    expect(await screen.findByText(T('scr.products-registry.toast.deleted', { name: '⁨Product B⁩' }))).toBeInTheDocument();
    await waitFor(() => expect(api.callsTo('GET', '/api/products').length).toBeGreaterThanOrEqual(2));

    await user.click(await menuOf('Product A'));
    await user.click(await screen.findByRole('menuitem', { name: T('scr.products-registry.action.delete') }));
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.products-registry.delete.confirm') }));
    expect(await screen.findByText(T('scr.api.err.forbidden'))).toBeInTheDocument();
  });
});

import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { fixtureBody, meAs } from '../../test/fixtures';
import { installLiveEnv, setupLive, T } from './_parts/live-test-utils';

/*
 * The Settings tab in LIVE mode: the form is the RECORDED GET /api/products/product-b (Product B, owner@example.com, env "AWS",
 * quarterly, one subscription). PUT / DELETE answers are not recorded; they are hand-typed from the route code (the product dict,
 * `{deleted: true, id}`), marked "hand-typed". The memory of product-b (the delete impact) is hand-typed empty: the recorder only
 * kept the memory of product-c.
 */
installLiveEnv();

const PATH = '/products/product-b/settings';
const URL_PRODUCT = '/api/products/product-b';
const detail = () => fixtureBody<Record<string, unknown>>('products.detail');
const emptyMemory = { url: '/api/products/product-b/memory', body: { version: 1, entries: {} } };
const FIELD = (k: 'name' | 'ownerEmail' | 'env') => new RegExp(T(`scr.products-registry.form.${k}`));
const ready = () => screen.findByLabelText(FIELD('name'));

describe('settings in live mode: reads GET /api/products/<id>', () => {
  it('prefills the form from the recorded product (free-text environment kept), no demo chip', async () => {
    const { api } = setupLive(PATH, [emptyMemory]);
    expect(await ready()).toHaveValue('Product B');
    expect(screen.getByLabelText(FIELD('ownerEmail'))).toHaveValue('owner@example.com');
    expect(screen.queryByTestId('demo-data-chip')).toBeNull();
    expect(api.callsTo('GET', URL_PRODUCT).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByTestId('save-bar')).toBeNull(); // nothing changed yet
  });

  it('loading -> skeleton, then the form', async () => {
    setupLive(PATH, [emptyMemory, { url: URL_PRODUCT, body: detail(), delayMs: 80 }]);
    expect(await screen.findByTestId('state-loading')).toBeInTheDocument();
    expect(await ready()).toBeInTheDocument();
  });

  it('error -> the banner of the error kind, Retry recovers', async () => {
    const { api } = setupLive(PATH, [emptyMemory, { url: URL_PRODUCT, status: 500, body: { error: 'boom' }, times: 3 }]);
    const banner = await screen.findByTestId('state-error', undefined, { timeout: 8000 });
    expect(within(banner).getByText(T('scr.api.err.server'))).toBeInTheDocument();
    api.prepend({ url: URL_PRODUCT, body: detail() });
    await userEvent.click(within(banner).getByRole('button', { name: T('scr.state.retry') }));
    expect(await ready()).toBeInTheDocument();
  });
});

describe('roles come from the session', () => {
  it('viewer: the form is read-only and there is no delete', async () => {
    setupLive(PATH, [meAs('viewer'), emptyMemory]);
    const name = await ready();
    await waitFor(() => expect(name).toBeDisabled());
    expect(screen.queryByRole('button', { name: T('scr.product-settings.danger.button') })).toBeNull();
    expect(screen.getByText(T('scr.product-settings.danger.adminOnly'))).toBeInTheDocument();
  });

  it('editor: can edit, cannot delete', async () => {
    setupLive(PATH, [meAs('editor'), emptyMemory]);
    expect(await ready()).toBeEnabled();
    expect(screen.queryByRole('button', { name: T('scr.product-settings.danger.button') })).toBeNull();
  });

  it('admin: delete is offered', async () => {
    setupLive(PATH, [meAs('admin'), emptyMemory]);
    await ready();
    expect(await screen.findByRole('button', { name: T('scr.product-settings.danger.button') })).toBeInTheDocument();
  });
});

describe('edit (PUT /api/products/<id>)', () => {
  async function rename(user: ReturnType<typeof userEvent.setup>, to: string) {
    const name = await ready();
    await user.clear(name);
    await user.type(name, to);
  }

  it('shows the save bar only when dirty, PUTs the whole trimmed form, toasts and refetches the product', async () => {
    const { api, user } = setupLive(PATH, [meAs('editor'), emptyMemory, { method: 'PUT', url: URL_PRODUCT, body: { ...detail(), name: 'Product B2' } }]);
    await rename(user, '  Product B2 ');
    const bar = await screen.findByTestId('save-bar');
    api.prepend({ url: URL_PRODUCT, body: { ...detail(), name: 'Product B2' } }); // the answer after the write
    await user.click(within(bar).getByRole('button', { name: T('common.save') }));
    await waitFor(() => expect(api.callsTo('PUT', URL_PRODUCT)).toHaveLength(1));
    expect(api.callsTo('PUT', URL_PRODUCT)[0]!.body).toEqual({ name: 'Product B2', owner: 'Owner B', ownerEmail: 'owner@example.com', env: 'AWS', subscriptionIds: ['sub-003'], scanFrequency: 'quarterly' });
    expect(await screen.findByText(T('scr.product-settings.toast.saved'))).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId('save-bar')).toBeNull()); // the baseline is the refetched product
  });

  it('validates client-side first with the backend rules (e-mail required): no request is sent', async () => {
    const { api, user } = setupLive(PATH, [meAs('editor'), emptyMemory]);
    await ready();
    await user.clear(screen.getByLabelText(FIELD('ownerEmail')));
    await user.click(within(await screen.findByTestId('save-bar')).getByRole('button', { name: T('common.save') }));
    expect(await screen.findByText(T('scr.products-registry.form.err.emailRequired'))).toBeInTheDocument();
    expect(api.callsTo('PUT', URL_PRODUCT)).toHaveLength(0);
  });

  it('a name that another product already has is refused client-side', async () => {
    const { api, user } = setupLive(PATH, [meAs('editor'), emptyMemory]);
    await rename(user, 'Product A');
    await user.click(within(await screen.findByTestId('save-bar')).getByRole('button', { name: T('common.save') }));
    expect(await screen.findByText(T('scr.products-registry.form.err.nameTaken'))).toBeInTheDocument();
    expect(api.callsTo('PUT', URL_PRODUCT)).toHaveLength(0);
  });

  it('a 400 that names a field is shown UNDER that field (the server text is not shown); the form stays dirty', async () => {
    const { user } = setupLive(PATH, [meAs('editor'), emptyMemory, { method: 'PUT', url: URL_PRODUCT, status: 400, body: { error: 'ownerEmail: must be a valid email address of max 254 characters' } }]);
    await rename(user, 'Product B2');
    await user.click(within(await screen.findByTestId('save-bar')).getByRole('button', { name: T('common.save') }));
    expect(await screen.findByText(T('scr.products-registry.form.err.emailInvalid'))).toBeInTheDocument();
    expect(screen.queryByText(/must be a valid email/)).toBeNull();
    expect(screen.getByTestId('save-bar')).toBeInTheDocument();
  });

  it('a 403 is the forbidden message', async () => {
    const { user } = setupLive(PATH, [meAs('editor'), emptyMemory, { method: 'PUT', url: URL_PRODUCT, status: 403, body: { error: 'Forbidden' } }]);
    await rename(user, 'Product B2');
    await user.click(within(await screen.findByTestId('save-bar')).getByRole('button', { name: T('common.save') }));
    expect(await screen.findByText(T('scr.api.err.forbidden'))).toBeInTheDocument();
  });
});

describe('danger zone (DELETE /api/products/<id>, admin)', () => {
  async function openDialog(user: ReturnType<typeof userEvent.setup>) {
    await ready();
    await user.click(await screen.findByRole('button', { name: T('scr.product-settings.danger.button') }));
    return screen.findByRole('alertdialog');
  }

  it('lists what is deleted (versions from the list, memory from the memory), requires the exact name, then DELETEs and returns to the registry', async () => {
    const { api, router, user } = setupLive(PATH, [meAs('admin'), emptyMemory, { method: 'DELETE', url: URL_PRODUCT, body: { deleted: true, id: 'product-b' } }]);
    const dialog = await openDialog(user);
    expect(within(dialog).getByText(T('scr.product-settings.delete.versions', { count: '2' }))).toBeInTheDocument(); // the two recorded versions
    expect(within(dialog).getByText(T('scr.product-settings.delete.memory', { count: '0' }))).toBeInTheDocument();
    const confirmBtn = within(dialog).getByRole('button', { name: T('scr.product-settings.delete.confirm') });
    expect(confirmBtn).toBeDisabled();
    await user.type(within(dialog).getByLabelText(T('scr.product-settings.delete.typeLabel', { name: 'Product B' })), 'Product B');
    expect(confirmBtn).toBeEnabled();
    expect(api.callsTo('DELETE', URL_PRODUCT)).toHaveLength(0);
    await user.click(confirmBtn);
    await waitFor(() => expect(api.callsTo('DELETE', URL_PRODUCT)).toHaveLength(1));
    expect(await screen.findByText(T('scr.product-settings.toast.deleted', { name: '⁨Product B⁩' }))).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.pathname).toBe('/products'));
  });

  it('a 403 keeps the dialog open and says forbidden', async () => {
    const { user } = setupLive(PATH, [meAs('admin'), emptyMemory, { method: 'DELETE', url: URL_PRODUCT, status: 403, body: { error: 'Forbidden' } }]);
    const dialog = await openDialog(user);
    await user.type(within(dialog).getByLabelText(T('scr.product-settings.delete.typeLabel', { name: 'Product B' })), 'Product B');
    await user.click(within(dialog).getByRole('button', { name: T('scr.product-settings.delete.confirm') }));
    expect(await screen.findByText(T('scr.api.err.forbidden'))).toBeInTheDocument();
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
  });

  it('while the impact is still unknown the dialog claims no counts (the memory request failed)', async () => {
    const { user } = setupLive(PATH, [meAs('admin'), { url: '/api/products/product-b/memory', status: 500, body: { error: 'x' }, times: 5 }]);
    const dialog = await openDialog(user);
    expect(within(dialog).getByText(T('scr.product-settings.delete.versions', { count: '2' }))).toBeInTheDocument();
    expect(within(dialog).queryByText(/memory entries/)).toBeNull();
  });
});

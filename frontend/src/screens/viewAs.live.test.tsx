import { act, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { useViewAs } from '../api/viewAs';
import { translate, type MessageKey, type Params } from '../i18n';
import { resetDialogs } from '../kit/overlays/dialogStore';
import { toast } from '../kit/overlays';
import { initPrefs, usePrefs } from '../lib/prefs';
import { routes } from '../router';
import { installFetchMock, type FetchMock } from '../test/fetchMock';
import { liveRoutes, meAs } from '../test/fixtures';
import { useProductsStore } from './products/_parts/store';

/* "View as": the profile menu offers the user's own permission and every weaker one (live mode); picking one changes what the UI shows. */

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
  sessionStorage.clear();
  act(() => {
    usePrefs.setState({ theme: 'studio', density: 'comfortable', lang: 'en' });
    useProductsStore.getState().reset();
    useViewAs.getState().set(null);
  });
  initPrefs();
});

afterEach(() => {
  api?.restore();
  resetDialogs();
  toast.dismiss();
  act(() => useViewAs.getState().set(null));
});

function setup(me: ReturnType<typeof meAs> | null = null) {
  api = installFetchMock(liveRoutes({ extra: me ? [me] : [] }));
  const router = createMemoryRouter(routes, { initialEntries: ['/products'] });
  const user = userEvent.setup();
  render(<RouterProvider router={router} />);
  return { user };
}

const newProduct = () => screen.queryByRole('button', { name: T('scr.products-registry.new') });
const profileButton = async () => {
  const all = await screen.findAllByRole('button');
  const btn = all.find((b) => b.getAttribute('aria-haspopup') === 'menu' && /Admin|Editor|Viewer|Viewing/.test(b.textContent ?? ''));
  if (!btn) throw new Error('profile menu button not found');
  return btn;
};
const openMenu = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(await profileButton());
  return screen.findByRole('menu');
};
const viewAsItems = (menu: HTMLElement) => within(within(menu).getByRole('group', { name: T('scr.nav.viewAs.heading') })).getAllByRole('menuitem');

describe('view as (live mode)', () => {
  it('an admin sees all three permissions, can preview as viewer (write controls go) and come back', async () => {
    const { user } = setup();
    await waitFor(() => expect(newProduct()).toBeInTheDocument());

    let menu = await openMenu(user);
    const items = viewAsItems(menu);
    expect(items.map((i) => i.textContent)).toEqual([T('scr.nav.viewAs.yours', { role: 'Admin' }), 'Editor', 'Viewer']);
    expect(items[0]).toHaveAttribute('aria-current', 'true');

    await user.click(items[2]!);
    await waitFor(() => expect(newProduct()).toBeNull()); // viewer: no "new product"
    expect(screen.getByText(T('scr.nav.viewAs.line', { role: 'Viewer' }))).toBeInTheDocument();
    expect(sessionStorage.getItem('cspm2_view_as')).toBe('viewer');

    // switching again, any time
    menu = await openMenu(user);
    await user.click(viewAsItems(menu)[1]!); // editor
    await waitFor(() => expect(newProduct()).toBeInTheDocument());
    expect(screen.getByText(T('scr.nav.viewAs.line', { role: 'Editor' }))).toBeInTheDocument();

    menu = await openMenu(user);
    await user.click(viewAsItems(menu)[0]!); // back to the real permission
    await waitFor(() => expect(screen.queryByText(T('scr.nav.viewAs.line', { role: 'Editor' }))).toBeNull());
    expect(sessionStorage.getItem('cspm2_view_as')).toBeNull();
  });

  it('an editor sees only editor and viewer (never a stronger permission)', async () => {
    const { user } = setup(meAs('editor'));
    await waitFor(() => expect(newProduct()).toBeInTheDocument());
    const items = viewAsItems(await openMenu(user));
    expect(items.map((i) => i.textContent)).toEqual([T('scr.nav.viewAs.yours', { role: 'Editor' }), 'Viewer']);
  });

  it('a viewer has nothing to switch to: no "view as" group at all', async () => {
    const { user } = setup(meAs('viewer'));
    await screen.findByRole('heading', { level: 1 });
    await waitFor(() => expect(newProduct()).toBeNull());
    const menu = await openMenu(user);
    expect(within(menu).queryByRole('group', { name: T('scr.nav.viewAs.heading') })).toBeNull();
  });

  it('a stale admin preview stored in the tab cannot lift an editor above their real permission', async () => {
    act(() => useViewAs.getState().set('admin'));
    const { user } = setup(meAs('editor'));
    await waitFor(() => expect(newProduct()).toBeInTheDocument());
    expect(screen.queryByText(T('scr.nav.viewAs.line', { role: 'Admin' }))).toBeNull();
    const items = viewAsItems(await openMenu(user));
    expect(items[0]).toHaveAttribute('aria-current', 'true');
  });

  it('the real role still decides the options while previewing (a viewer-preview admin can switch back up)', async () => {
    act(() => useViewAs.getState().set('viewer'));
    const { user } = setup();
    expect(await screen.findByText(T('scr.nav.viewAs.line', { role: 'Viewer' }))).toBeInTheDocument(); // session answered
    expect(newProduct()).toBeNull();
    const items = viewAsItems(await openMenu(user));
    expect(items).toHaveLength(3);
    expect(items[2]).toHaveAttribute('aria-current', 'true');
  });
});

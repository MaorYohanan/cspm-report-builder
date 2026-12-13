import { act, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { useViewAs } from '../../api/viewAs';
import { translate, type MessageKey, type Params } from '../../i18n';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { toast } from '../../kit/overlays';
import { initPrefs, usePrefs } from '../../lib/prefs';
import { routes } from '../../router';
import { installFetchMock, type FetchMock, type MockRoute } from '../../test/fetchMock';
import { fixtureBody, liveRoutes, meAs } from '../../test/fixtures';

/*
 * Local password sign-in in the real app: the admin's "temporary password" action and badges on Admin › Users, and the profile menu's
 * "Change password" (shown with the same condition as Sign out in live mode, and as a demo in mock mode).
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
  sessionStorage.clear();
  act(() => {
    usePrefs.setState({ theme: 'studio', density: 'comfortable', lang: 'en' });
    useViewAs.getState().set(null);
  });
  initPrefs();
});

afterEach(() => {
  api?.restore();
  resetDialogs();
  toast.dismiss();
});

interface RawUser {
  id: number;
  email: string;
  role: string;
  created_at: string;
}
const ME_ADMIN = 'admin@example.com';
/** The recorded users plus the flags of a server with local password sign-in: 1 has a password, 2 a temporary one, 3 is locked, 4 Google-only. */
const usersWithFlags = () =>
  fixtureBody<RawUser[]>('users').map((u) => ({
    ...u,
    has_password: u.id !== 4,
    must_change_password: u.id === 2,
    locked: u.id === 3,
  }));
const meWith = (hasPassword: boolean): MockRoute => ({ url: '/api/me', body: { oauth_enabled: true, authenticated: true, email: ME_ADMIN, role: 'admin', auth: { password: true, google: true }, has_password: hasPassword } });

function setup(path: string, extra: readonly MockRoute[] = []) {
  api = installFetchMock(liveRoutes({ extra }));
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const user = userEvent.setup();
  render(<RouterProvider router={router} />);
  return { user };
}

const rows = () => [...document.querySelectorAll('tbody tr[data-row-id]')] as HTMLElement[];
const rowOf = (email: string) => rows().find((r) => within(r).queryByText(email)) as HTMLElement;

describe('Admin › Users: local passwords (live)', () => {
  const setupUsers = (extra: readonly MockRoute[] = []) => setup('/admin/users', [...extra, meWith(true), { url: '/api/users', body: usersWithFlags() }]);

  it('badges from the list: no password, temporary password, locked; none for a user with a normal password', async () => {
    setupUsers();
    await screen.findByRole('table', { name: T('scr.admin-users.caption') });
    expect(within(rowOf('admin@example.com')).queryByText(T('scr.password.badge.none'))).toBeNull();
    expect(within(rowOf('admin@example.com')).queryByText(T('scr.password.badge.temporary'))).toBeNull();
    expect(within(rowOf('editor-a@example.com')).getByText(T('scr.password.badge.temporary'))).toBeInTheDocument();
    expect(within(rowOf('editor-b@example.com')).getByText(T('scr.password.badge.locked'))).toBeInTheDocument();
    expect(within(rowOf('viewer@example.com')).getByText(T('scr.password.badge.none'))).toBeInTheDocument();
  });

  it('"Set temporary password" posts {password}, confirms with a toast and the list re-reads (the badge follows the server)', async () => {
    let after = false;
    const { user } = setupUsers([
      {
        method: 'POST',
        url: '/api/users/3/password',
        body: () => {
          after = true;
          return { id: 3, has_password: true, must_change_password: true, locked: false };
        },
      },
    ]);
    api.prepend({ url: '/api/users', body: () => usersWithFlags().map((u) => (after && u.id === 3 ? { ...u, must_change_password: true, locked: false } : u)) });
    await screen.findByRole('table', { name: T('scr.admin-users.caption') });
    await user.click(screen.getByRole('button', { name: T('scr.password.set.action', { name: 'editor-b@example.com' }) }));
    const dialog = await screen.findByRole('dialog', { name: T('scr.password.set.title', { name: 'editor-b@example.com' }) });
    await user.type(within(dialog).getByLabelText(T('scr.password.set.new')), 'temp-password-2026');
    await user.type(within(dialog).getByLabelText(T('scr.password.set.confirm')), 'temp-password-2026');
    await user.click(within(dialog).getByRole('button', { name: T('scr.password.set.submit') }));
    expect(await screen.findByText(T('scr.password.set.toast', { name: 'editor-b@example.com' }))).toBeInTheDocument();
    expect(screen.getByText(T('scr.password.set.toastHint'))).toBeInTheDocument();
    expect(api.callsTo('POST', '/api/users/3/password')[0]!.body).toEqual({ password: 'temp-password-2026' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(within(rowOf('editor-b@example.com')).queryByText(T('scr.password.badge.locked'))).toBeNull());
    expect(within(rowOf('editor-b@example.com')).getByText(T('scr.password.badge.temporary'))).toBeInTheDocument();
  });

  it('a server without the flags (older): no badges are invented', async () => {
    setup('/admin/users', [meAs('admin', ME_ADMIN), { url: '/api/users', body: fixtureBody('users') }]);
    await screen.findByRole('table', { name: T('scr.admin-users.caption') });
    expect(screen.queryByText(T('scr.password.badge.none'))).toBeNull();
    expect(screen.queryByText(T('scr.password.badge.locked'))).toBeNull();
  });
});

describe('profile menu: Change password', () => {
  // The role line appears once /api/me has answered.
  const profileButton = () =>
    waitFor(() => {
      const btn = screen.getAllByRole('button').find((b) => b.getAttribute('aria-haspopup') === 'menu' && /Admin|Editor|Viewer|Viewing/.test(b.textContent ?? ''));
      if (!btn) throw new Error('profile menu button not found');
      return btn;
    });
  const openMenu = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await profileButton());
    return screen.findByRole('menu');
  };
  const item = (menu: HTMLElement) => within(menu).queryByRole('menuitem', { name: T('kit.layout.profile.changePassword') });

  it('live, signed in with a password: the item opens the dialog with the current-password field; the change is POSTed', async () => {
    const { user } = setup('/products', [meWith(true), { method: 'POST', url: '/api/me/password', body: { ok: true } }]);
    const menu = await openMenu(user);
    await user.click(item(menu)!);
    const dialog = await screen.findByRole('dialog', { name: T('scr.password.change.title') });
    await user.type(within(dialog).getByLabelText(T('scr.password.change.current')), 'old-password-1');
    await user.type(within(dialog).getByLabelText(T('scr.password.change.new')), 'a-long-enough-pass');
    await user.type(within(dialog).getByLabelText(T('scr.password.change.confirm')), 'a-long-enough-pass');
    await user.click(within(dialog).getByRole('button', { name: T('scr.password.change.submit') }));
    expect(await screen.findByText(T('scr.password.change.toast'))).toBeInTheDocument();
    expect(api.callsTo('POST', '/api/me/password')[0]!.body).toEqual({ current_password: 'old-password-1', new_password: 'a-long-enough-pass' });
  });

  it('live, Google-only account (has_password false): "Set a password" without a current-password field', async () => {
    const { user } = setup('/products', [meWith(false)]);
    await user.click(item(await openMenu(user))!);
    const dialog = await screen.findByRole('dialog', { name: T('scr.password.change.titleAdd') });
    expect(within(dialog).queryByLabelText(T('scr.password.change.current'))).toBeNull();
  });

  it('live: "Sign out of other devices" asks first, then POSTs /api/me/sign-out-everywhere and toasts (this session stays)', async () => {
    const { user } = setup('/products', [meWith(true), { method: 'POST', url: '/api/me/sign-out-everywhere', body: { ok: true } }]);
    const menu = await openMenu(user);
    await user.click(within(menu).getByRole('menuitem', { name: T('kit.layout.profile.signOutOthers') }));
    const dialog = await screen.findByRole('alertdialog', { name: T('scr.session.others.title') });
    await user.click(within(dialog).getByRole('button', { name: T('scr.session.others.confirm') }));
    expect(await screen.findByText(T('scr.session.others.toast'))).toBeInTheDocument();
    expect(api.callsTo('POST', '/api/me/sign-out-everywhere')).toHaveLength(1);
  });

  it('live with sign-in off: no item (same rule as Sign out)', async () => {
    const { user } = setup('/products');
    const menu = await openMenu(user);
    expect(item(menu)).toBeNull();
    expect(within(menu).queryByRole('menuitem', { name: T('kit.layout.profile.signOutOthers') })).toBeNull();
    expect(within(menu).queryByRole('menuitem', { name: T('kit.layout.profile.logout') })).toBeNull();
  });

  it('mock mode: the item is there as a demo', async () => {
    api = installFetchMock([]);
    const router = createMemoryRouter(routes, { initialEntries: ['/mock/products'] });
    const user = userEvent.setup();
    render(<RouterProvider router={router} />);
    const menu = await openMenu(user);
    expect(item(menu)).not.toBeNull();
  });
});

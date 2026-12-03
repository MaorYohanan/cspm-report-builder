import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { translate, type MessageKey, type Params } from '../../i18n';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { toast } from '../../kit/overlays';
import { initPrefs, usePrefs } from '../../lib/prefs';
import { routes } from '../../router';
import { installFetchMock, type FetchMock, type MockRoute } from '../../test/fetchMock';
import { fixtureBody, liveRoutes, meAs } from '../../test/fixtures';
import { ORG_TEMPLATES, USERS } from '../../mocks';

/*
 * The ADMIN screens (users, organisation templates, backup + restore) in LIVE mode: the recorded responses (`users.json`: 4 users,
 * `templates.admin.json`: 3 templates, `audit-log.backup.json`: the newest system.backup event) replace the mock data; every write
 * is a real request and every server answer reaches the screen only through the localized messages (never the server's sentence).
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
  act(() => {
    usePrefs.setState({ theme: 'studio', density: 'comfortable', lang: 'en' });
  });
  initPrefs();
});

afterEach(() => {
  api?.restore();
  resetDialogs();
  toast.dismiss();
  vi.restoreAllMocks();
});

interface RawUser {
  id: number;
  email: string;
  role: string;
  created_at: string;
}
interface RawTemplate {
  id: number;
  name: string;
  category: string;
  severity: string;
  title: string;
  description: string;
  impact: string;
  recommendations: string;
  active: boolean;
  created_at: string;
}
const recordedUsers = () => fixtureBody<RawUser[]>('users');
const recordedTemplates = () => fixtureBody<RawTemplate[]>('templates.admin');
const ME_ADMIN = 'admin@example.com'; // user id 1 of the recording

function setup(path: string, extra: readonly MockRoute[] = []) {
  api = installFetchMock(liveRoutes({ extra }));
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const user = userEvent.setup();
  render(<RouterProvider router={router} />);
  return { router, user };
}

/** A Hebrew server sentence: it must never reach the screen. */
const SERVER_ERROR_TEXT = 'שגיאת שרת בעברית';

/* ================================================================== users */
describe('users in live mode', () => {
  const setupUsers = (extra: readonly MockRoute[] = [], me: MockRoute = meAs('admin', ME_ADMIN)) => setup('/admin/users', [...extra, me, { url: '/api/users', body: recordedUsers() }]);
  const table = () => screen.findByRole('table', { name: T('scr.admin-users.caption') });
  const rows = () => [...document.querySelectorAll('tbody tr[data-row-id]')] as HTMLElement[];
  const emailBox = () => screen.getByRole('textbox', { name: T('scr.admin-users.add.email') });
  const rowOf = (email: string) => rows().find((r) => within(r).queryByText(email)) as HTMLElement;

  it('lists the recorded users (email, role, added) from /api/users, not the mock people; no demo chip, no invented fields', async () => {
    setupUsers();
    await table();
    expect(rows()).toHaveLength(4);
    expect(screen.getByText('editor-a@example.com')).toBeInTheDocument();
    expect(screen.queryByText(USERS[1]!.email)).toBeNull();
    expect(screen.getByText(T('scr.admin-users.meta', { total: '4', admins: '1' }))).toBeInTheDocument();
    expect(screen.queryByTestId('demo-data-chip')).toBeNull();
    expect(screen.queryByText(/last sign-in|status|name/i)).toBeNull();
    expect(api.unmatched).toEqual([]);
  });

  it('the signed-in admin (matched by e-mail) is marked "You": role locked with the explanation, delete blocked', async () => {
    const { user } = setupUsers();
    await table();
    expect(within(rowOf(ME_ADMIN)).getByText(T('scr.admin-users.you'))).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: T('scr.admin-users.roleOf', { name: ME_ADMIN }) })).toBeDisabled();
    expect(screen.getByText(T('scr.admin-users.locked.self'))).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: T('scr.admin-users.roleOf', { name: 'editor-a@example.com' }) })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: T('scr.admin-users.deleteLabel', { name: ME_ADMIN }) }));
    expect(await screen.findByRole('alertdialog', { name: T('scr.admin-users.guard.title') })).toBeInTheDocument();
    expect(api.callsTo('DELETE', '/api/users/1')).toHaveLength(0); // never sent
  });

  it('OAuth off: nobody is signed in, so nobody is "You"; only the LAST admin is locked (with the reason)', async () => {
    setupUsers([], { url: '/api/me', body: { oauth_enabled: false, authenticated: true } });
    await table();
    expect(screen.queryByText(T('scr.admin-users.you'))).toBeNull();
    expect(screen.queryByText(T('scr.admin-users.locked.self'))).toBeNull();
    for (const u of recordedUsers()) {
      const select = screen.getByRole('combobox', { name: T('scr.admin-users.roleOf', { name: u.email }) });
      if (u.role === 'admin') expect(select).toBeDisabled();
      else expect(select).toBeEnabled();
    }
    expect(screen.getByText(T('scr.admin-users.locked.lastAdmin'))).toBeInTheDocument();
  });

  it('the last admin: delete is explained before any request is sent', async () => {
    const { user } = setupUsers([], { url: '/api/me', body: { oauth_enabled: false, authenticated: true } });
    await table();
    await user.click(screen.getByRole('button', { name: T('scr.admin-users.deleteLabel', { name: ME_ADMIN }) }));
    const dialog = await screen.findByRole('alertdialog');
    expect(dialog).toHaveTextContent(T('scr.admin-users.guard.lastAdmin.delete'));
    expect(api.callsTo('DELETE', '/api/users/1')).toHaveLength(0); // never sent
  });

  it('a second admin lifts the last-admin lock', async () => {
    const two = recordedUsers().map((u) => (u.id === 2 ? { ...u, role: 'admin' } : u));
    setup('/admin/users', [{ url: '/api/users', body: two }, { url: '/api/me', body: { oauth_enabled: false, authenticated: true } }]);
    await table();
    expect(screen.queryByText(T('scr.admin-users.locked.lastAdmin'))).toBeNull();
    expect(screen.getByRole('combobox', { name: T('scr.admin-users.roleOf', { name: ME_ADMIN }) })).toBeEnabled();
  });

  it('loading -> skeleton, then the table', async () => {
    setup('/admin/users', [{ url: '/api/users', body: recordedUsers(), delayMs: 80 }, meAs('admin', ME_ADMIN)]);
    expect(await screen.findByTestId('state-loading')).toBeInTheDocument();
    expect(await table()).toBeInTheDocument();
  });

  it('an empty list: the empty state, and the add form is still there', async () => {
    setup('/admin/users', [{ url: '/api/users', body: [] }, meAs('admin', ME_ADMIN)]);
    expect(await screen.findByTestId('state-empty')).toBeInTheDocument();
    expect(emailBox()).toBeInTheDocument();
  });

  it('error -> the message of the error kind (never the server text); Retry recovers', async () => {
    setup('/admin/users', [{ url: '/api/users', status: 500, body: { error: SERVER_ERROR_TEXT }, times: 3 }, meAs('admin', ME_ADMIN), { url: '/api/users', body: recordedUsers() }]);
    const banner = await screen.findByTestId('state-error', undefined, { timeout: 8000 });
    expect(within(banner).getByText(T('scr.api.err.server'))).toBeInTheDocument();
    expect(banner).not.toHaveTextContent(SERVER_ERROR_TEXT);
    await userEvent.click(within(banner).getByRole('button', { name: T('scr.state.retry') }));
    expect(await table()).toBeInTheDocument();
  });

  it('?state= and ?role= of the review phase are ignored', async () => {
    setup('/admin/users?state=error&role=viewer', [meAs('admin', ME_ADMIN), { url: '/api/users', body: recordedUsers() }]);
    expect(await table()).toBeInTheDocument();
  });

  describe('roles: admin only', () => {
    for (const role of ['viewer', 'editor'] as const) {
      it(`${role}: the access-denied page and no request to /api/users`, async () => {
        setup('/admin/users', [meAs(role)]);
        expect(await screen.findByText(T('scr.ga.denied.title'))).toBeInTheDocument();
        expect(screen.queryByRole('table')).toBeNull();
        expect(api.callsTo('GET', '/api/users')).toHaveLength(0);
      });
    }

    it('while the session loads there is a skeleton, not a flash of "access denied" at an admin', async () => {
      setup('/admin/users', [{ url: '/api/me', body: { oauth_enabled: true, authenticated: true, email: ME_ADMIN, role: 'admin' }, delayMs: 100 }, { url: '/api/users', body: recordedUsers() }]);
      await screen.findByTestId('state-loading', undefined, { timeout: 4000 }).catch(() => undefined);
      expect(screen.queryByText(T('scr.ga.denied.title'))).toBeNull();
      expect(await table()).toBeInTheDocument();
      expect(screen.queryByText(T('scr.ga.denied.title'))).toBeNull();
    });

    it('a 403 on a write (demoted since the page loaded): /api/me is re-read and the controls give way to the denied page', async () => {
      const { user } = setupUsers([{ method: 'DELETE', url: '/api/users/3', status: 403, body: { error: 'Forbidden' } }]);
      await table();
      const before = api.callsTo('GET', '/api/me').length;
      api.prepend(meAs('editor')); // what the server says from now on
      await user.click(screen.getByRole('button', { name: T('scr.admin-users.deleteLabel', { name: 'editor-b@example.com' }) }));
      await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.admin-users.delete.confirm') }));
      await waitFor(() => expect(api.callsTo('GET', '/api/me').length).toBeGreaterThan(before));
      expect(await screen.findByText(T('scr.ga.denied.title'))).toBeInTheDocument();
      expect(screen.queryByRole('table')).toBeNull();
    });
  });

  describe('add', () => {
    it('POSTs {email, role} trimmed, then the list is re-read; the form is cleared and a toast confirms', async () => {
      const added: RawUser = { id: 9, email: 'new.person@example.com', role: 'viewer', created_at: '2026-02-01T10:00:00' };
      let list = recordedUsers();
      const { user } = setupUsers([
        { url: '/api/users', body: () => list },
        {
          method: 'POST',
          url: '/api/users',
          status: 201,
          body: () => {
            list = [...list, added];
            return { id: 9, email: added.email, role: 'viewer' };
          },
        },
      ]);
      await table();
      await user.type(emailBox(), '  New.Person@Example.com ');
      await user.click(screen.getByRole('combobox', { name: T('scr.admin-users.add.role') }));
      await user.click(await screen.findByRole('option', { name: T('scr.ga.role.viewer') }));
      await user.click(screen.getByRole('button', { name: T('scr.admin-users.add.submit') }));
      expect(await screen.findByText(T('scr.admin-users.toast.added', { email: added.email }))).toBeInTheDocument();
      expect(api.callsTo('POST', '/api/users')[0]!.body).toEqual({ email: added.email, role: 'viewer' });
      await waitFor(() => expect(rows()).toHaveLength(5));
      expect(emailBox()).toHaveValue('');
    });

    it('client checks first (empty / not an address / already listed): no request is made', async () => {
      const { user } = setupUsers();
      await table();
      await user.click(screen.getByRole('button', { name: T('scr.admin-users.add.submit') }));
      expect(await screen.findByText(T('scr.admin-users.err.empty'))).toBeInTheDocument();
      fireEvent.change(emailBox(), { target: { value: 'not-an-email' } });
      expect(screen.getByText(T('scr.admin-users.err.invalid'))).toBeInTheDocument();
      fireEvent.change(emailBox(), { target: { value: 'EDITOR-A@example.com' } });
      expect(screen.getByText(T('scr.admin-users.err.duplicate'))).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: T('scr.admin-users.add.submit') }));
      expect(api.callsTo('POST', '/api/users')).toHaveLength(0);
    });

    it('409 (someone added the same address meanwhile): the server verdict under the field, nothing added, the form keeps the text', async () => {
      const { user } = setupUsers([{ method: 'POST', url: '/api/users', status: 409, body: { error: 'User already exists', code: 'user_exists' } }]);
      await table();
      await user.type(emailBox(), 'late@example.com');
      await user.click(screen.getByRole('button', { name: T('scr.admin-users.add.submit') }));
      expect(await screen.findByText(T('scr.api.err.code.user_exists'))).toBeInTheDocument();
      expect(emailBox()).toHaveValue('late@example.com');
      expect(rows()).toHaveLength(4);
      await user.type(emailBox(), 'x'); // editing clears the server message
      expect(screen.queryByText(T('scr.api.err.code.user_exists'))).toBeNull();
    });

    it('400 from the server (an address it refuses): shown under the field in our words, never the server sentence', async () => {
      const { user } = setupUsers([{ method: 'POST', url: '/api/users', status: 400, body: { error: 'Invalid email', code: 'user_invalid_email' } }]);
      await table();
      await user.type(emailBox(), 'odd@example.com');
      await user.click(screen.getByRole('button', { name: T('scr.admin-users.add.submit') }));
      expect(await screen.findByText(T('scr.api.err.code.user_invalid_email'))).toBeInTheDocument();
      expect(screen.queryByText('Invalid email')).toBeNull();
    });

    it('a failure that is not about the address (500) is a toast and the form keeps its content', async () => {
      const { user } = setupUsers([{ method: 'POST', url: '/api/users', status: 500, body: { error: SERVER_ERROR_TEXT } }]);
      await table();
      await user.type(emailBox(), 'late@example.com');
      await user.click(screen.getByRole('button', { name: T('scr.admin-users.add.submit') }));
      expect(await screen.findByText(T('scr.api.err.server'))).toBeInTheDocument();
      expect(screen.queryByText(SERVER_ERROR_TEXT)).toBeNull();
      expect(emailBox()).toHaveValue('late@example.com');
    });
  });

  describe('role change and delete', () => {
    const pickRole = async (user: ReturnType<typeof userEvent.setup>, email: string, label: string) => {
      await user.click(screen.getByRole('combobox', { name: T('scr.admin-users.roleOf', { name: email }) }));
      await user.click(await screen.findByRole('option', { name: label }));
    };

    it('PATCH {role} only after the confirmation; Cancel sends nothing', async () => {
      const { user } = setupUsers([{ method: 'PATCH', url: '/api/users/2', body: { id: 2, email: 'editor-a@example.com', role: 'viewer' } }]);
      await table();
      await pickRole(user, 'editor-a@example.com', T('scr.ga.role.viewer'));
      let dialog = await screen.findByRole('alertdialog');
      await user.click(within(dialog).getByRole('button', { name: T('common.cancel') }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      expect(api.callsTo('PATCH', '/api/users/2')).toHaveLength(0);
      await pickRole(user, 'editor-a@example.com', T('scr.ga.role.viewer'));
      dialog = await screen.findByRole('alertdialog');
      await user.click(within(dialog).getByRole('button', { name: T('scr.admin-users.role.confirm') }));
      expect(await screen.findByText(T('scr.admin-users.toast.roleChanged', { name: 'editor-a@example.com', role: T('scr.ga.role.viewer') }))).toBeInTheDocument();
      expect(api.callsTo('PATCH', '/api/users/2')[0]!.body).toEqual({ role: 'viewer' });
    });

    it('the server self-guard (400) still maps to a message if it ever fires (OAuth off: the screen does not know who you are)', async () => {
      const { user } = setupUsers([{ method: 'PATCH', url: '/api/users/2', status: 400, body: { error: 'Cannot change your own role', code: 'self_role_change' } }], { url: '/api/me', body: { oauth_enabled: false, authenticated: true } });
      await table();
      await pickRole(user, 'editor-a@example.com', T('scr.ga.role.viewer'));
      await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.admin-users.role.confirm') }));
      expect(await screen.findByText(T('scr.api.err.code.self_role_change'))).toBeInTheDocument();
    });

    it('a stale list: the server still answers last_admin, shown in our words (role change and delete)', async () => {
      const two = recordedUsers().map((u) => (u.id === 2 ? { ...u, role: 'admin' } : u)); // the screen thinks there are two admins
      const { user } = setup('/admin/users', [
        { method: 'PATCH', url: '/api/users/2', status: 400, body: { error: 'Cannot demote the last admin', code: 'last_admin' } },
        { method: 'DELETE', url: '/api/users/2', status: 400, body: { error: 'Cannot delete the last admin', code: 'last_admin' } },
        { url: '/api/users', body: two },
        { url: '/api/me', body: { oauth_enabled: false, authenticated: true } },
      ]);
      await table();
      await pickRole(user, 'editor-a@example.com', T('scr.ga.role.viewer'));
      await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.admin-users.role.confirm') }));
      expect(await screen.findByText(T('scr.api.err.code.last_admin'))).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: T('scr.admin-users.deleteLabel', { name: 'editor-a@example.com' }) }));
      await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.admin-users.delete.confirm') }));
      await waitFor(() => expect(api.callsTo('DELETE', '/api/users/2')).toHaveLength(1));
      expect(screen.queryByText('Cannot delete the last admin')).toBeNull();
    });

    it('the delete confirmation says the deletion is recorded in the audit log (it is: user.delete)', async () => {
      const { user } = setupUsers();
      await table();
      await user.click(screen.getByRole('button', { name: T('scr.admin-users.deleteLabel', { name: 'viewer@example.com' }) }));
      expect(await screen.findByRole('alertdialog')).toHaveTextContent(T('scr.admin-users.delete.audit'));
    });

    it('DELETE after a danger confirmation, then the list is re-read without the user', async () => {
      let list = recordedUsers();
      const { user } = setupUsers([
        { url: '/api/users', body: () => list },
        {
          method: 'DELETE',
          url: '/api/users/3',
          body: () => {
            list = list.filter((u) => u.id !== 3);
            return { ok: true };
          },
        },
      ]);
      await table();
      await user.click(screen.getByRole('button', { name: T('scr.admin-users.deleteLabel', { name: 'editor-b@example.com' }) }));
      await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.admin-users.delete.confirm') }));
      expect(await screen.findByText(T('scr.admin-users.toast.deleted', { name: 'editor-b@example.com' }))).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByText('editor-b@example.com')).toBeNull());
      expect(api.callsTo('DELETE', '/api/users/3')).toHaveLength(1);
    });

    it('a failed delete (429) is a toast and the row stays', async () => {
      const { user } = setupUsers([{ method: 'DELETE', url: '/api/users/4', status: 429, body: { error: 'Rate limit exceeded' } }]);
      await table();
      await user.click(screen.getByRole('button', { name: T('scr.admin-users.deleteLabel', { name: 'viewer@example.com' }) }));
      await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.admin-users.delete.confirm') }));
      expect(await screen.findByText(T('scr.api.err.rateLimit'))).toBeInTheDocument();
      expect(screen.getByText('viewer@example.com')).toBeInTheDocument();
    });

  });
});

/* ================================================================== organisation templates */
describe('organisation templates in live mode', () => {
  const setupTemplates = (extra: readonly MockRoute[] = [], me: MockRoute = meAs('admin')) => setup('/admin/templates', [...extra, me, { url: '/api/admin/templates', body: recordedTemplates() }]);
  const table = () => screen.findByRole('table', { name: T('scr.admin-templates.caption') });
  const rows = () => [...document.querySelectorAll('tbody tr[data-row-id]')] as HTMLElement[];
  const openNew = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: T('scr.admin-templates.new') }));
    return within(await screen.findByRole('dialog', { name: T('scr.admin-templates.drawer.newTitle') }));
  };
  const fill = (d: ReturnType<typeof within>, name: string, title: string) => {
    fireEvent.change(d.getByLabelText(/^Template name/), { target: { value: name } });
    fireEvent.change(d.getByLabelText(/^Finding title/), { target: { value: title } });
  };

  it('lists the recorded templates (active and disabled), not the mock ones; no demo chip', async () => {
    setupTemplates();
    await table();
    expect(rows()).toHaveLength(3);
    expect(screen.getByText('Example template two')).toBeInTheDocument();
    expect(screen.queryByText(ORG_TEMPLATES[0]!.name)).toBeNull();
    expect(screen.getByText(T('scr.admin-templates.meta', { active: '2', total: '3' }))).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: T('scr.admin-templates.toggleLabel', { name: 'Example template' }) })).toBeChecked();
    expect(screen.queryByTestId('demo-data-chip')).toBeNull();
    expect(api.unmatched).toEqual([]);
  });

  it('loading -> skeleton, then the table', async () => {
    setup('/admin/templates', [{ url: '/api/admin/templates', body: recordedTemplates(), delayMs: 80 }]);
    expect(await screen.findByTestId('state-loading')).toBeInTheDocument();
    await table();
  });

  it('an empty list shows the empty state, with a way to create the first template', async () => {
    setup('/admin/templates', [{ url: '/api/admin/templates', body: [] }]);
    expect(await screen.findByTestId('state-empty')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: T('scr.admin-templates.new') }).length).toBeGreaterThan(0);
  });

  it('error -> the message of the error kind, Retry recovers', async () => {
    setup('/admin/templates', [{ url: '/api/admin/templates', status: 500, body: { error: SERVER_ERROR_TEXT }, times: 3 }, { url: '/api/admin/templates', body: recordedTemplates() }]);
    const banner = await screen.findByTestId('state-error', undefined, { timeout: 8000 });
    expect(within(banner).getByText(T('scr.api.err.server'))).toBeInTheDocument();
    await userEvent.click(within(banner).getByRole('button', { name: T('scr.state.retry') }));
    expect(await table()).toBeInTheDocument();
  });

  describe('roles: admin only', () => {
    for (const role of ['viewer', 'editor'] as const) {
      it(`${role}: the access-denied page and no request to the admin list`, async () => {
        setup('/admin/templates', [meAs(role)]);
        expect(await screen.findByText(T('scr.ga.denied.title'))).toBeInTheDocument();
        expect(screen.queryByRole('table')).toBeNull();
        expect(api.callsTo('GET', '/api/admin/templates')).toHaveLength(0);
      });
    }

    it('a 403 on create (demoted): the drawer shows the forbidden message and /api/me is re-read', async () => {
      const { user } = setupTemplates([{ method: 'POST', url: '/api/admin/templates', status: 403, body: { error: 'Forbidden' } }]);
      await table();
      const before = api.callsTo('GET', '/api/me').length;
      const d = await openNew(user);
      fill(d, 'Brand new', 'A finding title');
      await user.click(d.getByRole('button', { name: T('scr.admin-templates.drawer.create') }));
      expect(await d.findByText(T('scr.api.err.forbidden'))).toBeInTheDocument();
      await waitFor(() => expect(api.callsTo('GET', '/api/me').length).toBeGreaterThan(before));
    });
  });

  describe('create', () => {
    it('a NEW template has no "active" switch (the server always creates it active); POST sends the trimmed fields without `active`', async () => {
      const stored = { ...recordedTemplates()[0]!, id: 7, name: 'Brand new', title: 'A finding title' };
      const { user } = setupTemplates([{ method: 'POST', url: '/api/admin/templates', status: 201, body: stored }]);
      await table();
      const d = await openNew(user);
      expect(d.queryByRole('switch', { name: /Template is active/ })).toBeNull();
      fill(d, '  Brand new ', ' A finding title ');
      fireEvent.change(d.getByLabelText(/^Description/), { target: { value: ' about ' } });
      await user.click(d.getByRole('button', { name: T('scr.admin-templates.drawer.create') }));
      expect(await screen.findByText(T('scr.admin-templates.toast.created'))).toBeInTheDocument();
      expect(api.callsTo('POST', '/api/admin/templates')[0]!.body).toEqual({
        name: 'Brand new',
        category: 'CSPM',
        severity: 'medium',
        title: 'A finding title',
        description: 'about',
        impact: '',
        recommendations: '',
      });
      await waitFor(() => expect(screen.queryByRole('dialog', { name: T('scr.admin-templates.drawer.newTitle') })).toBeNull());
    });

    it('lengths are checked in the browser to the DB columns (name 200, title 500): a longer value sends nothing', async () => {
      const { user } = setupTemplates();
      await table();
      const d = await openNew(user);
      fill(d, 'n'.repeat(201), 'A title');
      await user.click(d.getByRole('button', { name: T('scr.admin-templates.drawer.create') }));
      expect(await d.findByText(T('scr.admin-templates.err.name.tooLong'))).toBeInTheDocument();
      fill(d, 'n'.repeat(200), 't'.repeat(501));
      await user.click(d.getByRole('button', { name: T('scr.admin-templates.drawer.create') }));
      expect(await d.findByText(T('scr.admin-templates.err.title.tooLong'))).toBeInTheDocument();
      fill(d, 'n'.repeat(200), 't'.repeat(500));
      expect(d.queryByText(T('scr.admin-templates.err.name.tooLong'))).toBeNull();
      expect(api.callsTo('POST', '/api/admin/templates')).toHaveLength(0);
    });

    it('the server too_long (400, field named) lands under that field in our words, never the server sentence', async () => {
      const { user } = setupTemplates([{ method: 'POST', url: '/api/admin/templates', status: 400, body: { error: 'Title must be at most 500 characters', code: 'too_long', field: 'title', limit: 500 } }]);
      await table();
      const d = await openNew(user);
      fill(d, 'Fits our check', 'A title');
      await user.click(d.getByRole('button', { name: T('scr.admin-templates.drawer.create') }));
      expect(await d.findByText(T('scr.api.err.code.too_long'))).toBeInTheDocument();
      expect(d.queryByText('Title must be at most 500 characters')).toBeNull();
      expect(api.callsTo('POST', '/api/admin/templates')).toHaveLength(1);
      expect(screen.getByRole('dialog', { name: T('scr.admin-templates.drawer.newTitle') })).toBeInTheDocument();
    });

    it('an existing name is refused in the browser (exact match after trim); the server 409 also lands under the name field', async () => {
      const { user } = setupTemplates([{ method: 'POST', url: '/api/admin/templates', status: 409, body: { error: 'Template with this name already exists', code: 'template_name_taken' } }]);
      await table();
      const d = await openNew(user);
      fill(d, ' Example template ', 'Some title');
      await user.click(d.getByRole('button', { name: T('scr.admin-templates.drawer.create') }));
      expect(await d.findByText(T('scr.admin-templates.err.name.duplicate'))).toBeInTheDocument();
      expect(api.callsTo('POST', '/api/admin/templates')).toHaveLength(0);
      fill(d, 'Created meanwhile', 'Some title'); // not in OUR list, but the server has it
      await user.click(d.getByRole('button', { name: T('scr.admin-templates.drawer.create') }));
      expect(await d.findByText(T('scr.api.err.code.template_name_taken'))).toBeInTheDocument();
      expect(api.callsTo('POST', '/api/admin/templates')).toHaveLength(1);
      expect(screen.getByRole('dialog', { name: T('scr.admin-templates.drawer.newTitle') })).toBeInTheDocument(); // the drawer stays open
    });

    it('a failure without a field (500) is a banner in the drawer, in our words', async () => {
      const { user } = setupTemplates([{ method: 'POST', url: '/api/admin/templates', status: 500, body: { error: SERVER_ERROR_TEXT } }]);
      await table();
      const d = await openNew(user);
      fill(d, 'Brand new', 'Some title');
      await user.click(d.getByRole('button', { name: T('scr.admin-templates.drawer.create') }));
      expect(await d.findByText(T('scr.api.err.server'))).toBeInTheDocument();
      expect(screen.queryByText(SERVER_ERROR_TEXT)).toBeNull();
    });
  });

  describe('edit, enable / disable, duplicate, delete', () => {
    it('edit sends the whole form with `active`; the list is re-read', async () => {
      const first = recordedTemplates()[0]!;
      const { user } = setupTemplates([{ method: 'PATCH', url: '/api/admin/templates/1', body: { ...first, title: 'New title' } }]);
      await table();
      await user.click(screen.getAllByRole('button', { name: T('scr.admin-templates.editLabel', { name: 'Example template' }) })[0]!);
      const d = within(await screen.findByRole('dialog', { name: T('scr.admin-templates.drawer.editTitle') }));
      expect(d.getByRole('switch', { name: /Template is active/ })).toBeChecked();
      fireEvent.change(d.getByLabelText(/^Finding title/), { target: { value: 'New title' } });
      await user.click(d.getByRole('button', { name: T('scr.ga.save') }));
      expect(await screen.findByText(T('scr.admin-templates.toast.updated'))).toBeInTheDocument();
      expect(api.callsTo('PATCH', '/api/admin/templates/1')[0]!.body).toMatchObject({ name: 'Example template', title: 'New title', active: true, category: 'CSPM', severity: 'high' });
      await waitFor(() => expect(api.callsTo('GET', '/api/admin/templates').length).toBeGreaterThan(1));
    });

    it('the switch PATCHes {active} alone and reports it; a failure is a toast and the switch goes back', async () => {
      const { user } = setupTemplates([
        { method: 'PATCH', url: '/api/admin/templates/1', body: { ...recordedTemplates()[0]!, active: false }, times: 1 },
        { method: 'PATCH', url: '/api/admin/templates/2', status: 500, body: { error: SERVER_ERROR_TEXT } },
      ]);
      await table();
      await user.click(screen.getByRole('switch', { name: T('scr.admin-templates.toggleLabel', { name: 'Example template' }) }));
      expect(await screen.findByText(T('scr.admin-templates.toast.disabled', { name: 'Example template' }))).toBeInTheDocument();
      expect(api.callsTo('PATCH', '/api/admin/templates/1')[0]!.body).toEqual({ active: false });
      await user.click(screen.getByRole('switch', { name: T('scr.admin-templates.toggleLabel', { name: 'Example template two' }) }));
      expect(await screen.findByText(T('scr.api.err.server'))).toBeInTheDocument();
      expect(screen.getByRole('switch', { name: T('scr.admin-templates.toggleLabel', { name: 'Example template two' }) })).toBeChecked();
    });

    it('Duplicate opens a NEW prefilled template with a free name; nothing is written until it is created', async () => {
      const { user } = setupTemplates();
      await table();
      await user.click(screen.getByRole('button', { name: T('scr.admin-templates.duplicateLabel', { name: 'Example template' }) }));
      const d = within(await screen.findByRole('dialog', { name: T('scr.admin-templates.drawer.newTitle') }));
      expect(d.getByLabelText(/^Template name/)).toHaveValue(T('scr.admin-templates.copyName', { name: 'Example template' }));
      expect(d.getByLabelText(/^Finding title/)).toHaveValue('Example finding title');
      expect(d.getByText(T('scr.admin-templates.drawer.copyHint'))).toBeInTheDocument();
      expect(d.queryByRole('switch', { name: /Template is active/ })).toBeNull();
      expect(api.calls.filter((c) => c.method !== 'GET')).toEqual([]);
    });

    it('delete: danger confirmation, DELETE, re-read; a failure is a toast', async () => {
      let list = recordedTemplates();
      const { user } = setupTemplates([
        { url: '/api/admin/templates', body: () => list },
        {
          method: 'DELETE',
          url: '/api/admin/templates/3',
          body: () => {
            list = list.filter((t) => t.id !== 3);
            return { ok: true };
          },
        },
        { method: 'DELETE', url: '/api/admin/templates/2', status: 429, body: { error: 'Rate limit exceeded' } },
      ]);
      await table();
      await user.click(screen.getByRole('button', { name: T('scr.admin-templates.deleteLabel', { name: 'Example template two' }) }));
      await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.ga.delete') }));
      expect(await screen.findByText(T('scr.api.err.rateLimit'))).toBeInTheDocument();
      expect(rows()).toHaveLength(3);
      const third = recordedTemplates()[2]!.name;
      await user.click(screen.getByRole('button', { name: T('scr.admin-templates.deleteLabel', { name: third }) }));
      await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: T('scr.ga.delete') }));
      expect(await screen.findByText(T('scr.admin-templates.toast.deleted'))).toBeInTheDocument();
      await waitFor(() => expect(rows()).toHaveLength(2));
    });

    it('the screen says disabled templates are hidden and active ones are visible to every role', async () => {
      setupTemplates();
      await table();
      expect(screen.getByText(T('scr.admin-templates.visibility.title'))).toBeInTheDocument();
    });
  });
});

/* ================================================================== backup and restore */
describe('backup and restore in live mode', () => {
  const LAST: MockRoute = { url: '/api/admin/audit-log', body: fixtureBody('audit-log.backup') };
  const setupBackup = (extra: readonly MockRoute[] = [], me: MockRoute = meAs('admin')) => setup('/admin/backup', [...extra, me, LAST]);
  const ZIP = new Uint8Array([80, 75, 3, 4, 1, 2, 3, 4]);
  const DOWNLOAD: MockRoute = { url: '/api/admin/backup', body: ZIP, headers: { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename=cspm-backup-2026-12-02-110644.zip' } };
  const downloadButton = () => screen.findByRole('button', { name: T('scr.admin-backup.download.action') });
  const restoreButton = () => screen.getByRole('button', { name: T('scr.admin-backup.restore.action') });

  /** jsdom has no object URLs: capture what would be downloaded. */
  function captureDownload() {
    const saved: Array<{ blob: Blob; name: string }> = [];
    URL.createObjectURL = vi.fn((b: Blob | MediaSource) => {
      saved.push({ blob: b as Blob, name: '' });
      return 'blob:test';
    });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      const last = saved.at(-1);
      if (last) last.name = this.download;
    });
    return saved;
  }

  const choose = async (user: ReturnType<typeof userEvent.setup>, file: File) => {
    await user.upload(document.querySelector('input[type=file]') as HTMLInputElement, file);
  };
  const zipFile = (name = 'cspm-backup-2026-12-02-110644.zip', size = 4) => {
    const f = new File(['PK'.repeat(Math.max(1, size / 2))], name, { type: 'application/zip' });
    if (size > 1_000) Object.defineProperty(f, 'size', { value: size });
    return f;
  };
  const confirmRestore = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(restoreButton());
    const dialog = await screen.findByRole('alertdialog', { name: T('scr.admin-backup.confirm.title') });
    await user.type(within(dialog).getByRole('textbox'), 'RESTORE');
    await user.click(within(dialog).getByRole('button', { name: T('scr.admin-backup.confirm.action') }));
  };

  it('shows what is and is NOT in a backup, the last backup from the audit log, and no demo chip', async () => {
    setupBackup();
    await downloadButton();
    expect(await screen.findByTestId('last-backup')).toHaveTextContent('app-token');
    expect(screen.getByText(T('scr.admin-backup.excluded.states'))).toBeInTheDocument();
    expect(screen.getByText(T('scr.admin-backup.excluded.audit'))).toBeInTheDocument();
    expect(screen.getByText(T('scr.admin-backup.download.body'))).toHaveTextContent(/recorded in the audit log/);
    expect(screen.queryByTestId('demo-data-chip')).toBeNull();
    expect(api.callsTo('GET', '/api/admin/audit-log')[0]!.query.get('action')).toBe('system.backup');
    expect(api.callsTo('GET', '/api/admin/audit-log')[0]!.query.get('page_size')).toBe('1');
  });

  it('no backup was ever taken -> says so', async () => {
    setupBackup([{ url: '/api/admin/audit-log', body: { items: [], page: 1, page_size: 1, total: 0 } }]);
    expect(await screen.findByTestId('last-backup-none')).toBeInTheDocument();
    expect(await downloadButton()).toBeEnabled();
  });

  it('the last-backup read fails: a note with Retry, and download and restore are still there', async () => {
    setup('/admin/backup', [{ url: '/api/admin/audit-log', status: 500, body: { error: SERVER_ERROR_TEXT }, times: 3 }, meAs('admin'), LAST]);
    const note = await screen.findByTestId('last-backup-error', undefined, { timeout: 8000 });
    expect(note).toHaveTextContent(T('scr.api.err.server'));
    expect(await downloadButton()).toBeInTheDocument();
    expect(restoreButton()).toBeDisabled();
    await userEvent.click(within(note).getByRole('button', { name: T('scr.state.retry') }));
    expect(await screen.findByTestId('last-backup')).toBeInTheDocument();
  });

  describe('roles: admin only', () => {
    for (const role of ['viewer', 'editor'] as const) {
      it(`${role}: the access-denied page, no backup request`, async () => {
        setup('/admin/backup', [meAs(role)]);
        expect(await screen.findByText(T('scr.ga.denied.title'))).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: T('scr.admin-backup.download.action') })).toBeNull();
        expect(api.callsTo('GET', '/api/admin/backup')).toHaveLength(0);
      });
    }

    it('while the session loads: a skeleton, not "access denied"', async () => {
      setup('/admin/backup', [{ url: '/api/me', body: { oauth_enabled: true, authenticated: true, email: 'a@example.com', role: 'admin' }, delayMs: 100 }, LAST]);
      await screen.findByTestId('state-loading', undefined, { timeout: 4000 }).catch(() => undefined);
      expect(screen.queryByText(T('scr.ga.denied.title'))).toBeNull();
      expect(await downloadButton()).toBeInTheDocument();
    });
  });

  describe('download', () => {
    it('GETs the ZIP, hands the bytes to the browser under the server file name, shows the name, refreshes the last backup', async () => {
      const saved = captureDownload();
      const { user } = setupBackup([{ ...DOWNLOAD, delayMs: 400 }]);
      await user.click(await downloadButton());
      expect(await screen.findByText(T('scr.admin-backup.download.preparing'), { selector: 'p *, p' })).toBeInTheDocument(); // the indeterminate spinner line
      expect(screen.queryByRole('progressbar')).toBeNull();
      expect(await screen.findByTestId('backup-filename')).toHaveTextContent('cspm-backup-2026-12-02-110644.zip');
      expect(saved).toHaveLength(1);
      expect(saved[0]!.name).toBe('cspm-backup-2026-12-02-110644.zip');
      expect(saved[0]!.blob.size).toBe(ZIP.byteLength);
      expect(await screen.findByText(T('scr.admin-backup.toast.ready'))).toBeInTheDocument();
      await waitFor(() => expect(api.callsTo('GET', '/api/admin/audit-log').length).toBeGreaterThan(1)); // the audit event of THIS download
    });

    it.each([
      [500, 'scr.api.err.server'],
      [429, 'scr.api.err.rateLimit'],
    ] as const)('a %i is an inline message in our words; no file is saved', async (status, key) => {
      const saved = captureDownload();
      const { user } = setupBackup([{ url: '/api/admin/backup', status, body: { error: SERVER_ERROR_TEXT } }]);
      await user.click(await downloadButton());
      const alert = await screen.findByText(T('scr.admin-backup.download.failed'));
      expect(alert.closest('[role=alert]')).toHaveTextContent(T(key));
      expect(screen.queryByText(SERVER_ERROR_TEXT)).toBeNull();
      expect(saved).toHaveLength(0);
      expect(screen.queryByTestId('backup-filename')).toBeNull();
    });

    it('a 403 (demoted): /api/me is re-read and the screen becomes the denied page', async () => {
      const { user } = setupBackup([{ url: '/api/admin/backup', status: 403, body: { error: 'Forbidden' } }]);
      const button = await downloadButton();
      api.prepend(meAs('viewer')); // what the server says from now on
      const before = api.callsTo('GET', '/api/me').length;
      await user.click(button);
      await waitFor(() => expect(api.callsTo('GET', '/api/me').length).toBeGreaterThan(before));
      expect(await screen.findByText(T('scr.ga.denied.title'))).toBeInTheDocument();
    });
  });

  describe('restore', () => {
    it('is disabled until a valid file is chosen; a non-ZIP and an oversize file are refused before any upload; an empty one says so', async () => {
      const { user } = setupBackup();
      await downloadButton();
      expect(restoreButton()).toBeDisabled();
      await choose(user, new File(['x'], 'notes.txt', { type: 'text/plain' }));
      fireEvent.change(document.querySelector('input[type=file]') as HTMLInputElement, { target: { files: [new File(['x'], 'notes.txt', { type: 'text/plain' })] } });
      expect(await screen.findByText(/notes\.txt/)).toBeInTheDocument();
      expect(restoreButton()).toBeDisabled();
      fireEvent.change(document.querySelector('input[type=file]') as HTMLInputElement, { target: { files: [zipFile('big.zip', 51 * 1024 * 1024)] } });
      expect(await screen.findByText(/big\.zip/)).toBeInTheDocument();
      expect(restoreButton()).toBeDisabled();
      const empty = new File([], 'empty.zip', { type: 'application/zip' });
      fireEvent.change(document.querySelector('input[type=file]') as HTMLInputElement, { target: { files: [empty] } });
      expect(await screen.findByText(T('scr.admin-backup.restore.problem.empty'))).toBeInTheDocument();
      expect(restoreButton()).toBeDisabled();
      expect(api.callsTo('POST', '/api/admin/restore')).toHaveLength(0);
    });

    it('a file right at the cap is accepted; one byte over is not', async () => {
      const { user } = setupBackup();
      await downloadButton();
      const cap = 50 * 1024 * 1024 - 4096;
      await choose(user, zipFile('limit.zip', cap));
      expect(await screen.findByText(T('scr.admin-backup.restore.chosen'))).toBeInTheDocument();
      expect(restoreButton()).toBeEnabled();
      fireEvent.change(document.querySelector('input[type=file]') as HTMLInputElement, { target: { files: [zipFile('over.zip', cap + 1)] } });
      expect(await screen.findByText(/over\.zip/)).toBeInTheDocument(); // the drop zone names the refused file; it is never chosen
      expect(screen.queryByText(/over\.zip/, { selector: 'code, .font-mono' })).toBeNull();
      expect(api.callsTo('POST', '/api/admin/restore')).toHaveLength(0);
    });

    it('needs the typed word; the confirmation says the users table (YOU) is replaced; Cancel uploads nothing', async () => {
      const { user } = setupBackup();
      await downloadButton();
      await choose(user, zipFile());
      await user.click(restoreButton());
      const dialog = await screen.findByRole('alertdialog', { name: T('scr.admin-backup.confirm.title') });
      expect(within(dialog).getByText(T('scr.admin-backup.confirm.account'))).toBeInTheDocument();
      const go = within(dialog).getByRole('button', { name: T('scr.admin-backup.confirm.action') });
      expect(go).toBeDisabled();
      await user.type(within(dialog).getByRole('textbox'), 'restore');
      expect(go).toBeDisabled();
      await user.click(within(dialog).getByRole('button', { name: T('common.cancel') }));
      await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
      expect(api.callsTo('POST', '/api/admin/restore')).toHaveLength(0);
    });

    it('success: ONE multipart request (field `backup`), an indeterminate spinner while it runs, the success state, and EVERY cached query is re-read (session, users, audit ...)', async () => {
      const { user } = setupBackup([{ method: 'POST', url: '/api/admin/restore', body: { status: 'success' }, delayMs: 500 }]);
      await downloadButton();
      await screen.findByTestId('last-backup');
      await choose(user, zipFile('mine.zip'));
      const meBefore = api.callsTo('GET', '/api/me').length;
      const auditBefore = api.callsTo('GET', '/api/admin/audit-log').length;
      await confirmRestore(user);
      expect(await screen.findByText(T('scr.admin-backup.restore.running'))).toBeInTheDocument();
      expect(screen.queryByRole('progressbar')).toBeNull();
      expect(await screen.findByText(T('scr.admin-backup.done.title'))).toBeInTheDocument();
      const calls = api.callsTo('POST', '/api/admin/restore');
      expect(calls).toHaveLength(1);
      expect((calls[0]!.body as { backup: File }).backup.name).toBe('mine.zip');
      await waitFor(() => expect(api.callsTo('GET', '/api/me').length).toBeGreaterThan(meBefore));
      await waitFor(() => expect(api.callsTo('GET', '/api/admin/audit-log').length).toBeGreaterThan(auditBefore));
      expect(screen.getByRole('button', { name: T('scr.admin-backup.done.reload') })).toBeInTheDocument();
      expect(restoreButton()).toBeDisabled(); // a new file is needed for another restore
    });

    it('400 restore_invalid: rejected, nothing changed (one verdict, no per-reason list); the file can be changed and tried again', async () => {
      const { user } = setupBackup([{ method: 'POST', url: '/api/admin/restore', status: 400, body: { error: SERVER_ERROR_TEXT, code: 'restore_invalid' } }]);
      await downloadButton();
      await choose(user, zipFile());
      await confirmRestore(user);
      const title = await screen.findByText(T('scr.admin-backup.restore.rejected'));
      expect(title.closest('[role=alert]')).toHaveTextContent(T('scr.api.err.code.restore_invalid'));
      expect(screen.queryByText(SERVER_ERROR_TEXT)).toBeNull();
      expect(screen.queryByTestId('reject-reasons')).toBeNull();
      expect(restoreButton()).toBeEnabled();
    });

    it.each([
      ['restore_no_file', 'scr.api.err.code.restore_no_file'],
      ['restore_not_zip', 'scr.api.err.code.restore_not_zip'],
    ] as const)('400 %s: also "rejected, nothing changed", with the message of its own code', async (code, key) => {
      const { user } = setupBackup([{ method: 'POST', url: '/api/admin/restore', status: 400, body: { error: SERVER_ERROR_TEXT, code } }]);
      await downloadButton();
      await choose(user, zipFile());
      await confirmRestore(user);
      const title = await screen.findByText(T('scr.admin-backup.restore.rejected'));
      expect(title.closest('[role=alert]')).toHaveTextContent(T(key));
      expect(screen.queryByText(SERVER_ERROR_TEXT)).toBeNull();
      expect(restoreButton()).toBeEnabled();
    });

    it.each(['inserted', 'promoted'] as const)('success with kept_admin %s: the result says the signed-in admin was kept', async (kept) => {
      const { user } = setupBackup([{ method: 'POST', url: '/api/admin/restore', body: { status: 'success', kept_admin: kept } }]);
      await downloadButton();
      await choose(user, zipFile());
      await confirmRestore(user);
      const title = await screen.findByText(T('scr.admin-backup.done.title'));
      expect(title.closest('[role=status]')).toHaveTextContent(T(`scr.admin-backup.done.keptAdmin.${kept}` as MessageKey));
    });

    it('success without kept_admin: no claim about the account', async () => {
      const { user } = setupBackup([{ method: 'POST', url: '/api/admin/restore', body: { status: 'success' } }]);
      await downloadButton();
      await choose(user, zipFile());
      await confirmRestore(user);
      const title = await screen.findByText(T('scr.admin-backup.done.title'));
      expect(title.closest('[role=status]')?.textContent).not.toMatch(/added back|kept as an admin/);
    });

    it('413 (Flask HTML page): refused before it ran, with the size limit and "nothing changed"', async () => {
      const { user } = setupBackup([{ method: 'POST', url: '/api/admin/restore', status: 413, body: '<html><title>413 Request Entity Too Large</title></html>' }]);
      await downloadButton();
      await choose(user, zipFile());
      await confirmRestore(user);
      const title = await screen.findByText(T('scr.admin-backup.restore.refused'));
      expect(title.closest('[role=alert]')).toHaveTextContent(T('scr.api.err.tooLarge'));
      expect(title.closest('[role=alert]')).toHaveTextContent(T('scr.admin-backup.restore.nothingChanged'));
      expect(document.body.textContent).not.toContain('413 Request Entity');
    });

    it('500 restore_failed: says to reload and check the data; NEVER claims a rollback; no second restore without a new file', async () => {
      const { user } = setupBackup([{ method: 'POST', url: '/api/admin/restore', status: 500, body: { error: SERVER_ERROR_TEXT, code: 'restore_failed' } }]);
      await downloadButton();
      await choose(user, zipFile());
      await confirmRestore(user);
      const title = await screen.findByText(T('scr.admin-backup.failed.title'));
      expect(title.closest('[role=alert]')).toHaveTextContent(T('scr.api.err.code.restore_failed'));
      expect(document.body.textContent).not.toMatch(/rolled back|rollback/i);
      expect(screen.getByRole('button', { name: T('scr.admin-backup.done.reload') })).toBeInTheDocument();
      expect(restoreButton()).toBeDisabled();
      await user.click(screen.getByRole('button', { name: T('scr.admin-backup.failed.retry') }));
      expect(screen.queryByText(T('scr.admin-backup.failed.title'))).toBeNull();
    });

    it('500 restore_partial (the data WAS restored): a warning with Reload, and the caches are re-read', async () => {
      const { user } = setupBackup([{ method: 'POST', url: '/api/admin/restore', status: 500, body: { error: SERVER_ERROR_TEXT, code: 'restore_partial' } }]);
      await downloadButton();
      await choose(user, zipFile());
      const meBefore = api.callsTo('GET', '/api/me').length;
      await confirmRestore(user);
      const title = await screen.findByText(T('scr.admin-backup.partial.title'));
      expect(title.closest('[role=alert]')).toHaveTextContent(T('scr.api.err.code.restore_partial'));
      expect(screen.queryByText(T('scr.admin-backup.failed.title'))).toBeNull();
      await waitFor(() => expect(api.callsTo('GET', '/api/me').length).toBeGreaterThan(meBefore));
    });

    it('no answer (network): the outcome is not known, so it says to check the data', async () => {
      const { user } = setupBackup([{ method: 'POST', url: '/api/admin/restore', networkError: true }]);
      await downloadButton();
      await choose(user, zipFile());
      await confirmRestore(user);
      const title = await screen.findByText(T('scr.admin-backup.unknown.title'));
      expect(title.closest('[role=alert]')).toHaveTextContent(T('scr.admin-backup.unknown.body'));
      expect(restoreButton()).toBeDisabled();
    });

    it('a 429 is "did not run, nothing changed"', async () => {
      const { user } = setupBackup([{ method: 'POST', url: '/api/admin/restore', status: 429, body: { error: 'Rate limit exceeded' } }]);
      await downloadButton();
      await choose(user, zipFile());
      await confirmRestore(user);
      const title = await screen.findByText(T('scr.admin-backup.restore.refused'));
      expect(title.closest('[role=alert]')).toHaveTextContent(T('scr.api.err.rateLimit'));
    });
  });
});

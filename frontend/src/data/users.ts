import { useMemo, useState } from 'react';
import { adaptUsers } from '../api/adapters';
import { pickByMode, useDataMode } from '../api/dataMode';
import type { SessionRole, UserLive } from '../api/domain';
import { createUser, deleteUser, listUsers, updateUser } from '../api/endpoints';
import { ApiError } from '../api/errors';
import { useApiClient, useApiMutation, useApiQuery } from '../api/queryClient';
import { invalidate, qk } from '../api/queryKeys';
import { useSession } from '../api/session';
import { USERS } from '../mocks';
import { useScreenState } from '../screens/_lib';
import { ME_ID } from '../screens/admin/_parts/users';
import { fromQuery, readyResult, type DataResult } from './result';

/**
 * USERS domain (ADMIN only; a non-admin gets a 403 -> status `error`, kind `forbidden`). `GET /api/users` returns id, email, role and created_at
 * and nothing else. Backend facts (auth.py):
 *  - the e-mail is lower-cased and trimmed by the server; it must contain "@" (400 `user_invalid_email`); a duplicate is 409 `user_exists`
 *  - a role change is `PATCH {role}`; changing YOUR OWN role to anything but admin is 400 `self_role_change`; deleting YOURSELF is 400 `self_delete`
 *  - demoting or deleting the LAST admin is 400 `last_admin` (BL-65); every failure carries a `code` (BL-63); create, delete and role change are audited (BL-64)
 *  - with OAuth off nobody is signed in: `meId` is null and the self guards never fire
 * `meId` = the id of the signed-in user in this list (matched by e-mail), the key for the screen's own "you" guard.
 */
export interface UsersActions {
  /** Create (admin). Rejects with `user_invalid_email` / `user_invalid_role` / `user_exists` (field `email` | `role`). The 201 body has no `createdAt`: the list re-reads. */
  add: (input: { email: string; role: SessionRole }) => Promise<{ id: string; email: string; role: SessionRole }>;
  setRole: (id: string, role: SessionRole) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

export type UsersData = DataResult<UserLive[]> & { meId: string | null; actions: UsersActions };

/* ------------------------------------------------------------------ mock implementation */
const mockReject = (status: number, kind: ApiError['kind'], code: string, field?: string): Promise<never> =>
  Promise.reject(new ApiError({ status, kind, message: code, code, ...(field ? { field } : {}) }));

function useMockUsers(): UsersData {
  const { state } = useScreenState();
  const [users, setUsers] = useState<UserLive[]>(() => (state === 'empty' ? [] : [...USERS]));
  const [serial, setSerial] = useState(11);
  const actions = useMemo<UsersActions>(
    () => ({
      add: ({ email, role }) => {
        const value = email.trim().toLowerCase();
        if (!value || !value.includes('@')) return mockReject(400, 'validation', 'user_invalid_email', 'email');
        if (users.some((u) => u.email.toLowerCase() === value)) return mockReject(409, 'conflict', 'user_exists', 'email');
        const id = `u-${String(serial)}`;
        setSerial((n) => n + 1);
        setUsers((prev) => [...prev, { id, email: value, role, createdAt: new Date().toISOString() }]);
        return Promise.resolve({ id, email: value, role });
      },
      setRole: (id, role) => {
        const user = users.find((u) => u.id === id);
        if (!user) return mockReject(404, 'notFound', 'not_found');
        if (id === ME_ID && role !== 'admin') return mockReject(400, 'validation', 'self_role_change');
        if (user.role === 'admin' && role !== 'admin' && users.filter((u) => u.role === 'admin').length <= 1) return mockReject(400, 'validation', 'last_admin');
        setUsers((prev) => prev.map((u) => (u.id === id ? { ...u, role } : u)));
        return Promise.resolve();
      },
      remove: (id) => {
        if (id === ME_ID) return mockReject(400, 'validation', 'self_delete');
        const target = users.find((u) => u.id === id);
        if (target?.role === 'admin' && users.filter((u) => u.role === 'admin').length <= 1) return mockReject(400, 'validation', 'last_admin');
        setUsers((prev) => prev.filter((u) => u.id !== id));
        return Promise.resolve();
      },
    }),
    [users, serial],
  );
  return { ...readyResult(users), meId: ME_ID, actions };
}

/* ------------------------------------------------------------------ live implementation */
function useLiveUsers(enabled: boolean): UsersData {
  const qc = useApiClient();
  const session = useSession();
  const query = useApiQuery({ queryKey: qk.users, queryFn: ({ signal }) => listUsers(signal), enabled });
  const raw = query.data;
  const rows = useMemo(() => (raw ? adaptUsers(raw) : undefined), [raw]);

  const addMutation = useApiMutation({ mutationFn: (input: { email: string; role: SessionRole }) => createUser({ email: input.email.trim(), role: input.role }), onSuccess: () => invalidate.userChanged(qc) });
  const roleMutation = useApiMutation({ mutationFn: ({ id, role }: { id: string; role: SessionRole }) => updateUser(id, { role }), onSuccess: () => invalidate.userChanged(qc) });
  const removeMutation = useApiMutation({ mutationFn: (id: string) => deleteUser(id), onSuccess: () => invalidate.userChanged(qc) });
  const { mutateAsync: add } = addMutation;
  const { mutateAsync: changeRole } = roleMutation;
  const { mutateAsync: remove } = removeMutation;

  const actions = useMemo<UsersActions>(
    () => ({
      add: async (input) => {
        const u = await add(input);
        return { id: String(u.id), email: u.email, role: u.role };
      },
      setRole: async (id, role) => void (await changeRole({ id, role })),
      remove: async (id) => void (await remove(id)),
    }),
    [add, changeRole, remove],
  );
  const email = session.email?.toLowerCase() ?? null;
  const meId = useMemo(() => (email && rows ? (rows.find((u) => u.email.toLowerCase() === email)?.id ?? null) : null), [email, rows]);
  return { ...fromQuery({ ...query, data: rows }), meId, actions };
}

/** The users of the system (admin). */
export function useUsers(): UsersData {
  const mode = useDataMode();
  const mock = useMockUsers();
  const live = useLiveUsers(mode === 'live');
  return pickByMode(mode, mock, live);
}

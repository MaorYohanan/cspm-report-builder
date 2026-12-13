import { useMemo, useState } from 'react';
import { adaptUsers } from '../api/adapters';
import { pickByMode, useDataMode } from '../api/dataMode';
import type { SessionRole, UserLive } from '../api/domain';
import { createUser, deleteUser, listUsers, setUserPassword, signOutUserEverywhere, updateUser } from '../api/endpoints';
import { ApiError } from '../api/errors';
import { useApiClient, useApiMutation, useApiQuery } from '../api/queryClient';
import { invalidate, qk } from '../api/queryKeys';
import { useSession } from '../api/session';
import { passwordPolicyError } from '../lib/password';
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
 * Local password sign-in: each row carries `has_password` / `must_change_password` / `locked`; an admin sets a TEMPORARY password with
 * `POST /api/users/<id>/password` (policy codes `password_too_short` | `password_too_long` | `password_is_email` | `password_contains_email`, field `newPassword`), which also unlocks.
 */
export interface UsersActions {
  /** Create (admin). Rejects with `user_invalid_email` / `user_invalid_role` / `user_exists` (field `email` | `role`). The 201 body has no `createdAt`: the list re-reads. */
  add: (input: { email: string; role: SessionRole }) => Promise<{ id: string; email: string; role: SessionRole }>;
  setRole: (id: string, role: SessionRole) => Promise<void>;
  remove: (id: string) => Promise<void>;
  /** Admin: a temporary password (min 12, max 128, not the e-mail nor containing its name part); the user must choose their own at the next sign-in. Unlocks the account. */
  setPassword: (id: string, password: string) => Promise<void>;
  /** Admin: end every session of this user (`POST /api/users/<id>/sign-out-everywhere`, audited `user.sessions_revoked`); they sign in again. 404 when the user is gone. */
  signOutEverywhere: (id: string) => Promise<void>;
}

export type UsersData = DataResult<UserLive[]> & { meId: string | null; actions: UsersActions };

/* ------------------------------------------------------------------ mock implementation */
const mockReject = (status: number, kind: ApiError['kind'], code: string, field?: string): Promise<never> =>
  Promise.reject(new ApiError({ status, kind, message: code, code, ...(field ? { field } : {}) }));

/** The mock world's password state: an admin with a password, a temporary one, a locked account, the rest Google-only. */
const MOCK_PASSWORD_STATE: Readonly<Record<string, Pick<UserLive, 'hasPassword' | 'mustChangePassword' | 'locked'>>> = {
  'u-01': { hasPassword: true, mustChangePassword: false, locked: false },
  'u-02': { hasPassword: true, mustChangePassword: true, locked: false },
  'u-03': { hasPassword: true, mustChangePassword: false, locked: true },
};
const NO_PASSWORD = { hasPassword: false, mustChangePassword: false, locked: false } as const;
const mockSeed = (): UserLive[] => USERS.map((u) => ({ ...u, ...(MOCK_PASSWORD_STATE[u.id] ?? NO_PASSWORD) }));

function useMockUsers(): UsersData {
  const { state } = useScreenState();
  const [users, setUsers] = useState<UserLive[]>(() => (state === 'empty' ? [] : mockSeed()));
  const [serial, setSerial] = useState(11);
  const actions = useMemo<UsersActions>(
    () => ({
      add: ({ email, role }) => {
        const value = email.trim().toLowerCase();
        if (!value || !value.includes('@')) return mockReject(400, 'validation', 'user_invalid_email', 'email');
        if (users.some((u) => u.email.toLowerCase() === value)) return mockReject(409, 'conflict', 'user_exists', 'email');
        const id = `u-${String(serial)}`;
        setSerial((n) => n + 1);
        setUsers((prev) => [...prev, { id, email: value, role, createdAt: new Date().toISOString(), ...NO_PASSWORD }]);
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
      setPassword: (id, password) => {
        const user = users.find((u) => u.id === id);
        if (!user) return mockReject(404, 'notFound', 'not_found');
        const problem = passwordPolicyError(password, user.email);
        if (problem) return mockReject(400, 'validation', problem, 'newPassword');
        setUsers((prev) => prev.map((u) => (u.id === id ? { ...u, hasPassword: true, mustChangePassword: true, locked: false } : u)));
        return Promise.resolve();
      },
      signOutEverywhere: (id) => (users.some((u) => u.id === id) ? Promise.resolve() : mockReject(404, 'notFound', 'not_found')),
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
  // `user.password_set` is audited: the same invalidation as the other user writes (the list re-reads the new flags).
  const passwordMutation = useApiMutation({ mutationFn: ({ id, password }: { id: string; password: string }) => setUserPassword(id, { password }), onSuccess: () => invalidate.userChanged(qc) });
  // `user.sessions_revoked` is audited: the same invalidation as the other user writes.
  const signOutMutation = useApiMutation({ mutationFn: (id: string) => signOutUserEverywhere(id), onSuccess: () => invalidate.userChanged(qc) });
  const { mutateAsync: add } = addMutation;
  const { mutateAsync: changeRole } = roleMutation;
  const { mutateAsync: remove } = removeMutation;
  const { mutateAsync: setPassword } = passwordMutation;
  const { mutateAsync: signOutEverywhere } = signOutMutation;

  const actions = useMemo<UsersActions>(
    () => ({
      add: async (input) => {
        const u = await add(input);
        return { id: String(u.id), email: u.email, role: u.role };
      },
      setRole: async (id, role) => void (await changeRole({ id, role })),
      remove: async (id) => void (await remove(id)),
      setPassword: async (id, password) => void (await setPassword({ id, password })),
      signOutEverywhere: async (id) => void (await signOutEverywhere(id)),
    }),
    [add, changeRole, remove, setPassword, signOutEverywhere],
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

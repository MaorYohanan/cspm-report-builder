import type { Role, UserRecord } from '../../../mocks';

/** The signed-in admin of the MOCK world (matches the profile menu in the shell). Live: `useUsers().meId` (null with OAuth off). */
export const ME_ID = 'u-01';

export type GuardResult = 'ok' | 'self' | 'lastAdmin';

/**
 * What the server refuses (auth.py): you cannot change your own role or delete your own user (`self`), and nobody can demote or delete the LAST admin
 * (`lastAdmin`, BL-65: only when it would leave zero admins). The list already carries every role, so the screen can explain the case before the click;
 * the server stays the judge (a stale list is answered with `last_admin`).
 */
export function guardUserChange(users: readonly Pick<UserRecord, 'id' | 'role'>[], meId: string | null, userId: string, next: Role | 'delete'): GuardResult {
  const user = users.find((x) => x.id === userId);
  if (!user) return 'ok';
  if (meId !== null && userId === meId && (next === 'delete' || next !== user.role)) return 'self';
  const leavesAdmin = user.role === 'admin' && (next === 'delete' || next !== 'admin');
  return leavesAdmin && users.filter((x) => x.role === 'admin').length <= 1 ? 'lastAdmin' : 'ok';
}

export type EmailProblem = 'empty' | 'invalid' | 'duplicate';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function emailProblem(users: readonly Pick<UserRecord, 'email'>[], value: string): EmailProblem | null {
  const v = value.trim().toLowerCase();
  if (!v) return 'empty';
  if (!EMAIL.test(v)) return 'invalid';
  if (users.some((u) => u.email.toLowerCase() === v)) return 'duplicate';
  return null;
}

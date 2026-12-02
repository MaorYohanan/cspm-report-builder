import type { Role, UserRecord } from '../../../mocks';

/** The signed-in admin of the MOCK world (matches the profile menu in the shell). Live: `useUsers().meId` (null with OAuth off). */
export const ME_ID = 'u-01';

export type GuardResult = 'ok' | 'self';

/**
 * The only protection the server has (auth.py lines 175 and 195): you cannot change your own role or delete your own user.
 * There is NO last-admin check on the server, so none is mocked here (an admin may demote another admin).
 */
export function guardUserChange(users: readonly Pick<UserRecord, 'id' | 'role'>[], meId: string | null, userId: string, next: Role | 'delete'): GuardResult {
  const user = users.find((x) => x.id === userId);
  if (!user || meId === null) return 'ok';
  return userId === meId && (next === 'delete' || next !== user.role) ? 'self' : 'ok';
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

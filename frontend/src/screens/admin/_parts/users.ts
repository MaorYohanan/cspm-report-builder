import type { Role, UserRecord } from '../../../mocks';

/** The signed-in admin of the mock world (matches the profile menu in the shell). */
export const ME_ID = 'u-01';

export type GuardResult = 'ok' | 'self' | 'lastAdmin';

/**
 * Which changes are never allowed: touching your own role or account (you could lock yourself out), and removing or
 * demoting the last remaining admin (nobody could administer the system afterwards). The server enforces the same rules.
 */
export function guardUserChange(users: readonly UserRecord[], meId: string, userId: string, next: Role | 'delete'): GuardResult {
  const user = users.find((u) => u.id === userId);
  if (!user) return 'ok';
  if (userId === meId && (next === 'delete' || next !== user.role)) return 'self';
  const admins = users.filter((u) => u.role === 'admin').length;
  if (user.role === 'admin' && admins <= 1 && (next === 'delete' || next !== 'admin')) return 'lastAdmin';
  return 'ok';
}

export type EmailProblem = 'empty' | 'invalid' | 'duplicate';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function emailProblem(users: readonly UserRecord[], value: string): EmailProblem | null {
  const v = value.trim().toLowerCase();
  if (!v) return 'empty';
  if (!EMAIL.test(v)) return 'invalid';
  if (users.some((u) => u.email.toLowerCase() === v)) return 'duplicate';
  return null;
}

/** Display name for a user that has not signed in yet: the local part of the address, words capitalised. */
export function nameFromEmail(email: string): string {
  const local = email.split('@')[0] ?? email;
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

/**
 * The local password policy of the server (backend/services/password_service.py `policy_error`), mirrored for the client-side checks
 * of the password dialogs and for the mock data hooks. The server stays the judge: its codes are mapped to the same messages, and the
 * minimum it reports in a 400 (`min_length`) wins over this constant (`minLengthOf`).
 */
export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

export type PasswordPolicyCode = 'password_too_short' | 'password_too_long' | 'password_is_email' | 'password_contains_email';

/** Python's `len()` counts code points, not UTF-16 units: an emoji is one character on the server. */
const length = (value: string): number => [...value].length;

/**
 * `null` = acceptable. Same order as the server: too short, too long, equal to the e-mail (trimmed, case-insensitive), contains the
 * name part of the e-mail (before the "@", case-insensitive).
 */
export function passwordPolicyError(password: string, email?: string | null, minLength: number = PASSWORD_MIN_LENGTH): PasswordPolicyCode | null {
  if (length(password) < minLength) return 'password_too_short';
  if (length(password) > PASSWORD_MAX_LENGTH) return 'password_too_long';
  const mail = email?.trim().toLowerCase() ?? '';
  if (!mail) return null;
  const pw = password.trim().toLowerCase();
  if (pw === mail) return 'password_is_email';
  const name = mail.split('@')[0] ?? '';
  // same rule as the server (password_service.policy_error): only a name part of 4+ characters counts
  if (name.length >= 4 && pw.includes(name)) return 'password_contains_email';
  return null;
}

/** The minimum length the server reported in a 400 body (`min_length`), else the client constant. */
export function minLengthOf(body: unknown): number {
  const value = typeof body === 'object' && body !== null ? (body as { min_length?: unknown }).min_length : undefined;
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : PASSWORD_MIN_LENGTH;
}

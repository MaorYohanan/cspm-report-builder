/**
 * Reasons of `/auth/error?reason=` (backend/routes/auth.py `error()`): each has its own copy. A missing or unrecognised reason
 * is `unknown`. `forbidden` is the only one that is not a sign-in failure (the user is signed in but may not open the page), so
 * it offers "back to the app" and no Google retry.
 */
export const AUTH_REASONS = ['domain', 'unauthorized', 'forbidden', 'invalid', 'unknown'] as const;
export type AuthReason = (typeof AUTH_REASONS)[number];

export function parseAuthReason(value: string | null): AuthReason {
  return (AUTH_REASONS as readonly string[]).includes(value ?? '') ? (value as AuthReason) : 'unknown';
}

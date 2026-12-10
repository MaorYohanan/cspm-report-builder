# Local password sign-in (2026-12-10)

Why: Google sign-in cannot be tested locally (no client ID) and the user wants real local accounts.

## Decisions (user, 2026-12-10)
- P1 Always on: sign-in is required everywhere (no more "open app" when Google is not configured). Google stays optional beside it (both on = Google button + password form).
- P2 First admin via command line: `docker exec -it cspm-report-builder python scripts/set_password.py <email>` (asks twice, never in .env/logs; creates the user as admin when the users table is empty).
- P3 Admin sets a temporary password in Admin > Users; the user must choose their own at first sign-in. Everyone can change their password from the profile menu.

## Adopted defaults (lead)
- D1 Escape hatch `AUTH_DISABLED=1` = the old open mode, ONLY for the test suite / local check scripts (`dev:live`, check-*.mjs, fake servers). Refused at start-up when `DATABASE_URL` is set.
- D2 DB: `users` + `password_hash` (nullable), `must_change_password` (bool, default false), `failed_logins` (int, default 0), `locked_until` (datetime, nullable). `ALTER TABLE ADD COLUMN` in the existing start-up list (no table rebuild); backup first.
- D3 Hashing: `werkzeug.security` (scrypt). Policy: 10-128 characters (user decision 2026-12-10, after a brief raise to 12), not the email, not containing the email name part. Generic failure message (no account enumeration), dummy hash check for unknown emails.
- D4 Lockout: 5 failed tries -> account locked 15 min (atomic SQL counter; wrong CURRENT passwords on change-password count too). Per-IP throttle (20 failures / 15 min) is advisory: it never refuses a correct password, it only stops audit rows for a flooding address. Admin "set password" clears the lock.
- D5 Forced change: after a temporary password the session holds only a pending user id (not signed in) until the new password is set on `/auth/change-password`.
- D6 CSRF token on the sign-in and change-password forms; `session.clear()` before signing in (no fixation).
- D7 Audit: login success / failure / lockout, password set by admin, password changed.
- D8 `/api/me`: `oauth_enabled` keeps meaning "sign-in is on" (frontend compatibility) + `auth: {google, password}` + `must_change_password`/`has_password`; `/api/users` gains `has_password`, `locked`.

## Work
1. Backend: model + migration, auth_service (auth_enabled, password helpers, lockout), routes (`POST /auth/password-login`, `GET/POST /auth/change-password`, `POST /api/me/password`, `POST /api/users/<id>/password` admin), app.py gate + SameSite + prod guard, `scripts/set_password.py`.
2. Templates: sign-in form on `login.html`, new `change_password.html` (same style).
3. Frontend: Admin > Users "Set temporary password" dialog + badges; profile menu "Change password" dialog; api types.
4. Test plumbing: conftest sets `AUTH_DISABLED=1`; tests that check enforcement switch it on; scripts that start Flask set it.
5. Tests + browser check + code-reviewer + security-reviewer; docs (PRODUCTION_DEPLOY env vars, architecture).

## Security review (2026-12-10, security-reviewer: PASS WITH NOTES) — fixed
- H1 pending-change replay: the pending state is bound to the temporary hash (HMAC fingerprint), needs `must_change_password`, expires after 10 min.
- H2 IP throttle: advisory (see D4) + bounded dict sweep. NOT changed: `client_ip` takes the first X-Forwarded-For entry with TRUSTED_PROXY (shared with the rate limiter + audit, pre-existing; PRODUCTION_DEPLOY says the proxy must overwrite the header).
- M3 atomic failure counter; M4 current-password checks share the lock (423 `account_locked` on the API); M5 APP_TOKEN may not set passwords (403 `session_required`); M6 sessions carry a password fingerprint (`pwfp`): a change / admin reset ends every other session (sessions from before the feature have no key and expire normally); M7 `python app.py` binds 127.0.0.1 when AUTH_DISABLED.
- L8 non-email text in the email field is audited as `<not-an-email>`; L9 byte-safe compare_digest (also the older bearer checks); L10 email-name rule (min length back to 10 by user decision), length cap before hashing, dummy hash at import, malformed hash = failure; L13 setup hint only without DATABASE_URL; L17 CLI refuses to run without a TTY.
- Open (for the user to decide): NIST 15-char minimum / breached-password blocklist, stronger scrypt parameters, temporary-password expiry (e.g. 72 h), re-auth before a Google-only account adds a password, HSTS + `form-action 'self'`, failure-counter decay.

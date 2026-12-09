# Phase 9: optional restyles (each part only with the user's explicit approval)

Parts: (1) login + access-denied pages; (2) interactive HTML export; (3) PDF refresh (PDF rules apply: `qa` before/after, flag-gated, own commit, one-revert).
Status: part 1 in progress (2026-12-09); parts 2 and 3 not approved yet.

## Part 1: login and access-denied pages

### Findings
- `templates/login.html` was never rendered: `/auth/login` redirected straight to Google, so sign-out immediately bounced back into Google.
- `templates/auth_error.html` is the only page users saw (`/auth/error?reason=domain|unauthorized|forbidden|invalid|unknown`).
- Design target = the approved Phase 2 mocks `frontend/src/screens/auth/Login.tsx` and `_parts/AccessDeniedCard.tsx` (centred card on the canvas, brand row, Heebo, tokens, lock in a danger-tint circle).

### Decisions (user, 2026-12-09)
- D1 Show the sign-in page: `/auth/login` renders `login.html` (OAuth on, no session); a signed-in user is redirected to `/`; with OAuth off it still redirects to `/`. New `/auth/google` starts the OAuth redirect (callback URL unchanged, so no Google console change).
- D2 Pages follow the theme the user saved in the app (`localStorage.cspm2_theme`: light/soft/dark/auto + legacy studio/calm/command), resolved by `static/js/auth-theme.js` (external: CSP `script-src 'self'`). No saved choice or JS off = light.

### Approach (adopted)
- Keep server-rendered Jinja (pages load before any session; no dependency on the React bundle).
- `static/css/auth.css` rewritten with a token subset copied from `frontend/src/styles/tokens/themes/*.css` for the three themes.
- Heebo woff2 (Hebrew + Latin) copied to `static/fonts/` (OFL), `font-src 'self'`.
- Hebrew only (backend messages are Hebrew); RTL.
- Error page: retry for sign-in failures goes to `/auth/login`; `forbidden` keeps "back to the app".

### Checks
- New `tests/test_auth_pages.py` (login page shown / redirects, `/auth/google` redirects to Google, error reasons + buttons, CSS/JS/fonts served unauthenticated).
- Real browser (Edge): both pages x 3 themes, RTL, contrast, no console/CSP errors; screenshots.
- `code-reviewer` on the diff.

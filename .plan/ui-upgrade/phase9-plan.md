# Phase 9: optional restyles (each part only with the user's explicit approval)

Parts: (1) login + access-denied pages; (2) interactive HTML export; (3) PDF refresh (PDF rules apply: `qa` before/after, flag-gated, own commit, one-revert).
Status: part 1 built, commit ef63271, awaiting the user review (2026-12-09); parts 2 and 3 not approved yet.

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

## Part 2: interactive HTML export (approved 2026-12-10)

File: `templates/interactive_export_template.html` (rendered by `POST /api/export/html`, `backend/routes/reports.py`); customer-facing, opened offline (file://), so fully self-contained.

### Decisions (user, 2026-12-10)
- E1 Look = the PDF brand: navy `#0b3c5d` + the PDF's severity colours, so the PDF and the HTML read as one deliverable; modern layout/type/cards/controls.
- E2 Heebo embedded as base64 `@font-face` (Hebrew + Latin, ~55 KB per file), injected by the route from `static/fonts/` (one source of truth).
- E3 Extras: severity summary tiles (click = filter by that severity, synced with the select), expand/collapse all, dark mode via `prefers-color-scheme`. Not chosen: print styles.
- Small in-scope fix: card headers become real buttons (`aria-expanded`, keyboard Enter/Space), today they are click-only divs.

### Constraints
- Keep ids/classes/behaviour pinned by `tests/test_bl43_html_export_filter_sort.py` and `check-phase7-live.mjs` S5 (search, severity select, show-excepted, sort, category chips, result count, empty state, 6 default cards).
- Data contract unchanged (`report_data|tojson`, same meta fields); escaping unchanged (textContent only).
- One revertable commit; PDF template/service untouched.

### Checks
- Python: route test that the font is embedded and the file has no external URL; bl43 browser test; phase7 S5 if runnable.
- Edge: light + dark, he RTL, 360/1280, keyboard, contrast, screenshots in `.plan/ui-upgrade/phase9/`.

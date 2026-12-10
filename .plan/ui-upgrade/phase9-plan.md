# Phase 9: optional restyles (each part only with the user's explicit approval)

Parts: (1) login + access-denied pages; (2) interactive HTML export; (3) PDF refresh (PDF rules apply: `qa` before/after, flag-gated, own commit, one-revert).
Status: part 1 (ef63271, 69e8f85) and part 2 (eca5119) done and confirmed; part 3 (PDF) explored and NOT adopted by user decision (PDF unchanged).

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

## Part 3: PDF refresh (approved 2026-12-10, direction pending)

Render path: `buildReportHtml` (frontend/src/lib/report/html/build.ts, inline <style> = the whole look, golden-tested byte for byte with all flags OFF) -> POST /api/render-pdf -> `pdf_service.py` (Playwright, navy header/footer templates, card splitter).

### Rules (project + user)
- `qa` agent before (baseline: `.plan/ui-upgrade/phase9/pdf-baseline/`) and after.
- Flag-gated: a new `PdfFixes` flag (e.g. `refresh`), default OFF = legacy output byte for byte (the golden tests keep proving it); the app turns it on via `ALL_PDF_FIXES` only after the user approves the look.
- Any pdf_service change additive and behind the same switch (passed in the render request), own commit, revertable in one `git revert`.
- Colours / base design: the user decides (CLAUDE.md). Prove every print CSS rule is live (getComputedStyle) before relying on it.
- Content and pagination logic unchanged unless the user asks; the after-check compares text per page with the flag ON vs OFF.

### Baseline (qa, 2026-12-10)
`.plan/ui-upgrade/phase9/pdf-baseline/`: 5 cases (rich-he 69 p, rich-he-sevsort 69 p, minimal-he 14 p, english-en 14 p, version-he 13 p), page PNGs, `baseline.json` (per page text/heading/rect geometry), `tools/render_baseline.py` (re-render for the after check). `check-phase7-pdf.py` 22/22 equal (legacy, no flags).

### Decisions (user, 2026-12-10)
- F1 Pagination unchanged: one finding per page (an earlier flow attempt went badly). Page margins (30 mm / 20 mm) and the card splitter constants unchanged.
- F2 Look: navy brand modernised (#0b3c5d family + the PDF severity hues, as in the interactive HTML export).
- F3 Font: Heebo, embedded (base64 @font-face in the HTML; the header/footer templates too, proven live).
- F4 Fixes (same switch): contents page (chapter order with Golden 5 on, no near-empty spill page, findings grouped by category), long titles & tables (wrap inside the margin, recommendations table never overflows), consistent severity badges everywhere with Hebrew labels in Hebrew reports, English reports (Golden 5 title/labels in English, heading bar on the left).

### Design (lead)
- Switch: `PdfFixes.refresh` (OFF = legacy bytes; goldens unchanged). ON appends an override `<style>` AFTER the legacy one + flag-gated markup changes for F4. `meta.pdfStyle = 'refresh'` in the render request selects the refreshed header/footer in pdf_service (additive; absent = today's templates).
- Tokens: navy #0b3c5d, navy-2 #15559b (replaces the bright #1d4ed8 bars), ink #111827, muted #4b5563, hairline #e2e8f0, tint #f5f8fb; severity bars = PDF hues; badges = tint + dark same-hue text (HTML export light tokens), critical solid #b91c1c/white.
- Type (Heebo): body 10 pt / 1.55; h1 22 pt 800; h2 15 pt 700; h3 12 pt 700; labels 8.5 pt 700 navy-2; header/footer 8 pt.
- Cover: navy title block, tagline, cover image framed and height-capped, meta as a 2-column label/value grid (RTL), IDs wrap only between IDs, cover note as a quiet box.
- Cards (still one per page): white card, 4 px severity start edge, header (badge, title, id), section labels navy-2, technical/policies as flat tint panels (no nested boxes), tighter list spacing.
- Tables: solid navy header, zebra #f8fafc, hairline borders, `table-layout: fixed` + wrapping on long cells.
- Version PDF (watermark, regression chapter) gets the same layer.
- ALL_PDF_FIXES gets `refresh: true` only after the user approves the look (until then a preview path only).

### Status
- 2026-12-10: baseline done; decisions taken; build delegated (designer), then qa after-check.

### Outcome (2026-12-10): NOT adopted — user decision
The user reviewed the refreshed previews and decided: "I prefer the way it looks now. Don't change the PDF." The refresh code was removed from the working tree (never committed). Archived for reference only: `.plan/ui-upgrade/phase9/pdf-refresh/archived-code/` (`refresh-tracked.patch` + `refresh.ts`, `refresh.test.ts`, `test_pdf_style_refresh.py`), previews in `.plan/ui-upgrade/phase9/pdf-refresh/`, baseline in `.plan/ui-upgrade/phase9/pdf-baseline/`.
Lessons kept for any future PDF font work: (1) Chromium embeds a variable font as Type3; (2) with split Hebrew/Latin @font-face files the SPACE must come from the Hebrew face, otherwise the PDF text layer is written in visual word order and Hebrew phrase search/copy break; (3) header/footer templates only pick a web font up from the page's font cache (register it on the page).
Known legacy PDF issues seen in the baseline (NOT fixed, PDF unchanged by decision): contents order 1,3,2 with Golden 5; contents spill page; long unbreakable titles overflow; treatment table clips its last columns on long rows; English badges in Hebrew tables; Golden 5 labels Hebrew in English reports.

# Phase 8 plan: Cutover and cleanup (written 2026-12-06)

Baseline tag `ui-p8-baseline` (= Phase 7 approved, tag `ui-p7-approved`). Branch `feature/ui-upgrade`, everything LOCAL, nothing pushed.
User instruction 2026-12-06: "move forward to Phase 8; if you get stuck, think and do what you recommend". Every open decision below is therefore ADOPTED as recommended and can be reversed by the user.

## Findings from the research (these shape the plan)
1. **The new UI still needs part of `static/js/src/`.** `frontend/vite.config.ts` aliases `@legacy` to `static/js/src` and the new UI imports ~15 pure modules from it unchanged (template-fill, pod-namespace, resource-cap, priority-defaults, builtin-exclude, report-technical, linkify, export-sanitize, wiz-reference, vpc-fill, secret-fill, regression-utils, new-findings, config-fill, apply-templates) and reads `export.js` / `findings.js` as raw text in parity tests. The Dockerfile copies `static/js/src/` into the Node stage for the same reason. Python parity tests (`test_pod_namespace`, `test_wiz_reference_parity`, ...) also run these modules in Node.
2. **The user's Docker app bind-mounts the working tree live** (`docker-compose.yml`: `./index.html`, `./static`, `./templates`, `./app.py`, `./backend`). Deleting `index.html` while the compose file still mounts it makes Docker create a DIRECTORY with that name on the next start. Also the new UI exists only in a rebuilt image (stage 0 builds `frontend/dist`; nothing mounts it). So: compose mounts are edited in the same commit as the deletion, and the cutover redirect is guarded (it only redirects when `frontend/dist/index.html` exists).
3. **Auth already works for the SPA**: `enforce_auth` gates `/app/*`, the SPA sends 401 to `/auth/login`, `/api/me` drives roles. `templates/login.html` and `templates/auth_error.html` (+ `static/css/auth.css`, `static/favicon.svg`) are NOT legacy-UI files: they stay until the optional Phase 9 restyle.
4. Prefs: new keys `cspm2_*`; legacy keys (`cspm_theme`, `ui-lang`, `cspm_report_autosave`, `cspm_report_defaults`, `products-view-mode`, `export-pdf-lang`, ...) are read-compatible in `lib/prefs.ts` and `lib/report/*`. Phase 8 verifies this against a seeded legacy localStorage rather than adding code.

## Decisions (adopted as recommended)
| # | Decision | Why |
|---|---|---|
| E1 | The SPA stays served at `/app/`; `/` becomes a 302 to `/app/` (only when the build exists, else the legacy page while it still exists, else a clear 503 JSON). `/admin` becomes a redirect to `/app/admin/users`. | Moving the Vite base to `/` touches every asset path and the router basename for no user gain; the redirect keeps old bookmarks and OAuth callbacks (`redirect("/")`) working. |
| E2 | Pure modules STAY at `static/js/src/` (no move, no rename). Only the non-pure legacy UI files are deleted. A later task may relocate them under `frontend/`. | Zero churn for `@legacy`, the Dockerfile and the Python parity tests; trivially revertable. |
| E3 | Legacy deletion is its own commit, separate from (a) the redirect + docs commit and (b) the dead-backend-route commit. Tag `ui-p8-pre-delete` before it. | CLAUDE.md / plan: one revert restores the legacy UI. |
| E4 | Dead backend routes removed (plan section C): `POST /api/upload-html`, `GET /api/wizi/projects`, `POST /api/wizi/bulk-fetch`, `END_OF_LIFE_QUERY` alias, each with its tests. Not touched: G11 diagnostics routes, anything the new UI calls. | Approved 2026-11-29. Verified against `frontend/src/api` before removal. |
| E5 | Legacy browser tests that drive `index.html` are deleted with it, but only after each behaviour has a counterpart in `frontend/` (vitest or `check-phase*-live.mjs`); behaviours with no counterpart get one first. Pure-module parity tests stay. | No silent loss of coverage. |
| E6 | Tag `ui-p8-done` when built and verified; **`ui-upgrade-v1` only after the user signs off** (exit gate of the master plan). | Master plan section 7. |
| E7 | PDF generator, `report_template.html`, `interactive_export_template.html`, `pdf_service.py`: untouched. | Standing rule. |

## Packages (order matters; destructive steps last)
- **P8-0 Preparation:** status line (done), baseline tag (done), this plan.
- **P8-1 Cutover (additive, reversible):** `app.py` `/` redirect with guard, `/admin` redirect; tests in `tests/test_spa_serving.py`; AuthErrors link fine through `/`.
- **P8-2 Verification of the live app (no code unless a bug shows):** typecheck, lint, vitest, build, `check-phase7-live.mjs`, an all-screens he/en x 3 themes sweep (axe, overflow, keyboard focus), perf budget (3,000-row Findings), legacy-prefs migration check with a seeded localStorage. Small in-scope fixes allowed (CLAUDE.md small-fix autonomy).
- **P8-3 Coverage map:** list every legacy browser test and its counterpart; add missing counterparts.
- **P8-4 Dead backend routes (own commit).**
- **P8-5 Legacy UI deletion (own commit, tag `ui-p8-pre-delete` first):** `index.html`, `static/js/src/*` except the pure modules, `static/css/src`, `static/css/builder.css`, `build_css.py`, `templates/admin.html`, `/admin` page route body, legacy browser tests, `docker-compose.yml` mounts, `scripts/run_tests.py` UI prefixes.
- **P8-6 Docs:** `CLAUDE.md` conventions, `docs/architecture.md`, `docs/INDEX.md`, `PRODUCTION_DEPLOY.md`, `CONTEXT.md` stale lines, `TESTING.md`, handoff, roadmap status, MEMORY.md pointers.
- **P8-7 Final run and report:** full Python tier, vitest, build, live checks against the post-deletion tree, `qa` agent, tag `ui-p8-done`, summary to the user with what was NOT verified (Docker image build, real Wiz/Gemini).

## Not verifiable here (will be stated in the final report)
Docker image build (daemon not running), real Wiz and Gemini, real 20 MB cap, a visual PDF look.

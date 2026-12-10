# UI Upgrade: handoff (REFRESHED 2026-12-10: read this block first)

## STATE (2026-12-10): UI upgrade DONE and signed off, pushed, NOT merged
- Phases 0-9 signed off by the user; tag `ui-upgrade-v1`. `feature/ui-upgrade` PUSHED to origin (the user's fork) with that tag; `main` untouched. Merge to main only when the user says so (merge = local; push only on an explicit "push").
- Phase 9: part 1 sign-in/access-denied restyle + Google account picker; part 2 interactive HTML export restyle; part 3 PDF refresh built, reviewed and REJECTED by the user (PDF unchanged; see `phase9-plan.md`, memory feedback-keep-current-pdf-look).
- Extra (2026-12-10): local password sign-in, always required (`.plan/local-password-login.md`); first admin via `scripts/set_password.py`; user confirmed it works in Docker.
- Open: the unrelated real-data replay test `test_replay_govextra_draft_is_fully_covered` fails on the user's current DB (CSPM-002 not covered by a smart template); the `ck_memory_source definition not recognised` start-up warning on the user's DB (not investigated).

# (history) UI Upgrade: handoff 2026-12-06 after Phase 8

## NEXT SESSION (written 2026-12-09): start Phase 9
State: every item of the 2026-12-07 user rounds is done and confirmed working by the user in Docker (items a-m incl. h = versions per environment; products table column shift; "new check" subscription + environment dialog; Exception-tab date crash; EAPM Role/Policy line incl. GCP wording "assigned the `X` role"; supply chain bulk import fixed + limited to the subscription; popups above dialogs/drawers). All committed locally on `feature/ui-upgrade`, NEVER pushed (push only on an explicit "push").
Phase 9 = optional, each part only with the user's explicit approval: (1) login / access-denied restyle (`templates/login.html`, `templates/auth_error.html`, `static/css/auth.css`); (2) interactive HTML export restyle; (3) PDF refresh (PDF rules: `qa` agent before and after, flag-gated, own commit, one-revert). Start by asking the user which part first and write `.plan/ui-upgrade/phase9-plan.md`.
Still owed by the user: explicit Phase 8 sign-off, then tag `ui-upgrade-v1` (not tagged yet).
Environment notes: the user's Ubuntu WSL had a second, native Docker engine running an old app copy on 8080 (wslrelay won `localhost:8080`); it was stopped 2026-12-08, user advised to `systemctl disable` it. `docker buildx build` alone does not inject env vars: run with `--env-file .env` (compose does it).
Known limits: SSC is fetched tenant-wide (~1 min) then narrowed; EAPM role is parsed from the description; overview/pipeline status is per product, not per environment.

## Where we are (2026-12-06, end of Phase 8)
Phases 0-7 are done and approved by the user. **Phase 8 (cutover and cleanup) is built and verified, awaiting the user's sign-off** (plan and decisions E1-E7: `.plan/ui-upgrade/phase8-plan.md`; baseline tag `ui-p8-baseline`, last tree with the old UI = tag `ui-p8-pre-delete`, done tag `ui-p8-done`). Everything is committed LOCALLY on `feature/ui-upgrade`; never pushed, `main` untouched (push only on an explicit "push"). The tag `ui-upgrade-v1` is set only after the user signs off.
- The React UI is now THE UI: `/` redirects to `/app/`, `/admin` to `/app/admin/users`. The old vanilla UI (`index.html`, `static/css/src`, `builder.css`, `build_css.py`, `templates/admin.html`, the UI modules of `static/js/src`) is deleted in ONE revertable commit; `static/js/src/` keeps only the pure modules (+ `state.js`/`memory-match.js` for Python tests). `docker-compose.yml` no longer mounts `./index.html`.
- Dead backend routes removed in their own commit (`/api/upload-html`, `/api/wizi/projects`, `/api/wizi/bulk-fetch`, `END_OF_LIFE_QUERY`).
- Verification: `node frontend/scripts/check-phase8-cutover.mjs` (entry points, legacy-prefs migration, 126-combination screen sweep, entry budget 500 KB gzip, no legacy file loaded); `check-phase7-live.mjs` re-run on the post-deletion tree; vitest, typecheck, lint, build; full Python suite.
- The user ran `docker compose up --build` (2026-12-07) and is checking the Docker build; Phase 8 sign-off is still pending, and `ui-upgrade-v1` is NOT tagged. One open issue from that check: see OPEN ISSUE below.

## RESOLVED 2026-12-07 (was the OPEN ISSUE): bulk import failed on `softwareSupplyChainFindings`
ROOT CAUSE (probed against the live Wiz API): on SSC, `resource.subscription.id` holds the account's EXTERNAL id, and selecting `subscription.name` / `externalId` / `cloudProvider` makes Wiz answer "oops! an internal error" for the whole query (also broke the single query). FIX: the query selects only `subscription { externalId: id }`; `build_bulk_filter` sends severity CRITICAL+HIGH and status OPEN+IN_PROGRESS as `{equals}` wrappers (introspected; 45.6k -> 25.5k tenant-wide); `SoftwareSupplyChainFindingFilters` has NO subscription field (full field list introspected), so `narrow_ssc_to_subscription` (wiz_service.py) narrows by external id and stamps the name, in bulk-fetch-single, the single query and the pipeline (which until then put the tenant's SSC into every subscription). Client-side `narrowToSubscription` stays as second guard and also matches the external id. Live check: 25,501 nodes in 59 s, one subscription -> exactly its 801. Remaining cost: SSC is still fetched tenant-wide (~1 min) per bulk run / per pipeline subscription.
Historical notes of the investigation:
Wiz answers `oops! an internal error has occurred` (request ids c6ab5e37-..., 1897013c-..., 0208d46f-...). Facts established:
- Not a Phase 8 regression: the SSC query/filter were not touched. SSC is NEW in the bulk stage list (the old bulk had 11 types without it; G5 added it).
- SSC has NEVER had a Wiz-side subscription filter (always an empty filter since commit 100d7c8; dc928c5 only removed severity/status that Wiz rejects with 400). The subscription limit is applied CLIENT-side after the fetch (`frontend/src/screens/report/_parts-import/scope.ts`, decision D3), so Wiz is asked for the whole tenant.
- Done and committed: `fetch_all_findings_paginated` retries a page 3x with half the page size on Wiz's internal error (did NOT fix it: not a page-size problem); `bulk-fetch-single` now answers a Wiz GraphQL error as 502 `Wiz error (<type>): ... request id ...` instead of a generic 500; `scripts/probe_ssc.py` (read-only, prints no finding data).
- USER DECISIONS: the bulk import MUST keep ALL query types including supply chain (do not drop it from the list); the result MUST be limited to the chosen subscription (user does not accept a tenant-wide import). Do not guess a filter field name (an unknown field = Wiz 400, the bug the audit fixed).
- NEXT: the user runs `docker exec -i -e PROBE_SUB="<subscription>" cspm-report-builder python - < scripts/probe_ssc.py` (restart the container first; `backend/` is bind-mounted) and pastes the table. PART 1 = real fields of `SoftwareSupplyChainFindingFilters`; PART 2 = which part of the query Wiz fails on; PART 3 = every subscription-like field tried with the subscription. Then: (a) if a field limits to the subscription, add it to `build_bulk_filter` in `backend/services/wiz_service.py` (shared by bulk + pipeline + tests in `tests/test_bulk_filter.py`, which currently asserts an EMPTY SSC filter) and keep the client-side narrowing as a second guard; (b) if only some query fields fail, drop/replace those in `SOFTWARE_SUPPLY_CHAIN_QUERY` (`backend/graphql/queries.py`; mind the pipeline mapper in `backend/routes/pipeline.py` and `frontend/src/lib/wiz`); (c) if even the count fails, the service account/tenant cannot read SSC (Wiz-side permission): keep the clear 502 message, show it as a failed type, tell the user.

## What is left
1. The user's sign-off on Phase 8, then tag `ui-upgrade-v1`.
2. Phase 9 optional (login restyle, interactive HTML export restyle, PDF refresh), each only with explicit approval.
3. Never exercised by a test: real Gemini, real Wiz, the Docker image build, a visual PDF check, the real 20 MB cap with real images.
4. Backlog: BL-57 memory source version, BL-58..62 backend wishes, BL-67 wider content area, BL-68 PDF builder quirks, BL-69 recent exports per product, BL-70 backend wishes. Residual risks of the deletion: see the end of `phase8-plan.md`.
5. Windows gotchas: uppercase drive letter before vitest; pytest needs `-- --basetemp=<writable dir>` via `scripts/run_tests.py`; never `git stash` around background commands.

---

# UI Upgrade: handoff for the next session (written 2026-12-01)

Read this first, then `.plan/ui-upgrade.md` (master plan), `memory/roadmap-status.md` (bottom sections), `.plan/ui-upgrade/phase2/REVIEW.md`, `.plan/ui-upgrade/navigation-map.md`, `.plan/ui-upgrade/report-flow.md`.

## State in one paragraph
Phases 0 (spike only), 1 (design direction, tokens, themes, component kit) and 2 (23 interactive screen mocks over fixtures, plus 3 review rounds: themes Light/Soft/Dark, cleaner Findings toolbar, real navigation, row states, memory bulk actions, Details centring, report-step flow with shared header + persistent report card, scroll-containment fix) are DONE and user-approved ("looks great"). The new UI lives in `frontend/` (Vite 8, React 19, TS strict, Tailwind v4 over semantic tokens, Radix, TanStack, zustand, Vitest). It runs on mock data only: nothing is wired to the Flask backend yet and the live app (index.html, static/, backend/, templates/, DB) has NOT been touched.

## How to run / verify
    cd frontend && npm run dev            # http://127.0.0.1:5173/_screens (index of all 23 screens)
    npm run typecheck && npm run lint && npm test     # last full run: 814 tests, 42 files, all green; npm run build OK
    node scripts/check-doc-overflow.mjs 5173           # no screen may make the document scrollable
URL params on any `/mock/...` screen: `?state=default|empty|loading|error|readonly`, `?role=admin|editor|viewer`. Theme/language/density: profile menu in the sidebar.
Windows gotchas: ALWAYS `cd "C:/..."` with an UPPERCASE drive letter before vitest (lowercase breaks it); never start background dev servers you cannot stop (Bash/agents get "Access denied" killing them): use one foreground dev server, or let a script own the process.

## Decisions already made (do not reopen without the user)
React + TS + Vite (spike GO); flat 6-item sidebar IA (Overview, Current report, Products, Governance, Library, Admin) with section tabs; Heebo + JetBrains Mono self-hosted; three token-only themes `light` / `soft` / `dark` (legacy ids studio/calm/command are aliased in `src/lib/prefs.ts`); report steps = slim tab strip + sticky Back/Next bar + step menu in the breadcrumb + shared StepHeader + persistent Report card rail; backend stays Flask (API unchanged); strangler migration served at `/app/`; PDF builder `buildReportHtml` is extracted unchanged (golden-tested) and PDF/interactive-HTML restyle needs explicit approval; gap items G1-G10 included, G11 left internal, G12-G14 deferred; memory source version is backlog item BL-57 (needs a DB migration, user approval first).

## Open items / decisions the user still owes
1. Git state (2026-12-01): the work is committed LOCALLY on branch `feature/ui-upgrade` (commit 51bfd94, 524 files: `frontend/` source + `.plan/ui-upgrade*` docs; author yohanan200@gmail.com), NEVER pushed (no upstream). The user decided: do not push unless the new UI is going to serve production; push only on an explicit "push". `main` is unchanged. NOT committed on purpose: the ~1,000 screenshot PNGs under `.plan/ui-upgrade/` (120 MB, regenerable with `frontend/scripts/screens-shoot.mjs`) and the older `.plan/design-mocks/`. Remaining Phase 0 git step: tag `pre-ui-upgrade` on main (needs the user's OK).
2. Phase 0 remainder: DONE 2026-12-01. DB backup at `instance/backups/pre-ui-upgrade-20261201-103525/`, local tag `pre-ui-upgrade` on main (326d04a), B1 + B2 committed on feature/ui-upgrade (e5fa354).
3. Independent parity audit: DONE 2026-12-01, see `.plan/ui-upgrade/parity-master.md` (decisions owed listed there) and `parity-audit/A..E-*.md`.
4. Fixture fields with no legacy backing: DECIDED 2026-12-01 (dropped or kept per `decisions-2026-12-01.md`), applied in the 2026-12-02 correction pass.
5. Report-flow open decisions in `.plan/ui-upgrade/report-flow.md` (report card step-section below the fold at 900px height; weighted "7 pending" vs open-item "5"; Findings goal line hidden <1088px; step menu uses radio items not links).
6. Kit consolidation (local wrappers written by screen authors): selectable/sortable Table, MultiSelect, controlled SplitButton, creatable Combobox, promptText danger option, per-point tier-coloured LineTrend, Card `data-*`, icons (refresh, play, trash, copy, pin, funnel, mail, upload, eye-off, archive, grid/list, swap, Google mark); tokens wished: paper surface pair, inverse surface, danger panel border, dashed "coming soon" card, text-5xl.
7. Docs not yet updated: `docs/architecture.md` (new `frontend/` project, blueprints unchanged), `CLAUDE.md` conventions ("no build step" no longer true for the new UI), `PRODUCTION_DEPLOY.md` (Docker needs a Node build stage; keep the corporate-CA handling), `docs/INDEX.md`, Findings `parity.md` (still describes the old controls).
8. Stale local dev servers: ended by the user 2026-12-01 (resolved).

## Status 2026-12-02 (end of day)
Done and user-approved: Phase 0, 1, 2 (+ mock-correction pass), Phase 3 (read-mostly screens live: Overview, scans, Products pages, Exceptions, Audit log; run with `cd frontend && npm run dev:live`). Everything is committed LOCALLY on `feature/ui-upgrade` (never pushed, main untouched). Key docs: `decisions-2026-12-01.md`, `parity-master.md`, `phase3-wiring-spec.md`, `frontend/src/data/README.md` (live-data pattern).
NEXT, in this order:
1. NEW SESSION: **UI-FINDINGS-EXPAND**, plan `.plan/ui-upgrade/findings-expand.md` (taller Expand that hides the filters and the banner above; choose details-only or whole workspace). Ready-to-paste prompt is at the end of that file.
2. Phase 4: Governance + Admin + Library live (filter rules, memory manager, users, templates, backup/restore, library). Needs no backend change; B17/B12 leftovers noted in the Phase 2 parity notes.
3. Asks still open for the user: OK to change `app.py` to serve `/app/` and add a Docker Node stage (not done); cleanup of legacy files that still contain product-specific names (`scripts/seed_exclude_rules.py`, a comment in `backend/services/wiz_service.py`).
The checklist below is historical.

## Proposed next steps (in order)
A. Finish Phase 0 (item 2: DB backup, tag, the two backend fixes) with the user's approvals; git is already settled (item 1).
B. Parity audit (item 3) as a read-only agent pass: legacy source vs the four parity.md files; output one master checklist `.plan/ui-upgrade/parity-master.md` with each legacy capability -> new control / dropped / new, and a list of gaps to fix.
C. Phase 3 (read-mostly screens wired to the real API): typed API client from the route inventory in `.plan/ui-upgrade.md` 3.2, TanStack Query, auth/roles from `/api/me`, replace fixtures screen by screen starting with Overview, Exceptions, Products registry + product page, Audit log; Flask serves `frontend/dist` at `/app/` (touches `app.py`: ask first); Docker Node stage; keep `/mock/*` routes in dev only.
D. Phases 4-8 as in `.plan/ui-upgrade.md` section 7 (Governance/Admin, Report workspace core, Wiz import, Review/Export with PDF golden test, cutover), each behind the user's approval gate.

## Ready-to-paste starting prompt for the new session
"Continue the UI upgrade. Read `.plan/ui-upgrade/HANDOFF.md` and the files it lists. The work is already committed locally on `feature/ui-upgrade` (never pushed; do not push unless I say so). First ask me about the Phase 0 DB backup and the `pre-ui-upgrade` tag; then run the parity audit (step B) before starting Phase 3 (wiring screens to the real backend)."

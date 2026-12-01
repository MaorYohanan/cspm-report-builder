# Phase 2 review pack (written 2026-11-30)

## How to look at the screens (nothing touches the live app)
    cd frontend && npm run dev      # http://127.0.0.1:5173/_screens  (index of all 23 screens)
Per screen URL params: `?state=default|empty|loading|error|readonly`, `?role=admin|editor|viewer`.
Theme / language / density: profile menu at the bottom of the sidebar. Component galleries: `/_kit/forms|overlays|data|layout`.
Screenshots (Hebrew, 3 themes, English, compact, all states): `.plan/ui-upgrade/phase2/<group>/` (report-core, import-export, products, governance-admin).

## Verified by the lead (2026-11-30)
typecheck clean, lint clean, 610 tests pass (33 files), production build OK. Agents report axe 0 violations on all their screenshot runs.
Screens the lead looked at: overview, wiz-import (bulk), findings, finding edit, product versions, product memory, filter-rules drawer, backup/restore, audit log. NOT looked at by the lead: calm/command variants of most screens, most empty/loading/error states, review, details, export, library, scans, compare, settings, users, templates, memory (governance), exceptions, login.

## Lead's design critique (to act on after your feedback)
1. Findings at 1440px has too much chrome: two chip rows + stepper = ~190px before the first row; titles truncate hard; the preview rail folds to a thin strip. Proposal: move category chips into "More filters", keep one severity chip row, rail folded by default below 1600px.
2. Same patterns repeat across groups as local wrappers (see consolidation list): this must be merged into the kit before Phase 3 (real data wiring).

## Kit consolidation list (local wrappers the screen authors had to write)
Table with selection/sort/row actions (3 local tables), MultiSelect, SplitButton openable from code (D shortcut), Combobox that can create values, promptText with danger option, LineTrend with per-point tier colours (TierTrendChart), Card data-* passthrough, PreviewRail collapsed-strip width, icons (refresh, play, trash, copy, pin, funnel, mail, upload, eye-off, archive, grid/list, swap, Google mark).
Tokens wished: paper surface pair (cover preview; dark in command), inverse surface (hero card), danger panel border/header, dashed "coming soon" card, text-5xl, compact-row title width.

## Open items found by the agents
- Parity tables (`parity.md` in each group folder) were written from the plan/brief, NOT by re-reading the legacy source. An independent parity audit against the legacy code is required before cutover (recommended before Phase 3).
- Fixture fields with no legacy backing (need a keep/drop/backend decision): filter-rule scope, note, created-by; user name, last login, status; template priority, owner, technical, policies.
- Mock-only simplifications: KPI deltas derived from a fixture diff; sidebar overdue badge static after a mock scan; severity KPI links use ?severity= not read by Findings; a query preset with several types loads only the first; paper-preview badges follow UI language not report language; restore validation simulated from file name; ProductLayout always shows the current product; JSON/PDF/Load actions only toast; no unsaved-changes guard on product settings.
- Main entry bundle is 882 KB (270 KB gzip) only because fixtures ship with the palette; goes away when real API data replaces fixtures.
- Not done in Phase 0: backups, git tag/branch, B1 (software supply chain option value) and B2 (org templates endpoint for non-admins) backend fixes: need the user's go.

## Decisions needed from the user
1. Approve each screen, or give change notes (per group). This is the gate before Phase 3.
2. Findings header density proposal (critique 1): yes / no.
3. Run an independent legacy-parity audit first: recommended yes.
4. Keep / drop / defer the fixture fields without legacy backing.
5. Go-ahead for the Phase 0 remainder (backup + `pre-ui-upgrade` tag + B1/B2 fixes), only when git state is settled.

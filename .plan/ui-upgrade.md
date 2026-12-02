# CSPM Report Builder: UI Upgrade Master Plan ("New-Gen UI")

> Status: PLAN ONLY. No code, no mocks yet. On approval this file is copied to `.plan/ui-upgrade.md` (project convention) and a pointer is added to `MEMORY.md`.
> Sources: three read-only audits done 2026-11-29 (frontend inventory, backend-to-UI coverage, visual/design-system state), plus the existing mocks in `.plan/design-mocks/` (untracked; note: they are in `.plan/`, not `.claude/`).

---

## 1. Context

The app works and is feature-rich (72 routes, 11 sidebar tabs, 4 pages, ~830 tests), but the UI grew feature by feature:

- **Structure:** one SPA with 11 tabs in 3 accordion groups, no real workflow (the "stepper" is a progress bar, not clickable), features scattered (exclude rules under Products, exceptions in 3 concepts, exports/imports split across 4 places, "edit finding" navigates away to the add-form tab).
- **Code:** `findings.js` 4.4k lines (also holds the whole PDF HTML builder), `wizi.js` 4.7k, `builder.css` 5.6k lines, ~160 inline styles, 6 hand-rolled modals with separate z-indexes (up to 99999), `alert()`/`prompt()` still in use.
- **Visual:** emoji icons, rainbow sidebar, 10+ chip variants, 3 conflicting severity colour sets, no spacing/type/shadow tokens, Hebrew falls back to a system font (Inter has no Hebrew), placeholder contrast fails, dense filter stacks (~300px of controls before the first row), empty half-screen detail panes.
- **Gaps:** several backend capabilities have no UI or only weak UI (see section 3); admin page is a separate, Hebrew-only, self-styled page.

**Goal:** a modern, coherent, accessible Hebrew/English app: one shell, one design system with 3 selectable themes, a clear page split built around the user's jobs, and every backend capability deliberately surfaced, left internal, or removed.

## 2. Decisions already made (from you)

| Topic | Decision |
|---|---|
| Technology | Free to change language/libraries ("whatever it takes"), **provided good backups exist before touching anything** |
| Visual base | The existing mocks (A/B/C and the `current/` screenshots) were **quick examples only, not a spec**. The new UI is designed fresh for effectiveness and polish; mock ideas are reused only where they prove strongest. The app still ships **selectable themes** (user preference = colour/shape tokens only, never structure), and the theme set is derived from the new design direction in Phase 1, not copied from A/B/C |
| Information architecture | **Approved** (flat sidebar: Overview, Current report, Products, Governance, Library, Admin; ~22 screens, section 4) |
| Stack | **React + TypeScript + Vite approved**; still validated by the Phase 0 spike (Svelte only if the spike shows a clear problem) |
| Hebrew font | **Heebo** (clean, highly legible Hebrew with matching Latin), self-hosted; verified on real Hebrew content in the kit gallery before locking. Mono font for IDs/codes |
| Backend gaps | **Report them; user picks** which enter the roadmap (section 3) |
| Targets | **Desktop only** (min width ~1024px), **Hebrew RTL and English LTR at full parity** (including Admin). No phone/tablet work |

### Answer: what does keeping all three themes cost?

Low, if one rule holds: **themes may change tokens only, never structure.** The three mocks differ in colour, radius (6/12/10px), shadow, sidebar tone and numeral style, and all of those are tokenizable. One layout, one component set, three token files (~40 variables each).

Real costs, all manageable:
1. **Contrast matrix:** every theme must pass AA for text, severity chips, risk tiers, focus rings. Automated check (generalizes today's `tests/test_bl35_chip_contrast.py`), so it is a one-time token tuning cost plus a CI guard.
2. **Visual-regression multiplier:** screenshots per screen = 3 themes x 2 languages = 6 baselines. Fine with automation; painful by hand.
3. **Discipline:** no component may hardcode a colour/radius/shadow. Enforced by a lint rule (ban raw hex/oklch outside `tokens/`).
4. **A is dark-only, B light-only, C hybrid:** v1 ships each in its natural mode (3 themes) plus "Auto". Dark/light variants of each (6 total) are possible later by adding token files, with no component work.
5. Current dark maps to A, current light maps to B/C; stored `cspm_theme` values are migrated.

Estimated added effort: ~10-15% of the design-system phase. PDF/exports are unaffected (they have their own CSS; see risks).

---

## 3. Step A: Capability audit (what exists, what has no UI)

### 3.1 What the app does today (grouped by user job)
1. **Build a report:** report details (client/cloud/env/dates/risk/exec summary/key topics/branding/language), findings CRUD (list, detail with 9 sub-tabs, form with 12 fields + evidence), batch edit, search/filter/sort, templates (built-in smart templates, org templates), duplicate detection, AI helpers (improve text, remediation summary, exec summary, key topics).
2. **Import from Wiz:** bulk import (12 query types), find-by-id, filtered query, presets, exclude rules (title/category/title+path/title+resource/title+namespace), smart-template popup, auto product-memory carry-forward, "ignore in Wiz".
3. **Dismiss findings:** exclude (counts in report), acknowledge (hidden everywhere), temporary exception, exception reason + AI improver, "add filter rule" shortcut.
4. **Export:** PDF (Golden 5, severity sort, regression chapter, bookmarks), ZIP, interactive HTML, CSV, XLSX, JSON config, server save/load.
5. **Products & versions:** registry (grid/list), timeline, risk-trend chart, draft/publish lifecycle, diff + AI narrative, compare, PDF per version, baseline comparison.
6. **Pipeline:** scan-due dashboard, KPI filters, server-side Wiz scan into a draft, overdue badge + toast polling.
7. **Governance:** cross-product exceptions list, exclude rules, product memory (backend only, see gaps).
8. **Admin:** users/roles, finding templates, audit log, backup/restore.
9. **Platform:** dark/light theme, he/en toggle, autosave, Google OAuth, role gating, keyboard shortcuts.

### 3.2 Gap register (you decide per item; my recommendation in the last column)

**A. Bugs found during the audit (fix regardless; small-fix autonomy applies)**

| # | Finding | Fix | Where |
|---|---|---|---|
| B1 | Wiz dropdown option `softwareSupplyChainFinding` (singular) is unknown server-side, silently falls through to `issues` (`index.html:819`, `wiz.py:446`) | Fix value or drop option | Phase 0 (backend/legacy) |
| B2 | **Org templates invisible to editors/viewers:** `GET /api/admin/templates?active=true` is admin-only (`auth.py:208-209`), UI silently falls back to built-ins | Add a non-admin read endpoint (`GET /api/templates`, `require_role("viewer")`, active only) | Phase 0 backend |
| B3 | Compare/product-picker modals use undefined CSS vars `--card-bg`/`--surface` (no background) | Dies with rewrite; hotfix only if the old UI lives long | n/a |
| B4 | New-report confirm shows a literal `<br>` (`export.js:92`, `textContent`) | Dies with rewrite | n/a |
| B5 | `cspm_has_exported` never cleared, so progress step 4 stays "done" forever; `isCloud` always true; J/K/E/D shortcuts not scoped to the findings tab (E/D can edit/delete from other tabs) | Redesign (real stepper + scoped shortcuts) | New UI |
| B6 | Detail tabs "הוכחות" (evidence) and "מידע נוסף" (info) appear to render nothing (`findings.js:237-310`). **Not confirmed by me; verify in Phase 0.** | Render evidence gallery; decide what "info" holds or drop it | New UI |

**B. Backend capability with no or weak UI (decision needed)**

| # | Capability | Today | Recommendation |
|---|---|---|---|
| G1 | **Product Memory** (carry-forward, rule keys, temp-consumed, loose matches) | Only an "unmatched" warning panel; no way to browse/edit/expire entries | **Include.** New "Memory" tab on product page + cross-product view under Governance |
| G2 | Pipeline scan feedback: `excluded_by_rules`, `skipped_rules`, `rules_load_failed`, failed query types swallowed (scan says "done" with partial data) | Ignored by UI | **Include.** Scan result summary, "partial" state |
| G3 | After scan completes: no "open the draft" (TODO at `pipeline.js:449`) | Dead end | **Include** |
| G4 | Regression-trend AI text | Hidden inside timeline PDF export | **Include** as an explicit Review-step action/preview |
| G5 | Wiz type parity: EOL and Malware missing from manual dropdown; SSC missing from bulk stages; "ignore in Wiz" shown for unsupported types; exclude field `path` not offered | Inconsistent lists | **Include** (one shared type registry drives all selectors) |
| G6 | Pipeline: choose query types per scan | Always all 12 | Optional; recommend include (cheap once registry exists) |
| G7 | Risk score "why" (weights 4/3/2/1, exceptions score 0) | Number only | **Include** (breakdown popover) |
| G8 | Audit log: no export, no per-product view | Admin-only table | Include small (CSV export + product filter link) |
| G9 | `output/` auto-deletes after 30 days silently; list unpaginated in UI | Surprise data loss | **Include** (visible retention notice, paging) |
| G10 | AI model picker hidden in report-details row | Easy to miss | Include in Profile/Settings |
| G11 | Wiz diagnostics (`/graphql`, `/discover`, `/introspect-type`, health `wizi_enabled`) | Developer-only routes | Optional admin "Wiz diagnostics" page; recommend **leave internal** for v1 |
| G12 | Scheduled backups + history | Manual only | Defer (needs backend job) |
| G13 | Owner-email scan-due notifications (BL-13/14/18 deferred by you) | `owner_email` collected, unused | Defer (your earlier decision stands) |
| G14 | BL-08 AI remediation-priority ranker | Never built | Defer |

**C. Dead or superseded (remove)**

- Backend: `POST /api/upload-html`, `GET /api/wizi/projects`, `POST /api/wizi/bulk-fetch` (superseded by `-single`), `END_OF_LIFE_QUERY` alias. Recommend removing in a separate backend cleanup PR (with route tests updated).
- UI code: `#finding-preview-panel`, drag-reorder handles and unreachable row handlers, `#btn-batch-ai-enrich`/`#btn-batch-delete` shims, `#autosave-time`, legacy `.tab-bar`. These die with the rewrite.
- Doc debt: `CONTEXT.md` says pipeline fetch is "not fully functional" and notifications are future (both stale).

---

## 4. Step B: Page split (information architecture)

### 4.1 Principles
1. Organize around **jobs**, not features: *build a report*, *track products*, *govern exceptions*, *administer*.
2. The report-building flow is a **real stepper** with a persistent "current report" workspace.
3. Management pages are **peers** in a flat sidebar (no accordion, no flyouts).
4. One shell for everything, including Admin and Login (Admin leaves its standalone page).
5. Destructive/rare actions behind menus; the primary action of each page is always visible.
6. Add/edit never navigates away: **slide-over or inline**, not a different tab.

### 4.2 Shell
- **Sidebar (flat, 232px, collapsible to icon rail):** Overview, Current report, Products, Governance, Library, then Admin (admin role only). Line icons (SVG), one accent, no per-section rainbow. Badges: findings count, overdue scans.
- **Topbar:** breadcrumb + page title, **command palette** (Ctrl+K: jump to page/product/finding, run actions), save status ("saved 18:52", replaces the autosave dot), notifications bell (scan-due, import done), persistent contextual primary action (e.g. "Export PDF" inside a report).
- **Profile menu (bottom of sidebar):** theme (A/B/C/Auto), language (he/en), AI model, report defaults, shortcuts help, logout.

### 4.3 Screen map (~22 screens)

| Area | Screen | Absorbs from today |
|---|---|---|
| **Overview** | Overview | `tab-dashboard` + `tab-pipeline` (KPIs with deltas, scans due/overdue table, risk by product, recent activity) |
| **Current report** (stepper: Details, Findings, Review, Export) | 1. Details | `tab-report-details` (4 sections become cleaner groups: Client, Dates & assessment, Branding/language; exec summary and key topics move to Review) |
| | 2. Findings: list + detail | `tab-findings-list`; filters collapse into one filter bar (search + chips with counts + "more filters" popover); batch bar appears only when rows selected; table virtualized |
| | 2a. Add/Edit finding | `tab-finding-form` becomes a **slide-over** over the list (no navigation away); templates picker, evidence, exception checkbox |
| | 2b. Import from Wiz | `tab-wizi` (4 sub-tabs) becomes one page with a source selector: Bulk / By ID / Filtered query, presets, results, smart-template popup, skeletons; filter-rules link goes to Governance |
| | 3. Review | exec summary + key topics (AI), Golden 5, severity-sort, exceptions/acknowledged review, unmatched-memory warnings, duplicates, baseline/regression preview, pre-publish checklist |
| | 4. Export | PDF/ZIP/HTML/interactive/CSV/XLSX, save as product version, server save; one clear primary (PDF) |
| **Products** | Registry | `tab-products` grid/list |
| | Product page (tabs) | Versions & timeline (+ risk trend), Compare/diff (+ AI narrative), **Memory (new)**, Scans (scan history + start scan, **new feedback**), Settings (owner, env, frequency, subscriptions) |
| **Governance** | Exceptions | `tab-exceptions` (add refresh, kind chips, product link) |
| | Filter rules | `tab-exclude-rules` (moved out of Products; presets BL-56 fit here) |
| | Memory (cross-product) | **new** (G1) |
| **Library** | Saved states and outputs | `tab-cloud-manager` + import JSON/CSV/baseline load; retention notice |
| **Admin** | Users, Templates, Audit log, Backup/Restore, (Wiz diagnostics, optional) | `templates/admin.html`, now in-shell, bilingual, role-gated |
| **Auth** | Login, access-denied | `login.html`, `auth_error.html` restyled in the same kit |

**Navigation:** how every screen is reached (sidebar, section tabs, stepper, palette, cross-links), the shortest-click table and the rule that this structure is the real product's navigation: `.plan/ui-upgrade/navigation-map.md`.

Finding detail sub-tabs (9) become: Description, Impact, Technical, Recommendations, Standards, **Evidence (actually rendered)**, Notes, Exception. "מידע נוסף" is kept only if Phase 0 shows it holds data.

### 4.4 Findings page (the densest screen), target design
- Left list (resizable, remembers width), right detail. Empty state shows a useful summary (counts by severity, "import from Wiz" and "add finding" actions), not a clipboard emoji.
- Filter bar: search, severity chips with counts, category chips, "More" (owner, status, hidden/acknowledged/excluded views, page size). Sort in the column header only.
- Row: severity edge bar, mono LTR ID pill, title (truncated at the end), state badges (exception/temp/acknowledged/loose-match).
- Detail header: metadata strip, primary actions (Edit, Dismiss as split button: Exclude / Acknowledge / Temporary), `...` overflow.
- Keyboard-first (J/K/E/D etc.) scoped to this screen, discoverable via the command palette.

### 4.5 Decisions for you in this section
- Approve/adjust the 5-item sidebar and the screen map.
- Keep "Library" as its own item or fold it into Current report?

---

## 5. Step C: Design system

**Layers:** primitives, then semantic tokens, then components (all CSS custom properties; Tailwind v4 theme maps to them).

**Themes (revised 2026-11-30 after review; ids `light` / `soft` / `dark`, Hebrew בהיר / רך / כהה; formerly studio / calm / command, old ids still accepted and normalised in `frontend/src/lib/prefs.ts`):**
- **Light**: clean white paper on a warm canvas, ink-navy chrome, indigo accent (the former Studio).
- **Soft**: low-glare mood that must be recognisable at a glance: mid-tone warm greige page (never near-white; lightest surface L* 86-93 vs Light's >= 97), tinted rather than white cards and inputs, softer borders, deep warm-charcoal text that is still AA, a muted deep-teal accent, charcoal-green sidebar (not navy), rounder radii and diffuse warm shadows. Severity colours keep their hue but are darkened to hold AA / 3:1 on the darker surfaces. Enforced by `tokens.contrast.test.ts`: `bg-base`, `bg-surface`, `bg-input` each >= 8 dE (CIELAB, dE76) from Light, `sidebar-bg` >= 20 dE (achieved about 12 / 12 / 9 / 28).
- **Dark**: cool dark, violet accent (the former Command).
- **Row states** are part of the token set and identical in meaning in every theme: normal, hover (neutral wash + thin inline-start bar), selected (accent tint + heavy accent bar + check), group header (sunken bar with rules, not interactive), dimmed (recessed surface, `text-dimmed`, dashed rule). Tokens `--bg-hover --bg-selected --bg-group-header --bg-dimmed --row-hover-indicator --row-selected-indicator`; any two of the five surfaces are >= 4.5 dE apart (tested) and never rely on colour alone.

**Token set per theme (originally `console` A / `clean` B / `hybrid` C, now light / soft / dark):**
- Surfaces: `bg-base, bg-surface, bg-raised, bg-input, sidebar-*` (sidebar tokens separate from content tokens, as in C)
- Text: `text, text-muted, text-subtle, text-heading, text-on-accent`
- Accent + focus ring, states: `success, warning, danger, info`
- **Severity (single source):** `critical/high/medium/low/info`, each with `solid, tint, text, border`
- **Risk tiers:** `tier-1..4` derived from the same ramp (retires the 3-way severity duplication and legacy 3-tier classes)
- Shape: radius scale (`xs..xl, pill`), shadow/elevation scale (0-3), border widths
- Density/spacing: 4px scale; type scale (12/13/14/16/20/24/32), numeric style (A: tabular mono for KPIs)
- Motion: durations/easings (respect `prefers-reduced-motion`)
- z-index scale: base, sticky, dropdown, overlay, modal, toast (replaces 0..99999 soup)

**Fonts:** self-hosted (corporate TLS inspection, no external CDN): Heebo (Hebrew + Latin in one family, so no mixed-metric fallback), variable weights, tested at small sizes on real Hebrew; fallback candidates Assistant/Rubik if the gallery test shows a problem. Code/IDs: a mono font (LTR pills).

**Component kit (one implementation each):** Button (primary/secondary/ghost/danger/icon/split/loading), Input/Textarea/Select/Combobox/Checkbox/Switch/DatePicker, Field (label, hint, error), Dialog/ConfirmDialog (replaces `styledConfirm`, `alert`, `prompt`), Drawer/Slide-over, Menu/Dropdown, Tabs, Stepper, Table (sortable, selectable, virtualized), Chip/Badge family (Severity, Status, Category, Env, RiskTier as variants of one Badge), Card/KPI/Stat, Banner (info/warn/danger), Toast, Tooltip/Popover, Skeleton, EmptyState, Pagination, CommandPalette, Charts (donut, bars, gauge, line/trend; accessible, token-coloured; fixes the 6-unrelated-colour bars).

**Rules:** logical CSS properties only (no `left/right`), RTL is the default and LTR is the same code flipped by `dir`; IDs and codes render as LTR mono pills inside RTL text; visible focus ring on every interactive element; no inline styles; no raw colours outside `tokens/`.

---

## 6. Step D: Technology and migration strategy

### 6.1 Recommended stack (to be confirmed by a Phase 0 spike, recorded as an ADR in `docs/adr/`)
- **React 19 + TypeScript + Vite**, Tailwind v4 (token-driven), **Radix primitives (shadcn/ui pattern)** for accessible Dialog/Menu/Tabs/Popover with RTL support, **TanStack Query** (API cache), **TanStack Table + virtualization** (findings and Wiz tables), **Zustand** (report state, replaces `state.js`), **Recharts or visx** (charts), key-based i18n (typed keys; migrate `i18n.js` ~900 Hebrew-keyed strings to he/en JSON), **Vitest** (unit) and **Playwright** (e2e + visual regression, msedge channel as today).
- Why React: biggest ecosystem for the hard parts of this app (accessible primitives, virtualized tables, command palette, charts), best tooling support. Runner-up: Svelte 5 (leaner, closer to vanilla, smaller primitive ecosystem). Spike = Findings list+detail with 3,000 rows in RTL/LTR, both themes; pick on bundle size, a11y of primitives, and dev speed.
- **Backend stays Flask + SQLAlchemy.** API contract unchanged, so the 829 backend tests remain valid. New code only for the gap items and the B2 endpoint.
- **Serving:** Vite builds hashed assets into `static/dist/`, Flask serves them (no more manual `?v=NNN`); dev uses Vite proxy to Flask on PORT 8765 (never 8080). `CLAUDE.md` conventions ("no build step", `build_css.py`) are replaced: update `CLAUDE.md`, `docs/architecture.md`, `docs/INDEX.md`, `PRODUCTION_DEPLOY.md` (Docker needs a Node build stage; the Dockerfile's corporate-CA handling for Node must be kept).

### 6.2 Hard constraints the rewrite must respect
1. **PDF path is untouchable without approval.** The PDF HTML is built by `buildReportHtml()` inside `findings.js` (~lines 2650-4140, JS template literals) and rendered by `pdf_service.py`. Plan: **extract it unchanged** into a framework-free module and prove it with a golden test (identical HTML bytes on DB-replay fixtures before and after). Any PDF/interactive-HTML restyle is a separate, explicitly approved item (CLAUDE.md rule).
2. **Pure-logic modules stay plain ES modules** (framework-free, importable from Node): `linkify`, `memory-match`, `exclude-matching` parity, `template-fill`/`secret-fill`/`config-fill`/`apply-templates`, `resource-cap`, `wiz-reference`, `priority-defaults`, `pod-namespace`, `report-technical`, `regression-utils`, `export-sanitize`, `new-findings`. Python parity tests (e.g. `tests/test_pod_namespace.py`, `wiz_reference.py` byte-parity) run these in Node and must keep passing.
3. **Data compatibility:** snapshot JSON schema, `cspm_report_autosave`, `cspm_theme` (migrated to new theme ids), `ui-lang`, `products-view-mode`, `export-pdf-lang` keys keep working so users lose nothing at cutover.
4. **Wiz import has two paths** (single query and bulk; see memory note): every filter/suppression must be implemented once in a shared module consumed by both, covered by tests.
5. **Auth:** `require_role()` on every route unchanged; UI role-gating is added (viewers currently see write controls and just get 403).
6. **Hebrew/RTL tests** and the i18n guard tests are rewritten for the new markup (they currently read `builder.css` and DOM ids).

### 6.3 Backup and safety protocol (before touching anything)
1. Merge or park `feature/smart-templates-v4` (awaiting merge approval) **before** starting; the rewrite must branch from a settled `main`.
2. `git tag pre-ui-upgrade` on main, long-lived branch `feature/ui-upgrade` (sub-branches per phase).
3. Offline copy of the repo state needed for a fallback: tag, plus a zip of `static/`, `index.html`, `templates/`.
4. **DB:** back up `instance/app.db` with `-wal`/`-shm` to `instance/backups/pre-ui-upgrade-*` (your file, you run it or approve; I never touch your DB or port 8080). No UI-phase touches the schema; any gap item that needs a migration (none expected for the recommended set) goes through Alembic with a separate backup.
5. **Strangler migration, not big-bang:** new app served at `/app/` beside the legacy `/`. The legacy UI stays fully working until the parity checklist is signed off by you; then cutover flips `/` and the legacy code is deleted in its own commit (revertable).
6. "Merge to main" is local only; push only on your explicit "push".

---

## 7. Roadmap (phases, gates, sizing)

Each phase: branch off `feature/ui-upgrade`, status line in `memory/roadmap-status.md` set to in-progress first, Designer/Developer/QA agents as in current team workflow, user approval gate at the end.

| Phase | Content | Size | Exit gate |
|---|---|---|---|
| **0. Safety and decisions** | Backups (6.3), baseline screenshots (`.plan/design-mocks/current/` already has 18), test baseline, B1/B2 backend fixes, B6 verification, framework spike + ADR, you decide gap register (3.2) and IA (4), pick Hebrew font | S | Decisions recorded; baseline green |
| **1. Foundations and kit** | **Design-direction exploration first** (2-3 fresh directions for shell, findings screen, dashboard, judged on readability, density and polish with real Hebrew/English data; old mocks are reference only; you choose), then Vite/TS/lint/test/CI scaffold, tokens + themes derived from the chosen direction, i18n infra with key migration, typed API client, shell (sidebar, topbar, profile menu, command palette), full component kit + `/app/_kit` gallery rendering every component x 3 themes x he/en | L | Kit gallery passes contrast matrix + axe; you approve the look |
| **2. Hi-fi mocks (the "examples")** | Build the ~22 screens as real kit screens with realistic data (long titles, 3,000 rows, empty/loading/error states, modals, banners) in the 3 themes; replaces `gen.py` throwaway mocks | M | You approve every screen before it is ported to real data |
| **3. Read-mostly screens** | Overview (dashboard + pipeline + scan feedback G2/G3), Exceptions, Products registry + product page (timeline, compare/diff, scans), Audit log | M | Parity checklist for these screens; e2e green |
| **3b. Findings expand (user request 2026-12-02)** | Taller Expand on the Findings step hiding filters + banner; choose details-only or whole workspace (`.plan/ui-upgrade/findings-expand.md`) | S | User approves; real-browser check he/en |
| **4. Governance and Admin** | Filter rules (+ edit/duplicate-safe flows), **Memory manager (G1)**, Admin in-shell (users, templates, backup/restore), Library | M | Parity + role-gating tests |
| **5. Report workspace core (highest risk)** | Report store + autosave compatibility, Details step, Findings list/detail/slide-over edit, batch ops, exclude/acknowledge/temp flows, duplicates, memory carry-forward UI, smart templates, evidence | XL | Findings parity checklist; keyboard-only walkthrough; 3,000-row perf budget |
| **6. Wiz import** | Shared type registry (G5), bulk / by-ID / filtered / presets, smart-template popup, AI enrichment, skeletons, both-paths rule | L | Import scenarios against test data; filter parity tests |
| **7. Review and Export** | Review step (AI summary/topics, Golden 5, regression preview G4, checklist), exports, save-as-version, **PDF golden test + `qa` geometry check** | M-L | HTML byte-identical; PDF geometry unchanged |
| **8. Cutover and cleanup** | Full he/en pass, a11y audit, perf, delete legacy UI + dead backend routes (C list), docs/Docker updates, migrate stored prefs | M | You sign off; tag `ui-upgrade-v1`; legacy removed in its own revertable commit |
| **9. Optional** | Restyle login, interactive HTML export, PDF refresh (each only with explicit approval) | S-M | n/a |

Order rationale: the kit and the approved mocks come before any porting; low-state screens validate the stack before the XL findings work; PDF/export last because it carries the strictest invariants.

---

## 8. Verification and Definition of Done (every screen)

1. **Parity checklist** generated from the section 3.1 inventory; each legacy action maps to a new control or is explicitly marked dropped (with your sign-off).
2. **Visual:** screenshots in 3 themes x he/en (RTL/LTR) x key states (empty, loading, error, long text, selected, dismissed); diff against approved mocks.
3. **Accessibility:** axe 0 serious/critical, keyboard-only walkthrough, visible focus, focus trap and Escape in every dialog, AA contrast across the theme matrix (automated token test).
4. **E2E journeys (Playwright, msedge, PORT 8765, temp DB copy via Windows path):** new report to Wiz import to edit/dismiss to export PDF; publish version and compare; pipeline scan to open draft; exceptions and filter-rule flow; memory manager; admin (users, template, audit, backup); role gating (viewer cannot see write actions); language/theme switch persistence.
5. **Existing suites:** backend `python scripts/run_tests.py` while iterating, `--all` once before merge; Node parity tests keep passing; PDF golden HTML test; `qa` agent before/after any PDF-adjacent change.
6. **Performance budget:** 3,000-finding list scrolls smoothly; initial JS under an agreed size budget; no layout shift on theme switch.
7. **Real-browser verification** of each screen before claiming it works (project rule); QA findings go to you first.

---

## 9. Risks

| Risk | Mitigation |
|---|---|
| Rewrite regresses subtle behaviours (carry-forward, two import paths, PDF) | Strangler migration, pure modules reused unchanged, parity checklist, golden PDF test |
| Scope is large (findings + Wiz alone are ~9k legacy lines) | Phased gates; mocks approved before porting; gap items can be cut without touching the core |
| Work in flight conflicts (smart-templates-v4, BL-44..56 open items) | Settle `main` first; new backlog items during the rewrite go to the new UI only |
| Hebrew font and RTL edge cases (bidi in titles, code, IDs) | Mono LTR pills, logical properties, RTL e2e screenshots from Phase 1 |
| Themes drift into structural variants | Token-only rule + lint ban on raw colours |
| Build step changes team workflow/Docker | Update CLAUDE.md, architecture, deploy docs in Phase 1; keep Dockerfile CA handling |

## 10. Open decisions (needed before Phase 1)

1. ~~IA and Library placement~~ approved.
2. ~~Gap items~~ **Decided 2026-11-29 ("what you recommend"):** INCLUDE G1, G2, G3, G4, G5, G6, G7, G8, G9, G10. LEAVE INTERNAL G11 (Wiz diagnostics routes). DEFER G12 (scheduled backups), G13 (owner-email notifications, BL-13/14/18), G14 (BL-08 ranker). Section C removals (dead routes/UI) approved as a separate backend cleanup PR in Phase 8.
3. ~~Stack~~ React approved (spike still runs).
4. ~~Hebrew font~~ Heebo (verified in kit gallery).
5. ~~Git state~~ **A git cleanup process is currently running (user, 2026-11-29). Do NOTHING git-related (no merge, park, tag, branch, commit, push) until the user says it has ended.** Phase 0 is blocked on that; `feature/smart-templates-v4` handling is decided only afterwards.
6. Theme set and default: decided in Phase 1 after the design-direction step (not A/B/C by default); whether Auto follows OS light/dark.

## 11. Immediate next steps after approval
1. Copy this plan to `.plan/ui-upgrade.md`, add the pointer to `MEMORY.md`, add the Phase 0 to 9 rows as pending in `memory/roadmap-status.md`.
2. **Do not start Phase 0 until the user confirms the git cleanup has ended.** Then: confirm `main`/branch state with the user, then backups and the `pre-ui-upgrade` tag (section 6.3).
3. Plan-only steps that are safe meanwhile (no git, no code): none needed; wait for the user.

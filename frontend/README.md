# Wizi (CSPM Report Builder): new frontend (React + TypeScript + Vite)

Isolated from the legacy UI (`index.html`, `static/`). Built with `base: '/app/'`, later served by Flask at `/app/`.

## Commands (run in `frontend/`)
| Command | What |
|---|---|
| `npm run dev:live` | **Live UI with real data, one command.** Copies the app and a read-only FILE COPY of `instance/app.db`, starts Flask on 8765 from the copy, then Vite on 5173. Your real DB is never opened; edits live in the copy and vanish on Ctrl+C. Open http://127.0.0.1:5173/ |
| `npm run dev` | Vite dev server on **5173** (proxy `/api` + `/auth` -> `API_TARGET`, default `127.0.0.1:8765`). Needs a backend on 8765, otherwise every page shows 502 and the banner "The server is not reachable". To use your RUNNING app instead (writes hit its real data): `API_TARGET=http://127.0.0.1:8080 npm run dev`. Mock screens only: `/mock/...` needs no backend |
| `npm run build` / `npm run preview` | typecheck + production build to `dist/` / serve it on 5173 at `/app/` |
| `npm test` | Vitest: contrast gate, i18n parity, prefs migration, design-rule lint, shell, kit, mocks, screen registry |
| `npm run lint` | Stylelint (CSS) + ESLint (TS/TSX); `npm run typecheck` |
| `node scripts/contrast.mjs [--all]` | WCAG matrix for every theme (exit 1 on violation) |
| `node scripts/spike-measure.mjs metrics\|axe\|shots` | Playwright (msedge) harness for the spike; needs a server on 5173 |
| `node scripts/screens-shoot.mjs ...` | Screenshot + axe harness for the Phase 2 screens (see below) |
| `node scripts/rail-check.mjs` | Geometry check of the collapsed sidebar rail (badges must not cover icons) |

Behind the corporate proxy use `NODE_EXTRA_CA_CERTS=<repo>/certs/netskope-ca.crt` and `npm install --ignore-scripts`.

### Gotchas
- **Always `cd` with an UPPERCASE drive letter** in shell commands (`cd "C:/Users/..."`). A lowercase `c:` makes Vitest fail with "failed to find the current suite".
- **Git Bash rewrites arguments that start with `/`** into Windows paths. For `screens-shoot.mjs --paths` write `_screens`, not `/_screens`.
- Ports: 5173-5175 belong to other engineers/tools, **8080 is the user's running app, 8765 is the QA backend**. Never use them from scripts (the harness refuses them).

## Structure
```
src/styles/tokens/       primitives (spacing, type, layers, sidebar widths), themes/{light,soft,dark}.css, density.css; src/styles/rows.css = row and item states
src/styles/index.css     Tailwind v4 theme map (semantic colour utilities, rounded-*, shadows, z-index)
src/i18n/                typed he/en catalogues (one JSON pair per owner, see "Strings")
src/lib/prefs.ts         theme / density / lang store + legacy migration
src/kit/{forms,overlays,data,layout}/   the component kit; src/kit/shared/ = cx, useControllable, isTypingTarget (single copies)
src/app/                 RootLayout (global hosts), command palette, shortcuts help, notifications popover, shell store
src/mocks/               typed fictional fixtures + selectors (screen data comes ONLY from here)
src/screens/             registry.ts, _layouts/, _lib/, and one folder per area with the screen files
src/pages/               /_kit galleries, /_spike, /_screens index
scripts/                 contrast gate, Playwright harnesses
```

## Rules (enforced by lint/tests, not convention)
1. **Tokens only.** No hex/rgb/hsl/oklch outside `src/styles/tokens/**` (Stylelint) and none in TSX strings or inline styles (ESLint).
2. **Logical properties only.** No `left/right/margin-left/float/text-align:left` in CSS, no `ml-/pr-/left-/text-left/rounded-l` Tailwind classes; use `ms-/pe-/start-/text-start/rounded-s`.
3. Themes change tokens, never structure. Every theme file defines the same token names (tested).
4. Strings go through `t('key')`; `he.json` is the key source, `en.json` must match (tested, typed).
5. IDs and codes render as `.mono-pill` / `<bdi>`; Hebrew or user content uses `dir="auto"`.

Convention (not linted): dim excluded or disabled text with `text-dimmed` (a contrast-checked token), never with `opacity-*`.

## Themes and density
`initPrefs()` (called in `main.tsx` before first render, no inline script) sets `<html data-theme data-density lang dir>`.
Themes (renamed 2026-11-30, Hebrew בהיר / רך / כהה): `light` (default: clean white paper, navy chrome, indigo accent), `soft` (low-glare: warm greige page, tinted cards and inputs, charcoal-green sidebar, muted teal accent, rounder shapes), `dark` (cool dark, violet accent); `auto` = OS dark -> dark, light -> light.
Old ids `studio` / `calm` / `command` are still ACCEPTED (localStorage `cspm2_theme`, `usePrefs.setState`, `setTheme`, `--themes` in the harness, and `[data-theme="studio"]` etc. as CSS alias selectors) and normalised to `light` / `soft` / `dark` by `normalizeThemePref()` in `prefs.ts`. New code and tests must use the new ids.
Density: `comfortable` (~56px rows) or `compact` (~36px). Storage keys `cspm2_theme|density|lang` (sidebar: `cspm2_sidebar`); legacy `cspm_theme` (dark/light) and `ui-lang` are migrated on first load.

### Row states (never confusable, in every theme)
Five states, defined by tokens and applied by two classes in `src/styles/rows.css`: **normal**, **hover** (`--bg-hover` neutral wash + thin 2px inline-start bar in `--row-hover-indicator`, never the accent), **selected / active** (`--bg-selected` tint + heavy 4px solid bar in `--row-selected-indicator`, plus the checkbox or check mark; a hovered selected row keeps its tint and gets a thin outline), **group header** (`--bg-group-header` bar with strong rules, small semibold label + count, no hover reaction; `DataTable` pins the current group under the column header), **dimmed** (`--bg-dimmed` surface, `--text-dimmed`, dashed bottom rule, desaturated content; hover still shows the cue). Use `.row-state` on table/list rows (`.row-static` = not interactive), `.pick-item` on menu/listbox/palette items, `.row-group` on section bars; the kit (`DataTable`, `Table`, `DropdownMenu`, `Select`, `Combobox`, `CommandPalette`, `ProfileMenu`, `ChipFilter`, `Sidebar`) already does. Do not add `hover:bg-*` / `bg-selected` to list rows by hand. `/_kit/data` shows all five side by side ("Row states"). Tests: `tokens.contrast.test.ts` (pairwise CIELAB distance >= 4.5 between the five surfaces, hover and selected use different indicator tokens, Soft vs Light >= 8 dE on page/card/input and >= 20 on the sidebar).

## Add a token
1. Add `--name: value;` to **all three** `themes/*.css` (light, soft, dark) (or `primitives.css`/`density.css` if theme-independent, like `--sidebar-rail-w`).
2. If Tailwind should expose it, map it in `@theme inline` in `src/styles/index.css`.
3. If it is a foreground/background pair, add it to `pairs()` in `scripts/contrast.mjs`; run `npm test`.

Row-state tokens: `--bg-hover`, `--bg-selected`, `--bg-group-header`, `--bg-dimmed`, `--row-hover-indicator`, `--row-selected-indicator` (utilities `bg-hover`, `bg-selected`, `bg-group-header`, `bg-dimmed-surface`, `bg-row-hover-bar`, `bg-row-selected-bar`).

Phase 2 prep tokens: `--danger-hover` (danger Button hover), `--sidebar-rail-w` (collapsed rail width, 64px), `--sidebar-badge-danger-bg/-fg` and `--sidebar-badge-neutral-bg/-fg` (count badges on the navy/dark sidebar), `--text-dimmed` (excluded/dimmed rows, >= 4.5:1 on surface, sunken, selected, hover, base). Utilities: `bg-danger-hover`, `text-dimmed`, `bg-sidebar-badge-*`, `rounded-none`, `rounded-s-none`, `rounded-e-none`.

## Phase 2: screens

### The 23 screens and who owns what
`/_screens` lists every screen by area with a link, route, owner group and a **stub / built** chip (detected from the source: a screen is built once it no longer renders `<StubBody>`). The registry is `src/screens/registry.ts`; **only the screens infrastructure edits it** (and `router.tsx`, `src/app/*`, `_layouts/*`, `_lib/*`, `src/mocks/*`, `src/i18n/screens-shared.*`).

| Owner group | Screens | i18n catalogue |
|---|---|---|
| `report-core` | report/Details, Findings, FindingEdit, Review | `src/i18n/screens-report-core.{he,en}.json` |
| `import-export` | overview/Overview, report/WizImport, report/Export, library/Library | `screens-import-export.*` |
| `products` | products/Registry, ProductVersions, ProductCompare, ProductMemory, ProductScans, ProductSettings | `screens-products.*` |
| `governance-admin` | governance/Exceptions, FilterRules, Memory; admin/Users, Templates, AuditLog, Backup; auth/Login, AccessDenied | `screens-governance-admin.*` |

Routes: `/mock/<area>/<name>` (e.g. `/mock/report/findings`). Query params: `?state=`, `?role=`, `?product=<id>` (product screens), `?mode=bulk|by-id|query` (WizImport), `?finding=<id>` (Findings detail). `/`, `/_spike`, `/_kit*` and `/_screens` keep working.

### Add or build a screen (no shared file is edited)
1. Open your stub, e.g. `src/screens/report/Findings.tsx`. Keep the **export name** and the **layout** wrapper; replace the `StubBody` with real content.
2. Pick the layout: `PageLayout` (`title`, `description`, `meta`, `actions`, `width` narrow|default|wide|full, `fill` for master-detail screens, `topbar={{ titleBadge, primaryAction }}`), `ReportLayout` (adds the 4-step stepper; give it `current`, optional `steps` overrides and a `rail={<PreviewRail ...>}`), `ProductLayout` (product header, switcher, five route tabs), `BareLayout` (login, access denied; renders its own `h1`).
3. Wrap the content in `<StateGate onRetry=... isEmpty=... empty={{ title, hint, actions }}>`. Pass a tailored `skeleton` when the generic one does not fit.
4. Read `useScreenState()` for `canWrite` / `readonly` / `role` and hide or disable write controls for viewers.
5. Take **all data from `src/mocks`** (`FINDINGS`, `REPORT`, `PRODUCTS`, ...) and derive counts with the selectors; never inline sample data.
6. Strings: add keys to **your owner catalogue** (both he and en) named `scr.<screenId>.<name>`, e.g. `scr.report-findings.filter.search`. A test fails if a key exists in two files.
7. Need a **new** screen? Ask the infrastructure owner to add one `def({...})` line and a stub; do not add screens yourself.

### Screen-state convention
`useScreenState()` (in `src/screens/_lib`) reads `?state=default|empty|loading|error|readonly` and `?role=admin|editor|viewer`:
- `readonly` implies the `viewer` role (and `role=viewer` implies read-only): `canWrite` is false, write controls are hidden or disabled.
- `<StateGate>` renders the generic states: `loading` skeleton (labelled, `aria-busy`), `error` banner with retry, `empty` EmptyState, `readonly` notice. Screens must honour all five.

### Fixtures (`src/mocks`)
Fictional data, **Hebrew UI text, English Wiz titles**, "today" frozen at 2026-11-30 (`NOW`, `TODAY`). Import from `../../mocks` only.

| Export | Content |
|---|---|
| `FINDINGS` (60), `FINDING_BY_ID` | states: 31 normal, 8 temporary, 11 acknowledged, 10 excluded, 4 loose matches; long titles, Hebrew description/impact/recommendations, technical lines (some with `href`), standards, evidence stubs, owner, priority |
| `REPORT`, `REPORT_SUMMARY` | current report details (client, cloud, env stages, dates, consultant, exec summary, key topics, checklist) |
| `PRODUCTS` (8), `PRODUCT_VERSIONS`, `VERSION_DIFFS`, `PIPELINE`, `WIZ_SUBSCRIPTIONS` | registry, version timelines (draft/published), diffs with AI narrative, scan-due rows (overdue / due this month / ok / no scans) |
| `SCAN_RESULTS` | done / partial (failed query types, `excludedByRules`, `skippedRules`) / running / failed (`rulesLoadFailed`) |
| `EXCEPTIONS`, `FILTER_RULES`, `MEMORY_ENTRIES` | all kinds, 5 rule types x 3 operators (+ one deliberately broken regex), memory statuses active / stale / tempConsumed |
| `USERS`, `ROLE_INFO`, `ORG_TEMPLATES`, `AUDIT_EVENTS`, `BACKUPS`, `LIBRARY_FILES` | admin and library data (retention days left, WAL flag) |
| `WIZ_QUERY_TYPES`, `wizTypesFor(...)`, `WIZ_PRESETS` | the 12-type registry with capability flags; **every selector derives from it** |
| `NOTIFICATIONS`, `ACTIVITY`, `SHORTCUTS`, `PALETTE_ENTRIES` | shell content (bilingual `{he, en}` via `loc(text, lang)`) |

Selectors (`selectors.ts`): `riskScore` (weights 4/3/2/1, info and dismissed findings score 0), `riskTier` (20/40/70, mock-only assumption), `riskBreakdown`, `countBySeverity|Category|State|Owner|ScanStatus`, `groupBySeverity`, `sortBySeverity`, `filterFindings` (acknowledged hidden unless asked), `summarize`, `scanDue`. Counts and risk are **derived, never hard-coded**: the current report scores 55 (tier 3).

### Global shell
`RootLayout` mounts `TooltipProvider`, `DialogHost`, `ToastHost`, the command palette (Ctrl/Cmd+K or the topbar search trigger; items from the fixtures), and the shortcuts help (profile menu or `?`). The topbar shows a sample save status and a notifications bell with a popover. Use `confirm()`, `alert()`, `toast()` from `src/kit/overlays` anywhere; never mount your own host.

### Screenshot and axe harness
Start the server (`npx vite --port 5176 --strictPort`), then:

```
node scripts/screens-shoot.mjs --port 5176 --only report,login --themes light,soft,dark --langs he,en \
     --states default,empty,loading,error --density comfortable,compact --axe --out <dir>
```
| Option | Meaning |
|---|---|
| `--only` | comma list of screen ids, areas (`report`) or owner groups (`products`); default all 23 |
| `--paths` | extra routes (`_screens,_kit/layout`); alone it shoots only those |
| `--themes` `--langs` `--states` `--density` | comma lists (`light|soft|dark`, old ids accepted); defaults `light` `he` `default` `comfortable`; states also allow `readonly` |
| `--axe` | run axe (wcag2a/aa, 2.1, 2.2, best-practice) per shot; `--strict` exits 1 on serious/critical |
| `--out` | default `.plan/ui-upgrade/phase2`; shots go to `<out>/shots/<area>-<id>-<theme>-<lang>-<state>[-compact].png`, summary to `<out>/screens-shoot-report.json` |
| `--concurrency` | parallel pages (1-6, default 4); one shared browser, one context per theme/lang/density |
| `--list` | print the registry and exit |

Prefs are injected through `cspm2_theme|lang|density` in localStorage before load; motion is reduced for stable shots; the viewport grows to the full height of `<main>` (the shell scrolls `main`, not the page). The report also lists console errors per page.

## Scroll containment check
The app shell clips to the viewport and `main` is the only vertical scroller (it is `relative` + `overscroll-contain`, and wheel events over the sidebar/topbar are forwarded to it). Guard against regressions with a dev server running: `node scripts/check-doc-overflow.mjs <port>` fails if any of the 23 screens makes the document itself scrollable (typical cause: a `sr-only`/absolutely positioned element outside a positioned ancestor).

# Framework spike: React 19 + TanStack (Phase 0 deliverable)

Setup: Vite 8, React 19.3, TS strict, Tailwind v4, TanStack Table 9.3 + Virtual 3.14, Radix, Zustand. Browser: Edge 158 headless, 1440x900.
Workload: `/_spike`, 3,000 synthetic findings, sortable columns, checkboxes, sticky header, severity groups, detail pane, J/K/X keys.
Harness: `frontend/scripts/spike-measure.mjs`; raw JSON in `.plan/ui-upgrade/phase1/spike-results-*.json`; shots in `phase1/shots/`.

## Measured (production build via `vite preview`; dev-server numbers in brackets)
| Metric | Comfortable (56px) | Compact (36px) |
|---|---|---|
| Spike route ready (nav to 2 rAF after render) | 1006 ms (844) | 307 ms (572) |
| Component render + commit, 3,000 rows | 181 ms (225) | 100 ms (175) |
| Generate 3,000 findings | 13 ms | 8 ms |
| Scroll stress, 3 full passes of 168k px in ~3 s each | 59.9 fps, p95 16.8 ms, 1 frame >25 ms (dev: 53.7 fps, p95 33 ms, 60 frames >25 ms) | 60 fps, max 17 ms (dev: 53 fps) |
| Long tasks during stress | 0 | 0 |
| DOM nodes / rows in DOM (of 3,000) | 368 -> max 497 / 22 -> 31 | 476 -> 599 / 30 -> 39 |
| JS heap after stress | 8 MB (dev 34 MB) | 7 MB |
| 100 x `j` (incl. Playwright round trip) | 4.3 ms per key | 4.1 ms |
| Sort by title / select all 3,000 | 35 ms / 20 ms | 34 ms / 20 ms |

First-contentful-paint reported 0 in two runs (not trusted, ignore). The ready times include cold module load of the lazy Spike chunk; the first run is slower than the second.

Bundle (prod): entry JS 445 KB raw / 140 KB gzip (react-dom, router, query, radix menu, zustand, i18n JSON); Spike chunk 90 / 26 KB (Table+Virtual); Kit 4.4 / 1.4; CSS 27.7 / 7.3 KB. Total JS 546 KB raw / 171 KB gzip. Fonts (not in JS) ~112 KB woff2, loaded by unicode-range. Entry is on the heavy side: acceptable for an internal desktop tool, not yet tuned (no further splitting tried).

## axe-core (wcag2a/aa, 2.1, 2.2 AA + best-practice)
24 runs: 3 themes x he/en x {`/_kit`, `/_spike` with a selected row, `/_spike` grouped, shell}. Final: **0 violations of any impact**. First pass found 2 real issues, both fixed: `label-content-name-mismatch` (theme button aria-label did not contain its visible text) and `scrollable-region-focusable` (`<main>` scrolled but was not focusable). Not covered: open dropdown state (screenshot checked by eye only), dialogs (none built yet).

## Contrast gate (`npm test`, `node scripts/contrast.mjs`)
369 pairs (123 per theme: text/muted/subtle/heading on 7 surfaces, accent, status, severity text/bar, tiers, focus ring, control border, sidebar). Lowest ratios: text 4.78 to 5.09, severity chip 6.35+, tier 3.62 (non-text >= 3), focus ring 4.99+. The gate caught 2 tokens inherited from the explorations (calm `border-input` 2.97, studio `sev-medium-solid` on base 2.66), fixed by darkening. Also proven to fail: set studio `--text-muted: #9aa3b8`, 8 violations, test red; restored.

## DX notes (what was awkward)
- Tailwind v4: resetting the default theme (`--color-*: initial`) is right for token discipline, but it also removes `rounded-s-*`/`rounded-e-*`; I added `@utility` entries. A theme var cannot reference a same-named raw var, so radius/shadow use utilities instead of `@theme`.
- `stylelint-use-logical@3.0.0` peer range (`> 18`) rejects Stylelint 18.x; replaced with `property-disallowed-list` (works, tested).
- TanStack Table 9 is a new API (`tableFeatures`, `useTable`, per-feature registration): well typed, compiled first try, but docs are thin outside the bundled skill files. Virtual + React Compiler lint: `useVirtualizer` trips `react-hooks/incompatible-library` (one disable, component just not auto-memoized).
- Real bug caught by screenshot, not by tests: group headers with duplicate React keys in a transient "grouped but unsorted" render left stale rows. Fixed by unique keys and setting sort and group in one event.
- Vite 8: `vite preview` needs `isPreview` to honour `base: '/app/'`.

## RTL/LTR gotchas hit
Hebrew content inside an English UI rendered LTR until `dir="auto"` on content paragraphs; English titles in RTL need `<bdi dir="auto">` plus flex start alignment; a path like `/_spike` in Hebrew text scrambles unless `.ltr`; the keyboard focus ring needs its own colour on navy chrome (`--sidebar-focus-ring`); Radix menus/toggles need `DirectionProvider`; directional icons need `flip-rtl`.

## Verdict: **GO for React**
Virtualized 3,000-row list holds 60 fps in production, DOM stays under 600 nodes, heap under 10 MB, 0 axe violations, and Radix primitives are RTL-correct. Risks to carry: entry bundle (140 KB gzip) should be watched/split; dev-mode scrolling is visibly worse (53 fps) than production; TanStack Table 9 is young (pin versions). No reason to consider Svelte.

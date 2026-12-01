# Products group: legacy parity map (Phase 2 mocks)

Screens: `products-registry`, `product-versions`, `product-compare`, `product-memory`, `product-scans`, `product-settings`.
Legacy baseline: `static/js/src/products.js`, `pipeline.js`, the product picker / compare picker modals, the memory backend (no UI today).
Status values: **kept** (same capability, new control), **improved** (kept plus an approved improvement), **new** (gap G1/G2/G3), **dropped (reason)**, **not placed here** (lives on another screen group).

| # | Legacy capability | New control | Status |
|---|---|---|---|
| 1 | Products grid / list toggle, choice remembered (`products-view-mode`) | Registry: segmented control (cards / list); persisted in the **same** localStorage key and values (`grid` / `list`), so the stored choice survives cutover | kept |
| 2 | Product CRUD: create / edit form (name, owner, owner email, environment, scan frequency, subscription IDs) | Registry: "New product" primary action and per-card menu "Edit" open a **Drawer** form (no navigation away); same fields live inline on the Settings tab | improved (inline validation per field, dirty-close guard, multi-input with per-ID validation: format, length, duplicates, paste a list) |
| 3 | Delete product (confirm) | Registry card/row menu and Settings danger zone; **admin only**; registry uses a danger confirm, Settings requires typing the exact product name and lists what is deleted (versions, memory entries, scan records) | improved |
| 4 | Product timeline (versions list per product) | Versions tab: vertical timeline, newest first, tier-coloured dot on the rail, current version marked | kept |
| 5 | Save as version, Major / Minor, notes | Versions tab "Save a version" card: Major / Minor with the **next version number previewed** on both options, notes (300 chars), summary of what is saved (findings, risk); saves as a draft | improved |
| 6 | Product picker modal when saving a version | Not needed: the product is the page context (switcher in the header). The Report-core export screen owns "save to a product" | dropped (context replaces the picker) |
| 7 | Version row: load into the report | Row button "Load"; confirm dialog states that unsaved report data is replaced (#9); hidden for viewers | kept |
| 8 | Version row: compare | Row button "Compare" opens the Compare tab with the pair preselected (row vs its predecessor; for the oldest version, vs its successor) | kept |
| 8b | Version row: download JSON | Row menu "Download JSON" (mock: toast) | kept |
| 8c | Version row: export PDF | Row menu "Export PDF"; for drafts the menu item and the toast state that the PDF carries a draft watermark | kept |
| 8d | Version row: publish (confirm) | Row menu "Publish version" (writers); confirm explains immutability (cannot edit or delete, becomes baseline for comparisons and trend); afterwards the row shows the lock badge | improved |
| 8e | Version row: delete | Row menu "Delete" (admin only). Draft: danger confirm. **Published: blocked** with an alert that shows the API's 409 message ("published versions cannot be deleted") and a hint to save a new version; nothing changes | improved |
| 9 | Unsaved-data warning before loading a version | Danger confirm "Replace and load" with the two explanatory lines | kept |
| 10 | Risk trend chart (needs at least 2 versions) | Versions tab "Risk trend" card: last 6 **published** versions, points coloured by risk tier, dashed tier guides, delta vs previous published version; fewer than two published versions shows a hint instead. Time direction is documented under the chart: oldest at the inline-start edge (right in Hebrew, left in English) | improved |
| 11 | Diff panel between two versions | Compare tab: baseline / target pickers (all versions, draft or published), swap button, 5 summary cards (added, removed, changed, unchanged, risk A to B) and tabbed Added / Removed / Changed lists with severity badges, search, severity chips, link to the finding | improved |
| 11b | Diff: field-level changes | "Changed" rows list each field as before, arrow, after (severity, priority, exception, affected resources, note); severity up / resources up are marked bad, down good, also spelled out for screen readers | new detail |
| 12 | Diff AI narrative | Compare tab narrative card: shimmer while loading, text when ready, **card hidden silently when the request fails** (`?narrative=failed` demonstrates it; also `?narrative=loading`) | kept |
| 13 | Risk delta semantics | Risk card and delta: lower is better, a drop shows the green "improvement" arrow, swapping the pair turns the same number red ("worsening") | kept (semantic, not directional) |
| 14 | Baseline comparison (current report vs a baseline) | Compare tab with the latest draft as target and a published version as baseline (default pair). Loading a baseline **file** into the report (`btn-import-baseline`) is a Library / Export capability | partly here, file import not placed here |
| 15 | "Start new check" (prefills the Wiz import for the product) | Versions tab header action "Start new check" navigates to `/mock/report/wiz-import?product=<id>&prefill=1`; hidden for viewers | kept |
| 16 | Risk-tier colours | Everywhere through the kit `RiskTierBadge`, `Card edge={{tier}}`, tier-coloured chart points; the four tiers with text labels, never colour only | kept |
| 17 | Pipeline status per product (overdue, due this month, ok, no scans) | Registry: scan `StatusBadge` on every card / row, "Scan overdue" filter chip with count, sort by oldest scan; Scans tab: next-due card | kept |
| 18 | Pipeline scan into a draft | Scans tab "Start scan" opens the new-scan modal: subscription multiselect, optional query types (G6, all 12 from the shared registry), live per-type progress with timers, result summary | kept / improved |
| 19 | Scan finished: nothing happens ("open the draft" TODO) | Result modal and history row: "Open draft vX" and a link to the resulting version (versions tab, row highlighted via `?focus=`) | new (G3) |
| 20 | Scan says "done" even with failed query types, excluded-by-rules and skipped rules ignored | Result view: explicit **partial** state (warning banner), fetched / imported / **excluded by rules**, skipped rules with reasons, rules-load-failed banner, every query type with its own status and error message | new (G2) |
| 21 | Product Memory (backend only, only an "unmatched" warning) | Memory tab: carry-forward banner (exclude vs acknowledge vs temporary consumed once, rule key first then title fallback), table (entry title, rule key mono, subscription, kind, source, reason, created by, status chips active / stale / temporary-consumed / loosely matched, last seen), search and filters (kind, source, and ONE status filter with counts: All / Active / Stale / Temporary consumed / Loose match), edit reason, mark reviewed (loose to confirmed), expire / remove with a confirm that states the finding reappears as active, bulk "Remove N selected" acting on exactly the selection (confirm lists the status split; danger when an active entry is included), dismissible stale clean-up banner that applies the Stale filter, selects them and focuses the bulk bar (revision 1; replaces the old hidden "select stale" link), detail drawer with history | new (G1) |
| 22 | Owner email | Stored in the product form and shown in Settings; Settings has a "Notifications: coming soon" card with an honest info banner and **no** toggles | kept (G13 deferred) |
| 23 | Role gating (viewers saw write controls and got 403) | `?role=viewer` / `?state=readonly`: no New / Edit / Delete / Save version / Load / Publish / Start scan / memory edit; Settings fields disabled; delete product and delete version admin-only | improved |
| 24 | Empty / loading / error | Every screen honours `?state=` (onboarding empty state on the registry, tailored skeletons, shared error banner with retry) | improved |

## Honest gaps and assumptions

- **Registry "open timeline" for a product created in the mock**: the product header (`ProductLayout`, shared) reads the fixtures, so a freshly created product opens with the current product's header. Registry, Settings and the store behave correctly; only the shared header cannot know the new product.
- **Memory "kind"** is derived from `source` (`delete` = exclude, `exception` and `manual` = acknowledge, `temp_excepted` = temporary) because the fixtures carry only the source. The real API field must be confirmed.
- **Memory "title"** is looked up from the findings fixtures by normalised rule key; real entries need a stored title.
- **Compare** for version pairs without a fixture uses a deterministic synthetic diff (`src/mocks/ext-products.ts`), so every product with two versions is demonstrable.
- **Subscription IDs validation** (letters, digits, `. _ / : -`, max 128) is an assumption; GCP project ids, AWS account ids and Azure GUIDs all pass.
- **Download JSON / Export PDF / Load into report** only show a toast (and navigate for "Load"); no file is produced.
- **Not placed on these screens**: G7 risk-score breakdown popover (report Review), G4 regression-trend text (Review), baseline **file** import (Library), per-product audit-log link (G8, Admin).
- **No unsaved-changes route guard** on Settings (the router has no blocker in the mock); the Registry drawer does guard a dirty close.

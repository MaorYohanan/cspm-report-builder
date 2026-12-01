# Parity map: import-export group (overview, report-wiz-import, report-export, library)

Baseline: the legacy app as described in `.plan/ui-upgrade.md` section 3 plus the task brief. The legacy source files (`dashboard.js`, `pipeline.js`, `wizi.js`, `export.js`, `cloud-manager`) were NOT re-read line by line for this table; anything the brief or the plan lists is mapped, anything outside them is not covered. "new" = approved improvement (G-number) or addition. All screens are client-side mocks over fixtures.

Query-string hooks used by the mocks: `?state=default|empty|loading|error|readonly`, `?role=`, `?mode=bulk|by-id|query`, `?wiz=connected|unreachable|rate-limited` (Wiz connection), `?pdf=fail` (forces a PDF export error).

## 1. Overview (`/mock/overview/dashboard`) = old dashboard + pipeline

| Legacy capability | New control | Notes |
|---|---|---|
| Dashboard: risk score KPI | Risk card (value, tier badge, delta vs previous published version, TierGauge) | |
| Dashboard: critical/high/medium/low KPIs | Four severity cards with delta, sparkline, points-of-score hint; each links to Findings `?severity=` | Deltas and sparklines are fixture-derived (2.0 to 2.1 diff); the real API must return previous counts |
| Dashboard: severity donut | Severity distribution (stacked bar + legend with counts and percentages) + "not counted" panel (excluded / acknowledged / temporary) | Donut replaced by the kit DistributionBar (accessible, token-coloured); the dismissed split is new |
| Dashboard: findings-by-category bars | Findings by category (BarList, single hue, six largest) | The old 6-colour bars are intentionally gone |
| Dashboard: recent activity | Recent activity card (8 rows, each links to where it happened) | |
| Dashboard: risk trend | Risk trend by version (LineTrend); time direction documented under the chart (reading direction: oldest at inline-start) | |
| Pipeline: KPI cards that filter the table | Status chips with live counts (all / overdue / due this month / ok / no scans), single-select | The KPI strip itself shows risk and severities; the pipeline status KPIs became the filter chips |
| Pipeline: scan-due table (product, status, last scan, risk, owner, env, frequency) | Scans table with all those columns, urgency sort, status detail ("29 days late"), product links to the product page | |
| Pipeline: scan modal | New-scan dialog: subscription multi-select (all fixtures, product ones preselected), query types (G6, collapsed), per-type progress with timers, cancel | |
| Pipeline: scan result "done" | Result summary: findings fetched, excluded by rules (+ link to Filter rules), added to draft, skipped rules (G2), per-type list with errors | |
| Pipeline: failed types hidden behind "done" | Explicit PARTIAL state (warning banner, failed types named with error), FAILED state (danger, no draft button), "retry failed types" | G2 |
| Pipeline: dead end after scan | "Open draft x.y" button (G3) | |
| Pipeline: overdue badge + toasts | Header badge "N scans overdue" with the same number as the sidebar badge; completion toasts (done / partial / failed) | After a mock scan the table row turns OK but the sidebar badge (shell, static) is not updated: shell gap |
| Risk score "why" | Breakdown popover: weights 4/3/2/1, count x weight, dismissed score 0, tier thresholds with the current tier marked | G7 |
| (none) | "Continue your report" hero (product, version, mini stepper with states, last save, Continue / New report) | new |
| (none) | Onboarding card for an empty install; skeleton shaped like the page; error banner with retry | new states |

## 2. Wiz import (`/mock/report/wiz-import`)

| Legacy capability | New control | Notes |
|---|---|---|
| 4 sub-tabs | One page, segmented control Bulk / By ID / Filtered query (`?mode=`), modes stay mounted so state survives switching | |
| Connection status | Chip: connected / unreachable (retry re-checks) / rate limited 429 with Retry-After countdown; fetch and import disabled meanwhile | `?wiz=` hook |
| Subscription picker | Combobox with async autocomplete (debounced, loading and empty rows), shared by the three modes | |
| Exclude-rule link | "Filter rules" link with the active-rule count (to Governance), also in the bulk results summary | |
| Bulk: 12 query types | Registry-driven selector with capability tags (ignore in Wiz / no ignore / no find-by-ID / path field); non-bulk types would show disabled with the reason | G5; every fixture type is bulk-capable today, the disabled path is covered by logic but not visible |
| Bulk: defaults (High+Critical, vulnerability filters on) | "Fixed defaults" note in the run card | |
| Bulk: start fresh vs keep existing | Mode dialog (keep default, fresh) then a second danger confirm for fresh | |
| Bulk: run + progress | Per-type progress bars, skeleton rows, live region | |
| Bulk: results per type | Collapsible cards (sort, paging 8, per-card selection), expand/collapse all, select all/none, import selected | |
| Bulk: excluded-by-rules count | Summary line with link to the rules | Mock number derived from the registry rows |
| Ignore in Wiz | Per-row button, shown only when the registry says `ignoreInWiz` (hidden for networkExposures, malware, inventory, secrets, EAPM, EOL, SSC), confirm states that Wiz itself changes | G5; tested against the registry |
| By ID | Input (short id / UUID / rule id, validated), optional subscription (shared), fetch with skeleton, result card, import, ignore | Not-found and invalid states designed |
| Filtered query | Type select (registry `manual`), severity and status chips, limit, fetch, load more, results table | |
| Presets | Select to load, save via the kit prompt (duplicate check), delete via confirm | A preset with several types loads the first one (the mode is single-type) |
| Smart-template popup | Offer dialog: planned templates, per-finding yes/no, before/after preview; import with / without / cancel | Template texts are fixture content in `ext-import-export.ts` |
| Auto-fill / AI enrichment | Floating card with live region and progress, then toast | |
| Memory carry-forward | Toast + panel (matched / loosely matched / unmatched) with link to product memory | Spread is deterministic mock logic |

## 3. Export (`/mock/report/export`)

| Legacy capability | New control | Notes |
|---|---|---|
| PDF export, Golden 5, severity sort, language | One primary PDF card: Golden 5 switch, sort switch, he/en segmented control, page and size estimate, draft-watermark note, spinner on the button, error toast with retry (`?pdf=fail`), no-findings guard (`?state=empty`) | |
| Preview | Paper cover + page strip beside the card; "Full preview" dialog with page navigation | Paper uses surface tokens, so it is dark in the Command theme (no paper token) |
| ZIP, interactive HTML, CSV, XLSX | Secondary format tiles (download with simulated generation) | |
| JSON config download + load | JSON tile: download and "Load JSON" file picker | |
| HTML preview / download | HTML preview tile (open mock, download) | |
| Save as product version | Product picker dialog, Major/Minor with computed next version, draft/published, pre-publish checklist (warnings from the report, blockers computed), publish confirm stating immutability | New: blockers and warnings split; the real rule set needs backend input |
| Save to server | Prompt for a file name, appears in history and Library | |
| Import CSV / load baseline | Two file pickers with success toast; baseline chip with remove | |
| (none) | Recent outputs list with days left and link to the Library | new |

## 4. Library (`/mock/library/files`)

| Legacy capability | New control | Notes |
|---|---|---|
| Server saved states | Tab "Saved states": load (confirm), download, delete (confirm) | |
| Server outputs | Tab "Outputs": icon per type, date, size, days left, download, delete (confirm), paging 8 | |
| Upload JSON / import CSV / baseline load | One drop zone (JSON to states, CSV to outputs) | Baseline load lives on Export; the drop zone does not distinguish baselines |
| Silent 30-day deletion | Retention notice with the days left of the next file + per-row countdown badge, warning under 7 days | G9 |
| (none) | Search, type filter, bulk select with a bar and a confirm, empty-library card with the drop zone, no-match state, error banner | new |

## Not placed / dropped

- Legacy toasts polling for overdue scans: shown once per mock scan, not polled (no backend).
- Dashboard donut: replaced by the stacked bar, see above.
- Baseline comparison result view (what the baseline diff shows) belongs to the Review/Compare screens, not here; only loading it is covered.
- Anything in the legacy files that neither the plan nor the brief names was not checked.

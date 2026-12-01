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

## 2026-12-01 corrections (mock-correction pass, area W2: Wiz import, Export, Library)

Source: `parity-audit/B-wiz-import.md`, `C-review-export.md`, `E-admin-shell.md` (Library rows), `decisions-2026-12-01.md`. The legacy code was re-read this time (wizi.js, exclude_rules.js, builtin-exclude.js, export.js, backend wiz.py / files.py). Claims above this section that contradict it are superseded.

### Wiz import (B1-B17)
Changed:
- **Exclusion is real.** `mocks/ext-import-export.ts` applies the user rules (`matchesUserRule`: title, category, title+path/resource/namespace, legacy `path`, an invalid regex is skipped) and the built-in filter (`isBuiltInExcluded`: excessive access, remediation DELETE_PRINCIPAL, Google default service account) to raw rows. Bulk and single query flag excluded rows (dimmed, reason badge, not selectable); single query also hides rule matches at display time (legacy). The bulk summary and the query footer show computed counts ("by your rules", "by the built-in filter"); the fake 40% is gone. The built-in filter is an always-on row in the bulk run card.
- **By-ID keeps the legacy behaviour:** no rules, no built-in filter, no dedupe, no smart templates, no memory step; the page says so in a banner and by-ID rows are never flagged.
- **Bulk:** nothing selected by default (also after the fetch); subscription REQUIRED (no "All subscriptions"; the run is disabled with a reason); "All" skips software supply chain, which is labelled "Not scoped to a subscription" (Wiz has no field; the mock ignores the subscription for it); an "N selected" confirm before import (per-type counts, keep/fresh, partial-run warning); a per-type failure banner with the failed types and a retry of just those (hook `?bulk=partial|fail`); a partial run tells the memory step not to mark entries stale (stale-guard note in the memory panel).
- **Query form** is driven by `WIZ_FILTER_CAPS` (mocks/wiz.ts): per-type severity values (including NONE / INFORMATIONAL / INFO), CSPM "Result" (default FAIL), EOL default includes Medium, no severity or status for network exposures and software supply chain (the reason is shown instead of chips). A type change resets to the type's defaults. Results are sorted by rule id; every row has a detail line (rule id, CVSS, exploit/fix, fixed version, package, region, result, principal + remediation, ports, EOL date, data class, path).
- **Registry fixed from the backend:** categories = `_QUERY_TYPE_TO_CAT` (NEXP; EOLM for inventory, EOL and SSC; HSPM for malware; `issues` is dynamic, each fixture row resolves its own category), `supportsPath` only secretInstances and malwareFindings, `ignoreInWiz` = issues + `_PATCH_IGNORE` + `_FLAT_IGNORE` (10 types), `findById` true for all 12 (the route tries all 12).
- **By-ID:** free text allowed (the format is a hint), a paged list of 5 with import per row, ignore per row where the registry allows.
- **Subscription field:** free text (a "use the typed text" suggestion), ids only while the pick equals the typed text (`pickedProject`), an unresolved warning (results unfiltered) in the bar and above the results; suggestions are filtered in the browser (the list endpoint has no search).
- **Presets** persist in `cspm_wizi_presets` in the legacy shape (`name, queryType, project, projectId, subscription, severity[], status[], limit`) and restore type, filters, subscription and limit. A browser without the key shows the demo seed. `project` / `projectId` are preserved, not edited.
- **Limit** is kept with the legacy values (10/50/100/200/500) because presets store it, with an honest hint: the server returns the whole result set. The client-side slice and "load more" were removed.
- Not-configured state (`?wiz=not-configured`), per-fetch error states with retry (`?fetch=error`), optional ignore reason (cancel aborts).
- **AI enrichment is opt-in:** after an import a card offers it; the copy says the finding text goes to Gemini (with the model name); it is disabled with a reason when `useAiSettings.aiEnabled` is false. Nothing runs automatically any more.

Deliberate drops and deferred:
- Docker / file:// message (B20): dropped, a React app is always served.
- Query-mode default selection stays "nothing" (legacy: all ticked): same over-import reasoning as bulk. It was not in the decision list, so it is noted here.
- Dedupe and aggregation outcomes (updated / consolidated / skipped counts, VULN>5, EOL, VPC and malware merges), autosave and jump to Findings after import, the auto-fill report-details banner, the namespace line, Reference lines (B12): they belong to the ported import library, not to the mock screens. For `phase3-wiring-spec.md`.
- Silent Wiz filter drop on a 400 (B19): needs a backend flag, deferred.
- Bulk card page size and per-card select-all-across-pages (B18): not done (low).
- The add-rule-from-finding dialog (B17) lives in `report/_parts/Dialogs.tsx` (area W1) and the legacy `path` rule type in governance (W4): not touched here.

### Export (C1-C22)
Changed:
- The options (language, severity sort, Golden 5, regression chapter) are read and written only through `useExportOptions()`; the local copies are gone. The severity sort default is OFF (legacy).
- **Golden 5 is automatic and read-only:** a switch plus a read-only list of the five findings the builder will pick (the first five non-excepted by severity, stable order). No pin, reorder or exclude.
- **Regression chapter:** one switch with the legacy rules in the copy (stored versions only, minor versions, baseline = highest published below, only when excepted findings returned, an AI failure degrades to the table, never blocks) and an explicit note that this PDF does not include it (the legacy main PDF never did).
- **Draft watermark copy** now says what the code does: only the preview, the HTML download and the PDF of a stored draft version carry it; the main PDF and the ZIP are exported without it.
- **Viewer role:** PDF, ZIP, HTML and XLSX are disabled with notes; CSV, JSON and the preview stay enabled. The JSON configuration download stays enabled with no findings. Library "Load" stays enabled for viewers.
- **VersionCard rebuilt** on `lib/versioning.ts`: saving always creates a draft; publishing is a second confirmed step (immutability + warnings count); an open draft shows "Update draft vX" and hides Major / Minor with the 409 explanation; the next version comes from the product's latest version and a minor rolls over after x.9; notes up to `VERSION_NOTES_MAX`. Readiness blockers still gate the publish step only.
- **Errors and size:** copy for 400 / 403 / 413 / 500 per format (`?fail=<status>`, `?pdf=fail` = 500); a warning before the 20 MB cap (`?payload=near|over`; over is refused with the 413 text). The whitelist of the payload itself stays SPEC.
- **Copy:** ZIP hint (report.pdf + findings.json, no HTML), acknowledged findings hidden in PDF / HTML / ZIP / XLSX but kept in CSV / JSON / saved states, "sort off = grouped by category", the CSV import-back caveat, the interactive HTML is always Hebrew, an English-report note (some PDF headings stay Hebrew), excluded findings stay as full cards.
- Overwrite confirm before a JSON load and a CSV import (CSV: no duplicate check, rules or memory).
- History card: PDFs only (only the PDF is stored), no date and no days-left badge; the retention line is "cleanup at server start by CLEANUP_DAYS". ZIP / HTML / XLSX / CSV / JSON no longer add history entries. "Save to server" no longer asks for a name (the server assigns `state_<12hex>.json`).

Dropped:
- **Baseline-JSON comparison chip and button** (C16): Review compares published versions only and nothing consumed the chip; the legacy never fed it to the PDF either.
- The PDF generator, `templates/`, `pdf_service.py` and the golden test were not touched; Export still calls the current generator unchanged (mock timers stand in for the calls).
- Not done here (SPEC or other owners): the AI model picker and `ai_enabled` gating of the Review AI buttons (shared `aiSettings`, W1), the `cspm_has_exported` fourth stepper step, autosave / restore, the category-mode ordering tied to the Findings list sort (documented in the sort hint), the backup copy "what is not in a backup" (Backup screen belongs to W4).

### Library (E19, E20)
- Columns and search only use what `list-states` (id, filename, client, reportDate, size, corrupted) and `list-outputs` (filename, size, type) return. The endpoints return no modified time, so there is no date and no countdown. Upload is JSON only (50 MB, the server cap). Retention copy: cleanup only at server start, `CLEANUP_DAYS` (default 30), saved states are never auto-deleted.
- Viewers can load a state (client side) but not delete or upload. Bulk delete is a throttled loop (one request at a time, progress in the selection bar); a simulated 429 (`?rate=429`) stops it and leaves the rest selected.

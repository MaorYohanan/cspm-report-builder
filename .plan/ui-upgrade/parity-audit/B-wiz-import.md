# Parity audit: B. Wiz import and exclusion/suppression

Method: legacy read first (wizi.js in full by function, wiz-reference.js, exclude_rules.js, builtin-exclude.js, rule-dialog.js, pod-namespace.js, index.html Wiz/rules panels, backend wiz.py / wiz_service.py / exclude_matching.py / queries.py), then new code (`frontend/src/screens/report/WizImport.tsx` + `_parts-import/*`, `screens/governance/FilterRules.tsx` + `_parts/*`, `screens/report/_parts/Dialogs.tsx` FilterRuleDialog, `mocks/wiz.ts`, `mocks/ext-import-export.ts`, `mocks/types.ts`). parity.md claims were checked against code, not trusted. `exceptions.js` has nothing import-related and was not audited. Pipeline/overview scan screens are out of scope (area A), except where they share the exclusion logic.

Legacy facts that shape the audit (verified):
- wizi.js has THREE import paths, not two: single query (`wiziImportBtn`, wizi.js:1121), bulk (`importSelectedBulkFindings`, wizi.js:3739) and by-ID (wizi.js:1658-1764, direct importer call, NO exclusion / built-in filter / dedupe / memory / templates).
- Single and bulk are NOT symmetric: single hides user-rule matches at display time (wizi.js:1015-1017) and again at import; bulk filters only at import (wizi.js:3763-3781). Dedupe by title exists in both; `_wizSourceId` skip + "N duplicates skipped" only in bulk (wizi.js:4190); VPC-firewall and malware aggregation and EOL+inventory merge only in bulk (wizi.js:3813-4173).
- Built-in filter (unused Google default service accounts) runs at import time in both paths (wizi.js:1140, 3769).

## Summary

Counts below are of rows in the capability table (see end of file for the grep-derived totals line).

67 legacy capabilities: COVERED 16, COVERED-DIFFERENTLY 22, DROPPED-DOCUMENTED 3 (2 of them with an unsound reason), MISSING 23, CLAIMED-BUT-ABSENT 3. NEW-WITHOUT-BACKING: 17 items (see last section). 21 gaps listed (7 high).

Top 5 risks:
1. Exclusion/suppression is not represented as behaviour. Built-in Google-default-SA filter is absent from UI, mocks, registry and both parity docs (MISSING). User rules are "claimed" (bulk summary "excluded by rules") but the number is a fake 40% (`mocks/ext-import-export.ts` `excludedByRulesFor`), no row is ever removed, single-query display-time hiding is absent, and the by-ID path would silently start applying rules it never applied.
2. Bulk run: results are all pre-selected after fetch (legacy: none), per-type fetch failures are not shown anywhere in the import screen (legacy lists them and uses them to suppress stale-memory claims), "All subscriptions" is allowed although the backend returns 400 without a subscription, and SSC added to bulk has no subscription filter in Wiz so it would return unscoped data.
3. Filtered-query form uses one severity/status chip set for every type. Legacy had per-type option sets, a CSPM "Result" filter (default FAIL), and disabled controls for types whose Wiz filter does not support them; the backend maps `status` to `result` for CSPM and Wiz returns 400 for SSC with severity/status. Limit and "load more" have no backend meaning (the route fetches everything when no cursor is sent).
4. By-ID shows only the first match plus "N more matches" text; legacy paginates 5/page with per-row import (the whole point of rule-id search). Free-text search (backend strategy 6) is blocked by the new ID-format validator.
5. Import transformation semantics are not modelled: dedupe-by-title merge, `_wizSourceId` skip, VULN>5 / EOL / VPC / malware aggregation, SECR path merge, resource cap + Reference, namespace line, owner/priority defaults, autosave + jump to findings, and the per-query-type category map. The registry's `category` column contradicts the legacy map (NEXP, inventory, SSC, malware, issues), which changes what category rules match.

## Phase 6 resolution (2026-12-03)

The table below is the status after Phase 6 (S1 + S2a, proof S3 = `frontend/scripts/check-phase6-live.mjs` against a fake Wiz in a real browser, plus the jsdom tests of `frontend/src/screens/report/wizImport.live.test.tsx` and `frontend/src/lib/wiz/*`). The capability table further down is the 2026-12-01 audit as it was written. Status words: CLOSED = behaves like the legacy page; CLOSED-DIFFERENTLY = covered on purpose with a different mechanism (reason given); DROPPED = left out with a sound reason; UNCHANGED = another area owns it; OPEN = still a gap.

Totals of the 67 rows: CLOSED 38, CLOSED-DIFFERENTLY 20, DROPPED 1, UNCHANGED (other area) 7, OPEN 1.

Decisions D1-D6 and the deviations from the plan are in `.plan/ui-upgrade/phase6-plan.md` ("Phase 6 behaviour notes"). Two behaviours worth knowing: (1) the VULN aggregate and the per-name malware findings are not title-merged, so a bulk re-import in a NEW session duplicates them (legacy, plan A6); (2) a report with no content forgets its product on reload, so product memory is skipped with the message "No product is chosen" until the report has content.

| # | Phase 6 status | Evidence |
|---|---|---|
| 1 | CLOSED-DIFFERENTLY | Live chip from `GET /status` (+ `/api/health.wizi_enabled` when the call fails). The total-issues number stays dropped (cosmetic). wizImport.live.test.tsx "live connection"; check-phase6-live S1 |
| 2 | CLOSED | Fourth state "Wiz not configured" with the admin hint, no retry. wizImport.live.test.tsx "not configured"; S1 (server without `WIZI_*`: /status `{enabled:false}`, routes 501, Fetch disabled) |
| 3 | DROPPED | Moot for a served React app (reason unchanged, sound) |
| 4 | CLOSED-DIFFERENTLY | The 429 is the APP limiter (no Retry-After exists). Page: fixed 60 s countdown then re-check. Bulk: PAUSES one window and resumes (legacy aborted the whole run). wizImport.live.test.tsx "429: a FIXED 60 s countdown", "live bulk ... 429"; S4 (limiter forced, pause banner, resume by itself) |
| 5 | CLOSED | wizImport.live.test.tsx "live viewer: read-only"; S11 (OAuth viewer: controls disabled, no editor-only request, server answers 403 on issues / subscriptions) |
| 6 | CLOSED-DIFFERENTLY | The whole list is read ONCE (`GET /subscriptions`) and filtered in the browser (cap 50, name or external id). wizImport.live.test.tsx "live subscriptions and scope"; S2 |
| 7 | CLOSED | Free text allowed ("Use the typed text"); also the fallback when the list cannot load (501). wizImport.live.test.tsx "free text is allowed", "a list that cannot be loaded"; S2 |
| 8 | CLOSED | A picked account sends `subscriptionWizId` / `subscriptionExternalId` / `subscriptionName`; free text sends only the text. wizImport.live.test.tsx "a pick sends its ids"; S2 (request bodies and server log) |
| 9 | CLOSED-DIFFERENTLY | Kit `Combobox`; S "KB" walkthroughs pick the account with the keyboard only (he and en) |
| 10 | CLOSED | Warning banner above the results and in the scope field (query, bulk). By-ID has no unresolved-scope banner (documented deviation). wizImport.live.test.tsx "the server's own `warning`"; S2 (`sub-404`) |
| 11 | CLOSED | Bulk cannot start without a subscription and sends no request; the hint says why. wizImport.live.test.tsx "a subscription is mandatory" |
| 12 | CLOSED-DIFFERENTLY | Unchanged: three modes + link to Governance filter rules |
| 13 | CLOSED-DIFFERENTLY | All 12 types are offered in the manual query (the route supports them); S3 runs every one of the 12 |
| 14 | CLOSED-DIFFERENTLY | The user picks among 12; SSC is labelled "not scoped by Wiz" and narrowed in the browser to the resolved subscription names (D3). wizImport.live.test.tsx "decision D3"; S4 ("All" = 12 types) |
| 15 | CLOSED | Per-type capability table (`WIZ_FILTER_CAPS`): CSPM sends `result` (default FAIL), SSC / NEXP show "no filter". wizImport.live.test.tsx "CSPM filters by Result"; S3 (Wiz-side log: configurationFindings got `result:["FAIL"]` and no `status`; SSC and NEXP got NO filter) |
| 16 | CLOSED | Critical + High default; S3 shows the filter that reached Wiz |
| 17 | CLOSED-DIFFERENTLY | D6: the route returns everything and ignores `first`, so "limit" is a client-side show-N, kept in the preset. wizImport.live.test.tsx "show N" |
| 18 | CLOSED-DIFFERENTLY | Client-side "Show N more" (no request). wizImport.live.test.tsx "shows the first N ..." |
| 19 | CLOSED | Results subtitle "N findings" / "Showing N of M" |
| 20 | CLOSED | Skeleton rows in flight. wizImport.live.test.tsx "skeleton rows show while the request is in flight" |
| 21 | CLOSED | Query, by-ID and every bulk type have an error state with its own message and a retry. wizImport.live.test.tsx "a failure is an error state", "a failed type does not stop the run"; S4 (502 and 500) |
| 22 | CLOSED-DIFFERENTLY | A detail line per type (rule id, CVSS, exploit / fix, fixed version, package, region, cloud, result, principal, ports, EOL date, classifier, path); no click-to-copy and no description tooltip (`lib/wiz/rowView.test.ts`) |
| 23 | CLOSED-DIFFERENTLY | Query keeps fetch order; bulk cards sort by severity / title / resource / newest |
| 24 | CLOSED | Nothing is selected after a fetch (query and bulk); the bulk import shows a count confirm. wizImport.live.test.tsx "happy path ... nothing selected afterwards" |
| 25 | CLOSED | Select all / none and the count on the import button; S5 |
| 26 | CLOSED | Collapsible per-type cards, expand / collapse all |
| 27 | CLOSED-DIFFERENTLY | Unchanged: 8 rows per page, 4 sorts, selection kept across pages |
| 28 | CLOSED | Failed types are named with a retry for just those; they count as failed for the stale-memory guard. wizImport.live.test.tsx "a failed type does not stop the run", "the stale guard"; S4 |
| 29 | CLOSED | Bulk empty state |
| 30 | CLOSED | Per-stage progress + live region "Stage n of N: type". S4, A11Y (bulk running, he and en) |
| 31 | CLOSED-DIFFERENTLY | Mode dialog BEFORE the run + second danger confirm; the report is cleared at COMMIT time (D5), `backup_prev` is written, the toast has an Undo. The Undo cannot undo consumed temporary-memory DELETEs. wizImport.live.test.tsx "start fresh ..."; S10 |
| 32 | CLOSED | Id field with Enter to submit, shared scope |
| 33 | CLOSED-DIFFERENTLY | Explicit "Import into the report" button (safer than the legacy auto-import) |
| 34 | CLOSED | Server-paged list, 5 per page, per-row import. wizImport.live.test.tsx "live by-id: server paging"; S6 (18 matches, page 2 asked from the server, different rows) |
| 35 | CLOSED | The id format is only a hint; free text goes to the route. S6 (short rule id EX-001 through the rule lookup, a UUID, 404 for an unknown id) |
| 36 | CLOSED | Registry `findById` is true for all 12 types (the route tries them all) |
| 37 | CLOSED-DIFFERENTLY | Duplicate-name check and a delete confirm. wizImport.live.test.tsx "presets"; S3 |
| 38 | CLOSED | Reads and writes `cspm_wizi_presets`, addressed by index. wizImport.live.test.tsx "a list written by the legacy page is shown ..."; S3 (the LEGACY app lists the preset the new UI saved) |
| 39 | CLOSED | Type, filters, typed scope and limit are stored and restored (a picked account is not stored: it loads as free text, legacy behaviour). wizImport.live.test.tsx "saving writes exactly the legacy keys"; S3 |
| 40 | CLOSED | Optional reason prompt, cancel sends nothing, notSupported is a message not a success. wizImport.live.test.tsx "live ignore in Wiz" |
| 41 | CLOSED | `ignoreInWiz` = the 10 types of `_PATCH_IGNORE` / `_FLAT_IGNORE` + issues; none for NEXP and malware. wizImport.live.test.tsx "the registry decides" |
| 42 | CLOSED-DIFFERENTLY | D2: a rule-excluded row is SHOWN, flagged and unselectable in the query path (legacy hid it) and the category rule uses the real category. wizImport.live.test.tsx "D2: ..."; S5 (query) |
| 43 | CLOSED | Port of the built-in filter via `@legacy/builtin-exclude`; flagged in query and bulk with a count. wizImport.live.test.tsx "D2: the built-in filter flags ..."; S5 (the same row flagged in both paths); `lib/wiz/pipeline.both-paths.test.ts` |
| 44 | CLOSED | Rules apply to RAW nodes in both paths, real counts, toast "(N excluded by the built-in filter, M by your rules)". wizImport.live.test.tsx "query and bulk exclude exactly the same nodes"; S5 (title rule flags the row in query AND bulk; the rule-excluded title is not imported) |
| 45 | CLOSED | Matcher ported to `lib/wiz/excludeRules.ts` (empty second value never matches, invalid regex skipped); `excludeRules.test.ts`, `filters.guard.test.ts` (only `filters.ts` calls `matchRule`) |
| 46 | UNCHANGED | Governance area (Phase 4), not Phase 6 |
| 47 | UNCHANGED | Governance area (Phase 4), not Phase 6 |
| 48 | UNCHANGED | Governance area (Phase 4), not Phase 6 |
| 49 | UNCHANGED | Governance area (Phase 4), not Phase 6 |
| 50 | UNCHANGED | Governance area (Phase 4), not Phase 6 |
| 51 | CLOSED | The link shows the LIVE count of active rules. wizImport.live.test.tsx "the filter-rules link shows the live count of ACTIVE rules" |
| 52 | UNCHANGED | Findings step (Phase 5), not Phase 6 |
| 53 | UNCHANGED | Governance area (Phase 4), not Phase 6 |
| 54 | CLOSED | Title-key merge ("N findings updated"), no duplicate finding. wizImport.live.test.tsx "importing the same rows again creates no duplicate"; S5 (12 config rows merged into two existing same-title findings, report unchanged in size) |
| 55 | CLOSED-DIFFERENTLY | `_wizSourceId` skip kept, in memory only (never in the autosave), exactly as legacy; so a re-import in a NEW session creates the VULN aggregate and the per-name malware findings again (plan A6, D4: ported, listed). wizImport.live.test.tsx "keeps the source id in memory only"; S5 prints it (+3 after a reload) |
| 56 | CLOSED | Profile table per path (VULN > 5, EOL (+ inventory in bulk), VPC firewall, malware by name, group by rule id), checked against a golden captured from the real legacy code (334 cases, `lib/wiz/build/golden.test.ts`); S5 (VULN aggregate, 33 rows -> 10 findings) |
| 57 | CLOSED | Toast with imported / consolidated / updated / skipped / templates / filtered counts and a "go to the findings" action. wizImport.live.test.tsx "three issues land in the report"; S5 |
| 58 | CLOSED-DIFFERENTLY | Priority defaults (new only), resource cap + Reference, owner, one autosave; the page stays and the toast offers "go to the findings" (no automatic tab switch). wizImport.live.test.tsx "autosave stays byte-compatible"; S5 (the LEGACY app restores the autosave with the same findings count) |
| 59 | CLOSED | `wiz-reference.js` used unchanged; the Reference line (app.wiz.io link) comes with the cap. wizImport.live.test.tsx "the resource cap and the Reference line"; S5 |
| 60 | CLOSED | Namespace parsed from the pod `providerId`, Namespace line merged / synced (`pod-namespace.js` unchanged); S5 (pod finding gets "Namespace: payments") |
| 61 | CLOSED | Registry categories = `_QUERY_TYPE_TO_CAT`, `issues` dynamic (`WIZ_DYNAMIC_CATEGORY`); the builders are golden-tested |
| 62 | CLOSED | Banner after the first fetch / bulk when the report client is empty; only EMPTY fields are filled, only after accepting. wizImport.live.test.tsx "live import: auto-fill of the report details"; S5 (banner seen) |
| 63 | CLOSED-DIFFERENTLY | Offer BEFORE the commit with a preview, per-finding yes / no, Cancel imports nothing; the plan is the real `apply-templates` through `lib/report/templates/plan.ts`; titles are never touched. wizImport.live.test.tsx "smart-template offer"; S8 (before / after text, cancel imports nothing, applied text = previewed text) |
| 64 | CLOSED-DIFFERENTLY | Real carry-forward (rule key first, title fallback, acknowledge, temporary flag, consume with `DELETE ?reason=consumed`, stale strip, stale guard after a partial run); vocabulary: decisions restored / matched loosely / temporary flagged / entries without a finding. wizImport.live.test.tsx "product memory carry-forward"; S7 (exception restored with its reason, consumed DELETE, memory afterwards, audit event `exception.temporary_consumed`) |
| 65 | OPEN | Needs a backend flag (the service retries without filters on a Wiz 400 and says nothing); deferred, not a Phase 6 item |
| 66 | CLOSED | Titles and resources are `bdi dir="ltr"`; A11Y en / he check it on the query rows |
| 67 | CLOSED | The excluded counts are real (see row 44) |

## Capability table

Status tokens: COVERED, COVERED-DIFFERENTLY, DROPPED-DOCUMENTED, MISSING, CLAIMED-BUT-ABSENT. Legacy refs are file:line in `static/js/src` unless a path is given.

| # | Legacy capability | Legacy ref (file:line) | New location | Status | Note |
|---|---|---|---|---|---|
| 1 | Status check on load (enabled flag, total issues) | wizi.js:432-451; backend/routes/wiz.py:115-128 | `_parts-import/connection.ts`, `CommonBar.tsx` ConnectionChip | COVERED-DIFFERENTLY | New chip has connected/unreachable/rate-limited, driven by `?wiz=`; total-issues count dropped (cosmetic) |
| 2 | "Wiz not configured, set WIZI_CLIENT_ID/SECRET" state (enabled=false / 501) | wizi.js:446; wiz.py:119-120,136 | none | MISSING | Most likely first-run state; needs a fourth connection state with admin hint |
| 3 | "Wiz only when served over Docker/http" message (file:// guard) | wizi.js:46,452-454 | none | MISSING | Moot for a served React app; drop with reason |
| 4 | Rate-limit abort in bulk (HTTP 429 -> "חריגה ממגבלת קצב") | wizi.js:3366 | `connection.ts` RETRY_AFTER_SECONDS=30, banner | COVERED-DIFFERENTLY | Backend never returns 429 or Retry-After (wiz.py maps errors to 502/500); see New-without-backing |
| 5 | Role gating: status viewer; subscriptions/issues/bulk/by-id/ignore/rule writes editor; rules GET viewer | wiz.py:116,132,148,258,577,636,950,962,997,1049,1100 | `ctx.ts` canWrite, `viewerNote`; FilterRules `canWrite`, ViewerNote | COVERED | Viewer sees the screens, write controls disabled/hidden |
| 6 | Subscription autocomplete from `/api/wizi/subscriptions` (label, "cloud . externalId" sub-label, match on label/sub/externalId, 50 cap) | wizi.js:278-316,406-430 | `CommonBar.tsx` Combobox + `searchWizProjects` | COVERED-DIFFERENTLY | New: debounced "server" search, cap 8, detail = providerId . cloud. Real endpoint has no search param, list must be filtered client-side |
| 7 | Free-text subscription (typed name not in list; also fallback when the list failed to load; server resolves) | wizi.js:945-948,1123,3245,3354; wiz.py:294-313 | none (Combobox select-only, `filter={false}`) | MISSING | Loses names not in the list and any use when `/subscriptions` fails ("silently fail", wizi.js:427) |
| 8 | Pre-resolved ids (wizId, externalId, name) sent only when the picked name equals the typed name; cleared on edit/clear | wizi.js:66-69,317-322,340-347,393-401,964-968,3354-3358 | `WizProject {id,name,detail}` | MISSING | New scope type carries no wizId/externalId; needed for backend shortcut (wiz.py:295-299) and Reference links (`resolveAccountIds`, wizi.js:4454-4468) |
| 9 | Autocomplete keyboard: ArrowUp/Down, Enter, Escape, outside click, reposition on scroll/resize | wizi.js:351-392 | kit `Combobox` | COVERED-DIFFERENTLY | Kit component, not re-audited here; relies on kit a11y tests |
| 10 | Warning when the subscription could not be resolved (results may be unfiltered) | wizi.js:987-989,3427-3429; wiz.py:503-505 | none | MISSING | Silent over-fetch risk; add a warning banner/toast |
| 11 | Bulk requires a subscription name (empty -> message; backend 400) and Enter in the field starts it | wizi.js:3245-3249,4416-4423; wiz.py:529,590 | `BulkMode.tsx:48` runDisabled has no scope check; "All subscriptions" shown | MISSING | New allows a run the backend rejects; see Gaps |
| 12 | Four sub-tabs: bulk, by-id, filtered query, exclusion rules | index.html:744-748 | `WizImport.tsx` SegmentedControl (3 modes, `?mode=`) + link to Filter rules | COVERED-DIFFERENTLY | Rules moved to Governance; link + active count kept in `CommonBar` |
| 13 | Manual query-type list (10 options: no EOL, no malware; SSC labelled "EOL") | index.html:809-820 | `QueryMode.tsx` registry `manual` (all 12) | COVERED-DIFFERENTLY | Backend `/issues` supports all 12 (wiz.py:318-452); EOL/malware in manual are new |
| 14 | Bulk runs a fixed list of 11 stages (issues, CSPM, VULN, HSPM, DSPM, SECR, EAPM, NEXP, inventory, EOL, malware; NO SSC) | wizi.js:3262-3274 | `BulkMode.tsx` + `TypeRegistry.tsx` (user picks among 12) | COVERED-DIFFERENTLY | Per-type choice is backed by `bulk-fetch-single`; SSC in bulk is unscoped (queries/build_bulk_filter: no SSC subscription field, wiz_service.py:607) |
| 15 | Per-type severity sets and status sets (CSPM = "Result" PASS/FAIL/ERROR/NOT_ASSESSED default FAIL, label switch; NONE/INFO values; EOL default includes Medium; only issues default Open+In progress) | wizi.js:76-143,146-222,226-270 | `QueryMode.tsx:33,127,135` single `SEVERITIES` and `WIZ_STATUSES` chips for every type | MISSING | Backend sends `status` as `result` for CSPM (wiz.py:321-322); SSC rejects severity/status (wiz.py:435-440); NEXP has neither |
| 16 | Default filter: Critical+High | wizi.js:148-149 etc. | `QueryMode.tsx:32` | COVERED | |
| 17 | Fetch "limit" 10/50/100/200/500 | index.html:856-864; wizi.js:943; wiz.py:266 | `QueryMode.tsx:15` LIMITS 10/25/50/100 | COVERED-DIFFERENTLY | `first` is ignored by the route when no cursor (wiz.py:478-480 fetches ALL); see New-without-backing |
| 18 | "Load more" button when `hasNextPage` | wizi.js:919-921,1027 | `QueryMode.tsx:62-64` client-side slice | COVERED-DIFFERENTLY | Legacy button never appears in practice (backend returns hasNextPage false) |
| 19 | Fetch status line "found N X (of total) - more" | wizi.js:1038-1041 | QueryMode results subtitle | COVERED | |
| 20 | Loading skeleton, progress bar, disabled fetch while loading | wizi.js:923-936,950-955,1060-1064 | QueryMode loading card; `Button loading` | COVERED | |
| 21 | Per-fetch error line ("שגיאה: ...", network error) and empty-on-error results | wizi.js:980-984,1056-1059 | none (only page-level `?state=error` gate) | MISSING | Query and by-ID fetch errors have no designed state |
| 22 | Type-specific result columns (CVE score, exploit/fix badges, fixed version, region, cloud, result badge, rule short id with click-to-copy, principal, port range, EOL date, package/version, classifier); rule description tooltip | wizi.js:576-911 | `RowsTable.tsx` fixed 5 columns (severity, title+resource+subscription, status, action) | MISSING | Not documented as dropped; reviewers choose rows by these fields (e.g. VULN with exploit+fix) |
| 23 | Query results sorted by rule/control id | wizi.js:495-502 | none in query mode | COVERED-DIFFERENTLY | Bulk cards have 4 sorts; query rows keep fetch order |
| 24 | Default selection: query results all checked; bulk results nothing selected | wizi.js:591,3488-3489 | `QueryMode.tsx` picked=empty; `BulkMode.tsx` finish() selects ALL | COVERED-DIFFERENTLY | Both inverted; bulk "select everything, one click import" raises over-import risk |
| 25 | Select all/none toggle, selected-count "x / y" | wizi.js:482-486,556-574,1112-1119,3710-3722,4579-4616 | `RowsTable.tsx` tri-state header; BulkMode select all/none; count on import button | COVERED | |
| 26 | Bulk result cards: collapsible per type with icon + count; expand/collapse all | wizi.js:3491-3495,4618-4624 | `BulkMode.tsx` cards + expand/collapse all | COVERED | |
| 27 | Bulk per-card: page size 20/50/100/200, pager, sortable columns (type, severity, title, resource, resource type, subscription), per-section "select all across pages" | wizi.js:3515-3702 | BulkMode PAGE_SIZE=8, 4 sorts, page-level checkbox, selection kept across pages | COVERED-DIFFERENTLY | No per-card select-all-across-pages; no page-size choice |
| 28 | Bulk per-type failure reporting (warning line per failed type; `bulkFailedQueryTypes` stored; stage continues) | wizi.js:3365-3369,3393-3396,3432-3441 | none in WizImport (only Overview scan has PARTIAL/FAILED) | MISSING | Also feeds memory stale-guard (wizi.js:4706); partial run currently invisible |
| 29 | Bulk empty result message | wizi.js:3464-3468 | `BulkMode.tsx` EmptyState | COVERED | |
| 30 | Bulk progress "stage n/11 (pct)" | wizi.js:3287-3302 | per-type ProgressBar + live region | COVERED | |
| 31 | Mode picker at import time: add to existing / new report, second danger confirm; "new" clears ALL findings then imports | wizi.js:4628-4670 | `BulkMode.tsx` dialog BEFORE the run + danger confirm | COVERED-DIFFERENTLY | Decision moved before fetch; mock deletes nothing. Port must clear at import, not at run start |
| 32 | By-ID: id input + optional subscription, Enter submits, empty -> "הזן מזהה" | wizi.js:1630-1650,1789-1850; index.html:784-800 | `ByIdMode.tsx` form (Enter submits), shared scope | COVERED | Scope shared instead of own field |
| 33 | By-ID with exactly one match is imported immediately | wizi.js:1658-1686 | explicit "Import" button | COVERED-DIFFERENTLY | Safer; fine |
| 34 | By-ID with several matches: table (title, severity, subscription, status), per-row import, prev/next 5/page, close | wizi.js:1688-1785; wiz.py:716-773 | `ByIdMode.tsx:136` first match + "N more matches" caption only | MISSING | Rule-id search (many findings per rule) is unusable |
| 35 | By-ID search strategies: UUID, rule id, shortId, free text (strategy 6) | wiz.py:775-871 | `isWizIdFormat` (UUID / 8-hex / hyphenated token) rejects the rest | MISSING | Free text and single-token ids are blocked client-side; 8-hex "short id" is a mock concept |
| 36 | By-ID tries all 12 types; NEXP/inventory included | wiz.py:671-684 | registry `findById:false` for NEXP, inventory | DROPPED-DOCUMENTED | Reason (G5) not backed: backend does try them; verify against Wiz before dropping |
| 37 | Presets: save (prompt), load, delete | wizi.js:2297-2363 | `QueryMode.tsx` Select + save/delete buttons, kit prompt, confirm on delete | COVERED-DIFFERENTLY | New: duplicate-name check and delete confirm (improved) |
| 38 | Presets persisted in localStorage key `cspm_wizi_presets` | wizi.js:2276,2282,2312,2359 | in-memory `useState` seeded from `WIZ_PRESETS` fixtures | MISSING | Existing users' presets would vanish; port must read/write the same key (or migrate) |
| 39 | Preset content: queryType, project, projectId, free-text subscription, severity[], status[], limit; load restores all | wizi.js:2300-2349 | `QueryMode.tsx:84-91` loadPreset sets type, severities, statuses only | CLAIMED-BUT-ABSENT | Saved subscription is shown in the option text but never restored to scope; limit not stored |
| 40 | Ignore in Wiz: per-row, optional reason via prompt, cancel aborts, notSupported info toast, error toasts, row struck + check | wizi.js:520-554,568-572 | `RowsTable.tsx` button + `WizImport.tsx:67` confirm | COVERED-DIFFERENTLY | Reason input dropped (backend default note used, wiz.py:1068); state is local only |
| 41 | Ignore offered on every row of every type (NEXP -> notSupported message, malware -> backend 400); backend supports 10 types | wizi.js:600 etc.; wiz.py:1076-1096 | registry `ignoreInWiz` true for 5 types only | DROPPED-DOCUMENTED | Reason unsound for inventory, SECR, EAPM, EOL, SSC (mutations exist, wiz.py:1076-1090); sound for NEXP and malware |
| 42 | Single-query display-time hiding of items matched by user rules (title/path/resource/namespace; category unknown) | wizi.js:1014-1017 | none (`queryWizRows` ignores rules) | MISSING | Excluded items appear selectable in query mode |
| 43 | Built-in import filter: raw EAPM node dropped when remediation DELETE_PRINCIPAL and principal is a Google default service account; not a rule, cannot be disabled; both paths + server pipeline | builtin-exclude.js:17-31; wizi.js:1140,3769; exclude_matching.py:340-356 | none (no UI, mock, registry or parity mention) | MISSING | Must be ported verbatim and surfaced (count in summary) |
| 44 | User rules applied to RAW items before consolidation in both import paths; toast "N filtered by rules"; status "all selected were filtered" | wizi.js:1138-1156,3763-3781 | `BulkMode.tsx` summary line from `excludedByRulesFor` (fake 40%) | CLAIMED-BUT-ABSENT | parity.md lists it as covered; nothing is filtered, no toast, no per-item effect; single/by-ID paths have no counterpart |
| 45 | Rule matching semantics (case-insensitive; startsWith/contains/regex; pair = title AND any second value; empty second never matches; legacy `path` rule = any path; invalid regex skipped) | exclude_rules.js:57-124 | `governance/_parts/rules.ts` matchesFinding (preview over findings) | COVERED | Preview-only; real matching on raw items stays in lib |
| 46 | Rules CRUD (add/edit/delete/toggle), list GET for viewers, audit events | exclude_rules.js:170-481; wiz.py:949-1065 | `FilterRules.tsx`, `RuleDrawer.tsx` | COVERED | Mock state; bulk enable/disable has no bulk endpoint (N PUTs) |
| 47 | Rule fields: title, category, title+path, title+resource, title+namespace; operator; pattern(s) max 500; active | index.html:965-985; wiz.py:880-914 | `RuleDrawer.tsx`, `rules.ts`, `regexSafety.ts` | COVERED | |
| 48 | Legacy plain `path` rule field (still valid in DB/server; editable via temporary option) | exclude_rules.js:302-309; wiz.py:880; models.py:118 | `RULE_TYPES` has no `path` | DROPPED-DOCUMENTED | gov-admin parity item 9; unsound without a plan for existing `path` rows (cannot map to title+path) |
| 49 | Duplicate rule detection (field+operator+pattern, case-insensitive, disabled twin -> offer enable, server 409) | exclude_rules.js:144-165,264-279; wiz.py:917-930 | `rules.ts` findDuplicate, RuleDrawer banner + enable-existing | COVERED | |
| 50 | Regex safety: server `regex_error` on save/load (nested quantifier, lookaround, backrefs, named groups, adjacent/too many unbounded repeats, opcode whitelist, 500 chars), match text capped 1024, ASCII flag | wiz.py:907-913; exclude_matching.py:59-66,444-465 | `governance/_parts/regexSafety.ts` client twin | COVERED-DIFFERENTLY | Mock-grade twin (own header says so); no parity test yet; does not model opcode whitelist (atomic/possessive/inline flags) or `{,n}` |
| 51 | Active-rule count + link to rules on the import page | index.html:892-899; exclude_rules.js:244-249,533-539 | `CommonBar.tsx` link with `FILTER_RULES` count | COVERED | |
| 52 | "Add filter rule" shortcut from a finding: prefilled field/pattern, second pattern editable with datalist of all resources/paths/namespaces, operator selectable (also for category), 500 max, hint, then ask to delete the open finding | rule-dialog.js:17-216,179-191 | `report/_parts/Dialogs.tsx:118-230` FilterRuleDialog, `alsoDelete` strings | COVERED-DIFFERENTLY | Second value fixed to ONE guessed value (first technical line that is not Reference/Path/Namespace, Dialogs.tsx:122); category operator disabled; no regex safety check or 500 cap; duplicate check ignores operator and only warns |
| 53 | Rule list shows skipped/invalid rules | exclude_matching.py doc 38-47 (server skips) | FilterRules "skipped" badge + attention chip | COVERED | New (G2); computed client-side, `/exclude-rules` API returns no status |
| 54 | Dedupe by title key: merge into existing finding (append resources, owner, Subscription/Account line, SECR paths, Reference) and count "updated" | wizi.js:1321-1446,1960-1967 | none (import only marks rows "imported") | MISSING | Not represented in UI or Finding model |
| 55 | Bulk dedupe by `_wizSourceId` + "N duplicates skipped"; SECR title merge pre-pass | wizi.js:3783-3802,4190-4193 | none; `mocks/types.ts` Finding has `source` only | MISSING | Needs `wizSourceId` on the persisted finding |
| 56 | Aggregations: VULN>5 -> one finding (both paths); EOL (+inventory in bulk) -> one; VPC firewall >=2 per resource (bulk only); malware by name (bulk only); group by rule id | wizi.js:1159-1301,3813-4183 | none | MISSING | Single/bulk asymmetry should be an explicit decision when porting |
| 57 | Import result toast with imported / consolidated / updated / skipped counts | wizi.js:1616-1620,4678-4682 | `useImportFlow.ts` toast with row count only | MISSING | |
| 58 | Post-import: fill priority defaults (new only), cap resource lines (5 + "ועוד N" + Reference), render list, stepper, next id, AUTOSAVE, switch to findings tab | wizi.js:1610-1615,4683-4689 | none; stays on the Wiz page | MISSING | Autosave and navigation are behaviour, not styling |
| 59 | Wiz portal Reference lines (VULN/EOL always, SECR, CSPM/HSPM/issues when capped), account-id resolution, never invent ids | wiz-reference.js:74-170; wizi.js:4431-4491 | rendering only: `DetailTabs.tsx` TechnicalTab `reference.href` | COVERED-DIFFERENTLY | Display as link exists; generation not represented, needs `externalId` on scope (row 8) |
| 60 | Pod/namespace: parse namespace from resource.providerId, Namespace line merge/sync, title+namespace rules | pod-namespace.js:24-52; wizi.js:1411,1572,2609 | rule type present; `WizRow` has no namespace | MISSING | Import side not represented; rule side COVERED (row 47) |
| 61 | Query-type to category map at import (NEXP->NEXP, inventory/EOL/SSC->EOLM, malware->HSPM, issues dynamic KSPM/DSPM/NEXP/EAPM/HSPM/SECR/CSPM) | wizi.js:22-44,469-480 | `mocks/wiz.ts:12-24` static `category` | MISSING | Registry values differ (NEXP, inventory, SSC, malware, issues); `CATEGORIES` has no NEXP (templates CHECK allows it, models.py:129) |
| 62 | Auto-fill report details banner (client, cloud, key topics) with accept/dismiss, after first fetch / bulk | wizi.js:1045-1054,2159-2273,3315-3336 | none | CLAIMED-BUT-ABSENT | parity.md maps "Auto-fill / AI enrichment" to the enrichment card, which is a different thing |
| 63 | Smart templates offer after import (one confirm, only fully-fitting findings, new findings only) | wizi.js:2469-2481; apply-templates.js:18-42 | `ImportFlow.tsx` TemplateOfferDialog (pre-import, per row, preview, cancel imports nothing) | COVERED-DIFFERENTLY | Better UX; mock matches by title needle, real plan is by category/rule |
| 64 | Product memory carry-forward (rule key first, (subscription,title) fallback, loose marker, ack/temp, consume temp via DELETE, stale/unmatched publish, no stale claims on partial window or failed types; needs selected product + subscription) | wizi.js:4495-4575; memory-match.js:106-215 | `ImportFlow.tsx` MemoryPanel + toast (mock numbers) | COVERED-DIFFERENTLY | Different vocabulary (matched/loose/unmatched); temp-consume side effect and product context not shown |
| 65 | Silent filter drop: on Wiz 400 the service retries WITHOUT filters and returns unfiltered data | wiz_service.py:313-337 | none | MISSING | Invisible to users in both UIs; new UI should show a "filters were ignored" notice once the API exposes it |
| 66 | Wiz titles/ids/resources shown LTR inside RTL UI | wizi.js (plain text, mixed) | `RowsTable.tsx` `bdi dir="ltr" lang="en"`, mono pills | COVERED | Improved |
| 67 | Excluded-by-rules count linking to rules in bulk summary | index.html:892-899 (indirect) | `BulkMode.tsx` summary + AppLink | COVERED-DIFFERENTLY | Link is real; the number is not (see row 44) |

## Gaps to fix

1. HIGH. Built-in Google-default-SA filter absent everywhere (row 43). Resolution: add to the import pipeline as an always-on filter, show "N excluded by built-in filter" in the summary; document in parity.
2. HIGH. User-rule exclusion is claimed but not modelled (rows 42, 44, 67). Resolution: apply rules to raw rows before display (single) and before import (bulk), show counts, and make the summary number real; decide the by-ID behaviour explicitly (legacy applied none).
3. HIGH. Bulk defaults select everything (row 24). Resolution: default to none selected (legacy) or keep and add a clear "N selected" import confirmation; decide and document.
4. HIGH. Bulk per-type failure surfacing absent (row 28). Resolution: add partial/failed banner with failed types and retry, and pass the failed list to memory stale-guard.
5. HIGH. Bulk "All subscriptions" has no backend (row 11) and SSC in bulk is unscoped (row 14). Resolution: require a subscription for bulk; exclude SSC from bulk or label it "not scoped to a subscription".
6. HIGH. Query form filter model (row 15). Resolution: per-type filter capability in the registry (severity values, status vs CSPM result, "no filter" for SSC/NEXP) and hide or disable unsupported chips with the reason.
7. HIGH. By-ID multi-match (rows 34, 35). Resolution: add the paged result list (5/page, per-row import) and allow free-text input; keep format hints as hints, not blockers.
8. MED. Free-text subscription and pre-resolved ids (rows 7, 8, 10). Resolution: allow typing a name, send ids only when pick equals typed, show unresolved warning; add `externalId`/`wizId` to the scope type.
9. MED. Presets lose persistence and scope restore (rows 38, 39). Resolution: persist in `cspm_wizi_presets` (read legacy shape), store and restore scope + limit.
10. MED. Registry categories and capability flags wrong (rows 41, 61; New-without-backing). Resolution: copy `_QUERY_TYPE_TO_CAT` and keep issues dynamic; fix `supportsPath` (only SECR and malware carry a path); set `ignoreInWiz` from `_PATCH_IGNORE/_FLAT_IGNORE`.
11. MED. Result rows lose type-specific columns (row 22). Resolution: add an expandable detail line per type (score, exploit/fix, fixed version, principal, port, rule id with copy) or restore columns per type.
12. MED. Import transformation semantics not represented (rows 54-58, 60, 62). Resolution: keep them in the ported lib (not a screen concern) but add the visible outcomes: updated/skipped/consolidated counts, autosave, jump to findings, auto-fill banner.
13. MED. Post-import AI enrichment is new behaviour (see New-without-backing). Resolution: make it opt-in (button on the findings page as in legacy) or add a consent toggle; text is sent to Gemini.
14. MED. Legacy `path` rule rows (row 48). Resolution: keep a read-only "legacy path rule" type that can be edited/deleted/disabled, or migrate with a clear rule.
15. MED. Not-configured state (row 2) and per-fetch error states (row 21). Resolution: add the states with admin hint and retry.
16. LOW. Ignore reason input (row 40) and availability for inventory/SECR/EAPM/EOL/SSC (row 41). Resolution: add optional reason field in the confirm; enable per the backend map.
17. LOW. Add-rule-from-finding dialog (row 52): editable second pattern with suggestions, regex safety check, 500 cap, operator for category, duplicate check including operator.
18. LOW. Bulk card page size and per-card select-all (row 27); query sort by rule id (row 23).
19. LOW. Silent filter drop (row 65): backend change (return a flag) plus a UI notice; defer.
20. LOW. Docker/file:// message (row 3): drop with reason (React app always served).
21. LOW. Client regex twin parity (row 50): add the Python parity test with `regex_error` vectors before the port.

## parity.md corrections

import-export/parity.md:
- Header: "legacy source NOT re-read" is accurate and is the cause of most items below.
- "Bulk: 12 query types": legacy bulk ran 11 (no SSC); 12 is the backend map and by-ID list.
- "Bulk: defaults (High+Critical, vulnerability filters on)": backend defaults are severity H+C (wrapped for DSPM/SECR/inventory/EAPM/malware), status Open+In progress, CSPM `result` FAIL, none for NEXP/SSC; VULN adds hasExploit/hasFix/validatedInRuntime (wiz_service.py:518-614). The "fixed defaults" note in the new run card should say this.
- "Ignore in Wiz ... hidden for networkExposures, malware, inventory, secrets, EAPM, EOL, SSC": backend supports inventory, secrets, EAPM, EOL and SSC; legacy showed the button on every row.
- "Exclude-rule link / Excluded-by-rules count": legacy filters at import (and at display in single mode); the new number is a fixture.
- "By ID: Input (short id / UUID / rule id, validated) ... result card": legacy had no validation and a paged list; new shows one result.
- "Filtered query: ... limit, fetch, load more": limit is ignored by the route; CSPM Result and per-type options missing.
- "Presets": legacy persisted to localStorage; a preset also restored subscription/limit.
- "Smart-template popup": legacy offers after import; new offers before import (improvement, not parity).
- "Auto-fill / AI enrichment": the legacy auto-fill is the report-details banner (absent); AI enrichment is not part of Wiz import in legacy (callers: findings.js:193,2003,2596,2619 only).
- "Memory carry-forward ... matched / loosely matched / unmatched": legacy classes are matched (exception), matched-ack, temp-flagged and stale-unmatched, with temp-entry consumption.
- "Connection status ... rate limited 429 with Retry-After": backend has no 429/Retry-After.
- "Subscription picker: async autocomplete": the API returns the full list; no server search.

governance-admin/parity.md:
- "Rule hits ... data exists since BL-37 scan feedback": no per-rule hit data exists (scans return skipped_rules and an excluded count only; pipeline.py:1167-1178). `hits`, `scope`, `note`, `createdBy` have no model columns (models.py:115-122).
- Item 9 (`path` field dropped): see row 48; existing DB rows need a story.
- Regex safety "improved": the client twin is a mock-grade approximation (its own header), and the add-rule-from-finding dialog has no such check.
- Registry-driven path hint "supported by only N of M types" (RuleDrawer): counts VULN/SSC wrongly (see below).

## New-without-backing

| Field / control | Backend support | Note |
|---|---|---|
| Scope "All subscriptions" for bulk run | NO | wiz.py:529,590 return 400 without a subscription; query/by-ID accept none |
| Rate-limited state with Retry-After countdown | NO | no 429 handling anywhere in wiz.py / wiz_service.py |
| Async, debounced subscription search (cap 8) | PARTIAL | `/subscriptions` returns the whole list (wiz.py:146-158); `fetch_cloud_accounts(search=)` exists but is not exposed |
| Query "limit" selector and client "load more" | NO | `first` ignored when no cursor; whole result set returned (wiz.py:478-492) |
| SSC in the bulk type picker | PARTIAL | `QUERY_TYPE_MAP` supports it, but Wiz SSC filter has no subscription or severity/status field (wiz_service.py:555-567,607) |
| Severity/status chips for SSC and NEXP | NO | filter types do not support them (wiz.py:397-405,434-440) |
| 8-hex "short id" for by-ID | NO | not a Wiz concept; backend takes UUID, rule id, rule shortId or free text |
| Ignore button on by-ID result | YES | backend supports it; legacy never offered it |
| Post-import AI enrichment card (auto-runs after every import) | PARTIAL | `/api/summarize-remediation` exists, but legacy ran it only from the findings page on user action (findings.js:193,2003,2596,2619); sends finding text to Gemini |
| Registry `supportsPath` true for VULN and SSC | NO | only SECR (`path`, queries.py:135) and malware (`fileDetails.path`, queries.py:216) carry paths; `filePath` for HSPM is read by helpers but not requested by HOST_CONFIG_QUERY; the "N of 12 types" hint is wrong |
| Registry `category` for NEXP/inventory/SSC/malware/issues | NO | differs from wizi.js:22-44 and `exclude_matching.QUERY_TYPE_TO_CAT` |
| Filter rule `scope` (product), `note`, `createdBy`, `hits` | NO | ExcludeRule has id, field, operator, pattern, active, created_at only (models.py:115-122); matcher is global |
| Rule "skipped" badge computed in the browser | PARTIAL | server skips and logs by id (pipeline.py:1167-1178) but `/exclude-rules` returns no validity flag; client twin used |
| Bulk enable/disable of selected rules | PARTIAL | no bulk endpoint; N PUT calls |
| Product "memory" panel after import without a product selector | PARTIAL | legacy needs a selected product AND a subscription (wizi.js:4528) |
| Rules presets ("coming soon" card) | NO | placeholder only, no behaviour |
| Pre-import template preview dialog, rule preview, duplicate banner | YES (client only) | pure client logic; no backend needed |

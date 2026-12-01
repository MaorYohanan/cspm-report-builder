# Parity audit: D. Products, versions, compare, memory, pipeline/scan monitoring, exceptions, audit log, overview

Method: legacy source read first (products.js, pipeline.js, exceptions.js, audit-log.js, memory-match.js, ui.js unmatched panel, index.html, templates/admin.html, backend products/pipeline/admin routes, audit_service, models, utils), then the new screens (`frontend/src/screens/{products,overview,governance,admin}`, mocks, kit tier/selectors, PageLayout nav badge). parity.md claims were verified against code, not trusted. All new screens are mock-only (zustand + fixtures), so "COVERED" means the control exists and its semantics match legacy/backend; it does not mean it is wired.

## Summary

Counts (76 legacy capabilities): COVERED 27, COVERED-DIFFERENTLY 34, DROPPED-DOCUMENTED 2, MISSING 12, CLAIMED-BUT-ABSENT 1. NEW-WITHOUT-BACKING items: 21 (section 5).

Top 5 risks:
1. **Product Memory model is wrong against the backend.** `memoryKind()` maps `delete -> exclude`, `exception -> acknowledge`; the backend has `excepted` (= exclude, stays in PDF with banner), `acknowledged` (= hidden), `deleted` (= silently dropped on next scan), `temp_excepted`. `manual` is not a backend source. Status (active/stale/temp-consumed), lastSeen, createdBy/At, looseMatch and entry id have no persisted source; "remove" has hidden sibling-sweep side effects.
2. **Audit log vocabulary is invented.** Of 16 backend actions only `user.role_change` appears in the new label set; new ids (`auth.login`, `scan.start`, `export.pdf`, `user.create`, `template.*`, `report.autosave`) are never recorded; entity types differ; `outcome` (denied/error) and actor role are not in the API; filters are client-side over a full array while the API is server-paged and exact-match.
3. **Scan/pipeline semantics drifted.** Backend status is computed from the last PUBLISHED snapshot (a scan only makes a draft); new store and Overview mark the product "ok / last scan today" when a scan finishes. Scan always creates a Major (X+1.0) draft (mock uses minor). `draft_exists` 409 and 501 are unhandled. Running scan has a "Cancel" that the backend cannot honour. Overview modal offers all Wiz subscriptions (backend rejects non-product subs). Per-query-type status is not exposed by the backend (`failed_types` is local).
4. **Version save/publish behaviours lost.** No "update existing draft" path (backend refuses new Major/Minor while a draft exists), next-version preview ignores the x.9 -> (x+1).0 rollover and the draft case, "Export PDF of a stored version" is a toast only (legacy loads the snapshot into the editor, builds HTML client-side, adds a regression chapter for minor versions), the pre-publish details check is absent on the Versions tab.
5. **Constants drift from the real system.** Risk tiers [20,40,70] vs legacy 15/35/60 (legacy tooltip itself says 10/30); "due soon" 14 days vs 30; scan frequency in free days vs enum monthly/quarterly/annual (DB CHECK); environment enum prod/preprod/dev/test vs free text (existing values such as "AWS Production" would be lost on save).

Also notable: BL-27 monitoring (10-minute poll + increase toast) is not represented at all; the nav badge is static.

## Capability table

Status key: C = COVERED, CD = COVERED-DIFFERENTLY, DD = DROPPED-DOCUMENTED, M = MISSING, CBA = CLAIMED-BUT-ABSENT.

### D1. Product registry and form

| # | Legacy capability | Legacy ref | New location | Status | Note |
|---|---|---|---|---|---|
| 1 | Grid/list toggle remembered in `products-view-mode` | products.js:238,255,349,460 | Registry.tsx:23,100,260 | C | Same key and values. |
| 2 | Default sort by name (Hebrew collation) | products.js:278,408 | Registry.tsx:106,129 | CD | Default is risk desc; name/owner/last scan available. Hebrew collation only on owner sort. |
| 3 | Card/row: name, owner, env, version, risk + tier colour, last-checked date | products.js:287-306,418-423 | ProductCard.tsx; Registry.tsx:160 | C | `lastChecked` in API = latest snapshot `saved_at` (includes drafts); new `lastScan` conflates it with `lastPublishedAt`. |
| 4 | "No versions" chip when a product has no version (no tier colour) | products.js:296-301,411 | ProductCard.tsx:82-93 | CD | New product shows `v—`, risk 0 and a green "low" tier badge: misleading. |
| 5 | Risk tier thresholds <=15 green, <=35 orange, <=60 red, else crimson | products.js:282; pipeline.js:41 | kit/data/charts/tier.ts:11 `[20,40,70]`; mocks/selectors.ts:13 | CD | Drift. mocks comment says "backend has not defined thresholds" but legacy did (and its tooltip text says 10/30). |
| 6 | Empty state with "+ New product" | products.js:270-275 | Registry.tsx:50,227 | C | Onboarding added. |
| 7 | Create form: name, owner, email, env (free text), frequency, subscription IDs | products.js:1035-1131; products.py:133-193 | ProductFields.tsx; validate.ts; store.ts:5 | CD | Env enum, frequency in days, name cap 60 (backend 100), sub id cap 128 (backend 100), no 50-id cap. See gaps 5-8. |
| 8 | Validation: name required, email must contain `@` | products.js:1098-1107 | validate.ts:12-22 | CD | New requires owner (legacy/backend allow empty) and makes email optional; backend rejects empty email (400). |
| 9 | Edit product (PUT) | products.js:504,1121-1130 | ProductFormDrawer.tsx; ProductSettings.tsx | C | Dirty-close guard added. Backend `update_product` has no IntegrityError handling on rename (500). |
| 10 | Subscription IDs comma list; empty sends `['']` | products.js:1109-1117; products.py:175-185 | ProductFields.tsx:11-96 | CD | Chip input; empty list allowed in new UI but backend needs >=1 item. |
| 11 | Scan frequency monthly / quarterly / annual (default quarterly) | products.js:1067-1073; models.py:23 | ProductFields.tsx:131; ext-products.ts:170 | CD | Days 7..90 and arbitrary; backend CHECK allows only 3 values, due date uses calendar months. |
| 12 | Delete product (admin only, confirm, cascades versions + memory) | products.js:330-339; products.py:425-440 | Registry.tsx:145; DeleteProductDialog.tsx | C | Admin gating kept; typed-name confirm is stronger. "scans" count in dialog has no backing. Audit `product.delete` is recorded server-side. |
| 13 | Open product timeline from card/row | products.js:308,425 | ProductCard.tsx:64; Registry.tsx:166 | C | |
| 14 | Risk-score info tooltip (formula 4/3/2/1, bands, "excluded not counted") on card, row and diff | products.js:1397-1462 | Overview KpiStrip.tsx:15 only (report-level) | DD | parity.md "G7 not placed here". Reason is weak: nothing on the product screens explains the score; destination screen is the editor, not these. |

### D2. Versions

| # | Legacy capability | Legacy ref | New location | Status | Note |
|---|---|---|---|---|---|
| 15 | Version list: number, DRAFT/PUBLISHED badge, risk, notes, saved date+time | products.js:572-607 | VersionRow.tsx; ProductVersions.tsx:201 | C | Time of day not shown (low). `author`, `findingsCount` shown but not in API. |
| 16 | Risk trend: published only, >=2, last 5, RTL | products.js:1156-1262 | ProductVersions.tsx:19,37 | C | Last 6; tier-coloured. |
| 17 | Save Major/Minor + notes (maxlength 500; backend truncates at 1000) | products.js:547-648; products.py:524 | SaveVersionCard.tsx:7,49 | CD | 300-char cap; saves from product page need the report state (owned by Export screen). |
| 18 | Next version: Major = (X+1).0; Minor = X.(Y+1) but at Y+1>=10 rolls to (X+1).0 | products.py:265-289 | ext-products.ts:20; export/model.ts:44 | CD | Preview wrong at x.9; export card bases it on the report version, not the product's latest. |
| 19 | One draft per product: while latest is draft, Major/Minor refused (409); only "update draft" (type `draft`) allowed; picker shows "update draft vX" | products.py:530-537; products.js:1297-1302 | none | M | SaveVersionCard and Export VersionCard always create a new version. |
| 20 | Product picker modal when saving from export panel | products.js:1266-1353 | Export VersionCard.tsx:89 | DD | Sound for the Versions tab (page context); the replacement lives on Export and lacks #19. |
| 21 | Load version into editor; confirm only if `hasUnsavedChanges()` | products.js:655-672 | ProductVersions.tsx:92 | CD | Always confirms; hidden for viewers (legacy allowed). Navigates only (mock). |
| 22 | Compare launcher (pick other version) | products.js:673,913-962 | ProductVersions.tsx:104 | C | Preselects predecessor; Compare tab has pickers. |
| 23 | Download version JSON (`v<ver>.json` from API) | products.js:723-731 | ProductVersions.tsx:110 | C | Toast in mock; file name differs. |
| 24 | Export PDF of a stored version: unsaved-changes confirm, `applySnapshot` into editor, system version on cover, `isDraft` watermark, regression chapter + AI trend for minor versions | products.js:677-690,733-897 | ProductVersions.tsx:111 | CBA | parity row 8c "kept" = toast only. No server-side render of a stored version exists; real wiring must reuse the editor path or add an endpoint. Regression chapter lives only on Review. |
| 25 | Publish with "cannot be undone" confirm; editor role | products.js:692-709; products.py:698-724 | ProductVersions.tsx:112 | C | Confirm text states immutability. |
| 26 | Pre-publish "report details incomplete, continue?" warning | products.js:85-102,702-708 | Export VersionCard.tsx:34-39 (blockers) | CD | Stronger on Export (blocks), absent when publishing from the Versions tab. Legacy checked the editor form, not the stored version. |
| 27 | Delete version: admin; published blocked (409); blocked while a scan runs (409, in-memory + DB staleness 10 min) | products.js:710-717; products.py:630-695 | ProductVersions.tsx:123 | CD | Published block present; scan-running 409 message has no UI path. |
| 28 | "New check": prefill Wiz import sub (first sub; warn if none) and switch tab | products.js:899-909 | ProductVersions.tsx:147 | CD | `?prefill=1` is not consumed by any report screen; no "no subscription IDs" warning. |
| 29 | Role gating: create/edit/publish/save = editor, delete product/version = admin, read = viewer | products.py (decorators) | Registry.tsx:158; VersionRow.tsx:37; ProductSettings.tsx | C | Hiding controls is an improvement over 403s. |

### D3. Compare

| # | Legacy capability | Legacy ref | New location | Status | Note |
|---|---|---|---|---|---|
| 30 | Diff by finding `id`: added / resolved / changed (severity only) / unchanged | products.js:108-132 | ProductCompare.tsx; ext-products.ts (fullDiff) | CD | New adds priority/exception/resources/note field changes (client-computable from `finding_data`). Pre-existing flaw carried over: ids are per-scan counters (`CSPM-001`), so added/resolved is wrong across scans. |
| 31 | Baseline always the older version; "versions identical" message | products.js:939-958 | ProductCompare.tsx:57-110 | C | Any order plus swap button. |
| 32 | Risk delta with N/A when score missing; green drop / red rise | products.js:156-161,968-976 | ProductCompare.tsx:77,132 | C | `riskScore` is always present in the API (NOT NULL). |
| 33 | AI narrative via `/api/generate-diff-summary` (counts + <=5 added titles), hidden silently on failure | products.js:1002-1030; ai.py:304 | ProductCompare.tsx:19,147 | CD | Silent hide kept. Mock has he + en text; endpoint returns one text with no language parameter. |

### D4. Product memory

| # | Legacy capability | Legacy ref | New location | Status | Note |
|---|---|---|---|---|---|
| 34 | Per-product memory read/upsert/delete API (no browse UI) | products.py:842-1031 | ProductMemory.tsx; governance/Memory.tsx | CD | New browse UI. Cross-product screen needs N calls (no list-all endpoint). |
| 35 | Unmatched-memory panel after every import/scan: count phrase, per-entry source/subscription/title/reason, "remove from memory" (editor only, `?reason=stale_dropped`), dismiss, error text, merged-row multi-pair delete, focus handling | ui.js:557-664; memory-match.js:229-272; pipeline.js:448 | ScanResultView.tsx (none); ImportFlow.tsx:141 (counts only) | M | Only a count survives. Stale rows exist only on the Memory tab and need a backend source (see 5). |
| 36 | Entry kinds by source: excepted, deleted, temp_excepted, acknowledged | models.py:98; memory-match.js:149-157; products.py:30 | ext-products.ts:175 `memoryKind`; types.ts:274 | CD | Wrong mapping and wrong source enum (gap 1). |
| 37 | Match order: rule key (same subscription) first, title fallback; rule-only match is "loose" | memory-match.js:106-163; memory_matching.py | CarryForwardBanner.tsx:49; memoryUi.tsx:33 | C | Explained and flagged; persistence of "loose" is per finding, not per entry. |
| 38 | Temporary exception: applies to previous report only; finding returns ACTIVE with reminder; entry consumed once (row deleted, audit `exception.temporary_consumed`) | memory-match.js:135-148; pipeline.py:1026-1037,1075-1086 | memoryUi.tsx:28; MemoryTable.tsx:83 | CD | A "temp consumed" row cannot exist (row is deleted); history lives only in the audit log. |
| 39 | `deleted` memory: finding silently dropped on exact (subscription,title) match | pipeline.py:1039-1043 | none | M | Fourth kind absent from banner, filters and impact texts. |
| 40 | Delete entry sweeps same rule-key + same source in same subscription; `clear_siblings` clears fan-out siblings | products.py:983-1012 | MemoryTable.tsx; ProductMemory.tsx:117,131 | M | Remove confirm does not say that other entries may go; "Remove N selected acts on exactly N" is not true server-side. |
| 41 | Edit reason (upsert, title lowercased) | products.py:901-913 | ProductMemory.tsx:107 | C | Backed by POST; source change also possible. |
| 42 | Memory cap 2000/product -> 429; field length limits | products.py:25-29,897-899 | none | M | No error/limit UX (low). |
| 43 | BL-31 fan-out: one entry per contributing subscription; unmatched rows collapse per finding | memory-match.js:46-64,233-247 | MemoryTable.tsx:99 | CD | One row per entry; no collapse. |

### D5. Pipeline, scans, monitoring

| # | Legacy capability | Legacy ref | New location | Status | Note |
|---|---|---|---|---|---|
| 44 | Pipeline table: name + latest published version, env, frequency, risk, last published, next due, status, actions; server order status then name | pipeline.js:201-240; pipeline.py:1349-1401 | Overview ScansTable.tsx; Registry.tsx | CD | Version label and absolute next-due date missing (relative text only); noScans sorts before ok (scanFilters.ts:5). |
| 45 | KPI cards per status, clickable as filters | pipeline.js:178-187,254-259 | ScansTable.tsx:101 | C | Chip counts. |
| 46 | Filter all / overdue / due this month / upcoming / never scanned | pipeline.js:190-195 | ScansTable.tsx:106; Registry.tsx:250 | C | |
| 47 | Status from last PUBLISHED snapshot + frequency in calendar months; overdue strictly past; due_this_month = next 30 days; draft scans do not change it | pipeline.py:88-105,1354-1378 | selectors.ts:140,150; store.ts:122; Overview.tsx:60 | CD | DUE_SOON_DAYS=14, day-based; `addScan`/`onScanFinished` set lastScan=today and status ok after a draft scan. |
| 48 | "New scan" only for overdue / due this month / never scanned | pipeline.js:214-217 | ScansTable.tsx:73 | CD | Button on all rows; disabled for viewers (legacy: shown, 403). Acceptable. |
| 49 | Product name opens its timeline (BL-41), 404 toast | pipeline.js:262-266; products.js:485-502 | ScansTable.tsx:34 | C | |
| 50 | Scan modal: subscription checklist (all checked), start disabled with none checked, "no subscription IDs" text; backend requires a subset of the product's subs | pipeline.js:280-333; pipeline.py:1420-1427 | NewScanDialog.tsx:152-163 | C | Products tab version is faithful. |
| 51 | (same modal on Overview) | pipeline.py:1425 | Overview NewScanModal.tsx:41,166-191 | CD | Lists ALL Wiz subscriptions plus select-all; backend answers 400 for non-product subs. |
| 52 | Start-scan errors: 501 integration not configured, 409 `draft_exists` with message, generic message, network error; button re-enabled | pipeline.js:361-364,381-384; pipeline.py:1412,1431-1436,1472 | none | M | No error branch in either modal. |
| 53 | Polling: 3 s recursive timeout, 10 min cap, monotonic `done`, tolerate network blips, error states, overlay-removed stop | pipeline.js:387-471 | NewScanDialog.tsx:87; NewScanModal.tsx:79 | CD | Simulated tickers; real per-job progress is aggregate done/total only. |
| 54 | "Close in background": stop polling, scan continues, info toast to refresh later | pipeline.js:373-380 | NewScanDialog.tsx:101,146; NewScanModal.tsx:103,158 | M | New has "Cancel" (returns to setup) and a non-dismissible dialog while running; the backend job cannot be cancelled. |
| 55 | On done: toast with findings count, publish unmatched memory, reload table | pipeline.js:443-452 | ScanResultView.tsx; NewScanModal.tsx:74 | C | Unmatched list missing (see 35). |
| 56 | Done payload exposes `excluded_by_rules`, `skipped_rules`, `rules_load_failed` (legacy UI ignored them) | pipeline.py:1315-1317,1529-1531 | ScanResultView.tsx:46-73 | C | Improvement and backed. |
| 57 | A scan always creates the next MAJOR draft (X+1.0); refuses when latest is a draft | pipeline.py:108-128 | NewScanDialog.tsx:92 | CD | Mock uses `nextVersionLabel(..., 'minor')`. |
| 58 | Nav badge with overdue count (hidden at 0) | index.html:131; pipeline.js:132-142 | PageLayout.tsx:70-80 | CD | Static from fixtures; sits on "Products", not on the scans entry. |
| 59 | BL-27 monitoring: baseline count at load, poll `/api/pipeline` every 10 min, toast only when count increases, always refresh badge | pipeline.js:73-130 | none | M | NotificationsMenu is a static fixture; no polling or toast. parity.md never mentions BL-27. |

### D6. Exceptions

| # | Legacy capability | Legacy ref | New location | Status | Note |
|---|---|---|---|---|---|
| 60 | List = active exceptions of each product's latest PUBLISHED snapshot; products with no published version appear as "no published version — name" rows | exceptions.js:37-43; products.py:741-799 | governance/Exceptions.tsx | CD | Placeholder rows dropped. Description says "every finding taken out of the risk score"; draft-only exceptions are not listed (misleading). |
| 61 | Columns: product, finding, severity, category, reason + kind chip + temporary chip, published date | exceptions.js:44-54 | Exceptions.tsx:91-147 | M | Category column dropped without note. |
| 62 | Date = snapshot `publishedAt` (YYYY-MM-DD) | exceptions.js:20-24; products.py:762 | Exceptions.tsx:145 | CD | New shows exception date + author + report version; none of the three exist in the API. |
| 63 | Search (product + finding title) and severity filter, client-side | exceptions.js:60-95 | Exceptions.tsx:185-203 | C | Extended to reason/id/author; product and kind filters added. |
| 64 | Kind chip exclude/acknowledge; "temporary" is an independent flag (`exception.source == temp_excepted`) | exceptions.js:49-51; products.py:775-787 | Exceptions.tsx:18,208 | CD | New models three exclusive kinds. |

### D7. Audit log

| # | Legacy capability | Legacy ref | New location | Status | Note |
|---|---|---|---|---|---|
| 65 | Filters actor, action, entity_type, entity_id, product_id, source_ip (exact), from/to (inclusive day); applied on submit; reset | audit-log.js:15-24,86-95,324-327; audit_service.py:244-279 | admin/AuditLog.tsx:207-268 | CD | Live client filtering; actor/entity/product are selects (no list endpoints); action is multi-select (API takes one exact value). |
| 66 | `entity_id` filter | audit-log.js:21; admin.html:465 | none | M | parity.md omits it. |
| 67 | "From later than to" validation error | audit-log.js:88-90 | none | M | New returns an empty list silently. |
| 68 | Server paging (25 default, max 100), "page x of y", total, prev/next disabled at ends, newest first | audit-log.js:278-304; audit_service.py:267-279 | AuditLog.tsx:84,280 | CD | Client paging over a full array; ascending sort exists only client-side. |
| 69 | Loading / error with retry / empty states with roles (`alert` vs `status`) | audit-log.js:99-139 | AuditLog.tsx:197-205 | C | |
| 70 | Expanded row: raw action key, source IP, User-Agent, pretty JSON details | audit-log.js:175-275 | admin/_parts/AuditDetails.tsx | CD | User-Agent and raw action key missing; IP is a column; copy button added. |
| 71 | Naive timestamps treated as UTC, shown in viewer locale; tooltip with raw value | audit-log.js:143-152 | admin/_parts/audit.ts:23 | CD | New buckets by organisation time zone; backend date filter uses UTC days (up to 3 h boundary mismatch). |
| 72 | Action labels for the 16 real actions, unknown keys render raw | audit-log.js:27-50 | i18n screens-governance-admin `scr.admin-audit.action.*` | CD | Different vocabulary (gap 2); 15 of 16 real actions have no label. |
| 73 | Admin only | admin.py:236-238 | AdminGate.tsx | C | |
| 74 | Help text: finding deletions are logged only for Wiz-origin findings (those in product memory); log is append-only | admin.html:481 | `scr.admin-audit.note` | M | First half of the caveat dropped. |
| 75 | Append-only, not part of backup/restore | audit_service.py:48-53; admin.py:227 | AuditLog.tsx:199 | C | |

### D8. Overview

| # | Legacy capability | Legacy ref | New location | Status | Note |
|---|---|---|---|---|---|
| 76 | Landing page is the pipeline dashboard (active panel) | index.html:129,912 | overview/Overview.tsx | C | Hero/KPIs/charts/feed are new (section 5). |

## Gaps to fix

1. **HIGH. Memory kind/source model.** Replace `memoryKind` with the backend mapping (excepted->exclude, acknowledged->acknowledge, deleted->deleted/dropped, temp_excepted->temporary); remove the `manual` source or add it server-side; add the fourth kind to the banner, filters and impact text. Resolution: fix mock types and copy now.
2. **HIGH. Audit vocabulary.** Rebuild fixtures/labels from the 16 real actions and entity types (`system`, `user`, `finding`, `product`, `version`, `exclude_rule`). Drop labels for events that are not emitted (`auth.login`, `scan.*`, `wiz.import`, `export.pdf`, `report.autosave`, `user.create`, `template.*`, `backup.create`) or defer them as backend work. Remove `outcome` and mark actor role as needing a one-line `event_to_dict` change (`actor_role` is stored, not returned).
3. **HIGH. Scan/pipeline status semantics.** A finished scan creates a draft only; keep status/last scan unchanged until publish (or change the backend deliberately). Fix `store.addScan`, `Overview.onScanFinished`, and the `lastScan` vs `lastPublishedAt` vs `lastChecked` naming.
4. **HIGH. Scan cancel.** Replace "Cancel" with "Close in background" (legacy), keep the dialog dismissible, do not claim a stop. Add the toast.
5. **HIGH. Scan start errors.** Handle `draft_exists` (message "finish or delete the active draft"), 501, network error, and the subset rule; Overview modal must list only the product's subscriptions.
6. **HIGH. Draft handling on save.** Add "Update draft vX" mode (type `draft`) and block Major/Minor with the 409 explanation while a draft exists, on both Versions and Export cards; scan start must also respect it.
7. **HIGH. Next-version preview.** Implement rollover (minor +1 >= 10 -> (X+1).0), draft-equals-latest case, and compute from the product's latest version everywhere (SaveVersionCard, Export VersionCard, NewScanDialog -> Major).
8. **HIGH. Export PDF of a stored version.** Decide: reuse the legacy editor path (applySnapshot + client HTML + `/api/render-pdf`, with unsaved-changes confirm, draft watermark, minor-version regression chapter) or add a server-side endpoint. Currently only a toast.
9. **MED. Tier thresholds.** Reconcile 15/35/60 (chips, pipeline) vs 10/30 (tooltip) vs [20,40,70] (kit). Pick one, document, and use it in the PDF/exports too. Also show the score explanation (G7) on version rows or compare.
10. **MED. "Due soon" window and frequency model.** 30 days vs 14; calendar months vs days. Either keep monthly/quarterly/annual (DB CHECK) or plan a migration; adjust `scanDue`.
11. **MED. Environment field.** Free text (max 100) in the DB; enum in the UI loses existing values on edit. Use a combobox with free input or migrate values.
12. **MED. Product form vs backend.** Email optional in UI but backend returns 400 on empty; owner required in UI but optional in backend; need >=1 subscription (backend) vs empty list; caps 128 vs 100 and no 50-id cap; name 60 vs 100. Align validation with `_validate_product_fields`.
13. **MED. Memory remove side effects.** Warn that removal also clears same-rule/same-source entries (and fan-out siblings via `clear_siblings`); show "N selected, up to M removed". Drop the claim of exact-N removal.
14. **MED. Memory fields without persistence.** status (active/stale/temp-consumed), lastSeen, createdAt/By, looseMatch, "mark reviewed", entry id: decide backend additions (columns, `consumed_at` already exists but consumed rows are deleted) or drop the controls. Cross-product list needs an endpoint.
15. **MED. Unmatched memory at scan time.** Show the unmatched entries (with "remove from memory" for editors, per-entry error, dismiss) in `ScanResultView` and the Import result, or define the Memory-tab stale view as the replacement and persist it (`_unmatched_memory` is stripped from version payloads and kept only in the scan snapshot).
16. **MED. BL-27 monitoring.** 10-minute poll of `/api/pipeline`, toast only when the overdue count increases, live nav badge. Note in parity.md.
17. **MED. Exceptions list scope.** Say "published versions only"; restore placeholder rows for products without a published version (or a footnote); restore the Category column; drop author/report-version/exception-date or add backend fields; model `temporary` as a flag on exclude/acknowledge.
18. **MED. Audit filters and paging.** Real API: server paging (max 100), exact-match text filters, single action, `date_from`/`date_to`; no actor/entity/product lists. Use text inputs or add `/audit-log/facets`; add `entity_id` filter; restore from>to validation; CSV export must page through the API or get an export endpoint; keep UTC-day semantics or document the tz mapping.
19. **LOW. Audit row detail.** Add User-Agent and raw action key; restore the Wiz-origin caveat for `finding.delete`.
20. **LOW. Versions tab publish pre-check.** Reuse the Export readiness model before publishing from the Versions tab (warn, like legacy).
21. **LOW. Diff identity.** Finding ids are per-scan counters; diff by `_ruleKey`/title or accept false added/resolved pairs; decide before wiring.
22. **LOW. Compare narrative language.** `/api/generate-diff-summary` has no language parameter; the EN narrative needs a backend change or an "AI text is Hebrew" note.
23. **LOW. Registry no-version card.** Show "no versions" instead of v— and a green tier badge.
24. **LOW. Misc.** Version time of day; "New check" prefill consumer and no-subscriptions warning; Memory 2000-entry cap and 429 message; scan-running 409 on version delete; Overview sort order (ok before noScans) and next-due/version columns; pipeline KPI "upcoming" naming.

## parity.md corrections

products/parity.md:
- Row 5: "next version number previewed" is computed without rollover or draft handling (gap 6, 7); "saves as a draft" ignores the one-draft rule.
- Row 8c/8: "kept" for PDF/JSON is toast only; legacy PDF behaviour (regression chapter, editor side effects) is not represented. Honest-gaps list admits the toast but not the missing behaviour.
- Row 8d: omits the pre-publish details warning (legacy products.js:702).
- Row 8e: omits the "scan running" 409 block.
- Row 17: status is defined by last scan; real definition is last published (draft scans do not change it). "ok" label differs from `upcoming`; "due this month" is 30 days in legacy, 14 in code.
- Row 18/19/20: scan result lists "partial" with per-type status; backend does not expose failed query types (`failed_types` is local, silently swallowed). Query-type selection is not accepted by `start-scan`. "Cancel" does not exist server-side.
- Row 21: "Product Memory (backend only, only an unmatched warning)" understates legacy: the unmatched panel has per-entry drop (editor only), dismiss and error handling (ui.js:557-664). Kinds list (exclude/acknowledge/temporary) omits `deleted`. "expire" has no backend; "remove" sweeps siblings.
- Row 22: owner email is optional in the UI but backend rejects empty email.
- Row 1-3: product form claims "kept" while env/frequency models changed (gaps 10-12).
- Not mentioned at all: BL-27 polling/toast, scan 501/409 handling, one-draft rule, x.9 rollover, category column of exceptions.

governance-admin/parity.md:
- Section 1: "Cross-product exceptions list ... kept" omits published-only scope and the placeholder rows; "Category" column not listed as dropped; "author", "report 2.1" and exception date are not in the API (listed as open only generally).
- Section 1: "Temporary exceptions shown with purple chip and report version": the API has a `temporary` boolean only.
- Section 6: "Table: time, actor + role": legacy has no role column and the API does not return `actor_role`; "denied / error badges": the backend records only successful actions; filter list omits `entity_id`; "Filters ... improved (action multi-select)": API supports one exact action; "Newest first ... sortable": ascending sort is client-only.
- Section 6: IP shown as a column (legacy: expanded row only, by design after an overflow fix); User-Agent dropped without note.
- Section 10 item 4 says new action ids "need a label key"; in fact 15 of 16 real actions have none and ~10 labelled ids are never emitted.
- Section 3: Memory "new" capabilities (status, last seen, created by, mark reviewed) are listed as new but need schema work; not flagged as backend-dependent beyond "fixtures".

## New-without-backing

| Field/control | Backend support | Note |
|---|---|---|
| Product `description` (search, card) | no | Not in model or API. |
| Product `cloud` (GCP/AWS/Azure) | no | Not in model. |
| Product `openFindings`, severity mix, sparkline trend per card | no (aggregates) | `/api/products` returns id, name, owner, env, latestVersion, latestRiskScore, lastChecked. |
| Scan frequency in days (7..90) | no | DB CHECK monthly/quarterly/annual. |
| Environment enum | no | Free text column. |
| Version `author` / findings count per version | no | Not in `_version_summary`; publish actor only in audit. |
| Version "Load" for viewers hidden, publish menu etc. | n/a | UI-only gating, fine. |
| Scan history table (date, triggeredBy, subs, status, imported, excluded, draft) | no | No scan table; only transient job + snapshot keys stripped from payloads. |
| Query-type selection for a scan | no | `start-scan` takes only `subscription_ids`. |
| Per-query-type status, count, error; PARTIAL state | no | `failed_types` not exposed; only `done/total` aggregate. |
| "Retry only failed types" (Overview) | no | No endpoint. |
| Scan cancel | no | No cancel route. |
| Fetched vs imported split | partial | `findings_count` (imported) and `excluded_by_rules` exist; fetched is derivable. |
| Memory `status` active/stale/temp-consumed | no | Stale derivable only from latest scan `_unmatched_memory`; consumed rows are deleted. |
| Memory `lastSeen`, `createdAt`, `createdBy`, history timeline | no | No columns; audit log (admin only) has actor/time of changes. |
| Memory `looseMatch` + "mark reviewed" | no | Per-finding `_matchedLoosely` only. |
| Memory `manual` source, entry id | no | Sources are excepted/deleted/temp_excepted/acknowledged; API keys entries by `sub::title`. |
| Memory bulk remove (one request) | no | One DELETE per entry (with sweep side effects). |
| Exceptions `by`, exception date, `reportVersion`, per-row id | no | API returns publishedAt, reason, kind, temporary only. |
| Audit `outcome` denied/error, actor role | no | Only successful actions recorded; `actor_role` stored but not returned. |
| Audit actor/entity/product selects, multi-action, ascending sort, CSV export of full result | no | API is server-paged, exact-match, one action; no facet or export endpoint. |
| Overview ActivityFeed (scan started, import, export, priority edit), notifications (expiring exception, PDF ready), ChartsRow/KpiStrip history | no / partial | Audit records none of those events and is admin-only; charts are computable client-side from report + versions. |

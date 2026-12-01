# Parity audit: C. Review, export, PDF, interactive HTML, XLSX, JSON, backup/restore

Audited 2026-12-01 (read-only). Legacy read first (export.js, export-sanitize.js, regression-utils.js, report-technical.js, findings.js buildSnapshot/buildReportHtml/preview/download, products.js version/regression/save flow, ui.js stepper, backend reports.py / files.py / products.py / ai.py / admin.py / xlsx_service.py / pdf_service.py, interactive_export_template.html, index.html export panel). Then parity.md and `frontend/src/screens/report/{Export,Review}.tsx`, `_parts-import/export/*`, `_parts/Review*.tsx`, `_lib/readiness.ts`, `_lib/reportStore.ts`, `screens/library/*`, `screens/admin/_parts/*`, `lib/prefs.ts`.

Note: every new screen is a mock (timers + toasts). "COVERED" means the control exists and its design matches the legacy behaviour; wiring is Phase 3. Legacy paths below are relative to repo root; `legacy js` = `static/js/src`.

## Summary

Counts (52 capabilities): COVERED 19, COVERED-DIFFERENTLY 21, DROPPED-DOCUMENTED 0, MISSING 10, CLAIMED-BUT-ABSENT 2. NEW-WITHOUT-BACKING: 22 items (last section).

Top 5 risks:
1. Export options have no single source of truth. Golden 5, severity sort and report language each exist twice or three times (Details, Review, Export) as unlinked `useState`; `reportStore` holds none of them. Export would pass different flags than Review shows. (Gap 1)
2. Role gating contradicts the backend: Export test asserts "downloads stay available" for viewers, but `/api/render-pdf`, `/api/export/html|xlsx`, `/api/export-zip` are `require_role("editor")` (403 for viewers). Only CSV and JSON are client-only. (Gap 2)
3. Save-as-version contract is wrong: backend always creates a DRAFT, publish is a second call, `type:"draft"` updates the open draft, creating a new version while a draft exists returns 409, notes (500 chars) are part of the payload. VersionCard models one-step publish, local next-version, no notes. (Gap 3)
4. Golden 5 pin / reorder / exclude (Review) and "regression chapter" switch have no builder support: `buildGolden5Html` is automatic top-5 by severity with no input, regression chapter is injected only in the per-version PDF for minor versions with zombies. Needs a decision, and the PDF builder is frozen without approval. (Gaps 5, 9)
5. Customer-facing payload hygiene: `buildSnapshot()` includes `formDraft` (in-progress form text) and `meta.coverImage`, and `/api/export/html` embeds the whole snapshot via `report_data | tojson` (`export.js:807`). The new Export must send a whitelisted payload. Also 20 MB cap with base64 evidence images and raw English error messages. (Gaps 6, 7)

## Capability table

Status codes: C = COVERED, CD = COVERED-DIFFERENTLY, DD = DROPPED-DOCUMENTED, M = MISSING, CBA = CLAIMED-BUT-ABSENT.

| # | Legacy capability | Legacy ref | New location | Status | Note |
|---|---|---|---|---|---|
| 1 | PDF export button, disabled with no findings, loading class, status text, server error text shown | export.js:728-794; reports.py:93; index.html:684 | Export.tsx:147 (mock timer PDF_MS) | C | `noFindings` guard + `?pdf=fail` toast with retry. No real `/api/render-pdf` call yet |
| 2 | "Include Golden 5" checkbox, default ON, persisted `export-golden5-enabled` | export.js:1405-1413 | Export.tsx:46,116 Switch default true | CD | Not persisted. Duplicated by Review GoldenCard (own state) |
| 3 | "Sort by severity" checkbox, default OFF, persisted `export-severity-sort-enabled`; passed as `severitySort` to buildReportHtml | export.js:1415-1423, 735 | Export.tsx:47,117 default **true**; Review OptionsCard ReviewParts.tsx:376 default true | CD | Default flipped, not persisted, two unlinked copies. OFF = group by category (not "unsorted") |
| 4 | Report language he/en: `report-lang` (meta.reportLang), restored from `export-pdf-lang` on load; drives all `t.*` strings in buildReportHtml | export.js:1439-1447; findings.js:1371,2919 | Export.tsx:48,122; Details.tsx:282; ReviewParts.tsx:378 | CD | THREE independent controls. Legacy pref key lost |
| 5 | Golden 5 chapter: top 5 non-excepted by severity (stable order), title cut 80, impact 200, first non-preamble rec 150, regex-injected after exec-summary + TOC entry | export.js:676-760 | model.ts:140 `pickGolden5` (tie-break priority, resourceCount, id); ReviewParts.tsx:300 GoldenCard | CD | Auto rule kept but tie-break differs from legacy (severity only). Pin/reorder/exclude = new, unsupported by builder |
| 6 | ZIP export: report.pdf + findings.json (`{version:1, meta, findings}`), acknowledged dropped, internal fields stripped | export.js:878-934; reports.py:274-336 | FormatsCard.tsx:21 | CD | Tile hint says "PDF, HTML and data": no HTML in the bundle. Applies golden5 + sort like PDF |
| 7 | Interactive HTML export (`/api/export/html`, snapshot + sanitised findings) | export.js:797-831; reports.py:169-223 | FormatsCard.tsx:22 | C | Payload hygiene gap 6 |
| 8 | Interactive HTML viewer: search, severity select, "show excepted" (default off), category chips + facet counts, severity sort toggle, result count, RTL he only | templates/interactive_export_template.html:508-532, 852-1055 | n/a (template reused unchanged) | C | Template has no options, ignores report language (always he/RTL) |
| 9 | Report HTML preview in new window (`isDraft`, `severitySort`); popup-blocked alert | findings.js:4082-4099 | PreviewDialog (PaperPreview.tsx) + "preview" tile (FormatsCard.tsx:26,94 toast only) | CD | New dialog is a schematic of 3 pages, not the real HTML. No popup-block handling |
| 10 | Report HTML download (editable file, sets `cspm_has_exported`) | findings.js:4101-4121 | FormatsCard "preview" tile Download | CD | Conflated with preview in one tile; flag dropped (see 45) |
| 11 | XLSX export (12 cols, he headers, RTL sheet, severity-sorted, ack dropped, 400 "No findings" mapped to he text, 413 mapped) | export.js:834-875; reports.py:226-271; xlsx_service.py | FormatsCard.tsx:23 | C | Error mapping lives only for XLSX in legacy (gap 7) |
| 12 | CSV export (13 cols incl. exception kind, BOM, CRLF, severity-sorted, **includes** acknowledged, client-only, empty => warning toast) | export.js:22-82 | FormatsCard.tsx:24 | C | Tile disabled when empty (ok). Hint "can be imported back": array fields joined by "; " but import splits on newline, so not lossless |
| 13 | JSON config download (`buildSnapshot()` incl. formDraft; notes + `_wizSourceId` stripped) | findings.js:1351-1400, 4124-4138 | FormatsCard.tsx:25 | C | Disabled when no findings (legacy allowed empty download) |
| 14 | JSON config load: validates (`meta` + `findings[]`), BL-39 priority defaults, `applySnapshot` replaces the whole report, **no confirm** | export.js:157-182; findings.js:1422 | FormatsCard.tsx:76-91 (toast only) | C | Control exists. Add overwrite confirm (improvement) |
| 15 | CSV import: Wiz format auto-detect (`rule.shortid`/`rule.name`) + generic (he/en headers), severity map (default medium), category auto KSPM, priority defaults, appends (no dedupe, no filter rules, no memory) | export.js:184-413 | HistoryCard.tsx:94-112 (toast only) | C | Control only; behaviour and format list not in parity.md |
| 16 | Baseline JSON load + comparison panel (new / closed / severity changed lists by id), language-reactive | export.js:416-502 | HistoryCard.tsx:97-141 chip only | CBA | parity says comparison view "belongs to Review/Compare": Review compares published versions only (ReviewParts.tsx:395), not a loaded file; chip is not connected to Review. (Legacy `_loadedBaseline` never reached the PDF either) |
| 17 | Save state to server (`/api/upload-state`, server assigns `state_<12hex>.json`, shows id) | export.js:937-954; files.py:41 | HistoryCard.tsx:69-86 (name prompt) | CD | Name prompt has no backend (gap 13) |
| 18 | Upload state JSON file to server (validates JSON, 400 otherwise) | export.js:957-975; files.py:41 | Library.tsx UploadCard | C | Library also accepts CSV (no backing) |
| 19 | States list: client / date / size; load, download, delete (confirm) | export.js:978-1090; files.py:69-118 | Library states pane; Library.tsx:96 load confirm | C | Load now confirms (improvement). Columns product/version/owner unsupported |
| 20 | States list `corrupted` flag when a state file is unreadable | files.py:93-104 | none | M | Add row state "unreadable" |
| 21 | Outputs list: name / type / size, download, delete (confirm), paging 100/200 | export.js:1018-1103; files.py:121-180 | Library outputs pane | C | |
| 22 | Only the PDF is written to `output/` (render-pdf); ZIP/HTML/XLSX/CSV/JSON are never stored; files older than `CLEANUP_DAYS` (30) removed **at startup only** | reports.py:134; app.py:453-480 | Export.tsx:73, FormatsCard.tsx:50 add every format to history; Library retention banner | CD | History/Library would list files the server never keeps; "days left" needs mtime in the API |
| 23 | Save as product version: product picker (sorted he), fails with toast when no products | products.js:1136-1148, 1266-1353 | VersionCard.tsx:81-92, pickers 150-178 | C | |
| 24 | Version type minor / major (new product -> v1.0) | products.js:1288-1296; products.py:511 | VersionCard.tsx:93-103 | C | Label computed locally from `REPORT.version` (server computes `_next_version`) |
| 25 | `type:"draft"`: update the open draft ("update draft vX") | products.js:1297-1302; products.py:530-532 | none | M | |
| 26 | Version notes (<=500 chars, shown on timeline) | products.js:1278, 594; products.py:515-525 | none | M | |
| 27 | Open draft blocks a new major/minor (409 "publish or delete the draft first") | products.py:534-537 | none | M | VersionCard offers Major/Minor even when a draft exists |
| 28 | Publish: separate `POST .../publish`, confirm "cannot undo", 409 if already published | products.js:692-709; products.py:698-724 | VersionCard.tsx:42-57 (status radio + confirm) | CD | Backend needs create-draft then publish (2 calls); no atomic "publish" |
| 29 | Pre-publish check: warn-only list (12 detail fields + risk + >=1 env + exec summary + key topics), confirm "continue and publish" | products.js:85-102, 702-707 | readiness.ts:88-137; VersionCard.tsx:36-39 | CD | New adds hard blockers (no findings, no summary); drops cloud, overall risk; adds footer + cover note as required. Behaviour is stricter than legacy |
| 30 | Unsaved-changes confirm before loading a version / exporting a version PDF (BL-30 hash check) | products.js:663, 682; findings.js:1411 | ProductVersions.tsx:111 (toast only) | M | Cross-ref products audit; note `_exportVersionAsPdf` applies the snapshot INTO the editor |
| 31 | Version PDF: `buildReportHtml({isDraft: status==='draft', severitySort})` (Golden 5 not applied), regression chapter, `POST /api/render-pdf?productId&ver` (both required, validated) | products.js:733-897; reports.py:111-125 | Review BaselineCard + Review switch; ProductVersions toast | CD | Main Export has no regression option; per-version PDF is mock |
| 32 | Regression rule: only when current version is minor (y>0); baseline = highest published < current; chapter only if zombies>0; AI failure degrades to table only; never blocks export | products.js:21-25, 765-869 | reviewModel.ts:25 `trendApplies` = same major as baseline | CD | Different rule; Review shows the card with "none" baseline as warning |
| 33 | Zombie definition: was excepted in baseline (not temp-excepted) and is active now, matched by trimmed-lowercase title | regression-utils.js:18-42 | ReviewParts.tsx:412 columns "last open in / closed in" (`ZOMBIES` fixture) | CD | New table speaks of "closed" findings; legacy rule is about exceptions. Needs the legacy rule or a new backend history |
| 34 | AI executive summary: payload title/severity/category/exception only, acknowledged dropped, `model`, `client`; toast; fires `input` | export.js:1171-1238; ai.py:119 | ReviewParts.tsx:112-210 SummaryCard | C | Adds approve checkbox + 3-step progress (mock). Textarea maxLength 2000 is new |
| 35 | Key topics: plain textarea, one topic per line, rendered by `linesToListHtml`; AI "suggest topics" | export.js:1240-1300; findings.js:3223 | ReviewParts.tsx:215-296 TopicsCard (title + body cards) | CD | Body has no place in the PDF (lines only). Serialise title only or extend builder (approval) |
| 36 | AI model selector, shown only with a model list from `/api/health`, saved `cspm.aiModel`, passed as `model` to every AI call | export.js:1124-1160 | none | CBA | report-core parity says "moved to profile menu (G10)": no model picker exists in `frontend/src` (`AI_MODEL` is a display constant) |
| 37 | AI controls appear only when `/api/health.ai_enabled`; 501 otherwise | export.js:1129-1168; ai.py:211 | none (always shown) | M | Hide/disable AI buttons without a key |
| 38 | Draft watermark ("טיוטה"/"DRAFT") from `isDraft` | findings.js:3226-3233, 4089, 4108; products.js:756 | Export.tsx:60,139 note + PaperPreview draft mark | CD | Legacy watermark exists ONLY in preview, HTML download and version PDF. Main PDF/ZIP (`export.js:736, 886`) never pass `isDraft`, and `loadedVersionStatus` is set only after loading a version. Note promises PDF watermark |
| 39 | Acknowledged findings: hidden in PDF, interactive HTML, ZIP json, XLSX (client + server defence); kept in CSV, JSON config, server states, autosave | export-sanitize.js:40; reports.py:194,249,306 | model.ts:26 comment "hidden everywhere" | CD | Not everywhere: copy and hints must say CSV / JSON keep them |
| 40 | Excluded (kind exclude / temp) findings are rendered as FULL cards with exception banner, counted per severity with "excepted" annotation, appendix status "מוחרג"; in severity-sort mode moved to a final "מוחרגים" section; score 0 | findings.js:2944-2951, 2959-2967, 3090-3094, 3154-3159, 3202 | model.ts:26 comment ("short appendix"); PaperPreview.tsx FindingsPage filters `state==='normal'` | CD | Estimate and preview misdescribe excluded findings |
| 41 | Download file names: client-side `cspm_report_<client>_<cloud>_<env>_<DD-MM-YYYY>.<ext>` (he chars kept); server Content-Disposition uses ASCII slug of the same | findings.js:2646-2658; reports.py:56-90 | model.ts:32 `<product>-<ver>[-draft]-report-<lang>.pdf` | CD | Cosmetic; pick one convention. Server copy in `output/` is `cspm_report_<hex>.pdf` |
| 42 | Limits: body <=20 MB (PDF/ZIP/HTML/XLSX, 413); only XLSX maps 413/400 to he text, PDF/ZIP/HTML show raw English `err.error`; evidence = base64 data URLs inside the HTML | reports.py:108,181,236,286; export.js:850-854 | Export.tsx:69 generic toast | M | Map 400/403/413/500; warn before export when the payload nears 20 MB |
| 43 | Roles: PDF, HTML, ZIP, XLSX, upload/save/delete = editor; list/download = viewer; CSV/JSON/preview = client-only | reports.py:94,150,170,227,275; files.py | Export.tsx `canWrite` only on server/import/version cards; Export.test.tsx:105 | CD | Viewer can click PDF/ZIP/HTML/XLSX in the new UI and would get 403 (gap 2) |
| 44 | PDF order in category mode follows the Findings list sort (`state.findingsSortState`) | findings.js:2991-3007 | none | M | Hidden coupling; new has no list-sort link. Either carry it or document that category mode = ID order |
| 45 | `cspm_has_exported` set by PDF / ZIP / HTML download -> 4th sidebar progress step "export" | export.js:783, 924; findings.js:4119; ui.js:277 | readiness.ts:129 (export always `todo`) | M | Not documented as dropped; replace with "last export time" from history or drop with reason |
| 46 | Autosave to `cspm_report_autosave` (500 ms debounce + 10 s + beforeunload, quota warning), `autoRestore`, click-to-save indicator | export.js:504-579 | Details SaveStatus (state only); `cspm2_report_flow` in sessionStorage (reportStore.ts:107) | M | Owned by report-core audit; listed because "restore" is part of the export panel. sessionStorage is not a replacement (lost on tab close) |
| 47 | PDF header/footer fed from `meta` (team, client, env stages, report date, consultant, footerText); cover note / org name in html | pdf_service.py:193-246 | Details fields | C | Export must send full `meta` (`snapshot.meta`) with the HTML |
| 48 | PDF outline + tagged PDF, A4, margins 30/20/10 mm, TOC links | pdf_service.py:699-714 | Export.tsx:107 estimate text "table of contents and bookmarks" | C | Builder unchanged |
| 49 | Button states: disabled while running, `btn-loading`, `aria-live` status line | export.js:731-793 | Export.tsx:146-156 | C | |
| 50 | Admin backup download (DB ZIP: users, products, templates, exclude rules, snapshots, findings, memory; `backup_info.json` row counts) | admin.js:340-380; admin.py:249-309 | Backup.tsx / BackupPanel.tsx | C | |
| 51 | Restore: `.zip` only, danger confirm, server validates (<=500 MB, <=100 files, expected names), transactional, verifies counts, resets sequences, invalidates sessions, audits | admin.js:382-448; admin.py:312-440 | RestorePanel.tsx (typed confirm word, steps, limits banner) | C | Better than legacy |
| 52 | Backup scope: DB tables only; excludes `states/` and `output/` files and the audit table | admin.py:40-55, 227 | admin-backup copy ("audit" warning only) | CD | State all excluded stores in the restore warning |

## Gaps to fix

1. HIGH. Single source of truth for export options (Golden 5 on/off, severity sort, language, regression chapter, Golden picks). Add them to `reportStore` (or a `reportOptions` slice), have Export read them, and delete the duplicate controls (keep ONE place: Export card, Review shows a read-only summary or deep link). Re-introduce persistence (migrate `export-golden5-enabled`, `export-severity-sort-enabled`, `export-pdf-lang`) or decide server-side per report. Resolution: add control wiring.
2. HIGH. Viewer export policy. Backend: PDF/HTML/ZIP/XLSX need `editor`. Either disable those tiles for viewers with a viewer note, or change the backend role (policy decision, ask the user first). Update `Export.test.tsx:105` accordingly.
3. HIGH. Rebuild VersionCard around the real contract: create (draft or major/minor) -> optional publish; show "update draft vX" when the latest is a draft and hide Major/Minor then (409 otherwise); next-version label from server latest, not `REPORT.version`; add notes (<=500); publish = confirm + two calls; keep the "details missing" warn-confirm. Resolution: add control (notes, draft mode).
4. MED. Baseline JSON compare: either restore the comparison panel (new / closed / severity changed, by id) for a loaded file and connect the chip to Review, or drop it with a reason (Review compares published versions; file baselines are redundant). Remove the dead chip otherwise.
5. MED-HIGH (needs approval: PDF builder). Golden 5 pin/reorder/exclude: `buildGolden5Html` takes no input and is regex-injected into builder output. Options: (a) drop pins and keep auto top-5 with a read-only preview, (b) extend the extracted builder with `goldenIds` (explicit approval). Align `pickGolden5` tie-break with legacy (severity only) or document it so preview = PDF.
6. MED (privacy). The Export payload must be whitelisted: no `formDraft`, no `meta.coverImage` in the interactive HTML / ZIP json, no `_*` internal fields, acknowledged dropped. Current legacy sends the full snapshot to `/api/export/html` and the template embeds it. Add a unit test on the payload builder.
7. MED. Error and size handling: map 400/403/413/500 to localized text for every format (legacy does it only for XLSX); estimate payload size (evidence data URLs) and warn before the 20 MB cap; keep the "PDF saved to server" outcome truthful (only the PDF is stored).
8. MED. AI gating: hide or disable all AI buttons when `/api/health.ai_enabled` is false (501), implement the model picker parity.md says exists (profile menu) and pass `model` on every AI call (`cspm.aiModel`).
9. MED. Regression chapter: align with legacy rules (minor versions only; baseline = highest published below current; only if zombies>0; AI failure degrades to the table; never blocks) or document the new rule; add `?productId&ver` to per-version PDF; and decide whether the main Export PDF may include it (legacy: no). Zombie semantics (was excepted -> active again, by title) vs the new "closed in" table: use legacy or add backend history.
10. LOW-MED. Draft watermark: legacy main PDF/ZIP never pass `isDraft`. The new note promises it. Pass `isDraft` from Export (caller change only) or reword the note.
11. MED. Key topics model: PDF renders lines only. Either serialise `title` per line and drop `body`, or extend the builder (approval). Same for `execSummary` (maxLength 2000 is new).
12. LOW. Copy fixes: ZIP hint (no HTML inside), acknowledged "hidden everywhere" (CSV, JSON, saved states keep them), excluded findings are full cards (estimate/preview), "sort off = grouped by category", CSV "importable back" only for single-value arrays.
13. MED (backend decision, ask first). Library fields without API: output date, owner, product, version, days left (needs mtime in `/api/list-outputs`), custom state file name, CSV upload, bulk delete (loop DELETEs), per-report history. Either add API fields or drop columns. Also startup-only cleanup means "days left" is advisory; decide whether to add a periodic job. Handle `corrupted` states.
14. LOW-MED. CSV import: define column mapping rules (Wiz and generic, he/en), preview/summary, ID collision handling, and whether filter rules / memory / duplicate detection apply (legacy bypasses all three; Wiz paths do apply them per project memory).
15. LOW. JSON and CSV load replace or append without any confirm; add overwrite confirm. Library "load" already confirms.
16. MED. Autosave / restore, `cspm_report_defaults`, `cspm_has_exported`: pick replacements or document drops (autosave: sessionStorage is not equivalent; beforeunload warning absent). Legacy also drops finding `notes` from every snapshot (`findings.js:1377`), so the new Notes tab needs an explicit persistence decision.
17. LOW. English reports: chapters Golden 5 (`export.js:722`), regression, severity-sort section titles, exception banner, and the PDF header/footer (`pdf_service.py:218, 243-244`) are hardcoded Hebrew. Export offers `en`: document, or fix inside the builder with approval.
18. LOW. Category-mode ordering follows the Findings list sort (`findings.js:2992`): label or remove.
19. LOW. Version-PDF entry (ProductVersions): confirm-before-overwrite and `applySnapshot` side effect (`products.js:744`) must not carry into the new design; PDF should render from the stored version without touching the working report.
20. LOW. JSON config download should stay enabled with no findings (legacy allowed it).
21. LOW. Preview in a new window: keep popup-blocked handling if a real HTML preview is added.
22. LOW. Backup copy: list what is NOT in a backup (state files, output files, audit table).

## parity.md corrections

import-export/parity.md
- Header says the legacy source was not re-read: confirmed, several rows were wrong (below).
- "draft-watermark note" under PDF: the legacy main PDF and ZIP never watermark (only preview, HTML download, version PDF).
- "ZIP ... secondary format tiles": ZIP contains `report.pdf` + `findings.json` only; the HTML claim in i18n is wrong.
- "Save to server: prompt for a file name": backend assigns `state_<uuid>.json`; no name accepted.
- "Library: date, days left": `/api/list-outputs` returns only filename/size/type; cleanup is by mtime at startup only.
- "Upload JSON / import CSV ... one drop zone (CSV to outputs)": a CSV is not uploadable server-side in legacy (CSV import is client-side into the report). The `upload-html` endpoint has no UI.
- "Baseline comparison result view belongs to Review/Compare": not true for a loaded JSON file; Review only diffs published versions.
- "Save as product version: Major/Minor, draft/published": backend always creates a draft first; notes and draft-update omitted.
- "Recent outputs ... all formats": server stores only PDFs.
- "Pre-publish checklist (blockers)": legacy is warn-only; blockers are an addition and need the user's approval.

report-core/parity.md
- "Golden 5: placed (pin, reorder, exclude)": legacy has no such control; picks do not reach Export or the builder.
- "Regression chapter option: placed": legacy has no option; automatic only in the per-version PDF.
- "AI model picker: moved to profile menu (G10)": not implemented anywhere.
- "Severity sort / Report language: placed" on Review: duplicates of Export and Details, unlinked.
- "Key topics: editable cards": data model differs from the plain-lines field the PDF consumes.
- "Zombies (returned findings)": legacy rule is excepted-then-active by title.
- "Exec summary approve checkbox / Drafts checklist row": no legacy equivalent (fine, but no backing).

## New-without-backing

| Field / control | Backend support |
|---|---|
| PDF page / size estimate | no (needs a render; could estimate client-side from builder HTML length) |
| Paper preview pages (cover, summary, findings) | no (schematic; real preview = `buildReportHtml` output) |
| "Recent outputs for this product" history | partial: `/api/list-outputs` is global, no product/report filter |
| Every format added to history with 30-day countdown | no (only PDF is stored) |
| Output "days left" badge and Library retention banner | no (no mtime/age field; cleanup at startup only) |
| Library columns product / version / owner / date | no |
| Library search, type filter, paging, bulk select + bulk delete | client-side only; no bulk endpoint |
| Library CSV upload to outputs | no |
| Save-to-server custom file name | no |
| Product change from Export (picker) | yes (`/api/products`) |
| Computed next version label | partial (server `_next_version`; client needs latest version) |
| Pre-publish blockers (no findings, no summary) | no server validation; `/publish` has no checks |
| Publish in one step | no (create draft then publish) |
| Executive summary "approve" checkbox and "drafts" readiness item | no (store only) |
| Executive summary 2000-char limit | no |
| Key topics with title + body, reorder | no (single `meta.keyTopics` string) |
| Golden 5 pin / reorder / exclude + live preview | no |
| Regression chapter switch | no |
| Baseline select + diff counts (new / fixed / changed) | yes (versions API; `/api/generate-diff-summary` for narrative) |
| Zombie table "last open in / closed in" | no (needs cross-version history) |
| AI trend narrative regenerate | yes (`/api/generate-regression-trend`, needs prev snapshot + zombies) |
| Restore preview (current vs in-backup row counts), per-step progress | no (single synchronous `/api/admin/restore`; `backup_info.json` has counts so a client-side preview is possible) |

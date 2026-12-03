# Parity audit: A. Report workspace (findings editing + report details)

Scope: legacy `static/js/src/{findings,duplicates,memory-match,template-fill,secret-fill,config-fill,vpc-fill,pod-namespace,resource-cap,priority-defaults,apply-templates,linkify,report-technical,new-findings,state}.js`, `export.js` (autosave, defaults, AI buttons: the only place they live), `ui.js` (stepper), `index.html` 241-674, `backend/routes/{ai,reports}.py`, `products.py:1038` (duplicates). New: `frontend/src/screens/report/**`, `screens/_lib/**`, `mocks/{selectors,ext-report-core}.ts`.
Abbreviations: F=findings.js, X=export.js, U=ui.js, H=index.html, MM=memory-match.js. New paths are relative to `frontend/src/screens/report/` unless they start with `kit/`, `mocks/`, `screens/`.
Method: legacy read first; every "New location" below was opened in the new code (not taken from parity.md). Import-time pipelines (`apply-templates`, `resource-cap`, `pod-namespace`, `new-findings`, `memory-match` apply/compute, `secret/config/template/vpc-fill` extraction) belong to the Wiz import area; here I only check their reachable UI (template picker, loose-match banner) and flag what the editing screens must still honour.

## Summary

116 legacy capabilities audited: COVERED 43, COVERED-DIFFERENTLY 48, DROPPED-DOCUMENTED 3 (1 sound, 2 unsound), MISSING 21, CLAIMED-BUT-ABSENT 1. NEW-WITHOUT-BACKING: 19 controls/fields listed at the end (7 with no backend support at all). 28 gaps (7 high, 13 medium, 8 low). 17 parity.md claims corrected or confirmed.

Top 5 risks
1. Product Memory side effects are gone from every action that wrote them (delete, exclude, acknowledge, temporary, un-dismiss, duplicate-merge): next import will resurrect deleted findings and forget exceptions (F:377-407, 616-668, 1036-1047, 4269-4339; duplicates.js:291-297).
2. Priority data model is incompatible: new `P1..P4` vs the stored Hebrew strings (5 tiers + custom) that drive due dates (F:800-819), BL-39 defaults (priority-defaults.js:7-12, backend `priority_defaults.py`) and the PDF treatment plan.
3. Tighter validation blocks legacy/imported data: title >= 5, description >= 10, exception reason >= 3 required (formModel.ts:113-121, Dialogs.tsx:40) where legacy needs only id + title and the reason is optional (F:2389, H:499). Memory-restored exceptions (`reason:''`) and temp exceptions (`reason:''`) cannot be re-saved.
4. No real persistence/safety net: autosave (500 ms debounce + 10 s + beforeunload + quota error), restore at boot, form draft, `hasUnsavedChanges` guard, defaults in localStorage are all absent (X:505-645, F:1538-1568; products.js:663,682). The "saved HH:MM" dot is a 700 ms timer (Details.tsx:72-77).
5. AI wiring does not match the backend contract: enrich rewrites description instead of summarising remediation into `recs` and does not skip already-enriched findings (F:1993-2003); no `ai_enabled` gating/501 handling; the model picker that parity.md says "moved to the profile menu" does not exist.

## Capability table

| # | Legacy capability | Legacy ref (file:line) | New location | Status | Note |
|---|---|---|---|---|---|
| 1 | Client name | H:258 | Details.tsx:174 | COVERED | Required in new (legacy optional) |
| 2 | Subscription IDs, one per line | H:262 | Details.tsx:177-186 (TagInput.tsx:60) | COVERED-DIFFERENTLY | Tag chips; regex `^[a-z0-9][a-z0-9._:/-]*$` + required (detailsModel.ts:125,137); must serialise back to newline text |
| 3 | Cloud field (free text, placeholder AWS/GCP/Azure/Multi-Cloud) | H:266 | Details.tsx:188-190 | COVERED-DIFFERENTLY | Select GCP/AWS/Azure only |
| 4 | "Multi-Cloud" / any free value; old-snapshot migration env->cloud | H:266; F:1437-1442 | none | MISSING | Legacy snapshots with `cloud:'multi-cloud'` have no option |
| 5 | Environment stage chips dev/test/prod/preprod | H:270-275; F:1358 | Details.tsx:196-201 | COVERED | Stored as comma string in legacy |
| 6 | Consultant | H:279 | Details.tsx:204 | COVERED | Required in new |
| 7 | Team name / title (blank -> "CSPM Report" in PDF) | H:283; F:2931 | Details.tsx:207 | COVERED | Fallback stays in PDF code |
| 8 | Organisation name | H:287 | Details.tsx:210 | COVERED | Required in new; fixture starts empty |
| 9 | Report date: typed DD/MM/YYYY, picker, "today", 8-digit auto-format | H:292-295; F:1101-1146, 1196-1246 | Details.tsx:216-227; kit/forms/dateInput.ts:9-17 | COVERED | Parser accepts / . - and ddmmyyyy |
| 10 | Scan range from/to + "end today"; stored as `'from - to'` string | H:307-316; F:1147-1194 | Details.tsx:242-256 | COVERED-DIFFERENTLY | Two dates + range validation (detailsModel.ts:146); serialise to `meta.range` string at wiring |
| 11 | Overall risk select (none / נמוכה / בינונית / גבוהה / קריטית), printed on cover | H:320-326; templates/report_template.html:117 | Details.tsx:228-241 | COVERED-DIFFERENTLY | auto + tier 1-4; `auto` has no backend meaning, tiers must map to the Hebrew strings the PDF prints |
| 12 | Report version free text, default 1.0 | H:330; F:1370 | Details.tsx:257-259 | COVERED-DIFFERENTLY | Regex `^\d+(\.\d+){0,2}$` (detailsModel.ts:126) rejects legacy free-text versions |
| 13 | System version badge | H:334; F:1463-1466 | Details.tsx:260-270 | COVERED | Fixture value; real value comes from `snapshot.version` |
| 14 | Executive summary textarea | H:344 | Review: ReviewParts.tsx:112-213 | COVERED | Moved (approved IA); max 2000 chars new |
| 15 | Key topics textarea (multi-line string) | H:348 | Review: ReviewParts.tsx:216-297 | COVERED-DIFFERENTLY | Structured {title, body} cards; PDF/AI use a string |
| 16 | Footer text | H:358 | Details.tsx:274-276 | COVERED | 120-char cap + required are new |
| 17 | Cover note (blank -> default sentence in PDF) | H:362; F:2934 | Details.tsx:277-279 | COVERED | 300-char cap new |
| 18 | Report language he/en (drives PDF + report labels) | H:366; F:2919 | Details.tsx:281-295 | COVERED | Same field also edited in Review (ReviewParts.tsx:378) and Export (Export.tsx:47), not linked |
| 19 | Cover image: upload, preview, "revert to default" (/assets/cover.png), stored as data URL | H:373-374; F:2660-2709 | Details.tsx:296-303; CoverPreview.tsx | COVERED-DIFFERENTLY | PNG/JPEG, 5 MB; `File` is not storable (detailsModel.ts:154); default cover not shown |
| 20 | AI model select (shown only when `/api/health` `ai_enabled`; persisted `cspm.aiModel`) | H:376-379; X:1125-1167 | none | CLAIMED-BUT-ABSENT | parity.md: "moved to profile menu (G10)"; no `aiModel`/`gemini` anywhere in frontend/src except mocks. Summary shows hard-coded `AI_MODEL` (ext-report-core.ts:191) |
| 21 | Save / Load / Clear defaults (localStorage `cspm_report_defaults`; client, subscriptions, cloud, consultant, team, org, footer, cover note, language, exec summary, key topics, env stages) | H:245-248; X:582-645 | Details.tsx:102-130; detailsModel.ts:92-97 | COVERED-DIFFERENTLY | 6 fields only, component state, lost on reload; status text replaced by toast |
| 22 | Auto-load defaults when report empty and no autosave | X:1430-1432 | none | MISSING | |
| 23 | "Save as product version" button on Details | H:250 | `_parts-import/export/VersionCard.tsx:18-43` | COVERED-DIFFERENTLY | Moved to Export step; blockers via readiness |
| 24 | New report: confirm, clear meta+findings+form+autosave+bulk-import state | X:85-149 | Details.tsx:132-144 | COVERED | Resets Details form only; findings/autosave reset is a toast in the mock |
| 25 | Autosave indicator (click = save now) | X:510-520 | `SaveStatus` Details.tsx:148 | COVERED-DIFFERENTLY | Cosmetic timer, not wired; no click-to-save |
| 26 | Autosave persistence to localStorage `cspm_report_autosave`: debounce 500 ms, every 10 s, beforeunload, QuotaExceeded message | X:505-579 | none (report store = sessionStorage mirror, reportStore.ts) | MISSING | |
| 27 | Restore autosave on load (+ in-progress form draft, editing index) | X:555-571; F:1538-1568 | none | MISSING | |
| 28 | Unsaved-changes guard before loading another version / switching product (`hasUnsavedChanges`, hash of findings) | F:1403-1419; products.js:663,682 | none (no `useBlocker`/`beforeunload` in frontend/src) | MISSING | Drawer has its own dirty guard only (FindingForm.tsx:88-101) |
| 29 | Progress: 4 steps (client, cloud/env, findings, exported) + tooltip checklist + sidebar env label | U:258-302 | screens/_lib/readiness.ts:88-136 | COVERED-DIFFERENTLY | Weighted readiness model; cloud/env no longer a step; see #30 |
| 30 | `cspm_has_exported` flag marks "export" step done | F:4119; X:783,924; U:277 | none | MISSING | Export step is always `todo` (readiness.ts:132) |
| 31 | Snapshot meta schema (17 fields) incl. cloud/env split, `reportRisk`, `coverImage` | F:1351-1372 | detailsModel.ts:6-23 | COVERED-DIFFERENTLY | Field mapping needed both ways (range, env, risk, key topics) |
| 32 | Snapshot load normalisation: string->array for technical/policies/recs/evidence, exception `{active,reason,kind,source}`, `_` fields kept | F:1481-1532 | none (mock data only) | MISSING | Needed when wiring; model.ts:41 `WorkFinding` has no `_` fields |
| 33 | Search by id/title | F:1631 | FindingsToolbar.tsx:55-63 (`/` focuses) | COVERED | New also searches owner + description (model.ts:92) |
| 34 | Category filter | F:1632; H:514 | FindingsToolbar.tsx:84-87 | COVERED | Chips with counts |
| 35 | Severity filter | F:1633; H:526 | FindingsToolbar.tsx:80-83 | COVERED | |
| 36 | "Show all hidden (exceptions + acknowledged)" = filter TO exceptions only | F:1634; H:535 | model.ts:79-86 view=`hidden` | COVERED | Semantics kept |
| 37 | Kind filters: acknowledged only / excluded only | F:1625-1639; H:539-546 | model.ts view=`acknowledged`/`excluded` | COVERED | One radio-like select instead of two checkboxes |
| 38 | Default view shows acknowledged rows (dimmed, struck through) | F:1634-1641; findings.css:983-990 | model.ts:80 view=`all` hides acknowledged | COVERED-DIFFERENTLY | parity.md claims this is the legacy default; it is not (see corrections) |
| 39 | Category count badges as quick filter, "all" | F:2017-2039 | toolbar chips | COVERED | |
| 40 | Sort menu: severity, id, title, category, owner, asc/desc toggle | F:1644-1659, 2489-2512; H:586-593 | FindingsList.tsx:72-74 | COVERED-DIFFERENTLY | Headers sort severity/title/owner/priority; id and category sort gone; default severity asc (legacy: list order) |
| 41 | Page size 20/50/100/200, prev/next, caption "a-b of c (shown a of b)" | F:1661-1721; H:605-610 | FindingsToolbar.tsx:102-108; model.ts:62 | COVERED-DIFFERENTLY | 25/50/100/all (default all, virtualised) |
| 42 | Empty state: add manually / import Wiz / import CSV | F:1600-1617 | FindingsWorkspace.tsx:540-571 | COVERED-DIFFERENTLY | Wiz + add only; CSV import lives in Export area |
| 43 | Row: #, id, title, severity chip, badges (temp, acknowledged, excluded, loose) | F:1685-1710 | FindingsList.tsx:11-24,51-75 | COVERED | Owner/priority columns added (hide-able) |
| 44 | Dimmed rows for excluded/temp/acknowledged | F:1700-1701 | FindingsList.tsx:96 | COVERED-DIFFERENTLY | Temporary rows no longer dimmed |
| 45 | Row checkboxes + select all | F:1816-1826 | FindingsList.tsx:88-90 | COVERED | Shift range, X, Ctrl+A new |
| 46 | Batch severity; priority follows only if empty or old default (BL-39 `followSeverityChange`) | F:1893-1909; priority-defaults.js:63-73 | FindingsWorkspace.tsx:333-337 (`bulkPatch({severity})`) | MISSING | Priority is not re-derived; no `followSeverity` anywhere in frontend |
| 47 | Batch priority (4 Hebrew tiers) | F:1911-1924; H:561-567 | BulkBar.tsx:28 | COVERED-DIFFERENTLY | P1..P4 values |
| 48 | Batch category rewrites ID prefix + renumbers | F:1945-1966 | BulkBar.tsx:29 -> `bulkPatch({category})` | MISSING | IDs keep the old prefix |
| 49 | Batch owner, free text, Enter | F:1927-1943; H:580 | BulkBar.tsx:30 | COVERED-DIFFERENTLY | Submenu of known owners only |
| 50 | Batch delete with count confirm + memory `deleted` + renumber | F:1969-1984 | FindingsWorkspace.tsx:220-228 | COVERED-DIFFERENTLY | Confirm + undo toast (new); no memory entry, no renumber |
| 51 | Batch AI enrich (skips recs already starting with the AI marker or "לטפל בממצא") | F:1987-2004 | FindingsWorkspace.tsx:230-246 | COVERED-DIFFERENTLY | Rewrites description via `mockImprove`, no skip rule, no per-item API |
| 52 | More menu: AI selected / AI all / detect duplicates / delete selected | F:2524-2562, 2580-2637; H:596-603 | FindingsWorkspace.tsx:340-346 | COVERED | |
| 53 | Delete all (styled confirm; resets form) | F:2565-2577 | FindingsWorkspace.tsx:248-264 | COVERED | Typed-word confirm is stricter; undo new |
| 54 | Detect duplicates button enabled only with product + loaded snapshot + >= 2 findings | duplicates.js:48-61; F:2626-2636 | FindingsWorkspace.tsx:342 (always enabled) | COVERED | Phase 5 package F: enabled only with the report product (`ctx.productId`), a saved version (`useVersions`) and >= 2 findings; reason copy per case |
| 55 | Duplicates: GET detect-duplicates (reads the SAVED snapshot), large-product confirmation (`requiresConfirmation`, categories over limit), warnings box, 85% threshold, empty state | duplicates.js:64-177; products.py:1038-1075 | Dialogs.tsx:230-324 (fixture `DUPLICATE_PAIRS`) | COVERED | Phase 5 package F: live `detect-duplicates` through the duplicates port, loading, `requiresConfirmation` step then `?confirmed=true`, warnings box, error copy for 501/502/400/404/429/network, 85% empty note (`DuplicatesDialog.test.tsx`, `duplicates.live.test.tsx`) |
| 56 | Duplicate pair: keep A / keep B / skip; deleted one saved to memory "מוזג עם X" | duplicates.js:210-212, 284-311 | Dialogs.tsx:299-318 | COVERED | Phase 5 package F: Keep A / Keep B / Skip; the dropped finding is removed and written to memory as `deleted` "מוזג עם X" (one entry per subscription, Undo removes it); pairs matched by id AND title, otherwise STALE (skip only); viewers cannot merge |
| 57 | Unmatched-memory panel + drop stale entry (`memory:unmatched`, `dropMemoryEntry`) | MM:215-272 | ListChrome.tsx:81-92 (MemoryNotice) | COVERED-DIFFERENTLY | Strip counts loose-matched findings (FindingsWorkspace.tsx:110), not stale memory entries; stale list is Governance > Memory |
| 58 | Loose-match banner: "confirm match" clears flag, autosave | F:116-160 | DetailPane.tsx:209-228 | COVERED | Reject (restore) is new |
| 59 | Detail header: severity, category tag, id, title, owner, priority | F:123-150 | DetailPane.tsx:93-206 | COVERED | |
| 60 | Detail actions menu: edit, duplicate, AI improve, temporary action, delete | F:131-206 | DetailPane.tsx:133-191 | COVERED-DIFFERENTLY | Split button + icon buttons + More menu |
| 61 | Tabs description / impact / technical / recs / policies | F:237-246 | DetailPane.tsx:76-84 | COVERED | |
| 62 | Evidence tab (legacy renders nothing) | H:636; F:230-314 (no branch) | DetailTabs.tsx:135-239 | COVERED | New gallery + lightbox; correct per parity.md |
| 63 | "מידע נוסף" info tab (renders nothing, no data) | H:637; F:230-314 | none | DROPPED-DOCUMENTED | Sound: no field backs it |
| 64 | Notes tab: add (Enter), delete, he-IL timestamp | F:259-309 | DetailTabs.tsx:249-305 | COVERED-DIFFERENTLY | Ctrl+Enter, author; legacy notes are session-only (F:1377 strips them from every snapshot) |
| 65 | Exception tab: kind banner + reason, "not excepted" | F:247-258 | DetailTabs.tsx:335-420 | COVERED | + history list (new) |
| 66 | Tab keyboard: roving tabindex, RTL arrow reversal, Home/End | F:316-360 | kit/data/Tabs.tsx:36-43 | COVERED | Radix with `dir` |
| 67 | Clickable links in read-only text: bare http(s) URLs and `[text](url)` become named links (`linkifyText`) in description, impact, technical, recs | F:313; linkify.js:221 | DetailTabs.tsx:16-22 (`ReadingText` plain), 25-33 | MISSING | Only Technical `href` rows are links |
| 68 | Technical details as free text lines (`Entity:`, `Namespace:`, `Reference:` last; capped list `ועוד N...`) | F:242; resource-cap.js; report-technical.js | DetailTabs.tsx:25-33; formModel.ts:6-10 | COVERED-DIFFERENTLY | Label/value rows; lines without a label are rejected (formModel.ts:118); round-trip undefined |
| 69 | Prev / next | F:450-459 | DetailPane.tsx:108-120 | COVERED | Position "n of total", J/K |
| 70 | Resizable list pane (480-800 px) | F:416-448 | FindingsWorkspace.tsx:489 (MasterDetail 380-760) | COVERED | |
| 71 | Fullscreen toggle of the detail pane (browser Fullscreen API) | F:467-497 | DetailPane.tsx:121-125 | COVERED-DIFFERENTLY | Full-width mode, documented |
| 72 | Copy finding (id, title, severity, category, description, impact, recs) | F:499-530 | FindingsWorkspace.tsx:292-295 | COVERED-DIFFERENTLY | Copies id, title, description only |
| 73 | Footer Edit / Delete (delete: no confirm) | F:460-465, 1036-1047 | DetailPane.tsx:136-138, 69-73 | COVERED | Confirm + undo added |
| 74 | Delete = memory `deleted` entry (unless a filter rule already covers it) + renumber ids + toast | F:1036-1047, 1049-1069 | FindingsWorkspace.tsx:220-228 | MISSING | No memory write, no `remember` switch, no renumber |
| 75 | Temporary action: modal, memory `temp_excepted` write for every contributing subscription with snapshot/rollback; no-product / no-subscription fallbacks | F:4269-4339; ui.js:434-480 | FindingsWorkspace.tsx:210-218 | MISSING | Applied locally only; no failure/rollback/fallback copy |
| 76 | Temporary action blocked for acknowledged findings (would un-hide) | F:364-374 | DetailPane.tsx:139-161; FindingForm.tsx:407 | MISSING | Form lets any finding become `temporary` |
| 77 | Temporary needs no reason | F:4288 | Dialogs.tsx:40 | COVERED-DIFFERENTLY | Reason required (>= 3 chars) for all three kinds |
| 78 | "Was temp-actioned in the previous report" reminder banner (`_wasTempActioned`) on the now-active finding | F:112-114; MM:138-148 | none (only a banner on currently-temporary findings, DetailPane.tsx:230) | MISSING | Two distinct states collapsed into one |
| 79 | Add filter rule shortcut | F:543-549 | DetailPane.tsx:162-164; Dialogs.tsx:118-219 | COVERED | Dialog logic belongs to the rules area |
| 80 | Exclude / acknowledge toggle: same button again = immediate off; other button = switch kind keeping reason; reason dialog with Esc + focus return | F:551-687 | DetailPane.tsx:139-161; ExceptionTab | COVERED-DIFFERENTLY | Switching kind needs restore + re-dismiss (or the form radio) |
| 81 | Memory side effects of exception actions: save `excepted`/`acknowledged`, remove on un-dismiss (rule key + siblings) | F:377-407, 616-668 | none | MISSING | Also covers reject-loose and form checkbox paths |
| 82 | Reason is optional ("לא הוזנה סיבה") | F:255, 659; H:499 | Dialogs.tsx:40; formModel.ts:119; DetailTabs.tsx:379 | COVERED-DIFFERENTLY | Required min 3, max 400 |
| 83 | AI exception-reason improver (`/api/suggest`, `field:'exception_reason'`, model) | F:4141-4266; ai.py:45-78 | useAiImprove.tsx; Dialogs.tsx:39 | COVERED-DIFFERENTLY | Mock, accept/discard is better; no gating |
| 84 | Template picker: 10 generic + 4 EAPM + VPC + 5 SECR + 17 CSPM/HSPM/EOLM/VULN smart + org templates (`/api/templates/active`, star) | F:852-934; config-fill.js:179-516 | FindingForm.tsx:120-131; ext-report-core.ts:28 | COVERED | Phase 5 package F: 10 generic (text parity test), 4 EAPM + VPC + 5 SECR + 17 CSPM/HSPM/EOLM/VULN smart entries (order parity test), active org templates from `/api/templates/active` (star, editors AND viewers) in a searchable combobox |
| 85 | Smart fill: extract data from the open finding, fill placeholders, warn on missing `<X>`, keep Wiz severity when editing, merge Reference lines | F:959-995; template-fill.js; secret-fill.js; config-fill.js; vpc-fill.js | formModel.ts:95-108 | COVERED | Phase 5 package F: smart fill reads the open form through the legacy modules (`@legacy`), keeps the severity of an existing finding, warns on missing `<X>`, merges Reference lines into the technical details only; import-time `planTemplates` / `applyPlan` facade ready for Phase 6 |
| 86 | Template applied feedback / undo | F:936-993 | FindingForm.tsx:225-244 | COVERED | Undo restores the fields the template touched |
| 87 | Auto ID `PREFIX-NNN` per category; read-only | F:1010-1018, 1071-1080 | model.ts:125-132; FindingForm.tsx:118,248 | COVERED | |
| 88 | Click ID to edit manually | F:1096-1099 | FindingForm.tsx:249 (locked) | MISSING | Undocumented |
| 89 | Edit mode: changing category regenerates the ID | F:1083-1093 | FindingForm.tsx:118 (add only) | MISSING | Edit keeps the old prefix |
| 90 | Title / category / severity / description / impact / recs textareas; recs split on newline and literal `\n` | F:831-836, 2376-2387 | FindingForm.tsx:254-298; formModel.ts:167 | COVERED | Literal `\n` conversion dropped |
| 91 | Policies / standards (one per line) | H:446 | FindingForm.tsx:346-380 | COVERED | Chips |
| 92 | Owner free text | H:456; F:2387 | FindingForm.tsx:289-291 | DROPPED-DOCUMENTED | Reason ("kit Combobox gap") is a tooling limit, not a user decision; a new owner cannot be entered |
| 93 | Priority select (5 Hebrew tiers incl. "למעקב") + custom text | H:462-473; F:1248-1268, 2263-2269 | FindingForm.tsx:264-288 | COVERED-DIFFERENTLY | P1..P4 + custom; "למעקב" and due-date mapping (F:800-819) lost |
| 94 | Severity -> priority default, locked once touched / existing priority | F:1269-1279, 2238-2239; priority-defaults.js | formModel.ts:76, FindingForm.tsx:117,264-277 | COVERED | `info` -> `P4` in new, empty in legacy |
| 95 | Evidence: images only, drag/drop/paste (document-wide), resized <= 800x500 PNG data URL, render-time `isValidDataUrl` | F:2271-2374, 3066 | FindingForm.tsx:382-399; DetailTabs.tsx:177-188 | COVERED-DIFFERENTLY | PNG/JPEG/log/txt/json/yaml up to 10 MB x 10; no resize; object URLs only (buildFinding formModel.ts:137) |
| 96 | Exception checkbox + optional reason on the form | F:1282-1290, 2418-2425; H:493-501 | FindingForm.tsx:401-415 | COVERED-DIFFERENTLY | + kind radio incl. temporary; reason required |
| 97 | Editing keeps `kind`/`source`/hidden `_` fields, `_wasTempActioned` | F:2429-2450 | formModel.ts:144-158 | COVERED-DIFFERENTLY | Works in the mock via `...rest`; real type has no `_` fields |
| 98 | Ctrl+Enter saves the form | F:1293-1302 | FindingForm.tsx:114 | COVERED | |
| 99 | After save/cancel return to list with scroll restored (BL-42) | F:2169-2196 | FindingsWorkspace.tsx:282,529-532 | COVERED-DIFFERENTLY | Drawer: focus returns to detail title |
| 100 | New finding appended; duplicate inserted after original with a deep clone (exception, evidence, notes, `_` fields) | F:179-189, 2452-2454 | model.ts:203 (prepend); FindingForm.tsx:72 | COVERED-DIFFERENTLY | Prepended to top; duplicate drops exception/evidence/notes |
| 101 | Cancel edit / clear form | F:2483-2487, 2640 | FindingForm.tsx:88-101 | COVERED | Unsaved confirm new |
| 102 | In-progress form draft survives refresh | F:1382-1397, 1538-1568 | none | MISSING | Low: form is a drawer now |
| 103 | Keyboard J/K/E/D on the list (D = delete with confirm) | F:1316-1348 | FindingsWorkspace.tsx:193-207; grid | COVERED-DIFFERENTLY | D opens dismiss menu (documented); no keyboard delete |
| 104 | Keyboard help overlay `?` | U:245-253 | FindingsHints.tsx:34-44 (shellStore) | COVERED | Not exercised here |
| 105 | Active tab restored (`cspm_active_tab`) | F:730-745 | router routes | COVERED-DIFFERENTLY | URL |
| 106 | Findings count badge in nav | F:1589-1592 | tab strip (readiness weights) | COVERED-DIFFERENTLY | Weighted pending number, not the count |
| 107 | Acknowledged: hidden from PDF, score and AI summaries | F:2917, 2720; ai.py:140,184 | model.ts (`isScoring`), estimatePages | COVERED | Client side only |
| 108 | Risk score: backend `Critical*4+High*3+Medium*2+Low*1`, any active exception scores 0 | utils.py:30-47 | mocks/selectors.ts:12-21 | COVERED | Matches backend/CONTEXT; legacy PDF still has the separate 10/7/4/1 percent score (F:2716-2733) |
| 109 | Exec summary AI: guard "no findings", send title/severity/category/exception without acknowledged, max 500, model | X:1171-1238; ai.py:119-169 | ReviewParts.tsx:124-136 | COVERED-DIFFERENTLY | Mock; accept/regenerate better; guards absent |
| 110 | Key topics AI (`/api/generate-key-topics`, string result) | X:1240-1300; ai.py:172-204 | ReviewParts.tsx:244-267 | COVERED-DIFFERENTLY | Suggestions are fixtures |
| 111 | "שפר ניסוח" per field on description, impact, recs, exec summary, key topics | X:1115-1122, 1302-1387 | FindingForm.tsx:42-50 | COVERED-DIFFERENTLY | Not on exec summary or topics |
| 112 | AI features hidden unless `/api/health` `ai_enabled`; 501 / error messages | X:1129-1167; ai.py:49-50 | none | MISSING | AI controls always shown |
| 113 | Golden 5 chapter checkbox (default on, `export-golden5-enabled`) | H:692; X:1405-1413 | Export.tsx:116 | COVERED | Persistence not implemented |
| 114 | Golden 5 content: top 5 non-excepted by severity weight | X:676-724 | ReviewParts.tsx:300-371; model.ts:140-146 | COVERED-DIFFERENTLY | New ranking (severity, priority, resources, id) + pin/exclude/reorder; PDF will not match the preview |
| 115 | "Sort by severity" export option (default off, `export-severity-sort-enabled`) | H:696; X:1415-1423; F:2959-3015 | ReviewParts.tsx:376; Export.tsx:48 | COVERED-DIFFERENTLY | Two independent switches, both default on |
| 116 | PDF order follows the list sort state | F:2992-3007 | none | MISSING | Review/Export do not read the list sort |

Out of scope here (Export/Import areas): generate/download HTML, JSON export, CSV import, Wiz import, product versions (F:4082-4138).

Legacy-dead code (not counted, no user-visible behaviour): per-row action buttons `[data-action]` (F:1730-1757), inline edit `.inline-editable` (F:1769-1813), drag-and-drop reorder `.drag-handle` (F:2068-2129), `#finding-preview-panel` (F:2042-2063), "detail-position" element. None is rendered by `renderFindingsTable`.

## Gaps to fix

High
1. Memory side effects (rows 56, 74, 75, 81): restore calls to `POST/DELETE /api/products/<id>/memory/entry` for delete, exclude, acknowledge, temporary, un-dismiss, reject-loose, duplicate-merge, with `rule_key`, one entry per `_sourceSubscriptions`, snapshot/rollback for temp. Resolution: add to the Phase 3 wiring spec; UI needs the "not saved to product memory (no product / no source subscription)" notice (F:4301-4306).
2. Priority values (rows 47, 93, 94): keep the 5 Hebrew tiers + custom as the stored value (P1..P4 may stay as display labels) or migrate with a mapping; restore "למעקב" and due-date logic. Resolution: add control / decide mapping with the user.
3. Validation relaxed to legacy (rows 77, 82, 96): title/description minimums and mandatory reason block legacy and memory-restored findings. Resolution: require only id + title; reason optional (hint, not error); temporary needs no reason.
4. Persistence layer (rows 22, 25-28, 102): real autosave, restore, unsaved guard (beforeunload + route blocker + version switch), defaults persisted. Resolution: add; the `SaveStatus` dot must reflect real saves.
5. AI wiring contract (rows 20, 51, 109-112): enrich must call `/api/summarize-remediation` and write `recs`, skip already-enriched, run per finding with progress; add `ai_enabled` gating and 501 copy; build the model picker (`GEMINI_MODELS`, `cspm.aiModel`) or drop with reason. Resolution: add control.
6. Owner free text (rows 49, 92): creatable combobox in form and bulk. Resolution: add control.
7. Risk tier mapping (row 11): define tier thresholds in the backend (mock `[20,40,70]` is an assumption, selectors.ts:13) and the tier -> `reportRisk` Hebrew string; define what `auto` stores. Resolution: decide.

Medium
8. ID integrity (rows 48, 74, 89): rewrite prefix on bulk category change, regenerate ID on category change while editing, renumber after delete (F:1020-1069). Resolution: add, or drop with reason (IDs appear in PDF TOC and anchors).
9. Bulk severity must apply `followSeverityChange` (row 46). Resolution: add (reuse `priority-defaults.js`).
10. Smart template fill (rows 84-85): port extract/build for EAPM/SECR/VPC/config variants (pure functions already) with missing-placeholder warning and "keep severity when editing"; the 8 fixture templates are not the product. Resolution: add.
11. Duplicates (rows 54-56): disable without product + saved snapshot + >= 2 findings; large-product confirmation, warnings, loading/error; backend reads the SAVED snapshot, so unsaved edits are invisible. Resolution: add states.
12. Kind switching and temp guard (rows 76, 80): block `temporary` for acknowledged findings (also in the form radio); allow switch exclude<->acknowledge in place. Resolution: add.
13. `_wasTempActioned` reminder banner (row 78) for findings returning after a temporary exception. Resolution: add.
14. Links in text (row 67): port `linkifyText` for description, impact, recs and non-Reference technical lines. Resolution: add.
15. Technical details round trip (row 68): define parse/serialise between legacy lines and label/value rows (lines without a colon, duplicate labels, `Entity:` capped lines, `_resources`). Resolution: decide before wiring.
16. Evidence (row 95): keep the resize-to-800x500 pipeline and data-URL storage or extend backend/PDF for log/config files and captions; remove unsupported types until then. Resolution: decide.
17. Cloud value (rows 3-4): add Multi-Cloud/Other (or free text) and the legacy env->cloud migration. Resolution: add.
18. Review options duplicates (rows 18, 115): one source of truth for language and severity sort across Details, Review, Export; legacy default for sort is off. Resolution: bind to the store.
19. Golden 5 (row 114): make the PDF honour pin/exclude/order or reduce the card to the legacy automatic top 5. Resolution: decide with the PDF owner (PDF template needs approval).
20. Snapshot normalisation on load (row 32) and hidden `_` fields in the `WorkFinding` type. Resolution: add to wiring spec.

Low
21. Sort by id/category (row 40); default sort none vs severity.
22. Copy finding fields (row 72): add severity, category, impact, recommendations.
23. Duplicate semantics (row 100): placement after original; copy `_` fields deliberately.
24. `cspm_has_exported` step (row 30): drop with reason or restore.
25. Version regex and subscription regex (rows 2, 12): relax to accept legacy values (e.g. `1.0-draft`).
26. Temporary rows dimming (row 44).
27. PDF order vs list sort (row 116): decide in the Export area.
28. Undocumented "add manually ID edit" (row 88): drop with reason.

## parity.md corrections

1. "View: ... `all` hides acknowledged (as the legacy default)": wrong. Legacy shows every finding when no filter is ticked; acknowledged rows are dimmed and struck through (F:1634-1641; findings.css:983-990). The "show all hidden" checkbox filters TO exceptions.
2. "AI model picker -> profile menu (G10), moved": nothing in `frontend/src` implements it.
3. "Save / load / clear defaults ... (saves cloud, consultant, team, organisation, footer, language)": legacy saved 11 fields plus env stages, in localStorage, and auto-loaded them on an empty start (X:582-645, 1430-1432).
4. "Autosave dot ... SaveStatus (saving / saved HH:MM)" listed as placed: it is a 700 ms timer (Details.tsx:75-76), nothing is saved.
5. "Page size 25/50/100/all": legacy was 20/50/100/200; not flagged as a change.
6. "Priority default from severity ... custom value" placed: values changed from Hebrew tiers to `P1..P4`; not flagged.
7. "Template picker (smart templates, org templates)": 8 built-in fixtures vs ~37 legacy; org templates are a fixture list.
8. "Owner free text dropped (kit Combobox gap)": the stated reason is a tooling gap; real capability lost in form and bulk.
9. "Notes: list with author and time, add, delete": legacy notes are never persisted (F:1377); the backend has no per-finding notes.
10. "Duplicate finding: opens the slide-over in add mode prefilled": legacy duplicated immediately, cloning exception/evidence/notes, inserting after the original.
11. "Delete selected / delete all: danger confirm, undo": legacy detail Delete had no confirm and also wrote a memory `deleted` entry and renumbered ids (not mentioned).
12. "Detect duplicates ... (detector is a fixture)": omits the preconditions, large-product confirmation, warnings and that the backend reads the saved snapshot.
13. "Exception checkbox + reason ... fixes the orphaned checkbox": the reason also became mandatory (>= 3 chars); not mentioned.
14. "Unmatched-memory warning strip": the strip counts loose-matched findings (FindingsWorkspace.tsx:110), while legacy "unmatched memory" means stale remembered entries (MM:180-207).
15. "Report language: segmented control" (Details) and "Report language" (Review): three independent controls (Details, Review, Export).
16. "Golden 5 ... pin, reorder, exclude ... placed": legacy had a toggle and an automatic top 5 by severity only; the new behaviours have no backend/PDF support.
17. Confirmed correct: Evidence tab and "more info" tab rendered nothing in legacy (F:230-314); Evidence now real, info dropped soundly.

## New-without-backing

| Field / control | Backend support |
|---|---|
| Overall risk `auto` + tier thresholds [20,40,70] | No (selectors.ts:13 "ASSUMPTION"); PDF prints `meta.reportRisk` text (report_template.html:117) |
| Executive summary "approved" flag | No (no field in snapshot/meta) |
| Key topics as {title, body} cards | No (string in meta; `/api/generate-key-topics` returns a string, ai.py:197) |
| Golden 5 pin / reorder / exclude, top-8 candidates | No (legacy PDF logic X:676-724 is severity-only) |
| Notes with author + time, persisted | No (stripped in `buildSnapshot`, F:1377; no endpoint) |
| Exception `by` / `date` and decision history | No (legacy exception is `{active, reason, kind?, source?}`) |
| Evidence caption, kind, size, non-image files | No (data-URL images only; render filter `isValidDataUrl`, F:3066) |
| Recommendation checklist progress (n of m done) | No (local React state, DetailPane.tsx:59) |
| Finding metadata: first seen, status, resource count, product, env, source, updatedAt | Partial (`_resources`, `_sourceSubscription` exist; no per-finding timestamps) |
| Priority `P1..P4` | No (backend `priority_defaults.py` uses the Hebrew strings) |
| Manual `temporary` kind from the form/dialog | Partial (`exception.source='temp_excepted'` + memory `temp_excepted` exist; the form never wrote them) |
| Reject loose match (restore) | Partial (client logic; needs memory DELETE) |
| Duplicate detection dialog | Yes: `GET /api/products/<id>/findings/detect-duplicates` (products.py:1038), saved snapshot only |
| Org templates in picker | Yes: `GET /api/templates/active`; built-in smart fill is client-side JS to port |
| What-if risk, critical-without-owner check, group-by-severity, column/density prefs | Client-only (no backend needed) |
| AI enrich progress + undo | Undo client-side; no batch endpoint (legacy looped `/api/summarize-remediation`) |
| Baseline select, zombies, AI trend (Review) | Trend: `/api/generate-regression-trend` (ai.py:207); zombies: no endpoint found in ai.py/reports.py (verify products.py) |
| Role gating (`canWrite`) | Yes for AI/export (`require_role('editor')`); legacy had no UI gating |

## Phase 5 package C status (2026-12-03, Findings workspace on the live document)

Closed on the LIVE workspace, each with a test in `screens/report/findings.edit.live.test.tsx` (RTL against the real store + the legacy autosave key), `screens/report/_parts/formModel.test.ts` / `formDraft.test.ts` or `data/report/workFinding.test.ts` / `workspaceOps.test.ts`: 33-37 filters / search on the stored data, 40 sort by id / category / owner / priority (live order tested), 43, 46 (batch severity, priority follows), 47, 48 (batch category rewrites the prefix; numbers from the next free slot, D2), 49 (free text owner; "Other..." prompt in the bulk bar), 50 (batch delete is one write + undo; memory is package D), 58 (loose banner Confirm patches `_matchedLoosely` off), 64 (notes in the autosave only, D1), 67 (links), 68 (technical lines parse / format, untouched lines byte-exact), 72 (full copy text), 73, 78 (`_wasTempActioned` banner from the document), 87, 89 (edit: category change gives a new id), 90-92 (owner free text in the form), 93-94 (Hebrew tiers + custom), 95 (images only, resized <= 800x500 PNG data URL, non-images refused with a message), 96-98, 100 (duplicate = immediate deep clone after the original; new finding appended at the end), 101, 102 (form draft kept in `doc.formDraft`, reopened once after a reload), 103 (J / K / E / D on the live list), D5 (viewer: no edit / add / delete / dismiss / note / evidence controls, E / D inert, drawer never opens). New: explicit "Renumber ids" (D2) with confirm + undo.
Not closed here (other packages): 51 enrich (E), 54-56 duplicates (F), 57 / 74 / 75 / 81 memory side effects (D), 84-85 templates (F), 112 AI gating (E).

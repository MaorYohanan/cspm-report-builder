# Phase 7: Review and Export live (plan written 2026-12-06, from a read-only planning pass)

Goal: Review (`/report/review`) and Export (`/report/export`) run on the REAL working report and the REAL backend. That covers AI summary and topics, the baseline / regression preview (G4), the honest Golden 5 / options / risk view, PDF, ZIP, interactive HTML, XLSX, CSV, JSON config, preview, server save, history, and the PDF of a stored version. Exit gate (master plan section 7): HTML byte-identical, PDF geometry unchanged.

Never touched: `buildReportHtml` in `static/js/src/findings.js`, `backend/`, `app.py`, `static/`, `index.html`, `templates/`, `pdf_service.py`. If a change there becomes unavoidable it is a flagged decision: additive, flag-gated, own commit.

Verified by reading code (planning agent; lead re-checked A.1). NOT verified: any real PDF render on this machine (see I), any real Gemini answer. Baseline tag: `ui-p7-baseline`.

## A. Corrections and surprises (read first)

1. **`buildReportHtml` was NEVER extracted and has no golden test.**
   - HANDOFF.md:16 and decisions-2026-12-01.md:7 say "extracted unchanged (golden-tested)". `grep buildReportHtml frontend/src` finds only a comment in `export/model.ts`. The only tests that run it are the legacy browser tests (`tests/test_bl24_browser.py`, `tests/test_linkify_browser.py`), which do not compare whole output.
   - It still lives only at `static/js/src/findings.js:2914-4075`, and it is NOT pure. It reads about 15 DOM inputs (`report-lang`, `report-client`, `report-env-stage` checkboxes, `report-exec-summary` ...) and the module singleton `state` (`findings`, `severityMap`, `findingsSortState`).
   - `findings.js` runs `document.getElementById('btn-clear-form').addEventListener` at module top level (:2640), so `@legacy` import in the React app is impossible.
   - So Phase 7 must CREATE the oracle and the port. That is the biggest item.
2. **Golden 5 is not in the builder.** It is `buildGolden5Html` plus two regex injections inside the click handlers of `export.js:676-760` (PDF) and `:886-908` (ZIP). The preview, the HTML download and the version PDF never get it. Golden-test it too.
3. **The version PDF has a second HTML-building piece** in `products.js:30-84` (`_buildRegressionChapterHtml`) plus its injection regexes (:830-865). The live Versions screen shows only a "pending" toast (`ProductVersions.tsx:171`, key `scr.product-pages.live.pending.pdf`). It belongs to Phase 7.
4. **Pure legacy modules are importable unchanged via `@legacy`:** `export-sanitize.js` (`stripInternalExportFields`, `omitAcknowledgedFindings`), `regression-utils.js` (`detectZombies`, `toTrendFinding`), `report-technical.js`, `linkify.js`. Add `declare module` entries in `lib/legacy/legacy.d.ts`. `core.js` is not importable (DOM toast code at module level), so port `escapeHtml`, `isValidDataUrl` and `sanitizeDataUrl` (core.js:5-24, 3 tiny functions).
5. **Legacy DOM semantics the port must replicate, or bytes differ:**
   - Env stages are read from the checkboxes in DOM order `dev, test, prod, preprod` (`index.html:271-274`), joined with ", ", and unknown values are dropped. The new UI's `ENVS` order is `prod, preprod, dev, test` (`mocks/types.ts:32`).
   - `reportDate` is the date input value, normalised by `setDateFromDDMMYYYY` on load.
   - `reportVersion` defaults to '1.0' on load (findings.js:1459 region).
   - Team name falls back to 'CSPM Report'; cover note falls back to the Hebrew default sentence.
   - The cover image is the custom data URL, else the DEFAULT `/assets/cover.png` fetched as a data URL (findings.js:2662-2676), silently absent if the fetch fails. `assets/cover.png` is 6.4 MB, so about 8.5 MB of base64 lands in EVERY default-cover report HTML (cap 20 MB).
6. **The PDF prints a different risk number than Review shows.** The builder's `calcRiskScore` (findings.js:2716) uses weights 10/7/4/1 and prints a percent plus a Hebrew label. Review and the report card use 4/3/2/1 with tiers 15/35/60 (`lib/riskTier.ts`, `mocks/selectors.ts:37`). Both are legacy truths. Do not unify (PDF change). Label the difference (D10).
7. **Latent legacy output oddities, kept byte for byte (report to the user, never fix silently).**
   - The English PDF strings contain the literal text `state.findings` (findings.js:2849, 2856, 2858, 2871, 2880, 2891; a find/replace accident).
   - The Golden 5 chapter, the regression chapter and the TOC entries are Hebrew in English reports.
   - `pdf_service.py:218, 243-244` header/footer are Hebrew.
8. **Two Golden 5 pickers exist in the frontend.**
   - `_parts/model.ts:232 pickGolden5` has the legacy rule (no active exception, severity weight, stable list order).
   - `export/model.ts:43 golden5Preview` also has it, but truncates titles at 77 plus "..." where the PDF cuts at 80 plus "…" (export.js:700-704).
   - Replace both with one selector exported by the ported `golden5.ts`, so preview equals PDF by construction.
9. **Review AI buttons are hard-disabled in live mode:** `ReviewParts.tsx:133` (`aiBlocked = live ? 'not connected yet'`), `:254` (no suggestions in live). The hooks already exist and are tested (`useExecSummary`, `useKeyTopics`, `data/ai.ts:150-185`; capabilities from `/api/health`, `ai.ts:34-47`). Wiring is small.
10. **Export is all timers and toasts:**
    - PDF `Export.tsx:21,75-84` (PDF_MS timer).
    - Other formats `FormatsCard.tsx:33,59-66` (DOWNLOAD_MS timer).
    - Preview "Open" is a toast (:122); server save is a timer (`HistoryCard.tsx:69-74`); CSV import is a toast (:84); JSON load is a confirm plus toast.
    - Only `VersionCard` is live (Phase 5 B: `versionCardSource.ts`, two-call publish, 409 handling).
    - Hard-coded `/mock/library/files` links remain (`Export.tsx:98`, `HistoryCard.tsx:24`).
11. **Payload size is guessed.** `estimatePayloadBytes` (export/model.ts:70) ignores the 6.4 MB cover. Now that the HTML is built in the browser, the real request body size is known exactly. Use it for the 20 MB warning.
12. **A request over the cap can come back as an HTML 413 page.** The body is cut at 20 MB (render-pdf checks characters, others bytes; `reports.py:108,181,236,286`). Flask's global cap is 50 MB (`app.py:259`) and answers with HTML, which `api/errors.ts:17,70` already maps to `tooLarge`.
13. **`list-outputs` is useless as a "recent exports" feed.** It returns `{filename,size,type}` sorted by random uuid name (`files.py:132-168`). The PDF is stored as `cspm_report_<hex8>.pdf` (reports.py:134) while the download name is the descriptive slug, so the client cannot learn the stored name. Only PDFs are ever stored. A recent-outputs-per-product list needs a backend change, which decision 3 forbids (D9).
14. **Stale rules in code.**
    - `reviewModel.trendApplies` = "same major" (reviewModel.ts:36). The legacy rule is minor version only (y>0), baseline = highest published below the current version, chapter only if zombies>0 (products.js:21-25, 765-869).
    - The zombie table columns "last open in / closed in" (ReviewParts.tsx:420-426, `ZOMBIES` fixture) are invented. The legacy zombie is "excepted in the baseline (not temp), active now, matched by trimmed lowercase title" with `prevStatus='הוחרג'`.
    - `DEFAULT_EXPORT_OPTIONS.regressionChapter` (reportStore.ts:41) drives a switch that does nothing; legacy has no such toggle.
15. **The model picker is DONE** (Phase 5 E: shell AI menu feeds `useAiSettings.model`). Parity C-36 and C-37 are closed except Review's own gating (item 9).
16. **Rate limiter (`app.py:272-302`):** 30 mutating requests per 60 s per IP, shared by exports, AI, memory writes and version saves. Every export is one POST.

## B. Endpoint inventory (all exist; no backend change)

| Endpoint | Role | Request | Response / errors |
|---|---|---|---|
| `POST /api/render-pdf` (reports.py:93) | editor | `{html, meta}`; `?productId&ver` both or neither (version PDF; validated `[\w.-]+` and `[\d.]+`, audit log only) | PDF attachment; also writes `output/cspm_report_<hex8>.pdf`. 400 not object / missing html / half-given params; 413 html over 20 MB chars; 500 render failed; 403 viewer. **`pdf_service` reads only 6 meta keys**: client, env, reportDate, consultant, teamName, footerText (pdf_service.py:204-236) |
| `POST /api/export-zip` (:274) | editor | `{html, meta, findings}` | `report.pdf` + `findings.json {version:1, meta, findings}`; acknowledged dropped server-side; in memory. 400 bad JSON / missing html; 413 body over 20 MB; 500 |
| `POST /api/export/html` (:169) | editor | snapshot `{version, meta, findings, ...}` | the interactive template with the snapshot embedded (`report_data\|tojson`; the template reads only meta client, teamName, reportDate, cloud, consultant, reportRisk, plus findings). 400/413/500 |
| `POST /api/export/xlsx` (:226) | editor | `{meta, findings}` | 12-column sheet; acknowledged dropped; 400 "No findings to export" if none left; 413; 500 |
| `POST /api/generate-exec-summary` (ai.py:119) | editor | `{findings:[{title,severity,category,exception.active}], client, model}`, 1-500 findings | `{summary, model}`. 501 AI off; 400 empty or over 500; 502 upstream or all models limited; acknowledged dropped server-side |
| `POST /api/generate-key-topics` (ai.py:172) | editor | `{findings:[{title,severity}], client, model}` | `{topics: ONE string, one per line, 3-5, Hebrew}`; 501/400/502 |
| `POST /api/generate-regression-trend` (ai.py:207) | editor | `{prev_snapshot_data:{riskScore, findings}, curr_findings, zombies:[{title,severity,prevStatus}], model}`, each list at most 500 | `{trend_text, model}`; 501/400/502 |
| `POST /api/generate-diff-summary` (ai.py:304) | viewer | counts + `sample_titles`; already used by `useDiffNarrative` | `{summary}` |
| `GET /api/health` | viewer | none | `ai_enabled`, `ai_models`, `ai_default_model` (live via `useAiCapabilities`) |
| `GET /api/products/<id>/versions`, `.../versions/<v>` | viewer | none | baseline list and snapshot (`getVersion`, `listVersions` exist) |
| `POST /api/products/<id>/versions`, `.../publish` | editor | existing in `VersionCard` | draft_exists 409, etc. (DONE, Phase 5 B) |
| `POST /api/upload-state` (files.py:41) | editor | raw JSON or multipart file | 201 `{id, filename: state_<12hex>.json}`; 400 "Invalid JSON"; the server names it (no custom name) |
| `GET /api/list-states`, `/api/download-state/<id>`, `/api/list-outputs`, `/api/download-output/<f>`, delete variants | viewer (delete: editor) | none | `useLibrary()` already live (Phase 4) |

Client-only, no endpoint: CSV (export.js:22-82), JSON config, report preview, report-HTML download, JSON load, CSV import.
Roles: a viewer gets 403 on PDF, ZIP, HTML-interactive, XLSX, all AI generate calls, upload-state and the delete routes. A viewer may use CSV, JSON, preview, HTML download and loading (decision 2). A 401 is handled globally by the client.
Missing client wrappers to add: `renderPdf`, `exportZip`, `exportHtml`, `exportXlsx`, `generateRegressionTrend` (the other routes exist in `api/endpoints/index.ts`). `apiDownload` (client.ts:171) already accepts a method and body.

## C. Live vs mock today (verified)

LIVE already:
- Working report doc, autosave, readiness model (`useReportReadiness` live branch, items summary / topics / baseline / temp / loose / duplicates / memory / dismissed).
- Export options persisted in the legacy keys `export-golden5-enabled`, `export-severity-sort-enabled`, `export-pdf-lang` plus `meta.reportLang` (`useExportOptions` live branch, reportStore.ts:173-200).
- Exec summary and key topics text editing, bound to `meta.execSummary` / `meta.keyTopics` (ReviewParts.tsx:127-133, 245-250).
- Review flags in the sidecar: `summaryApproved`, `baselineChosen`, `tempReviewed`.
- Baseline picker list from the real versions (`useBaselineRows`).
- `VersionCard` (save draft, update draft, publish, notes, 409).
- `useLibrary`, `useImportReportFile`, `useReportLoader`, `replaceGuardReason`, `buildSnapshot(doc,'render')` (lib/report/snapshot.ts:35), `lib/saveBlob.ts`.
- AI hooks and capabilities.

MOCK or fixture:
- Review: AI generate (fixture variants + timers), topic suggestions, baseline diff / zombies / trend (`diffFor`, `ZOMBIES`, timer; live shows dashes), Golden/Options/Risk cards (Golden is read-only and correct but not from the builder).
- Export: every action in A.10, the PDF/size estimate, the schematic `PaperPreview`, `seedHistory` (empty in live).

## D. Legacy behaviour spec (the oracle)

### Review (legacy has no Review tab; features are composed from these)
- **Exec summary** (export.js:1171-1238).
  - The button exists only when `/api/health.ai_enabled` (:1129-1168).
  - Empty report shows a warning toast and sends nothing.
  - Payload is `omitAcknowledgedFindings(state.findings)` mapped to `{title, severity, category, exception:{active, kind}}`, plus the client name and the model.
  - On success it sets the textarea and fires `input`; the toast text is a success message.
  - Errors show "HTTP <status>" or `data.error` in a toast. There is NO retry and no health gating beyond hiding the button.
  - New behaviour is stricter (typed hooks): refuses 0 or over 500 before sending, maps 501 / 429 / 502 / 400 (ai.ts:84-108), aborts on unmount, never overwrites the text silently (proposal -> Accept; accepting un-approves). Viewers get no generate button.
- **Key topics** (:1240-1300). Same flow; payload `{title, severity}`. The result is one string, one topic per line, rendered by `linesToListHtml` (`escapeHtml`, one `<li>` per `splitLines` line). Title/body cards have no PDF place: lines only (decision 4).
- **Golden 5** (export.js:676-760, decision 4).
  - Findings with no active exception, sorted by severity weight (critical 4 ... info 0, unknown -1), stable, top 5; empty means no chapter.
  - Card: `#<rank>`, title cut at 80 plus "…", severity badge, impact cut at 200, first recommendation that does not match the preambles (`/^to remediate/i`, `/^perform the (?:following|steps)/i`, `/^via the cloud/i`) and does not end with ":" cut at 150 (falls back to impact).
  - Injected before the findings-summary `<section>` plus a TOC entry, only when the checkbox is on (default ON) and only in PDF and ZIP.
  - Automatic and read-only (decision 4); no pin, reorder or exclude.
- **Severity sort** (default OFF, `export-severity-sort-enabled`). Passed to the builder as `severitySort`.
  - ON: non-excepted findings grouped by severity then category, excepted ones in a final section.
  - OFF: grouped by category in list order. Legacy applies `state.findingsSortState` here (findings.js:2991-3007, a hidden coupling, D11).
- **Exceptions / acknowledged.**
  - Acknowledged (`exception.active && kind==='acknowledge'`) are removed from PDF, interactive HTML, ZIP json and XLSX (client plus server defence), but kept in CSV, JSON config, saved states and autosave.
  - Excluded and temporary exceptions render as FULL cards with an exception banner, counted with an "excepted" annotation, and score 0 (findings.js:2944-3202).
- **Unmatched memory / duplicates / loose matches:** readiness items only, from the Phase 5 / 6 sidecar (`ctx.unmatchedMemory`, `ctx.duplicatePairs`). Review needs no extra list.
- **Pre-publish checklist** (products.js:85-102, 702-707). Legacy is warn-only. The new blockers (no findings, no summary) are an accepted addition (readiness.ts:112-125).
- **Baseline / regression (G4).** Legacy runs it only inside the version PDF (see Version PDF below). The new Review gives it as an explicit preview: choose a published baseline, diff by id (`lib/versionDiff.ts diffFindings`, reusable with the working findings as target), zombies by the legacy rule, AI trend text on demand (editor, gated on health). It never blocks anything.
- **`cspm_has_exported`** (export.js:783,924; findings.js:4119; read at ui.js:277): set after a PDF, ZIP or report-HTML download; only the legacy stepper's 4th step reads it; never cleared.

### Export
- **PDF** (export.js:728-794).
  - Guard: no findings gives a warning toast.
  - Steps: `html = buildReportHtml({severitySort})` (NO `isDraft`), Golden 5 injection if on, `buildSnapshot()`, then POST `{html, meta: snapshot.meta}`.
  - Errors show `err.error || 'Server error'` (raw English); the download name is `cspm_report_<client>_<cloud>_<env>_<DD-MM-YYYY>.pdf` (`buildFilename`, findings.js:2646-2658, he characters kept).
  - Then the flag, the stepper and the outputs list refresh.
  - The language comes from `report-lang` (persisted in `export-pdf-lang`) and drives `t.*` inside the builder.
- **ZIP** (:878-934): the same HTML plus Golden 5, body `{html, meta, findings: strip(omitAck())}`; same error handling as PDF.
- **Interactive HTML** (:797-831): body is the whole `buildSnapshot()` (includes `formDraft` and `meta.coverImage`, a leak) with findings replaced by `strip(omitAck())`; raw error text. No flag.
- **XLSX** (:834-875): body `{meta, findings: strip(omitAck())}`; 400 "No findings to export" -> mapped text; 413 -> "file too large"; else "server error".
- **CSV** (:22-82): 13 Hebrew columns; arrays joined with "; "; sorted by severity weight; INCLUDES acknowledged (kind column); BOM plus CRLF; client-only; empty gives a warning toast.
- **JSON config** (findings.js:4124-4138): `buildSnapshot()`, pretty-printed, notes and `_wizSourceId` stripped. It stays downloadable with no findings.
- **JSON load** (export.js:157-182, findings.js:1422): validates `meta` plus `findings[]`, applies BL-39 priority defaults, REPLACES the report, no confirm (new: confirm). Already built as `lib/report/importFile.ts` plus `useImportReportFile` (reportLoad.tsx:138).
- **CSV import** (:184-413): Wiz format (`rule.shortid` / `rule.name`) and generic he/en headers; appends; no dedupe, no rules, no memory. NOT ported yet.
- **Report preview** (findings.js:4082-4099): `buildReportHtml({isDraft: loadedVersionStatus==='draft', severitySort})` in a new window; a popup block gives an alert.
- **Report HTML download** (:4101-4121): same HTML; sets the flag.
- **Server save** (:937-954): POST `buildSnapshot()` (includes `formDraft`); the server returns the id. **Upload a state file** (:957-975). **List / load / download / delete** (:978-1090): in Library.
- **Save as version / publish:** DONE (Phase 5 B).
- **Version PDF** (products.js:733-897).
  - Fetch the version, `applySnapshot` into the editor, override `report-version` with the system version (top-level `version`), `buildReportHtml({isDraft: status==='draft', severitySort})`; NO Golden 5.
  - If the version is minor (y>0): pick the highest PUBLISHED version below it, `detectZombies(prior.findings, current.findings)`. Only if zombies>0, call the trend endpoint (a failure degrades to the table only), inject the chapter before the findings-summary section plus a TOC entry (`ניתוח מגמות`).
  - Never blocks. POST `/api/render-pdf?productId&ver`.
- **Interactive HTML viewer** (template): always Hebrew / RTL, search, severity, show-excepted, category chips. Unchanged.

## E. Module layout (new code; nothing under static/, backend/, templates/)

```
frontend/src/lib/report/html/            PURE (no React, no mocks/ imports; ESLint-enforced like lib/report)
  escape.ts        escapeHtml, isValidDataUrl, sanitizeDataUrl (core.js:5-24), splitLines, linesToListHtml, stripMarkdown
  i18n.ts          the he/en tables (findings.js:2790-2895), verbatim, incl. the "state.findings" text
  chart.ts         buildSeverityChartSvg (findings.js:2742), calcRiskScore (:2716)
  build.ts         buildReportHtml(input, opts): VERBATIM port of findings.js:2914-4075
  golden5.ts       selectGolden5 + buildGolden5Html + injectGolden5(html, findings) (export.js:676-760, 735-760)
  regression.ts    buildRegressionChapterHtml + injectRegression + pickPriorVersion + isMinorVersion (products.js:21-84, 765-869)
  input.ts         toReportInput(snapshot, {coverDefault}): env filtered and ordered dev,test,prod,preprod; date, version, team, cover defaults
  __fixtures__/legacy-golden.json (synthetic only; leak-guarded)
frontend/src/lib/report/{fileName.ts (buildFilename), csv.ts, csvImport.ts (later), exportPayload.ts (whitelists)}
frontend/src/api/endpoints/index.ts      + renderPdf, exportZip, exportHtml, exportXlsx, generateRegressionTrend; types in api/types.ts
frontend/src/data/report/ports.ts        + ExportPort {renderPdf, exportZip, exportHtml, exportXlsx, regressionTrend, saveState}
                                           (mock port = today's timers, so the ~35 Export mock tests stay the acceptance)
frontend/src/data/exports.ts             useExporter(): build snapshot, then HTML, then POST, then saveBlob, then flag; busy and abort; error map
frontend/src/data/reviewBaseline.ts      useBaselineCompare(productId, baseline): getVersion, diffFindings, detectZombies, trend on demand
frontend/src/screens/report/_parts/Review{Summary,Topics,Golden,Options,Baseline,Risk}.tsx   (extract-only split of ReviewParts.tsx)
frontend/src/i18n/screens-report-live-p7.{he,en}.json   (own catalogue, register in i18n/index.ts)
frontend/scripts/gen-report-html-golden.mjs, check-phase7-live.mjs, check-phase7-pdf.py
```

`ReportHtmlInput` = the legacy snapshot shape (`LegacySnapshot` from `buildSnapshot(doc,'render')`) plus `{coverDefault: string|null, sort: {col,dir}|null, versionOverride?: string}`. It replaces the DOM reads one for one.

## F. Mock -> live gap per file

- `Review.tsx`: unchanged shell; add live baseline state from `useBaselineCompare`; keep the `cspm`-flag effects (:60-67).
- `ReviewParts.tsx` (518 lines): extract-only split first (F0c). SummaryCard / TopicsCard (:127-296): live generate through `useExecSummary` / `useKeyTopics`, payload mapping from live findings, remove `AI_SUMMARY_VARIANTS` / `AI_TOPIC_SUGGESTIONS` and the timers, remove the live hard block (:133, :254), disable for viewers and when `!aiEnabled` or 0 findings. BaselineCard (:400+): real diff, legacy zombie columns, real trend call; remove `diffFor` / `zombiesFor` / `forceTrend` in live. GoldenCard: take its list from `selectGolden5`. RiskCard: add the "as printed in the PDF" line (D10).
- `reviewModel.ts`: `trendApplies` to the legacy minor rule; `zombiesFor` and `ZOMBIES` stay mock-only.
- `Export.tsx`: PDF card on `useExporter` (build, POST, download, flag), exact payload size, golden list from `selectGolden5`, real-HTML preview, summary of what the PDF contains from the HTML itself, `?pdf=fail` / `?payload=` hooks stay in the mock port only, `/mock/library/files` replaced by `hrefFor`.
- `FormatsCard.tsx`: ZIP / HTML / XLSX / CSV / JSON / report-HTML tiles on `useExporter`; JSON load on `useImportReportFile`; preview tile opens a Blob URL (no `document.write`) with popup-block fallback; remove the "preview" tile's duplicate download.
- `HistoryCard.tsx`: `ServerCard` saves with `uploadState` and shows the server id; CSV import real (package E); history = exports done in this session plus a Library link (D9).
- `PaperPreview.tsx`: schematic -> sandboxed iframe of the real report HTML (D13).
- `model.ts`: `estimatePdf` kept only as a labelled "rough estimate"; `estimatePayloadBytes` removed in live; `golden5Preview` deleted in favour of `selectGolden5`.
- `reportStore.ts`: `regressionChapter` option removed from the UI (kept in the type for mock compatibility until the facade is deleted).
- `ProductVersions.tsx:159-176`: live `onPdf` through the version-PDF orchestrator.
- `app/liveRoutes.ts`: add `report-review`, `report-export` to `LIVE_WIRED` last.

## G. Work packages (order: foundation -> packages -> integration)

**F0 Foundation (agents in parallel; disjoint files; all land before the packages).**
- F0a oracle + port. (1) Write `gen-report-html-golden.mjs` and a synthetic corpus of 40-60 snapshots.
  - Method: Playwright (msedge) against a temp copy of the app on port 8772+ (pattern of `tests/test_bl24_browser.py`, `tests/test_linkify_browser.py`).
  - In the REAL legacy page run `applySnapshot(snapshot)` (so every DOM normalisation happens), then capture `buildReportHtml({isDraft, severitySort})`.
  - Also capture the request bodies the legacy buttons POST, via `page.route`: `/api/render-pdf` (with Golden 5 on/off), `/api/export-zip`, `/api/export/html`, `/api/export/xlsx`. Fulfil with stubs; the bodies are the oracle for injection, meta and sanitising.
  - Also capture the version-PDF HTML for minor versions (stub `fetchVersion`).
  - Serve a tiny PNG for `/assets/cover.png` so the default-cover path is tested with small bytes.
  (2) Port `lib/report/html/*`. (3) `html/golden.test.ts`: `toBe` byte equality for every case, plus sha256 recorded.
  ~5 d.
- F0b plumbing: endpoints, types, `ExportPort` (mock plus live), `useExporter`, `fileName.ts`, `csv.ts`, `exportPayload.ts`, error map `exportErrorKey` (400 / 403 / 413 incl. HTML body / 429 / 500 / network / abort), contract tests with the fetch mock. ~2 d.
- F0c extract-only split of `ReviewParts.tsx`, `Review.tsx` imports, empty `screens-report-live-p7` catalogue, ESLint boundary for `lib/report/html`, `legacy.d.ts` entries. ~1 d.
- F0d baseline tag `ui-p7-baseline` (DONE 2026-12-06) BEFORE any code; tags `ui-p7-foundation`, `ui-p7-pkg-a` ... `ui-p7-done`.

**Packages (after F0; parallel, no overlapping files):**
- A Review AI (ReviewSummary / ReviewTopics): live generate, proposal -> accept -> un-approve, retries (the user clicks again; a 429 / 502 message offers retry), model shown, cost-awareness (nothing sent without a click), viewer read-only. ~1.5 d.
- B Review baseline / regression preview (ReviewBaseline, `data/reviewBaseline.ts`, `reviewModel.ts`): default baseline by the legacy rule, picker override for the preview only, diff counts, legacy zombies, trend on demand (editor, gated, failure degrades to the table), max 500 guards, "the main PDF does not include this" note. ~3 d.
- C Review remainder (Golden list from the builder, Options read-only, Risk "as printed", `Review.tsx` integration). ~1.5 d.
- D Export server formats + preview + payload (PDF card, ZIP / HTML / XLSX / CSV / JSON / report-HTML tiles, `PaperPreview`, exact size warning, error toasts with retry, viewer disablement, `cspm_has_exported`). Owns `Export.tsx`, `FormatsCard.tsx`, `PaperPreview.tsx`, `model.ts`. ~4 d.
- E Export server save + history + CSV import (`HistoryCard.tsx`: `ServerCard` + `HistoryCard`, `csvImport.ts` port with a golden from the real legacy parse by the cut-out method of `gen-wiz-golden.mjs`, `hrefFor` links). ~3 d. Can be time-boxed: if CSV import slips, remove the button rather than leave a toast (D12).
- F Version PDF (`ProductVersions.tsx` + `html/versionPdf.ts` orchestrator, regression chapter, trend, 429 / 501 / failure degrade, no change to the working report). ~2 d.

**G Integration (sequential, after merge):** `LIVE_WIRED`, delete leftover mock-only code paths that nothing reads, docs (`frontend/src/data/README.md`, parity rows C-1..C-52 in `parity-audit/C-review-export.md` and `parity-master.md` themes 6 and 10), `check-phase7-live.mjs`, PDF equivalence script, `qa` agent run, handoff. ~3 d.

Merge order: F0 -> A, B, C -> D, E, F -> G (D before E if both touch `HistoryCard.tsx` imports).

## H. Test strategy

1. **HTML byte-identity (the exit gate).**
   - Golden test `lib/report/html/golden.test.ts` against output captured from the REAL legacy page (F0a). The Node-only cut-out method (as `gen-wiz-golden.mjs`) is NOT enough here because `buildReportHtml` reads 15 DOM inputs and `applySnapshot` normalises them; the real page is the oracle.
   - Corpus coverage: he and en, severitySort on/off, isDraft, the findings-sort-state coupling (null and a column), 0 findings and only-acknowledged, exclude / temporary / acknowledged mixes, all 9 categories (incl. NEXP), `$` and `&<>"` in titles (the replacer-function pitfall), titles over 80 chars, recommendations with preambles, markdown and links, Reference technical lines, invalid and valid evidence data URLs, env order permutations, empty team name / cover note / version, custom and default cover, key topics lines with HTML, multi-line summary, 500 and 3,000 findings (time budget), Golden 5 on/off, version-PDF minor with zombies and with a trend failure, with a prior version missing.
   - Bodies of ZIP / interactive HTML / XLSX compared field for field (findings after strip + omit; meta whitelist differences listed explicitly in the test as the ONLY deviations, D3).
   - Assert `selectGolden5` ids equal the ids inside the injected chapter.
2. **Pure parity** for `@legacy` modules (sanitize, zombies) by importing the same module in the test.
3. **Live component tests** (fetch-mock sequences, Phase 5 style): generate summary / topics (payload mapping, 0 findings, over 500, 501, 429, 502, abort), baseline compare (published only, trend only when applies), every export (exact body, filename, blob saved, flag written, double-click ignored, 400 / 403 / 413 HTML body / 429 / 500 / network, retry), viewer gating (PDF, ZIP, HTML, XLSX disabled; CSV, JSON, preview, report-HTML enabled), JSON load guard, server save id, version PDF (no change to the working report). Mock-mode Export / Review tests stay green unchanged.
4. **Contract tests** for the five new endpoints (shapes from the route code).
5. **Real-browser `check-phase7-live.mjs`** (pattern of `check-phase6-live.mjs`; temp copy of app and DB, ports 8772-8775, never 8080; fake AI via `fake_wiz_server.py` FAKE_WIZ_AI=1; owns and kills its processes):
   - Scenarios: S1 Review generate summary and topics (fake AI) and edit and approve; S2 baseline compare with a seeded product (draft -> publish via API) and trend on a minor version; S3 PDF download (bytes start with `%PDF`, name pattern, flag in localStorage, Golden 5 on/off); S4 ZIP (contains `report.pdf` + `findings.json` without acknowledged); S5 interactive HTML opened via file:// (search / severity filter work); S6 XLSX opens (zip signature, 12 columns); S7 CSV / JSON round trip (JSON loads back through the replace guard); S8 server save then Library list / load; S9 version PDF from Versions; S10 viewer server (OAuth mode as in Phase 6) disabled controls; S11 over-cap simulated (a payload over 20 MB gives the 413 copy); S12 AI off (`ai_enabled` false) gating.
   - axe on Review and Export in he AND en; keyboard-only walkthrough of both pages; no console errors; RTL / LTR; document overflow check (`check-doc-overflow.mjs`).
6. **PDF geometry (`qa` agent, §4 of `.claude/agents/qa.md`).**
   - The agent's PDF checklist triggers only when `pdf_service.py` / template / CSS change, so invoke it explicitly.
   - Script `check-phase7-pdf.py`: for N corpus snapshots POST the legacy-captured HTML and the new-built HTML to the SAME `/api/render-pdf` and compare with PyMuPDF (`fitz`, already in requirements-dev.txt): page count, page size, per-page extracted text, per-page block bounding boxes (tolerance 0.5 pt), optional raster diff at 72 dpi. PDF bytes are not compared (metadata timestamps).
   - Since the builder is a byte-identical port and the backend is untouched, the PDF is identical by construction; this script is the belt-and-braces check.
7. **Existing suites:** `npm run typecheck && npm run lint && npm test && npm run build`; `python scripts/run_tests.py` once (`--all` before any merge to main); `git diff --stat` over `static/ templates/ backend/ app.py index.html` must be empty.
Windows: `cd "C:/Users/maory/Desktop/github/cspm-report-builder/frontend"` with an UPPERCASE drive letter before vitest; one foreground server only; scripts own and kill their processes; never start background servers you cannot kill.

**What CANNOT be verified:** a real Gemini answer (fake AI only; Gemini rate-limit behaviour is simulated); a real Wiz-origin report; PDF rendering on this machine unless Playwright's bundled Chromium is installed (`pdf_service.py:302` calls `chromium.launch()` without a channel; the existing browser tests use `msedge`; first task of F0a: POST one HTML to `/api/render-pdf` on a temp copy; if it fails, the PDF geometry check and S3 / S4 / S9 downgrade to "HTML and request bodies proven, PDF render not proven"); the visual look of the PDF in Adobe or Preview; behaviour at the real 20 MB cap with real evidence images (only a synthetic large payload); the production Docker image.

## I. Risks and proofs

- R1 port drift (a copied 1,360-line template with subtle DOM semantics): real-page golden, corpus above, byte equality, no refactoring during the port (a literal copy, comments included only where needed).
- R2 no PDF at all on this machine: see "cannot be verified"; discover it first.
- R3 data leak in exports: `exportPayload.ts` whitelists plus tests (no `formDraft`, notes, `_wizSourceId`, uid, `meta.coverImage` in ZIP / HTML; PDF meta = 7 keys).
- R4 20 MB cap and 8.5 MB default cover: exact size known client-side; warn at 75 %; over cap is refused locally with the 413 copy before sending.
- R5 rate limit shared with AI and writes: one POST per export, busy lock, 429 copy.
- R6 AI cost and privacy: nothing sent without a click; titles and severities only (server also trims); acknowledged dropped.
- R7 double export / double download: busy guard (same pattern as `VersionCard` `busy` ref).
- R8 stored-version PDF must not overwrite the working report (D4): test asserts the doc hash is unchanged.
- R9 `ReviewParts.tsx` / `FormatsCard.tsx` file conflicts between packages: F0c split and ownership above.
- R10 large reports (3,000 findings): the builder is string concatenation; add a 2 s budget and run it off the click handler's first paint (show the busy state first).
- R11 filename with Hebrew in `Content-Disposition`: the client names the file itself (`buildFilename`), as legacy.

## J. Decisions D1..D15 (recommendation adopted unless the user objects; U = needs the user)

- **D1 Port, do not touch legacy.** Verbatim TS copy of the builder and the two chapter builders into `lib/report/html`; the legacy copy stays for the app at `/` until cutover. Alternative (refactor `findings.js` into a pure function, additive and flag-gated) is NOT recommended: it touches `static/` and `main.js?v=` cache bumps. U only if you prefer it.
- **D2 No PDF change.** English `state.findings` text, Hebrew-only chapter headings and Hebrew header/footer stay. Log them as backlog items; any fix is an approved PDF change in its own commit.
- **D3 Payload hygiene (small, user-visible only in file contents).** PDF meta = client, cloud, env, reportDate, consultant, teamName, footerText (everything `pdf_service` and the server filename read). ZIP and interactive HTML: `buildSnapshot('render')` minus `meta.coverImage`; never `formDraft` or notes. Deviation from legacy: the ZIP `findings.json` and the HTML export no longer carry the cover image or the half-typed form. U (confirm: ZIP json consumers).
- **D4 Version PDF renders from the stored version without replacing the working report** (pure builder; no unsaved-changes confirm needed). Deviation from decisions-2026-12-01 #6 ("apply snapshot + confirm"); same bytes, no data-loss path. U (it overrides an explicit decision; fallback is the legacy replace path with the existing confirm).
- **D5 Viewers:** PDF / ZIP / interactive HTML / XLSX / AI generate / server save disabled with notes (editor routes); CSV, JSON, preview, report-HTML download and Library load enabled.
- **D6 Regression:** Review-only preview (G4), automatic in the version PDF for minor versions (legacy rule), never in the main export PDF; the dead "Regression chapter" switch becomes an explanation. Putting it in the main PDF would be a PDF change: U.
- **D7 Draft watermark as legacy:** `isDraft` only for preview and report-HTML download of a loaded draft and for the version PDF of a draft; never for PDF / ZIP of the working report.
- **D8 `cspm_has_exported`:** write the key `1` after PDF / ZIP / report-HTML success (keeps the legacy app's stepper truthful, strangler coexistence); remember `lastExport {kind, at}` in the sidecar for the Export page. No change to readiness.
- **D9 History:** live card = "exported in this session" (name, size, kind) plus a Library link and the server total; no per-product list (impossible without a backend change, decision 3). Backend alternatives (return the stored file name in a header, mtime in `list-outputs`) go to `.plan/backlog.md`.
- **D10 Risk:** keep the PDF's own percent/label and Review's score; add a read-only "printed in the PDF: N % (label)" line computed by the ported `calcRiskScore`. Unifying them is a PDF change: U.
- **D11 Category-mode order:** the builder gets `sort: null` (list order); copy says "grouped by category in report order". The new Findings list sort is UI-local and is not passed (legacy hidden coupling dropped, documented).
- **D12 CSV import:** include as the last package; if it slips, remove the button (no fake toast).
- **D13 Preview:** real report HTML in a sandboxed iframe dialog plus "Open in a new tab" (Blob URL, popup-block fallback); page/size figures stay labelled "rough estimate".
- **D14 Golden 5 / sort / language persisted** in the legacy keys (already) and applied to ZIP exactly as to PDF.
- **D15 Backend:** NO additions in this phase (decision 3). Only if you reopen it: output file name header, narrative language parameter, key-topics body, `error_code`.

## K. Definition of done

- typecheck + lint + full tests green, `npm run build` OK.
- HTML golden: byte-equal on the whole corpus; Golden 5 / ZIP / HTML / XLSX bodies match the legacy captures except the D3 deviations listed in the test.
- `git diff --stat` shows no change to `backend/`, `app.py`, `static/`, `index.html`, `templates/`, `pdf_service.py`, `buildReportHtml`.
- `check-phase7-live.mjs` S1-S12 green in a real browser, axe he and en on Review and Export, keyboard-only walkthrough both pages, no console errors.
- PDF equivalence script green, or its exact limitation recorded (section H).
- Parity rows of `parity-audit/C-review-export.md` closed or explained; `parity-master.md` themes 6 and 10 updated; backlog entries for D2 / D9 / D15 items.
- `report-review` and `report-export` in `LIVE_WIRED`; no `/mock/` hard-codes left in `screens/report`.

## L. Rollback

Tags `ui-p7-baseline` (before any code), `ui-p7-foundation`, `ui-p7-pkg-a` ... `ui-p7-pkg-f`, `ui-p7-done`. No DB, backend or legacy-file change, so a rollback loses nothing: only `frontend/` changes. Never push; ports 8772-8775 only; never the real DB or port 8080.

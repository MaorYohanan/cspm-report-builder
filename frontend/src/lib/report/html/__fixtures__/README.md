# Report HTML oracle (Phase 7, F0a-1)

Byte-exact output of the REAL legacy report builder, captured from the real legacy page, for a SYNTHETIC corpus. The
TypeScript port of `buildReportHtml` (`lib/report/html/build.ts`) is tested against it with `toBe` (byte equality).

| File | What |
|---|---|
| `corpus.json` | 55 synthetic legacy snapshots (`snapshot` = what `applySnapshot` receives), the option variants to build, which cases drive the export buttons, and the 10 version-PDF scenarios. |
| `corpus-big.json` | the 2 large cases: `big-500` (500 findings) and `big-3000` (3000 findings, output stored as sha256 + length only). Seeded PRNG (mulberry32), also stored as plain data so the port needs no generator. |
| `legacy-golden.json` | the oracle (see below). Never edit by hand. |

## Capture method

`frontend/scripts/gen-report-html-golden.mjs` copies the app (`app.py`, `backend`, `static`, `templates`, `index.html`, `assets`, ...) into
a temp dir, starts it on **port 8772** with a **fresh SQLite DB inside the copy** (never `instance/app.db`, never port 8080), opens the
real page in Playwright (Microsoft Edge), serves a tiny deterministic PNG for `/assets/cover.png` (so the default-cover path is
exercised with small bytes), and for every case calls the real `applySnapshot(snapshot)` (so every DOM normalisation happens exactly as in the
app: env checkbox order `dev,test,prod,preprod`, date normalisation, `reportVersion` default `1.0`, select values, finding
normalisation) and then the real `buildReportHtml({isDraft, severitySort})`. `state.findingsSortState` is set per variant (the hidden coupling,
plan D11). The script owns the server process and the temp copy and removes both, also on failure. Nothing under `static/`, `backend/`,
`templates/`, `app.py` or `index.html` is touched.

### `legacy-golden.json`

- `cases[id].variants[key]`: `{html}` (or `{sha256, length}` for `big-3000`). `key` = `d<isDraft>-s<severitySort>[-fs:<col>:<dir>]`.
  `cases[id].risk` = real `calcRiskScore()`, `cases[id].filenames` = real `buildFilename(ext)` after `applySnapshot`.
- `requests[caseId]` (13 cases): what the legacy buttons POST, clicked in the real page with `page.route` stubs
  (`/api/render-pdf`, `/api/export-zip`, `/api/export/html`, `/api/export/xlsx`):
  - `pdf["ss<0|1>-g5<on|off>"]` / `zip[...]`: `request.{method,path,query,contentType,bodySha256,bodyLength,bodyKeys,body}`, `downloadFilename`,
    `cspm_has_exported`. PDF bodies keep the full `html`; ZIP bodies keep the html as `{sha256,length}` plus `htmlSameAsPdf`.
  - `once.interactiveHtml`, `once.xlsx`, `once.json` (the JSON-config download), `report[ss].reportHtmlDownload` / `.preview` (the report-HTML
    download and the preview `document.write` payload, compared with the builder inside the page).
  - `golden5`: the findings the legacy rule picks (ids and titles), the chapter parsed out of the injected HTML, `chapterMatchesRule`,
    TOC injection, position. (The chapter carries rank, title, severity, impact and recommendation but no finding id: ids are asserted
    through the picked list and the title text.)
  - A disabled button (no findings) is recorded as `{disabled: true, requests: 0}`.
- `versionPdf[id]`: the real `ProductsPanel._exportVersionAsPdf` with `page.route` stubs for the versions list, version snapshots, the trend
  endpoint (ok / 500 / network abort / empty text) and `/api/render-pdf?productId&ver`: the ordered `calls`, the trend request body, the render
  request (`meta`, full `html`), the regression chapter, TOC injection, download filename, editor state afterwards.
- `unit`: vectors of small exported helpers (`escapeHtml`, `isValidDataUrl`/`sanitizeDataUrl`, `linesToListHtml`, `buildSeverityChartSvg`,
  `calcDueDate`, `makeFindingAnchorId`), for localising a drift in `escape.ts` / `chart.ts`.
- `notes`: `uiLanguageCoupling` (the report HTML was built under UI language he and en for 10 cases: identical), `nondeterministic` (absent
  = none), `dialogs`, `pageErrors` (both empty).

Size: `corpus.json` ~0.35 MB, `corpus-big.json` ~2.4 MB, `legacy-golden.json` ~8.9 MB (about 11.7 MB in total).

## Determinism

No timestamps, ids or random values appear in the legacy output (checked: no `Date`/`Math.random` in `buildReportHtml`; every case built twice
in the page and compared; the whole generator run twice and compared with `--check`: all three files identical). The only machine-dependent
input is the local time zone for `calcDueDate` (`setDate` on local time, so day arithmetic is calendar based; captured in
`Asia/Jerusalem`, Node 24). Nothing needs normalising.

## Regenerate / verify

```
cd "C:/Users/maory/Desktop/github/cspm-report-builder/frontend"      # UPPERCASE drive letter on Windows
node scripts/gen-report-html-golden.mjs                # rewrite the three files (about 2 minutes)
node scripts/gen-report-html-golden.mjs --check        # regenerate in memory and compare byte for byte (exit 1 on a diff)
node scripts/gen-report-html-golden.mjs --probe-pdf    # only POST one tiny HTML to /api/render-pdf of the temp copy
node scripts/gen-report-html-golden.mjs --only '^basic-'   # a subset for development (never writes)
```
Needs Microsoft Edge (Playwright channel `msedge`), `python` with the app requirements, free port 8772.

Regenerate ONLY if the legacy builder changed on purpose (then the port must change with it, in the same commit). A diff in `--check`
without a legacy change is a bug in the oracle.

## Leak guard (to add with the golden test)

Fixtures must stay synthetic (project rule: no real data in fixtures; the repo is public). Add a vitest guard that reads the three JSON files
as text and fails on: any `@gov.il` / `@` address other than `example.com`, any hostname other than `example.com`, `example.org`, `app.wiz.io`
(the synthetic Wiz link shape) and `docs.example.com`, any UUID other than `aaaaaaaa-0000-4000-8000-00000000000N`, any
`instance/app.db` path, and any non-empty `GOOGLE_`/`WIZI_`/`GEMINI_` value. The corpus names are all `Example ...` / `Synthetic ...`.

## Coverage (corpus case ids)

he/en, `severitySort` on/off, `isDraft`, findings-table sort state coupling (`sort-coupling`), 0 findings and only-acknowledged, exclude / temporary /
acknowledged mixes, all categories incl. NEXP, `$ $& $1 $$` and `& < > "` (`replacer-pitfalls-*`), titles over 80 chars and exact 79/80/81
boundaries, recommendation preambles and colon endings, markdown and links, Reference lines and the 12-item cap, valid and invalid evidence data URLs,
env order permutations / unknown values / legacy cloud-in-env, empty and whitespace metadata, date formats, custom and default cover, key topics and summary
with HTML characters, severity ties, priorities and due dates, risk-score boundaries (`rs-*`), legacy input shapes (`loose-input-shapes`), Golden 5 on/off,
500 and 3000 findings.

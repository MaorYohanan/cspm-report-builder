# User round 2026-12-07 (after the Docker check of Phase 8): items a-m

Source: the user's list in the session that read HANDOFF.md. Status here = triage only, NO code yet.
Legend: SMALL = in scope, fix without asking (CLAUDE.md small-fix autonomy). ASK = needs a user decision first. PDF = touches the PDF builder (`frontend/src/lib/report/html/build.ts`, byte-identity golden) => explicit approval, flag-gated, own commit, one revert (feedback-pdf-generator-revertable).

| # | Request | Class | Notes / first look |
|---|---------|-------|--------------------|
| a | Bulk import: some findings have no owners-of-subscription and the technical details lack the subscription | ASK (needs a failing example) | Likely a type whose builder does not carry `subscription` (or SSC / client-side scope). Need which finding types / categories are affected; then compare builders in `frontend/src/lib/wiz/` and the server pipeline mapper. |
| b | Move the "erase current findings?" question from before the Wiz fetch to the second button (import into the report) | SMALL | The start-fresh / keep-existing dialog (`scr.report-wiz-import.bulk.mode.*`, `_parts-import/BulkMode.tsx`, `useImportFlow.ts`) must fire when the user clicks the import-to-report button, not on fetch. |
| c | Rename: fetch button = "ייבא מ WIZ", second = "ייבא ממצאים לדוח" (for bulk AND Wiz import) | SMALL | i18n labels in `screens-import-export.he/en.json` + any test that matches the old text. Exact spelling per the user: "ייבא מ WIZ" (no hyphen). |
| d | Starting a scan from a product: at step 3 (Review / overview) the report is not related to the product | ASK / investigate | Reproduce: product scan -> draft -> open report; check the product link in the report store and what Review shows. |
| e | Default of "השוואה לגרסת בסיס" = the product's last published version | SMALL | `Review.tsx` baseline picker; only when the report has a product. |
| f | Report details: "מיתוג ושפה" group is not mandatory, so no "חסר" chip/warning | SMALL | Readiness model (`scr.report-details.group.branding`, details readiness in `screens/report/_parts`). |
| g | Report flow: when the scan starts from a product, step 1 (Report details) should be auto-filled from the product; ask only for missing mandatory fields (a small form) | ASK (flow design) | Touches step order / skipping; propose before building. |
| h | Product versions follow the environment that was scanned (prod v1, dev v1; dev must not become v2 because prod is v1) | ASK (design + DB) | Versions are per product today; per-environment numbering needs a model decision (environment on the version / separate lines per product+environment) and probably a DB change => user approval + backup. |
| i | PDF + report details: "Subscription IDs:" -> "מזהים נסרקים" | SMALL (details) + PDF (cover label) | Details label is UI; the PDF cover string is in the builder i18n table (golden regeneration). |
| j | PDF executive summary split into paragraphs like the UI | PDF | Builder prints the summary as one block; the UI splits on blank lines. |
| k | Backlog: rethink finding severity calculation (Wiz Critical vs the company's view) | DONE | Logged as BL-71 in `.plan/backlog.md`. |
| l | PDF: heading "4. סיכום ממצאים לפי רמת חומרה" starts a new page like each finding category | PDF | Likely a page-break class on the findings-summary section (see B.3 in roadmap-status). |
| m | PDF: footer text ("טקסט כותרת תחתונה") renders LTR even when the sentence is Hebrew; must be RTL | PDF | Footer is in `backend/services/pdf_service.py` (Playwright footerTemplate) - dir="auto"/rtl by content. |

Order proposed: SMALL batch first (b, c, e, f, i-details), then a/d (after examples), then the PDF batch (i-cover, j, l, m) with approval + `qa` before/after, then the design items g and h.

## Status 2026-12-07 (end of the first working pass)
DONE and committed locally (feature/ui-upgrade, not pushed): a (browser import; the server scan in `backend/routes/pipeline.py` is NOT changed yet), b, c, d, e, f, i, j, k, l, m. PDF changes: builder flags `PdfFixes` (commit 67a246a; `ALL_PDF_FIXES` passed by the export and the version PDF; golden tests still run with no flag = legacy bytes) and the footer `dir="auto"` in `pdf_service.py` (commit 743c485). The `qa` agent render check of the four PDF changes was started; its result is recorded in `roadmap-status.md`.

## Proposal for g (report flow when the scan starts from a product) - needs the user's answers
Facts: a product has `name, owner, ownerEmail, env, subscriptionIds, scanFrequency` and NO client / cloud / consultant / team / organisation. Details wants client, scanned IDs, envs, consultant, team, organisation, dates, version. Today the "new check" link only prefills the Wiz scope (`?sub=`) and, since this round, the product itself (`?productId=`).
Proposed behaviour (UI only, no DB, no backend change):
1. Product entry (new check / load a version / open a draft) prefills the EMPTY Details fields: scanned IDs = the product's subscription ids, envs = the product's env (when it matches dev/test/prod/preprod), client = the product name (to confirm: or the owner?), consultant / team / organisation / cloud from the saved defaults the user already has ("save as defaults"), report date = today, scan dates = the scan run dates when a scan produced the draft, version = the system version.
2. The flow then skips the Details step: a product entry lands on Findings (import) with a small chip "Details filled from <product>: review".
3. If a mandatory field is still empty after that, a one-time dialog on entering Findings asks ONLY for those fields (same validation as Details), "Later" keeps going and the readiness line still warns.
4. A brand-new report with no product keeps today's order (Details first).
Open questions: (a) what is "client" for a product report (product name / owner / ask)? (b) skip the Details step silently, or always show it pre-filled? (c) are the saved defaults enough for consultant / team / organisation?

## Proposal for h (versions follow the scanned environment) - needs the user's OK, touches the DB
Facts: `report_snapshots` has one numbering line per product (`_next_version(product_id, type)` in `backend/routes/products.py`), unique `(product_id, version)`; `products.env` is ONE free-text field (<= 100 chars); a product has a flat list of subscription ids with no environment per id. SQLite cannot change a unique constraint with ALTER (a table rebuild), and there is no migration framework (`app.py` backfills with CREATE/ALTER at startup).
Options:
- A (recommended): add `environment` (nullable text) to `report_snapshots` and number per `(product, environment)`; the scan dialog asks which environment is being scanned (default = the product's env when it has one value); the version list, compare, baseline (item e: last published version OF THE SAME environment), Library names and the PDF cover show it ("prod v1.0", "dev v1.0"). Rows without an environment keep their numbers (old line = no environment). Needs: ALTER ADD COLUMN backfill, a uniqueness rule that includes the environment (app-level check plus a new unique index on `(product_id, environment, version)`, created for new DBs and added with CREATE UNIQUE INDEX IF NOT EXISTS next to the old one), `_next_version` / `_latest_snapshot` / publish / delete / scan-job changes, backup + restore + tests. DB backup before the first run (with -wal/-shm).
- B: no code: one product per environment ("Payments - prod", "Payments - dev"); numbering is then independent. Cheap, but no common product page.
- C: environment encoded in the version string ("dev-1.0"): rejected (breaks every version parser and the PDF cover).
Open questions: (a) A or B? (b) how does an environment map to subscriptions (ask at scan time, or store an environment per subscription id on the product)? (c) are old versions treated as "no environment" (recommended) or assigned the product's env?

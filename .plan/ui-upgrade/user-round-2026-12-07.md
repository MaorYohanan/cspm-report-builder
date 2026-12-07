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

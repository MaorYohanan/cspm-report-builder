# Roadmap Status

## Milestones 1 and 2 (complete)
See memory/MEMORY.md for high-level summary. Milestones 1 and 2 are fully merged to main (except task 2.4 which was skipped).

## Audit Fix Phases

Phase 1 (audit critical backend — DEV-CRIT-1 through DEV-CRIT-4): ✅ merged to main
- Branch: fix/audit-critical-backend
- Date: 2026-08-10
- Fixes: _extract_finding_title alignment with wizi.js, deleted ProductMemory entries skipped, immutability guard for published snapshots, RuntimeError propagation in resolve_subscription
- Tests: tests/test_exception_key_matching.py, tests/test_wiz_service.py (new); tests/test_bulk_filter.py (updated)

Phase 2 (audit high backend — DEV-H-1 through DEV-H-7): ✅ merged to main
- Branch: fix/audit-high-backend
- Date: 2026-08-10
- Fixes: single-transaction finding write with flush+rollback (DEV-H-1), threading.Lock for _token (DEV-H-2), atomic state file write (DEV-H-3), get_data before get_json for 413 guard (DEV-H-4), fetch_projects pagination (DEV-H-5), html.escape on PDF metadata (DEV-H-6), require_role("editor") on render-pdf (DEV-H-7)
- Tests: tests/test_files.py (new), tests/test_reports.py (new), tests/test_products.py (extended)

Phase 4 (audit medium backend — DEV-M-1,3,4,6-15): ✅ merged to main
- Branch: fix/audit-medium-backend
- Date: 2026-08-10
- Fixes: GraphQL error check in resolve_subscription (DEV-M-1), RuntimeError on missing access_token (DEV-M-3), snapshot_data None guard (DEV-M-4), list_versions column-limited query (DEV-M-6), credentials read at call time in get_wiz_service (DEV-M-7), internal errors not leaked to clients in wiz.py + ai.py (DEV-M-8), notes length silently truncated to 1000 chars (DEV-M-9), published snapshot deletion blocked with 409 (DEV-M-10), variables type check in GraphQL proxy (DEV-M-11), pageSize capped at 500 in find-by-id (DEV-M-12), _aggregate_vulns highest_sev initialized to low (DEV-M-13), date boundary fix in _pipeline_status using .date() comparison (DEV-M-14), session rollback on all commit failures in auth_service (DEV-M-15)
- Tests: tests/test_pipeline_logic.py (new), tests/test_products_extended.py (new), tests/test_wiz_service.py (extended)
- Skipped: DEV-M-2 (already fixed in Phase 2), DEV-M-5 (already fixed in Phase 1)
- Review fixes: data-null guard consistency in resolve_subscription (Advisory #1), end-of-month pytest.skip guard in test_pipeline_logic.py (Advisory #4)

Phase 5 (audit medium frontend — DES-M-01 through DES-M-10): ✅ merged to main
- Branch: fix/audit-medium-frontend
- Date: 2026-08-10
- Fixes: CSS version sync kept in sync at v=46 (DES-M-01), dir="auto" on PDF template li elements replacing LTR heuristic (DES-M-02), duplicate .tab-panel block removed from components.css (DES-M-03), accordion chevron margin-right→margin-left for RTL (DES-M-04), kbd-overlay toggle migrated from style.display to classList.toggle('hidden') (DES-M-05), toastContainer null guard in showToast (DES-M-06), button-row physical margins replaced with gap:8px on flex container (DES-M-07), pipeline modal actions justify-content: center (DES-M-08), escapeHtml applied to f.category and f.id before innerHTML injection (DES-M-09), auth page inline styles extracted to static/css/auth.css (DES-M-10)
- Review fixes: auth.css added to git tracking (was untracked), escapeHtml on f.id added alongside f.category fix

Phase 6 (audit low — DEV-L-1 through DEV-L-12, DES-L-01 through DES-L-08): ✅ merged to main
- Branch: fix/audit-low
- Date: 2026-08-10
- Backend fixes: datetime.utcnow deprecated (DEV-L-1), dead END_OF_LIFE_QUERY alias removed (DEV-L-2), _safe_id path-traversal check (DEV-L-3), 502 for upstream Wiz failures (DEV-L-4), unused weights dict in _aggregate_vulns removed (DEV-L-5), X-Forwarded-For for rate-limiter key gated on TRUSTED_PROXY env var (DEV-L-6), threading.Lock on _rate_store (DEV-L-7), api_list_outputs pagination (DEV-L-8), CLOUD_CONFIG_RULES_QUERY first raised to 100 + pageInfo added (DEV-L-9), Finding.severity nullable=False server_default=medium (DEV-L-10), OAuth callback exception logging (DEV-L-11), Product.name unique=True (DEV-L-12)
- Frontend fixes: sidebar-collapse-btn margin-inline-end (DES-L-01), RTL comment on version-row-actions (DES-L-03), chevron ::before margin-inline-end (DES-L-04), viewport meta in report_template.html (DES-L-05), decorative ::before scoped to @media screen (DES-L-06), autosave-indicator margin-inline-start (DES-L-07), ac-sub margin-inline-end (DES-L-08)
- Skipped: DES-L-02 (background-position in wizi.css is intentionally specialised for .bulk-page-size, not a duplicate)
- Side effects: export.js updated to read data.files from paginated api_list_outputs response; main.js cache-buster bumped to v=110
- Tests: 124 passed, 0 failed

Phase 8 (audit tests): ✅ merged to main
- Branch: fix/audit-tests
- Date: 2026-08-11
- Source fix: wiz.py api_wizi_issues SSC branch no longer injects severity/status into filter_by (SoftwareSupplyChainFindingFilters rejects those fields)
- New test files: tests/test_product_memory.py, tests/test_transform_finding.py, tests/test_ai_service.py, tests/test_health.py
- Extended test files: tests/test_bulk_filter.py (malwareFindings case + SSC no-severity/status guard), tests/test_products_extended.py (test_notes_length_capped)
- Dropped: test_list_states_pagination (spec error — DEV-L-8 targeted api_list_outputs which was already paginated in Phase 6, not api_list_states)
- Tests: 200 passed, 0 failed

UI feedback fixes (ui-feedback): ✅ merged to main — 2026-08-11

B.1 (PDF cover page version mismatch): ✅ merged to main — 2026-08-11
- Branch: fix/pdf-cover-version
- Added "Export PDF" button to product timeline view (products.js)
- _exportVersionAsPdf(): fetches stored version JSON, reads top-level `version` field (system version), applies snapshot, overrides report-version DOM field before buildReportHtml(), restores via try/finally
- Backend /api/render-pdf: accepts optional ?productId&ver query params, validates (length cap + regex), logs for auditing
- JS cache-buster bumped: main.js?v=116
- Tests: 200 passed, 0 failed

B.3 (PDF section 4: each category starts on a new page): ✅ merged to main — 2026-08-11
- Branch: fix/pdf-category-page-breaks
- buildReportHtml() restructured: each finding category is its own <section class="page-section finding-page">; existing break-after:page rule causes per-category page breaks; .finding-page ancestor now present for every .finding-card, activating pdf_service.py card-splitter
- Intro h1+p moved to a separate <section class="page-section findings-intro"> so findings-intro CSS exception keeps it from forcing a blank page before the first category
- JS cache-buster bumped: main.js?v=118
- Tests: 200 passed, 0 failed

B.2 (PDF filename + split environment field): ✅ merged to main — 2026-08-11
- Branch: fix/pdf-filename
- Split single report-env text input into report-cloud (text) + env-stage checkboxes (dev/test/prod/preprod) in index.html
- findings.js: buildSnapshot/applySnapshot updated; data-migration for old snapshots where env held a cloud name; buildReportHtml reads both fields; i18n tables split envLabel into cloudLabel + envLabel
- ui.js: updateStepper reads report-cloud + env-stage checkboxes for sidebar label and progress bar
- wizi.js: auto-fill redirected from report-env to report-cloud
- export.js: hasData guard, doNewReport checkbox reset, saveDefaults/loadDefaults checkbox serialization
- reports.py: _build_pdf_filename helper (client + cloud + env_stages + date slug, max 60 chars); unicodedata import at module level
- report_template.html: header and cover page use meta.cloud with meta.env fallback; cover shows two separate rows for cloud and env
- CSS: .env-chip uses CSS variables (--border, --accent, --accent-glow) for dark-mode compatibility
- JS cache-buster bumped: main.js?v=117
- Tests: 200 passed, 0 failed
- Follow-up fix (2026-08-12, branch fix/pdf-filename-env-v2): env stages were absent from the browser-side download filename because buildFilename() in findings.js only read client+date; browser uses a.download (ignores Content-Disposition for blob URLs); fixed buildFilename to also read report-cloud and checked report-env-stage checkboxes; JS cache-buster bumped to main.js?v=119; Tests: 200 passed, 0 failed

B.18 (CSV export readability): ✅ merged to main — 2026-08-12
- Branch: fix/csv-readability (v2 fix on fix/csv-readability-v2)
- All-Hebrew column headers: כותרת,חומרה,קטגוריה,תיאור,השפעה,פרטים טכניים,מדיניות,המלצות,עדיפות,בעלים,מוחרג,סיבת חריג
- id field removed from export output
- Findings sorted Critical → High → Medium → Low → Info (shallow copy, state.findings not mutated)
- Array fields (technical, policies, recs) joined with '; ' for Excel single-cell compatibility
- Exception columns added: מוחרג (כן/לא) and סיבת חריג (reason or empty)
- Import reader colRec alias updated to accept both המלצות and המלצה for round-trip compatibility
- JS cache-buster bumped to main.js?v=121
- Tests: 200 passed, 0 failed

B.4+B.5+B.9 (navbar restructure + accordion UX): ✅ merged to main — 2026-08-12
- Branch: fix/navbar-restructure + fix/navbar-accordion-guard (guard fix)
- Deleted nav-data section entirely; tab-wizi moved into nav-workspace, tab-cloud-manager moved into nav-output
- Output section label and tab-export button text renamed to "קבצים ודוחות"
- Final sidebar: 3 sections — אזור עבודה (5 tabs) | קבצים ודוחות (2 tabs) | מוצרים (2 tabs)
- Active landing tab changed from tab-dashboard to tab-pipeline
- Accordion behavior: .sidebar-nav hidden by default (display:none), shown when .is-pinned; collapsed-sidebar hover flyout preserved
- pinSection() / pinSectionForTab() added to ui.js; switchToTab() in findings.js calls pinSectionForTab() for sync
- Accordion state derived from cspm_active_tab (single source of truth — no separate sidebar-pinned-section key)
- Guard: clicking an already-pinned section label is a no-op for mouse; keyboard (Enter/Space) retains collapse for screen reader accessibility
- titleMap['tab-export'] updated to "קבצים ודוחות"; default tab fallback changed to tab-pipeline in findings.js
- Dead CSS rules (.section-data, .sidebar-group-data) removed; build_css.py run; builder.css?v=50
- JS cache-buster: main.js?v=124
- Tests: 200 passed, 0 failed

Sidebar visual fixes (fix/sidebar-visual): ✅ merged to main — 2026-08-12
- Problem A (accordion overflow): .sidebar-nav.is-pinned given width:100%; min-width:0; box-sizing:border-box — overrides base min-width:185px so tab list stays within sidebar bounds; pinned nav hidden when sidebar collapses
- Problem B1 (collapsed flyout appearance): hover flyout got min-width:180px, padding, border-radius, RTL-correct margin-left gap
- Problem B2 (icons in collapsed mode): each .sidebar-section-label now has <span class="section-icon"> (🔧/📄/📦) + <span class="section-label-text">; collapsed mode hides section-label-text; broken CSS selector targeting wrong span replaced
- CSS cache-buster bumped: builder.css?v=51

B.7 (Product registry: list-view toggle): ✅ merged to main — 2026-08-12
- Branch: feature/products-list-view
- Toggle [רשת | רשימה] injected into products header; preference persisted in localStorage key products-view-mode
- renderListView() renders <table class="products-list-table"> with 6 columns: שם מוצר | סביבה | גרסה | ציון סיכון | תאריך אחרון | פעולות
- Action buttons (timeline/edit/delete) use same data-action delegation as grid view
- Empty-state guard: when products.length === 0, toggle is hidden and existing empty-state card renders (matches renderGrid behaviour)
- CSS: .products-view-toggle, .products-list-table, .actions-cell added to products.css; build_css.py run; builder.css rebuilt
- JS cache-buster: main.js?v=125
- Tests: 200 passed, 0 failed

B.8 (Exception list view — cross-product): ✅ merged to main — 2026-08-12
- Branch: feature/exception-list-view
- New GET /api/exceptions endpoint in products.py: queries all products, returns flat list of excepted findings from latest published snapshot per product; products with no published version return publishedAt: null placeholder; @require_role("viewer"); try/except with no stack trace leak
- New static/js/src/exceptions.js: fetches endpoint once (module-scope _loaded guard), renders filterable table into #exceptions-tbody; _esc() on all dynamic values including _fmtDate(publishedAt); applyFilters() for search + severity without re-fetch
- Sidebar: "רשימת חריגות" button (tab-exceptions) added to מוצרים accordion section; panel-exceptions panel added
- titleMap and tabToNav entries added in findings.js and ui.js
- CSS: .exceptions-table, .exceptions-filter-bar, .exceptions-no-published added to products.css; builder.css?v=52
- JS cache-buster: main.js?v=126
- Tests: 200 passed, 0 failed

B.16 (Bulk import: "Start fresh" vs "Keep existing"): ✅ merged to main — 2026-08-12
- Branch: feature/bulk-import-mode
- Mode-selection dialog before bulk import: "הוסף לקיים" (keep existing, right/safe in RTL) vs "דוח חדש" (start fresh, left/destructive)
- Second danger confirm required for "דוח חדש": "פעולה זו תמחק את כל הממצאים הקיימים (מכל הקטגוריות). להמשיך?"
- state.findings = [] + beforeCount reset to 0 before import loop on start-fresh path
- styledConfirm core.js fixes: Enter guard disabled on danger:true dialogs; removeEventListener moved into cleanup() via var handler declaration (fixes listener leak + ReferenceError)
- JS cache-buster bumped: main.js?v=128
- Tests: 200 passed, 0 failed

B.12 (Findings exclude list — pattern-based suppression rules): ✅ merged to main — 2026-08-12
- Branch: feature/exclude-list
- New ExcludeRule ORM model in backend/models.py: id, field (title|category), operator (startsWith|contains|regex), pattern (≤500 chars), active (bool), created_at
- 4 CRUD routes on wiz_bp at /api/wizi/exclude-rules: GET (viewer), POST/PUT/DELETE (editor); allowlist validation on field+operator; rollback on SQLAlchemyError; no stack trace leakage
- app.py: CREATE TABLE IF NOT EXISTS exclude_rules backfill for existing SQLite DBs
- New static/js/src/exclude_rules.js: rule fetch+cache (eager on init), isExcludedByRules() filter, panel UI (render/add/toggle/delete with escapeHtml on all user data), #exclude-rules-active-count update
- wizi.js: exclude-rules filter applied additively in BOTH bulk import path (after [GovIL] suppression) and single-query import path; safe degradation if fetch not yet complete
- Designer (Part 1): sidebar tab-exclude-rules in nav-products accordion, panel-exclude-rules with add-rule form + table skeleton, wizi sub-tab ⚙ כללי סינון + summary panel; CSS in wizi.css; builder.css?v=53
- titleMap + tabToNav entries added in findings.js and ui.js
- JS cache-buster: main.js?v=129
- Tests: 214 passed, 0 failed (14 new tests in tests/test_exclude_rules.py)
- Fix: duplicate var rid renamed to var delRid in exclude_rules.js (cosmetic, no runtime impact)

Wave 5 (B.16 + B.12) — COMPLETE ✅

Post-Wave 5 hotfixes (2026-08-12):
- panel-exclude-rules blank page: inline style="display:none" on the panel section overrode CSS .tab-panel.active — removed inline style (index.html)
- [GovIL] rule not visible in exclude rules UI: hardcoded wizi.js filter predated B.12 DB system; seeded [govil] rule in DB on startup (app.py), replaced both hardcoded filter blocks in wizi.js with isExcludedByRules() — rule now manageable from UI; JS cache-buster: main.js?v=130

Wave 6 — Task 2.4 (Interactive HTML Export): ✅ merged to main — 2026-08-12
- Branch: feature/interactive-html-export
- New template: templates/interactive_export_template.html (self-contained interactive HTML, all inline — Designer delivered)
- New route: POST /api/export/html in backend/routes/reports.py (@require_role("editor"), 20 MB cap, render_template only, no PDF pipeline)
- New button: btn-export-html in export panel (index.html + export.js); disabled when no findings via updateCloudButtons()
- JS cache-buster: main.js?v=131

Wave 6 — Task 3.2 (PDF Golden 5 chapter): ✅ merged to main — 2026-08-12
- Branch: feature/pdf-golden-5
- Checkbox "כלול פרק Golden 5" in export panel (chk-golden5), default checked, localStorage persisted
- buildGolden5Html(): top 5 non-excepted findings sorted by severity weight, title ≤80 chars, impact ≤200 chars, rec ≤150 chars
- Chapter injected into HTML string before POST to /api/render-pdf (after exec-summary/scope-method section, before findings-summary section)
- Injection point regex: matches </section> whitespace <section ... <h1 id="findings-summary"
- CSS: .golden5-chapter, .golden5-card, .golden5-header, .golden5-rank, .golden5-title, .golden5-impact, .golden5-rec, .sev-border-* in assets/report.css (Designer Part 1)
- JS cache-buster: main.js?v=132
- Tests: 214 passed, 0 failed

Wave 6 — Task 3.3 (Multi-language UI + PDF toggle): ✅ merged to main — 2026-08-13
- New file: static/js/src/i18n.js (TRANSLATIONS dict, setLang, getLang, t helpers)
- New file: static/css/src/ltr-overrides.css (LTR layout overrides for [dir="ltr"]) — Designer Part 1
- 248 data-i18n attributes added to index.html — Designer Part 1
- btn-lang-toggle button in sidebar footer — Designer Part 1
- UI language persisted in localStorage key ui-lang; restored on page load via setLang(getLang()) in main.js
- PDF language (report-lang select) persisted in localStorage key export-pdf-lang; restored in export.js queueMicrotask block
- #btn-lang-toggle hidden in collapsed sidebar (layout.css updated, build_css.py run)
- JS cache-buster: main.js?v=135
- CSS cache-buster: builder.css?v=55
- Tests: 214 passed, 0 failed

Wave 6 — Task 3.1 (PDF Regression Chapter): ✅ merged to main — 2026-08-13
- Branch: feature/pdf-regression-chapter
- New GeminiService.generate_regression_trend(prev_snapshot_data, curr_findings, zombies, curr_risk_score=None) in backend/services/ai_service.py
- New POST /api/generate-regression-trend route in backend/routes/ai.py (@require_role("editor")); imports _compute_risk_score from products.py (one-liner); sanitizes inputs; returns {"trend_text": "...", "model": "..."}; 400 on missing fields, 501 on no API key, 502 on Gemini failure
- export.js: _loadedBaseline variable stores full baseline snapshot on load; _isMinorVersion() checks version string; _detectZombies() detects reappeared findings by normalised title; buildRegressionChapterHtml() builds <section class="page-section regression-chapter"> with .regression-table and .trend-paragraph; injection into PDF HTML string before POST to /api/render-pdf; only active when _loadedBaseline is set and version is minor (e.g. 1.1, 2.3); graceful degrade on AI fetch failure; TOC entry injected for #regression-trend
- CSS: .regression-chapter, .regression-table th, .trend-paragraph, .regression-no-zombies added to assets/report.css (Playwright-safe: no fixed/sticky, no external fonts, no min-height:100vh)
- JS cache-buster: main.js?v=133
- Tests: 214 passed, 0 failed

Wave 7 — Phase 3 (Critical/High Frontend Bugs — DES-CRIT-1/2, DES-H-1 through DES-H-7): ✅ complete — 2026-09-08
- Branch: fix/wave7-phase3-status (status update only — all items confirmed already fixed as side effects of earlier waves)
- DES-CRIT-1: ✅ already fixed — base.css uses local @font-face from /assets/fonts/inter/; Google Fonts @import already gone
- DES-CRIT-2: ✅ already fixed — ui.js null guard already wraps kbdOverlay, btnKbdHelp, kbdClose
- DES-H-1: ❌ NOT FIXED — the step as written targets .findings-table tr and .treatment-table tr, but neither class is ever emitted by findings.js into the PDF HTML (the only match in findings.js is the getElementById lookup for findings-table-wrapper, a live-UI element). Row-splitting behaviour attributed to this fix comes from elsewhere; the rule is inert against the rendered PDF DOM. The separately-present .report-table tr rule in CLEAN_PRINT_CSS does provide row atomicity for actual PDF tables, but that is a different selector added for different reasons and does not constitute a fix for DES-H-1 as specified.
- DES-H-2: ✅ confirmed correct — .filter-select background-position: left 8px center is the correct RTL position (matches native select arrow placement at physical inline-end); original code was already right
- DES-H-3: ✅ already fixed — findings.css note delete button already at right: 4px
- DES-H-4: ✅ already fixed — wizi.css preview panel already uses right: 0, border-left, translateX(100%)
- DES-H-5: ✅ already fixed — dashboard.css bar count already has /* intentional LTR: numeric digit alignment */ comment
- DES-H-6: ⏭️ skipped — stale spec; no back/חזרה link exists in index.html; existing ← chars are correct RTL forward-nav arrows
- DES-H-7: ✅ already fixed — ui.js sidebar collapse reads isCollapsed ? '»' : '«' — correct semantic state

Phase 7 (audit frontend improvements — DES-I-01 through DES-I-09): ✅ merged to main
- Branch: fix/audit-improvements
- Date: 2026-09-09
- Pre-scan result: 8 of 9 items confirmed already fixed as side effects of earlier waves
  - DES-I-02: SVG donut already has role="img" and aria-label in ui.js
  - DES-I-03: show-all control already a <button type="button"> in index.html
  - DES-I-04: exec-summary and scope/methodology already in separate page-section elements in report_template.html
  - DES-I-05: prefers-reduced-motion media query already in base.css
  - DES-I-06: .severity-chip already uses border-right with RTL comment in components.css
  - DES-I-07: all oklch() calls already wrapped in safeColor() with CSS.supports() fallback in ui.js
  - DES-I-08: admin.html already uses styledConfirm via dynamic import (DES-I-08 comment present)
  - DES-I-09: .pipeline-kpi-card already has text-align: right in pipeline.css
- DES-I-01: ✅ fixed — finding detail tab strip ARIA pattern fully implemented (3 rounds):
    Round 1: role="tablist", role="tab", aria-selected on all 9 buttons + JS handler
    Round 2: aria-controls, unique ids, tabindex (roving), role="tabpanel", aria-labelledby, aria-label on tablist
    Round 3: tabindex="0" on panel, activateDetailTab() helper, RTL arrow-key keydown handler
- JS cache-buster: main.js?v=136 → v=139 (3 rounds; v=137 and v=138 consumed by intermediate iterations)
- Tests: 214 passed, 0 failed

Bug fix — exclude-rules pattern field RTL mirroring: ✅ merged to main — 2026-09-09
- Branch: main (direct commit ebd879f)
- Problem: typing "[" in the תבנית input rendered "]" due to Unicode Bidi Algorithm reversing bracket chars in RTL context
- Fix: added dir="ltr" to #exclude-rule-pattern input in index.html; added dir="ltr" to <code> tag in exclude_rules.js table renderer
- JS cache-buster: main.js?v=140

## Wave 8 — Tier 1 Backlog Quick Wins

BL-28 (Report Version on PDF Cover Page): ✅ merged to main — 2026-09-10
- i18n label `גרסת דו"ח` added; `|| '1.0'` default removed; version line suppressed when field is empty; inert report_template.html edit reverted
- JS cache-buster: main.js?v=141
- Root cause note: initial dev edited wrong file (report_template.html); PDF cover is built in findings.js via JS template literals. docs/architecture.md updated to document the real rendering path.

BL-03 (Draft Watermark on Unpublished PDF): ✅ merged to main — 2026-09-10
- `buildReportHtml({ isDraft })` — watermark CSS injected when isDraft=true; empty string when false
- products.js passes `{ isDraft: versionData.status === 'draft' }`; "open in new tab" and "download HTML" paths in findings.js also detect draft status and pass isDraft accordingly
- JS cache-buster: main.js?v=142

BL-09 (Bulk Finding Field Edit): ✅ merged to main — 2026-09-10
- Batch toolbar un-hidden (removed `display:none !important` from wizi.css); severity, priority, owner, category controls all wired
- Category uses short-code labels (CSPM, KSPM, etc.)
- Bonus fixes: batch category change calls `reorderFindingIds()` after loop; single-edit form auto-updates ID prefix on category change via `generateNextId()`
- JS cache-buster: main.js?v=145

BL-21 (Treatment Priority Auto-Default from Severity): ✅ merged to main — 2026-09-10
- `change` listener on `#f-severity` auto-fills `#f-priority` using severity→priority map; manual override locks auto-fill for that session

BL-10 (Pre-Publish Checklist): ✅ merged to main — 2026-09-10
- `styledConfirm` gate before publish; lists missing required fields; user must confirm before publish proceeds

BL-22 (System Version Indicator in Report Details Panel): ✅ merged to main — 2026-09-10
- Read-only badge showing system version in report detail panel; type guard for integer schema flag

BL-05 (AI Key Topics Suggestion): ✅ merged to main — 2026-09-10
- New `GeminiService.generate_key_topics()` method; new POST `/api/generate-key-topics` route; `model` field forwarded (matching all other AI routes); service prompt cap raised from 200 to 500 findings
- Frontend button in export panel; JS cache-buster bumped

BL-06 (AI Exception Reason Improver): ✅ merged to main — 2026-09-10
- "Improve" button on both exception-reason textareas (add form + detail pane); reuses `/api/suggest`; empty-text guard + trim added to both attach functions

BL-20 (ZIP Bundle Export): ✅ merged to main — 2026-09-10
- New POST `/api/export-zip` route; ZIP contains PDF + findings JSON; `slug()` lifted to module level; Golden 5 injection applied; raw bytes body cap; stepper updated; client-side filename via `buildFilename('zip')`
- Bonus fixes: generic error message replacing `str(e)` in render-pdf and export-zip routes; `showToast()` replaces `alert()` for PDF "no findings" guard
- JS cache-buster: main.js?v=153

BL-25 (PDF Export Animated Spinner): ✅ merged to main — 2026-09-10
- Animated `.btn-loading` spinner on PDF and ZIP export buttons during async operations

BL-26 (Skeleton Rows During Wiz Bulk Import): ✅ merged to main — 2026-09-10
- `showWiziSkeletonRows()` injects 5 shimmer rows before fetch; cleared on success, error, and network failure; "load more" path unaffected
- CSS: `@keyframes shimmer`, `.wizi-skeleton-cell`, `.wizi-skeleton-row td` in wizi.css; builder.css rebuilt
- JS cache-buster: main.js?v=155

BL-30 (Unsaved-Data Warning on Version Load / PDF): ✅ merged to main — 2026-10-19
- Branch: main (direct commit)
- Prevents silent data loss when loading different version or exporting version's PDF while current draft has unsaved edits
- Added `lastSavedSnapshotHash` to state.js for dirty-state tracking
- Added `_snapshotHash()` helper for lightweight snapshot comparison (findings count + JSON length)
- Added `hasUnsavedChanges()` export to check dirty state
- Updated `applySnapshot()` to set baseline hash when loading version
- Intercepted 'load' and 'export-pdf' actions in products.js with `styledConfirm` dialog
- Dialog: "קיימים שינויים שלא נשמרו. אם תמשיך, הנתונים הנוכחיים יאבדו. להמשיך?"
- User can confirm (proceed) or cancel (abort); no dialog if no unsaved changes
- JS cache-buster: main.js?v=173
- Tests: 214 passed, 0 failed
- **Tier 1 COMPLETE** — all 12 quick wins merged to main

## Wave 9 — Tier 2 High-Value Features

BL-17 (Backup and Restore): ✅ merged to main — 2026-10-22
- New admin blueprint: backend/routes/admin.py with GET /api/admin/backup and POST /api/admin/restore routes
- Backup: serializes all 7 ORM models (User, Product, FindingTemplate, ExcludeRule, ReportSnapshot, Finding, ProductMemoryEntry) to JSON using SQLAlchemy inspect(), packages in ZIP with metadata (timestamp, row counts), returns as timestamped download
- Restore: validates ZIP structure, checks path traversal/size/file count limits (500MB uncompressed, 100 files max), invalidates sessions, drops all data, restores from backup, resets auto-increment sequences (PostgreSQL + SQLite), verifies row counts
- Transaction-safe: full rollback on any restore failure
- ZIP validation: rejects path traversal (.. / \ absolute paths), symlinks, oversized files, missing required files
- Hebrew error messages, no stack trace leakage to client
- Auth: @require_role("admin") on both routes
- Tests: 16 new tests in tests/test_backup_restore.py (all passing)
- Files: backend/routes/admin.py (NEW), app.py (blueprint registration), tests/test_backup_restore.py (NEW)
- **QA Fixes (2026-10-22):**
  - Fixed PostgreSQL sequence reset bug: changed setval third parameter from false to true (prevents duplicate key errors on next insert)
  - Row count verification moved before commit and triggers rollback on mismatch (ensures atomicity)
  - Sequence reset failures now propagate exceptions instead of silent logging
  - Removed incorrect backslash check from path traversal validation (ZIP spec uses forward slashes)
  - SQLite sequence reset now checks for sqlite_sequence table existence before operations
  - Added 3 new tests: sequence reset verification, oversized ZIP rejection, row count verification failure with rollback
  - Tests: 233 passed, 0 failed (19 backup/restore tests, all passing)
- **Tier 2: 4/7 complete**

BL-11 (Custom Org-Level Finding Templates): ✅ merged to main — 2026-10-19
- Branch: main (direct commit)
- Admin panel to save reusable finding templates to database
- FindingTemplate ORM model with all finding fields (name, category, severity, title, description, impact, technical, policies, recs, priority, owner, active)
- 5 admin CRUD routes: GET/POST/PUT/DELETE /api/admin/templates + POST toggle
- Admin panel reorganized with tab-based layout: "ניהול משתמשים" | "ניהול תבניות"
- Custom templates auto-populated in findings dropdown with "★" prefix
- CSP-compliant: all JavaScript extracted to static/js/src/admin.js (no inline scripts)
- Files: backend/models.py, backend/routes/auth.py, templates/admin.html, static/js/src/admin.js (NEW), static/js/src/findings.js, index.html
- Cache-busters: findings.js v=174, admin.js v=175
- Tests: 214 passed, 0 failed
- **Tier 2: 1/7 complete**

BL-19 (Risk Score Color Tiers): ✅ merged to main — 2026-10-19
- Branch: main (direct commit)
- Color-codes products/pipeline by risk score for instant visual triage
- 4-tier system: Green (0-15), Orange (16-35), Red (36-60), Deep Crimson (60+)
- Backend: added latestRiskScore to GET /api/pipeline response
- Products page: colored accent bars in grid/list/timeline views
- Pipeline dashboard: new "ציון סיכון" column with colored badges
- Null-safe: products without published versions show no tier badge
- Files: backend/routes/pipeline.py, static/js/src/products.js, static/js/src/pipeline.js, static/css/src/products.css, static/css/src/pipeline.css, static/css/builder.css, index.html, .plan/risk-tier-css-reference.md
- Cache-busters: builder.css v=175, main.js v=175
- Tests: 214 passed, 0 failed
- **Tier 2: 3/7 complete**

BL-07 (AI Finding Deduplication Detector): ✅ merged to main — 2026-10-22
- Branch: feature/bl-07-duplicate-detector
- Final commit: b6680d2
- AI-powered duplicate detection using Gemini 2.5 Flash for semantic similarity scoring
- Features:
  - 🔍 Detect Duplicates button in findings panel (disabled when <2 findings or no snapshot)
  - 85% similarity threshold with category pre-filtering (CSPM vs CSPM, etc.)
  - Batch processing: 20 pairs per Gemini API call for performance
  - Hebrew confirmation dialog for large products (>150 findings per category)
  - Side-by-side comparison modal with "Keep A" / "Keep B" / "Skip" actions
  - Product memory tracking for merged findings
  - Markdown code fence stripping for Gemini 2.5 JSON responses
  - Auto-load .env file with python-dotenv integration
- Performance: <3 seconds for small products (target: <5s)
- Files: backend/routes/products.py, backend/services/ai_service.py, static/js/src/duplicates.js, static/js/src/findings.js, static/css/src/findings.css, app.py, requirements.txt

BL-27 (Scan-Due Push Notifications): ✅ merged to main — 2026-10-22
- Branch: feature/scan-due-notifications
- Client-side polling for scan-due notifications with badge and toast notifications
- 10-minute polling interval for pipeline overdue status changes
- Badge shows current overdue count on Pipeline sidebar tab
- Toast notification when new products become overdue
- **Tier 2: 5/7 complete**

BL-29 (AI-Generated Diff Summary): ✅ merged to main — 2026-10-22
- Branch: main (direct commit)
- AI-generated Hebrew narrative summary for version diff view
- New GeminiService.generate_diff_summary() method with Hebrew diff narrative prompt
- New POST /api/generate-diff-summary route (@require_role("viewer"))
- Frontend: renderDiff() fires async fetch, shows loading placeholder, replaces with narrative on success
- Silent degradation: narrative section hidden on Gemini failure (no error shown to user)
- Sample finding titles capped at 5 to keep prompt concise
- **QA Fixes (2026-10-22):**
  - Added 18 integration tests in tests/test_ai_endpoints.py covering happy path, validation, errors, edge cases
  - Fixed redundant truncation (standardized to 150 chars)
  - **Delta direction bug fix (commit 161904a):** Fixed inverted interpretation where improvements were reported as deteriorations
    - Now sends both baseline_risk_score and target_risk_score instead of just delta
    - Added explicit Hebrew interpretation in prompt: "מ-X ל-Y (ירידה/עלייה של N נקודות - שיפור/החמרה באבטחה)"
    - Tests: 253 passed (20 diff summary + 233 existing)
- Cache-busters: main.js?v=180 → v=181
- **Tier 2: COMPLETE (7/7) ✅**

## PDF Layout Fragmentation Fix

PDF layout fragmentation fix + packer improvements: ✅ merged to main — 2026-10-15
- Branch: fix/pdf-layout-fragmentation
- Started: 2026-09-14
- Merged: 2026-10-15
- Commits (chronological):
  - f6a600b: WIP snapshot before PDF layout fixes (Wave 8 work in flight, not reviewed)
  - a4d0dd0: keep section headings with their tables; allow large tables to paginate
  - a7de68c: correct card-splitter height budget and reclaim leaked page padding
  - 0ffcf85: remove dead .finding-continuation break-after rule
  - ad7f99d: generic descent splitter for oversized UL/OL children (Commit 3)
  - 615b1d4: housekeeping for pdf-layout-fragmentation branch
  - fb29fd9: thin grey border on continuation pages instead of navy section accent
  - 3985cc4: untrack root pdf-layout-remaining-issues.md; move to .plan/
  - 51a5d2f: correct DES-H-1 status and update awaiting-merge entry
  - 56e5ca9: log four deferred PDF layout items as Phase 9
  - 8b3089b: comment ELIGIBLE_SPLIT_TYPES — OL path has never executed
  - 02fd203: reduce .page-section border-top from 5px to 3px navy
  - 2bad763: force page break before appendix-a and recommendations sections
  - 1c081ac: Revert "reduce .page-section border-top from 5px to 3px navy"
  - d4a39a1: correct 908/886 derivation comments — source 5px border to findings.js:2744
  - d84c23c: confirm #recommendations selector is load-bearing for zero-findings case
  - e46a0fc: reduce .page-section border-top from 5px to 2px navy
  - 5639a8b: RTL bullet markers — list-style-position:inside for Hebrew recs
  - d4d28eb: severity badge mid-word wrap — white-space:nowrap + flex-shrink:0
  - a040c5b: mark assets/report.css and report_template.html as not in PDF render path
  - d2f9aa3: replace greedy packer with balanced-fill BCR-delta packer
  - 0ea55b9: feat(pdf): severity-sorted export + layout fragmentation fixes (final commit)
- Summary: scoped heading break-after rules to children (not wrapper), replaced untraceable 918px budget with empirically-measured MAX_PAGE_CARD_HEIGHT_PX=908 / MAX_PACK_HEIGHT_PX=886, reclaimed 45.35px padding-bottom leak, registered UL/OL descent in generic splitElement, thin grey border on continuation pages replacing navy section accent, RTL bullet marker fix (list-style-position:inside), severity badge nowrap fix, balanced-fill BCR-delta packer replacing greedy algorithm, deferred items logged to Phase 9
- QA: geometry verified after border change — 66 pages / 2 spills / 0 near-blank / 915.3px max unchanged
- **New features added on this branch:**
  - **Severity-sorted PDF export**: checkbox in export tab (`מיין לפי חומרה`) allows user to export PDF sorted by severity tier (Critical → High → Medium → Low → Info → Excepted) instead of by category; within each tier: alphabetical by category; TOC updated to match body order; localStorage persisted; applies to PDF, ZIP, HTML exports
  - **Wiz truncation message update**: changed truncation text from `ראה דוח Wiz` to `לפירוט המלא יש להתחבר ל WIZ` (2 locations: single-item 300-char cap + 12-item count cap)
  - **TOC severity-sort sync**: Table of Contents now respects severity-sort checkbox — TOC order matches body order when enabled
- Files modified: backend/services/pdf_service.py, index.html, static/js/src/export.js, static/js/src/findings.js, static/js/src/products.js, .plan/backlog.md, memory/roadmap-status.md
- JS cache-buster: v=172
- Tests: 214 passed, 0 failed

## Wave 10 — Tier 3 Backlog Features

BL-01 (Risk Score Trend Chart - Product Timeline): ✅ merged to main — 2026-10-26
- Branch: main (direct commit)
- Final commit: 604f4f7
- SVG line chart showing security posture trends across last 5 published versions
- Lives on product timeline UI page (not in PDF)
- X-axis: version numbers in chronological order (RTL: oldest right, newest left)
- Y-axis: risk score values with dynamic scaling
- Color-coded data points by risk tier (Green 0-15, Orange 16-35, Red 36-60, Crimson 60+)
- Requires minimum 2 published versions to display
- Data source: ReportSnapshot.risk_score (no new backend fields needed)
- RTL-aware: Y-axis on right, chart flows right-to-left
- Security: XSS protection on all SVG text insertions
- Files: static/js/src/products.js, static/css/src/products.css, static/css/builder.css, index.html
- Cache-buster: index.html v=185
- QA fixes: XSS escaping added (lines 1237, 1263), RTL layout corrected
- User confirmation: "grate"
- **Tier 3: 1/5 complete**

BL-12 (Temporary Exception — "פעולה זמנית"): ✅ merged to main — 2026-11-04 (local merge, not pushed)
- Branch: feature/bl-12-temporary-action (fast-forwarded into main at b95ba88). Scope: temp DELETE dropped (plain delete already exists) — only the temporary exception ships
- Behaviour: the temp exception applies to the report where it was set. In the NEXT report the finding arrives as a normal ACTIVE finding (counts toward risk) with a UI-only `_wasTempActioned` reminder banner; the temp memory entry is consumed once (pipeline deletes it in the findings transaction; wizi.js `applyProductMemory` flags + DELETEs, non-blocking). Purple badge + banner never reach the PDF/CSV; markers are stripped from ZIP and interactive-HTML exports. `consumed_at` column kept but unused
- Reminder/badge survive reload, version load, JSON import and autoRestore (applySnapshot keeps `_wasTempActioned`/`_tempActionReason`/`_sourceSubscription`/`exception.source`); permanent exception clears the banner; regression chapter and AI trend baseline ignore temp-excepted findings
- UI: footer button next to ⚠ החרג + ⋮ menu item; ⋮ moved next to the severity chip, high-contrast, viewport-aware flip, closes on outside click/Esc
- Also merged: toast notifications last 30s (all types, closable, newest 5 kept)
- Alembic introduced (alembic.ini, migrations/, requirements.txt) — 2 migrations. Local DB migrated 2026-11-01 (alembic_version 48749912a976; backup in instance/backups/pre-bl12-*)
- Follow-ups logged, unscheduled: BL-31 (pipeline-scanned findings lack `_sourceSubscription`), BL-32 (no "זמני" label in /api/exceptions list)
- Tests: 276 passed, 0 failed
- Cache-busters: builder.css v=182, main.js v=196
- **Tier 3: 2/5 complete**

BL-04 (PDF Bookmarks / Named Destinations): ✅ merged to main — 2026-11-05 (bookmarks verified by user in Adobe, Chrome and Edge)
- Branch: feature/bl-04-pdf-bookmarks (fast-forwarded into main; pre-merge main was bfc3405)
- Change: page.pdf(outline=True, tagged=True) in backend/services/pdf_service.py (no new dependency; outline=True alone is a no-op, Chromium needs tagged=True). Outline now has 17 bookmarks (chapters + categories; 18 with severity sort); ZIP export carries it. QA: layout identical to baseline (160 pages / 0 spills / 36 near-blank / 919px max / 187 links / 28 dests), file +9%, 276 tests passed.
- Not done / notes: individual findings are not bookmarks (div.finding-title, not headings); numeric prefixes may display oddly in viewers (needs a visual check in Edge/Acrobat); ToC heading is itself a bookmark. Follow-up logged: BL-34 (splitter drops finding anchors, unscheduled).

BL-23 (Acknowledge vs Exclude): ✅ merged to main — branch feature/bl-23-acknowledge-exclude, 2026-11-08, acknowledge hides finding entirely / exclude = legacy exception
- Branch: feature/bl-23-acknowledge-exclude
- Dual dismissal states, acknowledge vs exclude; exception.kind on top of exception.active
- Semantics (user decision 2026-11-05): EXCLUDE = legacy exception (kind NULL/'exclude'; banner, "(כולל N מוחרגים)", trailing section, status 'מוחרג', not scored). ACKNOWLEDGE = kind 'acknowledge': hidden entirely from PDF/ZIP/interactive HTML/AI summaries and the risk score; kept in CSV/JSON snapshot.
- Part 2 (Developer) done and merged (merge commit 3562db6, status commit a168673, pushed): Finding.exception_kind + Alembic b23a0c5d7e11 (+ SQLite startup widening of ck_memory_source to allow source 'acknowledged'), findings.js/wizi.js/export*.js wiring, server-side drop of acknowledged findings in export-zip, export/html and AI summary routes. Tests: 296 passed.

BL-23 follow-ups (fix/bl-23-followups): 🔍 ready to merge after QA
- Branch: fix/bl-23-followups (not merged, not pushed). Latest Designer commit 0b0ad2a: dimmed-row ID cell contrast fixed (6.72:1 dark / 5.64:1 light) and English dashboard strings translated (legend, centre label, risk summary, aria-label, empty states, All badge). Cache-busters now builder.css v=191, main.js v=207. Remaining items logged as BL-35 (base chip contrast) and BL-36 (translation sweep), both unscheduled.
- Summary: AA contrast for exception / temporary / acknowledged controls, menu Home/End and focus fallback, Escape closes the reason dialog; mid-session language switch re-renders the acknowledged banner, row badges, list count and Exceptions kind chips; singular/plural counts; natural carry-forward toast in he + en for all exclude/ack/mixed cases; actions menu, row badge and toast close label routed through t(); legacy .badge-exception contrast fixed (>= 4.5:1 in dimmed rows, dark and light).
- Tests: 346 passed (excluding tests/test_ssc_query.py). Cache-busters: builder.css v=191, main.js v=207.
- Out of scope / left as-is: the 3 pre-existing inline-onclick CSP console errors on page load (findings.js empty-state buttons); findings table caption and some other findings.js strings are still hard-coded Hebrew.

BL-24 (Carry-forward hardening): ✅ merged to main — branch feature/bl-24-carry-forward-hardening, 2026-11-09 (local merge, not pushed). Rule-ID primary match with (subscription,title) fallback, unmatched-memory warning panel, loose-match review flag; Alembic c24b7e9f1a30 adds product_memory_entries.rule_key; 433 tests passed. Follow-up: BL-37 (server-side ExcludeRule).
- Branch: feature/bl-24-carry-forward-hardening (not merged, not pushed). Stable rule key (`ProductMemoryEntry.rule_key`, Alembic c24b7e9f1a30 on top of b23a0c5d7e11) matched first, (subscription,title) fallback, `_matchedLoosely` UI marker, `memory:unmatched` event + `dropMemoryEntry` helper, pipeline `unmatched_memory` payload, VULN-001 pipeline carry-forward fix. ExcludeRule server-side split out as BL-37 (unscheduled). Cache-buster main.js v=208.
- Tests: 420 passed (excluding tests/test_ssc_query.py), 0 skipped; migration verified up/down on temp DB copies only. The user's DB still needs `alembic upgrade head` (or an app start, which backfills the column in dev SQLite).

## User decisions 2026-11-17
- BL-15 (Monday.com) ⏭️ skipped — removed by user.
- BL-16 (audit log) approved, good to go.
- BL-31..BL-43 approved, good to go (now scheduled).
- BL-13, BL-14, BL-18 ⏸️ deferred by user — do not start; open questions recorded in .plan/backlog.md (webhook destination; scan-result notification channel; draft-only auto-scan).
- BL-16 (Full Audit Log): ✅ merged to main and pushed — branch feature/bl-16-audit-log, 2026-11-19. Append-only AuditEvent (Alembic d16a1c4e8b52 + e17b2d5f9a63 adds source_ip/user_agent), audit_service.record_event (never raises, sanitises), admin-only GET /api/admin/audit-log + Audit Log tab (he/en, filters incl. product/IP). Logs publish, deletes, exceptions (incl. temporary_consumed), exclude rules, role change, backup/restore. Finding delete logged only for Wiz-sourced findings (documented). Draft saves deliberately not logged. Actor is 'anonymous' until login exists. 582 tests passed. User DB backed up (instance/backups/pre-bl16*) and migrated to e17b2d5f9a63. Known: stale-drop rows store lowercased title (needs DB change to fix); i18n.js has no ?v=.


## Backlog batch BL-31..BL-43 (2026-11-19/20): ✅ all merged to main (pushed 2026-11-20)
- BL-31 pipeline product memory: findings carry `_sourceSubscription(s)` + `_pipelineScan`; one memory entry per subscription; `clear_siblings` removal; collapsed unmatched rows; temp-exception rollback restores prior entries. Residual: pre-change snapshots lack the marker.
- BL-33 app.pid/app.log: documented in README + .gitignore (no code creates them).
- BL-35 dark-theme chip + ID cell contrast now AA (critical 5.57, low 5.33, info 5.70, ID 5.57/5.37); PDF unaffected; builder.css v=203 total.
- BL-36 translation sweep: ~430 en strings, live-switch re-render, guard tests; left Hebrew by design: PDF/report, Wiz data, CSV headers, admin.js.
- BL-37 server-side ExcludeRule in pipeline scans (exclude_matching.py): parse-tree regex validator (max 3 wide repeats anchored / 2 unanchored), same validator on save + load, 1024-char text cap, excluded nodes dropped, memory-aware unmatched report, scan status has excluded_by_rules / skipped_rules / rules_load_failed. (Gap fixed 2026-11-22: aggregate VULN memory entries count as seen when their vulnerabilities are rule-excluded.)
- BL-39 priority default from severity on all creation paths (shared priority-defaults.js + backend mirror); never overwrites a manual priority.
- BL-40 XLSX export (POST /api/export/xlsx, openpyxl pinned in requirements.txt: DOCKER IMAGE MUST BE REBUILT); 12 B.18 columns, quotePrefix formula safety. Human-checked in desktop Excel by the user 2026-11-22: all good.
- BL-41 pipeline product name opens its timeline; BL-42 return to findings after edit save/cancel.
- BL-43 interactive HTML export: category filter chips with counts + severity sort.
- Follow-up fix 2026-11-22 (branch fix/bl-37-39-known-gaps): BL-37 aggregate-VULN unmatched warning; BL-39 new-findings tracked by object identity (new-findings.js) instead of slice(beforeCount); BL-42 browser test flake fixed (test artifact: Playwright click scrolled the list). BL-31 residual gap deliberately ignored by user.
- Tests: 829 passed. Cache-busters: main.js v=257, builder.css v=203.
- BL-13/14/18 remain deferred (open questions in .plan/backlog.md); BL-15 removed.

## Next session — where to resume (written 2026-11-08)

- State: BL-23 merged to main 2026-11-08 (merge 3562db6, status commit a168673, pushed). Follow-up branch fix/bl-23-followups merged to main locally 2026-11-09 (merge 6d8e994, NOT pushed). Tests: 346 passed (excluding tests/test_ssc_query.py). Tier 3 is 4/5.
- User personally verified BL-23 checks 1-3: real Wiz import with product memory, live Gemini call, and a PDF page with an acknowledged finding.
- Still unverified: the Postgres migration (Alembic b23a0c5d7e11). The user's local DB `alembic upgrade head` status is unknown; do not touch their DB, ask them to run it.
- Next: BL-14 (webhooks), which starts Tier 4. Tier 3 is 5/5. User must back up instance/app.db (+wal/shm) and run `alembic upgrade head` for c24b7e9f1a30.
- Local `instance/app.db` was migrated to alembic 48749912a976 as of 2026-11-04 (BL-23 revision b23a0c5d7e11 not confirmed); backup: `instance/backups/pre-bl12-20261101-232213/` (app.db + -wal + -shm). Cloud deploy steps live only in `PRODUCTION_DEPLOY.md` — not tracked as roadmap tasks (still in local dev).
- Still genuinely open (older): DES-H-1 (table-row splitting; the specified selectors are inert in the PDF DOM) and the deliberately deferred PDF items PDF-D-01..04 in `.plan/improvements-and-fixes-roadmap.md` Phase 9.
- Unscheduled backlog (do not start without scheduling): BL-31 (pipeline findings lack `_sourceSubscription`), BL-33 (check app.pid / app.log leftovers), BL-35, BL-36, BL-37, BL-39..BL-43 (user priorities added 2026-11-09; BL-32, BL-34, BL-38 done).
- Decided 2026-11-04: CLAUDE.md, CONTEXT.md and docs/ stay local-only (ignored by `.gitignore` `*.md`) — do not upload them to git. Closed.
- Known, left as-is: browser bulk import turns `deleted` memory entries into exceptions (pre-existing); 3 inline-handler CSP console errors on page load (findings.js ~1349, pre-existing); `export-sanitize.js` / `regression-utils.js` load without a `?v=`.
- Environment notes: the user's own app runs inside WSL on port 8080 (never kill it; ask them to restart it after backend changes). Use `PORT=8765` for test servers. Playwright needs `channel="msedge"` (bundled Chromium is not installed). Test product for manual checks: `test` (v1.0 published).

BL-32 + BL-34 (quick fixes, 2026-11-09): ✅ merged to main and pushed (95585e7). BL-32: `temporary` flag in GET /api/exceptions + purple "זמני" chip in exceptions.js (he/en). BL-34: pdf_service card splitter keeps `id` on first chunk; heading id typo `detailed-state.findings` → `detailed-findings` (findings.js). Cache-busters builder.css v=195, main.js v=212. 433 tests passed. NOT done (need decisions/visual checks): BL-31, BL-33, BL-35, BL-36, BL-37. BL-34 needs `qa` PDF geometry check.

BL-38 (Wiz vuln query filters): ✅ merged to main and pushed — branch feature/bl-38-vuln-filters, 2026-11-10. User decision: no UI buttons; the browser Wiz import (single query + bulk-fetch routes in wiz.py) ALWAYS adds hasExploit + hasFix + validatedInRuntime to vulnerabilityFindings (severity High+Critical already default). Not applied to endOfLifeFindings or the scheduled pipeline. Constant VULN_ACTIONABLE_FILTERS in wiz_service.py. Field names verified against the live Wiz schema (introspection) — see the follow-up notes below for the final cache-buster (main.js v=219).

BL-38 follow-up (resource cap, 2026-11-10, merged with BL-38): imported findings with >5 resources keep 5 + "ועוד N..." in the Entity/Resource/Principal/Affected Resources technical line (new static/js/src/resource-cap.js; both import paths; merge-into-existing uses `_resources`; legacy 10-cap removed). main.js v=213. Wiz `Reference:` technical line added when capped (new wiz-reference.js; vuln/EOL need the picked subscription's externalId; config/host-config use rule id; issues use title search; other types get no link). Portal URL shapes copied from the user's own Reference links, NOT opened/verified. Wiz API filter names hasExploit/hasFix/validatedInRuntime verified live by introspection 2026-11-10 (Boolean). main.js v=216. CSPM link now byte-identical to a portal link supplied by the user (percent-encoded Rison, no closing quotes). 446+ tests passed.

Exclude-rule field `path` (2026-11-10, merged with BL-38): new רשימת סינון field "נתיב (Path)" — matches an item's path (secret `path`, host-config `filePath`, malware `fileDetails.path`) with startsWith/contains/regex, applied at item level in the 3 browser filter points (display, single import, bulk import) before consolidation, so matching paths drop out of "Affected Paths" and a finding with no remaining paths is not created. Backend allowlist `_VALID_FIELDS` + `getWiziItemPaths()` in exclude_rules.js. Not applied to the server-side pipeline (BL-37). main.js v=219. 452 tests passed. Verified in browser: rule can be added and shows with the "נתיב" label.

Exclude rules seeded 2026-11-09: 29 startsWith title rules added to the Windows instance/app.db via scripts/seed_exclude_rules.py (backup instance/backups/pre-exclude-seed-*); the WSL app's own DB needs the script run separately (user did it).
Note: browser tests against a temp DB must use a Windows path (cygpath -m "$TEMP"), not git-bash /tmp.

Exclude-rule field `title_resource` (2026-11-10, merged to main and pushed): new רשימת סינון option "כותרת + משאב" — item excluded only if title pattern AND resource-name pattern both match (same operator for both). Pattern stored as JSON in the existing column (no migration), backend `_pattern_error()` validation, second input in the add form, table shows both patterns. Runs on raw items before consolidation/aggregation (same 3 filter points). main.js v=220. 456 tests passed; add-form verified in browser. Not applied to pipeline scans (BL-37).

"Add filter rule" shortcut (2026-11-10, merged to main and pushed): finding footer "עוד" menu button ➕ כלל סינון opens a pre-filled dialog (new rule-dialog.js) to create a title / category / path / title+resource exclude rule; applies to future imports only. Cache-busters builder.css v=196, main.js v=221. Verified in browser (dialog, prefill, rule saved); 456 tests.

Exclude-rule path option changed to "כותרת + נתיב" (field `title_path`, 2026-11-10, merged to main and pushed): title pattern AND any path pattern must match; JSON in the pattern column, no migration; legacy plain `path` rules still match but are no longer offered; the finding-footer dialog and the rules form use it. main.js v=222. 461 tests passed; both forms verified in browser.

Add-filter-rule follow-up question (2026-11-10, merged to main and pushed): after creating a rule from the finding footer dialog, a confirm asks whether to delete the current finding too (`removeFinding(finding, remember)` extracted in findings.js; yes = no product-memory 'deleted' entry). main.js v=223. 461 tests; both answers verified in browser.

Duplicate exclude-rule check (2026-11-10, merged to main and pushed): server rejects case-insensitive duplicates (409, includes disabled rules; also on PUT); form + finding shortcut warn, or offer to enable a disabled identical rule. main.js v=224. Verified in browser; new real-route tests in tests/test_exclude_rules.py.

EAPM bulk severity (2026-11-11, merged to main and pushed): build_bulk_filter now sends severity {equals:[CRITICAL,HIGH]} for excessiveAccessFindings (it used to send no severity, i.e. everything; the old comment that Wiz rejects severity was wrong — it needs the wrapped form). Verified against the live Wiz API. Shared by bulk import and the scheduled pipeline, so pipeline EAPM scans narrow too. Backend only, no cache-buster change.

Docker build SSL fix (2026-11-11, merged to main and pushed): cause = Netskope TLS inspection (pypi.org chain ends in caadmin.netskope.com root) not trusted inside Docker Desktop build containers. Fix: Dockerfile trusts optional ./certs/*.crt in both stages (update-ca-certificates + PIP_CERT / SSL_CERT_FILE / REQUESTS_CA_BUNDLE / NODE_EXTRA_CA_CERTS); certs/.gitkeep tracked, certs/*.crt git-ignored; local certs/netskope-ca.crt exported from the Windows store (root + intermediate). Verified: full docker build exits 0 and https works at runtime. PRODUCTION_DEPLOY.md updated.

EOLM Reference link (2026-11-11, merged to main and pushed): the aggregated EOLM finding always gets `Reference: <Wiz EOL view filtered by subscription externalId(s)>` in its technical details (single + bulk import). wiz-reference.js now accepts subscriptionExternalIds[]. Link shape = user's existing manual EOL links (not opened in Wiz). main.js v=225. Tests pass; page loads without errors.

EOLM bulk severity (2026-11-11, merged to main and pushed): build_bulk_filter sends severity [CRITICAL,HIGH] for endOfLifeFindings (was MEDIUM+HIGH+CRITICAL). Shared with the pipeline. Backend only, no cache-buster change.

Reference-last (2026-11-11/12, merged to main and pushed): the `Reference:` line is always the last technical-details line (moveReferenceToEnd in resource-cap.js, applied on cap/merge/import). main.js v=226. Tests pass.

EAPM templates (2026-11-12, merged to main and pushed): two built-in add-finding templates (GCP service account, GCP group) added to findingTemplates in findings.js, based on the published Flow report (read-only from instance/app.db, snapshot 27; DB untouched). main.js v=227. Verified in browser (dropdown + fill).

EAPM smart templates (2026-11-12, merged to main and pushed): replaced the two static EAPM templates with three data-driven ones (GCP SA, GCP group, AWS role) via new static/js/src/template-fill.js; user decisions: keep the finding's severity, replace all original recs, variants = SA + group + AWS role. Verified on 68 real findings (read-only) and in browser edit mode (id, severity, technical/Reference kept). main.js v=229. 8 new tests in tests/test_template_fill.py.

EAPM smart templates: GCP user variant added (2026-11-12, merged to main and pushed) — both real user findings fill fully. main.js v=230.

EAPM template recs wording changed (2026-11-12, merged to main and pushed): SA and user templates now open with the user's three Hebrew lines (GCP_ROLE_REVIEW_RECS) instead of the three old lines. main.js v=231. Tests updated.

Edit exclude rule (2026-11-12, merged to main and pushed): ערוך button per rule in the רשימת סינון table reusing the add form (PUT), duplicate-safe, handles pair rules and legacy path. main.js v=232, builder.css v=197. Verified in browser; PUT test added.

SECR smart templates (2026-11-12): ✅ merged 2026-11-17 with the branch above (browser-verified by QA) — Git credentials + exposed-secret templates (private key, cloud key, GCP refresh token, API token) in new secret-fill.js, modelled on the latest saved reports (read-only DB). VPC NACL and Shielded VM skipped (already filter rules).

Template spell guard (2026-11-12): tests/test_template_spelling.py renders every EAPM + SECR template and checks a misspelling list plus Hebrew writing patterns; fixed "קובץים" (private key rec) and "ו-הרשאה אחת" (EAPM). main.js v=234. Part of the SECR templates task, still awaiting merge approval.

Private Key template recs replaced with the user's two Hebrew lines (2026-11-12, uncommitted, same task). main.js v=235.

Import popup now offers smart templates instead of the AI improver (2026-11-15, uncommitted, same task): offerSmartTemplates + apply-templates.js; AI improver stays on the findings page. main.js v=236. Awaiting browser QA.

VPC firewall MULTIPLE template (2026-11-15, uncommitted): aggregated "VPC firewall rules should restrict MULTIPLE accesses" finding now gets fixed Hebrew impact + two recs (description unchanged) in wizi.js. main.js v=238. Not browser-verified.

VPC MULTIPLE template reworked as a smart template (2026-11-15, uncommitted): new vpc-fill.js, dropdown entry is smart, planTemplates applies it on "yes" in the import popup (title + description kept); earlier wizi.js aggregation edit reverted. main.js v=240. Tests added, not browser-verified.


Smart templates for CSPM / HSPM / EOLM (2026-11-17): ✅ merged to main (local, not pushed) — branch feature/smart-templates-secr-config, includes SECR templates, VPC MULTIPLE template and the import popup offering smart templates. 12 templates in config-fill.js; browser QA passed with notes (placeholders in command examples are intentional, user decision). main.js v=243.

Smart templates v4 for govextra v2.0 draft (2026-11-24): ✅ merged to main 2026-11-30 (user: "push and merge the v4") — branch feature/smart-templates-v4 (off main, nothing committed; implemented + tested by Developer, QA pending; main.js v=258; govextra v2.0 draft 37/37 covered by planTemplates). Spec: `.plan/smart-templates-draft-text.md` (v4 section). Scope: 6 new smart templates (CSPM-001..004, VULN-001, EAPM DELETE_PRINCIPAL service accounts), Wiz reference links where Wiz is mentioned, built-in import exclusion of UNUSED (DELETE_PRINCIPAL) Google default service accounts, cleaner `Principal:` / `Project:` technical lines for service accounts. Namespace exclusion = one filter-page rule the user adds (no code). Review round 3 (2026-11-25, QA in progress, main.js v=260): link-free description/impact/recs with URLs only as technical `Reference:` lines (technicalAdd + mergeTechnicalLines), gcp-user policy bullet, VULN-001 short image names, report technical list never hides Reference lines and the 'full details' notes carry the URL, clickable URLs in the detail pane and report (new linkify.js, report-technical.js). Follow-ups 2026-11-25: advisory-link host anchored to wiz.io/*.wiz.io; CSPM-001 drops "לפי Wiz," when there is no advisory link; server pipeline scan writes the same clean `Principal:`/`Project:` lines as the browser import (parity-tested). QA small fixes 2026-11-25 (main.js v=262): linkify.js made linear (5000 URLs ~30 ms, was 3-9 s; one URL + 20000 ")" ~3 ms, was 3.5 s; output identical, fuzz-checked vs old); a capped re-import (resource-cap.js applyReference) now replaces only the previous Wiz portal Reference line and keeps template Reference lines (advisory, blog), one shared `isWizPortalUrl` in report-technical.js; import-popup text no longer says the technical details stay untouched (EN key changed in lockstep). Review round 4 (2026-11-25, main.js v=265): the single-query import of an aggregated VULN / EOL finding now offers the smart-template popup (its early-return branches discarded the new findings); an aggregated VULN finding ALWAYS carries the Wiz `Reference:` line (any resource count, single + bulk import; `_wizRefAlways` marker consumed by resource-cap.js); the cloudAccount id of that link is the picked subscription's, else resolved from the loaded subscription list by the finding's subscription NAMES (no id found -> no link, nothing invented). Server pipeline scan still writes no Reference on its aggregated VULN-001 (open, needs a Python URL builder; reported). Round 4 addendum (2026-11-26, main.js v=266): a CONSOLIDATED SECR finding (more than one imported secret instance, single + bulk import) always carries ONE `Reference:` line = the Wiz secret-findings view filtered to rule name (lower-cased) + cloud account + resource ids (built from `item.resource.id` when a node carries it, else the resourceId filter is left out; also left out above 40 ids), last line, extended in place on a re-import merge (`mergeSecretReference` in resource-cap.js); single-resource SECR and fallback-title ('Secret Finding <id>') findings get none. OPEN: `SECRET_INSTANCES_QUERY` does not request `resource { id }` (field not confirmable offline), so until that is verified against Wiz the live link has no resourceId filter; pipeline scan has no Reference for SECR either. Round 4 addendum 2 (2026-11-26, main.js v=267): gcp-user REPLACE_POLICY description now closes with the group sentence ("אין להקצות הרשאות למשתמש...", Option A) instead of the custom-role sentence, via a user-only gcpUserRemediation(); gcp-sa / gcp-group / aws-role unchanged; replay: 3 of 295 EAPM findings differ. Round 5 (2026-11-26, main.js v=268): SECR link name is the raw finding title in its ORIGINAL case (no lower-casing); `SECRET_INSTANCES_QUERY` now requests `resource { id }` and `cloudAccount { name externalId }`, the VULN fragments request `subscriptionExternalId` (Wiz schema introspection done read-only by the user's side); the Reference account ids are resolved per subscription name from the imported items first, then the subscription list by name, then the autocomplete pick only when it names that very subscription (stale pick can no longer attach; preset load clears the pick); the server pipeline scan now writes the same `Reference:` line (new backend/services/wiz_reference.py, byte-identical to wiz-reference.js, parity-tested in Node) on the aggregated VULN-001, every EOLM finding and a consolidated SECR finding, and caps the VULN-001 resource list like the browser. Round 6 (2026-11-26, main.js v=270): the 'full details' notes carry no URL and point to the Reference line; a long (>300 chars) Reference li gets class long-ref (break-inside:auto) in the report print CSS; duplicate-URL sweep over 9 categories; bulk import sends the picked subscription ids only when the picked name equals the typed name (stale-pick guard); five more VulnerableAsset fragments in VULN_FINDINGS_QUERY (Repository, CIWorkflow, CIJob, Device, Artifact; rests on the round-5 introspection, not re-verified live); lone-surrogate parity between wiz-reference.js and wiz_reference.py and _reference_line can never abort a scan. The card-splitter change in pdf_service.py (approved and applied in round 7, see below). Round 7 (2026-11-29, main.js v=271, QA pending): named clickable links (linkify.js: bare URL shown as a short name, href + title keep the full URL, userinfo stripped from the title; stored text and exports unchanged; long-ref class removed; pointer note nowrap), single-query stale-pick guard in fetchWiziIssues (same rule as the bulk import), replay tests make their own temp copy of instance/app.db (tests/db_copy.py, fixture replay_db_copy; CSPM_DB_COPY still wins). Round 7 Developer B: VulnerableAsset schema verified live by read-only introspection (all 16 union members, the 5 round-6 fragments valid; fixture tests/fixtures/vulnerable_asset_schema.json + tests/test_vuln_asset_fragments.py; subscriptionExternalId may be empty for non-cloud types); card-splitter packer change in pdf_service.py APPLIED (oversized element no longer strands the header on a short page; A/B real render 33 -> 31 pages, normal cards identical, no text lost; QA pending). Round-7 follow-up (main.js v=272): linkify.js hardening, no userinfo in any href and ambiguous URLs (host chars dropped, backslash after the host, control chars) get only the generic label "קישור" / "link".

Pod namespace in technical details + exclude field "כותרת + Namespace" (`title_namespace`) (2026-11-25): ✅ merged to main 2026-11-30 together with v4 (implemented + tested by Developer, QA pending; main.js v=259; new files pod-namespace.js, tests/test_pod_namespace.py, tests/test_title_namespace_browser.py) — on branch feature/smart-templates-v4 (uncommitted, same dirty tree as the awaiting-merge v4 work). Verified live (read-only): a POD config finding's `resource.providerId` is `.../pod/<namespace>/<pod>` (3000 findings across 23 rules, EKS + GKE, 100% parsed; pod name always equals resource.name). Plan: add `Namespace:` technical line (title unchanged) on both import paths + server pipeline scan, new exclude field `title_namespace` (pair rule, JSON in existing `pattern` column, no migration; `exclude_rules.field` is String(20)).

Smart templates v4 (2026-11-29): PDF and system checked OK by the user; branch feature/smart-templates-v4 pushed to origin on the user's explicit "push" (merged to main 2026-11-30). Git history of the public fork was rewritten on 2026-11-30 to remove the organisation email domain, real-data names and work author addresses (all branches force-pushed; commit author is yohanan200@gmail.com). 7 commits, includes the separate pod-namespace exclusion work from another session. Open follow-ups from the QA rounds and the wording review are in .plan/backlog.md as BL-44..BL-56 (unscheduled).

## UI Upgrade ("New-Gen UI") — plan in `.plan/ui-upgrade.md` (approved 2026-11-29)
- Phase 0 (safety, git tag, spike): ✅ done 2026-12-01 (user-authorised): React spike GO, DB backup `instance/backups/pre-ui-upgrade-20261201-103525/`, local tag `pre-ui-upgrade` on main (326d04a), backend fixes B1 (Wiz SSC dropdown value) + B2 (`GET /api/templates/active`) committed on feature/ui-upgrade.
- Phase 1 (design direction + foundations/kit): ✅ done and user-approved (direction Report Studio + Calm + Command ideas; themes Light/Soft/Dark; kit, tokens, i18n).
- Phase 2 (hi-fi mocks of 23 screens): ✅ done and user-approved ("looks great"), plus the 2026-12-02 mock-correction pass from the parity audit (decisions in `.plan/ui-upgrade/decisions-2026-12-01.md`).
- Phase 3 (read-mostly screens wired to the real API): ✅ done 2026-12-02 and user-approved after review ("all looks wonderful"). Committed LOCALLY on feature/ui-upgrade (bcc4732, ee175c8), NOT merged to main, NEVER pushed. Run it with `cd frontend && npm run dev:live`.
- UI-FINDINGS-EXPAND (user request 2026-12-02, plan `.plan/ui-upgrade/findings-expand.md`): ✅ done 2026-12-02, committed locally on feature/ui-upgrade (rollback tag `pre-findings-expand`). Two modes chosen from the detail-pane expand menu or the thin bar (Details only / List and details); both hide the step header, filters toolbar, active-filter chips, the step strip and the demo chip and use the freed height (card 639 -> ~740 px at 1440x900); `F` toggles (re-enters the last mode), `Esc` restores (not under a dialog/menu/while typing); hidden filters show a clickable indicator; choice + last mode remembered (`cspm2_findings_expand`, `cspm2_findings_expand_last`). Checks: typecheck, lint, 70 test files / 1425+13 tests, real-browser pass in Edge (he+en x 1440x900/1280x720, `node scripts/check-findings-expand.mjs`). Blanket OK from the user 2026-12-02 for `app.py` serving `/app/`, the Docker Node stage and doc updates provided every step has a rollback point (commit / tag / DB backup); push still only on explicit 'push'.
- Phase 4 (Governance + Admin + Library live: filter rules, memory manager, users, templates, backup/restore): 🔍 awaiting the user's review (done 2026-12-02, committed locally on feature/ui-upgrade: data layer 65838a0, screens e57211a; rollback tags `pre-phase4`, `pre-phase4-screens`). Live now: filter rules (CRUD, bulk, duplicates, field errors), cross-product Memory (per-product reads, throttled removal), Users, Templates, Backup/Restore, Library (list/download/delete/upload; Load honest 'not connected yet'). Checks: typecheck, lint, 79 files / 1684 tests; real-browser pass in Edge against a TEMP copy of the DB (`node frontend/scripts/check-phase4-live.mjs`): 6 pages x he/en load real data, no demo chip, no overflow, no console errors, real backup ZIP download and a real filter rule created; the real instance/app.db hash unchanged. Backend gaps logged as BL-63..BL-66. Open for the user: persistent 'restore finished' notice outside the admin gate (restore can demote/remove your own admin), Memory titles capitalisation (memoryTitle), Library Load confirm wording. Phases 5-9 ⏳ pending. Still needing the user's OK: `app.py` serving `/app/`, the Docker Node stage, CLAUDE.md/PRODUCTION_DEPLOY.md updates.
- The live app was modified only by the two Phase 0 fixes (commit e5fa354: `index.html` Wiz SSC option value + `main.js?v=273`, `static/js/src/findings.js` + `backend/routes/auth.py` for `GET /api/templates/active`); everything else of the UI upgrade lives in `frontend/` and `.plan/`. The PDF generator is untouched.

- UI review round 1 (2026-11-30, user notes): (1) Findings toolbar made quieter, (2) real navigation (section tabs, links, palette, 3-click crawl test), (3) distinct hover/selected/group-header/dimmed row states, (5) themes renamed Light/Soft/Dark with Soft redesigned: 🔄 in progress via 3 agents. (4) Memory source version: user decided BACKLOG ONLY, see BL-57 in `.plan/backlog.md` (needs a DB migration; not in this session, mock must not show it).
- UI review rounds 1-2 (2026-11-30) DONE, lead-verified (typecheck, lint, 768 tests, build green): Findings toolbar quieter (6 controls, severity bar as quick filter); real navigation (all 23 screens within 3 clicks, `.plan/ui-upgrade/navigation-map.md`); Light/Soft/Dark themes (old studio/calm/command ids aliased in prefs.ts) with distinct hover/selected/group/dimmed row states; Details centred; memory bulk remove acts on the selection, status filter + stale clean-up banner; report steps = slim tab strip + sticky Back/Next bar + step menu in breadcrumb (Alt+1..4), one `wide` content width for the four steps. Open: stale dev servers on ports 5177 and 5186 that Windows will not let the agents kill (user to end the node processes); step menu uses radio items not links (kit DropdownMenu has no link items); Findings parity.md still describes the old controls; docs/architecture.md and frontend README not yet updated for the new nav/stepper. Memory source version = BL-57 backlog only.
- UI review round 3 (2026-12-01) DONE, lead-verified (typecheck, lint, 811 tests, build green): Current report flow unified per user feedback ("steps don't feel like one flow"): shared StepHeader (eyebrow Step n of 4, one h1, goal, actions), persistent Report card rail (320px/56px strip, same place on all steps; open on Details/Review/Export, collapsed on Findings), one readiness model feeding strip/Back-Next/Overview/rail/Export, live continuity via reportStore (exclude a finding: score 55->51 everywhere), one wide container. Design note `.plan/ui-upgrade/report-flow.md`. Open decisions in that note (rail step-section below the fold at 900px, weighted vs open-item counts, Findings goal line hidden <1088px). Dev servers still running that the agents could not stop: ports 5177, 5186, 5187 (user to end the node processes). Findings parity.md and docs/architecture.md still need a refresh.
- UI upgrade HANDOFF written 2026-12-01: see `.plan/ui-upgrade/HANDOFF.md` (state, decisions, open items, next steps, ready-to-paste prompt). User confirmed the scroll fix works and chose to continue in a NEW session. Everything is uncommitted on main (needs the user's OK for a `feature/ui-upgrade` branch).
- 2026-12-01: UI work committed LOCALLY on `feature/ui-upgrade` (51bfd94, 524 files, no screenshots), never pushed by user decision (push only if the new UI will serve production, and only on explicit "push"). `main` untouched.
- 2026-12-01 Phase 0 DONE (user-authorised): DB backed up (app.db + -wal + -shm, byte-identical, integrity_check ok) to `instance/backups/pre-ui-upgrade-20261201-103525/`; local tag `pre-ui-upgrade` on main (326d04a), not pushed; B1 (Wiz dropdown option value now `softwareSupplyChainFindings`, index.html, main.js?v=273) and B2 (new read-only `GET /api/templates/active`, role viewer; Findings dropdown now uses it so editors see org templates; tests/test_templates_active_endpoint.py) committed on feature/ui-upgrade. Affected tests green (note: this machine's `%TEMP%\pytest-of-MaorY` is access-denied, pass `--basetemp=<new dir>`). Next: parity audit, then Phase 3.
- 2026-12-01 Parity audit DONE (5 read-only agents, 411 legacy capabilities: 139 covered, 164 covered differently, 9 dropped, 86 missing, 13 claimed-but-absent). Master decision list: `.plan/ui-upgrade/parity-master.md` (12 themes, 8 decisions owed by the user); per-area detail `.plan/ui-upgrade/parity-audit/A..E-*.md`. Next: user answers the decisions, then a FIX-MOCK correction pass in `frontend/`, then the Phase 3 wiring spec.
- 2026-12-01 Parity decisions answered by the user (brand stays Wizi; PDF generator untouched/revertable; timezone fixed Asia/Jerusalem; rest as recommended): `.plan/ui-upgrade/decisions-2026-12-01.md`. 🔄 in progress: mock-correction pass in `frontend/` (foundation wave, then 4 parallel area agents, then lead verification), then `.plan/ui-upgrade/phase3-wiring-spec.md`. Live app untouched.
- 2026-12-02 Mock-correction pass DONE (foundation + 4 area agents, lead-verified): typecheck, lint, build clean; 47 test files / 1090 tests green; real-browser sweep (Edge) 23 screens x he/en: 0 document-overflow, 0 console/page errors, RTL/LTR correct, title contains Wizi. Decisions applied from `.plan/ui-upgrade/decisions-2026-12-01.md`; Phase 3 wiring spec written (`.plan/ui-upgrade/phase3-wiring-spec.md`); deferred backend wishes = BL-58..BL-62. PDF generator and legacy app untouched. Known leftovers: profile-menu AI picker lives in the top bar and brand link to Overview (kit/layout edits were denied to an agent; additive `ProfileMenu.extraGroups`, `Sidebar brand.to`); add-rule-from-finding dialog details (B17) and dedupe/aggregation outcomes (B12) deferred to Phase 3; delete does not renumber ids (cross-referenced). Phase 3 (wiring) is next, awaiting the user's go.
- 2026-12-02 Phase 3 (wire read-mostly screens to the real API) 🔄 in progress: user said continue. Scope for now = `frontend/` only (API client, TanStack Query, session, Overview, Exceptions, Products, Audit log) against the Flask test port 8765 via the Vite proxy; `app.py` serving `/app/` and the Docker Node stage are NOT done (need the user's OK first).
- 2026-12-02 Phase 3 (read-mostly screens wired to the real API) DONE locally, lead-verified: Overview (+BL-27 overdue toast/badge/bell), scans (start, poll, draft_exists/501/429, close in background), Products registry/versions/compare/memory/settings, Exceptions, Audit log (server filters, paging, CSV paging). Foundation = typed API client, session, data modes, live routes, anonymised recorded fixtures (`scripts/record-api-fixtures.py` + `fixture_anonymiser.py`). Checks: typecheck, lint, build clean; 68 test files / 1410 tests; real-browser pass in Edge against a TEMP copy of the DB served by the real Flask app (port 8765): 9 live pages x he/en load real data, 0 console errors/overflow; real write flow (create product, duplicate-name 409 under the field, edit owner, delete) verified against the backend; real instance/app.db byte-identical to the Dec-1 backup. NOT done (need the user's OK): `app.py` serving `/app/`, Docker Node stage, CLAUDE.md/PRODUCTION_DEPLOY.md updates. Known gaps: live Save-version refused until the report workspace registers a snapshot (Phase 5); load-into-report and version PDF show a 'not connected yet' note; Overview hero/severity KPIs/charts/activity hidden in live (no API source); scan history only for scans started in the current tab; the 404 product page still requests versions once.
- 2026-12-02 User report after Phase 3: (a) all live pages showed 502, (b) shown as viewer. Cause: no backend on 8765 behind the Vite proxy (502), so GET /api/me failed and the layout fell back to a viewer look (role ?? 'viewer'); with login off /api/me correctly yields admin. Fixed: `npm run dev:live` (one command: temp copy of the DB + Flask 8765 + Vite 5173, Ctrl+C cleans up), `API_TARGET` override for the dev proxy, a 'server is not reachable' banner with Retry, no made-up role label while the session is unknown; test + README. Verified (69 files / 1412 tests, build/lint/typecheck clean; launcher tested end to end incl. hard kill).
- 2026-12-02 Serving + Docker (user OK, rollback = `git revert` of this commit or tag `pre-phase4`): `app.py` `serve_spa` serves `frontend/dist` at `/app/` (+ `tests/test_spa_serving.py`, 14 tests), Dockerfile gets a `frontend-builder` Node 22 stage (certs handled like the Python stages) and copies `/frontend/dist` into the image, `.dockerignore` excludes host `frontend/dist` + `node_modules`. FOUND by a clean-room `npm ci && npm run build`: it failed (`process`/`node:fs` types in test files; the dev tree only worked because the repo-root node_modules leaked @types/node) -> `"node"` added to `frontend/tsconfig.app.json` types; clean build now OK (2.3 MB). The Docker engine was not running here, so the image itself was NOT built: first `docker build` must be done by the user (stage tested equivalently outside Docker). Docs updated (CLAUDE.md, docs/architecture.md, docs/INDEX.md, PRODUCTION_DEPLOY.md). Login still redirects to `/` (legacy) - cutover item.
- 2026-12-03 user round: (a) Products registry = sortable responsive table by default, (b) 'View as' limited to own+weaker roles (live: sessionStorage, display only), (c) BL-63..66 done (error codes, audit of user/template writes, last-admin guard, restore keeps the signed-in admin, `output_retention_days` in health, template length checks): commits 05571d8, 7f4fcd5. (d) Phase 5 (report workspace live) 🔄 in progress: plan `.plan/ui-upgrade/phase5-plan.md`, baseline tag `ui-p5-baseline`; order Foundation -> packages A-F in parallel -> integration. Decisions D1-D5 adopted from the plan (notes local-only, no auto-renumber + explicit Renumber action, risk auto -> computed label, optional product picker, viewers read-only) and to be reported to the user for review.
- 2026-12-03 Phase 5 (report workspace core live) 🔍 awaiting the user's review. Done and committed locally on feature/ui-upgrade: foundation e1d64b7 (tag `ui-p5-foundation`), packages A-F dee1f1c (tag `ui-p5-packages`), integration commit (tag `ui-p5-done`); baseline `ui-p5-baseline`. Live now: Details (meta round trip, defaults, new report with backup, SaveStatus, restore/conflict/quota notices, product picker), Findings (store-backed editing, legacy id rules, clone-duplicate, notes local-only, image evidence, explicit Renumber, form draft), product memory side effects (planner + throttled runner + persisted pending queue + temporary rollback + undo), AI (health gating, per-field improve, remediation enrichment with confirm/backoff/throttle), templates (generic + smart via the `@legacy` alias + org) and duplicates (confirmation for large products, stale pairs), save-as-draft then confirmed publish, load version / Library state / JSON file with a replace guard. Checks: typecheck, lint, build, 121 files / 2678 tests; clean-room build with `@legacy` OK (Dockerfile COPYs static/js/src); real-browser run `node frontend/scripts/check-phase5-live.mjs` (needs `npm run build`; Flask serves /app/ from a TEMP copy of the DB, port 8767): blank first render, Details edit + reload + legacy-shaped autosave, the LEGACY app on `/` restores the new UI's autosave, exclude -> memory entry with its reason + audit log grows, draft saved (no formDraft/notes/uid stored) then published in the confirmed second step, load back over an edited report asks first, axe 0 serious/critical on the 4 steps in en and he, rtl, no console errors; real instance/app.db hash unchanged. Decisions D1-D5 adopted (see phase5-plan.md). Known/left: pending memory queue lives in the sidecar (a legacy-app write between drops it); the form-save memory path (A81) was wired late and is covered only by existing suites + manual; Review AI buttons and PDF-of-a-version stay 'not connected' (Phase 7); stale-memory strip empty until Phase 6; Export copy still says CLEANUP_DAYS (30 by default). Next: Phase 6 (Wiz import).
- 2026-12-03 Phase 6 (Wiz import live) 🔍 awaiting the user's review. Committed locally on feature/ui-upgrade, tags `ui-p6-baseline` -> `ui-p6-foundation` -> `ui-p6-pkg-p1a` (extract/exclude rules/classify/runImport) -> `ui-p6-pkg-p1b` (11 builders + merge, golden-tested vs real legacy code, 334 cases) -> `ui-p6-pkg-s1` (live ctx, connection, scope, query + presets, by-id, ignore) -> `ui-p6-pkg-s2a` (bulk runner, real import flow, memory, templates, start-fresh + undo, opt-in enrichment, auto-fill; route live) -> `ui-p6-pkg-s2b` / `ui-p6-done` (fake Wiz server + `node frontend/scripts/check-phase6-live.mjs`: 275 checks, he+en, axe, keyboard-only; docs). Plan + shipped notes: `.plan/ui-upgrade/phase6-plan.md`. Decisions D1-D6 adopted pending review. NOT verified: the real Wiz connection (no test can reach real Wiz); `dev:live` strips WIZI_* on purpose so the page shows 'Wiz not configured' there. Known: re-importing a bulk selection in a new session re-adds VULN/malware aggregates (legacy limitation); a reload on an EMPTY report forgets the chosen product. Backend, app.py, static, index.html, PDF untouched.
- 2026-12-03 user request (small, in-scope of the new UI, interleaved with Phase 6): Findings table column settings 🔍 awaiting the user's review (done 2026-12-03, uncommitted, separate from the Phase 6 Foundation files): (a) settings icon at the inline end of the table header opens a check list of columns (title locked, Reset), with up/down arrows for keyboard reordering; (b) column headers are draggable (kit `DataTable` gets `onColumnReorder` + `headerAction`); order and hidden set persisted in `cspm2_findings_col_order` / `cspm2_findings_hidden_cols` (the View menu's Columns items share the same hidden set). Files: `kit/data/DataTable.tsx`, `screens/report/_parts/{columnPrefs.ts,ColumnSettings.tsx,FindingsList.tsx,FindingsWorkspace.tsx}`, `i18n/screens-report-core.*.json`, tests `columnPrefs.test.ts` + `findings.columns.test.tsx`, real-browser check `node frontend/scripts/check-findings-columns.mjs` (Edge, he + en: real drag, popover, reload persistence, reset, sort still works, no overflow/console errors). Checks: typecheck, lint, 14 new + 184 related tests green. Also logged BL-67 (wider page content area, ~50% smaller outer margins) in `.plan/backlog.md`: unscheduled, the user will revisit after the whole UI upgrade ends.
- 2026-12-06 User reviewed and approved Phases 4, 5 and 6 ("checked all and all good"): Governance/Admin/Library live, report workspace core live, Wiz import live are all ✅ done and user-approved (committed locally on feature/ui-upgrade, not merged to main, never pushed). Phase 6 caveat stands: the real Wiz connection was never exercised by a test.
- 2026-12-06 Phase 7 (Review and Export live) 🔄 in progress: researching the existing review/export screens and the legacy builders to write `.plan/ui-upgrade/phase7-plan.md` (no code before the plan is written). Baseline tag to be set before any code.
- 2026-12-06 Phase 7 plan written: `.plan/ui-upgrade/phase7-plan.md` (baseline tag `ui-p7-baseline`; still 🔄 in progress, NO code yet, waiting for the user's answers on decisions D3, D4, D6, D10). Key finding: `buildReportHtml` was never extracted or golden-tested (HANDOFF said it was); it lives only in `static/js/src/findings.js:2914` and reads the DOM, so Phase 7 must build the oracle (real legacy page capture) and a verbatim TS port first.
- 2026-12-06 User answered the Phase 7 decisions ("do all as we think is the best"): D1-D15 ADOPTED as recommended in `.plan/ui-upgrade/phase7-plan.md` (incl. D3 payload hygiene, D4 version PDF without replacing the working report, D6 regression only in Review + version PDF, D10 keep both risk numbers and label the PDF one). Execution order: F0 foundation (oracle capture || plumbing || Review split), then the verbatim builder port with byte-identity golden, then packages A-F, then integration G. Commits stay local; PDF generator untouched.
- 2026-12-06 Phase 7 build done, committed locally on feature/ui-upgrade: foundation 3932e2e (`ui-p7-foundation`: verbatim builder port byte-identical on 112 oracle outputs + 13 button captures + 10 version-PDF scenarios, plumbing), A+B+C+F 4f9947e (`ui-p7-pkg-abcf`), D f777bf2 (`ui-p7-pkg-d`), E a41a84a (`ui-p7-pkg-e`); report-review/report-export added to LIVE_WIRED. Still 🔄 in progress: real-browser check (`frontend/scripts/check-phase7-live.mjs`) and PDF equivalence (`check-phase7-pdf.py`) running, then the `qa` agent, docs and the user's review. Backlog BL-68..70 logged (PDF quirks, recent exports, backend wishes).
- 2026-12-06 Phase 7 (Review and Export live) 🔍 awaiting the user's review. Committed locally on feature/ui-upgrade (tag `ui-p7-done`; baseline `ui-p7-baseline`); never pushed; PDF generator, backend, static, templates, app.py untouched. Checks: typecheck, lint, build clean; vitest 4293 tests (flaky timing tests under load pass alone); Python fast tier 1257 passed (use `-- --basetemp=<dir>` on this machine); real-browser run `node frontend/scripts/check-phase7-live.mjs` 332 checks (he/en, axe, keyboard, overflow, perf); PDF equivalence `python frontend/scripts/check-phase7-pdf.py` 22 cases equal; `qa` agent PASS WITH NOTES (W1 CSV with only acknowledged findings, W2 tile file names, W3 dead regression switch fixed by the lead; open: W4 size warning covers PDF only, S1 `_`-prefixed finding keys reach ZIP/HTML/XLSX (legacy parity), S2 newline in client name vs file name, S3 degenerate ids normalised on load, S6 viewers cannot Load JSON, two `/mock/governance` links in Findings dialogs). NOT verified: real Gemini, real Wiz, visual PDF look, real 20 MB cap, Docker image (Dockerfile has an uncommitted apt-get ca-certificates change that is not Phase 7's). Page estimate on Export (~8 pages vs real 15) and Library link after server save (Outputs vs Saved states tab) are open copy/UX items.
- 2026-12-06 Phase 7 follow-up (user: "fix all you recommend"), committed locally, tag `ui-p7-done` moved forward: customer-facing ZIP / interactive HTML / XLSX bodies drop every `_`-prefixed finding key (the server never reads them; the JSON config keeps them); a second size warning measures the ZIP body (evidence goes out twice there); viewers may Load JSON; CR/LF in a loaded client name no longer change the file name; Library opens the Saved states tab after a server save (`?tab=states`); the two `/mock/governance` links in the Findings dialogs now use `hrefFor`; version-PDF row shows a "Preparing…" status and disables the menu item while it runs; page estimate recalibrated on the 22 real PDF renders (`lib/report/pageEstimate.ts`, 6 fixed pages + 1.04 per printed finding + 1 for Golden 5; the rail uses the same function); Dockerfile ca-certificates fix committed separately (4828daf; the Docker image itself was still not built here). Left as legacy parity, documented: finding with no id gets an id on load (S3), CSV re-import loses exception state (S4). Checks: typecheck, lint, build clean; vitest 4303 tests (only load-timing flakes, each passes alone); browser subset S3/S7/S8/S11/A11Y/KB/OVERFLOW pass except the known flaky "Enter on Import CSV opens the file chooser" check (flips between en and he, passes on rerun).
- 2026-12-06 User reviewed and approved Phase 7 ("all looks good"; tag `ui-p7-approved`). Phase 8 (Cutover and cleanup) 🔄 in progress: researching the cutover scope to write `.plan/ui-upgrade/phase8-plan.md` first (no deletion before the plan, baseline tag `ui-p8-baseline`). User said: "if you get stuck, think and do what you recommend", so open decisions are adopted as recommended and logged in the plan. Commits stay local; no push.
- 2026-12-06 Phase 8 progress (local commits on feature/ui-upgrade): P8-1 cutover `5bb967b` (`/` -> 302 `/app/` guarded by the build, `/admin` -> `/app/admin/users`); P8-4 dead routes `55c3965` (upload-html, wizi/projects, wizi/bulk-fetch, END_OF_LIFE_QUERY + `tests/test_removed_routes.py`); new `frontend/scripts/check-phase8-cutover.mjs` (port 8776): entry points, legacy-prefs migration, 126-combination screen sweep (21 routes x he/en x 3 themes: axe, overflow, console, no error page), entry budget 500 KB gzip (now 455), no legacy file loaded. vitest 4303 green, typecheck/lint/build clean. NEXT: P8-3/P8-5 legacy deletion done in an isolated git worktree (the user's Docker bind-mounts the working tree live), then docs (P8-6), final run (P8-7). Pure modules + state.js stay in `static/js/src/`; `findings.js`/`export.js` move to frozen oracle snapshots under `frontend/src/test/legacy-oracle/`.
- 2026-12-06 Phase 8 (Cutover and cleanup) 🔍 awaiting the user's sign-off. Committed locally on feature/ui-upgrade (tag `ui-p8-done`; baseline `ui-p8-baseline`; last tree with the old UI `ui-p8-pre-delete`); never pushed, main untouched. Commits: P8-1 cutover 5bb967b (`/` -> `/app/`, `/admin` -> `/app/admin/users`), P8-4 dead routes 55c3965, P8-5 legacy deletion 4a8e1d* in ONE revertable commit (+ deploy doc, + remaining parity oracles frozen as text under `frontend/src/test/legacy-oracle/`). `static/js/src/` keeps only pure modules + state/memory-match; `static/css/auth.css` + favicon stay for the login pages; compose no longer mounts `./index.html` (the user must run `docker compose up --build` once: the UI exists only in the image). Checks on the final tree: typecheck, lint, build clean; vitest 4303 (only load-timing flakes in `shell.test.tsx`, passes alone); Python 1070 passed; `check-phase8-cutover.mjs` all pass (126-combination he/en x 3 themes sweep, legacy prefs, entry 455 KB gzip of 500 budget); `check-phase7-live.mjs` 332 checks pass on the post-deletion tree. NOT verified: Docker image build, real Wiz/Gemini, visual PDF look, real 20 MB cap. Residual risks and the coverage map of the deleted tests: end of `.plan/ui-upgrade/phase8-plan.md`. `ui-upgrade-v1` is tagged only after the user's sign-off.
- 2026-12-07 User's Docker run: bulk import showed one failure on softwareSupplyChainFindings (Wiz 'oops! an internal error', request id c6ab5e37-8bbe-4eba-a5c2-e8c90d6db0d0). Not a Phase 8 regression (SSC query/filter untouched); SSC is NEW in the bulk stage list (old bulk had 11 types without it; G5 added it, fetched tenant-wide and narrowed client-side, decision D3). Fix committed: `fetch_all_findings_paginated` retries the same page up to 3 times with half the page size on Wiz's internal error (`tests/test_wiz_internal_error_retry.py`). NOT verified against real Wiz; needs the user's rebuild/restart and a re-run. Fallback if it persists: take SSC out of the bulk list (`availableInBulk: false`) or cap its page size.
- 2026-12-07 SSC bulk error persisted after the retry (request id 1897013c-...): page size is not the cause. User decision: the bulk import MUST keep all queries incl. supply chain. Committed: bulk-fetch-single answers Wiz GraphQL errors as 502 'Wiz error (<type>): ...' instead of 500; `scripts/probe_ssc.py` (run: docker exec -i cspm-report-builder python - < scripts/probe_ssc.py) bisects the SSC query. Earlier repo probe (tests/test_ssc_query.py) noted the service account may lack SSC module access. Waiting for the user's probe output.
- 2026-12-07 User: SSC in bulk must be limited to the chosen subscription ('bring the filter back'). History check: SSC NEVER had a Wiz-side subscription filter (always empty filter since 100d7c8; dc928c5 only removed severity/status that Wiz rejected); the subscription limit is applied client-side after fetch (D3, `_parts-import/scope.ts`). Probe extended (introspects the filter type, tries subscription-like fields) - waiting for the user's output; if Wiz has such a field, wire it into build_bulk_filter (shared by bulk + pipeline).
- 2026-12-07 User round after the Docker check (13 items a-m): triaged in `.plan/ui-upgrade/user-round-2026-12-07.md`, ⏳ pending, no code yet. Item k logged as BL-71 (rethink severity calculation). Waiting on the user's answers (PDF approval for i/j/l/m, a/d examples, g/h design). SSC bulk issue above still waits for the probe output.
- 2026-12-07 User round items a-m, progress (local commits on feature/ui-upgrade, not pushed): DONE b, c, d, e, f, i, j, k (BL-71), l, m, and a for the browser import (final pipeline step `ensureSubscription`, flag `ImportInput.ensureSubscription`, adds a `Subscription:` line and sets the owner for NEXP/SECR/empty owners). PDF changes are flag-gated: builder flags `PdfFixes` (commit 67a246a, ALL_PDF_FIXES passed by the app) and the footer `dir=auto` (743c485); `qa` agent PDF render check pending. OPEN: g (auto-filled Details when starting from a product) and h (versions per environment, needs a DB decision) = design proposals for the user; item a is NOT yet done in the server pipeline scan (`backend/routes/pipeline.py`); SSC bulk issue still waits for the probe output.
- 2026-12-07 🔄 IN PROGRESS: h = versions per environment, option A chosen by the user (reason: few products; later reports like "products with no prod environment scanned"). Plan: `.plan/ui-upgrade/version-environments.md` (phase 1 backend+DB+tests, phase 2 frontend, phase 3 docs). Nothing touches the user's DB except the startup rebuild, which writes a backup first.
- 2026-12-07 User round, second pass (local commits, not pushed): `qa` PDF render check PASSED for i, j, l, m (flags off = byte-identical). DONE g (new check -> Details pre-filled from the product, client = product name, step always shown; fixes a dead `?productId=` link of the first d fix, now `forProduct`) and a for the server scan (`Subscription(s):` technical line in `_transform_finding`). OPEN: h (versions per environment): user said "grate" to option A but its real cost is larger than proposed (51 backend refs, ~61 frontend files, SQLite table rebuild of the 279 MB DB, `/versions/<ver>` ambiguity): NOT started, waiting for the user's choice. SSC bulk issue still waits for the probe output.
- 2026-12-07 ✅ DONE locally (not pushed): h = versions per environment, option A. Phase 1 af68980 (backend + DB rebuild + tests), phase 2 31a9660 (frontend: picker in save card / export card / scan dialog, env chips, compare / baseline / version PDF / report-card delta inside one environment), phase 3 docs. The live DB is rebuilt on the next app/container start, backup first in `instance/backups/pre-environment-*.db`. Follow-ups: overview + pipeline status are still product-level; exception rows carry no environment. SSC bulk issue still waits for the probe output.
- 2026-12-07 ✅ DONE locally (not pushed): "new check" from a product (live) opens a dialog: multi-select of the product's subscriptions + environment (prod/preprod/dev/test/none); the answer travels as `subs` / `env` next to `forProduct`, fills the report details (explicit choice wins), and one chosen subscription scopes the Wiz import (several = unscoped). Mock mode keeps the direct jump.
- 2026-12-07 ✅ FIXED locally (not pushed): SSC bulk import "Wiz internal error". Cause: on softwareSupplyChainFindings Wiz fails when subscription.name/externalId/cloudProvider are selected (subscription.id IS the external id). Query now selects `subscription { externalId: id }`; bulk filter adds wrapped severity CRITICAL+HIGH / status OPEN+IN_PROGRESS; new `narrow_ssc_to_subscription` limits to the chosen subscription (bulk, single query, pipeline) and stamps the name. Verified live: 25.5k nodes in 59 s, one subscription -> exactly its findings.
- 2026-12-09 ✅ User confirmed in Docker: EAPM role (GCP wording fix 4f55542), popups above dialogs (20c4747), SSC bulk (282e2c9). Next session: Phase 9 (optional parts, each with approval); Phase 8 sign-off + `ui-upgrade-v1` tag still owed.
- 2026-12-09 UI upgrade Phase 9 part 1 (login + access-denied restyle) 🔄 in progress. Plan `.plan/ui-upgrade/phase9-plan.md`. User decisions: show the sign-in page (`/auth/login` renders it, new `/auth/google` starts OAuth); pages follow the saved theme (light/soft/dark) via a small external script. Parts 2 (interactive HTML) and 3 (PDF) not started, need separate approval.
- 2026-12-09 Phase 9 part 1 (login + access-denied restyle) 🔍 awaiting the user's review. Commit ef63271 on feature/ui-upgrade (local, not pushed). `/auth/login` shows the sign-in page, `/auth/google` starts OAuth; pages follow the saved theme; 22 tests + 412-check Edge run; code-reviewer APPROVE WITH SUGGESTIONS (applied: theme lookup guard, no-store, unused CSS, token drift test). Open for the user: `prompt=select_account` on retry (not done). Real Google round trip not tested; the user's Docker picks it up live (bind mount), a container restart is needed for the new route.
- 2026-12-10 User bug round (7 bugs: VULN link wrong subscription, PSS template rec, default-compute-SA technical line, merge EOL after import, baseline not a warning, vuln risk findings in the internet-facing container template, toasts 10 s): logged in `.plan/ui-upgrade/user-round-2026-12-10.md`, ⏳ pending, no code yet. #4 needs the user's meaning; #3/#6 may need a Wiz payload example.
- 2026-12-10 Phase 9: account picker on Google sign-in done (69e8f85, user asked). Part 2 (interactive HTML export restyle) 🔄 in progress (user approved): research + plan section in `.plan/ui-upgrade/phase9-plan.md` first.
- 2026-12-10 Phase 9 part 2 (interactive HTML export restyle) 🔍 awaiting the user's review. Commit eca5119 (local, not pushed). User decisions: PDF brand look, Heebo embedded, tiles + expand all + dark mode (no print styles; dark is screen-only so print stays light). code-reviewer APPROVE WITH SUGGESTIONS, fixes applied (focus ring, expand-all aria, print colours, pressed-tile cue, total spacing, font cache). Tests: 9 new + BL-43 9 browser + reports all green. Part 3 (PDF) not started, needs approval.
- 2026-12-10 Local password sign-in 🔄 in progress (user decisions P1 always on, P2 CLI first admin, P3 temp + forced change). Plan `.plan/local-password-login.md`. Phase 9 parts 1+2 still awaiting review.
- 2026-12-10 Local password sign-in 🔍 awaiting the user's review (local commits, not pushed): sign-in always required (password + optional Google), AUTH_DISABLED=1 only for tests/scripts (refused with DATABASE_URL, binds 127.0.0.1), users + 4 columns (SQLite ALTER with pre-passwords backup; Alembic a19d4f7b2c85), first admin via scripts/set_password.py, admin temp password + forced change, profile-menu change password, audit vocabulary +5. security-reviewer PASS WITH NOTES: H1/H2/M3-M7 + most lows fixed (see plan). Tests: Python 1166 (only the unrelated real-data replay test_replay_govextra fails), vitest all green except known load flakes. Not browser-checked: the two new React dialogs (unit-tested only).
- 2026-12-10 Local password sign-in confirmed working by the user. Phase 9 part 3 (PDF refresh) 🔄 in progress (user approved): research + plan first; PDF rules (qa before/after, flag-gated, own commit, one-revert).
- 2026-12-10 Phase 9 part 3 (PDF refresh) ⏭️ skipped by user decision: built flag-gated + qa-checked, user reviewed previews and chose to keep the current PDF ('dont change the pdf'). Code removed (never committed), archived in .plan/ui-upgrade/phase9/pdf-refresh/archived-code/. Phase 9 done.
- 2026-12-10 User signed off Phase 8 (and all of Phase 9). Tag ui-upgrade-v1 created. feature/ui-upgrade PUSHED to origin (MaorYohanan fork) with the tag, by explicit user request; NOT merged to main (user: do not merge yet).
- 2026-12-13 Security audit fixes 🔄 in progress on branch fix/security-audit (from feature/ui-upgrade). Audit report (gitignored, do not commit): docs/security-audit-2026-12-13.md (4 High, 17 Medium, 24 Low). User: "fix all"; M14 (GCP deploy hardening) deferred to the end (app runs on the local PC only); M17 (Gemini) accepted by policy; M16 (work email in history) diagnosed: no branch/PR ref contains it, GitHub serves unreachable commits by SHA, only GitHub Support can purge; local stashes cleared (bundle backup), pre-push email guard hook added.
- 2026-12-13 Security audit fixes 🔍 awaiting merge approval. Branch fix/security-audit (from feature/ui-upgrade), 7 local commits f9908a1..69fa88c, NOT pushed: PDF renderer sandbox (own commit, PDF_HARDENED=0 reverts; PDF output identical 22/22 + direct old/new compare), data/integration routes, auth/session/headers, UI (report HTML, links, CSV, per-user storage), deps/container (allow-list .dockerignore, hashed lock, digest-pinned bases, compose hardening with dev mounts moved to the gitignored override), security CI, deploy doc. Two review rounds: independent re-audit found a CSP bypass, a login self-lockout and a gunicorn recycle issue — all fixed in round 2. Tests: Python 1439 passed + 24 PDF hardening (only the known real-DB replay test excluded); vitest 4420/4423 (3 wizImport.live load flakes, 104/104 alone); typecheck/lint/build clean; pip-audit/npm audit/bandit/Trivy clean. Open: M14 GCP deploy hardening (end of plan), user decisions on L23 (session-epoch DB column) and L24 (per-product ACL); GitHub Support request for M16 drafted in docs/github-support-request-2026-12-13.md (user must send). User must run `docker compose up --build` once.
- 2026-12-13 User decisions: L23 real sign-out APPROVED (DB columns users.session_epoch + users.temp_password_set_at, 🔄 in progress on fix/security-audit); L24 per-product ACL ⏭️ skipped (only the user's team uses the app).
- 2026-12-13 PAUSED (user shut down the PC). L23 real sign-out built + committed as WIP on fix/security-audit (session_epoch + temp_password_set_at, Alembic b31d8e4a6c07, SQLite startup ALTER with backup pre-session-epoch-*.db, admin "Sign out everywhere", profile "Sign out of other devices", 72 h temp-password expiry; tests/conftest.py now points the app at a temp SQLite file (CSPM_SQLITE_PATH) and blanks Wiz/Gemini creds; tests/test_ssc_query.py is a live Wiz script, collect-ignored). Last change: logout split — GET clears only this browser, POST (SPA button, CSRF-guarded) ends all sessions. Backend 176/176 auth+revocation tests pass. RESUME: 1 vitest failure to fix — src/lib/userScope.test.ts "signOutAndClear resets the live store first..." expects the old sync navigate-only flow (signOutAndClear is now async: POST /auth/logout then navigate GET); then full Python + vitest run, amend/commit, update docs (TESTING.md wrongly describes test_ssc_query.py), and ask the user for merge approval. User must still send docs/github-support-request-2026-12-13.md; M14 deferred.
- 2026-12-13 Security audit fixes 🔍 awaiting merge approval (supersedes the PAUSED line above): fix/security-audit now also has L23 real sign-out + 72 h temp-password expiry (commit 35b9184; POST /auth/logout ends all sessions, GET only this browser). Final runs: Python 1485 passed + 24 PDF hardening; vitest 4428 with only load flakes (export.live 429 + wizImport.live pass alone; navigation.test fixed — the new profile menu item matched /sign out/i); typecheck/lint/build clean. L24 per-product ACL skipped by the user. Still open: M14 (GCP deploy, end of plan), M16 user must send docs/github-support-request-2026-12-13.md, `docker compose up --build` once (DB backup pre-session-epoch-*.db is written on first start). Nothing pushed.
- 2026-12-13 User decisions after the security audit: GitHub Support purge of the old work-email commits NOT wanted (history stays as is, request draft deleted); M14 GCP deploy hardening logged as BL-72 (backlog, not scheduled); a secret scan (gitleaks via Docker + .env-value search) is mandatory before any push because the GitHub repo has no secret scanning. fix/security-audit still awaiting merge approval, nothing pushed.
- 2026-12-13 fix/security-audit PUSHED to origin (MaorYohanan fork) on the user's explicit 'push' (14 commits, tip 60ed883), after a clean secret scan (gitleaks over 435 commits = no leaks after allowlisting the two deliberately weak test passwords; 0 hits of the .env values in history/tracked files/commit messages). NOT merged to main (awaiting user 'merge'). Not pushed to upstream, no PR opened.
- 2026-12-13 UI upgrade (feature/ui-upgrade) + security audit (fix/security-audit) + .plan/ made local-only: ✅ merged to main (fast-forward, tip 6c8ce46) and PUSHED (main + fix/security-audit) on the user's explicit 'push all and merge to main', after a clean secret scan (gitleaks 438 commits = no leaks; 0 hits of the .env values in history). .plan/ is now gitignored and untracked; closed screenshots/PDF baselines deleted (kept: all .md plans, shared/data.js, PDF tools, archived restyle code).
- 2026-12-15 BL-73 (Export page: save-as-version card first, above the PDF card) 🔄 in progress on main (UI-only reorder in frontend/src/screens/report/Export.tsx; no PDF/backend change).
- 2026-12-15 BL-73 🔍 awaiting merge approval: done on main working tree, NOT committed (tree also holds unrelated edits to screens-report-core i18n / Dialogs.tsx / ruleValues.ts). Export.tsx only: VersionCard block moved above the PDF card. tsc, eslint, vitest Export + export.live + _layouts green. Not checked in a real browser.
- 2026-12-16 Multi-value filter rules (one rule, several path/resource/namespace values, each with its own method) 🔄 in progress on feature/multi-value-filter-rules (from main, with uncommitted BL-73 + a WIP rule-second-value dialog in the tree). Plan .plan/multi-value-filter-rules.md. User decisions: widen pattern column (Alembic), all three pair kinds.
- 2026-12-16 Multi-value filter rules 🔍 awaiting merge approval (branch feature/multi-value-filter-rules, NOT committed; tree also holds uncommitted BL-73 Export.tsx and the earlier rule-second-value dialog WIP, now folded into this feature). One pair rule = several path/resource/namespace values, each with its own method; wire format in the pattern JSON (legacy string or [{operator,value}]), column -> Text (Alembic c42e5a7d9b18; PRODUCTION_DEPLOY has the ALTER). code-reviewer found 2 bugs (title >500, non-string operator 500) + parity/duplicate suggestions: all fixed. Tests: Python full run green except known test_replay_govextra (3 Alembic-head pin tests updated), vitest data/lib/wiz/api/governance/report-rule files green, typecheck + eslint clean; browser-checked the Governance drawer (he/RTL); the finding dialog is unit-tested only.
- 2026-12-16 BL-74 EOLM aggregation 🔍 awaiting merge approval. Branch feature/bl-74-eol-aggregation (from main, local, not pushed). The browser imports (single query + bulk) already folded all EOL nodes into one "רכיבים בסוף חיים (End of Life)" finding; the SERVER SCAN wrote one finding per technology. `_aggregate_eol` in backend/routes/pipeline.py now builds the same ONE finding (endOfLifeFindings + inventoryFindings, like bulk; supply-chain findings stay separate), with Product Memory by title + subscriptions and the BL-37 "seen" bookkeeping. Tests: tests/test_bl74_eol_aggregation.py (+ 2 updated in test_pipeline_wiz_reference.py), 605 passed in the affected set. Not browser/real-Wiz verified. Existing per-technology memory entries from older scans no longer match (the aggregate is a new key).
- 2026-12-16 BL-74 follow-up (same branch): the user still saw 28 EOLM findings from 130 nodes after rebuilding, on both the bulk import and the scan. Likeliest cause (their data not inspected): software supply chain packages (category EOLM, one finding per package version, never aggregated). They now fold into the ONE 'End of Life' finding in the query import, the bulk import and the scan; the component list is cut at 20 lines ('- ועוד N רכיבים', full list kept in `_eolLines`), the Wiz link is the EOL view of the account(s) and exists only when EOL/inventory nodes are present (no Wiz URL for supply chain is known, none invented). Golden legacy test has a documented BL-74 deviation for runs with supply-chain nodes.
- 2026-12-17 ✅ merged to main (local, then pushed on the user's explicit 'push'): BL-73 (Save as product version above the PDF card, 6aa51c7), multi-value filter rules (89bff32; Alembic c42e5a7d9b18 widens exclude_rules.pattern to Text: run it on Postgres, see PRODUCTION_DEPLOY.md), BL-74 EOLM aggregation (0ac5138, 78458db: scan + supply-chain packages + 20-line cap). Next, user-approved: EOL appendix in the PDF (grouped rows, flag-gated, Wiz link kept as a 'Wiz View' line); plan in .plan/eol-appendix.md.
- 2026-12-17 EOL appendix in the PDF 🔍 awaiting merge approval on feature/eol-appendix (from main 23662d2, not pushed). Plan: .plan/eol-appendix.md. Done: A data/rows (9917f5f), C PDF appendix B flag-gated `PdfFixes.eolAppendix` (23892c8, ad59010, 1666b8a; qa PASS on the real PDF service), B app table with editable recommended version in the technical tab (e049769), D the Wiz link stays the secondary 'Open in Wiz' Reference line. Open: browser check of B, Product Memory remembering target versions (optional, not started).

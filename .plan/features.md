# CSPM Report Builder — Implemented Feature Inventory

All features below are confirmed shipped to `main` per `memory/roadmap-status.md`. No backlog or planned items are included.

---

## 1. Report Management

### Report State and Autosave
The in-memory report state (`state.findings`, metadata, bulk import status) is declared once in `state.js` and imported by all other modules. The app autosaves the current snapshot to `cspm_report_autosave` in `localStorage` and displays a timestamp in the sticky header bar and below the sidebar progress bar.

### New Report Action
The "New Report" button (in `export.js`) clears `state.findings`, resets all metadata form fields (including cloud, env-stage checkboxes, date pickers, and cover image), removes the localStorage autosave entry, and navigates to the Report Details tab. A `styledConfirm` danger dialog is shown when unsaved data is present.

### JSON Snapshot Save and Load
Users can download the full report state as a JSON snapshot (Config Download) and reload it (Load Config). The load path calls `applySnapshot()` which applies all metadata and findings back into the form and `state.findings`. Round-trips are preserved including cover image, language preference, and env-stage checkboxes.

### CSV Export
The CSV export (in `export.js`) writes all findings sorted by severity (Critical → Info), with Hebrew column headers, array fields joined by `'; '` for Excel compatibility, exception columns (מוחרג / סיבת חריג), and a UTF-8 BOM for correct Excel encoding. The `id` column is excluded from output.

### Report Lifecycle: Draft → Published
Every product version starts as a `draft` snapshot. Drafts can be updated in-place. Publishing a draft via `POST /api/products/<id>/versions/<ver>/publish` sets `status = "published"` and stamps `published_at`. Once published, a snapshot is immutable — no route modifies a published snapshot's findings or metadata. Deletion of published snapshots is also blocked (returns HTTP 409).

### Pre-Publish Checklist
When an editor clicks "פרסם" on a draft version, `checkReportDetailsFilled()` in `products.js` checks all 14 required report detail fields (client name, subscription IDs, cloud, at least one env-stage checkbox, consultant, team, org, date, date range, risk select, version, exec summary, key topics). If any field is empty, a `styledConfirm` warning dialog appears before the normal publish confirm, allowing the editor to abort or proceed anyway. When all fields are filled the warning is skipped and the normal publish confirm fires directly.

---

## 2. PDF Export

### PDF Rendering Service (Playwright)
`PDFService` in `backend/services/pdf_service.py` uses Playwright's headless Chromium to render HTML to A4 PDF. Key fixed parameters: `margin.top=30mm`, `margin.bottom=20mm`, `margin.left/right=10mm`, `MAX_CARD_HEIGHT_PX=900`. The service applies `print` media emulation and supplies Playwright-native header/footer templates built from report metadata. HTML entities in metadata are escaped via `html.escape()` before injection.

### Tall-Finding Card Splitter
`PDFService` automatically splits finding cards that exceed `MAX_CARD_HEIGHT_PX` (900 px) into multiple page-safe segments. This prevents content cut-off on very long findings without manual page breaks.

### PDF Render Route
`POST /api/render-pdf` (in `backend/routes/reports.py`, `require_role("editor")`) accepts a JSON body with `{ html, meta }`, enforces a 20 MB size cap, passes the HTML to `PDFService.render_pdf()`, saves the output to the `output/` directory, and returns the PDF as an attachment with a descriptive filename (client + cloud + env stages + date, max 60 chars, slugified).

### PDF Filename Builder
`_build_pdf_filename()` in `reports.py` constructs a human-readable download filename from report metadata. Fields: client name, cloud platform, environment stage list (dev/test/prod/preprod), and report date converted from DD/MM/YYYY to ISO format. All components are slugified with `unicodedata.normalize`.

### Golden 5 Chapter (Conditional PDF Chapter)
`buildGolden5Html()` in `export.js` selects the top 5 non-excepted findings sorted by severity weight (critical=4, high=3, medium=2, low=1). Each card shows rank, title (max 80 chars), severity badge, impact (max 200 chars), and first recommendation (max 150 chars). The chapter is injected into the HTML string immediately before `POST /api/render-pdf`. Controlled by the "Include Golden 5 Chapter" checkbox (default checked, persisted in `export-pdf-lang` localStorage). Toggled from the export panel.

### Regression Chapter (Zombie Detection + Gemini Trend)
`export.js` maintains a `_loadedBaseline` reference set when the user loads a comparison snapshot. Before PDF rendering, if a baseline is loaded and the current report version is a minor version (e.g. `1.1`, `2.3`), `_detectZombies()` identifies findings that were previously excepted in the baseline but now reappear as active (matched by normalised title). `buildRegressionChapterHtml()` renders a zombie table and an AI-generated trend paragraph fetched from `POST /api/generate-regression-trend`. The chapter is injected into the PDF HTML and a TOC entry is added. Degrades gracefully if the Gemini call fails. Not triggered on major versions (`X.0`).

### Interactive HTML Export Route
`POST /api/export/html` (in `backend/routes/reports.py`, `require_role("editor")`) accepts the full report snapshot JSON (20 MB cap), renders it using Jinja2's `render_template("interactive_export_template.html")`, and returns the rendered HTML as a downloadable attachment named `report-YYYY-MM-DD.html`. No PDF pipeline is involved.

### HTML Report Upload
`POST /api/upload-html` (in `reports.py`, `require_role("editor")`) accepts an `.html` file via multipart or raw body, validates the extension, and saves it with a UUID suffix to the `output/` directory.

### Affected Resources Cap in Technical Details
When the Wiz vulnerability importer aggregates multiple affected resources into a single `f.technical` entry, the list is capped at 10 items. If more than 10 resources exist, the string is truncated with a `(+ N more — see Wiz report)` suffix, preventing a single `<li>` element from spanning multiple PDF pages. A safety-net `capTechnicalItem()` function in `findings.js` applies the same 300-character truncation to any legacy state already in memory before the cap was introduced.

### Executive Summary Risk Label (Always Computed)
The risk label displayed in the executive summary section of the PDF is always taken from `calcRiskScore().label` (computed from current findings) rather than the free-text `reportRisk` field. The label is followed by `(מחושב אוטומטית)` to indicate it is computed, eliminating the possibility of a user-entered risk label contradicting the computed risk score shown on the same page.

### Appendix A Framework Tags
The Appendix A compliance table now renders all policies for each finding via `f.policies.join(', ')` rather than only `f.policies[0]`, and derives the framework label from the same joined string rather than the hardcoded string `'ISO / NIST'`. For CSPM findings (where `importConfigFinding` maps Wiz `securitySubCategories` to framework names), the correct framework names now appear in both the Organisation/Policy and Framework columns. Findings with no policies still show `—`.

---

## 3. AI Integration (Gemini)

### GeminiService
`backend/services/ai_service.py` wraps the Google Gemini REST API. Supports multiple models (`gemini-2.5-flash`, `gemini-2.0-flash-exp`, `gemini-2.5-pro`) with automatic fallback to the next model on HTTP 429 (rate limit). All methods use urllib for HTTP calls with a configurable timeout and retry count. Credentials read from `GEMINI_API_KEY` environment variable; never logged.

### AI Text Improvement (Suggest)
`POST /api/suggest` (`require_role("editor")`) sends a text string and optional field hint to `GeminiService.improve_text()`. Returns improved Hebrew phrasing suitable for security reports. The model can be specified by the caller but is validated against a whitelist; invalid or missing model defaults to `gemini-2.5-flash`.

### AI Exception Reason Improver
A "✨ שפר ניסוח" button appears beneath the exception-reason textarea in two places: the Add Finding form and the detail-pane exception dialog. Both buttons call `POST /api/suggest` with `field: "exception_reason"` and replace the textarea value with the returned suggestion, dispatching an `input` event. Buttons are only attached when `ai_enabled` is true, guarded against double-attachment with sentinel classes, and show a loading state during the fetch. Errors surface via `showToast` rather than `window.alert`.

### AI Remediation Summarizer
`POST /api/summarize-remediation` (`require_role("editor")`) sends finding title, description, and remediation text to `GeminiService.summarize_remediation()`. Returns a 2–3 sentence explanation of the reasoning behind the remediation steps (why it works, not what to do). Output is in Hebrew with English technical terms preserved.

### AI Executive Summary Generator
`POST /api/generate-exec-summary` (`require_role("editor")`) accepts up to 500 findings (sanitised to safe scalar fields only, preventing prompt injection) and a client name. `GeminiService.generate_exec_summary()` produces a 3-paragraph formal Hebrew executive summary covering posture, key risk areas, and priorities.

### AI Key Topics Suggestion
`POST /api/generate-key-topics` (`require_role("editor")`) accepts up to 500 findings (sanitised to `{title, severity}` only) and a client name. `GeminiService.generate_key_topics()` sends up to 200 findings as `severity: title` lines to Gemini and returns 3–5 concise Hebrew topic strings (one per line), keeping technical terms like IAM, S3, VPC, and API in English. The `export.js` "✨ הצע נושאים" button in the Report Details tab populates the "נושאי מפתח" textarea, dispatches an `input` event, and is only attached when `ai_enabled` is true. A zero-findings guard prevents a network request when no findings are loaded.

### AI Regression Trend Generator
`POST /api/generate-regression-trend` (`require_role("editor")`) receives the previous snapshot data, current findings list, and zombie finding list. Inputs are sanitised (title truncated to 200 chars, severity to 20 chars). `GeminiService.generate_regression_trend()` returns a Hebrew trend paragraph comparing the two snapshots. Used by `export.js` to populate the regression chapter in minor-version PDF exports.

---

## 4. Wiz Integration

### WizService Authentication
`backend/services/wiz_service.py` manages OAuth 2.0 client-credentials flow against `WIZI_AUTH_URL`. Token expiry is tracked and refreshed proactively. A `threading.Lock` (`_token_lock`) prevents concurrent token-refresh races in multi-threaded gunicorn workers. Credentials are read from environment variables at call time and never logged.

### WizService GraphQL Execution
`WizService._graphql()` performs authenticated GraphQL requests over HTTPS using urllib. Supports cursor-based pagination via `fetch_all_findings_paginated()`, which loops until `hasNextPage` is false and accumulates all nodes. Used by both the single-query and bulk-import paths.

### Wiz Subscription Resolution
`WizService.resolve_subscription()` resolves a user-supplied subscription name to Wiz cloud account UUIDs, external IDs, and canonical names. Used by all query paths to translate user text input into API-level filter values. Falls back to fuzzy token-matching for client-side filtering when no exact match is found.

### Wiz Status Check
`GET /api/wizi/status` (`require_role("viewer")`) checks whether Wiz credentials are configured and executes a minimal `issues` query to verify connectivity. Returns `{ enabled, totalIssues }`.

### Wiz Projects and Subscriptions
`GET /api/wizi/projects` and `GET /api/wizi/subscriptions` (`require_role("editor")`) fetch paginated lists of Wiz projects and cloud accounts respectively, used to populate autocomplete inputs in the UI.

### Wiz GraphQL Proxy
`POST /api/wizi/graphql` (`require_role("editor")`) proxies a raw GraphQL query to Wiz. Mutations are blocked (line-comment stripping prevents bypass). Query size is capped at 10,000 characters.

### Wiz Schema Introspection
`GET /api/wizi/discover` (`require_role("admin")`) returns all root query field names via GraphQL introspection. `GET /api/wizi/introspect-type` (`require_role("admin")`) introspects a named input type or returns all root query field names.

### Wiz Filtered Single-Type Query
`POST /api/wizi/issues` (`require_role("editor")`) supports 11 Wiz query types (issues, configurationFindings, vulnerabilityFindings, hostConfigurationRuleAssessments, dataFindingsV2, secretInstances, excessiveAccessFindings, networkExposures, inventoryFindings, endOfLifeFindings, softwareSupplyChainFindings, malwareFindings). Accepts severity, status, project, and subscription filters, which are translated into the correct Wiz filter structure per query type. Uses `fetch_all_findings_paginated()` for the initial fetch; supports manual pagination via `after` cursor for "Load More".

### Wiz Bulk Fetch (All Query Types)
`POST /api/wizi/bulk-fetch` (`require_role("editor")`) fetches findings across all 9 supported query types for a subscription in a single call. `POST /api/wizi/bulk-fetch-single` fetches one query type at a time, used by the frontend for progress-tracked bulk import (one API call per query type, progress bar updated between calls).

### Wiz Find by ID
`POST /api/wizi/find-by-id` (`require_role("editor")`) implements a 6-strategy search cascade: direct UUID filter across all query types, then rule ID filter (issues), config finding rule filter, host config rule filter, cloud config rule short ID lookup (two-step), and free-text search fallback. Supports optional subscription scoping with client-side fuzzy filtering. Results are paginated.

### Wiz Ignore / Reject Issue
`POST /api/wizi/ignore-issue` (`require_role("editor")`) dispatches the correct Wiz mutation to set a finding status to `REJECTED`. Supports 11 query types via two mutation patterns: patch-style (configurationFindings, vulnerabilityFindings, etc.) and flat-style (dataFindingsV2, secretInstances). Issues use `REJECT_ISSUE_MUTATION`. NetworkExposures have no Wiz mutation and return a `notSupported` response. Issue UUID is validated with a regex before dispatch.

### Wiz Bulk Import — Keep Existing vs Start Fresh
Two distinct import modes in `wizi.js`. "Keep Existing" (הוסף לקיים) appends Wiz findings to the current `state.findings` without clearing them. "Start Fresh" (דוח חדש) clears `state.findings` entirely before import, requiring a double confirmation (styledConfirm + danger confirmation) to prevent accidental data loss. Both modes apply the exclude-rules filter.

### Exclude-Rules Engine (Pattern-Based Suppression)
`backend/models.py` defines the `ExcludeRule` ORM model (fields: `field` — title, category, title_resource, title_path, title_namespace (or legacy path); `operator` — startsWith, contains, regex; `pattern`; `active`; `created_at`). Four CRUD routes at `/api/wizi/exclude-rules` (GET `viewer`, POST/PUT/DELETE `editor`) with allowlist validation on field and operator values. The `isExcludedByRules()` function in `exclude_rules.js` is called on every Wiz item in both the single-query path and the bulk import path before a finding is added to `state.findings`. The `[GovIL]` suppression rule previously hardcoded in `wizi.js` is now seeded as a DB row on app startup and managed through the UI.

A path rule (UI label now "כותרת + נתיב", field `title_path`; the original plain `path` field is kept only so rules created before the change keep working and is no longer offered in the UI) excludes an item only when its title pattern AND any of its paths match. The original description of path matching follows:

A plain path rule (`path`, "נתיב (Path)"), matches the file / secret paths a Wiz item carries (secret instances `path`, host configuration `filePath`, malware `fileDetails.path`) using the same operators. It is applied per item before consolidation, so a matching path drops out of the finding's "Affected Paths" line and a finding whose paths all match is not created. `getWiziItemPaths()` in `exclude_rules.js` collects the paths. Also applied by server-side pipeline scans (see below).

### Pod Namespace Line + "כותרת + Namespace" Exclude Rule
Kubernetes pod findings (CSPM configuration findings on a pod, and Wiz issues on a pod) now get a `Namespace:` line in their technical details, so the namespace is visible without changing the finding's title or description. The namespace is read from the pod's provider id (and from the Wiz issue's namespace field when present); it is never guessed, so a finding whose pods have no readable namespace simply has no such line. A finding built from several pods lists every distinct namespace once, in order, comma separated; unlike the resource list it is not cut to five. The same line is written by browser imports (single query and bulk, including merging into an existing finding) and by server pipeline scans (which, like the Resource line, describe the one node kept per rule). The exclude list has a new rule type "כותרת + Namespace" that works like "כותרת + משאב": the title pattern and the namespace pattern must both match (same operator), and pods without a namespace are never matched, so a rule drops only the matching pods and a finding left with no pods is not created. The finding footer "➕ כלל סינון" dialog offers this rule type only for findings that have a Namespace line and prefills it from there. The smart pod templates use the namespace in their kubectl example only when the finding has exactly one.

`title_path` stores `{"title":…,"path":…}` in the pattern column exactly like `title_resource` below. A further field, `title_resource` (UI "כותרת + משאב"), excludes an item only when BOTH its title pattern and its resource-name pattern match (the one operator applies to both). The two patterns are stored as JSON `{"title":…,"resource":…}` in the existing `pattern` column (no schema change; the backend `_pattern_error()` validates it). The resource name comes from `extractResourceName()` in `wizi.js`. All rule fields run on the raw Wiz items at the three browser filter points and in the pipeline scan, i.e. BEFORE items are consolidated or aggregated into findings, so excluded items never contribute resources, paths or counts.

---

## 5. Product Registry (Backend)


### Exclude Rules in Pipeline Scans
Active exclude rules now also filter server-side pipeline scans, so scheduled scans honour the same rules (including the seeded [govil] rule) as the browser imports. Each raw Wiz node is tested before consolidation and before Product Memory matching with the same case-insensitive semantics as the browser; a matching node is dropped and never stored. A rule that is invalid (bad regex, malformed pair pattern, risky nested-quantifier regex) is skipped with a warning that logs only the rule id, and the scan result reports how many nodes the rules removed.
### Product CRUD
`GET /api/products` (`viewer`) lists all products with latest version and risk score. `POST /api/products` (`editor`) creates a product with a Hebrew-aware slug generator (`_slugify()` includes a transliteration table for all Hebrew letters) and collision-safe suffix deduplication. `GET /api/products/<id>` (`viewer`) returns a single product. `PUT /api/products/<id>` (`editor`) updates mutable fields (name, owner, ownerEmail, env, subscriptionIds, scanFrequency). `DELETE /api/products/<id>` (`admin`) cascades to all snapshots and memory entries.

### Product Version Lifecycle
`POST /api/products/<id>/versions` (`editor`) saves a new version snapshot. Version type must be `major`, `minor`, or `draft`. Draft versions are updated in-place; a new major/minor version cannot be created if a draft already exists (returns HTTP 409). Snapshot payload is split: findings stored as individual `Finding` rows, metadata stored in `snapshot_data` JSON. 50 MB payload size cap enforced before `get_json()`. `POST /api/products/<id>/versions/<ver>/publish` (`editor`) transitions a draft to published and stamps `published_at`. `DELETE /api/products/<id>/versions/<ver>` (`admin`) blocks deletion of published snapshots and any snapshot while a background scan is active (checked both in-memory via `_scan_jobs` and in DB via `_scan_status` with a 10-minute staleness guard).

### Version Numbering
`_next_version()` in `products.py` computes the next version string. First version is `1.0`. Major bump: `N+1.0`. Minor bump: `N.M+1` (wraps to `N+1.0` at M=9). Draft type reuses the current version. `_valid_version_str()` enforces `^\d+\.\d+$` format on URL parameters.

### Product Memory (Exception and Deletion History)
`GET /api/products/<id>/memory` (`viewer`) returns the full product memory as a dict keyed by `subscription::title`. `POST /api/products/<id>/memory/entry` (`editor`) upserts a memory entry with `source = "excepted"`, `"deleted"`, `"temp_excepted"` or `"acknowledged"`, optionally with a stable rule key. `DELETE /api/products/<id>/memory/entry` (`editor`) removes an entry. Capped at 2,000 entries per product. Used by the pipeline scanner to automatically re-apply exceptions and skip deleted findings in future scans.

### Cross-Product Exception List
`GET /api/exceptions` (`viewer`) queries every product's latest published snapshot and returns a flat list of all active exceptions across all products. Products with no published snapshot appear as placeholder rows. Results are sorted by product name ascending, then by published date descending.

### Risk Score Computation
`compute_risk_score()` in `backend/utils.py` calculates `(Critical×4) + (High×3) + (Medium×2) + (Low×1)` from non-excepted findings in a snapshot dict. Used by the version-save route, the pipeline scanner, and the AI regression-trend route.

---

## 6. Pipeline Dashboard (Backend)

### Pipeline Status Feed
`GET /api/pipeline` (`viewer`) returns all products joined with their latest published snapshot. For each product, `_pipeline_status()` computes a status label (`overdue`, `due_this_month`, `upcoming`, `no_scans`) based on `scan_frequency` (monthly/quarterly/annual) and `published_at`. Results are sorted by status urgency then product name.

### Automated Product Scan
`POST /api/pipeline/<id>/start-scan` (`editor`) validates that no draft snapshot already exists, creates a new draft snapshot, and starts a daemon thread (`_run_wiz_fetch`) that fetches all 11 Wiz query types for all selected subscriptions using a 3-worker `ThreadPoolExecutor`. Findings are de-duplicated by `(queryType, ruleId)` across subscriptions — the same rule found in multiple subscriptions is merged into one finding with all contributing subscriptions listed. Vulnerability findings are aggregated into a single summary finding when more than 0 raw results are returned (mirrors the `wizi.js` >5-vuln aggregation).

### Scan Progress Polling
`GET /api/pipeline/<id>/scan-status/<snapshot_id>` (`viewer`) returns the current scan progress from an in-memory `_scan_jobs` dict (fast path) or falls back to the `_scan_status` field on the snapshot record (for multi-worker gunicorn deployments). Completed jobs are evicted from memory after a 10-minute TTL.

### Finding Transformation (Server-Side)
`_transform_finding()` in `pipeline.py` mirrors the JavaScript import functions in `wizi.js` for all 12 query types, producing finding records in the same shape as UI-imported findings. `_extract_finding_title()` and `_extract_rule_id()` mirror `getWiziItemTitle()` and `getWiziRuleId()` from `wizi.js` to ensure Product Memory keys match between server-side scans and UI imports.

### Product Memory Applied During Scans
During `_run_wiz_fetch`, the pipeline looks up the product's `ProductMemoryEntry` rows. Findings matching a `"deleted"` entry are skipped entirely. Findings matching an `"excepted"` entry have their exception flag set and reason populated automatically, so they appear in the PDF with the exception banner without requiring manual action.

### Exception Carry-Forward Hardening (stable rule match, loose-match marker, stale-entry list)
Remembered exceptions, acknowledgements, deletions and temporary exceptions now follow a finding by its stable Wiz rule ID, not only by its title, so a renamed rule still carries forward. Findings of types without a usable ID (secrets, excessive access, end of life, supply chain, network exposure, data, vulnerabilities) keep matching by subscription and title, and older memory entries keep working that way. When a finding is restored through the rule ID but its title changed, it is marked as a loose match for the interface only; the marker never reaches the PDF or exports. After every import (single query, bulk, and the scheduled pipeline scan) the app computes the remembered entries of the scanned subscriptions that matched nothing, tells the interface so they can be reviewed, and lets an editor drop each stale entry. The aggregated vulnerability finding now carries forward on the pipeline path too.

---

## 7. Authentication and Roles

### Google OAuth 2.0 Login
`GET /auth/login` initiates the Google OAuth flow via Authlib's `oauth.google.authorize_redirect()`. `GET /auth/callback` validates the token, checks email verification, applies a domain whitelist (`ALLOWED_DOMAIN` env var), and calls `get_or_create_user()`. On success, user email, role, and ID are stored in the Flask session.

### Bootstrap Admin
The first user to log in is automatically promoted to `admin` role. If `INITIAL_ADMIN_EMAIL` is set, only that specific email may claim the bootstrap slot; others are rejected until the admin adds them. Race condition between two concurrent first-logins is handled via `IntegrityError` catch + re-query.

### Role Hierarchy
Three roles: `viewer` (read-only), `editor` (can create/modify reports, import from Wiz, save versions), `admin` (can delete products, versions, and manage users). The `require_role(min_role)` decorator from `backend/services/auth_service.py` is applied to every route. The role hierarchy `viewer < editor < admin` is enforced via `_ROLE_ORDER` dict comparison. When `GOOGLE_CLIENT_ID` is not set (OAuth disabled), `require_role` is a no-op. An `APP_TOKEN` bearer header grants implicit admin access even in OAuth mode.

### User Management API
`GET /api/users` (`admin`) lists all users. `POST /api/users` (`admin`) creates a new user with a role. `PATCH /api/users/<id>` (`admin`) updates a user's role (self-demotion blocked). `DELETE /api/users/<id>` (`admin`) removes a user (self-deletion blocked). All managed via SQLAlchemy ORM.

### Admin Panel
`GET /admin` (`admin`) renders the `admin.html` template, providing a browser UI for user management.

### Current User Info
`GET /api/me` returns the authenticated user's email and role (or `authenticated: false` if not logged in). Used by the frontend to show/hide admin links and set the user info row in the sidebar.

### Auth Error Page
`GET /auth/error` renders a localised Hebrew error message for OAuth failures: domain mismatch, unauthorized user, forbidden, or invalid token.

---

## 8. File and State Management

### State File Upload
`POST /api/upload-state` (`editor`) accepts a JSON state file via multipart or raw body, validates JSON, writes atomically to `states/state_<uuid12>.json` via temp file + `os.replace()`. Returns the generated state ID.

### State File Download and Listing
`GET /api/download-state/<id>` (`viewer`) validates the state ID against `^[0-9a-f]{12}$` and serves the file. `GET /api/list-states` (`viewer`) scans the `states/` directory and returns metadata (client name, report date, file size) extracted from each file's `meta` block; marks corrupted files rather than failing.

### State File Deletion
`DELETE /api/delete-state/<id>` (`editor`) validates the ID format and removes the file.

### Output File Management
`GET /api/list-outputs` (`viewer`) lists files in the `output/` directory with pagination (default page size 100, max 200). `GET /api/download-output/<filename>` (`viewer`) uses `Path(filename).name` to prevent directory traversal and serves the file. `DELETE /api/delete-output/<filename>` (`editor`) validates the same way before deletion.

### Atomic File Writes
All state file writes use the `tmp_path → os.replace(final_path)` pattern to prevent partial-write corruption. The `init_directories()` function in `files.py` is called by `app.py` to inject the correct directory paths at startup.

---

## 9. Data Model / ORM

### User Model
`User` table (SQLAlchemy ORM): `id` (integer PK), `email` (string 254, unique, indexed), `role` (string 20, DB check constraint: admin/editor/viewer), `created_at` (datetime). Used for Google OAuth identity and role-based access control.

### Product Model
`Product` table: `id` (string 100, URL-safe Hebrew-transliterated slug, PK), `name` (string 100, unique), `owner`, `owner_email`, `env`, `subscription_ids` (JSON array), `scan_frequency` (DB check constraint: monthly/quarterly/annual), `created_at`, `latest_version` and `latest_risk_score` (denormalized, kept in sync on every save/delete for fast list-view queries).

### ReportSnapshot Model
`ReportSnapshot` table: `id` (integer PK), `product_id` (FK → products), `version` (unique with product_id), `report_version`, `version_notes`, `version_type` (major/minor/draft), `status` (draft/published), `saved_at`, `published_at`, `risk_score`, `snapshot_data` (JSON — full metadata minus findings). Findings stored separately in the `Finding` table.

### Finding Model
`Finding` table: `id` (integer PK), `snapshot_id` (FK → report_snapshots, indexed), `severity` (string, indexed, `server_default='medium'`), `exception_active` (boolean, indexed), `finding_data` (JSON — full finding payload). Indexed columns enable efficient risk score calculation without loading full payloads.

### ProductMemoryEntry Model
`ProductMemoryEntry` table: `id`, `product_id` (FK), `subscription` (string 200), `title` (string 500), `reason` (string 1000), `source` (excepted/deleted, DB check constraint). Unique constraint on `(product_id, subscription, title)`. Used to persist user decisions about findings across report cycles and automated scans.

### ExcludeRule Model
`ExcludeRule` table: `id` (integer PK), `field` (title, category, title_resource, title_path or legacy path), `operator` (startsWith, contains, regex), `pattern` (string 500), `active` (boolean), `created_at`. Used by both the Wiz import UI and pipeline scans to suppress matching findings before they enter `state.findings` or the stored snapshot.

---

## 10. Dashboard / UI Screens and Layout

### Two-Column RTL App Shell
Fixed right-anchored sidebar plus fluid main content area; `direction: rtl` globally; sidebar at `right: 0`, main content offset by `margin-right: var(--sidebar-width)`.

### Animated Mesh Background Canvas
90 moving dots with proximity line connections drawn on a `<canvas>` element inserted behind all panel content; dot and line colors adapt to dark and light theme in real time.

### Sticky Content Header Bar
Shows the active panel title (updated dynamically on tab switch) and autosave timestamp; `position: sticky; top: 0`.

### Dashboard KPI Row
Five cards — total findings, critical count, high count, medium count, low count — all live-updated from in-memory state.

### Dashboard Severity Donut Chart
Inline SVG with severity-colored segments and a center-text total count; legend positioned below the chart.

### Dashboard Category Bar Chart
Horizontal bars per finding category present in the current session, sorted by count descending, each bar color-coded to its category.

### Dashboard Risk Assessment Summary Card
Overall risk level in a large colored badge with total, critical, and high sub-counts.

### Dashboard Recent Findings Mini-Table
Last five findings with ID, category chip, truncated title, severity chip, and owner; "Show All" button navigates to the Findings List panel.

### Toast Notification System
`aria-live="polite"` container; used for success, error, and info feedback across all panels; null-guarded to avoid failures when the container is absent. Every toast stays visible for 30 seconds (all types), fades out at the end, and has a labelled `×` close button to dismiss it sooner; at most the newest 5 are shown at once.

### Keyboard Shortcuts Overlay Dialog
Full-screen modal listing 7 shortcuts; toggled by pressing `?` (when no input is focused) or the sidebar button; closed by Escape, the close button, or clicking outside.

### Finding Preview Slide-In Panel
`#finding-preview-panel`; read-only summary of a selected finding with an "Edit Finding" action button.

### Wiz Auto-Fill Banner
Dismissible banner that appears when Wiz query data is available to pre-fill the report metadata fields; "Auto-fill" and dismiss action buttons.

---

## 11. Sidebar Navigation

### Three Accordion Sections
Clickable section labels with rotating chevron indicators and emoji section icons: Workspace (Dashboard, Report Details, Findings, Add Finding, Wiz Import — 5 tabs), Files and Reports (export panel, Server Files — 2 tabs), Products (Products, Scan Board, Exceptions List, Filter Rules — 4 tabs).

### Accordion Pinning Behavior
One section pinned open at a time; accordion state persists in `cspm_active_tab` localStorage.

### Collapsed Sidebar Mode
Narrows to 52px icon-rail; hover flyouts open to the left of the rail (RTL-correct); collapsed state in `cspm_sidebar_collapsed` localStorage.

### Sidebar Brand Area
"W" logo plus "Wizi REPORTER" text; clicking navigates to Dashboard.

### "New Report" Button
Shows cloud value and checked environment stage chips dynamically, or "No environment set".

### Findings Count Badge
Accent-colored pill auto-hidden when count is zero via CSS `:empty`.

### Sidebar Footer Utilities Row
Theme toggle, keyboard shortcuts button, language toggle (EN/HE), collapse/expand toggle; language and theme buttons hidden in collapsed sidebar mode.

### 4-Step Workflow Progress Bar
Percentage plus gradient fill bar plus "X of 4 steps" label; hover tooltip checklist: client name, cloud environment, findings, export report.

### Autosave Indicator
Last autosave timestamp below the progress bar.

### Sidebar User Info Row
Logged-in user email, admin panel link (admin role only), logout link; hidden when not authenticated.

---

## 12. Findings Management UI

### Add / Edit Finding Form
Category selector (9 options: CSPM, KSPM, DSPM, VULN, NEXP, EAPM, HSPM, SECR, EOLM), auto-generated read-only ID field (category prefix plus sequential number), pre-made template selector, finding title, severity selector, description, impact/risk, technical details, policies/standards, recommendations, owner, priority selector with "Other" free-text sub-input, evidence drag-and-drop zone (file picker, drag-and-drop, Ctrl+V clipboard paste with image preview), exception toggle with optional reason textarea, and action buttons (Add Finding Ctrl+Enter, Cancel Edit, Clear Form).

### Findings List Master-Detail Layout
List pane with full-text search, category filter, severity filter, "show excluded only" checkbox, category badge pill row, sort dropdown (Severity/ID/Title/Category/Owner), more-actions dropdown (AI enrich selected, AI enrich all, delete selected, delete all), page size selector (20/50/100/200), batch selection count, paginated findings table, and footer with findings count plus Add button. Detail pane with draggable resize handle, severity color accent bar, finding detail header, position indicator, 9-tab view (Description, Impact, Technical, Recommendations, Standards, Evidence, Additional Info, Notes, Excluded), inline exception confirmation dialog, footer navigation (Previous/Next/Copy/Expand/Exclude/Edit/Delete); the 9-tab strip is fully keyboard-accessible with ARIA tab pattern (role="tablist", role="tab", aria-selected, roving tabindex, RTL arrow-key navigation, and role="tabpanel" on the panel).

### Findings Keyboard Shortcuts
J/K navigate rows, E edit, D delete, Ctrl+Enter submit form, Ctrl+V paste image, left/right arrow navigate detail tabs.

---

## 13. Report Details Panel

### Top Action Bar
Save as Default, Load Default, Delete Default, Save as Product Version.

### Client Details Section
Client name, subscription IDs, cloud field, environment stage checkboxes (dev/test/prod/preprod as chips), consultant, team name, organization.

### Dates and Assessment Section
Date range picker pair, overall risk assessment dropdown (Low/Medium/High/Critical), report version field.

### Report Content Section
Executive summary textarea, key topics textarea.

### Settings and Design Section
Footer text, cover note, PDF language selector (Hebrew/English, persisted in `export-pdf-lang` localStorage), cover image upload with preview, AI model selector (conditionally visible).

---

## 14. Export / Files Panel UI

### Export Card
Export PDF (disabled when no findings), Export ZIP Bundle (disabled when no findings), Preview HTML, Download HTML, Export Interactive HTML, Export CSV (always enabled), "Include Golden 5 Chapter" checkbox (default checked, localStorage-persisted).

### ZIP Bundle Export
A single button labelled "ייצא ZIP" posts the rendered HTML, metadata, and findings list to `POST /api/export-zip`. The server renders the HTML to a PDF via Playwright, bundles `report.pdf` and `findings.json` (a versioned snapshot) into an in-memory ZIP archive, and returns it as an `application/zip` attachment. Nothing is saved server-side. The Golden 5 chapter is injected before the PDF render if the "Include Golden 5 Chapter" checkbox is checked. The download triggers `updateStepper()` and sets the `cspm_has_exported` localStorage flag, consistent with the PDF export flow.

### Import and Configuration Card
Download Config (JSON snapshot), Load Config (JSON snapshot), Import CSV, Compare to Previous (baseline JSON for regression comparison).

### Save to Server Card
Save to Server, Save as Product Version.

### Trend Comparison Area
Shown after baseline is loaded and compared.

---

## 15. Cloud Manager (Server Files) Panel

### Saved States List
List of server-saved JSON state files.

### Generated Outputs List
List of previously rendered PDF output files.

### Config Upload Input
Upload a JSON state file to the server.

---

## 16. Wiz Import Panel UI

### Bulk Import Sub-Tab
Subscription autocomplete, progress bar, sticky action bar (Import Selected, Select/Deselect All, expand/collapse all, selected count), results list.

### Find by ID Sub-Tab
Control ID/Short ID/UUID input, optional subscription filter, results area.

### Filtered Query Sub-Tab
Query type selector (10 Wiz API types), subscription autocomplete, multi-select severity/status filters, quantity limit (10/50/100/200/500), query presets (save/load/delete), progress bar, results area, "Load More" button, import selected action.

### Filter Rules Summary Sub-Tab
Active rule count badge, "Manage Filter Rules" navigation button.

---

## 17. Product Registry UI

### Grid / List View Toggle
Persisted in `products-view-mode` localStorage.

### Grid View
Card per product with risk score, environment, last version date, action buttons.

### List View
Table with Product Name, Environment, Version, Risk Score, Last Date, Actions columns.

### Per-Product Action Buttons
Timeline, edit, delete (event delegation).

### Empty-State Guard
View toggle hidden when no products exist.

### Product Version Timeline View
Version history for a product; "Export PDF" button for stored version snapshot (try/finally state restore). `_exportVersionAsPdf()` fetches the stored version JSON, reads the system `version` field, applies the snapshot, overrides the report-version DOM field before `buildReportHtml()`, and restores the original state via try/finally.

---

## 18. Pipeline Dashboard UI

### Scan Board Panel
Default landing panel on page load.

### Pipeline KPI Cards
Four cards: overdue, due this month, upcoming, never scanned — each clickable to filter the product table. Counts and status class derived from server data.

### Pipeline Filter Bar
Filter buttons (All, Overdue, This Month, Upcoming, Not Scanned) with active state highlighting.

### Pipeline Product Table
Sortable table with columns: Client, Environment, Frequency, Last Published, Next Due, Status, Actions. Empty state shown when no products match the current filter.

### Start Scan Action
"New Scan" button opens a subscription-selection dialog then calls `POST /api/pipeline/<id>/start-scan`. Progress is polled from `GET /api/pipeline/<id>/scan-status/<snapshot_id>` and displayed in a modal with a progress bar. On completion, the user is offered to open the draft version in the report editor.

---

## 19. Exception List UI

### Cross-Product Exception Table
Columns: Product, Finding, Severity, Category, Exception Reason, Date; aggregates data from all published product snapshots via `GET /api/exceptions`.

### Lazy-Loading on First Tab Activation
Fetched once per session with a module-scope `_loaded` guard; guard resets on error for retry.

### Text and Severity Filters
Client-side text search (product name or finding title) and severity dropdown filter, combined without re-fetch.

### Empty and No-Published State Rows
"No published version" placeholder and error state row.

---

## 20. Exclude-Rules UI

### Full Rules Panel
Add-rule form (field selector: Title/Category; operator: Starts With/Contains/Regular Expression; pattern input; Active checkbox; Add Rule button); rules table (pattern in `<code>`, field, operator, active toggle, delete with confirm dialog); inactive rule visual styling; toast notifications; eager rule fetch on module init via `_loadRules()`.

### Exclude-Rules Filter Summary (Wiz Sub-Tab)
Active rule count badge, navigate to full panel button.

---

## 21. PDF Report Layout Sections

### Running Header (All Pages)
Team name plus client and cloud block; report date plus consultant block.

### Running Footer (All Pages)
Footer text field value.

### Cover Page
Team name title, client name, cloud field, conditional test environment field, date range, consultant, report date, cover note.

### Table of Contents
Anchor links for all sections; Golden 5 entry conditional; Regression Chapter entry conditional.

### Section 1 — Executive Summary
Free-text paragraph plus overall risk level in bold.

### Section 1.5 — Golden 5 Chapter (Conditional)
Top 5 non-excluded findings sorted by severity weight; each card shows rank, title (80 chars), severity badge, impact (200 chars), first recommendation (150 chars); severity-colored left border; controlled by "Include Golden 5 Chapter" checkbox (localStorage-persisted); injected by JavaScript before POST to `/api/render-pdf`.

### Regression Chapter (Conditional)
Injected by `export.js` when a baseline snapshot is loaded and the current version is a minor version (e.g. 1.1, 2.3); contains zombie findings table (reappeared from baseline), Gemini AI-generated trend paragraph, "no zombies" fallback; TOC entry injected dynamically; degrades gracefully if Gemini fetch fails.

### Section 2 — Scope and Methodology
Sub-sections 2.1 Assessment Scope, 2.2 Tools Used, 2.3 Methodology Steps (bulleted list).

### Section 3 — Findings Summary by Severity
Table (severity, count with excluded sub-count, notes); sub-section 3.1 key topics list.

### Section 4 — Detailed Findings
Per-category page breaks; per-finding card (title, ID, severity badge, exception banner, Description, Business Impact, Technical Details with `dir="auto"` per list item, Policies/Standards tag list, Recommendations with `dir="auto"`, Priority, Evidence image).

### Section 5 — Recommendations and Treatment Plan
Table (Finding ID anchor, short description, Severity, Owner, Target Closure Date, Status "מוחרג"/"פתוח").

### Appendix A — Policy/Standards Mapping
Table (Finding ID, first policy, standard framework label, Notes).

---

## 22. Interactive HTML Export UI

### Self-Contained Single HTML File
CSS inline, JS inline, findings data as `window.__REPORT_DATA__` JSON literal; zero external dependencies, offline-capable.

### Report Header Block
Client name as heading; risk level badge; meta row (date, cloud, consultant).

### Controls Bar
RTL text search (title/description/category), severity dropdown filter, "Show exceptions" checkbox — combined client-side filtering.

### Live Summary Bar
Visible active finding count plus per-severity breakdown; label switches Hebrew/English based on exceptions checkbox.

### Collapsible Finding Cards
Expand/collapse on header click with chevron rotation; card header (severity border-right, title, ID, severity badge, exception badge, category chip, chevron); excepted cards grey border; card body sections (Description, Impact, Technical, Policies, Recommendations, Priority, Owner, Evidence flex-wrap grid, Exception block).

### Empty State
Shown when no findings or all filtered out.

### Report Footer
Generator attribution.

---

## 23. RTL / i18n Features

### Default RTL Document
`<html lang="he" dir="rtl">` on all pages.

### RTL Sidebar Anchoring
Fixed `right: 0`; active tab indicator on `border-right`; main content `margin-right`; collapsed flyout opens leftward via `right: 100%`.

### RTL Interactive HTML Export
`dir="rtl"` on `<html>`, `direction: rtl; text-align: right` on body; `padding-right` for list indentation; severity on `border-right`.

### `dir="auto"` on PDF List Items
Per-`<li>` direction self-detection for mixed Hebrew/English content.

### `ltr-overrides.css`
Complete `[dir="ltr"]` attribute-selector override file flipping physical properties for English mode.

### Hebrew / English Language Toggle
`#btn-lang-toggle` in sidebar footer; displays "EN" in Hebrew mode, "HE" in English mode.

In English mode the findings table, severity chips and the dashboard (legend, centre label, risk summary, empty states) are fully translated; some other modules still show Hebrew text.

### `setLang()` Behavior
Sets `lang`/`dir` on `<html>`; translates `data-i18n` elements via `textContent` (XSS-safe); updates `data-i18n-title` tooltip titles; updates toggle label.

### 248 `data-i18n` Attributes
Covering all user-facing labels, buttons, options, section titles, tooltips, placeholders.

### Hebrew Fallback Mechanism
`TRANSLATIONS.he` intentionally empty; key itself is the Hebrew display string.

### UI Language Persistence
`ui-lang` localStorage key; restored on every page load via `setLang(getLang())`.

### PDF Report Language Selector
Hebrew/English in Report Details; persisted in `export-pdf-lang` localStorage.

### Dark / Light Theme Toggle
`data-theme="light"` attribute on `<html>`; persisted in `cspm_theme` localStorage; mesh background adapts to theme.

### Draft Watermark on Unpublished PDF
When exporting a product version PDF whose status is `'draft'`, every page shows a large diagonal faint grey watermark ("טיוטה" in Hebrew reports, "DRAFT" in English reports) centered behind content. The watermark is injected as a separate `<style>` block via `buildReportHtml({ isDraft: true })` and uses `position: absolute` on `.page-section::before` so it is Playwright-safe. Published versions and the standalone Report Builder PDF export never receive the watermark.

### Sidebar Section Group Color Coding
Workspace = blue, Files and Reports = orange, Products = yellow-green; active items inherit group accent color via CSS custom properties.

### Temporary Exception
An editor can mark a finding as excepted for the current report only, from the detail footer or the detail menu. In the next report the same finding arrives as a normal active finding that counts toward risk, with an on-screen reminder banner (not shown in the PDF), and the one-time memory entry is then consumed. The banner and the purple temporary badge survive draft reload, loading a saved version and editing the finding, and clear as soon as the consultant sets a permanent exception. A temporarily excepted finding that reappears is not treated as a regression (zombie) in the regression chapter, and the internal temporary-action markers are removed from ZIP and interactive-HTML exports.

### Acknowledge vs Exclude Findings
A consultant can dismiss a finding in two ways from the finding detail footer. Exclude is the classic exception: the finding stays in the PDF with an approved-exception banner, is counted as "included exceptions" in the summary and is not scored. Acknowledge hides the finding entirely from the PDF, interactive HTML, ZIP bundle and AI summaries and from the risk score, while it stays visible in the builder list (grey badge) and in the CSV and JSON snapshot. Both choices are remembered per product and restored on the next import, and the findings list has separate filters for each kind.
The acknowledged state is fully translated in Hebrew and English, and switching language mid-session immediately retranslates the acknowledged banner, row badges, list and selection counts, the actions menu and the Exceptions panel kind chips without a reload. Counts use proper singular and plural wording, and the notice shown when previously dismissed findings are restored automatically on import reads naturally in both languages for exclude-only, acknowledge-only and mixed cases. The "עוד" menu returns focus to its toggle, Escape closes the reason dialog, and the dismissal controls meet WCAG AA contrast in both themes, including inside dimmed rows. Severity chips, the findings table caption and the findings toasts are also translated, and an open reason dialog keeps its text and moves focus to the reason field when the language is switched while focus was inside it.

### Loose Match Review and Unmatched Memory Warning
When an import restores a remembered exception by rule ID although the finding title changed, the finding gets an on-screen "matched loosely" badge in the list and a banner in the detail pane with a confirm button that clears the mark. After every import (single query, bulk, pipeline) a warning panel at the top of the main area lists remembered exceptions that matched no finding, with their type, subscription, title and reason; editors can remove stale entries from product memory, viewers see the list only, and the panel can be dismissed. Both are screen-only (never in PDF or exports) and switch language live.

### Wiz Vulnerability Import Narrowed to Actionable Findings (BL-38)
Every browser Wiz import of `vulnerabilityFindings` (single query and bulk) always adds `hasExploit`, `hasFix` and `validatedInRuntime` to the Wiz filter on top of the High + Critical severity default (`VULN_ACTIONABLE_FILTERS` in `wiz_service.py`, passed explicitly by the routes in `wiz.py`). There is no UI toggle. End-of-life findings and scheduled pipeline scans are unaffected. The field names were verified against the live Wiz schema.

### Resource-List Cap and Wiz Reference Link (BL-38 follow-up)
After an import, a finding whose Entity / Resource / Principal / Affected Resources technical line has more than 5 resources keeps the first 5 and ends with `ועוד N...`. The full list stays on `finding._resources` so later merges do not lose or double-count hidden resources (`resource-cap.js`, both import paths). When the list is capped a `Reference: <url>` technical line is added with a filtered Wiz portal link (`wiz-reference.js`); the aggregated vulnerabilities finding and every consolidated exposed-secret (SECR) finding (more than one imported secret instance; a single-resource one gets none) always get it, at any resource count (the SECR link opens the Wiz secret-findings view filtered to the rule name, the cloud account and the finding's resources, and is extended when a re-import merges more resources), and the account IDs of the link are taken per subscription name from the imported data first (the account id the Wiz nodes themselves carry), else from the loaded subscription list by name, else from the autocomplete pick only when the picked subscription is that very name, so a stale pick can never attach to a differently named subscription (no ID found: no link). The SECR link writes the finding's Wiz name exactly as it is, in its original case. Vulnerabilities and end-of-life filter on the subscription's external ID, configuration and host-configuration findings on the rule ID plus the subscription's Wiz account ID, issues on a title search. Other finding types get no link. The configuration and vulnerability link formats were confirmed against real portal links; the others follow real Reference links from existing reports.

### Exceptions Overview and PDF Anchors (BL-32, BL-34)
`GET /api/exceptions` returns a `temporary` flag and the Exceptions list shows a purple "זמני" chip for temporary exceptions. The PDF card splitter keeps the `finding-F-xxx` anchor on the first chunk of a split card so treatment-table links resolve; the section heading anchor is `detailed-findings`.

### Add Filter Rule Shortcut on a Finding
The finding detail footer "עוד" menu has "➕ כלל סינון", which opens a dialog (`rule-dialog.js`, event `openAddRuleDialog`) pre-filled from the open finding: rule type (title, category, title + path when the finding has Path / Affected Paths lines, title + resource when it has resources), operator, and the pattern(s) with the finding's paths / resources offered as suggestions. It creates the rule through `addExcludeRule()` in `exclude_rules.js` and refreshes the rule cache. The rule applies to future Wiz imports only. After the rule is created the dialog asks (danger-style confirm, so Enter does not accept) whether to delete the open finding too; "yes" removes it via `removeFinding(finding, false)` in `findings.js` without writing a product-memory `deleted` entry, since the rule already keeps it out of future imports; "no" keeps it. Needs the editor role (the API enforces it).

### Duplicate Exclude Rules
The backend (`POST` and `PUT` on `/api/wizi/exclude-rules`) rejects a rule whose field + operator + pattern equals an existing rule ignoring case, whether that rule is active or disabled, with HTTP 409 `{error:"duplicate", rule}`. The rules form and the finding shortcut check the cached rules first (`findDuplicateRule()` in `exclude_rules.js`): an identical active rule shows "כלל זהה כבר קיים"; an identical disabled rule offers to switch it on (`enableExcludeRule()`), and from the finding shortcut that then continues to the delete-the-finding question. Overlapping but different rules (e.g. a broader starts-with) are not detected.

### Excessive-Access Bulk Severity
The bulk import (and the scheduled pipeline, which shares `build_bulk_filter`) fetches `excessiveAccessFindings` with severity Critical + High, sent as the wrapped filter `{equals: [...]}`. Status is not filtered (all excessive-access findings are open). The single-query import already sends the user's chosen severities in the same wrapped form.

### End-of-Life Reference Link
The single aggregated EOLM finding created by the Wiz import (single query and bulk) always gets a `Reference:` technical line with the Wiz end-of-life view filtered to the imported subscription(s) (same shape as the manual links used in reports: `filters={"cloudAccount":{"equals":[…]}}&groupBy=["VULNERABLE_ASSET"]`). External ids come from the imported items first, else from the loaded subscription list by name, else from a matching autocomplete pick; with no external id there is no link. Unlike the CSPM / HSPM links, which appear only when the resource list is capped, the EOLM link (like the aggregated vulnerabilities link) is unconditional. Built by `eolReferenceLine()` in `wizi.js` using `wiz-reference.js`.

### Reference Links in Scheduled Pipeline Scans
The server scan writes the same `Reference:` line as the browser import (`backend/services/wiz_reference.py`, parity-tested against `wiz-reference.js`): always on the aggregated vulnerabilities finding and on every end-of-life finding, and on a secret finding only when the scan consolidated several secret instances of one name (the link then also lists their resource IDs, up to 40). It is the last technical line, its account IDs come from the Wiz nodes first, else from the account IDs resolved for the scanned subscription, and with none known no line is written. The aggregated vulnerabilities finding also shows at most 5 resource names followed by `ועוד N...`, like the browser.

### End-of-Life Bulk Severity
`build_bulk_filter` fetches `endOfLifeFindings` with severity Critical + High (it used to be Medium and above), like the other query types. Shared with the scheduled pipeline, so pipeline EOL scans narrow too.

### Reference Is Always the Last Technical Line
Across all Wiz-import Reference links (capped-resource findings and EOLM) the `Reference: <url>` line is kept as the last technical-details line: `resource-cap.js` `moveReferenceToEnd()` runs after every cap / merge and moves any `Reference:` line (case-insensitive, including manually added ones) to the end. When a capped re-import attaches a fresh Wiz portal link it replaces only the previous Wiz portal Reference line; other Reference lines (a smart template's advisory or blog link, manual ones) are kept.

### EAPM Smart Templates
Four EAPM templates in the add / edit finding "תבנית מוכנה" dropdown (`findings.js`, flagged `smart`): GCP service account, GCP user, GCP group, AWS role. Picking one while a finding is open rebuilds title, description, impact and recommendations from the data of that finding (`extractEapmData()` / `buildEapmFinding()` in `template-fill.js`): principal (service account email, group or role name), role / policy, unused services and permissions (singular / plural wording), project id and role id (from the Wiz gcloud line or the email domain). Wording follows the remediation type (detach / replace policy / delete an unused role) and a Google default-SA warning is added when relevant. Works with the English Wiz text and the Hebrew rewrites. Unresolved values stay as visible `<PLACEHOLDERS>` and a toast lists them. Id, severity (when editing an existing finding), priority, owner, technical details (including `Reference:`) and policies are kept; original recommendations are replaced. Checked against 68 real EAPM findings: AWS 8/8 and GCP groups fully filled, GCP service accounts 38/47 fully filled (the rest lack a role id in Wiz's text, 3 also a project id for Google-managed accounts). The GCP user variant also takes the display name from the Principal line and the project from Wiz's gcloud line (both real user findings fill completely).

The GCP service account and GCP user templates open their recommendations with three fixed lines (`GCP_ROLE_REVIEW_RECS` in `template-fill.js`): check whether the permission is needed or can be reduced to a more suitable role; consider a custom role when few permissions are needed; the GCP IAM Recommender shows all the listed permissions can be removed. After them come the Google default-SA warning (service accounts only), the user variant's group / Just-in-Time line, and the rebuilt `gcloud` command (detach cases).

### SECR Smart Templates
Five exposed-secret templates in the same "תבנית מוכנה" dropdown (`secret-fill.js`, flagged `smart`, category SECR): Git credentials, private key (incl. SSH), cloud access key (AWS access key, GCP service account key), GCP refresh token, API token / PAT / secret key. `extractSecretData()` / `buildSecretFinding()` read the finding's title and technical details (secret kind, Git repo URL / user / host with the REDACTED password ignored, AWS key id(s) with temporary `ASIA` vs long-lived `AKIA` wording, service account, affected paths, resource and its type, gcloud user email from the path, log vs credential files) and rebuild description, impact and recommendations; the Wiz title is kept when it already fits the variant. Recommendations always end with the Secrets Manager / Key Vault line, add the exact `aws iam update-access-key` / `gcloud iam service-accounts keys delete` command where it applies, a provider-specific revoke hint for tokens, and an image-rebuild line for secrets baked into container images. Unresolved values stay as `<PLACEHOLDERS>` (REPO_URL, ACCESS_KEY_ID, SERVICE_ACCOUNT_EMAIL, SECRET_NAME). Checked against the 83 SECR findings in the latest saved report of each product (Weak Password excluded): all fill completely. VPC NACL and Shielded VM were not templated because they are exclude-filter rules.

After a single or bulk Wiz import, a popup "החלת תבניות חכמות" (`offerSmartTemplates()` in `wizi.js`, replacing the old AI-improver confirm there) offers to rewrite the newly imported EAPM / SECR findings from the templates. `planTemplates()` in `apply-templates.js` picks the variant per finding and only counts findings a template fills completely (no `<PLACEHOLDER>` left); the title and technical details are kept, because product memory and exception rules match by title; description, impact and recommendations are replaced. The AI recommendation improver is no longer asked after import; it stays available from the findings page ("שיפור המלצות לנבחרים / להכל"). On the draft v1.3 of the `test` product all 39 EAPM and 14 SECR findings are planned.

### Smart Templates v4 (internet exposure, Kubernetes, aggregated vulnerabilities, unused service accounts)
Six more smart templates for findings that used to keep Wiz's raw English text: an internet-facing container with a named vulnerability (with a short built-in explanation for known vulnerabilities such as Broccoli2Shell), an internet-facing resource with an initial-access vulnerability and sensitive-data access, a pod with a sensitive host mount, a namespace without a Pod Security Standards level, the aggregated "multiple vulnerabilities with high and above severity" finding, and an unused GCP service account (delete it, with disable-then-delete commands; Google's own default accounts get two extra warnings). They appear in the "תבנית מוכנה" dropdown and in the post-import "החלת תבניות חכמות" popup, work for any product, and only rewrite a finding when every value is found in it. No smart template writes a link in the description, impact or recommendations. Reference links (the advisory, the initial-access or PSS page, or the source of a known vulnerability) are added only to the technical details as "Reference:" lines, and only when the finding itself carries them (or the built-in known-vulnerability list does); nothing is added twice. The GCP "excessive access for a user" template now states the organisation policy (permissions only to a group or service account), and the aggregated-vulnerabilities description lists image names without the registry path.

### Clickable Links in Findings and Reports
Web addresses and markdown links in a finding's description, impact, technical details and recommendations are clickable in the finding detail pane (opens a new tab) and in the HTML / PDF report. In the report the technical details never hide the "Reference:" lines behind the 12-item cap, and the "for the full details" notes (the 12-item cap note and the cut resource-list note) never repeat the link: when the finding has a Reference line they point to it ("see the Reference line") so each link appears once per finding; only a finding without any Reference link keeps the old "log in to Wiz" wording. A web address is shown as a short link name instead of the long text: "Open in Wiz" (Wiz portal links), "Wiz Threat Center Advisory", "Wiz Blog", "Wiz Docs", "Kubernetes docs", otherwise the site name; the full address stays behind the link and in its tooltip (never with a password or user name), and the name follows the interface language in the app and the report language in the report. A link written in markdown keeps the text its author gave it. The finding text itself, the Excel / CSV export and the edit boxes still hold the full address, but the printed PDF no longer shows it as text. Because the link text is short, the special page-break rule for very long Reference lines was removed.

Imports also changed: unused Google default service accounts (remediation "delete the account") are filtered out automatically in the single-query import, the bulk import and the server-side pipeline scan, and counted in the existing "filtered by rules" toast (excessive-access findings of default accounts and unused custom accounts are kept). Service-account technical details are now written as "Principal: <email>" plus a "Project:" line only when Wiz's name carried a project, in the browser import and in the server-side pipeline scan alike.

### Edit an Exclude Rule
Each row of the filter-rules table has an "ערוך" button. It loads the rule into the add-rule form (field, operator, pattern(s) - including the two patterns of title + resource / title + path - and the active checkbox), highlights the row, and turns the add button into "שמור שינויים" with a "ביטול עריכה" button. Saving sends `PUT /api/wizi/exclude-rules/<id>`; the server validates the field / pattern combination and rejects an edit that would duplicate another rule (the form shows "כלל זהה כבר קיים" and stays in edit mode). A legacy plain `path` rule gets a temporary option in the field select while it is edited. Deleting the rule being edited leaves edit mode.

### Audit Log
Administrators see an append-only record of who published or deleted reports and products, added or removed exceptions and acknowledgements, changed filter rules or user roles, and ran a backup or restore. The log is a tab in the admin page with filters (user, action, entity, dates), newest-first paging and an expandable details view. Entries are kept permanently and cannot be edited or deleted from the application. Temporary exceptions that are used up by the next import, and stale remembered entries that the user drops, are logged as their own "temporary exception consumed" action (system-generated, not a user removal), and the log can also be filtered by product. Each entry also records the source IP address and browser (User-Agent) of the request, shown in the expandable details row, and the log can be filtered by exact IP address; system-generated entries have neither. Limitation: a finding deletion is only recorded for Wiz-sourced findings (those remembered in Product Memory); deleting a manually created finding is not audited.

Note (BL-31): removing the exception of a pipeline-sourced merged finding clears its sibling subscription entries silently; only the exact entry is logged as one `exception.remove` event.

### Priority Default from Severity
A new finding gets a treatment priority from its severity (critical, high, medium, low) on every creation path: manual form and template dropdown, Wiz single and bulk import, pipeline scans, and JSON or CSV import. A priority already set (including custom text) is never overwritten; changing severity in bulk moves the priority only if it was empty or still the old default.

### XLSX Export
From the export panel, an XLSX button downloads the findings as a formatted Excel table: Hebrew headers in the same order as the CSV export, severity-sorted, colour-coded severity cells, filters, a frozen header row and a right-to-left sheet. List fields appear one item per line, cells that could be read as formulas are neutralised, and acknowledged findings are left out. CSV export and import are unchanged.

### Pipeline Product Name Opens History
In the pipeline dashboard each product name is a link-styled button. Clicking it (or pressing Enter or Space) switches to the Products tab and opens that product's version timeline, even if the Products page was never opened. An unknown product shows an error message instead.

### Return to Findings After Edit
Saving or cancelling the edit of an existing finding returns the user to the findings list, with the scroll position, filters, sort and selection as they were; the detail pane shows the updated finding. Adding a new finding behaves as before and stays on the form.

### Interactive HTML Export: Category Filter and Severity Sort
Readers of the downloaded interactive HTML report can filter findings by category using toggle chips (All plus each category in the report, with live counts, multi-select) and sort by severity, Critical to Info by default with a button to reverse. Filters combine with the existing search, severity and exceptions controls; a result count and empty state update live.


### Real Sign-Out, Sign Out Everywhere and Temporary Password Expiry
Signing out now ends every session of that user on the server, so a copied or stolen session cookie stops working too; changing a password, an admin password reset, a role change and restoring a backup do the same. Admins have a "Sign out everywhere" action on each user row in Admin > Users, and every user has "Sign out of other devices" in the profile menu (this session stays signed in); both are recorded in the audit log. A temporary password set by an admin now expires after 72 hours, and the sign-in page tells the user to ask an admin for a new one.

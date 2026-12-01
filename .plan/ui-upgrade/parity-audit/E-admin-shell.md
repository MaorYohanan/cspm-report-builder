# Parity audit: E. Admin, auth, global shell, i18n, settings

Audited 2026-12-01, read-only. Legacy source read first (admin.js, admin-theme.js, i18n.js, ui.js, core.js, main.js, audit-log.js, index.html shell, templates/admin|login|auth_error.html, backend admin.py/auth.py/files.py/ai.py, auth_service.py, audit_service.py, app.py auth gate), then the new code. Abbreviations: `fe/` = `frontend/src/`; screens = `fe/screens/`. Every "New location" below was opened in code, not taken from parity.md.

Facts that shape everything: (1) the new UI makes ZERO network calls (grep `fetch(|/api/` in `fe/` = no match); role, user, state and data all come from `?role=` / `?state=` and fixtures, so every backend route is "unconsumed" today. (2) Legacy `templates/login.html` is dead: `/auth/login` only redirects (auth.py:37-42, no `render_template("login.html")` anywhere). (3) Governance screens (exceptions, filter rules, memory) have their legacy source in other audit groups (B, D); here they only get a backing spot-check.

## Summary

Capability table: 100 legacy capabilities. Counts (grep-derived from the table): COVERED 34, COVERED-DIFFERENTLY 39, DROPPED-DOCUMENTED 1, MISSING 20, CLAIMED-BUT-ABSENT 6. NEW-WITHOUT-BACKING: 38 items (section near the end). Unconsumed backend appendix: 73 route handlers in 63 rows.

Top 5 risks
1. Audit log vocabulary and fields are invented. Of the 16 real action keys (audit-log.js:27-44) only `user.role_change` exists in the new label set; entity types `system`, `version`, `exclude_rule` have no label; `role` and `outcome` (denied/error) are not in the API and never recorded; the backend does NOT audit user create/delete or template CRUD although new labels and copy imply it. The screen would render raw ids and `undefined` group/entity labels on real data.
2. No identity/session layer. No `/api/me` client, no `oauth_enabled=false` mode (legacy: no user block, no gating, auth_service.py:84), no 401/403/429 handling, role comes from `?role=`. Auth error reasons (domain / unauthorized / forbidden / invalid / unknown) collapse to one message and a fake error code (Login.tsx:40).
3. Persistence regressions with cosmetic stand-ins: autosave + restore + beforeunload (`cspm_report_autosave`), report defaults (`cspm_report_defaults`), AI model picker (`cspm.aiModel`) and AI availability gating (`/api/health`) are absent or not persisted; `SaveStatus` shows a hard-coded "saved" time (useShellChrome.tsx:23-28).
4. Backup/restore copy promises things the server cannot do: "up to 500 MB" (Flask caps the request at 50 MB, app.py:259), "every session is invalidated / you are signed out" (the server step is a no-op, admin.py:152-163), 6-step progress, row-count preview, last-backup info (no API). Also a 30/min/IP rate limit (app.py:272-358) will break the new bulk bars (library, rules, memory) that fire N mutating calls.
5. Data-model drift: `CATEGORIES` has 8 values, backend and legacy have 9 (NEXP missing, fe/mocks/types.ts:10), so NEXP templates and findings cannot be modelled; template fields priority/owner/technical/policies and the "{resource} placeholders" hint have no backing (org templates are plain text, findings.js:911-921).

## Capability table

Status legend: C = COVERED, CD = COVERED-DIFFERENTLY, DD = DROPPED-DOCUMENTED, M = MISSING, CBA = CLAIMED-BUT-ABSENT. The Status column spells it out.

### A. Users

| # | Legacy capability | Legacy ref | New location | Status | Note |
|---|---|---|---|---|---|
| 1 | List users: email, role badge, role select, remove | admin.js:44-73; auth.py:128-136 | screens/admin/Users.tsx:115-198 | COVERED-DIFFERENTLY | adds name, last sign-in, status columns the API does not return (id, email, role, created_at). created_at is not shown |
| 2 | Empty list text and load-error text | admin.js:47,57 | Users.tsx:233-236; StateGate error banner | COVERED | |
| 3 | Add user: email + role (default Editor), trim, empty-email message, clear field, reload | admin.js:75-95; admin.html:324-334 | Users.tsx:67-78, 210-231; users.ts:23-31 | COVERED | client regex is stricter than server (server only needs "@", auth.py:146); duplicate pre-check mirrors 409; server lowercases email |
| 4 | Green/red inline status line for every action | admin.js:25-28 | toasts (Users.tsx:77,95,112) | COVERED-DIFFERENTLY | server error strings are English here ("User already exists") but Hebrew in backup; need a code-to-i18n map |
| 5 | Change role from a select, immediate PATCH, list reloaded on failure | admin.js:97-110,472-479 | Users.tsx:80-96,139-145 | COVERED-DIFFERENTLY | confirm dialog with effect text added (better) |
| 6 | Cannot change your own role (server 400) | auth.py:175-177 | users.ts:15; Users.tsx:134-148 (locked select + reason) | COVERED | |
| 7 | Delete user with danger confirm | admin.js:112-129 | Users.tsx:98-113 | COVERED | |
| 8 | Cannot delete yourself (server 400) | auth.py:195-196 | users.ts:15; Users.tsx:186-195 | COVERED | |
| 9 | Server refuses last-admin removal / demotion (parity.md claim) | not in auth.py (only the self rule) | users.ts:17 | CLAIMED-BUT-ABSENT | the claim is about the server; it only blocks "self". Guard is harmless but redundant. In OAuth-off or APP_TOKEN mode there is no session email, so no self rule applies |
| 10 | Role vocabulary Admin / Editor / Viewer, hierarchy viewer<editor<admin | auth_service.py:23; admin.js:6 | scr.ga.role.*, RoleHelp.tsx | COVERED | RoleHelp text matches route gating; says nothing about product/version delete being admin-only (products.py) |

### B. Organisation templates

| # | Legacy capability | Legacy ref | New location | Status | Note |
|---|---|---|---|---|---|
| 11 | List templates: name, category badge, active badge | admin.js:138-167 | Templates.tsx:112-166 | COVERED-DIFFERENTLY | extra columns title, created-by (no backing) |
| 12 | Create template: name, category, severity, title, description, impact, recommendations; UI demands name+title+description | admin.js:169-201 | TemplateDrawer.tsx:90-128 | COVERED-DIFFERENTLY | description is optional now (matches server: only name, title, category, severity required, auth.py:295-302). Legacy UI rule dropped silently |
| 13 | Category list: 9 values incl. NEXP | admin.html:361-369; auth.py:28; models.py:129 | fe/mocks/types.ts:10 `CATEGORIES` (8, no NEXP); TemplateDrawer.tsx:95; Templates.tsx:208 | MISSING | NEXP cannot be chosen, filtered or displayed; also affects dashboard category colours in legacy ui.js:380-390 |
| 14 | Severity list (UI 4 values; server also accepts info) | admin.html:375-378; auth.py:29 | TemplateDrawer.tsx:98; types.ts:9 (5 values) | COVERED | superset equals server |
| 15 | Edit inline, one edit at a time, Save / Cancel | admin.js:237-336 | TemplateDrawer + unsaved-changes confirm (TemplateDrawer.tsx:42-46) | COVERED-DIFFERENTLY | improved |
| 16 | Activate / deactivate | admin.js:203-216 | Templates.tsx:80-83,137 | COVERED | |
| 17 | Delete template with danger confirm | admin.js:218-235 | Templates.tsx:85-90 | COVERED | |
| 18 | Name must be unique (server 409, exact match) | auth.py:304-309,354-362 | templates.ts:45 (case-insensitive, trimmed) | COVERED-DIFFERENTLY | UI stricter than server: a name differing only by case is accepted by the API but blocked here. No length validation server-side (PG would 500 over 200/500 chars); UI checks 200/500 (good) |
| 19 | Active org templates reach every role's finding-form picker | findings.js:904-935; auth.py:240-255 | drawer "picker preview" (TemplateDrawer.tsx:137-163); picker itself is report-core | COVERED-DIFFERENTLY | legacy maps only name, category, severity, title, description, impact, recs; picker preview matches the star-prefixed look. Bug B2 is already fixed (endpoint is `/api/templates/active`) |

### C. Backup and restore

| # | Legacy capability | Legacy ref | New location | Status | Note |
|---|---|---|---|---|---|
| 20 | Download backup: button disabled + label, filename from Content-Disposition, error message | admin.js:342-385; admin.py:249-309 | admin/_parts/BackupPanel.tsx:27-41,91-99 | COVERED-DIFFERENTLY | mock: no file is produced; fake progress bar (real call is one blocking GET); preview name `cspm-backup-YYYYMMDD-HHMMSS.zip` (IL tz) vs real `cspm-backup-YYYY-MM-DD-HHMMSS.zip` (UTC, admin.py:294-295) |
| 21 | Backup scope: 7 tables + backup_info.json; audit log excluded | admin.py:42-50,275-289 | BackupPanel.tsx:46-62; mocks BACKUP_ENTITIES | COVERED | entity list matches `_MODELS` |
| 22 | Restore: pick file, `.zip` check, danger confirm, busy label, success, reload users/templates | admin.js:387-452 | RestorePanel.tsx:24-250 | COVERED-DIFFERENTLY | type-to-confirm `RESTORE` added (better); "Sign in again" button after success |
| 23 | Server restore validation: <=100 files, expected files, no traversal / symlink, <=500 MB uncompressed, metadata, row-count verify, full rollback | admin.py:114-149,339-434 | backup.ts:25-37 (verdict derived from file name) | COVERED-DIFFERENTLY | real validation stays server-side; the 7 reject reasons match the server |
| 24 | Upload size limit | app.py:259 (`MAX_CONTENT_LENGTH` 50 MB) | backup.ts RESTORE_LIMITS 500 MB; RestorePanel.tsx:114 `maxSize`; ext-governance-admin.ts:173 | CLAIMED-BUT-ABSENT | the 500 MB is the uncompressed sum; the upload is capped at 50 MB, so a 60 MB zip is a 413 before any validation. admin.py comment says 100 MB (stale) |
| 25 | Restore invalidates all sessions / signs everyone out | admin.py:152-163 (no-op, logs only) | scr.admin-backup.restore.warn.sessions, step.sessions, done.body | CLAIMED-BUT-ABSENT | signed-cookie sessions survive; a user is only kicked out if their email vanished from the restored `users` (auth_service.py:106-113). The admin who restores usually stays signed in |
| 26 | `system.backup` / `system.restore` audit events | admin.py:227-233,298 | audit labels `backup.create` only | MISSING | no label for the real keys |
| 27 | Server error messages (Hebrew only) | admin.py:121-147,309-440 | none | MISSING | UI is he/en; need error codes, not Hebrew sentences |

### D. Audit log

| # | Legacy capability | Legacy ref | New location | Status | Note |
|---|---|---|---|---|---|
| 28 | Admin-only audit tab/page | admin.html:314,440; admin.py:236-237 | admin/AuditLog.tsx:40-46 `AdminGate` | COVERED | |
| 29 | Filter by actor (exact text) | audit-log.js:16; audit_service.py:249-252 | AuditLog.tsx:209-215 (Select of actors in fixtures) | COVERED-DIFFERENTLY | server pages <=100 rows and has no facet endpoint; actors include `system`, `anonymous`, `app-token` (audit_service.py:97-108) |
| 30 | Filter by action (exact text) | audit-log.js:17 | AuditLog.tsx:216-225 (MultiSelect, options from loaded rows) | COVERED-DIFFERENTLY | server accepts one `action`; multi-select needs a list parameter |
| 31 | Filter by entity type | audit-log.js:21 | AuditLog.tsx:226-232 | COVERED-DIFFERENTLY | options come from fixtures |
| 32 | Filter by entity id | audit-log.js:22; admin.html:466 | none | MISSING | parity.md section 6 never lists it |
| 33 | Filter by product id | audit-log.js:23 | AuditLog.tsx:233-239 | COVERED-DIFFERENTLY | options only from products seen in the data; `?product=` deep link is new |
| 34 | Filter by source IP (exact, maxlength 64) | audit-log.js:24; admin.html:474 | AuditLog.tsx:240-242 | COVERED | filter fires per keystroke once wired: debounce |
| 35 | Date range (UTC day, inclusive end) with "start is after end" message | audit-log.js:86-95; audit_service.py:253-261 | AuditLog.tsx:258-263; audit.ts:42-59 presets | COVERED-DIFFERENTLY | no from>to validation (empty result instead); days computed in Asia/Jerusalem (audit.ts:23), server uses UTC days |
| 36 | Apply on submit, Reset button | audit-log.js:324-328 | live filtering; ResultsBar clear | COVERED-DIFFERENTLY | |
| 37 | Paging 25/page, prev/next, "page X of Y", total | audit-log.js:278-304; admin.js:535 | AuditLog.tsx:35,280 `Pagination` | COVERED-DIFFERENTLY | client-side over the whole set; real API is server-paged (max 100) |
| 38 | Newest first (timestamp desc, id desc) | audit_service.py:270-272 | AuditLog.tsx:84 default sort time desc | COVERED | only the time column is sortable |
| 39 | Columns: time, actor, action label, entity type, entity id, product | audit-log.js:225-244 | AuditLog.tsx:109-178 | COVERED | + role, outcome, IP columns |
| 40 | Expand row: action key, source IP, user agent, details JSON | audit-log.js:246-270 | admin/_parts/AuditDetails.tsx:11-60 | COVERED-DIFFERENTLY | summary + JSON + copy; see #41, #42 |
| 41 | Raw action key shown in the expanded row | audit-log.js:259-268 | none | MISSING | |
| 42 | User-Agent shown in the expanded row | audit-log.js:269; audit_service.py:136-154 | none | MISSING | forensic field; stored sanitised |
| 43 | Action labels for the 16 real keys (he + en) | audit-log.js:27-44 | i18n scr.admin-audit.action.* (17 mock keys) | CLAIMED-BUT-ABSENT | only `user.role_change` overlaps; 15 real keys fall back to the raw id; group labels `scr.admin-audit.group.<prefix>` for `version`, `exception`, `exclude_rule`, `system` are undefined (AuditLog.tsx:221) |
| 44 | Entity type labels | audit-log.js (raw) | scr.admin-audit.entity.* (8 keys) | MISSING | real types: system, user, product, version, finding, exclude_rule. `report`, `product_version`, `rule`, `template`, `backup` do not exist in the backend |
| 45 | Time shown in viewer local zone, locale per UI language, raw value as tooltip; naive ISO treated as UTC | audit-log.js:143-152,230 | format.ts:6-24 (hard-coded Asia/Jerusalem) | COVERED-DIFFERENTLY | mock timezone; tooltip dropped |
| 46 | Loading, empty, error + Retry; stale responses ignored | audit-log.js:97-139; admin.js:548-562 | StateGate + retry | COVERED | the out-of-order guard (`auditRequestSeq`) must be re-implemented with real fetches |
| 47 | Help text: finding deletions are logged only for Wiz-origin findings (in product memory); log is append-only | admin.html:481 | scr.admin-audit.note (append-only only) | MISSING | the coverage caveat is lost; users will assume every deletion is logged |
| 48 | Panel direction follows UI language | audit-log.js:306-316 | whole app RTL/LTR | COVERED | |
| 49 | Details sanitised server-side (secret keys dropped, tracebacks redacted, bidi/control chars stripped) | audit_service.py:60-90,111-116 | n/a | COVERED | server side, unchanged |

### E. Auth, session, roles

| # | Legacy capability | Legacy ref | New location | Status | Note |
|---|---|---|---|---|---|
| 50 | `/api/me` at load: show email in the sidebar, tooltip "email (role)" | main.js:30-48 | profile name hard-coded 'דנה כהן' (screens/_layouts/PageLayout.tsx:168); role from `?role` (_lib/useScreenState.ts:35-42) | MISSING | no session client; `/api/me` returns only email + role (no display name) |
| 51 | Admin gear link visible only to admins when OAuth is on | main.js:42-45; index.html:170 | Sidebar `adminOnly` (kit/layout/Sidebar.tsx:126) | COVERED-DIFFERENTLY | role is a URL param in the mock |
| 52 | OAuth-disabled mode: `{oauth_enabled:false}`, no user block, `require_role` is a no-op, everyone is admin | auth.py:105-106; auth_service.py:84-85 | none; role defaults to admin, Sign out always shown | MISSING | local-dev and APP_TOKEN-only deployments need this branch |
| 53 | Sign out link `/auth/logout` | index.html:171; auth.py:75-78 | ProfileMenu onLogout -> `navigate('/mock/auth/login')` (PageLayout.tsx:171) | COVERED-DIFFERENTLY | must be a full-page navigation to `/auth/logout` |
| 54 | `/auth/login` straight to Google (login.html never rendered) | auth.py:37-42; templates/login.html (dead) | screens/auth/Login.tsx | COVERED-DIFFERENTLY | legacy has no landing page: this is new behaviour (also after logout the old flow silently re-logs in when the Google session is alive) |
| 55 | Auth error reasons: domain, unauthorized, forbidden, invalid, unknown (distinct Hebrew copy, HTTP 403) | auth.py:81-92; auth_error.html | Login.tsx:36-43 (single message, fake code `auth_error=access_denied`); AccessDenied = role case only | MISSING | 4 of 5 reasons undistinguished; "your domain is not allowed" vs "not on the list" matter for support |
| 56 | Forbidden page offers "back to app", others "back to login" | auth_error.html:15-19 | auth/_parts/AccessDeniedCard.tsx:72-86 | COVERED-DIFFERENTLY | |
| 57 | Role gating: 401 JSON for API, 403 for low role, redirect for pages | auth_service.py:99-119; app.py:330-353 | StateGate / `?role` only | MISSING | no handler for 401 (redirect to /auth/login) or 403 (access-denied / toast) |
| 58 | Role re-read from DB on every guarded request; session 8 h | auth_service.py:105-115; app.py:95 | none | MISSING | SPA must refresh `/api/me` on 403 / focus; copy "hidden from the next sign-in" (users i18n role.effect.viewer) is wrong, demotion is immediate |
| 59 | Rate limit 429 on POST/PATCH/DELETE (30 / 60 s / IP) | app.py:272-302,355-358 | none | MISSING | bulk bars issue N calls (see gap 10) |
| 60 | APP_TOKEN bearer, and `?token=` on GET downloads | app.py:305-323 | n/a | COVERED | server side; Library download links must keep `<a href>` GETs |

### F. Theme, language, i18n

| # | Legacy capability | Legacy ref | New location | Status | Note |
|---|---|---|---|---|---|
| 61 | Theme toggle dark/light, persisted `cspm_theme`, icon swap, default dark | ui.js:6-27 | ProfileMenu.tsx:86-90; lib/prefs.ts | COVERED-DIFFERENTLY | 3 themes + auto, key `cspm2_theme`; legacy value read once, default flips to light, no write-back while both UIs coexist |
| 62 | Admin page applies stored theme | admin-theme.js:3 | admin is inside the shell | COVERED | |
| 63 | Language toggle EN/HE, persisted `ui-lang`, sets `lang` + `dir`, re-render on change | i18n.js:867-926; main.js:19-28 | ProfileMenu.tsx:96-99; prefs.ts:110-120 `applyToDocument` before first render | COVERED | `cspm2_lang` with one-time migration |
| 64 | Translation mechanism: Hebrew string is the key, fallback he then key | i18n.js:934-939 | i18n/index.ts typed catalogues, compile-time he/en key parity (index.ts:43-49), catalogues.test.ts | COVERED | stronger than legacy |
| 65 | Parameters and plurals: tFormat `{n}`, countPhrase | i18n.js:947-963 | `translatePlural` via Intl.PluralRules, interpolate | COVERED | |
| 66 | Static markup translation (`data-i18n`, `-title`, `-placeholder`, `-aria-label`) | i18n.js:889-913 | n/a (React) | COVERED | |
| 67 | Locale formats for dates and numbers | audit-log.js:150 | i18n/index.ts:72-82 | COVERED | |
| 68 | Server-originated strings (Hebrew admin errors, English users/templates errors, Hebrew auth_error page) | admin.py, auth.py:85-89,147-196 | none | MISSING | needs `code` field on API errors or a per-route map; `/auth/error` stays server HTML unless hosted by the SPA |
| 69 | `ui-lang` default 'he', RTL page chrome | i18n.js:875,887 | prefs.ts:33 default he | COVERED | |

### G. Global shell chrome

| # | Legacy capability | Legacy ref | New location | Status | Note |
|---|---|---|---|---|---|
| 70 | Sidebar collapse persisted `cspm_sidebar_collapsed` | ui.js:29-46 | PageLayout.tsx:97 `cspm2_sidebar` | COVERED-DIFFERENTLY | old key not migrated (trivial) |
| 71 | Accordion of three sections, keyboard collapse (a11y) | ui.js:134-228 | flat 6-item nav + SectionTabs | DROPPED-DOCUMENTED | navigation-map.md; reason sound (routes + tabs replace panes) |
| 72 | Active tab remembered (`cspm_active_tab`), default Pipeline | findings.js:708-745; ui.js:222 | URL routes; landing Overview; "Current report" remembers last step in sessionStorage (_layouts/nav.ts:35-66) | COVERED-DIFFERENTLY | |
| 73 | Content title per tab | findings.js:690-726 | PageHeader / topbar | COVERED | |
| 74 | Brand click goes to dashboard | findings.js:764-770; index.html:76 | Sidebar.tsx:134-143 (not a link) | MISSING | low; make the brand a link to Overview |
| 75 | "New report" button with environment label under it | index.html:84-87 | overview/Overview.tsx:54-87; report/Details.tsx:132 | COVERED-DIFFERENTLY | not global any more |
| 76 | Findings count badge, scan-overdue badge on nav | ui.js:259-263; index.html:99,131 | PageLayout.tsx:79-80 | COVERED | mock counts; BL-27 toast on overdue not in new shell |
| 77 | 4-step progress bar with tooltip checklist, env label | ui.js:264-301 | step strip / readiness model | COVERED-DIFFERENTLY | B5 (`cspm_has_exported` never cleared) is fixed by design |
| 78 | Shortcuts overlay: `?` toggles, button, Esc, outside click; ignored inside inputs | ui.js:230-255 | RootLayout.tsx:16; app/ShortcutsDialog.tsx | COVERED | |
| 79 | Shortcut list: ?, J/K, E, D, Ctrl+Enter, Ctrl+V paste evidence, left/right tabs | index.html:22-28 | mocks/shell.ts:30-45 | COVERED-DIFFERENTLY | Ctrl+V and arrow-key tabs not listed (both features exist: FileDropZone paste, DetailTabs.tsx:142) |
| 80 | J/K/E/D findings table navigation (leaked to other tabs, B5) | findings.js:1316-1350 | report workspace (scoped) | COVERED | owned by group A |
| 81 | Ctrl+Enter submits the finding form | findings.js:1292-1302 | report FindingForm | COVERED | group A |
| 82 | Toasts: 30 s, max 5, close button, polite live region | core.js:26-56 | kit/overlays/toastStore.ts:25-27; ToastHost.tsx | COVERED | same constants |
| 83 | Toast container moved into the fullscreen element | ui.js:539-550 | none | MISSING | only matters if the findings "Expand" fullscreen returns (not in new design) |
| 84 | Styled confirm: Enter confirms unless danger, Esc / backdrop cancel, focus on confirm | core.js:58-124 | kit/overlays/DialogHost.tsx:42-96 | COVERED-DIFFERENTLY | danger dialogs focus Cancel (better) |
| 85 | Animated mesh canvas background | ui.js:48-132 | none | MISSING | decorative; drop with a written reason (CPU, reduced-motion) |
| 86 | Autosave: 500 ms debounce, 10 s interval, save on unload, click indicator to save, quota error toast, restore on load | export.js:504-579,1428 | kit/layout/Topbar.tsx:82-112 `SaveStatus`; useShellChrome.tsx:23-28 | CLAIMED-BUT-ABSENT | report-core parity.md:27 says "placed": it is a presentational component with a fixed sample time; nothing persists or restores. Error + retry variant exists |
| 87 | Report defaults save / load / clear (`cspm_report_defaults`) | export.js:581-644 | report/Details.tsx defaults menu | CLAIMED-BUT-ABSENT | report-core parity.md:34 admits "component state only" |
| 88 | AI model picker populated from `/api/health`, persisted `cspm.aiModel`, saved-if-valid -> server default -> first | export.js:1124-1160 | none (plan G10 puts it in the profile menu; ProfileMenu.tsx has no entry) | MISSING | |
| 89 | AI features gated by `/api/health` `ai_enabled` | export.js:1130-1131,1161-1165 | none; AI actions always shown (report-core `scr.report.ai.*`) | MISSING | |
| 90 | System version badge in report details | findings.js:1463-1466 | report/Details.tsx (field systemVersion, read only) | COVERED | |
| 91 | BL-24 unmatched-memory panel after import: dismiss, per-row remove, viewer cannot drop, focus handling, language re-render | ui.js:553-664 | gov-memory StaleCleanupBanner; wiz-import memory result | COVERED-DIFFERENTLY | inline post-import panel gone; owned by groups B/D |
| 92 | BL-12 temporary-action modal | ui.js:433-480 | report "D" dismiss menu | COVERED-DIFFERENTLY | group A |
| 93 | Security helpers `isValidDataUrl` / `sanitizeDataUrl` for cover and evidence images | core.js:14-24 | none (`data:image`, `dangerouslySetInnerHTML`: no matches in fe/) | COVERED | React escapes by default; image data URLs are rendered via blob/object URLs, re-check when evidence upload is wired |

### H. Library (server files, legacy tab "קבצי שרת")

| # | Legacy capability | Legacy ref | New location | Status | Note |
|---|---|---|---|---|---|
| 94 | List saved states (client, report date, size) | export.js:978-1015; files.py:83-105 | library/_parts/FilesPane.tsx (states tab) | COVERED-DIFFERENTLY | API returns id, filename, client, reportDate, size, corrupted; UI shows name, product, version, owner, date: all but size have no backing; client and reportDate are no longer shown |
| 95 | Load a saved state into the editor | export.js:1065-1075 | library/Library.tsx:102-107 | COVERED-DIFFERENTLY | confirm added; disabled for viewers although `download-state` is viewer-level |
| 96 | List outputs (filename, type, size; page_size default 100, max 200) | export.js:1018-1054; files.py:132-168 | FilesPane.tsx (outputs tab) | COVERED-DIFFERENTLY | legacy never paged past the first 100; no created date in API |
| 97 | Download state / output via `<a href download>` | export.js:997,1037 | Library.tsx:118 (toast only) | COVERED-DIFFERENTLY | mock |
| 98 | Delete state / output with danger confirm | export.js:1077-1103; files.py:108-118,171-180 | Library.tsx:83-100 incl. bulk | COVERED | bulk is new (rate limit) |
| 99 | Upload a state JSON | export.js:957-975; files.py:41-66 | Library.tsx:36-57 UploadCard | COVERED-DIFFERENTLY | accepts `.csv` too (server only accepts JSON, 400 otherwise); 20 MB client cap vs 50 MB server |
| 100 | Output files auto-deleted after CLEANUP_DAYS (default 30) | app.py:456-480 | Library.tsx:120-125 banner; FilesPane.tsx:12-20 countdown | COVERED-DIFFERENTLY | cleanup runs only at server start, uses file mtime, and the days are env-configurable; per-row "days left" has no API and "deleted after 30 days" can be false |

Not tabulated (belongs to other groups, noted for completeness): Save-to-server button and its filename prompt (Export, export.js:937-954; the server names files `state_<id>.json`, so a user-chosen name has no backing); wizi presets key `cspm_wizi_presets`; `export-pdf-lang`, `export-golden5-enabled`, `export-severity-sort-enabled` (none of these four keys appear in `fe/`).

Totals line (grep-derived over the 100 table rows above): COVERED 34, COVERED-DIFFERENTLY 39, DROPPED-DOCUMENTED 1, MISSING 20, CLAIMED-BUT-ABSENT 6 (sum 100). CLAIMED-BUT-ABSENT rows: #9, #24, #25, #43, #86, #87.

## Gaps to fix

Numbered, most severe first. Resolution tags: ADD (add control / behaviour), DROP (drop with reason), DEFER, ASK (backend or DB change: needs the user).

1. HIGH. `CATEGORIES` lacks NEXP (types.ts:10, 8 vs 9 in models.py:129 and admin.html). ADD NEXP to the type, badges, template drawer, filters and fixtures; add a test that the list equals `_VALID_CATEGORIES`.
2. HIGH. Audit vocabulary invented (#43, #44). ADD labels for the 16 real actions (`version.publish`, `version.delete`, `product.delete`, `finding.delete`, `exception.add|temporary|acknowledge|remove|temporary_consumed`, `exclude_rule.create|update|toggle|delete`, `user.role_change`, `system.backup`, `system.restore`) and real entity types (system, user, product, version, finding, exclude_rule); unknown key falls back to the raw key with an "Other" group (today `t()` of a missing key returns `undefined`, AuditLog.tsx:103-107,221,143). Delete the 16 invented ids from fixtures.
3. HIGH. Audit fields without backing: `role` (stored as `actor_role` but omitted by `event_to_dict`, audit_service.py:217-229), `outcome` denied/error (never recorded; 403s are not audited), `details` is JSON-or-text-or-null (fixtures use a string), `source_ip` is null for system events (fixture type is non-null), actor can be `system` / `anonymous` / `app-token`. ASK: expose `actor_role` and decide whether to record denials; otherwise DROP the role line and outcome badges.
4. HIGH. The backend does not audit user create/delete or template create/update/delete/toggle (only `user.role_change`, auth.py:183). The new copy "Actions they performed stay in the audit log" is true; the fixtures and filter options for `user.create`, `template.*` imply events that do not exist. ASK: add `record_event` calls (admin writes should be audited) or drop those labels.
5. HIGH. Session layer missing (#50-#58). ADD a `useSession()` fed by `/api/me` at boot: email, role, `oauth_enabled`; hide Sign out and gating when OAuth is off; global 401 -> full navigation to `/auth/login`; 403 -> access-denied / toast; refresh on 403 and on window focus (role demotion is immediate server-side). Remove `?role` / `?state` from the production build (keep behind `DEMO_TOOLS`).
6. HIGH. Autosave / restore / unload save missing (#86). ADD a real draft persistence design before Phase 3 (storage key, debounce, quota error state, restore prompt on load, manual save from the indicator); keep reading `cspm_report_autosave` so users lose nothing (plan ui-upgrade.md:191 promises it). SaveStatus must be fed by real state, not a fixture time.
7. HIGH. Restore upload limit is 50 MB, not 500 MB (#24). ADD correct `maxSize` and copy (50 MB compressed / 500 MB expanded), or ASK to raise `MAX_CONTENT_LENGTH` on the restore route only.
8. MED. "Everyone is signed out" is false (#25). Fix copy (warn.sessions, step.sessions, done.body) or ASK for real session invalidation (e.g. a session epoch stored server-side).
9. MED. Backup/restore extras without API (#20, #23). DROP fake 6-step progress and the progress bar (single request: use an indeterminate spinner); DROP or ADD an endpoint for per-entity counts (`row_counts` exist only inside backup_info.json); the restore preview would need client-side ZIP parsing; "last backup" can be derived from the `system.backup` audit event; remove the demo sample buttons (parity.md section 10.5 agrees).
10. MED. Rate limit 30 mutating requests / 60 s / IP (app.py:272-302) vs bulk bars (Library bulk delete, Filter rules bulk enable/disable, Memory bulk remove, product memory). ADD batch endpoints or a throttled queue with clear 429 handling; surface "Rate limit exceeded" as a retryable error.
11. MED. Auth error reasons (#55). ADD distinct copy for domain / unauthorized / forbidden / invalid / unknown; decide whether the SPA hosts `/auth/error` or the server page stays. Remove the fake error code in Login.tsx:40.
12. MED. AI settings and gating (#88, #89). ADD AI model picker (profile menu, G10) with the same selection rule and `cspm.aiModel` key; hide AI actions when `/api/health` says `ai_enabled:false`.
13. MED. Report defaults not persisted (#87). ADD persistence under the legacy key (`cspm_report_defaults`) or migrate it.
14. MED. Audit filter model cannot work with the real API (#29-#35, #37). Use free-text exact inputs like legacy or add a facets endpoint; ADD the missing `entity_id` filter; multi-action needs a list parameter on the server; CSV export of the "filtered set" needs an export endpoint or a paging loop (API max 100/page); decide UTC vs organisation days for presets; ADD from>to validation; debounce the IP field.
15. MED. Expanded row lacks User-Agent and the raw action key (#41, #42). ADD both.
16. MED. Audit help text caveat lost (#47). ADD the sentence: finding deletions are logged only for Wiz-origin findings kept in product memory.
17. MED. Users columns name / last sign-in / status / "local account" (new-without-backing). `users` has id, email, role, created_at only. DROP, or ASK for columns (DB change). Show `created_at` instead.
18. MED. Template fields priority / owner / technical / policies / created-by and the "{resource} placeholders" hint (TemplateDrawer.tsx:100-127; i18n `field.placeholdersHint`). Org templates are plain text and fill nothing (findings.js:911-921). DROP the hint now; ASK before adding columns and a filler.
19. MED. Library metadata (#94-#100). `list-states` / `list-outputs` give no product, version, owner, created date or age. ASK to extend the endpoints (mtime, meta fields) or DROP those columns and the per-row countdown; fix retention copy (cleanup only at server start; days are `CLEANUP_DAYS`); reject `.csv` upload or ADD a backend path.
20. LOW. Viewer cannot "Load" in the new Library although `download-state` is viewer-level and loading is client-side (#95). Decide and align.
21. LOW. Server error strings need codes (#4, #27, #68). ADD an `error_code` per API error or a client map; keep Hebrew sentences out of the SPA.
22. LOW. Theme default flips dark -> light and sidebar key is not migrated (#61, #70). ADD one-time reads of `cspm_sidebar_collapsed`; consider defaulting to the legacy value when `cspm_theme` is absent.
23. LOW. Key compatibility promised in plan ui-upgrade.md:191 is only partly kept: `cspm_theme`, `ui-lang`, `products-view-mode` ok; `cspm_report_autosave`, `cspm_report_defaults`, `cspm.aiModel`, `export-pdf-lang`, `export-golden5-enabled`, `export-severity-sort-enabled`, `cspm_wizi_presets` are not read anywhere in `fe/`.
24. LOW. Brand is not a link (#74); brand renamed Wizi -> "CSPM Report Builder" and `document.title` changed: confirm the rename is intended.
25. LOW. Shortcuts help omits Ctrl+V and arrow-key tabs (#79); Alt+1..4 can collide with browser tab switching on Linux; document or allow remapping.
26. LOW. Timezone hard-coded `Asia/Jerusalem` (format.ts:6); legacy used the viewer's zone (audit-log.js:150). Use local time or an org setting.
27. LOW. Mesh background silently dropped (#85); toast-in-fullscreen helper dropped (#83). Record both as intentional drops.
28. LOW. Backup file name preview differs from the real name (#20). DROP the preview or take the name from Content-Disposition after the download.
29. LOW. SPA hosting for cutover: Vite base `/app/`, dev proxy covers `/api` only (vite.config.ts:8-14); `/auth/*` and `/admin` need a Flask side plan (redirect `/admin` to the SPA admin, serve `/app/`, keep `/auth/*` server routes, full-page navigations for login / logout).
30. LOW. Notification bell content (import done, export ready, exception expiring) has no API; only overdue scans can be derived from `/api/pipeline` (legacy BL-27 badge + toast). DROP the extra kinds or DEFER.

## parity.md corrections

File: `.plan/ui-upgrade/phase2/governance-admin/parity.md` unless noted.

1. Section 4: "Server refuses removing / demoting the last admin or yourself" is half wrong. The server only blocks yourself (auth.py:175-177,195-196); there is no last-admin check.
2. Section 7: "Restore ... invalidates sessions" and the warning banner: `_invalidate_all_sessions` is a no-op (admin.py:152-163).
3. Section 7: drop zone "`.zip`, 500 MB": the request cap is 50 MB (app.py:259); 500 MB is the uncompressed sum (admin.py:53).
4. Section 7: "Row counts per entity: new" and "Last backup info": no API exists for either.
5. Section 6: "labelled for the 17 actions in the fixtures" (open item 4) hides that only 1 of the 16 real actions is labelled; open item 4 also says the raw id is not a fallback, but AuditLog.tsx:103-107 does fall back to it (while group and entity labels have no fallback).
6. Section 6: filter list omits the legacy `entity_id` filter; "Table: time, actor + role": role is not returned by the API.
7. Section 6: "Expand details: kept" omits that legacy also showed IP, User-Agent and the action key in the row.
8. Section 8: Login "Google sign-in button: kept" and "auth failure page: kept": legacy `login.html` is never rendered, and `auth_error.html` had 5 distinct reasons that the new variant collapses to one.
9. Section 5: "Bug B2 ... `GET /api/templates` is a Phase 0 backend task": the endpoint exists as `GET /api/templates/active` (auth.py:240) and `findings.js:904` already uses it. The "Active templates are visible to everyone" banner is accurate.
10. Section 5: "kept (fields priority, owner, technical, policies...)": these are new, not kept; "Validation (lengths 200/500)": the server validates no lengths; uniqueness is case-sensitive on the server.
11. Section 2 / 3 / 1 (spot check, owned by groups B and D): filter-rule `scope`, `note`, `createdBy`, `hits` have no column in `ExcludeRule` (models.py:115-122); the only scan feedback is `skipped_rules` / `rules_load_failed` on the pipeline result (pipeline.py:1167-1185). Cross-product memory has no endpoint (only `GET /api/products/<id>/memory`); `lastSeen` and `stale` are not stored (`ProductMemoryEntry`, models.py:94-112). Exceptions API has no author, date or report version per exception (products.py:741-796); the new Exceptions screen searches by author.
12. `.plan/ui-upgrade/phase2/import-export/parity.md` section 4: "Silent 30-day deletion -> countdown" is not how the backend works (startup-only cleanup).
13. `.plan/ui-upgrade/phase2/report-core/parity.md:27`: "Autosave dot: SaveStatus placed" is only the indicator.
14. `.plan/ui-upgrade/navigation-map.md`: "Admin hidden unless role=admin" is incomplete: legacy also hid the admin link whenever OAuth is off (main.js:35); "Profile menu: Sign out -> Login" is a mock navigation, the real target is `/auth/logout`.
15. `.plan/ui-upgrade.md:191`: "keys keep working so users lose nothing at cutover" is true for theme and language only.

## New-without-backing

Backend support: yes / partial / no. "Backend" = `backend/routes/*.py` and models.

| Field / control | Where | Backend support |
|---|---|---|
| User display name | Users.tsx:121-126 | no (`users`: id, email, role, created_at) |
| User last sign-in, sortable | Users.tsx:154-159 | no |
| User status disabled / "local account" badge, dimmed rows | Users.tsx:160-178 | no |
| User search and role chips with counts | Users.tsx:239-252 | client only (GET /api/users returns all) |
| Role-change confirm with effect text | Users.tsx:87-92 | client only |
| Per-row lock reason (self / last admin) | Users.tsx:148 | partial (self only) |
| Template priority | TemplateDrawer.tsx:100 | no |
| Template owner | TemplateDrawer.tsx:104 | no |
| Template technical details | TemplateDrawer.tsx:122 | no |
| Template policies / standards | TemplateDrawer.tsx:125 | no |
| Template created-by | Templates.tsx:139 | no (created_at only) |
| Template duplicate action | Templates.tsx:92-99 | partial (composable with POST; exact-name uniqueness) |
| "Placeholders like {resource}" fill | i18n field.placeholdersHint | no (org templates are plain text) |
| Template search / category / status filters | Templates.tsx:199-222 | client only (list returns all; `?active=` exists) |
| Audit actor role | AuditLog.tsx:115 | partial (stored, not returned) |
| Audit outcome denied / error badges | AuditLog.tsx:124-133 | no |
| Audit multi-select action filter | AuditLog.tsx:216 | no (single `action` equality) |
| Audit actor / entity / product select options | AuditLog.tsx:209-239 | no facet endpoint |
| Audit date presets today / 7d / 30d | AuditLog.tsx:244-257 | partial (date_from / date_to exist, UTC days) |
| Audit "Copy JSON" | AuditDetails.tsx:16-25 | client only |
| Audit "Export CSV (n)" of the filtered set | AuditLog.tsx:89-93 | no (page_size max 100) |
| Audit sortable columns beyond time | AuditLog.tsx:36 | no (server order fixed) |
| Backup size estimate and last-backup line | BackupPanel.tsx:78-106 | no |
| Backup per-entity row counts card | BackupPanel.tsx:46-62 | no (counts only inside the ZIP) |
| Backup preparing progress bar | BackupPanel.tsx:84 | no (single blocking GET) |
| Restore client-side validation, preview table (now / in file / change) | RestorePanel.tsx:145-190; backup.ts:25-51 | no (needs ZIP parsing) |
| Restore 6-step progress and failed-step banner | RestorePanel.tsx:192-231 | no (one synchronous POST) |
| Restore type-to-confirm | RestorePanel.tsx:252-318 | client only |
| Scheduled backups / history placeholder | BackupPanel.tsx:110-117 | no (declared "not available") |
| Library product / version / owner / created columns | FilesPane.tsx:120-156 | no (list-states: client, reportDate, size; list-outputs: filename, type, size) |
| Library per-row retention countdown | FilesPane.tsx:12-20 | no |
| Library bulk select and bulk delete | Library.tsx:95-100 | no bulk endpoint (N calls vs rate limit) |
| Library CSV upload | Library.tsx:47 | no (upload-state is JSON only) |
| Notifications bell: import done, export ready, exception expiring | NotificationsMenu.tsx; mocks/shell.ts:8-15 | no (only overdue scans via /api/pipeline) |
| Profile display name | PageLayout.tsx:168 | no (`/api/me` has email, role) |
| Access-denied "required role" and "requested resource" | AccessDeniedCard.tsx:62-69 | no (server returns `{"error":"Forbidden"}` or a redirect with `reason`) |
| Access-denied "Request access" mailto (REQUEST_MAILBOX hard-coded) | AccessDeniedCard.tsx:12,34 | no (needs a config value / env var) |
| Density preference, command palette, go-to chords, Alt+1..4 | prefs.ts; AppPalette.tsx; useGoToShortcuts.ts | client only (fine) |

## Appendix: unconsumed backend

The new UI calls no API at all, so the "Design" column tells whether a new screen is designed to consume the route. "no design" = a new screen would need adding, or the route can be retired. "Legacy" = legacy JS consumer exists (grep over `static/js/src`, `index.html`).

| Route | Methods | Min role | Legacy consumer | Design in new UI |
|---|---|---|---|---|
| `/auth/login` | GET | none | browser redirect | Login screen (mock); real = full navigation |
| `/auth/callback` | GET | none | Google redirect | server only |
| `/auth/logout` | GET | none | sidebar link | profile menu "Sign out" (mock) |
| `/auth/error` | GET | none | redirect target | AccessDenied / Login error variant (reasons unmapped) |
| `/api/me` | GET | none (open) | main.js, ui.js | NO (role from `?role`) |
| `/admin` | GET | admin | sidebar gear | replaced by /mock/admin/*, needs redirect |
| `/api/health` | GET | none (open) | export.js:1130 | NO (AI model list, `ai_enabled`, `wizi_enabled`) |
| `/` and `/assets/<path>` | GET | none | page load | n/a (SPA served under /app/ is not wired in Flask) |
| `/api/users` | GET, POST | admin | admin.js | Users |
| `/api/users/<id>` | PATCH, DELETE | admin | admin.js | Users |
| `/api/admin/templates` | GET (`?active=`), POST | admin | admin.js | Templates |
| `/api/admin/templates/<id>` | GET | admin | admin.js:243 | no design (the list already carries all fields) |
| `/api/admin/templates/<id>` | PATCH, DELETE | admin | admin.js | Templates |
| `/api/templates/active` | GET | viewer | findings.js:904 | finding-form picker (report-core), not wired |
| `/api/admin/audit-log` | GET | admin | admin.js:538-562 | AuditLog (filters do not match the API, see gaps 14) |
| `/api/admin/backup` | GET | admin | admin.js:350 | BackupPanel |
| `/api/admin/restore` | POST | admin | admin.js:425 | RestorePanel |
| `/api/upload-state` | POST | editor | export.js:941,964 | Library upload, Export "save to server" |
| `/api/download-state/<id>` | GET | viewer | export.js:997,1067 | Library |
| `/api/list-states` | GET | viewer | export.js:982 | Library |
| `/api/delete-state/<id>` | DELETE | editor | export.js:1083 | Library |
| `/api/download-output/<file>` | GET | viewer | export.js:1037 | Library |
| `/api/list-outputs` | GET | viewer | export.js:1022 | Library |
| `/api/delete-output/<file>` | DELETE | editor | export.js:1097 | Library |
| `/api/suggest` | POST | editor | findings.js:4177,4244; export.js:1331 | finding form "improve wording" (report-core) |
| `/api/summarize-remediation` | POST | editor | wizi.js:2438 | import "auto-fill / AI enrichment" (group B) |
| `/api/generate-exec-summary` | POST | editor | export.js | Review (AI summary variants) |
| `/api/generate-key-topics` | POST | editor | export.js | Review (topic suggestions) |
| `/api/generate-regression-trend` | POST | editor | products.js:807, export.js | Review option "regression" (G4) |
| `/api/generate-diff-summary` | POST | viewer | products.js:1004 | Compare narrative (mock) |
| `/api/pipeline` | GET | viewer | pipeline.js | Overview / scans (group D) |
| `/api/pipeline/<id>/start-scan` | POST | editor | pipeline.js:355 | Product scans (group D) |
| `/api/pipeline/<id>/scan-status/<snapshot>` | GET | viewer | pipeline.js:425 | Product scans (group D) |
| `/api/products` | GET, POST | viewer / editor | products.js | Registry |
| `/api/products/<id>` | GET, PUT | viewer / editor | products.js | Product pages |
| `/api/products/<id>` | DELETE | admin | products.js | Product settings (admin only) |
| `/api/products/<id>/versions` | GET, POST | viewer / editor | products.js | Versions |
| `/api/products/<id>/versions/<ver>` | GET | viewer | products.js | Versions |
| `/api/products/<id>/versions/<ver>` | DELETE | admin | products.js | Versions (admin only) |
| `/api/products/<id>/versions/<ver>/publish` | POST | editor | products.js | Export "save as version" / Versions |
| `/api/exceptions` | GET | viewer | exceptions.js | Governance Exceptions |
| `/api/products/<id>/memory` | GET | viewer | memory-match.js | Product memory; governance memory needs a cross-product endpoint (none) |
| `/api/products/<id>/memory/entry` | POST, DELETE | editor | findings.js, wizi.js, memory-match.js | Findings actions, Product memory |
| `/api/products/<id>/findings/detect-duplicates` | GET | viewer | duplicates.js:78,104 | Review / findings duplicates |
| `/api/render-pdf` | POST | editor | export.js, products.js | Export |
| `/api/export/html` | POST | editor | export.js | Export |
| `/api/export/xlsx` | POST | editor | export.js | Export |
| `/api/export-zip` | POST | editor | export.js | Export |
| `/api/upload-html` | POST | editor | NONE | no design (orphan route, candidate for removal) |
| `/api/wizi/status` | GET | viewer | wizi.js:434 | Wiz import (health) |
| `/api/wizi/projects` | GET | editor | NONE | no design (orphan) |
| `/api/wizi/subscriptions` | GET | editor | wizi.js:412 | Wiz import scope |
| `/api/wizi/graphql` | POST | editor | NONE | no design (developer route, plan G11: keep internal) |
| `/api/wizi/discover` | GET | admin | NONE | no design (G11) |
| `/api/wizi/introspect-type` | GET | admin | NONE | no design (G11) |
| `/api/wizi/issues` | POST | editor | wizi.js | Wiz import |
| `/api/wizi/bulk-fetch` | POST | editor | wizi.js | Wiz import (bulk) |
| `/api/wizi/bulk-fetch-single` | POST | editor | wizi.js | Wiz import (bulk) |
| `/api/wizi/find-by-id` | POST | editor | wizi.js:1808 | Wiz import (by id) |
| `/api/wizi/exclude-rules` | GET | viewer | exclude_rules.js | Filter rules |
| `/api/wizi/exclude-rules` | POST | editor | exclude_rules.js | Filter rules |
| `/api/wizi/exclude-rules/<id>` | PUT, DELETE | editor | exclude_rules.js | Filter rules (no bulk endpoint, see gap 10) |
| `/api/wizi/ignore-issue` | POST | editor | wizi.js:526 | Wiz import "ignore in Wiz" |

Count: 73 route handlers (admin 3, ai 6, auth 16, files 7, pipeline 3, products 15, reports 5, wiz 15, app 3) in 63 table rows (methods of one path are merged). Routes with NO new design: `/api/me`, `/api/health`, `/api/admin/templates/<id>` GET, `/api/upload-html`, `/api/wizi/projects`, `/api/wizi/graphql`, `/api/wizi/discover`, `/api/wizi/introspect-type`. Routes with a design whose request/response shape does not match (audit-log, list-states, list-outputs, memory cross-product, exceptions fields): see New-without-backing.

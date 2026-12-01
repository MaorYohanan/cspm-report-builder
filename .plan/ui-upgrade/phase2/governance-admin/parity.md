# Parity: governance-admin screens (legacy app -> new UI mocks)

Scope: `gov-exceptions`, `gov-filter-rules`, `gov-memory`, `admin-users`, `admin-templates`, `admin-audit`, `admin-backup`, `login`, `access-denied`.
Legacy baseline = `index.html` + `static/js/src/*` (tab-exceptions, tab-exclude-rules), `templates/admin.html`, `templates/login.html`, `templates/auth_error.html`, and the backend routes they call (`backend/routes/admin.py`, `auth.py`, `wiz.py`, `exclude_matching.py`, `models.py`).

Legend: **kept** = same capability, new control; **improved** = same capability plus an approved improvement (G-number from `.plan/ui-upgrade.md` 3.2); **new** = no legacy UI; **dropped** = removed on purpose; **open** = could not be placed honestly (see the last section).

All screens are mocks: client-side state over typed fixtures, no network. "New control" names the visible control; test ids are the Vitest files next to the screens.

## 1. Exceptions (`gov-exceptions`)

| Legacy capability | New control | Status |
|---|---|---|
| Cross-product exceptions list (tab-exceptions) | `ManageTable` of all exceptions, all products, 15 per page | kept |
| Loaded once per session, never refreshed | "Refresh" button with busy state, toast and "last updated HH:MM" | improved (explicit refresh) |
| Filter by severity | Severity select | kept |
| Filter by kind (exclude / acknowledge / temporary) | Kind chip group with live counts (one chip per kind) | kept |
| Filter by product | Product select (only products that have exceptions) | kept |
| Text search | Search field (title, finding id, reason, author), `/` focuses it | kept |
| Temporary exceptions shown with the purple chip and report version | `StateBadge temporary` (kit accent token = the purple-equivalent) and "report 2.1" next to the author | kept |
| Reason column | Reason truncated to 2 lines; click opens a popover with the full reason, author, date | improved |
| Product link | `ProductLink` to `/mock/products/versions?product=` | kept |
| Finding link | Finding id links to the report finding (only for the current report's product) | kept |
| Sorting | Sortable columns: kind, finding, severity, product, date (default newest first) | improved |
| (none) one-line explanation of the three kinds | Description line + "What do the kinds mean?" popover | new |
| Empty / loading / error | Empty state with link to findings, table skeleton, error banner with working retry | kept |
| Read-only role | The screen is read-only by nature; the viewer banner is shown for `state=readonly` | kept |

## 2. Filter rules (`gov-filter-rules`, moved out of Products)

| Legacy capability | New control | Status |
|---|---|---|
| Rules list (field, operator, pattern, active, created) | Table: field type + scope, pattern(s) in mono LTR pills, operator, hits, created, active switch | kept |
| Field types: title, category, title+path, title+resource, title+namespace | Field-type select in the drawer, all 5; pair types show a second pattern input (path / resource / namespace) | kept |
| Legacy-only field `path` (stand-alone) | Not offered (the model value `path` is legacy); `title+path` covers it | dropped (reason: superseded by title+path, matches the plan's G5 note "path field not offered" being fixed through the pair type) |
| Operators startsWith / contains / regex | Segmented control (3 options) with a per-operator hint | kept |
| Pattern inputs (legacy bug: typing `[` showed `]` in RTL inputs) | Pattern inputs and every pattern display are `dir="ltr"` mono (tested) | improved |
| Regex safety validation (server `regex_error` returns 400) | Live client validation with explicit messages: invalid syntax, lookaround, backreference, named group, nested quantifier, adjacent unbounded repeats, too many wide repeats, length 500 | improved |
| Duplicate check (server 409, case-insensitive) | Warning banner in the drawer; for a disabled twin the action "Enable the existing rule" | improved |
| Edit a rule | Edit in the drawer (same form, prefilled), unsaved-changes confirm on close | kept |
| Delete a rule | Danger confirm with the pattern in the message | kept |
| Active toggle | Switch in the row, optimistic with rollback + error toast when the (simulated) server refuses (broken regex) | improved |
| Active count | "9 of 12 active" badge + "N findings excluded in the latest scan" in the page header | kept |
| Rule hits | "Hits" column (fixture `hits`) | new (data exists since BL-37 scan feedback, G2) |
| Search / filter | Search, field-type select, status chips (active / disabled / needs attention) | improved |
| Bulk enable / disable | Row selection + bulk bar (enable, disable, clear) | new |
| Rules apply to future imports only; browser and server parity | Info banner "How rules apply" | new |
| Skipped rules in scans (G2: `skipped_rules`, `rules_load_failed`) | "Invalid expression: skipped by scans" badge on the row + "needs attention" count | new |
| Preview "would have excluded N of the current findings" | Live card in the drawer, computed over the fixture report (60 findings) | new |
| Path field only works for some Wiz query types (G5) | Hint in the drawer: "supported by only N of 12 query types" (from the type registry) | new |
| Rule presets (BL-56) | Dashed "Coming soon" card, no controls | new (placeholder only, no fake behaviour) |
| Scope per product, note, created-by (fixture fields) | Scope chip in the row, scope select and note in the drawer | open (see section 10: no legacy model field) |
| Empty / loading / error / readonly | Empty state with "New rule", skeleton, retry banner, viewer: no new/edit/delete/selection, switches disabled | kept |

## 3. Product memory, cross-product (`gov-memory`) - G1

Legacy: backend-only (`ProductMemoryEntry`), only an "unmatched" warning panel. Everything below is **new**.

| Capability | Control |
|---|---|
| Browse every entry across products | Table: entry key (LTR), reason, product + subscription, status, source, last seen |
| Counts | Summary cards: total, active, stale, loose matches |
| Explanation | Info banner "How memory works" |
| Filters | Search, product, source selects; ONE status filter above the table with counts: All / Active / Stale / Temporary consumed / Loose match (revision 1) |
| Per-row detail | Drawer: match key, status explanation, details list, history timeline |
| Clean up stale entries | Revision 1: the header "Remove stale" button and any hidden select-stale control are gone. A dismissible banner "N entries were not seen in the last scan (stale)" (only when N > 0 and the user can write) offers "Review stale entries": Stale filter + all selected + focus on the bulk bar; nothing is removed until the bulk confirm |
| Bulk select + remove | Tri-state header checkbox, row checkboxes, "Select all N matching the filter" when the whole page is selected; bulk bar labelled "Remove N selected" acts on EXACTLY the selection; confirm lists the status split (e.g. 3 stale, 11 active, 2 temporary-consumed), danger with focus on Cancel when an active entry is included (finding reappears as active), softer wording otherwise; toast with Undo |
| Empty / loading / error / readonly | Empty state, skeleton, retry banner; viewers browse only |

## 4. Users (`admin-users`)

| Legacy capability (`admin.html`) | New control | Status |
|---|---|---|
| List users (email, role) | Table: name + email (LTR), role select, last sign-in, status | kept |
| Add user by email + role | Inline form card (email, role, "Add user") with validation: empty, invalid, duplicate | kept |
| Change role | Role select per row + confirm dialog stating from -> to and the effect | improved |
| Delete user | Trash button + danger confirm (audit-log note) | kept |
| Server refuses removing / demoting the last admin or yourself (generic error) | Controls locked with a visible reason; if reached, a "Action blocked" dialog with the explicit message (self / last admin) | improved |
| Role meaning | "What does each role allow?" popover | new |
| Hebrew-only admin page | Full he/en parity, in the app shell | improved |
| Search / filter | Search + role chips with counts | new |
| Last sign-in, status (disabled, local account) | Columns (fixture fields) | open (legacy `users` table has only email + role + created_at) |
| Non-admin | Access-denied pattern inside the shell (also for `state=readonly`) | improved (legacy: 403 from the API only) |
| Empty / loading / error | Empty state keeps the add form, skeleton, retry banner | kept |

## 5. Organisation templates (`admin-templates`)

| Legacy capability | New control | Status |
|---|---|---|
| List templates (name, category, severity, active) | Table + title + created | kept |
| Create / edit with all fields | Drawer with: name, category, severity, priority, owner, finding title, description, impact, recommendations, technical details, policies/standards, active | kept (fields priority, owner, technical, policies are not in the legacy `finding_templates` model; see section 10) |
| Active toggle | Switch in the row with toast | kept |
| Delete | Danger confirm | kept |
| Duplicate | Copy button: creates a disabled "(copy)" and opens it for editing | new |
| Validation (name unique, title required, lengths 200/500) | Field errors in the drawer | kept |
| (none) preview of the picker | Live "how it looks in the template picker" card, star-prefixed, follows the form | new |
| Bug B2: only admins saw active templates in the finding form | Info banner: active templates are visible to editors and viewers (the backend `GET /api/templates` is a Phase 0 task) | fixed in the UI contract; backend open |
| Search / filter | Search, category select, status chips | new |
| Empty / loading / error | Empty state with "New template", skeleton, retry banner | kept |

## 6. Audit log (`admin-audit`)

| Legacy capability | New control | Status |
|---|---|---|
| Table: time, actor + role, action, entity, product, IP | Same columns; action as a labelled chip, denied / error badges | kept |
| Filters: actor, action, entity type, product, IP, date range | Actor select, **multi**-select action popover, entity select, product select, exact IP input (LTR), date from/to pickers | improved (action multi-select) |
| Date presets | Today / 7 days / 30 days chips | new |
| Paging (25 per page) | `Pagination` with "1-25 of 40" | kept |
| Newest first | Default sort time desc, sortable | kept |
| Expand details | Row expander (`aria-expanded`) with summary + pretty-printed JSON | kept |
| Copy details | "Copy JSON" button | new |
| Total count | Header meta "40 events in the log" + "n of total shown" | kept |
| No export, no per-product view (G8) | "Export CSV (n)" for the filtered set (formula-safe CSV, UTF-8 BOM), disabled when empty; `?product=` pre-filters (link target for product pages); clicking an IP filters by it | new |
| Append-only, not in backup | Info banner stating both | new |
| Empty / loading / error | Empty state, skeleton, retry banner | kept |

## 7. Backup and restore (`admin-backup`)

| Legacy capability | New control | Status |
|---|---|---|
| Download backup ZIP (`GET /api/admin/backup`, `cspm-backup-<timestamp>.zip`) | "Download backup" with file-name preview, size estimate, states idle -> preparing (progress) -> done | improved |
| Row counts per entity | "What the backup contains": the 7 entity files + total | new |
| Restore: upload ZIP | Drop zone (`.zip`, 500 MB), demo sample buttons for reviewers | kept |
| Server validation (path traversal, symlink, size, missing files, file count) | Validation result: valid summary, or rejected with each reason (messages mirror the server) | improved |
| Restore overwrites everything, invalidates sessions, audit log kept | Warning banner with all consequences before the action | improved |
| (none) preview of rows to restore vs current | Table: now / in file / change per entity | new |
| Confirm (`styledConfirm`) | Dialog with type-to-confirm: the button stays disabled until `RESTORE` is typed | improved |
| Progress, success, failure with rollback | 6 labelled steps with a progress bar; success banner with "Sign in again"; failure banner with rollback message | new |
| Last backup info | Line under the download button (fixture `BACKUPS[0]`) | new |
| Scheduled backups / history (G12, deferred) | "Not available yet" row, no controls | new (placeholder only) |

## 8. Login (`login`)

| Legacy (`login.html`) | New | Status |
|---|---|---|
| Google sign-in button | Primary full-width button, autofocus, busy state | kept |
| Hebrew-only | h1, language toggle he/en, theme menu, theme-aware card | improved |
| Auth failure page (`auth_error.html`) | `?state=error` variant: danger banner (title, reason, error code), button becomes "Try Google again" | kept |
| (none) help text | "Access is limited to users set up by an admin" + short legal line | new |

## 9. Access denied (`access-denied`)

| Legacy | New | Status |
|---|---|---|
| Raw 403 JSON / error page | Card: explanation, current user, role, required role, requested resource | improved |
| (none) next steps | "Back to the report", "Go to overview", and a mailto "Request access" (to a configurable mailbox, text prefilled) | new |
| Same pattern inside the shell for admin screens | `AdminGate` renders it for every non-admin role | new |

## 10. Open items and honest notes

1. **Fixture fields with no legacy backing**: filter-rule `scope`, `note`, `createdBy`; user `name`, `lastLogin`, `active`; template `priority`, `owner`, `technical`, `policies`. The mocks show and edit them because the shared fixtures carry them. Before porting each to real data, the backend needs the columns (or the UI drops them). Not decided here.
2. **Template visibility bug B2** is only represented in the UI contract (banner + preview). The non-admin read endpoint (`GET /api/templates`) is a Phase 0 backend task.
3. **Users "status"** is display-only (no enable/disable control) because the legacy app has none.
4. **Audit actions** are labelled for the 17 actions in the fixtures; new action ids need a label key (the raw id is not shown as a fallback).
5. **Restore validation is simulated from the file name** (the mock cannot open a ZIP); the rules, limits and messages are the real ones. The demo sample buttons are a reviewer affordance, not a product feature, and should not be ported.
6. **Preview of a filter rule** runs over the 60 fixture findings, not the "97" quoted in the brief; the number is derived, never hard-coded.
7. **Kind filter of Memory**: the fixture has one dimension (`source`: deleted / exception / temporary exception / manual), so "kind" and "source" are a single filter.
8. **Regex twin**: the client validator mirrors the documented server rules; a Python parity test against `regex_error` should accompany the real port.
9. **Stand-alone `path` rule field** of the legacy model is not offered in the new form (see section 2).

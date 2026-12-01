# Phase 3 wiring spec: behaviours the mocks cannot show (written 2026-12-01)

Purpose: the five-area parity audit found that the new UI makes no network calls, so every legacy **side effect** is absent by construction. This spec lists them so Phase 3 wires them deliberately instead of rediscovering them. It complements `.plan/ui-upgrade.md` section 3.2 (route inventory) and follows `decisions-2026-12-01.md` (no backend changes; PDF generator untouched).
Row refs like `A56` / `D13` / `E6` point to `parity-audit/<area>-*.md` capability rows or gap numbers. `F:` = static/js/src/findings.js, `X:` = export.js.

## 1. Session layer (E5, E11, E21)
- Boot: `GET /api/me` returns `{email, role, oauth_enabled}`; a `useSession()` store. `oauth_enabled=false` means every gate is a no-op and Sign out is hidden (matches `require_role`).
- Global fetch wrapper: 401 -> full-page navigation to `/auth/login` (server route stays); 403 -> toast/AccessDenied and **re-fetch /api/me** (role demotion is applied server-side on every request); 429 -> retryable "rate limit" error (limit: 30 mutating requests / 60 s / IP, app.py:272-302); 413 -> size message (global cap 50 MB; report export/render ~20 MB).
- Refresh `/api/me` on window focus.
- Server errors are Hebrew sentences today: keep a client error map keyed by status + endpoint; no Hebrew strings inside the SPA (backlog BL-60 for a server `error_code`).
- `?role=` / `?state=` mock params exist only in dev builds.
- `/auth/*` and `/admin` remain Flask routes; the SPA uses full-page navigation for login/logout. Vite base `/app/`; the dev proxy currently covers `/api` only (add `/auth`).

## 2. Product Memory side effects (A1, A56, A74, A75, A81, D1, D13-D15)
Backend kinds: `excepted -> exclude`, `acknowledged -> acknowledge`, `deleted -> dropped`, `temp_excepted -> temporary`. Write path `POST /api/products/<id>/memory/entry`, remove path `DELETE ...`.

| User action in the report | Memory write | Notes |
|---|---|---|
| Delete a finding | `deleted` entry (skip if an exclude rule already covers it) | then renumber ids; toast (F:1036-1069) |
| Exclude | `excepted` | with reason |
| Acknowledge | `acknowledged` | hidden everywhere |
| Temporary exception | `temp_excepted` per contributing subscription (`_sourceSubscriptions`), snapshot + rollback on failure | blocked for acknowledged findings (F:364-374); no-product / no-subscription fallbacks have their own copy (F:4269-4339) |
| Un-dismiss (restore) | DELETE entry by `rule_key` + siblings | covers reject-loose and the form-checkbox path |
| Duplicate merge (keep A/B) | `deleted` entry "merged with X" for the dropped one | duplicates read the SAVED snapshot, so unsaved edits are invisible: disable unless product + saved snapshot + >= 2 findings |

- Removing an entry also clears same-rule/same-source siblings (`clear_siblings`); UI copy says "up to N", never "exactly N".
- Memory list cap 2000 entries (429/limit copy); unmatched entries at scan time are returned by the scan (`_unmatched_memory`) and are not stored in versions.
- `_wasTempActioned` (finding returns after a temporary exception) drives its own reminder banner, distinct from "currently temporary" (A78).

## 3. Draft persistence (A22, A25-A28, A32, A102, C16, E6, E13, E23)
- Key `cspm_report_autosave` (read compatible, same JSON); debounce 500 ms + every 10 s + `beforeunload`; QuotaExceeded -> visible error state on `SaveStatus`; click-to-save-now.
- Restore on load with a prompt; also restores the in-progress form draft and editing index.
- Unsaved-changes guard: `beforeunload` + router blocker + before loading another version / switching product (hash of findings, F:1403-1419).
- Report defaults persisted in `cspm_report_defaults`; auto-load defaults when the report is empty and no autosave exists.
- Snapshot load normalisation (F:1481-1532): strings -> arrays for technical/policies/recs/evidence; exception `{active, reason, kind, source}`; keep `_` fields (`_ruleKey`, `_sourceSubscriptions`, `_wasTempActioned`, ...). The `WorkFinding` type must carry them.
- Finding `notes` are dropped from every snapshot today (F:1377): needs an explicit persist-or-not decision when wiring.
- Other legacy keys to keep reading: `cspm.aiModel`, `export-pdf-lang`, `export-golden5-enabled`, `export-severity-sort-enabled`, `cspm_wizi_presets`, `cspm_sidebar_collapsed`.

## 4. Versions, drafts, scans (C3, D3-D8)
- Save-as-version is **two calls**: create (always a draft), then publish (confirm; immutability). A draft that exists blocks a new Major/Minor (409 `draft_exists`): show "Update draft vX" instead and hide Major/Minor. Notes <= 500 go in the payload.
- Next version label comes from the server's latest version, with the x.9 -> (X+1).0 rollover.
- Scan start (`pipeline.py`): always a Major draft; handle `draft_exists` (finish or delete the active draft), 501 (Wiz not configured), network error; only the product's own subscriptions are offered. Cancel does not exist: use "Close in background".
- Pipeline status / last scan derive from the last **published** version; a draft scan does not turn a product "ok". Poll `/api/pipeline` every 10 min, toast only when the overdue count increases (BL-27).
- PDF of a stored version = legacy client path (apply snapshot -> client HTML -> `/api/render-pdf`) with an unsaved-changes confirm; it must not alter the working report (D8, C19). The PDF generator itself stays untouched.
- Diff identity: finding ids are per-scan counters; diff by `_ruleKey`/title or accept false added/resolved pairs (D21).

## 5. Export payload and errors (C6, C7, C13-C15)
- Whitelist the export payload (unit-tested): never send `formDraft`, `meta.coverImage` (unless the template needs it), `_*` internals, acknowledged findings. Applies to PDF, interactive HTML, ZIP JSON.
- Map 400/403/413/500 to localized text for every format; estimate payload size (evidence data URLs) and warn before the 20 MB cap; "saved to server" only for the PDF.
- Roles: PDF, HTML, ZIP and XLSX need `editor`; viewers get disabled controls with a note.
- JSON/CSV load replaces or appends: confirm before overwrite; JSON config download stays enabled with no findings.
- Golden 5 = automatic top 5 (read-only preview); the options store is single-sourced (language, severity sort, Golden 5, regression chapter).

## 6. Wiz import (B1-B7, B12, B13)
- Three paths: single query, bulk, by-ID. Single query and bulk apply the built-in Google-default-SA filter + user exclude rules + dedupe + memory; **by-ID applies none** (legacy) and the UI says so. Any new rule must be placed deliberately in each path.
- Bulk: defaults to nothing selected; requires a subscription (backend 400 otherwise); SSC cannot be scoped by subscription; per-type failures shown with retry and passed to the memory stale-guard.
- Query form: per-type filter capability (severity vs status vs CSPM "Result"; no filter for SSC/NEXP); ignore-in-Wiz only where `_PATCH_IGNORE/_FLAT_IGNORE` allow.
- By-ID: paged result list (5/page) with per-row import; free text allowed.
- AI enrichment after import: opt-in button only (text goes to Gemini); gated by `ai_enabled`.

## 7. AI (A5, C8, E12)
- `GET /api/health` returns `ai_enabled`; hide/disable every AI action when false, 501 copy otherwise.
- Model picker (profile menu), key `cspm.aiModel`, sent as `model` on every AI call. Enrichment calls `/api/summarize-remediation` per finding with progress and skips already-enriched findings.
- The compare narrative has no language parameter: EN shows a "text is Hebrew" note (BL-62).

## 8. Audit log (D2, D18, D19, E2, E3, E14-E16)
- Real filters only: exact-match text (action, entity type, actor, product), `date_from`/`date_to`, `entity_id`, server paging (max 100). No facet lists; CSV of the filtered set pages through the API.
- Real actions: `version.publish|delete`, `product.delete`, `finding.delete`, `exception.add|temporary|acknowledge|remove|temporary_consumed`, `exclude_rule.create|update|toggle|delete`, `user.role_change`, `system.backup|restore`. Row detail shows User-Agent and the raw action key, plus the `finding.delete` caveat (logged only for Wiz-origin findings kept in memory).

## 9. Admin and library (E7-E10, E17-E20)
- Restore: single request, indeterminate spinner (no fake steps), upload cap 50 MB (zip) / 500 MB expanded; no "everyone signed out" claim (the server step is a no-op).
- Users: email, role, created_at only. Templates: plain-text fields only. Library: only fields `list-states` / `list-outputs` return; retention copy: cleanup runs at server start, days = `CLEANUP_DAYS`.
- Bulk operations (library delete, filter-rule toggle, memory remove) loop single requests through a throttled queue and handle 429.

## 10. Product forms (D11, D12)
- Validate per `_validate_product_fields`: email required (400 if empty), owner optional, >= 1 subscription, name <= 100, caps and the 50-id limit; environment is free text (max 100) in a combobox; frequency stays monthly/quarterly/annual (DB CHECK); due-soon window and tier thresholds come from the single constants in `frontend/src/lib`.

## 11. Cutover facts
- Docker needs a Node build stage (keep the corporate CA handling, `PRODUCTION_DEPLOY.md`); Flask serves `frontend/dist` at `/app/`; `/mock/*` routes are dev only; localStorage keys stay compatible (see section 3).

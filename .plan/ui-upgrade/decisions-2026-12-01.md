# UI upgrade: decisions taken 2026-12-01 (answers to parity-master.md)

Authority: the user said "do all as you recommend and think", with three overrides (brand, PDF caution, timezone). These decisions are final unless the user reopens them. Source of the gaps: `.plan/ui-upgrade/parity-master.md` and `parity-audit/A..E-*.md`.

## User overrides (explicit)
1. **Brand stays WIZI.** Do not rename. Legacy page title is `Wizi — CSPM Report Builder`; sidebar/login/brand text is `Wizi` (revert any "CSPM Report Builder" brand text introduced by the mocks; `document.title` = `Wizi — CSPM Report Builder`).
2. **PDF generator is sensitive** (it took a long time to reach today's output). Default is: DO NOT TOUCH `templates/report_template.html`, `backend/services/pdf_service.py`, the `buildReportHtml` extraction or its golden test. The new UI must use the CURRENT generator unchanged. If a PDF-related change ever becomes unavoidable it must be additive, behind a flag that defaults to the current behaviour, in its own commit, so a single `git revert` restores today's output. No such change is planned now.
3. **Timezone stays fixed `Asia/Jerusalem`** (keep the mock's constant; later a single shared constant, never the viewer's zone).

## Decisions taken as recommended
| # | Topic | Decision |
|---|---|---|
| 1 | Priority storage | Stored value = the legacy Hebrew priority strings (incl. the "למעקב" tier). `P1..P4` may remain only as display badges if the mapping to the legacy tiers is 1:1 and documented; due-date logic and severity defaults (`priority-defaults.js`) are preserved. |
| 1b | Validation | Legacy rules: only id + title required; description/impact/recs optional; exception reason is a hint, never blocks; temporary needs no reason. Imported and memory-restored findings must always be saveable. |
| 2 | Viewer export | PDF / ZIP / HTML / XLSX disabled for viewers with a viewer note (backend needs `editor`). Library "Load" stays enabled for viewers (`download-state` is viewer-level, load is client-side). |
| 3 | Backend additions | NONE now (no schema change, no new routes, no new audit events). Mocks must reflect the API as it exists today. Deferred backend wishes are logged in `.plan/backlog.md`: audit events for user/template changes, library metadata (owner/product/version/created), users columns (name/last sign-in/status), memory columns, session invalidation on restore, `error_code`, narrative language parameter. |
| 3b | Fields with no backing | DROP: user name / last sign-in / status / local-account (show email, role, created_at); template priority / owner / technical / policies / created-by and the `{resource}` placeholder hint; library product / version / owner / created-date / age-countdown / custom file name / CSV upload (keep only what `list-states` / `list-outputs` return); memory status / lastSeen / createdBy / looseMatch / mark-reviewed (unless backed); bell notifications other than overdue scans. |
| 4 | Golden 5 | Automatic top 5 only, read-only preview. Remove pin / reorder / exclude controls (the builder takes no input). Key topics: UI edits lines only (what the builder renders). English reports: add an honest note that some PDF section titles stay Hebrew. Draft watermark: reword copy to what the code actually does. |
| 5 | Wiz | Bulk default = nothing selected. Post-import AI enrichment is opt-in (button/consent), never automatic. By-ID import keeps legacy behaviour (no exclusion rules, no built-in filter, no dedupe) and the UI says so. |
| 6 | PDF of a stored version | Legacy client path (apply snapshot + client HTML + `/api/render-pdf`), with an unsaved-changes confirm. No server endpoint, no builder change. |
| 7 | Brand | See override 1. |
| 8 | Timezone | See override 3. |

## Resolution rules for everything else in the audit
- FIX-MOCK items from `parity-master.md` are done in `frontend/` without further questions.
- SPEC items (memory side-effect table, session layer, persistence design, two-call publish, payload whitelist, error map) go to `.plan/ui-upgrade/phase3-wiring-spec.md`, not into mock code.
- Anything touching the live app (index.html, static/, backend/, templates/) is out of scope for the correction pass.

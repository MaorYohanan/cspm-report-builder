# UI upgrade: parity master (independent audit, 2026-12-01)

Source: five read-only audits that started from the **legacy source** (not from the old parity.md files), then verified the new `frontend/` code. Detail, capability tables and file:line refs are in `parity-audit/A..E-*.md`. This file is the consolidated, de-duplicated decision list.

Evidence level: the per-area counts are the auditors' own. The lead spot-checked five headline claims against the code and all held: export routes need `editor` (reports.py:93,169,226), `CATEGORIES` lacks NEXP (types.ts:10 vs auth.py:28), upload cap is 50 MB (app.py:259), only 8 `record_event` literals appear (the rest are built dynamically), and Wiz has a third by-ID import path (index.html:744-748). Everything else is the auditors' word: treat gap rows as "verify when fixing".

## Totals (411 legacy capabilities)

| Area | Audited | Covered | Covered differently | Dropped (documented) | Missing | Claimed but absent |
|---|---|---|---|---|---|---|
| A Report workspace | 116 | 43 | 48 | 3 | 21 | 1 |
| B Wiz import / exclusion | 67 | 16 | 22 | 3 | 23 | 3 |
| C Review / export | 52 | 19 | 21 | 0 | 10 | 2 |
| D Products / pipeline / audit | 76 | 27 | 34 | 2 | 12 | 1 |
| E Admin / shell / i18n | 100 | 34 | 39 | 1 | 20 | 6 |
| **Total** | **411** | **139** | **164** | **9** | **86** | **13** |

Reading it: 74% is covered or covered differently. The 99 missing or claimed-but-absent items cluster into 12 themes below. Two structural facts matter more than the counts: (1) the new UI makes **no network calls at all**, so every behaviour that lives in a legacy side effect (memory writes, autosave, audit, session) is absent by construction and must be specified before Phase 3; (2) 8 backend routes have no new design (see E appendix).

## Cross-cutting themes (the real work), highest risk first

Resolution tags: **FIX-MOCK** (small, in scope, I can do without asking), **SPEC** (add to the Phase 3 wiring spec), **ASK** (needs your decision: backend/DB change, PDF builder, policy), **DROP** (drop with a documented reason).

### 1. Product Memory is the lost side effect (HIGH, data-correctness)
- Legacy delete / exclude / acknowledge / temporary / un-dismiss / reject-loose / duplicate-merge each write `POST|DELETE /api/products/<id>/memory/entry` (with `rule_key`, one entry per `_sourceSubscriptions`, snapshot/rollback for temporary). New UI writes nothing, so the next import resurrects deleted findings and forgets exceptions. (A1)
- New `memoryKind` mapping contradicts the backend: backend is `excepted->exclude`, `acknowledged->acknowledge`, `deleted->dropped`, `temp_excepted->temporary`; new UI maps delete to exclude and exception to acknowledge, has no 4th kind, and shows status / last seen / created by / loose-match that have no stored source. (D1, D14)
- Removing a memory entry also clears same-rule/same-source siblings (`clear_siblings`); copy claims exact-N removal. (D13) Unmatched memory entries at scan time are not shown. (D15)
- Resolution: FIX-MOCK the kind mapping and copy; SPEC the side-effect table; ASK for any new memory columns (status, lastSeen, createdBy).

### 2. Priority values and validation rules (HIGH)
- Legacy stores five Hebrew priority tiers (+ custom); new UI uses `P1..P4`. This breaks due-date logic, severity-driven defaults (`priority-defaults.js`) and the PDF treatment plan. (A2)
- New validation is stricter than legacy (title >= 5, description >= 10, required exception reason; legacy: id + title only), so imported or memory-restored findings cannot be saved. (A3)
- Resolution: **ASK** (mapping decision: keep Hebrew tiers as the stored value with P1..P4 as display labels is the safe default). FIX-MOCK validation to legacy.

### 3. Persistence layer: autosave, restore, unsaved guard, defaults, legacy keys (HIGH)
- No real autosave / restore / `beforeunload` / route blocker; `SaveStatus` dot is cosmetic; report defaults not persisted. (A4, C16, E6, E13)
- The plan promised key compatibility; only `cspm_theme`, `ui-lang`, `products-view-mode` are read. Not read: `cspm_report_autosave`, `cspm_report_defaults`, `cspm.aiModel`, `export-pdf-lang`, `export-golden5-enabled`, `export-severity-sort-enabled`, `cspm_wizi_presets`, `cspm_sidebar_collapsed`. (E23, E22)
- Legacy drops finding `notes` from every snapshot (findings.js:1377); the new Notes tab needs an explicit persistence decision. (C16)
- Resolution: SPEC (draft persistence design incl. quota error and restore prompt); ASK only for the notes decision.

### 4. Version, draft and scan semantics (HIGH)
- Backend: save always creates a **draft**; publish is a second call; an existing draft blocks a new version (409 `draft_exists`); scan always makes a Major draft; next version rolls over at x.9; notes (<= 500) are in the payload. New cards model one-step publish, a local next-version, no notes, no draft-update mode. (C3, D5-D7)
- Pipeline status derives from the last **published** version; new UI marks a product "ok" after a draft scan. (D3)
- Scan "Cancel" has no backend equivalent: replace with "Close in background". (D4)
- Export PDF of a stored version: only a toast today; legacy applies the snapshot, builds HTML client-side and calls `/api/render-pdf`. (D8)
- Resolution: FIX-MOCK cards (Update draft / blocked Major-Minor / rollover / notes / cancel copy); SPEC the two-call publish; ASK for the version-PDF path (server endpoint vs legacy client path).

### 5. Audit log vocabulary is largely invented (HIGH)
- Backend emits 16 real actions (`version.publish|delete`, `product.delete`, `finding.delete`, `exception.add|temporary|acknowledge|remove|temporary_consumed`, `exclude_rule.create|update|toggle|delete`, `user.role_change`, `system.backup|restore`); new UI labels 17 others and shows fields the API does not return (`role`, `outcome`; `actor_role` is stored but omitted by `event_to_dict`). (D2, E2, E3)
- The backend does **not** audit user create/delete or template changes, though fixtures/filters imply it. 403s are not audited. (E4)
- Filters: real API is exact-match, one action, server paging (max 100), `date_from/to`, plus `entity_id`; no facets endpoint, so actor/entity/product dropdowns cannot be populated. CSV of the "filtered set" needs paging or an export endpoint. (D18, E14)
- Missing in the row detail: User-Agent, raw action key, the Wiz-origin caveat for `finding.delete`. (D19, E15, E16)
- Resolution: FIX-MOCK vocabulary/fields/filters to reality; **ASK** whether to add audit events for user and template changes (backend change).

### 6. Report export: options, permissions, payload (HIGH)
- Golden 5, severity sort and report language each exist in 2-3 unlinked copies (Details, Review, Export); none in the shared store. (C1, A18)
- **Viewer policy contradiction:** new UI lets viewers click PDF / ZIP / HTML / XLSX (a test asserts it); backend returns 403 for viewers on all four. (C2) Library "Load" for viewers also differs (download-state is viewer-level, loading is client-side). (E20)
- Export payload leaks `formDraft` and `meta.coverImage` into the interactive HTML / ZIP JSON; add a whitelist + unit test. (C6)
- Error handling for 400/403/413/500 and the 20 MB cap (legacy handles only XLSX errors). (C7)
- PDF-builder-dependent (needs your explicit approval): Golden 5 pin/reorder/exclude (builder takes no input), key-topics `title`/`body`, English headings hardcoded Hebrew, regression chapter rules, draft watermark (legacy main PDF never passes `isDraft`). (C5, C9-C11, C17)
- Resolution: FIX-MOCK single source of truth and viewer disablement (mirrors the backend; changing the backend role is a policy **ASK**); SPEC payload whitelist; **ASK** for every PDF-builder change.

### 7. Wiz import: exclusion and bulk safety (HIGH)
- Built-in Google-default-service-account filter is absent everywhere; "excluded by rules" is a fixture number (fake 40%), no row is filtered; single-query display-time hiding is missing; by-ID would start applying rules it never applied. (B1, B2)
- Bulk: all results pre-selected (legacy: none); no per-type failure banner; "All subscriptions" allowed though backend returns 400; SSC added to bulk although Wiz cannot scope it. (B3-B5)
- Query form uses one severity/status chip set for all types; loses the CSPM "Result" filter and per-type options; by-ID shows the first match instead of a 5/page list and the ID-format check blocks free-text search. (B6, B7)
- Registry categories and capability flags are wrong (`supportsPath` only for SECR and malware; `ignoreInWiz` from `_PATCH_IGNORE/_FLAT_IGNORE`). (B10)
- Project-memory rule confirmed by the audit: wizi.js has **three** paths (single query, bulk, by-ID), and by-ID applies no exclusion/dedupe/memory/templates. Any new filter must be added consciously to each.
- Post-import AI enrichment is new behaviour that sends text to Gemini: make it opt-in. (B13)
- Resolution: FIX-MOCK the visible model (built-in filter row, real counts, defaults none-selected, failure banner, subscription required); ASK for bulk default selection and the by-ID exclusion behaviour; SPEC the import transformation outcomes.

**Phase 6 status (2026-12-03): CLOSED, proven in a real browser against a fake Wiz** (`frontend/scripts/check-phase6-live.mjs`, scenarios S1-S11 + a11y he/en + keyboard-only; row-by-row evidence in `parity-audit/B-wiz-import.md`, "Phase 6 resolution": 38 rows closed, 20 closed differently, 1 dropped with reason, 7 owned by other areas, 1 open).
- B1, B2 CLOSED: the built-in Google-default-SA filter and the user rules are real in BOTH the query and the bulk path (`classify` is the only caller of the matcher; counts are real; the toast reports them); rows are FLAGGED and unselectable, not hidden (D2); by-ID applies none of it (legacy). Both-paths test + S5.
- B3, B4, B5 CLOSED: nothing is selected after a fetch; failed types are named with a retry and feed the stale-memory guard; bulk needs a subscription; SSC is offered but labelled "not scoped by Wiz" and narrowed in the browser (D3); a 429 pauses the run and resumes it (S4).
- B6, B7 CLOSED: per-type filter capabilities (CSPM `result`, SSC / NEXP none, proven on the wire in S3); by-ID pages 5 per page from the server and accepts free text (S6).
- B10 CLOSED: registry categories / capability flags from the backend maps. B13 CLOSED: AI enrichment is opt-in, gated on `/api/health.ai_enabled`, sends nothing until pressed (S9).
- Resolution of the ASKs (user delegated, recommendations adopted): bulk default = nothing selected; by-ID = no exclusion (legacy). Decisions D1-D6 are listed in `phase6-plan.md`.
- Known and accepted: re-importing the same bulk selection in a NEW session duplicates the VULN aggregate and per-name malware findings (the source-id dedupe is session-only, as in legacy); open item B19 (silent filter drop on a Wiz 400) needs a backend change.

### 8. Session and auth layer (HIGH)
- No `/api/me` client, no `oauth_enabled=false` mode (all gating is a no-op then), no global 401 -> login / 403 handling, role demotion takes effect immediately server-side so the UI must refresh on 403 and on focus; `?role=` mock param must not survive to production. (E5)
- Auth error reasons collapse to one message; `login.html` is dead in the legacy app, so the new Login screen is new behaviour, not a port. (E11)
- Server error strings are Hebrew sentences; need codes or a client map. (E21)
- Resolution: SPEC `useSession()` at boot; ASK only if you want `error_code` added server-side.

### 9. Limits and claims that contradict the server (MED-HIGH)
- Restore says 500 MB; Flask cap is **50 MB** (verified). Restore says "everyone is signed out"; the server step is a no-op. Fake 6-step restore progress and per-entity counts have no API. (E7-E9)
- Rate limit is 30 mutating requests / 60 s / IP (app.py:272-302) versus bulk bars (library delete, filter-rule bulk toggle, memory bulk remove). (E10)
- Tier thresholds disagree: 15/35/60 (chips, pipeline) vs 10/30 (tooltip) vs [20,40,70] (kit). "Due soon" 30 vs 14 days; frequency model (monthly/quarterly/annual CHECK). (D9, D10, A7)
- Resolution: FIX-MOCK copy and limits; ASK whether to raise `MAX_CONTENT_LENGTH` on the restore route only or add session invalidation; one tier-threshold decision, applied to chips, PDF and exports.

### 10. AI gating and model picker (MED)
- parity.md says the AI model picker "moved to the profile menu"; it does not exist anywhere in `frontend/src`. Enrichment must call `/api/summarize-remediation` per finding with progress, skip enriched, hide/disable on `ai_enabled=false` and show 501 copy; pass `model` on every AI call. Compare narrative has no language parameter (EN narrative is Hebrew). (A5, C8, E12, D22)
- Resolution: FIX-MOCK build the picker and gating; SPEC the call contract; ASK only for the narrative-language backend change.

### 11. Fields and controls with no backend backing (keep / drop / defer, HANDOFF item 4)
| Field / control | Backend today | Proposed |
|---|---|---|
| Users: name, last sign-in, status, "local account" | users table has id, email, role, created_at | DROP, show `created_at` (ASK before columns) |
| Template: priority, owner, technical, policies, created-by, `{resource}` placeholder hint | plain text, fills nothing | DROP the hint now; ASK before columns + filler |
| Library: product, version, owner, created date, age/countdown, custom file name, CSV upload, bulk delete | list endpoints return no such fields; cleanup only at server start | DROP columns/countdown or ASK to extend endpoints |
| Memory: status, lastSeen, createdAt/By, looseMatch, mark reviewed | no stored source | DROP or ASK (columns) |
| Product form: email optional, owner required, empty subscriptions, caps 128/100/60 | backend: email required, owner optional, >= 1 subscription, name 100, 50-id cap | FIX-MOCK to `_validate_product_fields` |
| Product environment enum | free text (max 100) in DB | combobox with free input |
| Bell notifications other than overdue scans | only `/api/pipeline` overdue derivable (BL-27) | DROP extra kinds / DEFER |
| Filter-rule scope / note / created-by | (HANDOFF open item) | decide with the template/user items above |
| Filter-rule legacy `path` rules | exist in data | keep a read-only legacy type (B14) |

### 12. Smaller or mechanical gaps (FIX-MOCK / SPEC, no decision needed)
- **NEXP missing from `CATEGORIES`** (8 vs 9): add to types, badges, template drawer, filters, fixtures, plus a test equal to the backend list. Also category-change ID prefix rewrite / renumber-after-delete (A8), bulk severity must call `followSeverityChange` (A9).
- Smart-template fill (EAPM/SECR/VPC/config variants, missing-placeholder warning, "keep severity when editing") is not the 8 fixture templates (A10) [CLOSED in Phase 5 package F: generic + smart + org catalogue through `@legacy`, apply rules in `templateApply.ts`]; duplicates states (needs product + saved snapshot + >= 2 findings; large-product confirm) (A11) [CLOSED in Phase 5 package F: live detection, confirmation, stale pairs, memory write]; kind-switch rules and the temp guard for acknowledged findings (A12); `_wasTempActioned` reminder banner (A13); `linkifyText` (A14); technical-details round trip (A15); evidence pipeline resize 800x500 / data URLs (A16); Multi-Cloud/Other cloud value (A17).
- Owner free-text creatable combobox in form and bulk (A6); risk-tier mapping to `reportRisk` string (A7).
- Wiz: presets persistence in `cspm_wizi_presets` (B9), per-type result columns (B11), not-configured and per-fetch error states (B15), ignore reason (B16), add-rule dialog (B17); free-text subscription (B8).
- Misc low items are itemised in each area file under "Gaps to fix" (A21-28, B18-21, C12-22, D19-24, E22-30).

## Decisions I need from you (ordered)

1. **Priority storage (theme 2):** keep the 5 Hebrew tiers as the stored value and show P1..P4 only as labels (recommended), or migrate with a mapping?
2. **Viewer export (theme 6):** disable PDF/ZIP/HTML/XLSX for viewers to match the backend (recommended), or change the backend role so viewers may export?
3. **Backend additions, yes/no each:** audit events for user + template changes (E4); extra `/api/list-outputs` / `list-states` fields (E19); users columns (E17); memory columns (D14); raised restore upload cap or session invalidation (E7/E8); `error_code` in API errors (E21); narrative language parameter (D22).
4. **PDF-builder approvals** (CLAUDE.md requires explicit approval): Golden 5 pins (option b) vs read-only automatic top 5 (option a, recommended: no builder change), key-topics body, English headings, regression chapter, draft watermark.
5. **Wiz:** bulk default selection none (legacy, recommended) vs all; AI enrichment opt-in (recommended); by-ID keeps "no exclusion" (legacy) or adopts rules.
6. **Version PDF of a stored version (D8):** legacy client path vs new server endpoint.
7. **Brand rename** Wizi -> "CSPM Report Builder" and `document.title` change: intended?
8. **Timezone:** hard-coded `Asia/Jerusalem` (new) vs viewer's local zone (legacy).

## Proposed order of work

1. **Mock-correction pass (FIX-MOCK items, no decisions needed):** NEXP, audit vocabulary and fields, memory kind mapping, version/draft/scan cards, product-form validation, restore limits and copy, Wiz exclusion/bulk/query model, single-source export options, AI picker and gating, kit tier-threshold consistency. Needs decisions 1-2 first for the two policy items; the rest can start now. Touches `frontend/` only.
2. **Phase 3 wiring spec** (SPEC items): memory side-effect table, session layer, persistence design, error-code map, two-call publish, payload whitelist. Written into `.plan/ui-upgrade.md` section 3.
3. Then Phase 3 wiring proper, starting with Overview, Exceptions, Products, Audit log.

## Corrections to earlier docs
- `phase2/*/parity.md`: 13 "kept" claims are absent in code (A1, B3, C2, D1, E6 incl. the AI model picker "moved to the profile menu"); each area file has a "parity.md corrections" section to apply.
- Project memory `architecture-wizi-import-paths.md` says two paths: there are three.
- `HANDOFF.md` item 3 (parity audit) is now done; item 4 (fixture fields) is answered by theme 11 above.

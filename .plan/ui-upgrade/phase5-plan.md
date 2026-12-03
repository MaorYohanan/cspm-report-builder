# Phase 5: Report workspace core (plan written 2026-12-03, from a read-only planning pass)

Goal: the Current report (Details, Findings, and the data the Review/Export steps read) runs on a REAL working report instead of mock fixtures. The working report is stored in the legacy snapshot JSON (same `cspm_report_autosave` key and shape), product memory side effects go through the API, save-as-version / load-version work, AI and templates are live. Wiz import (Phase 6) and Review/Export + PDF (Phase 7) are out of scope but plug into the store. Never touched: `buildReportHtml`, `pdf_service.py`, `templates/report_template.html`, `static/`, `index.html`, `backend/`.

## Corrections to older docs (found by the planning pass)
- Legacy restore of the autosave is SILENT (export.js:555-571), not a prompt. New UI: restore silently + dismissible banner "Restored from your last session", quarantine anything discarded.
- Legacy has no `beforeunload` prompt (it flushes on unload). Guard only replace paths (load version, Library load, JSON import, new report); flush on `pagehide`; prompt on leave only when autosave is in error.
- Legacy dirty hash is weak (findings count + JSON length). New hash covers meta + findings.
- "Delete all" writes NO memory in legacy; batch/single delete write `deleted`. The mock was wrong.
- Duplicate detector reads the product's newest DRAFT else newest PUBLISHED snapshot (products.py:1038-1175), not "the loaded snapshot"; pairs are matched by id (stale after edits).
- Legacy "AI improve" on one finding = remediation enrichment (`/api/summarize-remediation`, unshifts a robot-prefixed summary into recs), not a text rewrite; `/api/suggest` is the per-field improver in the form.
- `useAiSettings.aiEnabled` is not yet fed from `/api/health` in live mode.
- The rate limiter counts every POST/DELETE/PATCH (30 per 60 s per IP): AI calls, memory writes and version saves share it.
- Saved versions carry `formDraft`; the server overwrites top-level `version` with the version string. Normaliser ignores both; version builder omits `formDraft`.
- `fillPriorityDefaults` runs only on JSON-file import.
- A seam already exists: `data/versions.ts` `setWorkingReportSource()`, `useHasWorkingReport()`, `NoWorkingReportError`.
- ~12 hard-coded `/mock/report/*` links + `pages/ReportFindings.tsx` placeholder at `/report/findings` must go.
- NOTE: the planner reported a "338-file dirty tree"; actual state at planning time was the gaps agent's ~50 files (no baseline problem).

## Decisions (user delegated: "you may start Phase 5"; recommendations adopted 2026-12-03, listed in the final report for review)
- D1 notes: persisted in the local autosave only; stripped from versions and files (versions are immutable and shared).
- D2 ids after delete: NO automatic renumbering (ids stay stable for diffs, duplicates, memory); add an explicit "Renumber ids" action for a tidy PDF. (Legacy renumbers silently.)
- D3 risk `auto`: resolve to the computed tier label at build time, remember `auto` in the sidecar.
- D4 product picker: optional "Report target" product picker in Details; set automatically when a version is loaded; without a product memory carry-forward and duplicates are disabled (as legacy).
- D5 viewers: read-only on the working report (can load and browse); Library Load stays enabled for viewers.

## Architecture (Foundation, lands first)
- `src/lib/report/` pure (no React, no `mocks/` imports; ESLint-enforced): `legacy.ts` (contract types), `normalize.ts` (port of applySnapshot findings.js:1431-1532, unknown keys kept in `extra`), `convert.ts`, `snapshot.ts` (`buildSnapshot(doc, 'autosave'|'version'|'file'|'render')`, `docHash`), `ids.ts` (`repairIds`), `persistence.ts`, `memoryMatch.ts` (+ parity test against legacy memory-match.js), `defaults.ts`.
- `src/data/report/`: `store.ts` (zustand `ReportDoc` = meta + findings + extras + formDraft + sidecar ctx + persist status + rev), `hooks.ts`, `ports.ts` (MemoryPort, AiPort, DuplicatesPort; mock + live), `src/mocks/reportDoc.ts` the ONLY fixture seed.
- Persistence: `cspm_report_autosave` (byte-compatible with legacy), `cspm_report_defaults`, `export-*` keys mirrored; new keys `cspm2_report_ctx` (sidecar), `cspm2_report_backup_prev`, `cspm2_report_autosave_corrupt`. Never overwrite non-empty with empty except explicit "new report"; refuse to overwrite an autosave with `version` > 1; `storage` event banner.
- `screens/_lib/reportStore.ts` stays as a compat facade (existing ~800 mock tests are the Foundation acceptance); deleted in the last package.
- Smart templates: import the legacy pure modules unchanged via a Vite alias `@legacy` -> `../static/js/src` (fallback: TS ports with parity tests).
- Plug points for Phases 6/7: `store.append`, `store.mutate`, `setUnmatchedMemory`, `buildSnapshot('render')`, `loadSnapshot(raw, origin)`.

## Packages (after Foundation, parallel)
- F0 Foundation (~5-6 d): everything above + live routes for report-details/findings/finding-edit/wiz-import/review/export + replace hard-coded `/mock/report/*` links + shared API additions (detect-duplicates, suggest, summarize-remediation, exec-summary, key-topics) + empty per-package i18n catalogues + extract-only split of `FindingsWorkspace.tsx` into hooks + fixtures recorder extension (F0b).
- A Details/meta/readiness (~3 d): Details bound to meta (raw strings kept until edited), defaults, new report with backup, SaveStatus incl. error/click-to-save, restore banner, product picker, readiness/rail/ContinueCard read the doc, Review/Export fixture reads replaced by doc hooks.
- B Version + file round trip (~3 d): working-report source, VersionCard on the real product (create draft -> confirmed publish, partial-failure state), load version / Library load with replace guard.
- C Findings workspace core editing (~6 d): store-backed list/detail/form/bulk, legacy id rules, duplicate-as-clone, notes, image-only evidence, free-text owner, perf at 3,000 findings.
- D Dismiss/delete/product memory (~5 d): `planMemory` planner + `runEffects` (temporary = snapshot/rollback; others throttled with persisted pending queue), inverse-effect undo, stale-memory strip, filter-rule dialog via real hook.
- E AI (~3 d): capabilities from `/api/health`, per-field improve, enrichment with skip rules/backoff/throttle/opt-in confirm, typed exec-summary/key-topics hooks.
- F Templates + duplicates (~5 d): active org templates, generic + smart templates via `@legacy`, duplicates dialog live (confirmation for large products, stale-pair handling).
- Merge order: C, D, F, E, B, A. Foundation owns `api/*`, `data/index.ts`, `i18n/index.ts`, `liveRoutes.ts`, `router.tsx`, `FindingsWorkspace.tsx`.

## Risks (top) and the proof for each
R1 autosave/restore data loss (corrupt/throwing storage tests, browser reload/kill-tab/two tabs/legacy app on `/`); R2 version immutability and partial saves (fetch-mock sequences, no notes/formDraft in posted body, 409 on in-place update); R3 memory side effects (planner golden table + legacy parity, 429 mid-batch, audit log + memory screen in browser); R4 field loss on round trip (corpus contract test); R5 RTL/keyboard regressions (mock suite as acceptance, keyboard-only walkthrough, axe); R6 performance at 3,000 findings (budgets: patch < 20 ms, snapshot+stringify < 300 ms); R7 fixture leakage / legacy coexistence (ESLint boundary, blank first render test); R8 AI privacy/cost/rate (opt-in confirm, throttle, backoff, abort, gating).

## Definition of Done
typecheck + lint + full tests green, build OK; round-trip contract over the whole corpus; leak guard; `git diff --stat` shows no change to backend/, app.py, static/, index.html, report_template.html, pdf_service.py; `frontend/scripts/check-phase5-live.mjs` (temp DB copy, own processes) scenarios S1-S10 (Details reload + autosave shape, defaults, 3,000-finding perf he/en, add/edit/duplicate/batch, exclude/acknowledge/temporary/delete with memory + audit + undo, temp rollback, draft->publish + 409 + load back, Library/Versions load with guard, duplicates + AI gating, legacy app reads the new autosave/defaults); keyboard-only walkthrough he + en; parity rows closed in `parity-audit/A-report-workspace.md` and `parity-master.md` themes 1, 3, 4, 10, 12.

## Rollback points
Tags: `ui-p5-baseline` (before Foundation), `ui-p5-foundation`, `ui-p5-pkg-a` ... `ui-p5-pkg-f`, `ui-p5-done`. No DB/backend change in this phase; the autosave stays in the legacy shape, so a rollback loses only the sidecar and the three extra `cspm2_report_*` keys. Never push; never touch the real DB or port 8080 (temp copy, ports 8765/8766/5197 only).

# Live data layer: how to wire a screen to the real API

Phase 3 foundation. Reference implementation: the Products REGISTRY (`screens/products/Registry.tsx`, `data/products.ts`,
`screens/products/registry.live.test.tsx`). Read those three files first; this page is the contract.

## The pieces (all under `src/`)

| Piece | File | Rule |
|---|---|---|
| Raw API types | `api/types.ts` | One type per endpoint, API names, verified against the route code and `api/__fixtures__` |
| Endpoints | `api/endpoints/index.ts` | One typed function per endpoint, RAW responses. Add yours here |
| Adapters | `api/adapters/index.ts` | PURE `raw -> domain`. Unit-test each against a recorded response |
| Domain types | `api/domain.ts` | What screens get. A field the API does not have is LEFT OUT (or optional, mock-only), never invented |
| Query keys | `api/queryKeys.ts` | `qk.*` for every query, `invalidate.*` for every write. Never type a key twice |
| Client | `api/client.ts` | `apiFetch`, `ApiError` (`kind`, `code`, `field`, `status`), global 401/403 behaviour |
| Errors -> text | `api/errorMessages.ts` | `t(errorMessageKey(err))` / `messageKeyOf(e)`. The server text (Hebrew sentences) is never shown |
| Session | `api/session.ts` | `useSession()`, `useCan('editor')`. One hook in both modes |
| Data mode | `api/dataMode.tsx` | `useDataMode()` = `'mock' \| 'live'`, set per route (`handle: dataModeHandle`) |
| Links | `app/hrefFor.ts` | `useHrefFor()` -> `hrefFor('product-versions', {productId})`. NEVER hard-code `/mock/...` for a screen that has a live route |
| Live routes | `app/liveRoutes.ts` | `LIVE_ROUTES` (screen id -> path) and `LIVE_WIRED` (screens that read real data) |
| Test helpers | `test/fetchMock.ts`, `test/fixtures.ts` | `installFetchMock`, `liveRoutes()`, `fixtureBody()`, `meAs()` |

## The hook contract (one module per domain in `src/data/`)

```ts
export type ProductsData = DataResult<ProductSummary[]> & { actions: ProductsActions };
// DataResult<T> = { status: 'loading' | 'error' | 'ready'; data: T | undefined; error: ApiError | null; refetch(): void; isFetching: boolean }

export function useProducts(): ProductsData {
  const mode = useDataMode();
  const mock = useMockProducts();            // wraps the existing zustand store / fixtures; always ready
  const live = useLiveProducts(mode === 'live'); // react-query, `enabled` only in live mode
  return pickByMode(mode, mock, live);       // BOTH are always called: hook order never depends on the mode
}
```

* Mock and live return the SAME domain type. Fields the API lacks are optional on the type and filled by the mock only; the screen
  must render without them (see `ProductCard`: no severity mix claim when `severity` is absent).
* Queries use `useApiQuery` and mutations `useApiMutation` (`api/queryClient.ts`): typed `ApiError`, and a module-level fallback
  client so a screen renders in a unit test without a provider. Inside the app the RootLayout provides the client.
* Every mutation calls ONE `invalidate.*` helper in `onSuccess` (what a write makes stale is documented in `queryKeys.ts`).
* Actions return promises and reject with `ApiError`. The screen decides: field errors under the field (`productErrorsFromApi`),
  everything else `toast.error(t(messageKeyOf(e)))`.
* Retry policy (`createQueryClient`): GET retried twice for network / 5xx only, never 4xx; mutations never retried; `staleTime` 30 s;
  window-focus refetch on. The session query always refetches on focus.

### Adding a domain (checklist)

1. Types: raw in `api/types.ts` (read the route code, then record a real response), domain in `api/domain.ts`.
2. Endpoint function(s) in `api/endpoints/index.ts`; key(s) + `invalidate` rule in `api/queryKeys.ts`.
3. Adapter in `api/adapters/index.ts` + a test in `adapters.test.ts` against `__fixtures__` (extend
   `scripts/record-api-fixtures.py` when the shape is not recorded yet, then re-run it: see below).
4. `src/data/<domain>.ts` following the contract above; export from `src/data/index.ts`.
5. Screen: replace direct store / fixture reads with the hook; `StateGate status={status} error={error} onRetry={refetch}`;
   gate controls with `useCan(...)`; links through `useHrefFor()`.
6. Add the screen id to `LIVE_WIRED` (`app/liveRoutes.ts`, one id per line): the "demo data" chip disappears from its live page.
7. Test the screen in live mode like `registry.live.test.tsx` (fetch mock + recorded responses; loading, empty, error, role gating,
   each write, a 400 with a field, a 403).

## Errors -> StateGate

`StateGate` takes `status` and `error`:

| Data | Gate state | Shown |
|---|---|---|
| `status: 'loading'` | skeleton (`skeleton` prop or the generic one) | `data-testid=state-loading` |
| `status: 'error'` | banner + Retry (`onRetry={refetch}`) | the text of `errorMessageKey(error)` (by KIND: network, server, forbidden, rateLimit ...) |
| `status: 'ready'` + `isEmpty` | the empty state / `emptySlot` | `data-testid=state-empty` |
| `status: 'ready'` | children | |

A `?state=` preview still wins in MOCK mode (the review states keep working); in LIVE mode `useScreenState()` ignores the URL: the
state is always `default` and the role comes from the session (`?role=` is ignored, closed (viewer) while `/api/me` loads).
401 never reaches a screen: the client starts a full-page navigation to `/auth/login` (a Flask route at the origin root).
403 reaches the screen as `kind: 'forbidden'` and has already refetched `/api/me` (a demoted user loses the controls).

## Routes and links

* A screen with a live route is mounted at both its `/mock/...` path (data mode `mock`) and its live path (data mode `live`) by
  `router.tsx`: add one line to `LIVE_ROUTES`; the route table, `findScreenByPath` and `hrefFor` follow.
* A page the user reaches from the live app that is NOT wired keeps its `/mock/...` address plus `?shell=live` and shows the
  "demo data" chip (`PageLayout`). `shell=live` is a kept param, and `keepParams` adds it to any hard-coded `/mock/...` link written
  on a live page, so the sidebar of a demo page still points at the live routes.
* `useProductParam()` reads `?product=` in mock mode and the route param `:productId` in live mode. In live mode it still returns a
  `Product` shaped object built from the live summary (`summaryToProduct`, a TRANSITION SHIM: the Products work replaces the
  sub-pages' use of the mock `Product`, then deletes it).
* Product sub-pages (versions, compare, scans, memory, settings) now resolve every link through `useHrefFor()` / `useTimelineHref()`; there is no hard-coded `/mock/...` target left in them (Phase 3, 2026-12-02).

## Recording fixtures

`python scripts/record-api-fixtures.py` builds the Flask app against a TEMP COPY of `instance/app.db` (never the real file), calls
the GET endpoints with the Flask test client, ANONYMISES everything (`scripts/fixture_anonymiser.py`: the mapping is derived from the data, nothing real is hard-coded; ids become `product-a`, `sub-001`, owners `Owner A`, titles and free text synthetic text of the same shape; it aborts without writing if a real value survives), caps lists and
writes `src/api/__fixtures__/*.json` + `_meta.json` (what the copy had and what was seeded inside it). The fixtures are therefore safe to commit to the public fork. `api/contract.test.ts` has a leak guard (allow-list of the synthetic shapes, contains no real string) and fails when a
recorded shape no longer matches `api/types.ts`. Synthetic ids in tests: `product-a` (overdue), `product-b` (published versions, detail), `product-c` (upcoming, memory), `product-d` (draft only), `product-e` (no snapshot).

## Phase 4 domains (governance, admin, library)

Hooks in `src/data/`, all following the contract above (mock + live both always called, same domain type, `{status, data, error, refetch, isFetching, actions}`):

| Hook | Domain type (`api/domain.ts`) | Actions | Backend facts that matter |
|---|---|---|---|
| `useFilterRules()` | `FilterRuleLive` (= the mock `FilterRule`; pair rules split into `pattern` + `path`/`resource`/`namespace` = the FIRST value; `seconds?` = every value with its own method, set only for a multi-value rule or one on another method than the rule's (`secondValuesOf` reads both shapes); `malformed?`) | `create`, `update`, `setActive` (optimistic, rolled back), `remove`, `setActiveMany` (throttled) | `GET /api/wizi/exclude-rules` returns ALL rules. 409 `duplicate` (`duplicateRuleId(e)`), 400 codes `pattern_empty`, `pattern_too_long`, `pair_malformed`, `regex_unsafe`, `rule_bad_field/operator`; `ruleFieldErrors(e, isPair)` maps them to form fields. A TOGGLE re-validates the rule: an unsafe regex rule cannot be switched on (400 `regex_unsafe`). The server validator is authoritative; `regexSafety.ts` stays the pre-check |
| `useMemoryAll()` | `MemoryEntryLive[]` + `products`, `failedProducts` | `remove(entries)` (throttled, stops at 429) | NO cross-product endpoint: `GET /api/products` then a memory read per product, 4 at a time; a failing product is isolated; entry id is `<productId>::<server key>` (the server key is only unique per product) |
| `useUsers()` | `UserLive` (id, email, role, createdAt) + `meId` | `add`, `setRole`, `remove` | self role change / self delete are 400 `self_role_change` / `self_delete`; demoting or deleting the LAST admin is 400 `last_admin` (`guardUserChange` explains it before the click); e-mail lower-cased by the server; 409 `user_exists`; create, delete and role change are audited (`user.create` / `user.delete` / `user.role_change`) |
| `useOrgTemplates()` | `OrgTemplateLive` | `create`, `update`, `setActive`, `remove` | name unique by exact match (409 `template_name_taken`), title required, name <= 200 / title <= 500 characters (400 `too_long` + `field`), new = active, every write is audited (`template.create|update|toggle|delete`); every write also invalidates the ACTIVE list (`qk.templates`) and the audit log |
| `useBackup()`, `useLastBackup()` | `BackupData` (`downloading`, `restoring`, actions), `LastBackup` | `download({save})`, `restore(file)`; `checkBackupFile` | download = ZIP blob + `Content-Disposition` name (never logged); restore = ONE multipart request, replaces ALL tables incl. users (with OAuth on the server keeps the signed-in admin: `restore(file)` resolves `{keptAdmin: 'inserted' | 'promoted' | null}`): codes `restore_no_file` / `restore_not_zip` / `restore_invalid` (400, nothing changed), `restore_failed`, `restore_partial` (500, data WAS restored), 413 `tooLarge` (cap 50 MiB, `BACKUP_UPLOAD_MAX_BYTES`); success invalidates every query. Last backup = newest `system.backup` audit event |
| `useLibrary()` | `LibraryListing` of `LibraryFileLive` + `retentionDays` | `remove`, `removeMany` (throttled), `upload` (throttled), `download`, `loadState` | state id = 12 hex, OUTPUT id = file name; outputs paged by the hook (200 per page); delete routes exist for both; retention: server start deletes outputs older than `CLEANUP_DAYS` (default 30); `retentionDays` is `output_retention_days` of `GET /api/health` (0 = cleanup off, null = unknown -> generic copy); `LIBRARY_RETENTION_DEFAULT_DAYS` is only the mock's value |

Shared pieces: `api/serverErrors.ts` (pure classifiers: the server's machine `code` -> form `field`, plus a status fallback for an answer without a code; the sentence is never parsed; `restore_failed` never claims "rolled back"), `data/throttle.ts` (`runThrottled` for bulk writes: one request at a time, per-item failures isolated, 429 / 403 / 401 / network / 5xx STOP the run and report `remaining`; `mapLimited` for bounded-concurrency reads), `lib/saveBlob.ts`, `apiDownload` + `formData` in `api/client.ts`.
`created_at` of rules, users and templates is a NAIVE UTC string under SQLite (no `Z`): `adapters.utcInstant` completes it.
Fixtures: the recorder REPLACES the exclude rules, users and templates inside its temp copy by synthetic rows and lists the Library from a synthetic temp directory (`_meta.json` -> `replacedInCopy`).

## GAPS: fields the mock types have and the API does not (decided: leave out)

| Mock field | Live |
|---|---|
| `Product.description`, `Product.cloud`, `Product.openFindings`, `Product.severity`, trend sparkline data | absent from `ProductSummary` (optional, mock only). The registry card shows no severity mix and no cloud in live mode |
| `Product.ownerEmail` in the list | only in `GET /api/products/<id>` (`ProductsActions.loadInput`) |
| `ProductVersion.findingsCount`, `ProductVersion.author`, `.date` | `VersionRecord` has `savedAt` / `publishedAt` instants, no count, no author |
| `PipelineRow.trend` | always `[]` in live mode (the pipeline endpoint has no history) |
| `ExceptionRecord.id` | client key `<productId>::<findingId>`; no author, no exception date, no report version |
| `AuditEvent.action` / `entity.type` typed to the 23 known actions | `string`: unknown actions pass through raw (`AuditEventLive`) |
| audit `actor_role`, `outcome` | not returned by the API |
| `MemoryEntry` status, last seen, created by, loose match | not stored; `MemoryEntryLive` has subscription, title, ruleKey, source, reason |
| `FilterRule` scope / note / author / hit counter, `UserRecord` name / last sign-in / status, template priority / owner, library date / owner / product / version | not in the API; the live domain types have none of them |
| restore: the per-reason list of rejected files (traversal, symlink, missing files ...) | the server sends one `code` per failure (`restore_no_file` / `restore_not_zip` / `restore_invalid` ...): no list of which files |

## Backend facts that differ from what the mocks assumed

* `GET /api/me` with OAuth off returns `{oauth_enabled:false, authenticated:true}` only (no email, no role): every gate is a no-op.
  With OAuth on and no session it answers 401 with a JSON body, so the session probe is `quiet`.
* The audit log is `GET /api/admin/audit-log` (under `/api/admin`), page envelope `{items, page, page_size, total}`.
* Flask's 413 is an HTML page, not JSON; `draft_exists` is a machine code in `error` (`{error: "draft_exists", message: "<Hebrew>"}`);
  the exclude-rule, user, template and restore routes send an additive `code` next to the `error` sentence (BL-63); every other `error` is a Hebrew or English sentence.
* Output retention: `GET /api/health` carries `output_retention_days` (the CLEANUP_DAYS the server applies at startup, 0 = off). The recorder runs with CLEANUP_DAYS=0, so the recorded health fixtures say 0.
* A version's `versionType` is what was requested at save time: a published `1.1` can say `draft` (in-place draft saves).
* After login Flask redirects to `/` (the legacy UI) and `/auth/login` has no `next` parameter: cutover must handle both.

## Phase 5 report store (the working report)

The Current report (Details, Findings, and what Review / Export read) is ONE document: a zustand store holding a `ReportDoc`.
Plan and decisions: `.plan/ui-upgrade/phase5-plan.md`. Code: `src/lib/report/` (pure) and `src/data/report/` (store, hooks, ports).

### Layers and boundaries

| Layer | Where | Rule |
|---|---|---|
| Contract + pure logic | `lib/report/` | `legacy.ts` (wire types, storage keys), `normalize.ts`, `convert.ts`, `snapshot.ts`, `ids.ts`, `persistence.ts`, `defaults.ts`, `memoryMatch.ts`. NO React, NO zustand, NO import from `mocks/ api/ data/ screens/ components/ kit/ app/` (ESLint `no-restricted-imports` in `eslint.config.js`, proven by `data/report/boundary.test.ts`) |
| Store | `data/report/store.ts` | `createReportDocStore({storage, seed})` -> a vanilla zustand store. Two instances in `instances.ts`: LIVE (`localStorage`, starts empty) and MOCK (no storage, seeded by `mocks/reportDoc.ts`) |
| Hooks | `data/report/hooks.ts` | the contract above: BOTH instances' hooks are always called, `pickByMode` chooses; only the instance of the CURRENT mode is hydrated |
| Ports | `data/report/ports.ts` | `MemoryPort`, `AiPort`, `DuplicatesPort` (+ `useReportPorts()`): the only way the workspace talks to the outside. Mock implementations live in `mocks/reportPorts.ts` |
| Fixtures | `mocks/reportDoc.ts`, `mocks/reportPorts.ts` | the ONLY fixture modules `data/report` may import (one file each: `instances.ts`, `ports.ts`); everything else there may use `import type` from `mocks/types` only |

### The document

`ReportDoc` = `meta` (the 17 legacy fields, unknown keys in `meta.extra`) + `findings` (`DocFinding[]`: the legacy finding with its `_` fields, a client-only `uid`, unknown keys in `extra`) +
`formDraft` + `extras` (unknown top-level keys: `status`, `savedAt`, `_scan_*` ...) + `ctx` (sidecar: `productId`, `loaded` version, `riskAuto`, `unmatchedMemory`) + `rev` + `persist` + `notices`.
`normalizeSnapshot(raw, {origin})` is the port of the legacy `applySnapshot` (same defaults, env=cloud migration, `splitLines` for string technical / policies / recs); `fromLegacy` / `toLegacy` are lossless
(`toLegacy(fromLegacy(normalize(x))) == normalize(x)` over every `lib/report/__corpus__/*.json`: SYNTHETIC files, add a case there when you find a new shape).
`repairIds` fixes empty / duplicate ids without renumbering anything else (decision D2); `normalize` only WARNS, the store repairs on restore / load / append.

`buildSnapshot(doc, purpose)` is the one place that decides what leaves the document:

| purpose | notes | formDraft | extras | `_` fields | `_wizSourceId` |
|---|---|---|---|---|---|
| `autosave` | kept | kept | kept | kept | dropped (legacy) |
| `version`, `file`, `render` | dropped | dropped | dropped | kept | dropped |

`uid` is never written. `docHash(doc)` covers meta + every finding (the legacy hash was count + JSON length).
Loading: `loadSnapshot(raw, 'version' | 'file', ctx?)` (a saved version: `formDraft` and the string `version` are ignored; a numeric `version` > 1 is refused).

### Store contract

* Every write goes through `mutate(recipe)` (or `setMeta`, `patchFindings`, `removeFindings`, `replaceFindings`, `append`, `setCtx`, `setUnmatchedMemory`, `loadSnapshot`, `newReport`, all built on it). One call = one `rev` bump = one autosave schedule.
  Untouched findings keep their object identity: derive views with `useMemo` on the array (or `docToWork`'s WeakMap) so a patch re-renders only what changed.
* Hydration is LAZY and IDEMPOTENT: importing the module reads nothing; the first hook of the live mode (or `hydrate()`) reads the autosave once. A restore is silent + a `restored` notice (a banner, package A); corrupt / newer-schema / unavailable storage each give a notice and a blank doc.
* Plug points for later phases: `append(items)` (Phase 6 Wiz import: any object shape, normalised, uid + unique ids), `setUnmatchedMemory(entries, scope)`, `snapshot('render')` (Phase 7 PDF), `loadSnapshot(raw, origin, ctx)`, `registerWorkingReportSource()` (Versions tab; called once from `main.tsx` since package B).

### Version and file round trip (package B)

* **Save**: `main.tsx` calls `registerWorkingReportSource()`; the version snapshot is `buildSnapshot(doc, 'version')` (no notes, no formDraft, no uid, no unknown top-level keys, `_` fields kept). An empty report is refused before any request (`NoWorkingReportError`); `useWorkingReportAvailable()` tells a screen first. `useVersions().actions.save/publish` join a second identical call that is still on the wire (one request).
* **The Save-a-version card** (`screens/report/_parts-import/export/VersionCard.tsx` + `versionCardSource.ts`): mock and live sources behind one interface. Live: the product is `ctx.productId` (picker in the card), latest / draft / x.9 rollover from `lib/versioning`, TWO calls (create = always a draft, `draft` updates the open one in place; then a CONFIRMED publish, still blocked by the readiness blockers). A failed publish after a saved draft says "Saved as draft vX, publish failed" and retries ONLY the publish. 409 `draft_exists` / 400 "no draft" re-read the list and flip the card.
* **"Saved" has one definition** (`data/report/versionBridge.ts`, `lib/report/replaceGuard.ts`): the `docHash` of the report equals the BASELINE written when it was last saved as a version (`markReportSaved`) or loaded (`loadReport`). The baseline lives in its own key `cspm2_report_baseline` (not in the sidecar, not read by the legacy app). Publishing only moves `ctx.loaded.status` (`syncLoadedStatus`): edits made after the draft are not in the published version.
* **Replace guard**: every path that REPLACES the working report goes read -> `checkReport` (normalise) -> `useReplaceGuard()` -> `loadReport`. The guard asks only when something would be lost: `unsaved` (a baseline exists and differs) or `nonEmpty` (never saved/loaded here); a blank report, one that only holds the profile defaults, or one equal to its baseline never asks. Entry points: Versions tab "Load", Library "Load" (viewers may load), `useImportReportFile()` (`screens/_lib/reportLoad.tsx`, JSON-file import for the Phase 7 button: `inputProps` + `open()` + `importFile(file)`; BL-39 priority defaults are filled for files only; the legacy alerts are `unreadable` / `invalid` / `not-report`, plus `future-version`). A "new report" action should call `useReplaceGuard()` first (package A owns it).
* A loaded **version** starts with `ctx = {productId, loaded:{version,status}}`; a saved state or a file starts with none (a stale target must not receive the next save). The server's string `version` and the saved `formDraft` are ignored (origin `version`).

### Autosave contract (R1: never lose the user's work)

* Key `cspm_report_autosave`, legacy shape (the legacy app at `/` reads what we write and the other way round). New keys: `cspm2_report_ctx` (sidecar, bound to the autosave text it was written with: a legacy write in between makes it stale and it is ignored), `cspm2_report_backup_prev`, `cspm2_report_autosave_corrupt`. `cspm_report_defaults` and the three `export-*` keys keep their legacy names and values (`lib/report/defaults.ts`).
* Write 500 ms after the LAST change, again every 10 s but ONLY while `rev` changed (this is also the retry after a failed write), and synchronously on `pagehide` / `visibilitychange: hidden`. `flush()` = click-to-save.
* `persist.status`: `idle | saved | error | blocked | conflict` (+ `failure`: `quota | blocked | unavailable | future-version | refused-empty`). A failed write never throws and never loses the doc; the user sees the status (package A).
* Safety rules (`persistence.ts`, unit-tested with throwing / full / corrupt storage): corrupt text is quarantined before anything overwrites it; an EMPTY report never overwrites a NON-EMPTY autosave unless this session itself held work (an emptied report is the user's choice; `newReport()` is explicit); an autosave with `version` > 1 is never overwritten (status `blocked`); the previous autosave is copied to `backup_prev` before the first overwrite of a session and before every replace (`loadSnapshot`, `newReport`).
* Another tab / the legacy app writing the key: an unmodified doc adopts it (`external-adopted` notice); a modified one enters `conflict` and autosave pauses until `resolveConflict('keep-mine' | 'use-theirs')`.
* Budgets (R6, `data/report/perf.test.ts`, 3,000 findings): one patch < 20 ms (measured ~0.3 ms), `buildSnapshot` + `JSON.stringify` < 300 ms (measured ~25 ms). A report of that size is ~4.7 MB: close to the 5 MB localStorage quota, so a `quota` failure is a real, handled state.

### Adding a package (A-F)

1. Read the doc through `hooks.ts` (never `useReportStore` for new code: that is the mock flow store, deleted in the last package). Write through `useReportActions()` / `useReportDocStore().getState().mutate(...)`. Put pure logic in `lib/report/` (new file + test), not in the screen.
2. Anything the outside world does goes behind a PORT (`ports.ts`): keep the interface, complete the live implementation, and give the mock one a deterministic answer in `mocks/reportPorts.ts`. Do not change a port signature without telling the Foundation owner.
3. Shared files are owned by the Foundation (`api/*`, `data/index.ts`, `i18n/index.ts`, `app/liveRoutes.ts`, `router.tsx`, `FindingsWorkspace.tsx`): your package owns its own i18n catalogue pair (`i18n/screens-report-live-<letter>.{en,he}.json`, no key may exist in two files) and, for the Findings workspace, its own hook file (`useEditorActions` / `useBulkActions` C, `useDismissActions` + `MemoryStrip` D, `useEnrichActions` E, `useDuplicateActions` + `TemplateSlot` F), all fed by `WorkspaceCtx`.
4. Wire the screen: replace the mock reads, add its id to `LIVE_WIRED`, test it in live mode (a fresh browser must render blank: see `screens/report/findings.live.test.tsx`; no fixture string may appear).
5. Links: `useHrefFor()` always; the six report screens have live routes (`/report/*`) since the Foundation.

### The `@legacy` alias (smart templates, priority defaults)

`@legacy/<file>.js` resolves to `static/js/src/<file>.js` (`vite.config.ts` `resolve.alias`, `server.fs.allow: ['..']`). Add one minimal `declare module '@legacy/<file>.js' { ... }` per file you import to `src/lib/legacy/legacy.d.ts`
(proof: `src/lib/legacy/legacy.test.ts`). The legacy files stay read-only and must be pure (no DOM at import time). The alias reaches OUTSIDE `frontend/`: see "Build context" in `docs/architecture.md`.

### AI (package E)

- **Capabilities**: `useAiCapabilities()` (`data/ai.ts`) fetches `GET /api/health` in live mode (same `qk.health` key as the library / versions hooks, one request) and feeds `useAiSettings.setCapabilities` (flag, model list, default). Every AI control reads the store flag; mock mode keeps the `?ai=off` URL flag. Call it where an AI control lives (shell `AiMenu`, `FindingsWorkspace`).
- **Port calls are single requests** (`liveAiPort`: trim, refuse blank / over-5000 / 0 or over-500 findings locally, optional model). Retry, backoff and the rate budget are the caller's: `data/aiEnrich.ts` (`runEnrichment`: skip rules, 429/502 retries after 3 / 6 / 9 s, 500 ms gap, per-finding cache, ~20 calls per rolling minute shared app-wide through `aiBudget` because the server's 30/min limiter also counts memory writes and version saves, abort via `AbortSignal`).
- **Enrichment** (`useEnrichActions`) is the detail action AND the batch: opt-in confirm first (the finding text goes to Gemini), writes through `ws.patchEach` (latest row, autosave follows), ONE undo for the batch, nothing for viewers. The per-field improver is `useAiImprove` (`POST /api/suggest`, field = label, `exception_reason` for reasons).
- **Messages**: `aiErrorMessageKey(e)` / `aiIssueMessageKey(issue)` (501 -> the not-configured copy, 429 / 502 / 400 AI wording, abort -> `null`). Phase 7 hooks: `useExecSummary()`, `useKeyTopics()` (`run(input)` -> text or null; state `idle | working | done | error`, `cancel`, `reset`); no UI yet.

### Findings workspace on the live document (package C)

The Findings step edits the working report for real. `FindingsWorkspace` calls both workspaces (hook order never depends on the mode) and picks one: MOCK = the local-state `useWorkspace`, LIVE = `useStoreWorkspace(live, canWrite)` (`data/report/workspace.ts`). Both implement the same `Workspace` interface (`screens/report/_parts/model.ts`), so the action hooks (`useEditorActions`, `useBulkActions`, `useDismissActions`, `useEnrichActions`, `useDuplicateActions`) never know which one they talk to.

| Piece | File | Rule |
|---|---|---|
| Row model <-> document | `data/report/workFinding.ts` | `docToWork(doc)` (memoised per DocFinding, rows carry hidden `uid` + `doc`) and `applyWork(base, row)`: only fields the row CHANGED relative to `docToWork(base)` are converted back, everything else keeps the document's value byte for byte (unknown severity text, untouched technical lines, notes with extra keys, `extra` bags). Unmapped row fields (history, createdAt, productId ...) are dropped. `applyWork` returns `base` itself when nothing stored changed |
| Operations | `data/report/workspaceOps.ts` | `createWorkspaceOps(store, allowed)`: `replace` (undo snapshots map back through each row's `doc`), `patch`, `patchEach` (own patch per id in ONE write), `dismiss`, `restore`, `remove`, `upsert` (new finding appended at the END, id kept unique), `duplicate` (legacy clone inserted right after the original, next free id of its CATEGORY), `renumber` (explicit, legacy `reorderFindingIds`). One call = one `mutate` = one rev bump; a no-op writes nothing; `allowed()` is the viewer guard (D5) |
| Pure rules | `lib/report/findingEdit.ts`, `lib/report/evidenceImage.ts` | `nextFindingId`, `renumberIds`, `cloneFinding`, `insertAfter`, note time (`formatNoteTime` writes the legacy `he-IL` text, `noteInstant` reads an ISO instant or nothing); evidence = IMAGES ONLY as base64 data URLs (`isValidDataUrl`), resized to <= 800x500 PNG through an injectable `EvidenceImageEnv` (canvas) |
| Form <-> legacy | `screens/report/_parts/formModel.ts`, `formDraft.ts`, `technicalLines.ts` | tested end to end in `formModel.test.ts` (FormValues -> `buildFinding` -> row -> `applyWork` -> stored legacy finding) |

Behaviour worth knowing: ids never renumber on delete (D2), the overflow menu has an explicit "Renumber ids" (confirm + Undo); duplicate is immediate in LIVE (the mock keeps its add-form flow); a bulk edit of N findings is one write and one undo; notes are `{text, time}` in the autosave only (D1: `buildSnapshot('version' | 'file' | 'render')` strips them); the open form is kept in `doc.formDraft` (400 ms debounce, only while it differs from where it started) and reopened once after a reload; a viewer (`canWrite` false) gets no controls and every operation is a no-op. Budgets measured on 3,000 findings (`data/report/workspaceOps.perf.test.ts`): one edit + row view ~0.3 ms, bulk edit of all 3,000 ~20 ms, autosave snapshot + stringify ~16 ms, filter + sort ~3 ms.

### Templates and duplicates (package F)

**Templates.** `useActiveTemplates()` (`data/templates.ts`) reads `GET /api/templates/active` for EVERY role (editors and viewers; Phase 0 fix B2). The catalogue of the add / edit form is pure (`lib/report/templates/`): `generic.ts` (the 10 built-in texts, word-for-word copy of `findings.js`, compared with the legacy source by `templates.test.ts`), `smart.ts` (typed facade over the legacy `template-fill / secret-fill / config-fill / vpc-fill` modules through `@legacy`: `smartVariants()`, `fillSmartTemplate()`, `mergeTechnical()`), `plan.ts` (the import-time `planTemplates` / `applyPlan` / non-mutating `applyTemplatesTo` for Phase 6), `catalogue.ts` (`buildCatalogue(org)`, `matchingFirst`). Typings of the legacy modules: `src/lib/legacy/templates.d.ts`. Expected outputs are the legacy modules run in Node on synthetic inputs: regenerate `lib/report/templates/__fixtures__/legacy-outputs.json` with `node scripts/gen-template-fixtures.mjs`.
Apply rules (`screens/report/_parts/templateApply.ts`, the legacy dropdown handler): plain templates replace category / id / title / severity / description / impact / recommendations; a smart template rebuilds the text from the OPEN form, keeps the severity of an existing finding, warns about `<PLACEHOLDERS>` it could not fill, and writes reference URLs into the technical details only (de-duplicated by URL, the pinned Wiz link stays last). Viewers see the picker read-only.

**Duplicates.** `useDuplicateActions` gates the menu item (product = `ctx.productId`, a saved version via `useVersions(productId)`, >= 2 findings) and `DuplicatesDialog` runs `useReportPorts().duplicates.detect` (loading, the `requiresConfirmation` step then `?confirmed=true`, per-failure copy via `aiIssue`, the 85% empty note). The server compares the SAVED snapshot, so every pair is matched to the working report by id AND title (`lib/report/duplicates.ts`); anything else is shown as STALE and can only be skipped. Keep A / B removes the dropped finding (`ws.remove`) and writes `deleted` / "merged with X" to product memory through `useReportPorts().memory` (one entry per `_sourceSubscriptions`, rule key kept, Undo removes them again). The count of still-actionable pairs is written to `ctx.duplicatePairs` (readiness). A viewer cannot merge (no overflow menu; the dialog also disables Keep).

### Product Memory side effects (package D)

Dismissing, restoring and deleting a finding keep the product's memory in step (the next import must not resurrect a deleted finding or forget an exception). Pure planner `lib/report/memorySync.ts` (`planMemory(subject, action, ctx)` -> `MemoryEffect[]` + user note; golden table in `memorySync.test.ts` against the legacy `memory-match.js` rules), runner `data/report/memorySync.ts` (`runEffects`, `runTemporary`, `replayPending`, `dropStaleEntry`), hook `screens/report/_parts/useMemorySync.ts` (product, port, feedback), UI `useDismissActions.ts` + `MemoryStrip.tsx`.

| Action | Memory call | Notes |
|---|---|---|
| exclude / acknowledge | `POST` `excepted` / `acknowledged`, one per `_sourceSubscriptions` (else `_sourceSubscription`), reason + `rule_key` | applied locally first, then written through `runThrottled` (30 mutations / 60 s / IP is shared app-wide) |
| temporary | `POST` `temp_excepted` per subscription (fallback: the plain `subscription` field), no reason | a TRANSACTION: `GET` memory, write all, on ANY failure roll back (re-POST what existed, DELETE what did not) and apply NOTHING locally. Blocked for acknowledged findings |
| restore / reject-loose | `DELETE` by `rule_key`; `clear_siblings` only when `_pipelineScan === true` | |
| delete (one / batch) | `POST` `deleted` (reason = the exception reason) | none when a filter rule covers it (`remember=false`); **"delete all" writes NOTHING** (legacy parity) |
| Undo (toast) | the INVERSE effects (restore <-> dismiss; a delete over an exception writes the exception back) against the product the action wrote to | the toast says so; when memory cannot be changed it says the undo is local only |

A write that hits 429 / 403 / network stops the run; the rest (and the failed one) go to `ctx.pendingMemory` (persisted in the sidecar, survives `loadSnapshot` / `newReport`), one entry per (product, subscription, title) so the last decision wins. `MemoryStrip` shows "N memory entries not saved - Retry now"; `usePendingMemory(canWrite, true)` replays by itself (1.5 s after a screen opens with a queue left by an earlier session, then every 65 s, never after a 403). The 2000-entry cap (429 `Memory limit reached`) is reported, not queued. All runs of one store are serialised. No product -> no write and the "not saved: no product" note; viewers get no controls. The stale-memory strip lists `ctx.unmatchedMemory` (set by the Wiz import, Phase 6) and drops an entry with `DELETE ?reason=stale_dropped`. `ctx.memory.transition(prev, next)` is the hook for the add / edit form (call it before the row is replaced).

## Phase 6 Wiz import: Foundation contracts (F0)

Plan: `.plan/ui-upgrade/phase6-plan.md`. The Wiz import step runs on the real routes; this Foundation lands the shared contracts, the packages (P1a filters, P1b builders, P2 query, P3 bulk, P4 rows / by-id, P5 flow) build on them in parallel.

| Layer | Where | Rule |
|---|---|---|
| Pure library | `lib/wiz/` | `types.ts` (`WizQueryTypeId`, `WizItem`, `ImportPath`, `ImportInput`, `ImportPlan`, `WizRowView`, `WizRuleInput` ...), `registry.ts` (the 12-type registry + per-type filter caps + the corrected `bulkDefaultsFor`; `mocks/wiz.ts` re-exports it), `nodes.ts` (typed raw nodes). NO React, NO `mocks/ api/ data/ screens/ ...` imports (ESLint, proven by `lib/wiz/boundary.test.ts`) |
| Legacy pure modules | `lib/legacy/legacy.d.ts` | `declare module` typings for `pod-namespace`, `builtin-exclude`, `wiz-reference`, `resource-cap`, `report-technical`, `linkify`, `new-findings`, `priority-defaults` (completed), `template-fill` (helpers; the smart-template part is in `templates.d.ts`). `exclude_rules.js` cannot be imported (core.js / findings.js / i18n.js) and is ported. Proof: `lib/legacy/legacy.wiz.test.ts` |
| API | `api/types.ts`, `endpoints` (`getWizStatus`, `listWizSubscriptions`, `wizIssues`, `wizBulkFetchSingle`, `wizFindById`, `wizIgnoreIssue`), `adapters` (`adaptWiz*`, request builders `wiz*Request`, `wizScopeFields`), `queryKeys` (`qk.wiz.*`, `invalidate.wizConnection`), `serverErrors` (`wizIssue`, `isWizRetryable`, `isWizRunStopper`) | `/bulk-fetch` (all types) and `/projects` are NOT wrapped on purpose |
| Data | `data/wiz.ts` | `WizSource` port (mock `mocks/wizSource.ts`, live `createLiveWizSource`), hooks `useWizStatus`, `useWizSubscriptions`, `useWizActions`, `wizErrorMessageKey` |
| Report store | `data/report/store.ts` `applyImport(plan)` | ONE `mutate`: updates keep uid + notes, removals, appends, optional `replaceAll` (start fresh: flush, `backup_prev`, then drop everything) |
| Memory | `MemoryPort.remove(..., {marker: 'consumed' \| 'stale_dropped'})` | live = `DELETE /api/products/<id>/memory/entry?reason=<marker>`; the mock records calls in `mockMemoryRemovals` |
| Screen contract | `screens/report/_parts-import/ctx.ts` `WizLiveCtx` | `WizCtx` is generic (defaults = the mock screen); `WizLiveCtx` = derived `WizRowView` + `WizScopeInput` + `rules` state (D1) + `resolved` + `actions` |
| i18n | `i18n/screens-report-wiz-a .. e.{he,en}.json` | empty, one pair per package, key prefix `scr.report-wiz-<letter>.`; the shared error copy is `scr.api.err.wiz.*` in `screens-shared` |

### Backend facts that matter (read from `backend/routes/wiz.py`, not assumed)

* EVERY POST counts toward the 30 / 60 s / IP limiter (query, each bulk stage, by-id, ignore). Each `WizSource` POST first takes a slot of the shared `mutateBudget` (`data/throttle.ts`, a `CallBudget` of 24 per 60 s; `acquire` waits abortably, `onWait` tells the screen), and a 429 `saturate()`s it so the next call waits a full window. GETs are free but every Wiz GET is a live Wiz call. No Wiz route sends `Retry-After`; a 429 comes only from the app's own limiter.
* `GET /status` is ALWAYS 200 (`{enabled}` | `{enabled, totalIssues}` | `{enabled:false, error:"Connection failed"}`): fetch once, never on window focus. `GET /subscriptions` walks every Wiz page: once per session.
* `POST /issues` ignores `first` without a cursor (all pages, `hasNextPage:false`): the client never sends `first` or `after`. The response root key IS the `queryType` (also for `endOfLifeFindings`). `warning` = the subscription text matched nothing (results NOT narrowed).
* `POST /bulk-fetch-single`: 400 without a subscription or with an unknown type, 501, 502 (URL / connection / timeout), 500 (anything else). The filter is fixed server side (`bulkDefaultsFor`: CRITICAL + HIGH; OPEN + IN_PROGRESS; CSPM `FAIL`; EAPM has NO status; NEXP / SSC none).
* `POST /find-by-id`: 404 `{error, id}` is `{kind:'not-found'}` in the source; 400 without an id. `POST /ignore-issue`: 400 for a bad UUID or an unknown type (malware included), 200 `{notSupported}` for network exposures, 502 for a Wiz error.
* `wizIssue(e)`: 501 notConfigured, 502 (and any 5xx but 500) upstream, 500 internal, 429 rateLimit, 400 invalid, 404 notFound. Server sentences (Hebrew or English) are never shown.

### Fixtures: HAND-BUILT, not recorded

Wiz cannot be recorded (unreachable from tests, and no real data may be committed), so `api/__fixtures__/wiz.*.json` (48 files) come from `frontend/scripts/wiz_fixture_synth.py` (`python frontend/scripts/wiz_fixture_synth.py`; `--check` says whether they are current). They carry `source: "hand-built ..."`, POSTs carry `httpMethod` + `request` (NOT `method`: that key is reserved for what the recorder wrote into the temp DB copy). Node field lists are checked against the GraphQL selections of `backend/graphql/queries.py` by `lib/wiz/nodes.contract.test.ts` (it PARSES that file); `api/contract.test.ts` has the route-envelope checks and an allow-list leak guard (`wizLeaks`, proven non-vacuous). Synthetic ids look like `a003b001-0000-4000-8000-0000c0de0001` (the `c0de` marker is what the Phase 5 guard allows), service accounts like `example-compute@developer.gserviceaccount.com` (the built-in filter reads those names).

### Data flow as shipped (S1 + S2a)

```
screen (WizImport + _parts-import/*)  ->  WizLiveCtx (ctx.ts)  ->  useWizActions()  ->  WizSource  ->  api/endpoints  ->  /api/wizi/*
                                                                         |                                 (live: createLiveWizSource, every POST takes a slot of mutateBudget)
                                                                         +-- mock: mocks/wizSource.ts (synthetic RAW nodes from the fixture rows, same shapes as the routes)
raw WizItem[]  ->  lib/wiz/rowView (buildRowViews + classify)  ->  rows on screen (excluded rows are FLAGGED and unselectable, decision D2)
"Import"       ->  useImportFlow.runFlow:  runImport (lib/wiz/pipeline.ts, pure)  ->  planTemplates offer  ->  product memory  ->  ONE store.applyImport(plan)  ->  toast / Undo / consume / stale strip / enrichment OFFER
```

* **`WizSource`** (`data/wiz.ts`) is the only way a screen reaches Wiz: `status`, `subscriptions`, `issues`, `bulkSingle`, `findById`, `ignore`. Live and mock are both called by the hooks; `pickByMode` chooses, so mock mode and live mode run the SAME screen components and the SAME pipeline. `WizActions` is the hook-shaped view of it (what `ctx.actions` holds).
* **Budget.** Every POST (query, each bulk stage, by-id, ignore) takes a slot of `mutateBudget` (24 per 60 s, below the server's 30 so memory writes and AI calls of the user still fit). `acquire` waits abortably and tells the screen through `onWait` ("Waiting for the request limit: N s"). A 429 `saturate()`s it, so the next call waits a full window. GETs (`status`, `subscriptions`) are free.
* **Bulk runner** (`_parts-import/useBulkRun.ts`): one `bulkSingle` per selected type, strictly in sequence. A failed type (502 / 500 / 400) goes into `errors` and the run goes on; `retry` runs just those and merges. Cancel aborts the request in flight and keeps what finished; types never started are `notRun` and count as failed for the stale-memory guard. A 429 pauses (up to 2 pauses per stage), 501 / 403 / network stop the whole run. The subscription is mandatory (no request without it). SSC (`softwareSupplyChainFindings`) is offered, labelled "not scoped by Wiz" and narrowed in the browser to the resolved subscription names (decision D3).
* **Pipeline stages** (`lib/wiz/pipeline.ts`, one function, a profile per path `query | bulk | by-id`): 1 normalise, 2 built-in filter on the RAW node, 3 user rules on the RAW node (`classify` in `filters.ts` is the only caller of `matchRule`), 4 SECR pre-merge, 5 title index of existing findings, 6 aggregate (query: VULN > 5, EOL; bulk: VULN > 5 with source-id skip, EOL + inventory, VPC firewall >= 2, malware by name), 7 group by rule id then skip / merge-by-title / build, 8 post-process the CREATED findings only (priority defaults, resource cap + Reference line, `_ruleKey`, `_sourceSubscription`, Namespace line). Stage 9 (templates, memory) belongs to the flow hook, before the single commit. By-id = the same builders, priority defaults only. The three paths are NOT symmetric on purpose (ported from legacy, plan C / D4): see `PROFILES`.
* **Rules gate (D1).** While the rules are loading or failed, query and bulk import are blocked (`rulesGate`); by-id is not (it applies no rule). A failed rules fetch therefore never imports unfiltered.
* **Report side.** `applyImport(plan)` is one `mutate` (one rev bump, one autosave). "Start fresh" replaces at COMMIT time (D5), after `backup_prev` (`cspm2_report_backup_prev`) was written; the toast carries an Undo. The Undo restores the findings (and the stale strip) but CANNOT undo the DELETEs of consumed temporary memory entries already sent. Memory needs a product in the report sidecar (`cspm2_report_ctx`, bound to a saved report: an EMPTY report forgets its product on reload) and a subscription text.
* **Opt-in AI.** After an import the enrichment card only OFFERS ("N findings, the text is sent to Gemini"). Nothing is sent until the button is pressed; `/api/health.ai_enabled === false` disables it with the reason. Findings that carry only the generic "treat the finding" recommendation are not candidates.
* **Mock-only design / test hooks** (never applied in live mode): `?wiz=connected|unreachable|rate-limited|not-configured` (`connection.ts`), `?fetch=error` (the FIRST query and the FIRST by-id lookup fail with a 502, the retry works), `?bulk=partial|fail` (`mockHooks.ts`: vulnerability / inventory / data findings, or every type, fail once). `?mode=bulk|by-id|query` and `?sub=<account id, name or external id>` work in both modes (`?sub=` with an unknown text stays free text).

### Proof against a fake Wiz (real browser)

`frontend/scripts/fake_wiz_server.py` is a launcher: it sets fake `WIZI_*` variables, imports the real `app.py` UNCHANGED, assigns `backend.routes.wiz._wiz_service = FakeWiz()` (the routes' own lazy-singleton slot) and blocks every network entry (`urllib.request.urlopen`, DNS, non-loopback `connect`) so no real call can happen. `FakeWiz` answers from the SYNTHETIC builders of `wiz_fixture_synth.py` and implements exactly what the routes call (`_graphql`, `resolve_subscription`, `fetch_cloud_accounts`, `fetch_all_findings_paginated`). Sentinel subscriptions: `sub-fail` (first fetch of vulnerability findings 502, of host configuration 500, retry works), `sub-slow` (2.5 s per fetch), any unknown text resolves to nothing (the server's "not found" warning). A JSON control file (`FAKE_WIZ_CTL`) switches the 429 of the app's own limiter and the `ai_enabled` flag of `/api/health` on and off; every call "Wiz" received is logged (`FAKE_WIZ_LOG`) so the script can prove WHAT was asked (CSPM carries `result`, SSC carries no filter). Modes: `ok`, `unconfigured`, `unreachable` (real `WizService`, blocked network). `frontend/scripts/check-phase6-live.mjs` copies the app, this launcher and a copy of the database into a temp directory, starts four servers (8768 ok + fake AI, 8769 not configured, 8770 unreachable, 8771 OAuth viewer) and drives them with Edge. Needs `npm run build`. It never touches `instance/app.db`, `backend/`, `app.py` or port 8080; screenshots go to its argument and are never committed.


## Phase 7 Review and Export: plumbing (F0b)

`data/exports.ts` (`useExporter`) is the ONE place an export happens; screens only render its state. Flow per kind: whitelisted body (`lib/report/exportPayload.ts`) -> exact UTF-8 byte size and the 20 MB cap (`checkCap`: ok < 75 %, near warns, over is refused locally with the `tooLargeLocal` copy; `render-pdf` counts characters and the others bytes on the server, the client counts bytes) -> ONE POST through `ReportPorts.exports` -> `saveBlob` under `buildFilename` (`lib/report/fileName.ts`, port of findings.js:2646-2658) -> `cspm_has_exported = '1'` after PDF / ZIP / report-HTML success only (D8) -> remembered in a session store (`useLastExport`, `useExportHistory`; session memory, not the sidecar).

- Kinds: `pdf`, `zip`, `interactiveHtml`, `xlsx` (server) and `csv`, `json`, `reportHtml` (browser), `serverSave` (`POST /api/upload-state`, raw JSON). Server kinds and `serverSave` need an editor (D5): `can(kind)` / `canExportKind`; a viewer is refused locally and nothing is sent.
- Busy lock per kind (a double click returns `{reason: 'busy'}` and sends nothing), AbortController aborted on unmount, per-kind `errors` kept for the screen (`exportErrorKey`: 400 incl. "No findings to export", 403, 413 as JSON AND as Flask's HTML page, 429, 5xx, 501, network; an abort has no message). Catalogue: `i18n/screens-report-live-p7.*.json`, prefix `scr.report-live-p7.`.
- The HTML is an ARGUMENT (the builder is `lib/report/html`, a separate package). CSV (`lib/report/csv.ts`) is a byte-equal port of export.js:22-82 (tested against the real handler cut out of the legacy file).
- Mock mode (`mocks/exportPort.ts`): the old timers (PDF 1800 ms, other formats 1100 ms, server save 800 ms), synthetic bytes, NO file saved and no flag written. Screens feed the old `?pdf=fail` / `?fail=NNN` hooks through `setMockExportFailure(status)`; `?payload=near|over` is the `measuredBytes` override of the run methods. The mock-only `ExportPort.settle` is the pause for browser-built formats.
- Payload hygiene (D3): PDF meta = client, cloud, env, reportDate, consultant, teamName, footerText only; ZIP / interactive HTML / XLSX = render snapshot minus `meta.coverImage`; findings pass `stripInternalExportFields(omitAcknowledgedFindings(..))` (`@legacy/export-sanitize.js`) and then lose `uid`, `notes`, `_wizSourceId`. `env` and `reportDate` go out as the legacy DOM held them (known stages in the order dev, test, prod, preprod; `DD/MM/YYYY`).

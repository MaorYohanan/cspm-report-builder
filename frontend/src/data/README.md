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
| `useFilterRules()` | `FilterRuleLive` (= the mock `FilterRule`; pair rules split into `pattern` + `path`/`resource`/`namespace`; `malformed?`) | `create`, `update`, `setActive` (optimistic, rolled back), `remove`, `setActiveMany` (throttled) | `GET /api/wizi/exclude-rules` returns ALL rules. 409 `duplicate` (`duplicateRuleId(e)`), 400 codes `pattern_empty`, `pattern_too_long`, `pair_malformed`, `regex_unsafe`, `rule_bad_field/operator`; `ruleFieldErrors(e, isPair)` maps them to form fields. A TOGGLE re-validates the rule: an unsafe regex rule cannot be switched on (400 `regex_unsafe`). The server validator is authoritative; `regexSafety.ts` stays the pre-check |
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

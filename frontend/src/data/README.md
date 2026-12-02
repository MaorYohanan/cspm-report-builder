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
* Links still hard-coded to `/mock/products/...` inside the product sub-pages (`ProductVersions`, `ProductScans`, `ProductSettings`,
  `DiffList`) belong to the Products work: migrate them to `useHrefFor()` / `useTimelineHref()` when wiring each page.

## Recording fixtures

`python scripts/record-api-fixtures.py` builds the Flask app against a TEMP COPY of `instance/app.db` (never the real file), calls
the GET endpoints with the Flask test client, ANONYMISES everything (`scripts/fixture_anonymiser.py`: the mapping is derived from the data, nothing real is hard-coded; ids become `product-a`, `sub-001`, owners `Owner A`, titles and free text synthetic text of the same shape; it aborts without writing if a real value survives), caps lists and
writes `src/api/__fixtures__/*.json` + `_meta.json` (what the copy had and what was seeded inside it). The fixtures are therefore safe to commit to the public fork. `api/contract.test.ts` has a leak guard (allow-list of the synthetic shapes, contains no real string) and fails when a
recorded shape no longer matches `api/types.ts`. Synthetic ids in tests: `product-a` (overdue), `product-b` (published versions, detail), `product-c` (upcoming, memory), `product-d` (draft only), `product-e` (no snapshot).

## GAPS: fields the mock types have and the API does not (decided: leave out)

| Mock field | Live |
|---|---|
| `Product.description`, `Product.cloud`, `Product.openFindings`, `Product.severity`, trend sparkline data | absent from `ProductSummary` (optional, mock only). The registry card shows no severity mix and no cloud in live mode |
| `Product.ownerEmail` in the list | only in `GET /api/products/<id>` (`ProductsActions.loadInput`) |
| `ProductVersion.findingsCount`, `ProductVersion.author`, `.date` | `VersionRecord` has `savedAt` / `publishedAt` instants, no count, no author |
| `PipelineRow.trend` | always `[]` in live mode (the pipeline endpoint has no history) |
| `ExceptionRecord.id` | client key `<productId>::<findingId>`; no author, no exception date, no report version |
| `AuditEvent.action` / `entity.type` typed to the 16 known actions | `string`: unknown actions pass through raw (`AuditEventLive`) |
| audit `actor_role`, `outcome` | not returned by the API |
| `MemoryEntry` status, last seen, created by, loose match | not stored; `MemoryEntryLive` has subscription, title, ruleKey, source, reason |

## Backend facts that differ from what the mocks assumed

* `GET /api/me` with OAuth off returns `{oauth_enabled:false, authenticated:true}` only (no email, no role): every gate is a no-op.
  With OAuth on and no session it answers 401 with a JSON body, so the session probe is `quiet`.
* The audit log is `GET /api/admin/audit-log` (under `/api/admin`), page envelope `{items, page, page_size, total}`.
* Flask's 413 is an HTML page, not JSON; `draft_exists` is the only machine code (`{error: "draft_exists", message: "<Hebrew>"}`);
  every other `error` is a Hebrew or English sentence.
* A version's `versionType` is what was requested at save time: a published `1.1` can say `draft` (in-place draft saves).
* After login Flask redirects to `/` (the legacy UI) and `/auth/login` has no `next` parameter: cutover must handle both.

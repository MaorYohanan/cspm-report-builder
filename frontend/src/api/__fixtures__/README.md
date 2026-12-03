# Recorded API fixtures

Produced by `python scripts/record-api-fixtures.py` (repo root). Every file is `{url, status, body}` plus, for the Phase 5 write fixtures, optional
`method`, `request` (the JSON that was sent), `headers` (only where a header matters) and, for hand-built values, `source`. `_meta.json` says what the
copy had and what was seeded / replaced / written in it (`rowsInCopy`, `seededInCopy`, `replacedInCopy`, `writesInCopy`).

The repo has a public fork: **no real names, e-mails, product names, titles, rule ids, subscription ids or evidence are committed.** Everything is
anonymised by `scripts/fixture_anonymiser.py` (mapping derived from the data, the recorder ABORTS and writes nothing if a real value survives) and
`api/contract.test.ts` has an allow-list leak guard (`leakProblems`, also proven to fail on real-looking values).

Synthetic vocabulary: `product-a`, `Product A`, `sub-001`, `Owner A`, `owner@example.com`, `Example finding 001` / `ממצא לדוגמה 001`, rule keys
`<queryType>|rule-001`, `example-resource-N`, every data URL = one tiny PNG, free text = `Example text` / `טקסט לדוגמה`.

## Phase 1-4 reads (unchanged by Phase 5)

GET-only recordings against a TEMP COPY of `instance/app.db`: `me.*`, `health.*`, `products.*`, `pipeline`, `versions.list`, `versions.detail`,
`exceptions`, `memory`, `audit-log*`, `templates.*`, `exclude-rules`, `users`, `list-states`, `list-outputs*`, `scan-status.*`, `errors.*`,
`backup.download`. A re-run keeps the committed bytes when only timestamps differ.

## Phase 5 (report workspace): the WRITES section

`--writes` (default on; `--no-writes` records only the reads). Everything below runs AFTER the reads, in the same process, ONLY against the temp copy
(`assert_copy_only()` runs before every non-GET request; the copy and the temp Library directory are deleted at exit). The real database is only
copied as a plain file (never opened). The Gemini service is replaced by a canned stub INSIDE the recorder process (no network, no key, no model);
the 501 cases are recorded before the stub is installed. Seeded products are `product-l..s` in `_meta.json` -> `writesInCopy.products`.

### Version snapshots (`GET /api/products/<id>/versions/<ver>`, legacy `{version, meta, findings, formDraft}` + the server's version fields)

| Fixture | Produced by | Covers |
|---|---|---|
| `snapshot.import-published` | `POST /versions` + `/publish` | Wiz-import report: full meta key set, full finding field list, `_ruleKey` + `_sourceSubscription` on every finding, empty `formDraft` |
| `snapshot.legacy-old` | same | OLD snapshot: `env` holds the cloud (no `cloud`), no `reportLang` / `teamName` / `coverImage` / `formDraft`; lists as newline strings; one evidence string; findings missing `policies` / `priority` / `evidence`; a Hebrew title; `owner` = `"sub, sub"` |
| `snapshot.exceptions` | same | the four exception kinds: exclude `{active, reason}`, acknowledge `kind`, temporary `source: temp_excepted`, consumed temp `_wasTempActioned` + `_tempActionReason`; plus `_matchedLoosely` and a plain finding |
| `snapshot.evidence` | same | evidence arrays (2 / 1 / 0 screenshots) and `meta.coverImage` as data URLs (replaced by the tiny PNG) |
| `snapshot.formdraft` | same | `formDraft` with `editingIndex`, edited fields, `prioritySelect` / `priorityCustom`, pending evidence |
| `snapshot.pipeline-draft` | models (what the scan worker writes) | a DRAFT after a pipeline scan: `_pipelineScan`, `_sourceSubscription(s)`, `_resources` (full list), `_ruleKey`, `_matchedLoosely`, `_wasTempActioned`, acknowledge, the `VULN-001` aggregate (no rule key); `findings_count` + `_excluded_by_rules` are KEPT by the server, `_scan_*` / `_unmatched_memory` are stripped |

### Autosave and state file

| Fixture | Produced by | Covers |
|---|---|---|
| `autosave.minimal` | HAND-BUILT (`scripts/fixture_synth.py`), no database; url `localStorage:cspm_report_autosave` | a brand-new untouched report (every meta key, empty findings, empty form draft) |
| `autosave.full` | hand-built | cover image, every exception kind, pipeline provenance, a form draft in progress |
| `autosave.formdraft` | hand-built | an edit in progress |
| `autosave.legacy-old` | hand-built | the old shape (as `snapshot.legacy-old`) |
| `autosave.unknown-keys` | hand-built | unknown keys in meta, a finding, the top level (must survive a round trip) |
| `autosave.future-version` | hand-built | `version: 2` (the new UI must refuse to overwrite it) |
| `state.file` | synthetic file in the temp Library, `GET /api/download-state/<id>` (fixed id `0a1b2c3d4e5f`; the upload route would generate a random one) | attachment headers + body (= `autosave.full`) |
| `state.not-found` | same route | 404 `{error: "State not found"}` |

### Product memory (`/api/products/<id>/memory[/entry]`)

| Fixture | Covers |
|---|---|
| `memory.all-sources` | all four sources (`excepted`, `deleted`, `temp_excepted`, `acknowledged`), with and without `rule_key`, a Hebrew title. The committed Phase 4 `memory` fixture has only 3 entries and no rule key |
| `memory.post.ok` | POST -> `{ok: true, key: "<subscription>::<title>"}` (lower-cased) |
| `memory.post.400-bad-source`, `memory.post.400-no-title` | 400 `{error}` |
| `memory.post.limit-429` | the REAL cap: 2000 filler rows inserted in the copy, then a POST -> 429 `Memory limit reached` (no monkeypatching) |
| `memory.delete.ok` | DELETE with `rule_key` -> `{ok: true}` |
| `memory.delete.consumed-temp` | `DELETE ...?reason=consumed` (auto-consumed temp entry) -> `{ok: true}` |
| `memory.delete.400-bad-marker` | unknown `?reason=` -> 400 |
| `rate-limit.429` | the limiter reads `RATE_LIMIT_MAX` at import time, so the module value is lowered to 2 for three POSTs (restored after): 429 `{error: "Rate limit exceeded"}`; the server sends NO `Retry-After` header (only `Content-Type`) |

### Version writes (`POST /api/products/<id>/versions`, `.../versions/<ver>/publish`)

`versions.post.400-no-draft` (type `draft`, nothing to update; Hebrew sentence), `versions.post.400-missing-field` (no `notes`),
`versions.post.201` (new draft summary), `versions.post.201-draft-update` (type `draft` overwrites in place, same version string),
`versions.post.409-draft-exists` (type `minor` while a draft exists; Hebrew sentence), `versions.publish.200`, `versions.publish.409`
(`Version already published`), `versions.post.201-after-publish` (the next minor version is `1.1`). Requests omit `formDraft` (what the new UI posts).

### Duplicates (`GET /api/products/<id>/findings/detect-duplicates`)

`dupes.no-snapshot` (200 `{pairs: [], warnings: ["No snapshot found"]}`), `dupes.too-few`, `dupes.requires-confirmation` (151 findings in one
category: `requiresConfirmation`, `categoriesOverLimit`, the server's Hebrew message), `dupes.501-no-key` (no key, no stub),
`dupes.pairs` (stub: pairs enriched with the full findings; a pair pointing at a missing finding id is dropped), `dupes.pairs.confirmed`
(`?confirmed=true`: the limit warning), `dupes.502-service-error` (stub raises `RuntimeError`).

### AI (`/api/suggest`, `/api/summarize-remediation`, `/api/generate-exec-summary`, `/api/generate-key-topics`)

`ai.<route>.501` (no key), `.ok` (stub: `{suggestion|summary|topics, model}`; key topics are ONE newline-separated string), `.400`
(suggest, summarize, exec-summary, key-topics), `ai.suggest.502` and `ai.key-topics.502` (stub raises: `{error: "API error 503: ..."}`).

## Cases the routes cannot produce (not invented)

- A 413 on `POST /versions` (50 MiB body): no fixture (a request that size is not worth recording).
- `exec-summary` / `key-topics` truncation (500+ findings): `Too many findings` is the only server answer; not recorded.
- Real Gemini wording / latency / 429-fallback between models: the stub only returns canned synthetic text; the shapes are the real route shapes.
- `Retry-After`: the rate limiter sends none.
- A scan in progress for `DELETE /versions` is out of scope here.

## Re-recording

`python scripts/record-api-fixtures.py` from the repo root (the recorder needs `instance/app.db` only to COPY it). The Hebrew sentences the server returns
(`אין טיוטה לעדכון`, `יש לפרסם או למחוק ...`, the duplicates confirmation message) are allow-listed whole in the leak guard; any other Hebrew must come
from the synthetic vocabulary.

## Phase 6 (Wiz import): `wiz.*` are HAND-BUILT

Wiz is not reachable from tests and no real Wiz response may be committed, so `wiz.status.*`, `wiz.subscriptions*`, `wiz.issues.*` (one per query type + unresolved scope + 501 / 502), `wiz.bulk-single.*`
(one per type + unresolved + 400 / 500 / 501 / 502), `wiz.find-by-id.*` and `wiz.ignore.*` (48 files) are generated by `python frontend/scripts/wiz_fixture_synth.py` (`--check` reports drift), never by
the recorder. Each has `source: "hand-built ..."`; POSTs carry `httpMethod` + `request` (the key `method` stays reserved for what the recorder wrote into its temp DB copy). Envelopes follow
`backend/routes/wiz.py`; node field lists follow `backend/graphql/queries.py` and are checked against it by `lib/wiz/nodes.contract.test.ts`. Vocabulary: `sub-NNN`, `ext-NNN`, `Example finding NNN`,
`example-resource-NNN`, `Example text`, counter ids marked `c0de`, TEST-NET addresses, `svc-001@example.com`, and `example-compute@developer.gserviceaccount.com` (a Google default service-account name,
what the built-in import filter reads). Two Hebrew sentences are the server's own, allow-listed whole (`יש להזין שם Subscription`, the network-exposures not-supported message).

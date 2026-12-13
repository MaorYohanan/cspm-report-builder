# Testing Guide

The project has a lean pytest regression suite — runs in under a second, no external dependencies beyond `requirements.txt`. No frontend testing (the frontend is a compiled bundle, not importable modules). No CI/CD pipeline.

## Test Structure

```
tests/
├── conftest.py          # Shared fixtures: tmp_products_dir, client (Flask test client)
├── test_products.py     # Products blueprint — slugify, versioning, risk score, endpoint smoke tests
└── test_bulk_filter.py  # Bulk filter shapes — locks down the per-type GraphQL filter contract
```

## What Each File Covers

**`test_products.py`**
- `_slugify` — Hebrew → ASCII slug conversion, collision suffixes
- `_safe_param` — path-traversal prevention
- `_valid_version_str` — version string validation
- `_compute_risk_score` — severity weighting, exception exclusion
- `_next_version` — major/minor/draft increment logic
- 8 endpoint smoke tests against `products_bp` (create, get, list, update, delete, version save, publish, version delete)

**`test_bulk_filter.py`**
- Verifies the filter shape returned by `build_bulk_filter` for each of the 11 query types
- Catches silent breakage when Wiz filter field names change or new query types are added

**`test_ssc_query.py` (NOT a unit test)**
- A manual probe script: at import time it authenticates against the REAL Wiz tenant (credentials from `.env`) and runs live supply-chain queries
- `tests/conftest.py` lists it in `collect_ignore` and blanks `WIZI_CLIENT_ID` / `WIZI_CLIENT_SECRET` / `GEMINI_API_KEY`, so `pytest` never runs it; run it by hand only when you want to probe Wiz (`python tests/test_ssc_query.py`)
- The suite also points the app at a temporary SQLite file (`CSPM_SQLITE_PATH`), so no test run can open or migrate `instance/app.db`

## Running Tests

The Python suite is ~1,050 tests (~4 min in full). Most of the time goes to the tests that shell out to `node` (the pure `static/js/src` modules are exercised through Node) and a handful of real-browser tests (`test_bl43_html_export_filter_sort.py`, the interactive HTML export). Tests are auto-tagged in `tests/conftest.py`: `browser` (uses Playwright) and `node` (spawns node).

**The UI has its own suites (since the Phase 8 cutover the old page and its browser tests are gone):**

| What | Command (from `frontend/`, UPPERCASE drive letter on Windows) |
|------|---------|
| Types, lint, unit + component tests (~4,300 tests, ~5 min) | `npm run typecheck && npm run lint && npm test` |
| Real browser against the real Flask app on a temp DB copy (needs `npm run build` first) | `node scripts/check-phase8-cutover.mjs` (entry points, legacy prefs, 126-screen he/en/theme sweep with axe, entry budget), `check-phase4-live.mjs` .. `check-phase7-live.mjs` (feature flows, 332 checks for Review/Export) |
| PDF equivalence (real Playwright PDFs, ~7 min) | `python -I scripts/check-phase7-pdf.py` |

| When | Command | ~Time |
|------|---------|-------|
| While iterating (default) | `python scripts/run_tests.py` — runs only tests related to files changed vs HEAD | seconds |
| One feature | `python -m pytest tests/test_products.py -q` | seconds |
| Fast tier, no browser | `python -m pytest` (browser tests are deselected by default) | ~95s |
| Skip node tests too | `python -m pytest -m "not node"` | ~25s |
| Template / pure-module change | `python scripts/run_tests.py` (auto-adds browser tests) or `python -m pytest -m browser` | ~30s |
| Before merge to main | `python scripts/run_tests.py --all` (+ the `frontend/` suites above) | ~4 min |

`run_tests.py` links a changed file to tests that mention its path or module name; changes to models, database, conftest or pytest.ini run the whole non-browser suite; docs-only changes run nothing. Use `--base main` to diff a branch against main, `--list` to preview the selection.

Browser tests need ports 8765/8766 free and Microsoft Edge; they skip themselves otherwise.

### Real-data replay tests (the DB copy)

The two replay tests in `tests/test_smart_templates_v4.py` read a copy of the app database. Nothing needs to be prepared: the session fixture `replay_db_copy` (`tests/conftest.py`, helper in `tests/db_copy.py`) resolves the copy in this order:

1. `CSPM_DB_COPY=<path>` — explicit, always wins (a missing file skips the tests; there is no fallback).
2. A fresh copy of `instance/app.db` (+ `-wal`, `-shm`) made for the session in a new temp dir outside the repo (`tempfile.mkdtemp` under the system temp dir). It is made lazily (only when a replay test runs), checked with `PRAGMA quick_check` **on the copy**, and deleted when the session ends (also after failures). The original is only read as a plain file, never opened with sqlite and never written. Copy order is `-wal`, `-shm`, then the db; if the original changed while copying, the copy is repeated once.
3. The old manual copy `<tempdir>/dbcopy2/app.db`, if it exists (used when step 2 fails or there is no `instance/app.db`).
4. Otherwise the replay tests skip with a message that names the reason (no DB, temp dir not writable, integrity check failed).

Works the same through `python scripts/run_tests.py` and plain `pytest`; the variable is never set globally. With pytest-xdist each worker makes and removes its own copy. The copy holds real findings: keep it out of the repo and never commit it. If pytest's own temp dir is not writable on Windows (`pytest-of-<user>`), set `TEMP`/`TMP` to a writable folder before running.

Optional speed-up: `pip install pytest-xdist` then add `-n 4` for the non-browser tests (not installed by default; do not combine with `-m browser` since those files share ports).

---

## PDF Geometry Verification

After any change to `backend/services/pdf_service.py` (card splitter, height constants, or print CSS), render a real report to PDF and inspect the page geometry to catch spill pages, near-blank pages, and content overflow before merging.

### Setup

Install `pymupdf` from `requirements-dev.txt` (not a runtime dependency — do not add it to `requirements.txt` or the Dockerfile):

```bash
pip install -r requirements-dev.txt
```

### Approach

1. Export a representative report to PDF via the app (use a report with at least one multi-page finding and one table-heavy section).
2. Run the geometry check script (or inline in a scratch file):

```python
import fitz  # pymupdf

doc = fitz.open("path/to/report.pdf")
for i, page in enumerate(doc):
    page_h = page.rect.height
    blocks = page.get_text("blocks")  # list of (x0, y0, x1, y1, text, ...)
    if not blocks:
        print(f"Page {i+1}: BLANK")
        continue
    last_y = max(b[3] for b in blocks)
    content_h = last_y - min(b[1] for b in blocks)
    pct_blank = round((page_h - last_y) / page_h * 100, 1)
    print(f"Page {i+1}: last_y={last_y:.1f}, content_h={content_h:.1f}, blank={pct_blank}%")
doc.close()
```

3. Flag pages where:
   - `last_y` exceeds `page_h` (content spilled past the bottom of the page)
   - `pct_blank` exceeds ~60% (near-blank page — likely a sparse continuation)
   - A page with very low content immediately follows a dense page (orphaned heading or tail)

The constants that govern splitter behavior are `MAX_PAGE_CARD_HEIGHT_PX` (guard, `offsetHeight`-based) and `MAX_PACK_HEIGHT_PX` (packer, BCR-delta-based) inside `pdf_service.py`. Any change to those values requires a re-run of this check on a real render.

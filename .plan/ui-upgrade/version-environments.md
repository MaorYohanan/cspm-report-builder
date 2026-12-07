# Versions per environment (user round 2026-12-07, item h) - option A, approved by the user 2026-12-07

User decision: option A (an `environment` on each version, numbered per (product, environment): prod v1.0 and dev v1.0 coexist, one product instead
of a product per environment). Reason given: the real product list is small, and LATER (not now) reports / queries such as "every product that has no
production environment scanned". So the environment must be a real, queryable column, not text inside the snapshot JSON.

## Model
- `report_snapshots.environment VARCHAR(20) NOT NULL DEFAULT ''`. `''` = no environment (every existing row; also a mixed / unspecified report).
  Allowed otherwise: `prod`, `preprod`, `dev`, `test` (the four stages of Details), lower-case, validated in the app.
- Uniqueness `(product_id, environment, version)` (was `(product_id, version)`): SQLite cannot alter a constraint -> table rebuild
  (`backend/services/sqlite_schema.py`, same pattern as `set_memory_source_check`), done at dev startup in `app.py` and by an Alembic migration
  for production. A consistent backup copy (sqlite backup API) is written to `instance/backups/pre-environment-<stamp>.db` BEFORE the rebuild.
- Numbering, "latest", the one-draft rule and the draft-blocks-new-version rule are all per (product, environment).
- Address of one version: `/api/products/<id>/versions/<ver>?env=<env>`. `env` omitted = backward compatible: the only version with that number,
  and 400 `ambiguous` when several environments hold it (never a silent pick). List / detail answers carry `environment`.
- Save: body `environment` (optional, default ''). Scan: `start-scan` body `environment` (optional).
- `products.latest_version` stays "the newest snapshot of the product" (display only).

## Phases
1. Backend + DB + tests (API stays compatible: every existing client keeps working on `''` data).
2. Frontend: API types / adapters, scan dialog + save dialog choose the environment (default from the report's single stage / the product's env),
   versions table shows it and every row action passes it, compare / baseline (item e: last published OF THE SAME environment) / loaded report / PDF.
3. Docs (architecture, CONTEXT glossary), status.

Status 2026-12-07: phase 1 (af68980), phase 2 (31a9660) and phase 3 (docs) done locally, not pushed. Follow-up not done: overview / pipeline status stay product-level ("last published of any environment"); the exceptions rows carry no environment.

Rollback: every phase is its own local commit; the DB backup file is the data rollback; the column is additive (an old build ignores it, but the
rebuilt table has the new unique key, so restoring the backup is the way back).

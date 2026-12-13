"""SQLite schema helpers for changes SQLite cannot ALTER in place.

SQLite stores CHECK constraints inside the table definition, so widening
``ck_memory_source`` on an existing database requires rebuilding the table.
Used by both the dev-startup backfill in ``app.py`` and the Alembic migration.
"""
from __future__ import annotations

import logging

from sqlalchemy import text

_log = logging.getLogger(__name__)

_TABLE = "product_memory_entries"
_OLD_VARIANTS = (
    "'excepted','deleted','temp_excepted'",
    "'excepted','deleted'",
)
_FULL = "'excepted','deleted','temp_excepted','acknowledged'"
_BASE = "'excepted','deleted','temp_excepted'"


def _rebuild_memory_table(conn, new_sql: str, index_sqls: list[str]) -> None:
    """Rebuild product_memory_entries with ``new_sql``, preserving rows and indexes."""
    cols = [r[1] for r in conn.execute(text(f"PRAGMA table_info({_TABLE})")).fetchall()]
    col_list = ", ".join(f'"{c}"' for c in cols)
    old_idx = [r[0] for r in conn.execute(text(
        "SELECT name FROM sqlite_master WHERE type='index' AND tbl_name=:t AND sql IS NOT NULL"
    ), {"t": _TABLE}).fetchall()]
    for name in old_idx:
        conn.execute(text(f'DROP INDEX "{name}"'))
    conn.execute(text(f'ALTER TABLE {_TABLE} RENAME TO "_{_TABLE}_old"'))
    conn.execute(text(new_sql))
    conn.execute(text(f'INSERT INTO {_TABLE} ({col_list}) SELECT {col_list} FROM "_{_TABLE}_old"'))
    conn.execute(text(f'DROP TABLE "_{_TABLE}_old"'))
    for sql in index_sqls:
        conn.execute(text(sql))


def set_memory_source_check(conn, allow_acknowledged: bool) -> bool:
    """Make the SQLite ck_memory_source CHECK allow (or not) the 'acknowledged' source.

    Returns True when the table was rebuilt. No-op on a fresh/up-to-date table
    or when the table does not exist. On downgrade, 'acknowledged' rows are
    converted to 'excepted' first so the narrower CHECK holds.
    """
    row = conn.execute(text(
        "SELECT sql FROM sqlite_master WHERE type='table' AND name=:t"
    ), {"t": _TABLE}).fetchone()
    if not row or not row[0]:
        return False
    sql = row[0]
    has_acknowledged = "'acknowledged'" in sql
    if allow_acknowledged == has_acknowledged:
        return False
    index_sqls = [r[0] for r in conn.execute(text(
        "SELECT sql FROM sqlite_master WHERE type='index' AND tbl_name=:t AND sql IS NOT NULL"
    ), {"t": _TABLE}).fetchall()]
    if allow_acknowledged:
        new_sql = sql
        for old in _OLD_VARIANTS:
            if old in new_sql:
                new_sql = new_sql.replace(old, _FULL, 1)
                break
        else:
            _log.warning("ck_memory_source definition not recognised; table left unchanged")
            return False
    else:
        conn.execute(text(f"UPDATE {_TABLE} SET source='excepted' WHERE source='acknowledged'"))
        new_sql = sql.replace(_FULL, _BASE, 1)
    _rebuild_memory_table(conn, new_sql, index_sqls)
    return True


# ---------------------------------------------------------------------------
# report_snapshots.environment (user round 2026-12-07, item h): versions are numbered per (product, environment)
# ---------------------------------------------------------------------------
_SNAP = "report_snapshots"
_SNAP_NEW = "report_snapshots_new"
_SNAP_UNIQUE = "uq_snapshots_product_env_version"
_SNAP_COLUMNS = (
    "id", "product_id", "version", "report_version", "version_notes", "version_type", "status",
    "saved_at", "published_at", "risk_score", "snapshot_data",
)
_SNAP_INDEXES = (
    "CREATE INDEX IF NOT EXISTS ix_report_snapshots_product_id ON report_snapshots (product_id)",
    "CREATE INDEX IF NOT EXISTS ix_report_snapshots_status ON report_snapshots (status)",
    "CREATE INDEX IF NOT EXISTS ix_report_snapshots_published_at ON report_snapshots (published_at)",
    "CREATE INDEX IF NOT EXISTS ix_report_snapshots_environment ON report_snapshots (environment)",
)


def snapshots_need_environment(conn) -> bool:
    """True when ``report_snapshots`` exists but still has the old shape (no ``environment`` column / the old UNIQUE (product_id, version))."""
    row = conn.execute(text("SELECT sql FROM sqlite_master WHERE type='table' AND name=:t"), {"t": _SNAP}).fetchone()
    if not row or not row[0]:
        return False
    cols = {r[1] for r in conn.execute(text(f"PRAGMA table_info({_SNAP})")).fetchall()}
    return "environment" not in cols or _SNAP_UNIQUE not in row[0]


def backup_sqlite_file(db_path: str, backup_dir: str, label: str) -> str:
    """A consistent copy of a live SQLite file (the sqlite3 backup API: safe with a WAL and concurrent readers). Returns the new path."""
    import os
    import sqlite3
    from datetime import datetime

    os.makedirs(backup_dir, exist_ok=True)
    dest = os.path.join(backup_dir, f"{label}-{datetime.now().strftime('%Y%m%d-%H%M%S')}.db")
    src = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True)
    try:
        dst = sqlite3.connect(dest)
        try:
            src.backup(dst)
        finally:
            dst.close()
    finally:
        src.close()
    return dest


# users columns added after the first schema, in the order they were introduced (name, SQLite column definition).
_USERS_COLUMNS = (
    ("password_hash", "VARCHAR(255)"),
    ("must_change_password", "BOOLEAN NOT NULL DEFAULT 0"),
    ("failed_logins", "INTEGER NOT NULL DEFAULT 0"),
    ("locked_until", "DATETIME"),
    ("session_epoch", "INTEGER NOT NULL DEFAULT 0"),
    ("temp_password_set_at", "DATETIME"),
)


def ensure_users_columns(conn, db_path: str | None = None, backup_dir: str | None = None) -> str | None:
    """Add the users columns an older SQLite database lacks (local passwords 2026-12-10, session revocation 2026-12-13).

    Idempotent: nothing happens when every column is there (or the table does not exist). When something is missing and
    ``db_path`` / ``backup_dir`` are given, a consistent backup file is written FIRST: ``pre-passwords-<stamp>.db`` when the
    password columns are missing (that backup also covers the later columns), else ``pre-session-epoch-<stamp>.db``. A failed
    backup is logged and the (non-destructive, ADD COLUMN only) change still proceeds. Returns the backup path, or None.
    """
    cols = {r[1] for r in conn.execute(text("PRAGMA table_info(users)")).fetchall()}
    missing = [(name, ddl) for name, ddl in _USERS_COLUMNS if cols and name not in cols]
    if not missing:
        return None
    dest = None
    if db_path and backup_dir:
        import os

        if os.path.exists(db_path):
            label = "pre-passwords" if any(n == "password_hash" for n, _ in missing) else "pre-session-epoch"
            try:
                dest = backup_sqlite_file(db_path, backup_dir, label)
                _log.warning("Adding %s to users: backup written to %s", ", ".join(n for n, _ in missing), dest)
            except Exception as exc:
                _log.warning("Pre-%s backup skipped: %s", label, exc)
    for name, ddl in missing:
        try:
            conn.execute(text(f"ALTER TABLE users ADD COLUMN {name} {ddl}"))
            conn.commit()
        except Exception as exc:  # a concurrent process may have added it first
            conn.rollback()
            if "duplicate column" not in str(exc).lower():
                _log.warning("users column %s skipped unexpectedly: %s", name, exc)
    return dest


def add_snapshot_environment(conn, db_path: str | None = None, backup_dir: str | None = None) -> bool:
    """Give ``report_snapshots`` the ``environment`` column and the unique key (product_id, environment, version).

    SQLite cannot alter a constraint, so the table is rebuilt with the procedure SQLite documents (create the new table, copy, DROP the old one,
    RENAME the new one: renaming the OLD table first would rewrite the foreign key of ``findings`` to the renamed copy). Every existing row gets
    environment ''. Row ids are kept, so ``findings.snapshot_id`` stays valid. When ``db_path`` and ``backup_dir`` are given, a consistent backup
    file is written BEFORE anything changes. Returns True when the table was rebuilt; a no-op on a fresh / already migrated database.
    """
    if not snapshots_need_environment(conn):
        return False
    if db_path and backup_dir:
        dest = backup_sqlite_file(db_path, backup_dir, "pre-environment")
        _log.warning("report_snapshots rebuild for per-environment versions: backup written to %s", dest)
    has_env = "environment" in {r[1] for r in conn.execute(text(f"PRAGMA table_info({_SNAP})")).fetchall()}
    broken_before = len(conn.execute(text("PRAGMA foreign_key_check")).fetchall())  # a pre-existing orphan is not this rebuild's doing
    cols = ", ".join(_SNAP_COLUMNS)
    conn.execute(text(f'DROP TABLE IF EXISTS "{_SNAP_NEW}"'))
    conn.execute(text(
        f"CREATE TABLE {_SNAP_NEW} ("
        "id INTEGER NOT NULL, product_id VARCHAR(100) NOT NULL, version VARCHAR(20) NOT NULL, "
        "environment VARCHAR(20) NOT NULL DEFAULT '', report_version VARCHAR(20) NOT NULL, version_notes TEXT, "
        "version_type VARCHAR(20) NOT NULL, status VARCHAR(20) NOT NULL, saved_at DATETIME NOT NULL, published_at DATETIME, "
        "risk_score INTEGER NOT NULL, snapshot_data JSON NOT NULL, "
        f"PRIMARY KEY (id), CONSTRAINT {_SNAP_UNIQUE} UNIQUE (product_id, environment, version), "
        "FOREIGN KEY(product_id) REFERENCES products (id))"
    ))
    env_expr = "COALESCE(environment, '')" if has_env else "''"
    conn.execute(text(f"INSERT INTO {_SNAP_NEW} ({cols}, environment) SELECT {cols}, {env_expr} FROM {_SNAP}"))
    copied = conn.execute(text(f"SELECT COUNT(*) FROM {_SNAP_NEW}")).scalar()
    original = conn.execute(text(f"SELECT COUNT(*) FROM {_SNAP}")).scalar()
    if copied != original:
        raise RuntimeError(f"report_snapshots rebuild copied {copied} of {original} rows; nothing was changed")
    conn.execute(text(f"DROP TABLE {_SNAP}"))
    conn.execute(text(f'ALTER TABLE "{_SNAP_NEW}" RENAME TO {_SNAP}'))
    for sql in _SNAP_INDEXES:
        conn.execute(text(sql))
    broken = conn.execute(text("PRAGMA foreign_key_check")).fetchall()
    if len(broken) > broken_before:
        raise RuntimeError(f"report_snapshots rebuild left {len(broken) - broken_before} new broken foreign key(s)")
    return True

"""The replay-DB copy helper (tests/db_copy.py): file copy only, outside the repo, integrity check on the COPY, fallbacks.

Uses synthetic databases made in a fresh temp dir (tempfile, not pytest's tmp_path factory); never instance/app.db.
"""
from __future__ import annotations

import hashlib
import os
import shutil
import sqlite3
import tempfile
from pathlib import Path

import pytest

from tests import db_copy
from tests.db_copy import ROOT, make_db_copy, resolve_replay_db


@pytest.fixture
def work():
    d = Path(tempfile.mkdtemp(prefix="cspm-dbcopy-test-"))
    yield d
    shutil.rmtree(d, ignore_errors=True)


def _digest(p: Path) -> str | None:
    return hashlib.sha256(p.read_bytes()).hexdigest() if p.exists() else None


def _wal_db(path: Path):
    """A WAL database whose recent commits are still ONLY in the -wal file (the connection stays open, no checkpoint)."""
    con = sqlite3.connect(str(path))
    con.execute("PRAGMA journal_mode=WAL")
    con.execute("PRAGMA wal_autocheckpoint=0")
    con.execute("CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)")
    con.executemany("INSERT INTO t (v) VALUES (?)", [(f"row-{i}",) for i in range(50)])
    con.commit()
    return con


def test_copy_includes_the_wal_and_never_touches_the_original(work):
    src = work / "src" / "app.db"
    src.parent.mkdir()
    con = _wal_db(src)
    try:
        assert Path(str(src) + "-wal").stat().st_size > 0                     # the commits are only in the -wal
        before = {s: _digest(Path(str(src) + s)) for s in ("", "-wal", "-shm")}
        copy, note, wd = make_db_copy(src, tmp_root=work)
        assert copy is not None and wd is not None, note
        assert {s: _digest(Path(str(src) + s)) for s in ("", "-wal", "-shm")} == before            # the original is byte-identical
        assert wd.parent == work and not str(wd).startswith(str(ROOT))                                # a new dir, outside the repo
        ro = sqlite3.connect(copy.as_uri() + "?mode=ro", uri=True)
        try:
            assert ro.execute("SELECT count(*) FROM t").fetchone() == (50,)                           # the WAL-only rows are in the copy
        finally:
            ro.close()
    finally:
        con.close()


def test_missing_source_unwritable_temp_dir_and_corrupt_copy_all_fail_cleanly(work):
    assert make_db_copy(work / "nope.db", tmp_root=work)[0] is None
    good = work / "good.db"
    c = sqlite3.connect(str(good))
    c.execute("CREATE TABLE t (x)")
    c.commit()
    c.close()
    path, note, wd = make_db_copy(good, tmp_root=work / "does" / "not" / "exist")                     # mkdtemp fails: OSError
    assert path is None and wd is None and "temp dir not writable" in note
    bad = work / "bad.db"
    bad.write_bytes(b"this is not a sqlite database" * 1000)
    path, note, wd = make_db_copy(bad, tmp_root=work)
    assert path is None and wd is None and "integrity" in note
    assert [p.name for p in work.iterdir() if p.name.startswith("cspm-dbcopy-")] == []                 # nothing left behind


def test_explicit_env_wins_and_is_never_replaced_by_a_copy(work, monkeypatch):
    mine = work / "mine.db"
    mine.write_bytes(b"x")
    monkeypatch.setattr(db_copy, "make_db_copy", lambda *a, **k: pytest.fail("must not copy when CSPM_DB_COPY is set"))
    assert resolve_replay_db({"CSPM_DB_COPY": str(mine)})[0] == mine
    path, note, wd = resolve_replay_db({"CSPM_DB_COPY": str(work / "missing.db")})                    # explicit but missing: skip, no fallback
    assert path is None and wd is None and "does not exist" in note


def test_fallback_to_the_manual_copy_then_to_a_clear_skip(work, monkeypatch):
    monkeypatch.setattr(db_copy, "SOURCE_DB", work / "no-such-app.db")
    manual = work / "dbcopy2" / "app.db"
    monkeypatch.setattr(db_copy, "default_copy_path", lambda: manual)
    path, note, wd = resolve_replay_db({})
    assert path is None and wd is None and "no database to copy" in note and "CSPM_DB_COPY" in note
    manual.parent.mkdir()
    manual.write_bytes(b"x")
    path, note, wd = resolve_replay_db({})
    assert path == manual and wd is None and "manual copy" in note


def test_resolving_never_sets_the_environment_variable(work, monkeypatch):
    monkeypatch.delenv("CSPM_DB_COPY", raising=False)
    monkeypatch.setattr(db_copy, "SOURCE_DB", work / "no-such-app.db")
    monkeypatch.setattr(db_copy, "default_copy_path", lambda: work / "none.db")
    resolve_replay_db()
    assert "CSPM_DB_COPY" not in os.environ

"""A throw-away, READ-ONLY-by-convention copy of the app database for the real-data replay tests.

Used by the session fixture `replay_db_copy` (tests/conftest.py). Rules:

* The original (instance/app.db) is only ever read as a plain FILE (shutil.copyfile). No sqlite connection is opened on it, so the
  user's running app is never disturbed and nothing is ever written to it.
* The copy goes to a brand-new directory OUTSIDE the repo (tempfile.mkdtemp under tempfile.gettempdir()), never to pytest's
  tmp_path factory (its "pytest-of-<user>" directory is not writable on some Windows set-ups) and never under the repo: it holds
  real findings. It is removed at the end of the session (fixture finalizer) and, as a safety net, at interpreter exit.
* Copy order: <db>-wal, <db>-shm, then <db>. A WAL database keeps recent commits in the -wal file; when a checkpoint runs while we
  copy, the main file can only grow NEWER than the -wal copy (a frame that is already in the main file is merely replayed again),
  whereas the opposite order could pair an old main file with an already truncated -wal. The app may be running, so a copy can still
  be momentarily inconsistent: the (size, mtime) of the three files is compared before / after and the copy is repeated ONCE when
  they changed, and `PRAGMA quick_check` runs on the COPY (never on the original); a failure counts as a failed copy.
* Any failure (no DB, directory not writable, PermissionError, integrity check failed) returns (None, reason, None): the caller
  falls back to the old behaviour (<tempdir>/dbcopy2/app.db when it exists, else skip with the reason).
* The explicit environment variable CSPM_DB_COPY always wins and is never touched. Nothing here sets an environment variable.
"""
from __future__ import annotations

import atexit
import os
import shutil
import sqlite3
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE_DB = ROOT / "instance" / "app.db"
COPY_ORDER = ("-wal", "-shm", "")          # file name suffixes, in the order they are copied
ENV_VAR = "CSPM_DB_COPY"


def default_copy_path() -> Path:
    """The pre-existing manual location: <tempdir>/dbcopy2/app.db."""
    return Path(tempfile.gettempdir()) / "dbcopy2" / "app.db"


def _stamp(db: Path) -> list:
    out = []
    for suffix in COPY_ORDER:
        p = Path(str(db) + suffix)
        try:
            st = p.stat()
            out.append((st.st_size, st.st_mtime_ns))
        except OSError:
            out.append(None)
    return out


def _copy_files(src: Path, dst: Path) -> None:
    for suffix in COPY_ORDER:
        s, d = Path(str(src) + suffix), Path(str(dst) + suffix)
        if s.is_file():
            shutil.copyfile(s, d)
        elif d.exists():
            d.unlink()                       # the original has no -wal / -shm (now): the copy must not keep an old one


def _quick_check(db: Path) -> str | None:
    """None when `PRAGMA quick_check` says ok on the COPY, else a short reason (never any row content)."""
    try:
        con = sqlite3.connect(str(db))
        try:
            rows = con.execute("PRAGMA quick_check").fetchall()
        finally:
            con.close()
    except sqlite3.Error as e:
        return f"integrity check could not run ({type(e).__name__})"
    return None if rows == [("ok",)] else "integrity check (PRAGMA quick_check) failed on the copy"


def make_db_copy(src: Path | None = None, tmp_root: Path | str | None = None) -> tuple[Path | None, str, Path | None]:
    """Copy `src` (default instance/app.db) with its -wal / -shm to a fresh temp dir.

    Returns (copy path, note, work dir to delete) on success, (None, reason, None) on any failure."""
    src = Path(src) if src is not None else SOURCE_DB
    if not src.is_file():
        return None, f"no database to copy at {src}", None
    try:
        work = Path(tempfile.mkdtemp(prefix="cspm-dbcopy-", dir=str(tmp_root) if tmp_root else tempfile.gettempdir()))
    except OSError as e:                      # PermissionError included
        return None, f"temp dir not writable ({type(e).__name__})", None
    atexit.register(shutil.rmtree, str(work), True)
    dst = work / "app.db"
    try:
        for _ in (1, 2):                      # a second copy only when the original changed during the first; then quick_check decides
            before = _stamp(src)
            _copy_files(src, dst)
            if _stamp(src) == before:
                break
        problem = _quick_check(dst)
    except OSError as e:
        problem = f"copy failed ({type(e).__name__})"
    if problem:
        shutil.rmtree(work, ignore_errors=True)
        return None, problem, None
    return dst, f"fresh copy of {src.name} in {work}", work


def resolve_replay_db(environ=None) -> tuple[Path | None, str, Path | None]:
    """(db path or None, note / skip reason, work dir to delete at the end of the session or None).

    1. $CSPM_DB_COPY (explicit, always wins; missing file -> skip, no fallback)
    2. a fresh session copy of instance/app.db
    3. the old manual copy <tempdir>/dbcopy2/app.db when it exists
    4. nothing: None + a clear reason."""
    environ = os.environ if environ is None else environ
    explicit = environ.get(ENV_VAR)
    if explicit:
        p = Path(explicit)
        return (p, f"{ENV_VAR}={p}", None) if p.is_file() else (None, f"{ENV_VAR} is set but {p} does not exist", None)
    path, note, work = make_db_copy()
    if path is not None:
        return path, note, work
    old = default_copy_path()
    if old.is_file():
        return old, f"using the manual copy {old} (automatic copy skipped: {note})", None
    return None, (f"no read-only DB copy: {note}; copy instance/app.db (+ -wal, -shm) to {old} or set {ENV_VAR} to a copy outside the repo"), None

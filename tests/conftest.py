"""Shared pytest fixtures for the regression test suite."""
from __future__ import annotations

import os
import shutil

# Sign-in is always on in the app; the suite runs in the old open mode unless a test switches enforcement on
# (monkeypatch backend.services.auth_service._AUTH_ENABLED = True). Must be set before backend modules are imported.
os.environ.setdefault("AUTH_DISABLED", "1")

# Importing app.py (several tests do) runs its start-up DB steps and calls load_dotenv(). Point it at a throw-away SQLite file so
# the real instance/app.db is never opened, migrated or written by a test run, and blank the real integration credentials
# (load_dotenv does not override variables that are already set) so no test can reach the real Wiz / Gemini APIs.
import atexit
import tempfile

_TEST_DB_DIR = tempfile.mkdtemp(prefix="cspm-tests-db-")
atexit.register(shutil.rmtree, _TEST_DB_DIR, ignore_errors=True)
os.environ.setdefault("CSPM_SQLITE_PATH", os.path.join(_TEST_DB_DIR, "app.db"))
for _cred in ("WIZI_CLIENT_ID", "WIZI_CLIENT_SECRET", "GEMINI_API_KEY"):
    os.environ.setdefault(_cred, "")

# test_ssc_query.py is a manual LIVE script, not a test: at import it authenticates against the real Wiz tenant and runs real GraphQL
# queries (and calls sys.exit-style prints at module level). It must never be collected by a normal run.
collect_ignore = ["test_ssc_query.py"]

import pytest
from flask import Flask

from backend.database import db as _db
from backend.routes.products import products_bp


def pytest_collection_modifyitems(items):
    """Auto-tag tests by what they need, so `-m` can select tiers without editing every file."""
    cache: dict[str, str] = {}
    for item in items:
        path = str(item.fspath)
        src = cache.get(path)
        if src is None:
            src = cache[path] = open(path, encoding="utf-8").read()
        if "sync_playwright" in src:
            item.add_marker(pytest.mark.browser)
        elif '"node"' in src:
            item.add_marker(pytest.mark.node)


@pytest.fixture(autouse=True)
def _reset_ai_rate_limits():
    """The AI rate limiters are process-wide in-memory state: every test starts with empty windows."""
    from backend.services import rate_limit

    rate_limit.duplicate_detection.clear()
    rate_limit.ai_requests.clear()
    yield


@pytest.fixture
def app():
    """Flask application with an isolated in-memory SQLite database."""
    application = Flask(__name__)
    application.config["TESTING"] = True
    application.config["SQLALCHEMY_DATABASE_URI"] = "sqlite:///:memory:"
    application.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False
    _db.init_app(application)

    with application.app_context():
        import backend.models  # noqa: F401 — registers all models
        _db.create_all()
        yield application
        _db.session.remove()
        _db.drop_all()


@pytest.fixture
def client(app):
    """Flask test client with the products blueprint registered."""
    app.register_blueprint(products_bp)
    return app.test_client()


@pytest.fixture(scope="session")
def replay_db_copy():
    """Path of a read-only copy of the app database for the real-data replay tests, or a skip with the reason.

    Lazy: nothing is copied unless a test asks for this fixture. $CSPM_DB_COPY wins; otherwise a fresh copy of instance/app.db
    (+ -wal, -shm) in a new temp dir OUTSIDE the repo, deleted at the end of the session (also after failures); otherwise the old
    manual <tempdir>/dbcopy2/app.db; otherwise skip. The original is never opened: see tests/db_copy.py. With pytest-xdist every
    worker makes (and removes) its own copy."""
    from tests.db_copy import resolve_replay_db
    path, note, work = resolve_replay_db()
    try:
        if path is None:
            pytest.skip(note)
        print(f"[replay db] {note}")
        yield path
    finally:
        if work is not None:
            shutil.rmtree(work, ignore_errors=True)

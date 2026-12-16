"""Server-side session revocation (users.session_epoch) and temporary-password expiry (users.temp_password_set_at), 2026-12-13.

Real app.py hooks (CSRF guard + enforce_auth) with the auth + admin blueprints on an in-memory DB. A "copied cookie" is a second
test client given the same session payload (the cookie is signed, so a copy is exactly what a thief would hold). conftest points
importing app.py at a throw-away SQLite file and blanks the Wiz / Gemini credentials, so nothing here can reach the real DB or the
real integrations.
"""
from __future__ import annotations

import io
import json
import re
import zipfile
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from flask import Flask, jsonify
from sqlalchemy import create_engine, inspect, text

import backend.routes.auth as auth_routes
from backend.database import db
from backend.models import AuditEvent, User
from backend.services import auth_service
from backend.services import password_service as pw
from backend.services.auth_service import require_role

ROOT = Path(__file__).resolve().parent.parent
GOOD = "correct horse battery"
GOOD2 = "another long passphrase"
GOOD3 = "yet another passphrase"


@pytest.fixture(scope="module")
def app_module():
    import app as app_module  # noqa: PLC0415 - deferred: importing the app is slow

    return app_module


@pytest.fixture
def sapp(app_module, monkeypatch):
    from backend.routes.admin import admin_bp

    flask_app = Flask(__name__, root_path=str(ROOT), template_folder=str(ROOT / "templates"))
    flask_app.config.update(TESTING=True, SECRET_KEY="test", SQLALCHEMY_DATABASE_URI="sqlite:///:memory:",
                            SQLALCHEMY_TRACK_MODIFICATIONS=False)
    db.init_app(flask_app)
    monkeypatch.setattr(auth_service, "_AUTH_ENABLED", True)
    monkeypatch.setattr(auth_service, "_APP_TOKEN", "")
    monkeypatch.setattr(app_module, "APP_TOKEN", "")
    monkeypatch.delenv("GOOGLE_CLIENT_ID", raising=False)
    monkeypatch.delenv("TRUSTED_PROXY", raising=False)
    pw.reset_ip_failures()
    app_module._bearer_failures.clear()
    app_module._rate_store.clear()

    flask_app.before_request(app_module.csrf_guard)
    flask_app.before_request(app_module.enforce_auth)
    flask_app.register_blueprint(auth_routes.auth_bp)
    flask_app.register_blueprint(admin_bp)

    @flask_app.route("/api/ping")
    @require_role("viewer")
    def ping():
        return jsonify({"ok": True})

    @flask_app.route("/api/unguarded")  # no require_role: only the app-wide enforce_auth hook protects it
    def unguarded():
        return jsonify({"ok": True})

    with flask_app.app_context():
        import backend.models  # noqa: F401
        db.create_all()
        yield flask_app
        db.session.remove()
        db.drop_all()


@pytest.fixture
def c(sapp):
    return sapp.test_client()


def _user(email="a@example.com", role="admin", password=GOOD, temporary=False) -> User:
    u = User(email=email, role=role, created_at=datetime.now(UTC))
    if password:
        pw.set_password(u, password, temporary=temporary)
    db.session.add(u)
    db.session.commit()
    return u


def _login(client, email="a@example.com", password=GOOD):
    html = client.get("/auth/login").get_data(as_text=True)
    token = re.search(r'name="csrf_token" value="([^"]+)"', html).group(1)
    return client.post("/auth/password-login", data={"email": email, "password": password, "csrf_token": token})


def _signed_in_client(app, email="a@example.com", password=GOOD):
    client = app.test_client()
    r = _login(client, email, password)
    assert r.status_code == 302 and r.headers["Location"].endswith("/"), r.headers.get("Location")
    return client


def _copy_cookie(client, app):
    """A second client holding an exact copy of `client`'s signed session."""
    with client.session_transaction() as s:
        data = dict(s)
    other = app.test_client()
    with other.session_transaction() as s:
        s.update(data)
    return other


def _ok(client, path="/api/ping") -> bool:
    return client.get(path).status_code == 200


def _events(action):
    return list(db.session.execute(db.select(AuditEvent).where(AuditEvent.action == action).order_by(AuditEvent.id)).scalars())


def _epoch(email="a@example.com") -> int:
    db.session.expire_all()
    return db.session.execute(db.select(User.session_epoch).where(User.email == email)).scalar_one()


# ── sign-in stamps the epoch ─────────────────────────────────────────────────

def test_sign_in_stamps_the_current_epoch(sapp):
    _user()
    cl = _signed_in_client(sapp)
    with cl.session_transaction() as s:
        assert s["epoch"] == 0


def test_new_user_starts_at_epoch_zero_and_no_temp_timestamp(sapp):
    u = _user(temporary=True)
    assert u.session_epoch == 0  # a brand-new user has nothing to end
    assert u.temp_password_set_at is not None
    assert _user(email="b@example.com").temp_password_set_at is None


# ── logout ends every session ────────────────────────────────────────────────

def test_logout_kills_a_copied_cookie(sapp):
    _user()
    cl = _signed_in_client(sapp)
    thief = _copy_cookie(cl, sapp)
    assert _ok(cl) and _ok(thief)
    assert cl.post("/auth/logout").status_code == 302
    assert not _ok(cl)
    assert thief.get("/api/ping").status_code == 401  # the copy no longer works
    assert thief.get("/api/me").status_code == 401
    assert _epoch() == 1


def test_a_revoked_cookie_hitting_logout_changes_nothing(sapp):
    _user()
    cl = _signed_in_client(sapp)
    thief = _copy_cookie(cl, sapp)
    cl.post("/auth/logout")
    other = _signed_in_client(sapp)  # a later sign-in, epoch 1
    thief.post("/auth/logout")
    assert _epoch() == 1 and _ok(other)


def test_a_plain_get_logout_only_ends_this_browser(sapp):
    _user()
    cl = _signed_in_client(sapp)
    other = _copy_cookie(cl, sapp)
    assert cl.get("/auth/logout").status_code == 302
    assert not _ok(cl)
    assert _ok(other) and _epoch() == 0  # a cross-site GET cannot sign the user out everywhere


def test_sign_in_after_logout_works(sapp):
    _user()
    cl = _signed_in_client(sapp)
    cl.post("/auth/logout")
    again = _signed_in_client(sapp)
    assert _ok(again)


# ── password change ──────────────────────────────────────────────────────────

def test_own_password_change_keeps_this_session_and_kills_the_others(sapp):
    _user()
    cl = _signed_in_client(sapp)
    other = _copy_cookie(cl, sapp)
    r = cl.post("/api/me/password", json={"current_password": GOOD, "new_password": GOOD2})
    assert r.status_code == 200
    assert _ok(cl)
    assert other.get("/api/ping").status_code == 401
    assert _epoch() == 1
    with cl.session_transaction() as s:
        assert s["epoch"] == 1


def test_epoch_alone_ends_other_sessions_even_without_the_fingerprint(sapp):
    """The epoch check is independent of the password fingerprint (a session that carries no pwfp is still ended)."""
    _user()
    cl = _signed_in_client(sapp)
    with cl.session_transaction() as s:
        s.pop("pwfp")
    assert _ok(cl)
    db.session.execute(db.update(User).values(session_epoch=User.session_epoch + 1))
    db.session.commit()
    assert cl.get("/api/ping").status_code == 401


def test_forced_password_change_signs_in_with_the_new_epoch(sapp):
    _user(email="t@example.com", role="editor", temporary=True)
    cl = sapp.test_client()
    assert _login(cl, "t@example.com", GOOD).headers["Location"].endswith("/auth/change-password")
    html = cl.get("/auth/change-password").get_data(as_text=True)
    token = re.search(r'name="csrf_token" value="([^"]+)"', html).group(1)
    r = cl.post("/auth/change-password", data={"csrf_token": token, "new_password": GOOD2, "confirm_password": GOOD2})
    assert r.status_code == 302
    assert _ok(cl)
    assert _epoch("t@example.com") == 1
    with cl.session_transaction() as s:
        assert s["epoch"] == 1
    assert db.session.execute(db.select(User)).scalar_one().temp_password_set_at is None  # cleared with the temporary flag


# ── admin actions ────────────────────────────────────────────────────────────

def test_admin_sign_out_everywhere_ends_the_targets_sessions(sapp):
    _user()
    victim = _user(email="v@example.com", role="editor", password=GOOD2)
    admin = _signed_in_client(sapp)
    v1 = _signed_in_client(sapp, "v@example.com", GOOD2)
    v2 = _signed_in_client(sapp, "v@example.com", GOOD2)
    assert _ok(v1) and _ok(v2)
    r = admin.post(f"/api/users/{victim.id}/sign-out-everywhere")
    assert r.status_code == 200 and r.get_json()["ok"] is True
    assert v1.get("/api/ping").status_code == 401 and v2.get("/api/ping").status_code == 401
    assert _ok(admin)  # the admin's own session is untouched
    ev = _events("user.sessions_revoked")
    assert len(ev) == 1
    assert (ev[0].actor, ev[0].entity_type, ev[0].entity_id) == ("a@example.com", "user", str(victim.id))
    assert json.loads(ev[0].details) == {"email": "v@example.com", "self": False}
    # the victim can sign in again afterwards
    assert _ok(_signed_in_client(sapp, "v@example.com", GOOD2))


def test_admin_sign_out_everywhere_on_oneself_keeps_this_session(sapp):
    me = _user()
    admin = _signed_in_client(sapp)
    other = _copy_cookie(admin, sapp)
    assert admin.post(f"/api/users/{me.id}/sign-out-everywhere").status_code == 200
    assert _ok(admin) and other.get("/api/ping").status_code == 401


def test_sign_out_everywhere_unknown_user_is_404_and_needs_admin(sapp):
    _user()
    _user(email="e@example.com", role="editor", password=GOOD2)
    admin = _signed_in_client(sapp)
    assert admin.post("/api/users/999/sign-out-everywhere").status_code == 404
    editor = _signed_in_client(sapp, "e@example.com", GOOD2)
    assert editor.post("/api/users/1/sign-out-everywhere").status_code == 403
    anon = sapp.test_client()
    assert anon.post("/api/users/1/sign-out-everywhere").status_code == 401
    assert _events("user.sessions_revoked") == []


def test_sign_out_everywhere_refuses_the_app_token(sapp, app_module, monkeypatch):
    _user()
    monkeypatch.setattr(auth_service, "_APP_TOKEN", "tok-123")
    monkeypatch.setattr(app_module, "APP_TOKEN", "tok-123")
    r = sapp.test_client().post("/api/users/1/sign-out-everywhere", headers={"Authorization": "Bearer tok-123"})
    assert r.status_code == 403
    assert _epoch() == 0


def test_sign_out_everywhere_is_csrf_guarded(sapp):
    _user()
    admin = _signed_in_client(sapp)
    r = admin.post("/api/users/1/sign-out-everywhere", headers={"Origin": "https://evil.example"})
    assert r.status_code == 403 and _epoch() == 0
    r = admin.post("/api/me/sign-out-everywhere", headers={"Sec-Fetch-Site": "cross-site"})
    assert r.status_code == 403 and _epoch() == 0


def test_role_change_revokes_the_targets_sessions(sapp):
    _user()
    victim = _user(email="v@example.com", role="editor", password=GOOD2)
    admin = _signed_in_client(sapp)
    v = _signed_in_client(sapp, "v@example.com", GOOD2)
    assert _ok(v)
    assert admin.patch(f"/api/users/{victim.id}", json={"role": "viewer"}).status_code == 200
    assert v.get("/api/ping").status_code == 401
    assert _epoch("v@example.com") == 1
    # an unchanged role does not revoke
    v2 = _signed_in_client(sapp, "v@example.com", GOOD2)
    assert admin.patch(f"/api/users/{victim.id}", json={"role": "viewer"}).status_code == 200
    assert _ok(v2) and _epoch("v@example.com") == 1


def test_admin_temporary_password_ends_the_users_sessions_and_stamps_the_time(sapp):
    _user()
    victim = _user(email="v@example.com", role="editor", password=GOOD2)
    admin = _signed_in_client(sapp)
    v = _signed_in_client(sapp, "v@example.com", GOOD2)
    before = datetime.now(UTC)
    assert admin.post(f"/api/users/{victim.id}/password", json={"password": GOOD3}).status_code == 200
    assert v.get("/api/ping").status_code == 401
    db.session.expire_all()
    stamped = pw._aware(db.session.get(User, victim.id).temp_password_set_at)
    assert stamped is not None and before - timedelta(seconds=2) <= stamped <= datetime.now(UTC) + timedelta(seconds=2)
    assert _epoch("v@example.com") == 1


# ── self service ─────────────────────────────────────────────────────────────

def test_self_sign_out_everywhere_ends_only_the_other_sessions(sapp):
    _user()
    cl = _signed_in_client(sapp)
    other = _copy_cookie(cl, sapp)
    r = cl.post("/api/me/sign-out-everywhere")
    assert r.status_code == 200 and r.get_json() == {"ok": True}
    assert _ok(cl)
    assert other.get("/api/ping").status_code == 401
    ev = _events("user.sessions_revoked")
    assert len(ev) == 1 and ev[0].actor == "a@example.com"
    assert json.loads(ev[0].details) == {"email": "a@example.com", "self": True}


def test_self_sign_out_everywhere_needs_a_session(sapp):
    assert sapp.test_client().post("/api/me/sign-out-everywhere").status_code == 401


# ── legacy sessions and the hooks ────────────────────────────────────────────

def test_a_legacy_session_without_epoch_is_stamped_not_signed_out(sapp):
    _user()
    cl = _signed_in_client(sapp)
    with cl.session_transaction() as s:
        s.pop("epoch")
    assert _ok(cl)  # first sight: stamped
    with cl.session_transaction() as s:
        assert s["epoch"] == 0
    cl.post("/api/me/sign-out-everywhere")  # bump + re-stamp this one
    legacy = _copy_cookie(cl, sapp)
    with legacy.session_transaction() as s:
        s["epoch"] = 0  # an older stamp is refused
    assert legacy.get("/api/ping").status_code == 401


def test_a_legacy_session_is_stamped_by_the_app_wide_hook_too(sapp):
    _user()
    cl = _signed_in_client(sapp)
    with cl.session_transaction() as s:
        s.pop("epoch")
    assert cl.get("/api/unguarded").status_code == 200
    with cl.session_transaction() as s:
        assert s["epoch"] == 0


def test_enforce_auth_refuses_a_revoked_session_on_an_unguarded_route(sapp):
    _user()
    cl = _signed_in_client(sapp)
    thief = _copy_cookie(cl, sapp)
    cl.post("/auth/logout")
    assert thief.get("/api/unguarded").status_code == 401


@pytest.mark.parametrize("bad", ["0", True, None, 1.0, [0]])
def test_a_junk_epoch_value_is_refused(sapp, bad):
    _user()
    cl = _signed_in_client(sapp)
    with cl.session_transaction() as s:
        s["epoch"] = bad
    assert cl.get("/api/ping").status_code == 401


def test_me_reports_revoked_session_as_unauthenticated(sapp):
    _user()
    cl = _signed_in_client(sapp)
    thief = _copy_cookie(cl, sapp)
    assert cl.get("/api/me").get_json()["authenticated"] is True
    cl.post("/auth/logout")
    r = thief.get("/api/me")
    assert r.status_code == 401 and r.get_json()["authenticated"] is False


def test_change_password_page_refuses_a_revoked_session(sapp):
    _user()
    cl = _signed_in_client(sapp)
    thief = _copy_cookie(cl, sapp)
    cl.post("/auth/logout")
    r = thief.get("/auth/change-password")
    assert r.status_code == 302 and r.headers["Location"].endswith("/auth/login")


# ── temporary password expiry ────────────────────────────────────────────────

def _age_temp_password(email, hours):
    u = db.session.execute(db.select(User).where(User.email == email)).scalar_one()
    u.temp_password_set_at = datetime.now(UTC) - timedelta(hours=hours)
    db.session.commit()


def test_expired_temporary_password_is_refused_with_its_own_message(sapp):
    _user(email="t@example.com", role="editor", temporary=True)
    _age_temp_password("t@example.com", 73)
    cl = sapp.test_client()
    r = _login(cl, "t@example.com", GOOD)
    assert r.status_code == 302 and r.headers["Location"].endswith("/auth/login?error=temp_password_expired")
    page = cl.get("/auth/login?error=temp_password_expired").get_data(as_text=True)
    assert "הסיסמה הזמנית" in page and "סיסמה זמנית חדשה" in page
    with cl.session_transaction() as s:
        assert "pw_change_user_id" not in s and "user_email" not in s  # no pending-change session, not signed in
    assert cl.get("/auth/change-password").status_code == 302
    ev = _events("auth.login_failed")
    assert json.loads(ev[-1].details)["reason"] == "temp_password_expired"
    # the right password was typed: not counted as a failed attempt, the account is not locked
    assert db.session.execute(db.select(User)).scalar_one().failed_logins == 0
    assert pw.pair_failure_count("127.0.0.1", "t@example.com") == 0


def test_expired_temporary_password_with_a_wrong_guess_is_just_invalid(sapp):
    """Only the holder of the right temporary password learns it has expired."""
    _user(email="t@example.com", role="editor", temporary=True)
    _age_temp_password("t@example.com", 100)
    r = _login(sapp.test_client(), "t@example.com", "totally wrong password")
    assert r.headers["Location"].endswith("/auth/login?error=invalid")


def test_authenticate_reports_temp_expired_only_after_a_correct_password(sapp):
    _user(email="t@example.com", role="editor", temporary=True)
    _age_temp_password("t@example.com", 73)
    assert pw.authenticate("t@example.com", GOOD)[1] == "temp_expired"
    assert pw.authenticate("t@example.com", "nope nope nope")[1] == "invalid"


def test_temporary_password_inside_72_hours_still_works(sapp):
    _user(email="t@example.com", role="editor", temporary=True)
    _age_temp_password("t@example.com", 71)
    r = _login(sapp.test_client(), "t@example.com", GOOD)
    assert r.headers["Location"].endswith("/auth/change-password")


def test_temporary_password_without_a_timestamp_never_expires(sapp):
    """Rows from before the column existed (NULL timestamp) must not be locked out by the deploy."""
    u = _user(email="t@example.com", role="editor", temporary=True)
    u.temp_password_set_at = None
    db.session.commit()
    assert pw.temp_password_expired(u) is False
    r = _login(sapp.test_client(), "t@example.com", GOOD)
    assert r.headers["Location"].endswith("/auth/change-password")


def test_a_normal_password_never_expires(sapp):
    u = _user(email="n@example.com", role="editor")
    u.temp_password_set_at = datetime.now(UTC) - timedelta(days=400)  # stale value, but the password is not temporary
    db.session.commit()
    assert pw.temp_password_expired(u) is False
    assert _login(sapp.test_client(), "n@example.com", GOOD).headers["Location"].endswith("/")


def test_expiry_boundary():
    now = datetime.now(UTC)
    u = User(email="b@example.com", role="viewer", must_change_password=True)
    u.temp_password_set_at = now - timedelta(hours=72, seconds=-1)
    assert not pw.temp_password_expired(u, now)
    u.temp_password_set_at = now - timedelta(hours=72, seconds=1)
    assert pw.temp_password_expired(u, now)
    u.temp_password_set_at = (now - timedelta(hours=80)).replace(tzinfo=None)  # SQLite hands naive datetimes back
    assert pw.temp_password_expired(u, now)


def test_setting_an_own_password_clears_the_timestamp(sapp):
    u = _user(email="t@example.com", role="editor", temporary=True)
    assert u.temp_password_set_at is not None
    pw.set_password(u, GOOD2, temporary=False)
    db.session.commit()
    assert u.temp_password_set_at is None and not u.must_change_password


# ── SQLite start-up ALTER ────────────────────────────────────────────────────

_OLD_USERS = ("CREATE TABLE users (id INTEGER PRIMARY KEY, email VARCHAR(254) NOT NULL, role VARCHAR(20) NOT NULL, "
              "created_at DATETIME NOT NULL, password_hash VARCHAR(255), must_change_password BOOLEAN NOT NULL DEFAULT 0, "
              "failed_logins INTEGER NOT NULL DEFAULT 0, locked_until DATETIME)")
_OLDEST_USERS = "CREATE TABLE users (id INTEGER PRIMARY KEY, email VARCHAR(254) NOT NULL, role VARCHAR(20) NOT NULL, created_at DATETIME NOT NULL)"


def _make_db(path: Path, ddl: str) -> None:
    eng = create_engine(f"sqlite:///{path}")
    with eng.begin() as conn:
        conn.execute(text(ddl))
        conn.execute(text("INSERT INTO users (id, email, role, created_at) VALUES (1, 'a@example.com', 'admin', '2026-01-01')"))
    eng.dispose()


def _user_columns(path: Path) -> set[str]:
    eng = create_engine(f"sqlite:///{path}")
    cols = {c["name"] for c in inspect(eng).get_columns("users")}
    eng.dispose()
    return cols


def test_startup_alter_backs_up_first_adds_the_columns_and_is_idempotent(tmp_path):
    from backend.services.sqlite_schema import ensure_users_columns

    db_file, backups = tmp_path / "app.db", tmp_path / "backups"
    _make_db(db_file, _OLD_USERS)
    eng = create_engine(f"sqlite:///{db_file}")
    with eng.connect() as conn:
        dest = ensure_users_columns(conn, db_path=str(db_file), backup_dir=str(backups))
    assert dest is not None
    made = sorted(p.name for p in backups.iterdir())
    assert len(made) == 1 and re.fullmatch(r"pre-session-epoch-\d{8}-\d{6}\.db", made[0]) and dest == str(backups / made[0])
    # the backup is the BEFORE state: no new columns, the row is there
    assert "session_epoch" not in _user_columns(backups / made[0])
    bk = create_engine(f"sqlite:///{backups / made[0]}")
    with bk.connect() as conn:
        assert conn.execute(text("SELECT COUNT(*) FROM users")).scalar() == 1
    bk.dispose()
    # the live DB has the columns, existing rows get the defaults
    assert {"session_epoch", "temp_password_set_at"} <= _user_columns(db_file)
    with eng.connect() as conn:
        assert conn.execute(text("SELECT session_epoch, temp_password_set_at FROM users")).one() == (0, None)
        # idempotent: a second start changes nothing and writes no second backup
        assert ensure_users_columns(conn, db_path=str(db_file), backup_dir=str(backups)) is None
    assert len(list(backups.iterdir())) == 1
    eng.dispose()


def test_startup_alter_on_a_pre_password_database_writes_one_backup_for_all_columns(tmp_path):
    from backend.services.sqlite_schema import ensure_users_columns

    db_file, backups = tmp_path / "app.db", tmp_path / "backups"
    _make_db(db_file, _OLDEST_USERS)
    eng = create_engine(f"sqlite:///{db_file}")
    with eng.connect() as conn:
        ensure_users_columns(conn, db_path=str(db_file), backup_dir=str(backups))
    names = [p.name for p in backups.iterdir()]
    assert len(names) == 1 and names[0].startswith("pre-passwords-")
    assert {"password_hash", "must_change_password", "failed_logins", "locked_until", "session_epoch",
            "temp_password_set_at"} <= _user_columns(db_file)
    eng.dispose()


def test_startup_alter_without_a_users_table_or_with_current_columns_does_nothing(tmp_path):
    from backend.services.sqlite_schema import ensure_users_columns

    db_file, backups = tmp_path / "app.db", tmp_path / "backups"
    eng = create_engine(f"sqlite:///{db_file}")
    with eng.connect() as conn:
        assert ensure_users_columns(conn, db_path=str(db_file), backup_dir=str(backups)) is None  # no table
    with eng.begin() as conn:
        conn.execute(text("CREATE TABLE tmp (id INTEGER)"))
    eng.dispose()
    assert not backups.exists()


def test_a_fresh_database_gets_the_columns_from_the_model(tmp_path):
    from backend.services.sqlite_schema import ensure_users_columns

    eng = create_engine(f"sqlite:///{tmp_path / 'fresh.db'}")
    User.__table__.create(eng)
    with eng.connect() as conn:
        assert ensure_users_columns(conn, db_path=str(tmp_path / "fresh.db"), backup_dir=str(tmp_path / "b")) is None
    assert not (tmp_path / "b").exists()
    eng.dispose()


# ── Alembic ──────────────────────────────────────────────────────────────────

def _load_migration():
    import importlib.util

    path = next((ROOT / "migrations" / "versions").glob("b31d8e4a6c07_*.py"))
    spec = importlib.util.spec_from_file_location("users_session_epoch_migration", path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def _run(engine, fn):
    from alembic.migration import MigrationContext
    from alembic.operations import Operations

    with engine.begin() as conn:
        with Operations.context(MigrationContext.configure(conn)):
            fn()


def test_migration_up_down_and_idempotent(tmp_path):
    db_file = tmp_path / "mig.db"
    _make_db(db_file, _OLD_USERS)
    engine = create_engine(f"sqlite:///{db_file}")
    mig = _load_migration()
    assert mig.down_revision == "a19d4f7b2c85"
    _run(engine, mig.upgrade)
    assert {"session_epoch", "temp_password_set_at"} <= {c["name"] for c in inspect(engine).get_columns("users")}
    with engine.begin() as conn:
        assert conn.execute(text("SELECT session_epoch, temp_password_set_at FROM users")).one() == (0, None)
    _run(engine, mig.upgrade)  # the start-up backfill may have run first: no-op
    _run(engine, mig.downgrade)
    cols = {c["name"] for c in inspect(engine).get_columns("users")}
    assert "session_epoch" not in cols and "temp_password_set_at" not in cols and "password_hash" in cols
    with engine.begin() as conn:
        assert conn.execute(text("SELECT COUNT(*) FROM users")).scalar() == 1  # rows survive
    _run(engine, mig.downgrade)  # idempotent
    engine.dispose()


def test_migration_skips_when_there_is_no_users_table(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path / 'empty.db'}")
    mig = _load_migration()
    _run(engine, mig.upgrade)
    _run(engine, mig.downgrade)
    engine.dispose()


def test_migration_chain_is_linear_through_the_session_epoch_revision():
    from alembic.config import Config
    from alembic.script import ScriptDirectory

    cfg = Config(str(ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(ROOT / "migrations"))
    script = ScriptDirectory.from_config(cfg)
    # b31d8e4a6c07 (session_epoch) is no longer the head: c42e5a7d9b18 (exclude_rules.pattern -> Text) sits on top of it.
    assert script.get_heads() == ["c42e5a7d9b18"]
    assert script.get_revision("c42e5a7d9b18").down_revision == "b31d8e4a6c07"


# ── backup / restore ─────────────────────────────────────────────────────────

def _backup_zip(admin) -> bytes:
    r = admin.get("/api/admin/backup")
    assert r.status_code == 200
    return r.data


def _restore(client, data: bytes):
    return client.post("/api/admin/restore", data={"backup": (io.BytesIO(data), "b.zip")}, content_type="multipart/form-data")


def test_backup_carries_the_new_columns_and_restore_round_trips_them(sapp):
    _user()
    victim = _user(email="t@example.com", role="editor", temporary=True)
    stamp = pw._aware(victim.temp_password_set_at)
    admin = _signed_in_client(sapp)
    data = _backup_zip(admin)
    users = json.loads(zipfile.ZipFile(io.BytesIO(data)).read("users.json"))
    row = next(u for u in users if u["email"] == "t@example.com")
    assert row["session_epoch"] == 0 and row["temp_password_set_at"]
    assert _restore(admin, data).status_code == 200
    db.session.expire_all()
    back = db.session.execute(db.select(User).where(User.email == "t@example.com")).scalar_one()
    assert abs(pw._aware(back.temp_password_set_at) - stamp) < timedelta(seconds=1)
    assert back.must_change_password is True


def test_restore_ends_old_sessions_but_keeps_the_restoring_admin(sapp):
    _user()
    _user(email="v@example.com", role="editor", password=GOOD2)
    admin = _signed_in_client(sapp)
    v = _signed_in_client(sapp, "v@example.com", GOOD2)
    admin_copy = _copy_cookie(admin, sapp)
    # a live epoch above the backup's: the floor must beat it
    db.session.execute(db.update(User).where(User.email == "v@example.com").values(session_epoch=7))
    db.session.commit()
    data = _backup_zip(admin)
    # re-sign v in under epoch 7 so the only thing that can end it is the restore
    v = _signed_in_client(sapp, "v@example.com", GOOD2)
    assert _ok(v)
    assert _restore(admin, data).status_code == 200
    assert _ok(admin)  # the restorer stays signed in
    assert v.get("/api/ping").status_code == 401
    assert admin_copy.get("/api/ping").status_code == 401  # a copy of the restorer's OLD cookie ends too
    assert _epoch("v@example.com") > 7 and _epoch() > 0


def test_restoring_an_older_backup_without_the_columns_uses_the_defaults(sapp):
    _user()
    _user(email="t@example.com", role="editor", temporary=True)
    admin = _signed_in_client(sapp)
    data = _backup_zip(admin)
    zin = zipfile.ZipFile(io.BytesIO(data))
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w") as zout:
        for name in zin.namelist():
            body = zin.read(name)
            if name == "users.json":
                rows = json.loads(body)
                for r in rows:
                    r.pop("session_epoch", None)
                    r.pop("temp_password_set_at", None)
                body = json.dumps(rows).encode()
            zout.writestr(name, body)
    assert _restore(admin, out.getvalue()).status_code == 200
    db.session.expire_all()
    t = db.session.execute(db.select(User).where(User.email == "t@example.com")).scalar_one()
    assert t.temp_password_set_at is None  # NULL = never expires
    assert t.session_epoch >= 1
    assert _ok(admin)

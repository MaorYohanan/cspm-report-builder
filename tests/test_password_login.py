"""Local password sign-in (2026-12-10): sign-in form, lockout, IP throttle, CSRF, forced change after a temporary
password, self-service change, admin "set temporary password", /api/me and /api/users fields, audit events,
restore keeping the restorer's password, and the set_password CLI.

Enforcement is switched on per test (the suite default is AUTH_DISABLED=1, see conftest).
"""
from __future__ import annotations

import re
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest
from flask import Flask

import backend.routes.auth as auth_routes
from backend.database import db
from backend.models import AuditEvent, User
from backend.services import auth_service
from backend.services import password_service as pw

ROOT = Path(__file__).resolve().parent.parent
GOOD = "correct horse battery"
GOOD2 = "another long passphrase"


@pytest.fixture
def papp(monkeypatch):
    app = Flask(__name__, root_path=str(ROOT), template_folder=str(ROOT / "templates"))
    app.config.update(TESTING=True, SECRET_KEY="test", SQLALCHEMY_DATABASE_URI="sqlite:///:memory:",
                      SQLALCHEMY_TRACK_MODIFICATIONS=False)
    db.init_app(app)
    monkeypatch.setattr(auth_service, "_AUTH_ENABLED", True)
    monkeypatch.delenv("GOOGLE_CLIENT_ID", raising=False)
    pw.reset_ip_failures()
    app.register_blueprint(auth_routes.auth_bp)
    with app.app_context():
        import backend.models  # noqa: F401
        db.create_all()
        yield app
        db.session.remove()
        db.drop_all()


@pytest.fixture
def c(papp):
    return papp.test_client()


def _user(email="a@example.com", role="admin", password=GOOD, temporary=False) -> User:
    u = User(email=email, role=role, created_at=datetime.now(UTC))
    if password:
        pw.set_password(u, password, temporary=temporary)
    db.session.add(u)
    db.session.commit()
    return u


def _csrf(client, path="/auth/login") -> str:
    html = client.get(path).get_data(as_text=True)
    m = re.search(r'name="csrf_token" value="([^"]+)"', html)
    assert m, html[:500]
    return m.group(1)


def _login(client, email, password, csrf=None):
    token = csrf if csrf is not None else _csrf(client)
    return client.post("/auth/password-login", data={"email": email, "password": password, "csrf_token": token})


def _actions():
    return [e.action for e in db.session.execute(db.select(AuditEvent).order_by(AuditEvent.id)).scalars()]


# ── policy / hashing ─────────────────────────────────────────────────────────

def test_policy():
    assert pw.policy_error("short", "") == "password_too_short"
    assert pw.policy_error("ninechars", "") == "password_too_short"  # minimum is 10
    assert pw.policy_error("tenchars!!", "") is None
    assert pw.policy_error("my-name-is-johnny-1", "johnny@example.com") == "password_contains_email"
    assert pw.policy_error("x" * 129, "") == "password_too_long"
    assert pw.policy_error("me@example.com", "Me@Example.com") == "password_is_email"
    assert pw.policy_error(GOOD, "a@example.com") is None


def test_hash_is_not_the_password(papp):
    u = _user()
    assert u.password_hash and GOOD not in u.password_hash and u.password_hash.startswith("scrypt:")


# ── sign-in ──────────────────────────────────────────────────────────────────

def test_sign_in_page_shows_setup_hint_until_a_password_exists(c):
    assert "scripts/set_password.py" in c.get("/auth/login").get_data(as_text=True)
    _user()
    assert "scripts/set_password.py" not in c.get("/auth/login").get_data(as_text=True)


def test_sign_in_success(c):
    u = _user()
    r = _login(c, "A@Example.com ", GOOD)  # email is normalised
    assert r.status_code == 302 and r.headers["Location"].endswith("/")
    with c.session_transaction() as s:
        assert s["user_email"] == "a@example.com" and s["user_role"] == "admin" and s["user_id"] == u.id
        assert "_csrf" not in s  # session was cleared before signing in
    assert "auth.login" in _actions()
    me = c.get("/api/me").get_json()
    assert me["authenticated"] and me["oauth_enabled"] and me["has_password"] and me["auth"] == {"password": True, "google": False}


@pytest.mark.parametrize("email,password", [("a@example.com", "wrong password!!"), ("nobody@example.com", GOOD)])
def test_wrong_password_and_unknown_user_look_the_same(c, email, password):
    _user()
    r = _login(c, email, password)
    assert r.status_code == 302 and r.headers["Location"].endswith("/auth/login?error=invalid")
    with c.session_transaction() as s:
        assert "user_email" not in s
    assert "auth.login_failed" in _actions()


def test_missing_csrf_is_refused(c):
    _user()
    r = _login(c, "a@example.com", GOOD, csrf="forged")
    assert r.headers["Location"].endswith("error=expired")
    with c.session_transaction() as s:
        assert "user_email" not in s


def test_lockout_after_five_failures_then_admin_reset_unlocks(c):
    u = _user()
    for _ in range(pw.MAX_FAILED_LOGINS):
        _login(c, "a@example.com", "wrong password!!")
    db.session.refresh(u)
    assert pw.is_locked(u)
    assert "auth.locked" in _actions()
    # even the right password is refused while locked, with the same generic message
    r = _login(c, "a@example.com", GOOD)
    assert r.headers["Location"].endswith("error=invalid")
    # the lock expires
    u.locked_until = datetime.now(UTC) - timedelta(seconds=1)
    db.session.commit()
    assert _login(c, "a@example.com", GOOD).headers["Location"].endswith("/")


def test_ip_throttle_is_advisory(c, monkeypatch):
    """A flooding address gets the throttle message and no audit rows, but a CORRECT password still signs in
    (behind a shared proxy IP a hard block would lock everybody out)."""
    monkeypatch.setattr(pw, "IP_MAX_FAILURES", 3)
    _user()
    for _ in range(3):
        _login(c, "nobody@example.com", "whatever password")
    rows_before = len(_actions())
    r = _login(c, "nobody@example.com", "whatever password")
    assert r.headers["Location"].endswith("error=throttled")
    assert len(_actions()) == rows_before  # no audit row for a throttled address
    assert _login(c, "a@example.com", GOOD).headers["Location"].endswith("/")


def test_non_ascii_csrf_is_a_clean_refusal(c):
    _user()
    r = c.post("/auth/password-login", data={"email": "a@example.com", "password": GOOD, "csrf_token": "שלום"})
    assert r.status_code == 302 and r.headers["Location"].endswith("error=expired")


def test_password_like_text_in_the_email_field_is_not_audited(c):
    _login(c, "MySecretPassword123", "x" * 12)
    row = db.session.execute(db.select(AuditEvent).where(AuditEvent.action == "auth.login_failed")).scalar_one()
    assert "MySecretPassword123" not in str(row.details) and "mysecretpassword123" not in str(row.details)


def test_error_query_shows_known_messages_only(c):
    html = c.get("/auth/login?error=<script>").get_data(as_text=True)
    assert "<script>" not in html and 'role="alert"' not in html


# ── forced change after a temporary password ────────────────────────────────

def test_temporary_password_forces_a_change_before_sign_in(c):
    _user(email="t@example.com", role="editor", temporary=True)
    r = _login(c, "t@example.com", GOOD)
    assert r.headers["Location"].endswith("/auth/change-password")
    with c.session_transaction() as s:
        assert "user_email" not in s and s["pw_change_user_id"]
    # not signed in: the API still says 401
    assert c.get("/api/me").status_code == 401
    page = c.get("/auth/change-password").get_data(as_text=True)
    assert 'name="current_password"' not in page  # the temporary password was just proven
    token = re.search(r'name="csrf_token" value="([^"]+)"', page).group(1)
    bad = c.post("/auth/change-password", data={"csrf_token": token, "new_password": GOOD2, "confirm_password": "different one!!"})
    assert bad.status_code == 400 and "אינן זהות" in bad.get_data(as_text=True)
    same = c.post("/auth/change-password", data={"csrf_token": token, "new_password": GOOD, "confirm_password": GOOD})
    assert same.status_code == 400  # must differ from the temporary one
    ok = c.post("/auth/change-password", data={"csrf_token": token, "new_password": GOOD2, "confirm_password": GOOD2})
    assert ok.status_code == 302 and ok.headers["Location"].endswith("/")
    with c.session_transaction() as s:
        assert s["user_email"] == "t@example.com" and "pw_change_user_id" not in s
    u = db.session.execute(db.select(User).where(User.email == "t@example.com")).scalar_one()
    assert not u.must_change_password and pw.verify_password(u, GOOD2)


def test_change_password_page_needs_a_session(c):
    assert c.get("/auth/change-password").headers["Location"].endswith("/auth/login")


# ── self-service + admin APIs ────────────────────────────────────────────────

def _signed_in(client, email="a@example.com", role="admin"):
    with client.session_transaction() as s:
        s["user_email"] = email
        s["user_role"] = role


def test_change_my_password_api(c):
    _user()
    _signed_in(c)
    assert c.post("/api/me/password", json={"current_password": "nope nope nope", "new_password": GOOD2}).get_json()["code"] == "password_current_wrong"
    assert c.post("/api/me/password", json={"current_password": GOOD, "new_password": "short"}).get_json()["code"] == "password_too_short"
    r = c.post("/api/me/password", json={"current_password": GOOD, "new_password": GOOD2})
    assert r.status_code == 200
    u = db.session.execute(db.select(User)).scalar_one()
    assert pw.verify_password(u, GOOD2)
    assert "user.password_change" in _actions()


def test_google_only_user_can_add_a_password_without_current(c):
    _user(email="g@example.com", role="viewer", password=None)
    _signed_in(c, "g@example.com", "viewer")
    assert c.post("/api/me/password", json={"new_password": GOOD2}).status_code == 200


def test_admin_sets_temporary_password_and_unlocks(c):
    admin = _user()
    target = _user(email="e@example.com", role="editor", password=None)
    target.locked_until = datetime.now(UTC) + timedelta(minutes=10)
    db.session.commit()
    _signed_in(c)
    users = {u["email"]: u for u in c.get("/api/users").get_json()}
    assert users["e@example.com"]["has_password"] is False and users["e@example.com"]["locked"] is True
    assert users[admin.email]["has_password"] is True
    assert c.post(f"/api/users/{target.id}/password", json={"password": "short"}).status_code == 400
    r = c.post(f"/api/users/{target.id}/password", json={"password": GOOD2})
    assert r.status_code == 200 and r.get_json()["must_change_password"] is True
    users = {u["email"]: u for u in c.get("/api/users").get_json()}
    assert users["e@example.com"] == {**users["e@example.com"], "has_password": True, "must_change_password": True, "locked": False}
    assert "user.password_set" in _actions()


def test_admin_password_route_needs_admin(c):
    _user()
    target = _user(email="e@example.com", role="editor")
    _signed_in(c, "e@example.com", "editor")
    assert c.post(f"/api/users/{target.id}/password", json={"password": GOOD2}).status_code == 403


def test_no_password_hash_in_any_api_response(c):
    _user()
    _signed_in(c)
    for path in ("/api/users", "/api/me"):
        body = c.get(path).get_data(as_text=True)
        assert "scrypt" not in body and "password_hash" not in body


# ── restore keeps the restorer's password ────────────────────────────────────

def test_restore_carries_the_restorers_password(papp):
    from backend.routes.admin import _keep_restoring_admin
    hash_before = _user().password_hash
    # simulate an old backup restored without password columns: the row comes back without a hash
    db.session.execute(db.delete(User))
    db.session.add(User(id=1, email="a@example.com", role="admin", created_at=datetime.now(UTC)))
    db.session.flush()
    _keep_restoring_admin("a@example.com", hash_before)
    db.session.commit()
    u = db.session.execute(db.select(User)).scalar_one()
    assert u.password_hash == hash_before and pw.verify_password(u, GOOD)


# ── CLI ──────────────────────────────────────────────────────────────────────

def test_cli_creates_first_admin(papp, monkeypatch):
    import sys
    import types

    fake_app_module = types.ModuleType("app")
    fake_app_module.app = papp
    monkeypatch.setitem(sys.modules, "app", fake_app_module)
    answers = iter([GOOD, GOOD])
    monkeypatch.setattr("getpass.getpass", lambda prompt="": next(answers))
    monkeypatch.setattr("sys.stdin.isatty", lambda: True)
    from scripts import set_password
    assert set_password.main(["First@Example.com"]) == 0
    u = db.session.execute(db.select(User)).scalar_one()
    assert u.email == "first@example.com" and u.role == "admin" and not u.must_change_password
    # a second unknown user needs an explicit role
    answers2 = iter([GOOD, GOOD])
    monkeypatch.setattr("getpass.getpass", lambda prompt="": next(answers2))
    assert set_password.main(["second@example.com"]) == 2


# ── security review fixes ────────────────────────────────────────────────────

def _pending_cookie(client, email="t@example.com"):
    _login(client, email, GOOD)
    with client.session_transaction() as sess:
        return dict(sess)


def test_pending_session_cannot_be_replayed_after_the_real_change(papp):
    _user(email="t@example.com", role="editor", temporary=True)
    attacker, victim = papp.test_client(), papp.test_client()
    stolen = _pending_cookie(attacker)
    # the real user signs in with the temporary password and picks their own
    _pending_cookie(victim)
    token = _csrf(victim, "/auth/change-password")
    assert victim.post("/auth/change-password", data={"csrf_token": token, "new_password": GOOD2, "confirm_password": GOOD2}).status_code == 302
    # the attacker's copied pending state is now useless
    with attacker.session_transaction() as sess:
        sess.clear()
        sess.update(stolen)
    r = attacker.get("/auth/change-password")
    assert r.status_code == 302 and r.headers["Location"].endswith("/auth/login")


def test_pending_session_expires(c, monkeypatch):
    _user(email="t@example.com", role="editor", temporary=True)
    _login(c, "t@example.com", GOOD)
    with c.session_transaction() as sess:
        sess["pw_change_at"] = sess["pw_change_at"] - auth_routes._PENDING_MAX_SECONDS - 1
    assert c.get("/auth/change-password").headers["Location"].endswith("/auth/login")


def test_password_change_ends_other_sessions(papp):
    _user()
    other, me = papp.test_client(), papp.test_client()
    assert _login(other, "a@example.com", GOOD).headers["Location"].endswith("/")
    assert _login(me, "a@example.com", GOOD).headers["Location"].endswith("/")
    assert other.get("/api/me").status_code == 200
    assert me.post("/api/me/password", json={"current_password": GOOD, "new_password": GOOD2}).status_code == 200
    assert me.get("/api/me").status_code == 200        # this session is kept
    assert other.get("/api/me").status_code == 401     # the other one ended
    assert other.get("/api/users").status_code == 401  # and require_role agrees


def test_admin_reset_ends_the_users_sessions(papp):
    _user()
    target = _user(email="e@example.com", role="editor")
    victim, admin = papp.test_client(), papp.test_client()
    _login(victim, "e@example.com", GOOD)
    _login(admin, "a@example.com", GOOD)
    assert admin.post(f"/api/users/{target.id}/password", json={"password": GOOD2}).status_code == 200
    assert victim.get("/api/me").status_code == 401


def test_wrong_current_password_counts_towards_the_lock(c):
    _user()
    _signed_in(c)
    for _ in range(pw.MAX_FAILED_LOGINS - 1):
        assert c.post("/api/me/password", json={"current_password": "wrong password!!", "new_password": GOOD2}).status_code == 400
    r = c.post("/api/me/password", json={"current_password": "wrong password!!", "new_password": GOOD2})
    assert r.status_code == 423 and r.get_json()["code"] == "account_locked"
    # locked: even the right current password is refused now
    assert c.post("/api/me/password", json={"current_password": GOOD, "new_password": GOOD2}).status_code == 423


def test_app_token_cannot_set_passwords(c, monkeypatch):
    target = _user(email="e@example.com", role="editor")
    monkeypatch.setattr(auth_service, "_APP_TOKEN", "test-token")
    r = c.post(f"/api/users/{target.id}/password", json={"password": GOOD2}, headers={"Authorization": "Bearer test-token"})
    assert r.status_code == 403 and r.get_json()["code"] == "session_required"


def test_malformed_stored_hash_is_a_failure_not_a_crash(c):
    u = _user()
    u.password_hash = "scrypt:garbage"
    db.session.commit()
    assert _login(c, "a@example.com", GOOD).headers["Location"].endswith("error=invalid")


def test_setup_hint_never_on_a_deployment(c, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://example/db")
    assert "scripts/set_password.py" not in c.get("/auth/login").get_data(as_text=True)


@pytest.mark.parametrize("bad", ["yo\udcd7@example.com", "יוחנן@example.com", "a b@example.com"])
def test_cli_refuses_an_unreadable_email(monkeypatch, capsys, bad):
    """A letter typed with another keyboard layout reaches argv as a lone surrogate: clear message, no traceback."""
    monkeypatch.setattr("sys.stdin.isatty", lambda: True)
    from scripts import set_password
    assert set_password.main([bad]) == 2
    assert "English letters only" in capsys.readouterr().err

"""Security audit 2026-12-13, auth findings (AUTH-1 .. AUTH-15): proxy-aware client IP, hard sign-in throttles, common
password denylist, always-audited failures, APP_TOKEN capped at editor, first-admin bootstrap, CSRF guard, start-up guards,
security headers, PUT rate limit, scrypt parameters + transparent rehash, absolute session lifetime, OAuth/logout auditing.

The app.py hooks (csrf_guard, enforce_auth, set_security_headers) are attached to a throwaway Flask app with an in-memory
DB, so no test touches the real database. Enforcement is switched on per test (the suite default is AUTH_DISABLED=1).
"""
from __future__ import annotations

import re
import sys
import time
from datetime import UTC, datetime
from pathlib import Path
from types import SimpleNamespace

import pytest
from flask import Flask, jsonify, request
from werkzeug.security import generate_password_hash

import backend.routes.auth as auth_routes
from backend.database import db
from backend.models import AuditEvent, User
from backend.services import auth_service
from backend.services import password_service as pw
from backend.services.auth_service import require_role
from backend.services.client_ip import get_client_ip, install_proxy_fix, trusted_proxy_hops

ROOT = Path(__file__).resolve().parent.parent
GOOD = "correct horse battery"
GOOD2 = "another long passphrase"


@pytest.fixture(scope="module")
def app_module():
    import app as app_module  # noqa: PLC0415 - deferred: importing the app is slow

    return app_module


@pytest.fixture
def sapp(app_module, monkeypatch):
    """Auth blueprint + the real app.py hooks on an in-memory DB, with a few probe routes."""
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
    flask_app.after_request(app_module.set_security_headers)
    flask_app.register_blueprint(auth_routes.auth_bp)

    @flask_app.route("/api/ping", methods=["GET", "POST", "PUT"])
    @require_role("editor")
    def ping():
        return jsonify({"ok": True})

    @flask_app.route("/api/ip")
    @require_role("viewer")
    def ip_probe():
        return jsonify({"ip": get_client_ip(), "secure": request.is_secure})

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


def _csrf(client) -> str:
    html = client.get("/auth/login").get_data(as_text=True)
    return re.search(r'name="csrf_token" value="([^"]+)"', html).group(1)


def _login(client, email, password, ip=None):
    kw = {"environ_base": {"REMOTE_ADDR": ip}} if ip else {}
    return client.post("/auth/password-login", data={"email": email, "password": password, "csrf_token": _csrf(client)}, **kw)


def _actions():
    return [e.action for e in db.session.execute(db.select(AuditEvent).order_by(AuditEvent.id)).scalars()]


def _events(action):
    return list(db.session.execute(db.select(AuditEvent).where(AuditEvent.action == action).order_by(AuditEvent.id)).scalars())


def _signed_in(client, email="a@example.com", role="admin"):
    with client.session_transaction() as s:
        s["user_email"] = email
        s["user_role"] = role


# ── M1 / AUTH-1, AUTH-12: client IP + scheme behind a proxy ───────────────────────────────────────────────────────────

@pytest.mark.parametrize("raw,hops", [("", 0), ("0", 0), ("false", 0), ("no", 0), ("1", 1), ("true", 1), ("yes", 1),
                                      ("2", 2), ("3", 3), ("-1", 1), ("abc", 1)])
def test_trusted_proxy_hops(monkeypatch, raw, hops):
    monkeypatch.setenv("TRUSTED_PROXY", raw)
    assert trusted_proxy_hops() == hops


def _ip_app(monkeypatch, trusted):
    if trusted is None:
        monkeypatch.delenv("TRUSTED_PROXY", raising=False)
    else:
        monkeypatch.setenv("TRUSTED_PROXY", trusted)
    a = Flask("ipprobe")

    @a.route("/ip")
    def ip():
        return jsonify({"ip": get_client_ip(), "secure": request.is_secure, "ext": request.url_root})

    install_proxy_fix(a)
    return a.test_client()


def test_without_trusted_proxy_forwarded_headers_are_ignored(monkeypatch):
    cl = _ip_app(monkeypatch, None)
    body = cl.get("/ip", headers={"X-Forwarded-For": "6.6.6.6", "X-Forwarded-Proto": "https"},
                  environ_base={"REMOTE_ADDR": "10.0.0.5"}).get_json()
    assert body["ip"] == "10.0.0.5" and body["secure"] is False


def test_trusted_proxy_uses_the_rightmost_hop_not_the_spoofed_leftmost(monkeypatch):
    cl = _ip_app(monkeypatch, "1")
    # the client forged "6.6.6.6"; our proxy appended the address it really saw
    body = cl.get("/ip", headers={"X-Forwarded-For": "6.6.6.6, 203.0.113.9", "X-Forwarded-Proto": "https"},
                  environ_base={"REMOTE_ADDR": "10.0.0.5"}).get_json()
    assert body["ip"] == "203.0.113.9"
    assert body["secure"] is True and body["ext"].startswith("https://")


def test_trusted_proxy_with_two_hops(monkeypatch):
    cl = _ip_app(monkeypatch, "2")
    body = cl.get("/ip", headers={"X-Forwarded-For": "6.6.6.6, 203.0.113.9, 10.1.1.1"},
                  environ_base={"REMOTE_ADDR": "10.0.0.5"}).get_json()
    assert body["ip"] == "203.0.113.9"


def test_get_client_ip_reads_remote_addr_only(sapp):
    with sapp.test_request_context("/", headers={"X-Forwarded-For": "6.6.6.6"}, environ_base={"REMOTE_ADDR": "10.0.0.5"}):
        assert get_client_ip() == "10.0.0.5"


# ── M2 / AUTH-2: hard throttles + common-password denylist ───────────────────────────────────────────────────────────

def test_pair_hard_limit_refuses_without_checking_the_password(c, monkeypatch):
    monkeypatch.setattr(pw, "PAIR_MAX_FAILURES", 3)
    _user()
    for _ in range(3):
        assert _login(c, "a@example.com", "wrong password!!").headers["Location"].endswith("error=invalid")
    # the 4th attempt is refused before any password check, even with the right password
    monkeypatch.setattr(pw, "authenticate", lambda *a, **k: pytest.fail("password was checked while throttled"))
    assert _login(c, "a@example.com", GOOD).headers["Location"].endswith("error=throttled")


def test_ip_ceiling_refuses_without_checking_the_password(c, monkeypatch):
    monkeypatch.setattr(pw, "IP_MAX_FAILURES", 3)
    _user()
    for n in range(3):
        _login(c, f"other{n}@example.com", "wrong password!!")
    monkeypatch.setattr(pw, "authenticate", lambda *a, **k: pytest.fail("password was checked while throttled"))
    assert _login(c, "a@example.com", GOOD).headers["Location"].endswith("error=throttled")


def test_failures_for_other_emails_do_not_block_a_correct_login(c):
    """Self-DoS fix: 10 failures for OTHER emails from one address leave a different email's sign-in alone."""
    _user()
    for n in range(pw.PAIR_MAX_FAILURES):
        _login(c, "victim-of-guessing@example.com", "wrong password!!")
    assert pw.throttle_reason("127.0.0.1", "victim-of-guessing@example.com") == "pair"
    assert pw.throttle_reason("127.0.0.1", "a@example.com") is None
    assert _login(c, "a@example.com", GOOD).headers["Location"].endswith("/")


def test_refused_attempts_are_not_counted_and_do_not_extend_the_window(c, monkeypatch):
    monkeypatch.setattr(pw, "PAIR_MAX_FAILURES", 2)
    monkeypatch.setattr(pw, "IP_MAX_FAILURES", 50)
    _user()
    for _ in range(2):
        _login(c, "a@example.com", "wrong password!!")
    ip_before = pw.ip_failure_count("127.0.0.1")
    pair_before = pw.pair_failure_count("127.0.0.1", "a@example.com")
    for _ in range(5):
        assert _login(c, "a@example.com", GOOD).headers["Location"].endswith("error=throttled")
    assert pw.ip_failure_count("127.0.0.1") == ip_before
    assert pw.pair_failure_count("127.0.0.1", "a@example.com") == pair_before == 2


def test_window_expires_after_the_last_real_failure(c, monkeypatch):
    monkeypatch.setattr(pw, "PAIR_MAX_FAILURES", 2)
    _user()
    clock = {"t": 1000.0}
    monkeypatch.setattr(time, "monotonic", lambda: clock["t"])
    for _ in range(2):
        _login(c, "a@example.com", "wrong password!!")
    clock["t"] += pw.IP_WINDOW_SECONDS - 60
    assert _login(c, "a@example.com", GOOD).headers["Location"].endswith("error=throttled")  # refused, not counted
    clock["t"] += 120  # 15 minutes after the real failures; the refusal above did not push the window out
    assert _login(c, "a@example.com", GOOD).headers["Location"].endswith("/")


def test_another_address_is_not_throttled(c, monkeypatch):
    monkeypatch.setattr(pw, "PAIR_MAX_FAILURES", 2)
    _user()
    for _ in range(2):
        _login(c, "a@example.com", "wrong password!!", ip="10.0.0.1")
    assert _login(c, "a@example.com", GOOD, ip="10.0.0.2").headers["Location"].endswith("/")


def test_attempts_from_different_addresses_never_trip_the_pair_limit(c, monkeypatch):
    """The pair limit is per address: failures from many addresses leave the account to its own lock (5), not the throttle."""
    monkeypatch.setattr(pw, "PAIR_MAX_FAILURES", 4)
    u = _user()
    for n in range(4):
        _login(c, "a@example.com", "wrong password!!", ip=f"10.0.1.{n}")
    r = _login(c, "a@example.com", GOOD, ip="10.0.1.99")
    assert r.headers["Location"].endswith("/")
    db.session.refresh(u)
    assert not pw.is_locked(u)


def test_account_lock_after_five_failures_is_unchanged(c):
    u = _user()
    for n in range(pw.MAX_FAILED_LOGINS):
        _login(c, "a@example.com", "wrong password!!", ip=f"10.0.2.{n}")
    db.session.refresh(u)
    assert pw.is_locked(u)


def test_reauth_on_change_password_page_and_api_is_throttled(c, monkeypatch):
    monkeypatch.setattr(pw, "PAIR_MAX_FAILURES", 2)
    _user()
    _signed_in(c)
    body = {"current_password": "wrong password!!", "new_password": GOOD2}
    assert c.post("/api/me/password", json=body).status_code == 400
    assert c.post("/api/me/password", json=body).status_code == 400
    r = c.post("/api/me/password", json={"current_password": GOOD, "new_password": GOOD2})
    assert r.status_code == 429 and r.get_json()["code"] == "throttled"
    # the change-password page shares the same windows
    page = c.get("/auth/change-password")
    token = re.search(r'name="csrf_token" value="([^"]+)"', page.get_data(as_text=True)).group(1)
    r = c.post("/auth/change-password", data={"csrf_token": token, "current_password": GOOD, "new_password": GOOD2,
                                              "confirm_password": GOOD2})
    assert r.status_code == 429


@pytest.mark.parametrize("weak", ["Password123!", "PASSWORD1234", "  qwerty123456 ", "1234567890", "password1234", "Wizi123456",
                                  "CSPM-Report-Builder"])
def test_common_passwords_are_refused_for_new_passwords(weak):
    assert pw.policy_error(weak, "someone@example.com") == "password_common"


def test_denylist_is_sizeable_and_does_not_block_passphrases():
    assert len(pw._COMMON_PASSWORDS) >= 100
    assert pw.policy_error(GOOD, "a@example.com") is None
    assert pw.policy_error("tenchars!!", "") is None


def test_denylist_applies_to_the_self_service_and_admin_routes(c):
    _user()
    target = _user(email="e@example.com", role="editor", password=None)
    _signed_in(c)
    r = c.post("/api/me/password", json={"current_password": GOOD, "new_password": "Password123!"})
    assert r.status_code == 400 and r.get_json()["code"] == "password_common"
    r = c.post(f"/api/users/{target.id}/password", json={"password": "qwerty123456"})
    assert r.status_code == 400 and r.get_json()["code"] == "password_common"


def test_sliding_window_is_bounded_and_prunes():
    w = pw.SlidingWindow(60, max_keys=50)
    for i in range(500):
        w.add(f"k{i}")
    assert len(w._hits) <= 50
    w2 = pw.SlidingWindow(0.05)
    w2.add("x")
    assert w2.count("x") == 1
    time.sleep(0.08)
    assert w2.count("x") == 0 and "x" not in w2._hits


def test_sliding_window_is_thread_safe():
    import threading

    w = pw.SlidingWindow(60)
    threads = [threading.Thread(target=lambda: [w.add("k") for _ in range(200)]) for _ in range(8)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert w.count("k") == 1600


# ── M3 / AUTH-3: failures always audited, floods aggregated ───────────────────────────────────────────────────────────

def test_every_failure_is_audited_and_logged(c, caplog):
    _user()
    with caplog.at_level("WARNING"):
        for n in range(4):
            _login(c, "a@example.com", f"wrong password {n}!!")
    assert _actions().count("auth.login_failed") == 4
    assert "Failed sign-in" in caplog.text and "wrong password" not in caplog.text


def test_throttled_pair_gets_one_aggregated_flood_event_per_window(c, monkeypatch):
    monkeypatch.setattr(pw, "PAIR_MAX_FAILURES", 3)
    _user()
    for _ in range(3):
        _login(c, "a@example.com", "wrong password!!")
    for _ in range(6):
        assert _login(c, "a@example.com", "wrong password!!").headers["Location"].endswith("error=throttled")
    assert _actions().count("auth.login_failed") == 3
    flood = _events("auth.login_flood")
    assert len(flood) == 1
    assert '"scope":"pair"' in flood[0].details and '"count":3' in flood[0].details and "127.0.0.1" in flood[0].details


def test_ip_ceiling_gets_its_own_flood_event(c, monkeypatch):
    monkeypatch.setattr(pw, "IP_MAX_FAILURES", 2)
    for n in range(2):
        _login(c, f"x{n}@example.com", "wrong password!!")
    for n in range(4):
        assert _login(c, f"y{n}@example.com", "wrong password!!").headers["Location"].endswith("error=throttled")
    flood = _events("auth.login_flood")
    assert len(flood) == 1 and '"scope":"ip"' in flood[0].details


def test_flood_event_comes_again_in_a_new_window(monkeypatch):
    pw.reset_ip_failures()
    assert pw.claim_flood_event("ip:1.1.1.1") is True
    assert pw.claim_flood_event("pair:1.1.1.1|a@b.c") is True
    assert pw.claim_flood_event("ip:1.1.1.1") is False
    assert pw.claim_flood_event("ip:2.2.2.2") is True
    monkeypatch.setattr(pw, "IP_WINDOW_SECONDS", 0)
    assert pw.claim_flood_event("ip:1.1.1.1") is True


def test_throttled_attempts_are_logged(c, monkeypatch, caplog):
    monkeypatch.setattr(pw, "PAIR_MAX_FAILURES", 1)
    _user()
    _login(c, "a@example.com", "wrong password!!")
    with caplog.at_level("WARNING"):
        _login(c, "a@example.com", "wrong password!!")
    assert "Sign-in refused" in caplog.text


# ── M4 / AUTH-4, AUTH-14: APP_TOKEN bearer ───────────────────────────────────────────────────────────────────────────

@pytest.fixture
def token(monkeypatch, app_module):
    monkeypatch.setattr(auth_service, "_APP_TOKEN", "tok")
    monkeypatch.setattr(app_module, "APP_TOKEN", "tok")
    return {"Authorization": "Bearer tok"}


def test_bearer_works_on_editor_routes(c, token):
    assert c.get("/api/ping", headers=token).status_code == 200
    assert c.post("/api/ping", headers=token).status_code == 200


@pytest.mark.parametrize("method,path", [("get", "/api/users"), ("post", "/api/users"), ("patch", "/api/users/1"),
                                         ("delete", "/api/users/1"), ("post", "/api/users/1/password"),
                                         ("get", "/api/admin/backup"), ("post", "/api/admin/restore"),
                                         ("get", "/api/admin/audit-log"), ("get", "/api/admin/templates")])
def test_bearer_is_refused_on_user_and_admin_routes(c, token, method, path):
    _user()
    assert getattr(c, method)(path, headers=token).status_code == 403


def test_require_role_alone_caps_the_bearer_at_editor(c, token):
    """Even without the app-level hook (blueprint-only apps), an admin route answers 403 to the bearer."""
    _user()
    with c.application.test_request_context("/api/users", headers=token):
        view = require_role("admin")(lambda: "ran")
        resp, status = view()
        assert status == 403


def test_a_signed_in_admin_session_still_works_with_the_hook(c):
    _user()
    _signed_in(c)
    assert c.get("/api/users").status_code == 200


def test_token_in_the_query_string_is_no_longer_accepted(c, token):
    assert c.get("/api/ping?token=tok").status_code == 401


def test_failed_bearer_attempts_are_rate_limited(c, token, app_module):
    bad = {"Authorization": "Bearer nope"}
    for _ in range(app_module.BEARER_FAIL_MAX):
        assert c.get("/api/ping", headers=bad).status_code == 401
    assert c.get("/api/ping", headers=bad).status_code == 429
    assert c.get("/api/ping", headers=token).status_code == 429  # blocked until the window passes
    assert c.get("/api/ping", headers=token, environ_base={"REMOTE_ADDR": "10.9.9.9"}).status_code == 200  # other address


def test_classic_gate_without_sign_in_also_limits_bearer_failures(c, token, app_module, monkeypatch):
    monkeypatch.setattr(auth_service, "_AUTH_ENABLED", False)  # AUTH_DISABLED: classic APP_TOKEN gate
    bad = {"Authorization": "Bearer nope"}
    assert c.get("/api/ping", headers=bad).status_code == 401
    for _ in range(app_module.BEARER_FAIL_MAX - 1):
        c.get("/api/ping", headers=bad)
    assert c.get("/api/ping", headers=bad).status_code == 429


def test_audit_actor_of_the_bearer_is_editor(sapp, token, monkeypatch):
    from backend.services import audit_service

    monkeypatch.setenv("APP_TOKEN", "tok")

    with sapp.test_request_context("/", headers=token):
        assert audit_service.resolve_actor() == ("app-token", "editor")


# ── M5 / AUTH-5: first admin through Google ───────────────────────────────────────────────────────────────────────────

def test_no_auto_admin_without_initial_admin_email(sapp, monkeypatch):
    monkeypatch.delenv("INITIAL_ADMIN_EMAIL", raising=False)
    assert auth_service.get_or_create_user("anyone@example.com") is None
    assert db.session.execute(db.select(db.func.count()).select_from(User)).scalar() == 0


def test_initial_admin_email_must_match_case_insensitively(sapp, monkeypatch):
    monkeypatch.setenv("INITIAL_ADMIN_EMAIL", " Boss@Example.com ")
    assert auth_service.get_or_create_user("other@example.com") is None
    u = auth_service.get_or_create_user("boss@example.com")
    assert u is not None and u.role == "admin"


def test_bootstrap_only_applies_to_an_empty_table(sapp, monkeypatch):
    _user(email="first@example.com")
    monkeypatch.setenv("INITIAL_ADMIN_EMAIL", "late@example.com")
    assert auth_service.get_or_create_user("late@example.com") is None


# ── L1 / AUTH-6: CSRF guard ──────────────────────────────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("headers,status", [
    ({}, 200),                                              # curl / scripts / tests
    ({"Sec-Fetch-Site": "same-origin"}, 200),
    ({"Sec-Fetch-Site": "none"}, 200),
    ({"Sec-Fetch-Site": "cross-site"}, 403),
    ({"Sec-Fetch-Site": "CROSS-SITE"}, 403),
    ({"Origin": "http://localhost"}, 200),
    ({"Origin": "https://localhost"}, 200),                 # TLS ended at a proxy that is not declared: still our site
    ({"Origin": "http://evil.example"}, 403),
    ({"Origin": "http://localhost.evil.example"}, 403),
    ({"Origin": "http://localhost:9999"}, 403),
    ({"Origin": "null"}, 403),
    ({"Origin": "http://evil.example", "Sec-Fetch-Site": "same-origin"}, 403),
])
@pytest.mark.parametrize("method", ["post", "put"])
def test_csrf_guard(c, method, headers, status):
    _user()
    _signed_in(c)
    assert getattr(c, method)("/api/ping", headers=headers).status_code == status


def test_csrf_guard_leaves_reads_alone_and_covers_auth_forms(c):
    assert c.get("/api/ip", headers={"Sec-Fetch-Site": "cross-site", "Origin": "http://evil.example"}).status_code == 401  # auth, not CSRF
    assert c.post("/auth/password-login", headers={"Origin": "http://evil.example"}, data={}).status_code == 403
    assert c.delete("/api/ping", headers={"Sec-Fetch-Site": "cross-site"}).status_code == 403
    assert c.patch("/api/ping", headers={"Origin": "http://evil.example"}).status_code == 403


def test_sign_in_form_still_works_with_a_same_origin_browser(c):
    _user()
    token = _csrf(c)
    r = c.post("/auth/password-login", data={"email": "a@example.com", "password": GOOD, "csrf_token": token},
               headers={"Origin": "http://localhost", "Sec-Fetch-Site": "same-origin"})
    assert r.status_code == 302 and r.headers["Location"].endswith("/")


def test_https_origin_matches_an_https_request(c):
    _user()
    _signed_in(c)
    r = c.post("/api/ping", headers={"Origin": "https://localhost"}, base_url="https://localhost")
    assert r.status_code == 200
    r = c.post("/api/ping", headers={"Origin": "http://localhost"}, base_url="https://localhost")  # downgrade
    assert r.status_code == 403


# ── L2 / AUTH-7: production secret ───────────────────────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("secret", ["", "short", "x" * 31, "your-generated-secret-key", "change-me", "dev", "secret", "SECRET",
                                    "Change-Me"])
def test_production_refuses_a_missing_short_or_placeholder_secret(app_module, secret):
    with pytest.raises(RuntimeError, match="SECRET_KEY"):
        app_module._check_production_secret(secret)


def test_production_accepts_a_long_random_secret(app_module):
    app_module._check_production_secret("a" * 32)
    app_module._check_production_secret("0123456789abcdef" * 4)


# ── L3 / AUTH-9: headers ─────────────────────────────────────────────────────────────────────────────────────────────

def test_security_headers_on_a_plain_http_response(c):
    r = c.get("/auth/error?reason=forbidden")
    h = r.headers
    csp = h["Content-Security-Policy"]
    for part in ("frame-ancestors 'self'", "form-action 'self'", "base-uri 'self'", "object-src 'none'", "default-src 'self'"):
        assert part in csp
    assert h["Permissions-Policy"] == "camera=(), microphone=(), geolocation=()"
    assert h["Cross-Origin-Opener-Policy"] == "same-origin"
    assert "X-XSS-Protection" not in h
    assert "Strict-Transport-Security" not in h  # only over HTTPS
    assert h["X-Content-Type-Options"] == "nosniff" and h["X-Frame-Options"] == "SAMEORIGIN"


def test_hsts_only_over_https(c):
    r = c.get("/auth/error?reason=forbidden", base_url="https://localhost")
    assert r.headers["Strict-Transport-Security"] == "max-age=31536000; includeSubDomains"


def test_auth_pages_and_api_are_not_cacheable(c):
    assert c.get("/auth/error?reason=forbidden").headers["Cache-Control"] == "no-store"
    assert c.get("/auth/login").headers["Cache-Control"] == "no-store"
    assert c.get("/api/ping").headers["Cache-Control"] == "no-store"


def test_csp_leaves_the_google_link_and_login_post_working():
    """form-action 'self' only governs <form> submissions: the login form posts to /auth/password-login (same origin) and
    Google sign-in is a plain link followed by a 302, which form-action does not restrict."""
    html = (ROOT / "templates" / "login.html").read_text(encoding="utf-8")
    forms = re.findall(r"<form[^>]*action=\"([^\"]*)\"", html)
    assert forms == ["/auth/password-login"]
    assert 'href="/auth/google"' in html


def test_spa_shell_is_no_store_but_hashed_assets_stay_cacheable(app_module, tmp_path, monkeypatch):
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<title>spa</title>", encoding="utf-8")
    (tmp_path / "assets" / "main-abc.js").write_text("1", encoding="utf-8")
    monkeypatch.setattr(app_module, "FRONTEND_DIST", tmp_path)
    monkeypatch.setattr(auth_service, "_AUTH_ENABLED", False)
    monkeypatch.setattr(app_module, "APP_TOKEN", "")
    cl = app_module.app.test_client()
    assert cl.get("/app/").headers["Cache-Control"] == "no-store"
    assert cl.get("/app/index.html").headers["Cache-Control"] == "no-store"
    assert "immutable" in cl.get("/app/assets/main-abc.js").headers["Cache-Control"]


# ── L4 / AUTH-10: PUT is rate limited ────────────────────────────────────────────────────────────────────────────────

def test_put_is_rate_limited_like_post(c, app_module, monkeypatch):
    monkeypatch.setattr(app_module, "RATE_LIMIT_MAX", 2)
    _user()
    _signed_in(c)
    assert [c.put("/api/ping").status_code for _ in range(3)] == [200, 200, 429]


# ── L5 / AUTH-11: scrypt parameters + transparent rehash ─────────────────────────────────────────────────────────────

def test_new_hashes_use_explicit_scrypt_parameters(sapp):
    assert pw.HASH_METHOD == "scrypt:131072:8:1"
    assert _user().password_hash.startswith("scrypt:131072:8:1$")
    assert pw._DUMMY_HASH.startswith("scrypt:131072:8:1$")


@pytest.mark.parametrize("stored,expected", [
    ("scrypt:32768:8:1$salt$hash", True), ("scrypt:131072:8:1$salt$hash", False), ("scrypt:262144:8:1$salt$hash", False),
    ("scrypt:131072:4:1$salt$hash", True), ("pbkdf2:sha256:600000$salt$hash", True), ("garbage", True), ("", True), (None, True),
    ("scrypt:x:y:z$a$b", True),
])
def test_needs_rehash(stored, expected):
    assert pw.needs_rehash(stored) is expected


def test_weak_hash_is_upgraded_on_successful_sign_in(c):
    u = _user(password=None)
    u.password_hash = generate_password_hash(GOOD)  # werkzeug default: scrypt:32768:8:1
    db.session.commit()
    old = u.password_hash
    assert old.startswith("scrypt:32768:8:1$")
    assert _login(c, "a@example.com", GOOD).headers["Location"].endswith("/")
    db.session.refresh(u)
    assert u.password_hash != old and u.password_hash.startswith("scrypt:131072:8:1$")
    assert pw.verify_password(u, GOOD)
    # the session that just signed in is bound to the NEW hash (no immediate logout)
    assert c.get("/api/users").status_code == 200


def test_failed_sign_in_never_rehashes(c):
    u = _user(password=None)
    u.password_hash = generate_password_hash(GOOD)
    db.session.commit()
    old = u.password_hash
    _login(c, "a@example.com", "wrong password!!")
    db.session.refresh(u)
    assert u.password_hash == old


def test_modern_hash_is_left_alone(c):
    u = _user()
    old = u.password_hash
    _login(c, "a@example.com", GOOD)
    db.session.refresh(u)
    assert u.password_hash == old


def test_rehash_does_not_overwrite_a_concurrent_change(sapp):
    """The upgrade is one UPDATE guarded by the hash the login request read: a password changed in between wins."""
    u = _user(password=None)
    u.password_hash = generate_password_hash(GOOD)
    db.session.commit()
    stale = u.password_hash
    db.session.execute(db.update(User).where(User.id == u.id).values(password_hash="changed-elsewhere"))
    db.session.commit()
    pw._rehash_if_weak(SimpleNamespace(id=u.id, password_hash=stale), GOOD)  # never raises
    assert db.session.execute(db.select(User.password_hash).where(User.id == u.id)).scalar() == "changed-elsewhere"


# ── L6 / AUTH-13: AUTH_DISABLED refusal ──────────────────────────────────────────────────────────────────────────────

def test_auth_disabled_is_allowed_locally(monkeypatch):
    for var in ("DATABASE_URL", "K_SERVICE", "SERVER_SOFTWARE"):
        monkeypatch.delenv(var, raising=False)
    monkeypatch.setattr(sys, "argv", ["pytest"])
    assert auth_service.auth_disabled_refusal() is None


@pytest.mark.parametrize("env,argv", [
    ({"DATABASE_URL": "postgresql://x/y"}, ["app.py"]),
    ({"K_SERVICE": "cspm"}, ["app.py"]),
    ({"SERVER_SOFTWARE": "gunicorn/21.2.0"}, ["app.py"]),
    ({}, ["/usr/local/bin/gunicorn", "app:app"]),
])
def test_auth_disabled_is_refused_in_production_cloud_run_and_gunicorn(monkeypatch, env, argv):
    for var in ("DATABASE_URL", "K_SERVICE", "SERVER_SOFTWARE"):
        monkeypatch.delenv(var, raising=False)
    for k, v in env.items():
        monkeypatch.setenv(k, v)
    monkeypatch.setattr(sys, "argv", argv)
    assert auth_service.auth_disabled_refusal()


# ── L23 partial / AUTH-8: absolute session lifetime ──────────────────────────────────────────────────────────────────

def test_sign_in_stamps_login_at(c):
    _user()
    before = int(time.time())
    _login(c, "a@example.com", GOOD)
    with c.session_transaction() as s:
        assert before <= s["login_at"] <= int(time.time())


def test_session_older_than_12_hours_is_ended_however_active(c):
    _user()
    _login(c, "a@example.com", GOOD)
    assert c.get("/api/users").status_code == 200
    with c.session_transaction() as s:
        s["login_at"] = int(time.time()) - auth_service.SESSION_MAX_AGE_SECONDS - 5
    assert c.get("/api/me").status_code == 401
    with c.session_transaction() as s:
        assert "user_email" not in s


def test_expired_session_is_refused_by_the_gate_and_by_require_role(c):
    _user()
    _login(c, "a@example.com", GOOD)
    with c.session_transaction() as s:
        s["login_at"] = int(time.time()) - 13 * 3600
    assert c.get("/api/users").status_code == 401


def test_session_inside_the_lifetime_is_kept(c):
    _user()
    _login(c, "a@example.com", GOOD)
    with c.session_transaction() as s:
        s["login_at"] = int(time.time()) - 11 * 3600
    assert c.get("/api/users").status_code == 200


def test_legacy_session_without_login_at_is_stamped_not_rejected(c):
    _user()
    _signed_in(c)
    assert c.get("/api/users").status_code == 200
    with c.session_transaction() as s:
        assert isinstance(s["login_at"], int)


# ── AUTH-15: OAuth failures + logout audited ─────────────────────────────────────────────────────────────────────────

def _fake_google(monkeypatch, userinfo=None, error=False):
    def authorize():
        if error:
            raise RuntimeError("state mismatch")
        return {"userinfo": userinfo}

    monkeypatch.setattr(auth_routes, "oauth", SimpleNamespace(google=SimpleNamespace(authorize_access_token=authorize)))


def test_oauth_failures_are_audited(c, monkeypatch):
    _user()
    monkeypatch.delenv("ALLOWED_DOMAIN", raising=False)
    _fake_google(monkeypatch, error=True)
    assert c.get("/auth/callback").headers["Location"].endswith("reason=invalid")
    _fake_google(monkeypatch, {"email": "x@example.com", "email_verified": False})
    c.get("/auth/callback")
    monkeypatch.setenv("ALLOWED_DOMAIN", "corp.example")
    _fake_google(monkeypatch, {"email": "x@other.example", "email_verified": True})
    c.get("/auth/callback")
    monkeypatch.delenv("ALLOWED_DOMAIN")
    _fake_google(monkeypatch, {"email": "stranger@example.com", "email_verified": True})
    assert c.get("/auth/callback").headers["Location"].endswith("reason=unauthorized")
    reasons = [e.details for e in _events("auth.oauth_denied")]
    assert len(reasons) == 4
    for expected in ("token_error", "unverified_email", "domain_not_allowed", "not_on_allow_list"):
        assert any(expected in d for d in reasons), expected
    assert "stranger@example.com" in reasons[-1]


def test_oauth_success_is_still_audited_as_login(c, monkeypatch):
    monkeypatch.delenv("ALLOWED_DOMAIN", raising=False)  # app.py's load_dotenv may have set it from a local .env
    _user(email="ok@example.com", password=None)
    _fake_google(monkeypatch, {"email": "ok@example.com", "email_verified": True})
    assert c.get("/auth/callback").status_code == 302
    assert "auth.login" in _actions() and not _events("auth.oauth_denied")


def test_logout_is_audited_with_the_user_as_actor(c):
    _user()
    _login(c, "a@example.com", GOOD)
    assert c.get("/auth/logout").status_code == 302
    ev = _events("auth.logout")
    assert len(ev) == 1 and ev[0].actor == "a@example.com"
    assert c.get("/api/me").status_code == 401


def test_logout_without_a_session_writes_nothing(c):
    c.get("/auth/logout")
    assert not _events("auth.logout")

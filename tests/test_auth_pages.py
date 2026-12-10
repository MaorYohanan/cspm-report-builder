"""Sign-in and access-denied pages (UI upgrade Phase 9, part 1).

/auth/login renders the sign-in page (OAuth on, no session); /auth/google starts the Google redirect;
/auth/error renders the restyled access-denied page per reason. The page assets are served unauthenticated.
Uses a minimal Flask app with only the auth blueprint, an in-memory DB and a private OAuth instance (no network, no
app.py import). Sign-in enforcement is switched on here (the suite default is AUTH_DISABLED=1, see conftest).
"""
from __future__ import annotations

from pathlib import Path

import pytest
from authlib.integrations.flask_client import OAuth
from flask import Flask

import backend.routes.auth as auth_routes
from backend.database import db
from backend.services import auth_service
from backend.services import password_service as pw

ROOT = Path(__file__).resolve().parent.parent


@pytest.fixture
def auth_app(monkeypatch):
    app = Flask(
        __name__,
        root_path=str(ROOT),
        template_folder=str(ROOT / "templates"),
        static_folder=str(ROOT / "static"),
        static_url_path="/static",
    )
    app.config.update(TESTING=True, SECRET_KEY="test", SERVER_NAME="localhost",
                      SQLALCHEMY_DATABASE_URI="sqlite:///:memory:", SQLALCHEMY_TRACK_MODIFICATIONS=False)
    db.init_app(app)
    oauth = OAuth(app)
    oauth.register(
        name="google",
        client_id="test-client",
        client_secret="test-secret",
        authorize_url="https://accounts.google.com/o/oauth2/v2/auth",
        access_token_url="https://oauth2.googleapis.com/token",
        client_kwargs={"scope": "openid email profile"},
    )
    monkeypatch.setattr(auth_routes, "oauth", oauth)
    monkeypatch.setattr(auth_service, "_AUTH_ENABLED", True)
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "test-client")
    pw.reset_ip_failures()
    app.register_blueprint(auth_routes.auth_bp)
    with app.app_context():
        import backend.models  # noqa: F401
        db.create_all()
        yield app
        db.session.remove()
        db.drop_all()


@pytest.fixture
def c(auth_app):
    return auth_app.test_client()


def test_login_page_is_rendered(c):
    r = c.get("/auth/login")
    assert r.status_code == 200
    html = r.get_data(as_text=True)
    assert 'dir="rtl"' in html
    assert 'href="/auth/google"' in html
    assert "/static/css/auth.css" in html
    assert "/static/js/auth-theme.js" in html


def test_login_page_is_not_cached(c):
    assert c.get("/auth/login").headers.get("Cache-Control") == "no-store"


def test_login_redirects_home_when_signed_in(c):
    with c.session_transaction() as s:
        s["user_email"] = "someone@example.com"
    r = c.get("/auth/login")
    assert r.status_code == 302
    assert r.headers["Location"].endswith("/")


def test_login_page_without_google_has_only_the_password_form(c, monkeypatch):
    monkeypatch.delenv("GOOGLE_CLIENT_ID")
    r = c.get("/auth/login")
    assert r.status_code == 200
    html = r.get_data(as_text=True)
    assert 'action="/auth/password-login"' in html
    assert 'href="/auth/google"' not in html


def test_login_redirects_home_when_auth_disabled(c, monkeypatch):
    monkeypatch.setattr(auth_service, "_AUTH_ENABLED", False)
    r = c.get("/auth/login")
    assert r.status_code == 302
    assert r.headers["Location"].endswith("/")


def test_google_starts_oauth_redirect(c):
    r = c.get("/auth/google")
    assert r.status_code == 302
    loc = r.headers["Location"]
    assert loc.startswith("https://accounts.google.com/o/oauth2/v2/auth")
    assert "redirect_uri=http%3A%2F%2Flocalhost%2Fauth%2Fcallback" in loc
    assert "prompt=select_account" in loc  # always show Google's account picker


def test_google_off_goes_back_to_the_sign_in_page(c, monkeypatch):
    monkeypatch.delenv("GOOGLE_CLIENT_ID")
    r = c.get("/auth/google")
    assert r.status_code == 302
    assert r.headers["Location"].endswith("/auth/login")


@pytest.mark.parametrize("reason", ["domain", "unauthorized", "invalid", "unknown", "bogus"])
def test_error_page_sign_in_failures_offer_retry(c, reason):
    r = c.get(f"/auth/error?reason={reason}")
    assert r.status_code == 403
    html = r.get_data(as_text=True)
    assert "הכניסה נכשלה" in html
    assert 'href="/auth/google"' in html
    assert 'href="/auth/login"' in html
    assert 'role="alert"' in html


def test_error_page_forbidden_offers_back_to_app(c):
    r = c.get("/auth/error?reason=forbidden")
    assert r.status_code == 403
    html = r.get_data(as_text=True)
    assert "אין לך הרשאה לדף הזה" in html
    assert 'role="alert"' not in html  # the title already says it; no duplicate red box
    assert 'href="/"' in html
    assert 'href="/auth/google"' not in html


def test_error_message_is_escaped_not_from_query(c):
    r = c.get("/auth/error?reason=<script>alert(1)</script>")
    html = r.get_data(as_text=True)
    assert "<script>alert(1)</script>" not in html


@pytest.mark.parametrize(
    "path",
    [
        "/static/css/auth.css",
        "/static/js/auth-theme.js",
        "/static/fonts/heebo-hebrew-wght-normal.woff2",
        "/static/fonts/heebo-latin-wght-normal.woff2",
        "/static/favicon.svg",
    ],
)
def test_page_assets_exist(c, path):
    r = c.get(path)
    assert r.status_code == 200
    r.close()


def test_auth_css_defines_all_three_themes():
    css = (ROOT / "static/css/auth.css").read_text(encoding="utf-8")
    for theme in ("light", "soft", "dark"):
        assert f'[data-theme="{theme}"]' in css


def _theme_block(css: str, selector: str) -> dict[str, str]:
    import re
    start = css.index(selector)
    body = css[css.index("{", start) + 1 : css.index("}", start)]
    return dict(re.findall(r"(--[\w-]+):\s*([^;]+);", body))


# auth.css tokens that are 1:1 copies of the app theme tokens (the brand-* ones are derived, so not compared)
_SHARED = ["--bg-base", "--bg-surface", "--bg-sunken", "--bg-hover", "--border", "--border-strong", "--text", "--text-muted",
           "--text-heading", "--text-on-accent", "--accent", "--accent-hover", "--focus-ring", "--danger", "--danger-tint",
           "--danger-border", "--radius-md", "--radius-xl"]


@pytest.mark.parametrize("theme", ["light", "soft", "dark"])
def test_auth_css_tokens_match_app_theme(theme):
    """Drift guard: the token subset in auth.css must equal the React app's theme file."""
    auth = _theme_block((ROOT / "static/css/auth.css").read_text(encoding="utf-8"), f'[data-theme="{theme}"]')
    app = _theme_block((ROOT / f"frontend/src/styles/tokens/themes/{theme}.css").read_text(encoding="utf-8"), f'[data-theme="{theme}"]')
    for name in _SHARED:
        assert auth.get(name) == app.get(name), f"{theme} {name}: auth.css {auth.get(name)} != app {app.get(name)}"

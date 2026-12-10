"""Real-browser check of the sign-in and access-denied pages (UI upgrade Phase 9, part 1).

Runs the auth blueprint on a private Flask app (no DB, no network, the app's real CSP header) in a thread on port 8765,
then drives Edge (Playwright, channel msedge) over: login + every error reason x the three themes (+ auto, legacy ids,
nothing saved). Checks: theme applied from localStorage, RTL, Heebo loaded, no console/CSP errors, no horizontal
overflow at 360/1280 px, WCAG AA contrast of title/body/button text, the primary link targets. Screenshots go to
.plan/ui-upgrade/phase9/ (untracked).

    python frontend/scripts/check-phase9-auth.py
"""
from __future__ import annotations

import os
import sys
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
os.environ["GOOGLE_CLIENT_ID"] = "check-client"
os.environ.pop("AUTH_DISABLED", None)  # these pages exist only with sign-in on

from authlib.integrations.flask_client import OAuth  # noqa: E402
from flask import Flask  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402
from werkzeug.serving import make_server  # noqa: E402

import backend.routes.auth as auth_routes  # noqa: E402
from backend.database import db  # noqa: E402

PORT = 8765
BASE = f"http://127.0.0.1:{PORT}"
SHOTS = ROOT / ".plan" / "ui-upgrade" / "phase9"

# Same policy as app.py _CSP (kept literal so this script never imports app.py, which touches the DB).
CSP = (
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; "
    "img-src 'self' data: blob:; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'self'"
)


def build_app() -> Flask:
    app = Flask(__name__, root_path=str(ROOT), template_folder=str(ROOT / "templates"),
                static_folder=str(ROOT / "static"), static_url_path="/static")
    app.config.update(SECRET_KEY="check", SQLALCHEMY_DATABASE_URI="sqlite:///:memory:", SQLALCHEMY_TRACK_MODIFICATIONS=False)
    db.init_app(app)
    with app.app_context():
        import backend.models  # noqa: F401
        db.create_all()
    oauth = OAuth(app)
    oauth.register(name="google", client_id="check-client", client_secret="x",
                   authorize_url="https://accounts.google.com/o/oauth2/v2/auth",
                   access_token_url="https://oauth2.googleapis.com/token")
    auth_routes.oauth = oauth
    app.register_blueprint(auth_routes.auth_bp)

    @app.after_request
    def csp(resp):
        resp.headers["Content-Security-Policy"] = CSP
        return resp

    return app


CONTRAST_JS = """
(sel) => {
  const el = document.querySelector(sel); if (!el) return null;
  const parse = (c) => c.match(/[\\d.]+/g).map(Number);
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  let bgEl = el, bg = null;
  while (bgEl) { const c = getComputedStyle(bgEl).backgroundColor; const p = parse(c); if (p.length < 4 || p[3] > 0) { bg = p; break; } bgEl = bgEl.parentElement; }
  if (!bg) bg = [255, 255, 255];
  const fg = parse(getComputedStyle(el).color);
  const a = lum(fg), b = lum(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
"""

PAGES = {
    "login": ("/auth/login", ["h1", ".auth-lead", ".auth-field label", ".auth-btn--primary", ".auth-btn--secondary", ".auth-note span", ".auth-footer"]),
    "login-error": ("/auth/login?error=invalid", ["h1", ".auth-message"]),
    "denied-unauthorized": ("/auth/error?reason=unauthorized", ["h1", ".auth-lead", ".auth-message", ".auth-btn--primary", ".auth-btn--secondary", ".auth-footer"]),
    "denied-forbidden": ("/auth/error?reason=forbidden", ["h1", ".auth-lead", ".auth-btn--primary", ".auth-footer"]),
    "denied-domain": ("/auth/error?reason=domain", ["h1", ".auth-message"]),
}
THEMES = {"light": "light", "soft": "soft", "dark": "dark", "command": "dark", "calm": "soft", None: "light"}


def main() -> int:
    server = make_server("127.0.0.1", PORT, build_app(), threaded=True)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    SHOTS.mkdir(parents=True, exist_ok=True)
    failures: list[str] = []
    checks = 0

    def check(cond: bool, label: str) -> None:
        nonlocal checks
        checks += 1
        if not cond:
            failures.append(label)

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(channel="msedge")
            for stored, expected in THEMES.items():
                for width in (1280, 360):
                    ctx = browser.new_context(viewport={"width": width, "height": 860})
                    if stored:
                        ctx.add_init_script(f"localStorage.setItem('cspm2_theme', '{stored}')")
                    page = ctx.new_page()
                    errors: list[str] = []
                    # The error pages are served with HTTP 403 on purpose; Edge logs that for the document itself, so
                    # console "Failed to load resource" is ignored and sub-resource failures are checked via responses.
                    page.on("console", lambda m: errors.append(m.text) if m.type == "error" and not m.text.startswith("Failed to load resource") else None)
                    page.on("response", lambda r: errors.append(f"{r.status} {r.url}") if r.status >= 400 and r.request.resource_type != "document" else None)
                    page.on("requestfailed", lambda r: errors.append(f"failed {r.url}"))
                    page.on("pageerror", lambda e: errors.append(str(e)))
                    for name, (path, sels) in PAGES.items():
                        tag = f"{name}/{stored}/{width}"
                        page.goto(BASE + path)
                        page.wait_for_load_state("networkidle")
                        page.evaluate("document.fonts.ready")
                        check(page.get_attribute("html", "data-theme") == expected, f"{tag}: theme {expected}")
                        check(page.evaluate("getComputedStyle(document.body).direction") == "rtl", f"{tag}: rtl")
                        check(page.evaluate("document.fonts.check('16px Heebo', 'שלום')"), f"{tag}: Heebo loaded")
                        check(page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), f"{tag}: no h-overflow")
                        for sel in sels:
                            ratio = page.evaluate(CONTRAST_JS, sel)
                            check(ratio is not None and ratio >= 4.5, f"{tag}: contrast {sel} = {ratio}")
                        if stored in ("light", "soft", "dark"):
                            page.screenshot(path=str(SHOTS / f"{name}-{stored}-{width}.png"), full_page=True)
                    check(not errors, f"{stored}/{width}: console errors {errors}")
                    ctx.close()

            # Link targets
            ctx = browser.new_context()
            page = ctx.new_page()
            page.goto(BASE + "/auth/login")
            check(page.get_attribute(".auth-btn--secondary", "href") == "/auth/google", "login: Google button -> /auth/google")
            check(page.get_attribute("form.auth-form", "action") == "/auth/password-login", "login: form posts to /auth/password-login")
            page.goto(BASE + "/auth/error?reason=forbidden")
            check(page.get_attribute(".auth-btn--primary", "href") == "/", "forbidden: button -> /")
            # keyboard: the email field has focus on load; Tab order email -> password -> sign-in button (visible ring)
            page.goto(BASE + "/auth/login")
            check(page.evaluate("document.activeElement.id") == "email", "login: email field focused on load")
            page.keyboard.press("Tab")
            check(page.evaluate("document.activeElement.id") == "password", "login: Tab -> password")
            page.keyboard.press("Tab")
            focused = page.evaluate("document.activeElement.className")
            check("auth-btn--primary" in focused, f"login: Tab -> sign-in button ({focused})")
            check(page.evaluate("getComputedStyle(document.activeElement).outlineStyle") == "solid", "login: focus outline visible")
            ctx.close()
            browser.close()
    finally:
        server.shutdown()

    print(f"{checks - len(failures)}/{checks} checks passed")
    for f in failures:
        print("FAIL", f)
    print(f"screenshots: {SHOTS}")
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())

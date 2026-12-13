"""
CSPM Report Builder – Flask backend for cloud deployment.

Endpoints:
  GET  /                     → serves the builder UI
  POST /api/render-pdf       → accepts JSON state, returns PDF
  POST /api/upload-state     → upload a JSON state file, returns its id
  GET  /api/download-state/<id> → download a previously uploaded state
  GET  /api/list-states      → list available state files
  GET  /api/download-output/<filename> → download any file from output/
  GET  /api/list-outputs     → list files in output/
"""

from __future__ import annotations

import hmac
import logging
import os
import secrets
import threading
import time
from collections import defaultdict
from datetime import timedelta
from pathlib import Path
from typing import Dict
from urllib.parse import urlsplit

from dotenv import load_dotenv
from flask import (
    Flask,
    Response,
    jsonify,
    redirect,
    request,
    send_file,
    send_from_directory,
    session,
)

from backend.database import db
from backend.logging_config import configure_logging

# Load environment variables from .env file
load_dotenv()

_debug = os.environ.get("FLASK_DEBUG", "0") == "1"
configure_logging(debug=_debug)
_log = logging.getLogger(__name__)

# Import blueprints
from backend.routes.wiz import wiz_bp
from backend.routes.ai import ai_bp, GEMINI_MODELS, GEMINI_DEFAULT_MODEL
from backend.routes.reports import reports_bp
from backend.routes.files import files_bp
from backend.routes.products import products_bp
from backend.routes.auth import auth_bp
from backend.routes.pipeline import pipeline_bp
from backend.routes.admin import admin_bp

app = Flask(
    __name__,
    static_folder="static",
    static_url_path="/static",
    template_folder="templates",
)

# ---------------------------------------------------------------------------
# Secret key — required for signed sessions (OAuth mode)
# ---------------------------------------------------------------------------

_SECRET_PLACEHOLDERS = {"your-generated-secret-key", "change-me", "changeme", "dev", "secret"}
_MIN_SECRET_LENGTH = 32


def _check_production_secret(secret: str) -> None:
    """Production (DATABASE_URL, Cloud Run or gunicorn: auth_service.production_mode_reason) refuses to start with a missing,
    short or placeholder SECRET_KEY: a guessable key lets anybody forge a signed session cookie (and so any role)."""
    if not secret:
        raise RuntimeError("Production start-up blocked: SECRET_KEY is not set. Set it to a random value of at least "
                           f"{_MIN_SECRET_LENGTH} characters (e.g. python -c \"import secrets; print(secrets.token_hex(32))\").")
    if len(secret) < _MIN_SECRET_LENGTH or secret.strip().lower() in _SECRET_PLACEHOLDERS:
        raise RuntimeError("Production start-up blocked: SECRET_KEY is too short or a known placeholder. Use a random value "
                           f"of at least {_MIN_SECRET_LENGTH} characters.")


_secret_key = os.environ.get("SECRET_KEY", "")
from backend.services.auth_service import production_mode_reason as _production_mode_reason
if _production_mode_reason():
    _check_production_secret(_secret_key)
elif not _secret_key:
    _secret_key = secrets.token_hex(32)
    _log.warning("SECRET_KEY not set — sessions will be invalidated on restart. Set SECRET_KEY in production.")
app.config["SECRET_KEY"] = _secret_key

# Behind a reverse proxy (TRUSTED_PROXY=<hops>): real client IP + scheme from the proxy's X-Forwarded-* entries (ProxyFix).
from backend.services.client_ip import install_proxy_fix
from backend.services.retention import cleanup_days
install_proxy_fix(app)
app.config["SESSION_COOKIE_HTTPONLY"] = True
# SameSite=Strict breaks OAuth (state cookie not sent on cross-site callback redirect).
# Use Lax when OAuth is enabled; Strict otherwise (APP_TOKEN-only mode).
app.config["SESSION_COOKIE_SAMESITE"] = "Lax" if os.environ.get("GOOGLE_CLIENT_ID") else "Strict"
# Explicit env var to control the Secure flag — defaults to True when DATABASE_URL is set.
# Set SECURE_COOKIES=0 to disable on HTTP-only staging environments.
_secure_cookies = os.environ.get("SECURE_COOKIES")
if _secure_cookies is not None:
    app.config["SESSION_COOKIE_SECURE"] = _secure_cookies not in ("0", "false", "no")
else:
    app.config["SESSION_COOKIE_SECURE"] = bool(os.environ.get("DATABASE_URL"))
# Limit session lifetime so role changes take effect within a reasonable window.
# session.permanent = True is set in auth.py; this caps the lifetime to 8 hours.
app.config["PERMANENT_SESSION_LIFETIME"] = timedelta(hours=8)

BASE_DIR = Path(__file__).resolve().parent
UPLOAD_DIR = BASE_DIR / "uploads"
OUTPUT_DIR = BASE_DIR / "output"
STATES_DIR = UPLOAD_DIR / "states"

for d in (UPLOAD_DIR, OUTPUT_DIR, STATES_DIR):
    d.mkdir(parents=True, exist_ok=True)

# ---------------------------------------------------------------------------
# Database configuration
# ---------------------------------------------------------------------------

_database_url = os.environ.get("DATABASE_URL", "")
if not _database_url:
    _db_path = BASE_DIR / "instance" / "app.db"
    _db_path.parent.mkdir(parents=True, exist_ok=True)
    _database_url = f"sqlite:///{_db_path}"

app.config["SQLALCHEMY_DATABASE_URI"] = _database_url
app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False

# SQLite: enable WAL mode and a 30-second busy timeout so background threads
# don't immediately deadlock concurrent Flask requests.
if not os.environ.get("DATABASE_URL"):
    import sqlite3 as _sqlite3
    from sqlalchemy import event as _sa_event
    from sqlalchemy.engine import Engine as _Engine

    app.config["SQLALCHEMY_ENGINE_OPTIONS"] = {
        "connect_args": {"check_same_thread": False, "timeout": 30},
    }

    @_sa_event.listens_for(_Engine, "connect")
    def _set_sqlite_wal(dbapi_conn, _record):
        if isinstance(dbapi_conn, _sqlite3.Connection):
            dbapi_conn.execute("PRAGMA journal_mode=WAL")
            dbapi_conn.execute("PRAGMA synchronous=NORMAL")
            dbapi_conn.execute("PRAGMA busy_timeout=30000")

db.init_app(app)

# Auto-create tables only in dev (SQLite). Production uses managed migrations.
if not os.environ.get("DATABASE_URL"):
    with app.app_context():
        import backend.models  # noqa: F401 — registers models with SQLAlchemy
        # create_all also creates any missing table (e.g. BL-16 audit_events) with its indexes.
        db.create_all()
        # Backfill columns added after initial schema creation (existing SQLite DBs).
        from sqlalchemy import text as _text
        with db.engine.connect() as _c:
            # Local password sign-in: a consistent backup before the users columns are added the first time.
            try:
                _user_cols = {r[1] for r in _c.execute(_text("PRAGMA table_info(users)"))}
                if _user_cols and "password_hash" not in _user_cols and _db_path.exists():
                    from backend.services.sqlite_schema import backup_sqlite_file as _backup
                    _dest = _backup(str(_db_path), str(BASE_DIR / "instance" / "backups"), "pre-passwords")
                    _log.warning("Adding password columns to users: backup written to %s", _dest)
            except Exception as _exc:
                _log.warning("Pre-password backup skipped: %s", _exc)
            for _stmt in [
                "ALTER TABLE products ADD COLUMN scan_frequency VARCHAR(20) NOT NULL DEFAULT 'quarterly'",
                "ALTER TABLE findings ADD COLUMN exception_kind VARCHAR(20)",
                "ALTER TABLE product_memory_entries ADD COLUMN rule_key VARCHAR(300)",
                "ALTER TABLE audit_events ADD COLUMN source_ip VARCHAR(64)",
                "ALTER TABLE audit_events ADD COLUMN user_agent VARCHAR(300)",
                # Local password sign-in (2026-12-10): nullable / defaulted columns, no table rebuild.
                "ALTER TABLE users ADD COLUMN password_hash VARCHAR(255)",
                "ALTER TABLE users ADD COLUMN must_change_password BOOLEAN NOT NULL DEFAULT 0",
                "ALTER TABLE users ADD COLUMN failed_logins INTEGER NOT NULL DEFAULT 0",
                "ALTER TABLE users ADD COLUMN locked_until DATETIME",
                "CREATE INDEX IF NOT EXISTS ix_memory_product_rule_key ON product_memory_entries (product_id, rule_key)",
                "CREATE INDEX IF NOT EXISTS ix_report_snapshots_status ON report_snapshots (status)",
                "CREATE INDEX IF NOT EXISTS ix_report_snapshots_published_at ON report_snapshots (published_at)",
                (
                    "CREATE TABLE IF NOT EXISTS exclude_rules ("
                    "id INTEGER PRIMARY KEY AUTOINCREMENT, "
                    "field VARCHAR(20) NOT NULL, "
                    "operator VARCHAR(20) NOT NULL, "
                    "pattern VARCHAR(500) NOT NULL, "
                    "active BOOLEAN NOT NULL DEFAULT 1, "
                    "created_at DATETIME"
                    ")"
                ),
            ]:
                try:
                    _c.execute(_text(_stmt))
                    _c.commit()
                except Exception as _exc:
                    if "duplicate column" not in str(_exc).lower() and "already exists" not in str(_exc).lower():
                        _log.warning("DB migration step skipped unexpectedly: %s", _exc)
            # BL-23: widen ck_memory_source (SQLite keeps CHECKs in the table definition).
            try:
                from backend.services.sqlite_schema import set_memory_source_check as _widen
                if _widen(_c, allow_acknowledged=True):
                    _log.info("Rebuilt product_memory_entries to allow source 'acknowledged'")
                _c.commit()
            except Exception as _exc:
                _c.rollback()
                _log.warning("ck_memory_source widening skipped: %s", _exc)
            # Item h (2026-12-07): versions are numbered per (product, environment). report_snapshots gets the `environment`
            # column and the unique key (product_id, environment, version); SQLite needs a table rebuild, so a consistent backup file
            # (instance/backups/pre-environment-<stamp>.db) is written first. A no-op once migrated.
            try:
                from backend.services.sqlite_schema import add_snapshot_environment as _add_env
                if _add_env(_c, db_path=str(_db_path), backup_dir=str(BASE_DIR / "instance" / "backups")):
                    _log.warning("Rebuilt report_snapshots for per-environment versions (existing versions keep environment '')")
                _c.commit()
            except Exception as _exc:
                _c.rollback()
                _log.error("report_snapshots environment migration FAILED, per-environment versions are unavailable until fixed: %s", _exc)

# On every startup, mark any snapshot whose _scan_status is "fetching" as "error".
# Background scan threads don't survive process restarts, so any "fetching" record
# remaining at startup is orphaned and will never self-complete.
with app.app_context():
    import backend.models as _m  # noqa: F401 — needed to register ORM models
    try:
        from backend.database import db as _db
        _orphaned = _m.ReportSnapshot.query.all()
        _changed = 0
        for _snap in _orphaned:
            _d = _snap.snapshot_data or {}
            if _d.get("_scan_status") == "fetching":
                _d["_scan_status"] = "error"
                _d["_scan_error"] = "Process restarted while scan was in progress."
                _snap.snapshot_data = dict(_d)
                _changed += 1
        if _changed:
            _db.session.commit()
            _log.warning("Marked %d orphaned scan(s) as error on startup.", _changed)
    except Exception as _exc:
        _log.warning("Startup scan-orphan cleanup failed (non-fatal): %s", _exc)

# Seed built-in exclude rule for [GovIL] findings if not already present.
with app.app_context():
    try:
        from backend.models import ExcludeRule as _ER
        from backend.database import db as _seed_db
        if not _ER.query.filter_by(pattern='[govil]').first():
            _seed_db.session.add(_ER(field='title', operator='contains', pattern='[govil]', active=True))
            _seed_db.session.commit()
    except Exception as _exc:
        _log.warning("GovIL rule seed failed (non-fatal): %s", _exc)

# ---------------------------------------------------------------------------
# Google OAuth (optional — enabled when GOOGLE_CLIENT_ID is set)
# ---------------------------------------------------------------------------

_google_client_id = os.environ.get("GOOGLE_CLIENT_ID", "")
if _google_client_id:
    from backend.oauth import oauth
    oauth.init_app(app)
    oauth.register(
        name="google",
        client_id=_google_client_id,
        client_secret=os.environ.get("GOOGLE_CLIENT_SECRET", ""),
        server_metadata_url="https://accounts.google.com/.well-known/openid-configuration",
        client_kwargs={"scope": "openid email profile"},
    )
    if not os.environ.get("GOOGLE_CLIENT_SECRET"):
        _log.critical("GOOGLE_CLIENT_ID is set but GOOGLE_CLIENT_SECRET is empty — OAuth login will fail.")
    _log.info("Google OAuth enabled (domain=%s)", os.environ.get("ALLOWED_DOMAIN", "any"))
else:
    _log.info("Google sign-in disabled (no GOOGLE_CLIENT_ID): local password sign-in only")

# Sign-in is always required (local password and/or Google). AUTH_DISABLED=1 restores the old open mode for the
# test suite and local check scripts only, and is refused in production (DATABASE_URL set).
from backend.services.auth_service import auth_disabled_refusal as _auth_disabled_refusal
from backend.services.auth_service import auth_enabled as _auth_enabled
if not _auth_enabled():
    _refusal = _auth_disabled_refusal()
    if _refusal:
        raise RuntimeError(
            f"Production start-up blocked: AUTH_DISABLED is set ({_refusal}). It turns sign-in off and is for tests / local scripts only."
        )
    _log.warning("AUTH_DISABLED is set: sign-in is OFF and every user is treated as admin (tests / local scripts only)")

# Initialize files blueprint with directory paths
from backend.routes import files
files.init_directories(BASE_DIR, STATES_DIR, OUTPUT_DIR)

# Register blueprints
app.register_blueprint(wiz_bp)
app.register_blueprint(ai_bp)
app.register_blueprint(reports_bp)
app.register_blueprint(files_bp)
app.register_blueprint(products_bp)
app.register_blueprint(auth_bp)
app.register_blueprint(pipeline_bp)
app.register_blueprint(admin_bp)

MAX_CONTENT_LENGTH = 50 * 1024 * 1024  # 50 MB
app.config["MAX_CONTENT_LENGTH"] = MAX_CONTENT_LENGTH

# ---------------------------------------------------------------------------
# Optional token-based auth (set APP_TOKEN env var to enable)
# ---------------------------------------------------------------------------

APP_TOKEN = os.environ.get("APP_TOKEN", "")

# ---------------------------------------------------------------------------
# Simple in-memory rate limiter
# ---------------------------------------------------------------------------

RATE_LIMIT_WINDOW = int(os.environ.get("RATE_LIMIT_WINDOW", "60"))  # seconds
RATE_LIMIT_MAX = int(os.environ.get("RATE_LIMIT_MAX", "30"))  # requests per window

_rate_store: Dict[str, list] = defaultdict(list)
_rate_store_lock = threading.Lock()


def _get_client_key() -> str:
    # Only trusts X-Forwarded-For when TRUSTED_PROXY is set (see services/client_ip.py).
    from backend.services.client_ip import get_client_ip
    return get_client_ip() or "unknown"


def check_rate_limit() -> bool:
    """Return True if request is within rate limit."""
    if RATE_LIMIT_MAX <= 0:
        return True
    key = _get_client_key()
    now = time.time()
    with _rate_store_lock:
        # Prune old entries
        _rate_store[key] = [t for t in _rate_store[key] if t > now - RATE_LIMIT_WINDOW]
        if len(_rate_store[key]) >= RATE_LIMIT_MAX:
            return False
        _rate_store[key].append(now)
        # Periodic cleanup: remove stale keys to prevent memory growth
        if len(_rate_store) > 1000:
            stale = [k for k, v in _rate_store.items() if not v or v[-1] < now - RATE_LIMIT_WINDOW * 2]
            for k in stale:
                del _rate_store[k]
    return True


def check_auth() -> bool:
    """Return True if the APP_TOKEN bearer is valid (no token set = open access).

    Only the `Authorization: Bearer` header is accepted. The old `?token=` query parameter was removed: a token in a URL
    ends up in access logs, browser history and Referer headers.
    """
    if not APP_TOKEN:
        return True
    header = request.headers.get("Authorization", "")
    if header.startswith("Bearer "):
        return hmac.compare_digest(header[7:].encode(), APP_TOKEN.encode())
    return False


_OPEN_PREFIXES = ("/auth/", "/static/", "/assets/")
_OPEN_PATHS = {"/api/health", "/api/me"}

# The APP_TOKEN bearer may never reach user management or the admin API (it is capped at editor in require_role too).
_BEARER_FORBIDDEN_EXACT = {"/api/users", "/api/admin"}
_BEARER_FORBIDDEN_PREFIXES = ("/api/users/", "/api/admin/")

# Failed bearer attempts: BEARER_FAIL_MAX per minute per client address, then 429 (even for the right token).
BEARER_FAIL_MAX = 10
from backend.services.password_service import SlidingWindow as _SlidingWindow
_bearer_failures = _SlidingWindow(60)


def _has_bearer_header() -> bool:
    return request.headers.get("Authorization", "").startswith("Bearer ")


def _bearer_gate():
    """None when the bearer is valid; else a 429 (too many failures from this address) or 401 response.
    A failed attempt is counted BEFORE the 401 is returned."""
    key = _get_client_key()
    if _bearer_failures.count(key) >= BEARER_FAIL_MAX:
        _log.warning("Too many failed APP_TOKEN attempts from %s", key)
        return jsonify({"error": "Too many failed attempts"}), 429
    if check_auth():
        return None
    _bearer_failures.add(key)
    if request.path.startswith("/api/"):
        return jsonify({"error": "Unauthorized"}), 401
    return Response("Unauthorized", 401, {"WWW-Authenticate": "Bearer"})


def _origin_matches_host(origin: str) -> bool:
    """Same-origin test for the Origin header against this request's own scheme and host.

    Host and port must match exactly. An https page whose request arrives as http (TLS ended at a proxy that is not
    declared with TRUSTED_PROXY) is accepted; an http origin against an https request is not.
    """
    try:
        o, h = urlsplit(origin), urlsplit(request.host_url)
    except ValueError:
        return False
    if not o.scheme or not o.netloc or o.netloc.lower() != h.netloc.lower():
        return False
    return o.scheme == h.scheme or (o.scheme == "https" and h.scheme == "http")


@app.before_request
def csrf_guard():
    """Cross-site request forgery guard for the session-cookie API and the sign-in forms.

    State-changing requests (POST/PUT/PATCH/DELETE) on /api/* and /auth/* are refused when the browser says they are
    cross-site (Sec-Fetch-Site) or when their Origin is not this site. Requests carrying neither header (curl, scripts,
    the test client) pass; the sign-in forms additionally carry their own CSRF token.
    """
    if request.method not in ("POST", "PUT", "PATCH", "DELETE"):
        return None
    if not (request.path.startswith("/api/") or request.path.startswith("/auth/")):
        return None
    if request.headers.get("Sec-Fetch-Site", "").strip().lower() == "cross-site":
        return jsonify({"error": "Cross-site request refused"}), 403
    origin = request.headers.get("Origin")
    if origin is not None and not _origin_matches_host(origin.strip()):
        return jsonify({"error": "Cross-site request refused"}), 403
    return None


@app.before_request
def enforce_auth():
    """Authentication gate and rate limiter."""
    from backend.services.auth_service import session_expired

    path = request.path

    # Always open paths
    if path in _OPEN_PATHS or any(path.startswith(p) for p in _OPEN_PREFIXES):
        return None

    if _auth_enabled():
        # Sign-in mode: accept a session or the APP_TOKEN bearer (bearer only if a token is configured)
        if session.get("user_email") and not session_expired():
            pass  # session OK (a session older than 12 h is cleared by session_expired and falls through to 401)
        elif APP_TOKEN and _has_bearer_header():
            denied = _bearer_gate()  # CI/scripts only
            if denied is not None:
                return denied
            if path in _BEARER_FORBIDDEN_EXACT or path.startswith(_BEARER_FORBIDDEN_PREFIXES):
                return jsonify({"error": "Forbidden"}), 403
        else:
            # Not authenticated
            if path.startswith("/api/"):
                return jsonify({"error": "Unauthorized"}), 401
            return redirect("/auth/login")
    else:
        # AUTH_DISABLED (tests / local scripts): classic APP_TOKEN gate
        if APP_TOKEN:
            if _has_bearer_header():
                denied = _bearer_gate()
                if denied is not None:
                    return denied
            else:
                return Response("Unauthorized", 401, {"WWW-Authenticate": "Bearer"})

    # Rate limiting on mutating endpoints only
    if request.method in ("POST", "PUT", "DELETE", "PATCH"):
        if not check_rate_limit():
            return jsonify({"error": "Rate limit exceeded"}), 429


_CSP = (
    "default-src 'self'; "
    "script-src 'self'; "
    # unsafe-inline required: the app sets inline style attributes throughout index.html
    "style-src 'self' 'unsafe-inline'; "
    "font-src 'self'; "
    # data: for base64 evidence images; blob: for PDF/export download object URLs
    "img-src 'self' data: blob:; "
    "connect-src 'self'; "
    "frame-src 'none'; "
    "object-src 'none'; "
    "base-uri 'self'; "
    "frame-ancestors 'self'; "
    # the sign-in forms post to this origin; the Google redirect is a plain navigation (a link + 302), not a form
    "form-action 'self'"
)


@app.after_request
def set_security_headers(response):
    """Add security headers to all responses."""
    response.headers["Content-Security-Policy"] = _CSP
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "SAMEORIGIN"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    response.headers["Cross-Origin-Opener-Policy"] = "same-origin"
    if request.is_secure:
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
    # Cache control: API answers and the sign-in pages (forms with tokens) must never be stored
    if request.path.startswith("/api/") or request.path.startswith("/auth/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.after_request
def log_request(response):
    """Emit one structured access-log line per request."""
    # Skip noisy health-check polls from container orchestration
    if request.path != "/api/health":
        _log.info(
            "%s %s %s",
            request.method,
            request.path,
            response.status_code,
            extra={"status_code": response.status_code},
        )
    return response


@app.errorhandler(Exception)
def handle_unhandled_exception(exc):
    """Log unhandled exceptions with full stack trace and return a clean 500."""
    from werkzeug.exceptions import HTTPException
    if isinstance(exc, HTTPException):
        return exc  # 4xx/5xx HTTP exceptions are expected; let Flask respond normally
    _log.error("Unhandled exception", exc_info=True)
    return jsonify({"error": "Internal server error"}), 500




# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

@app.route("/")
def index():
    """Entry point: the React UI at /app/ is THE UI (UI upgrade phase 8), so / redirects there.

    A tree without a frontend build answers with a clear JSON error instead of redirecting into a 404.
    """
    if (FRONTEND_DIST / "index.html").is_file():
        return redirect("/app/")
    return jsonify({"error": "The UI is not built (run `npm ci && npm run build` in frontend/)"}), 503


@app.route("/assets/<path:filename>")
def serve_assets(filename: str):
    """Serve report assets (CSS used by generated reports)."""
    return send_from_directory(BASE_DIR / "assets", filename)


# ---------------------------------------------------------------------------
# The UI (React, built from frontend/), served at /app/
# ---------------------------------------------------------------------------

FRONTEND_DIST = BASE_DIR / "frontend" / "dist"


@app.route("/app", defaults={"path": ""})
@app.route("/app/", defaults={"path": ""})
@app.route("/app/<path:path>")
def serve_spa(path: str):
    """Serve the built React app.

    A real file of the build is served as is (send_from_directory refuses path traversal); an unknown address WITHOUT a file
    extension is a client-side route and gets index.html; an unknown file (a stale hashed asset) is a plain 404, never HTML.
    """
    index_file = FRONTEND_DIST / "index.html"
    if not index_file.is_file():
        return jsonify({"error": "The new UI is not built (run `npm ci && npm run build` in frontend/)"}), 404
    if path:
        if (FRONTEND_DIST / path).is_file():
            resp = send_from_directory(FRONTEND_DIST, path)
            if path.startswith("assets/"):
                resp.headers["Cache-Control"] = "public, max-age=31536000, immutable"
            elif path == "index.html":
                resp.headers["Cache-Control"] = "no-store"
            else:
                resp.headers["Cache-Control"] = "no-cache"
            return resp
        if "." in path.rsplit("/", 1)[-1]:
            return Response("Not found", 404)
    resp = send_file(index_file)
    resp.headers["Cache-Control"] = "no-store"  # the SPA shell is never stored (hashed /app/assets/* stay cacheable)
    return resp




@app.route("/api/health")
def api_health():
    """Health check and capability flags for the frontend."""
    ai_key = os.environ.get("GEMINI_API_KEY", "")
    wiz_enabled = bool(os.environ.get("WIZI_CLIENT_ID") and os.environ.get("WIZI_CLIENT_SECRET"))
    result = {
        "status": "ok",
        "ai_enabled": bool(ai_key),
        "wizi_enabled": wiz_enabled,
        # BL-66: the retention cleanup_old_files() really applies at startup (0 = cleanup disabled, files are kept)
        "output_retention_days": max(CLEANUP_DAYS, 0),
    }
    if ai_key:
        result["ai_models"] = GEMINI_MODELS
        result["ai_default_model"] = GEMINI_DEFAULT_MODEL
    return jsonify(result)



# ---------------------------------------------------------------------------
# Auto-cleanup: remove output files older than N days
# ---------------------------------------------------------------------------

CLEANUP_DAYS = cleanup_days()  # same reader as the per-render PDF retention (routes/reports.py)


def cleanup_old_files():
    """Delete output files older than CLEANUP_DAYS."""
    import time

    if CLEANUP_DAYS <= 0:
        return 0
    cutoff = time.time() - (CLEANUP_DAYS * 86400)
    removed = 0
    for f in OUTPUT_DIR.iterdir():
        if f.is_file() and f.stat().st_mtime < cutoff:
            f.unlink(missing_ok=True)
            removed += 1
    return removed


# Run cleanup on startup
try:
    _cleaned = cleanup_old_files()
    if _cleaned:
        _log.info("Startup cleanup: removed %d old output file(s)", _cleaned)
except Exception:
    _log.warning("Startup cleanup failed", exc_info=True)


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8080))
    # AUTH_DISABLED (tests / local check scripts) = no sign-in: never reachable from the network, only this machine.
    _host = "127.0.0.1" if not _auth_enabled() else "0.0.0.0"
    app.run(host=_host, port=port, debug=os.environ.get("FLASK_DEBUG", "0") == "1")

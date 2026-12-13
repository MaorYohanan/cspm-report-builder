"""Authentication helpers and role-checking decorator.

Sign-in is always required (local password and/or Google). The only exception is AUTH_DISABLED=1, the old open mode,
meant for the test suite and local check scripts; app.py refuses it in production (DATABASE_URL set). With it, all
require_role decorators are no-ops and the classic APP_TOKEN gate applies.
"""
from __future__ import annotations

import hmac
import logging
import os
import sys
import time
from datetime import UTC, datetime
from functools import wraps

from flask import jsonify, redirect, request, session, url_for
from sqlalchemy.exc import IntegrityError

from backend.database import db
from backend.models import User

_log = logging.getLogger(__name__)

# Role hierarchy: higher index = more permissive
_ROLE_ORDER: dict[str, int] = {"viewer": 0, "editor": 1, "admin": 2}

# The APP_TOKEN bearer (scripts / CI) is a shared, never-expiring secret: it can never act as admin.
BEARER_MAX_ROLE = "editor"
# A signed-in session ends this long after sign-in, however active it is (the cookie itself is refreshed on every request).
SESSION_MAX_AGE_SECONDS = 12 * 3600

# Cached at module load — these are static env config, not request-time values.
_AUTH_ENABLED: bool = os.environ.get("AUTH_DISABLED", "").strip().lower() not in ("1", "true", "yes")
_APP_TOKEN: str = os.environ.get("APP_TOKEN", "")


def auth_enabled() -> bool:
    """True unless AUTH_DISABLED=1 (tests / local check scripts only)."""
    return _AUTH_ENABLED


def production_mode_reason() -> str | None:
    """Why this process counts as a production run, or None (tests / local scripts / a dev run).

    Production = a production database is configured (DATABASE_URL), Cloud Run (K_SERVICE) or gunicorn. One detection
    shared by the AUTH_DISABLED refusal and the strong-SECRET_KEY start-up check (app.py).
    """
    if os.environ.get("DATABASE_URL"):
        return "DATABASE_URL is set (production)"
    if os.environ.get("K_SERVICE"):
        return "K_SERVICE is set (Cloud Run)"
    if "gunicorn" in os.environ.get("SERVER_SOFTWARE", "").lower() or "gunicorn" in (sys.argv[0] if sys.argv else "").lower():
        return "running under gunicorn"
    return None


def auth_disabled_refusal() -> str | None:
    """Why AUTH_DISABLED=1 must be refused in this process, or None when it is allowed (same detection as production_mode_reason)."""
    return production_mode_reason()


def google_enabled() -> bool:
    """Google sign-in is offered when GOOGLE_CLIENT_ID is set (read at call time)."""
    return bool(os.environ.get("GOOGLE_CLIENT_ID"))


def get_or_create_user(email: str) -> User | None:
    """Return the DB User for *email*, creating the first Admin if the bootstrap rule applies.

    Bootstrap rules (checked only when the user does NOT already exist):
    - The Users table is empty AND INITIAL_ADMIN_EMAIL is set AND equals this email (case-insensitive) -> Admin.
      Without INITIAL_ADMIN_EMAIL nobody becomes admin through Google sign-in: anyone with an account in the allowed
      domain could otherwise claim the first-admin slot of a fresh database. The first admin is then created with
      scripts/set_password.py.
    - Otherwise the email must already be in the DB (added by an admin). No auto-promotion. Return None to reject.
    """
    user = db.session.execute(
        db.select(User).where(User.email == email)
    ).scalar_one_or_none()
    if user:
        return user

    count = db.session.execute(
        db.select(db.func.count()).select_from(User)
    ).scalar()

    if count == 0:
        initial_admin = os.environ.get("INITIAL_ADMIN_EMAIL", "").strip().lower()
        if not initial_admin or email.strip().lower() != initial_admin:
            return None
        user = User(email=email, role="admin", created_at=datetime.now(UTC))
        db.session.add(user)
        try:
            db.session.commit()
        except IntegrityError:
            # Two concurrent first-logins: the other request won the race.
            db.session.rollback()
            return db.session.execute(
                db.select(User).where(User.email == email)
            ).scalar_one_or_none()
        except Exception:
            db.session.rollback()
            raise
        return user

    return None


def bearer_matches() -> bool:
    """True when the request carries `Authorization: Bearer <APP_TOKEN>` (APP_TOKEN configured)."""
    if not _APP_TOKEN:
        return False
    header = request.headers.get("Authorization", "")
    return header.startswith("Bearer ") and hmac.compare_digest(header[7:].encode(), _APP_TOKEN.encode())


def session_expired() -> bool:
    """True (and the session is cleared) when a signed-in session is older than SESSION_MAX_AGE_SECONDS.

    `login_at` is stamped at sign-in. A session without it (it predates this check) gets stamped on first sight, so it
    is bounded too without forcing everybody to sign in again at the deploy.
    """
    if not session.get("user_email"):
        return False
    now = time.time()
    try:
        login_at = float(session.get("login_at"))
    except (TypeError, ValueError):
        session["login_at"] = int(now)
        return False
    if now - login_at > SESSION_MAX_AGE_SECONDS or login_at > now + 300:
        session.clear()
        return True
    return False


def session_epoch_ok(user: User) -> bool:
    """True when this session was issued under the user's current `session_epoch`.

    Sessions are stamped with `epoch` at sign-in. A session without the key predates server-side revocation: it is stamped
    with the current epoch on first sight (like `login_at`), so the deploy signs nobody out. Anything else that is not the
    current integer epoch (an older epoch after a logout / password change / role change / "sign out everywhere", or junk) is
    revoked; the caller clears the session.
    """
    current = int(user.session_epoch or 0)
    if "epoch" not in session:
        session["epoch"] = current
        return True
    stamped = session["epoch"]
    return isinstance(stamped, int) and not isinstance(stamped, bool) and stamped == current


def stamp_session_epoch(user: User) -> None:
    """Bind the CURRENT session to the user's present epoch (sign-in, or a self-service action that must keep this session)."""
    session["epoch"] = int(user.session_epoch or 0)


def bump_session_epoch(user: User) -> int:
    """End every session of `user`: one atomic `UPDATE ... SET session_epoch = session_epoch + 1`, committed. Returns the new epoch.

    The caller re-stamps the current session (stamp_session_epoch) when that one must stay signed in."""
    db.session.execute(db.update(User).where(User.id == user.id).values(session_epoch=User.session_epoch + 1))
    db.session.commit()
    db.session.refresh(user)
    return int(user.session_epoch or 0)


def session_user() -> User | None:
    """The DB user behind the current signed-in session when the session is still valid (known user, password fingerprint
    and epoch match), else None. Never clears the session (callers decide)."""
    email = session.get("user_email")
    if not email:
        return None
    user = db.session.execute(db.select(User).where(User.email == email)).scalar_one_or_none()
    if user is None:
        return None
    if "pwfp" in session:
        from backend.services.password_service import fingerprint
        if session["pwfp"] != fingerprint(user):
            return None
    return user if session_epoch_ok(user) else None


def session_revoked() -> bool:
    """True (and the session is cleared) when a signed-in session was ended server-side (its epoch is no longer the user's).

    Used by the app-wide before_request hook so even routes that never reach require_role refuse a revoked session. A session whose
    user is unknown is left to require_role (which clears it)."""
    email = session.get("user_email")
    if not email:
        return False
    user = db.session.execute(db.select(User).where(User.email == email)).scalar_one_or_none()
    if user is not None and not session_epoch_ok(user):
        session.clear()
        return True
    return False


def require_role(min_role: str):
    """Decorator that enforces a minimum role level on a route.

    No-op when sign-in is disabled (AUTH_DISABLED=1, tests / local scripts only).
    A valid APP_TOKEN bearer (scripts / CI) is capped at BEARER_MAX_ROLE ("editor"): admin routes answer 403 for it.
    A signed-in session older than SESSION_MAX_AGE_SECONDS is ended here (absolute lifetime, activity does not extend it).
    """
    def decorator(f):
        @wraps(f)
        def wrapped(*args, **kwargs):
            if not _AUTH_ENABLED:
                return f(*args, **kwargs)

            is_api = request.path.startswith("/api/")

            # APP_TOKEN bearer (for scripts / CI): never above BEARER_MAX_ROLE
            if bearer_matches():
                if _ROLE_ORDER.get(min_role, 0) > _ROLE_ORDER[BEARER_MAX_ROLE]:
                    _log.warning("APP_TOKEN refused on a %s route", min_role,
                                 extra={"route": request.path, "method": request.method})
                    if is_api:
                        return jsonify({"error": "Forbidden"}), 403
                    return redirect(url_for("auth.error", reason="forbidden"))
                _log.warning(
                    "APP_TOKEN used on role-gated route",
                    extra={"route": request.path, "method": request.method},
                )
                return f(*args, **kwargs)

            session_expired()  # an expired session is cleared here, so it falls into the "not signed in" branch
            user_email = session.get("user_email", "")
            if not user_email:
                if is_api:
                    return jsonify({"error": "Unauthorized"}), 401
                return redirect(url_for("auth.login"))
            # Re-read role from DB on every request so role demotions take effect immediately.
            db_user = db.session.execute(
                db.select(User).where(User.email == user_email)
            ).scalar_one_or_none()
            # Sessions started by a sign-in carry a fingerprint of the password hash: after a password change or an
            # admin reset every other session of that user ends here (sessions without the key predate the feature).
            if db_user and "pwfp" in session:
                from backend.services.password_service import fingerprint
                if session["pwfp"] != fingerprint(db_user):
                    db_user = None
            # Server-side revocation: logout, password change / reset, role change and "sign out everywhere" bump the user's
            # epoch, which ends every session issued under an older one.
            if db_user and not session_epoch_ok(db_user):
                db_user = None
            if not db_user:
                session.clear()
                if is_api:
                    return jsonify({"error": "Unauthorized"}), 401
                return redirect(url_for("auth.login"))
            user_role = db_user.role
            session["user_role"] = user_role  # keep session in sync
            if _ROLE_ORDER.get(user_role, -1) < _ROLE_ORDER.get(min_role, 0):
                if is_api:
                    return jsonify({"error": "Forbidden"}), 403
                return redirect(url_for("auth.error", reason="forbidden"))
            return f(*args, **kwargs)

        return wrapped

    return decorator


def current_user_email() -> str | None:
    return session.get("user_email")


def current_user_role() -> str | None:
    return session.get("user_role")

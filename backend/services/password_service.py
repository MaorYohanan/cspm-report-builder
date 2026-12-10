"""Local password sign-in: hashing, policy, account lockout, session fingerprints and a per-IP throttle.

Hashing is werkzeug's scrypt. Unknown emails are checked against a dummy hash so the response time does not reveal
whether an account exists; every failure gives the caller the same outcome ("invalid") except the per-IP throttle.
The failure counter is updated atomically in SQL (concurrent guesses cannot undercount). A session fingerprint (an HMAC
of the stored hash) lets require_role end every other session when the password changes or an admin resets it.
"""
from __future__ import annotations

import hashlib
import hmac
import threading
import time
from datetime import UTC, datetime, timedelta

from flask import current_app
from werkzeug.security import check_password_hash, generate_password_hash

from backend.database import db
from backend.models import User

MIN_LENGTH = 12
MAX_LENGTH = 128
MAX_FAILED_LOGINS = 5
LOCK_MINUTES = 15
IP_MAX_FAILURES = 20
IP_WINDOW_SECONDS = 15 * 60
_IP_SWEEP_AT = 1000

# Built at import: the first unknown-email request must not be slower than the others.
_DUMMY_HASH = generate_password_hash("dummy-password-for-timing")
_ip_failures: dict[str, list[float]] = {}
_ip_lock = threading.Lock()


def _aware(value: datetime | None) -> datetime | None:
    """SQLite gives naive datetimes back; they are stored as UTC."""
    if value is None:
        return None
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def policy_error(password: str, email: str = "") -> str | None:
    """Machine-readable reason a new password is refused, or None when it is acceptable."""
    if not isinstance(password, str) or len(password) < MIN_LENGTH:
        return "password_too_short"
    if len(password) > MAX_LENGTH:
        return "password_too_long"
    low = password.strip().lower()
    email = (email or "").strip().lower()
    if email and low == email:
        return "password_is_email"
    local = email.split("@", 1)[0]
    if len(local) >= 4 and local in low:
        return "password_contains_email"
    return None


def set_password(user: User, password: str, *, temporary: bool) -> None:
    """Store a new hash (caller commits). `temporary` = the user must choose their own at the next sign-in. Clears any lock.
    The new hash changes the session fingerprint, so every other session of this user ends."""
    user.password_hash = generate_password_hash(password)
    user.must_change_password = bool(temporary)
    user.failed_logins = 0
    user.locked_until = None


def fingerprint(user: User | None) -> str:
    """Session binding: changes whenever the password hash changes (or is first set)."""
    secret = str(current_app.config.get("SECRET_KEY") or "").encode()
    material = (user.password_hash or "") if user is not None else ""
    return hmac.new(secret, material.encode(), hashlib.sha256).hexdigest()[:32]


def is_locked(user: User, now: datetime | None = None) -> bool:
    until = _aware(user.locked_until)
    return bool(until and until > (now or datetime.now(UTC)))


def verify_password(user: User | None, password: str) -> bool:
    """Plain check (no lockout bookkeeping); constant work whether or not the user has a hash. A malformed stored hash
    or an over-long input is a failure, never an exception."""
    password = password or ""
    if len(password) > MAX_LENGTH:
        check_password_hash(_DUMMY_HASH, "")
        return False
    if user is None or not user.password_hash:
        check_password_hash(_DUMMY_HASH, password)
        return False
    try:
        return check_password_hash(user.password_hash, password)
    except (ValueError, TypeError):
        return False


def _register_failure(user: User, now: datetime) -> bool:
    """Atomic +1 on failed_logins; locks the account at MAX_FAILED_LOGINS. Returns True when this failure locked it."""
    count = db.session.execute(
        db.update(User).where(User.id == user.id).values(failed_logins=User.failed_logins + 1).returning(User.failed_logins)
    ).scalar()
    locked_now = False
    if count is not None and count >= MAX_FAILED_LOGINS:
        db.session.execute(
            db.update(User).where(User.id == user.id).values(failed_logins=0, locked_until=now + timedelta(minutes=LOCK_MINUTES))
        )
        locked_now = True
    db.session.commit()
    db.session.refresh(user)
    return locked_now


def _register_success(user: User) -> None:
    if user.failed_logins or user.locked_until:
        user.failed_logins = 0
        user.locked_until = None
        db.session.commit()


def authenticate(email: str, password: str) -> tuple[User | None, str]:
    """Check an email + password. Returns (user, "ok") or (user_or_None, "invalid" | "locked" | "locked_now").

    The user object is returned on failures too (for the audit log), never to sign in with.
    """
    email = (email or "").strip().lower()
    user = db.session.execute(db.select(User).where(User.email == email)).scalar_one_or_none() if email else None
    now = datetime.now(UTC)
    if user is not None and user.password_hash and is_locked(user, now):
        check_password_hash(_DUMMY_HASH, "")  # same work as a real check
        return user, "locked"
    if verify_password(user, password):
        _register_success(user)
        return user, "ok"
    if user is None or not user.password_hash:
        return user, "invalid"
    return user, "locked_now" if _register_failure(user, now) else "invalid"


def check_current(user: User, password: str) -> str:
    """Re-authentication with the current password (change-password page, profile menu): the same counter and lock as
    sign-in, so a stolen session cannot guess the real password. Returns "ok" | "wrong" | "locked"."""
    now = datetime.now(UTC)
    if is_locked(user, now):
        check_password_hash(_DUMMY_HASH, "")
        return "locked"
    if verify_password(user, password):
        _register_success(user)
        return "ok"
    return "locked" if _register_failure(user, now) else "wrong"


# ── per-IP throttle (in memory, per process) ──────────────────────────────────
# Advisory only: it never refuses a CORRECT password (behind a shared proxy IP it would otherwise lock everybody out).
# It limits what a blocked address costs us: its wrong guesses get no audit rows. The real guard is the account lock.

def ip_blocked(ip: str | None) -> bool:
    if not ip:
        return False
    cutoff = time.monotonic() - IP_WINDOW_SECONDS
    with _ip_lock:
        hits = [t for t in _ip_failures.get(ip, []) if t > cutoff]
        if hits:
            _ip_failures[ip] = hits
        else:
            _ip_failures.pop(ip, None)
        return len(hits) >= IP_MAX_FAILURES


def record_ip_failure(ip: str | None) -> None:
    if not ip:
        return
    now = time.monotonic()
    with _ip_lock:
        if len(_ip_failures) > _IP_SWEEP_AT:  # spoofed addresses must not grow the dict without bound
            cutoff = now - IP_WINDOW_SECONDS
            for key in [k for k, v in _ip_failures.items() if not v or v[-1] <= cutoff]:
                del _ip_failures[key]
        _ip_failures.setdefault(ip, []).append(now)


def reset_ip_failures() -> None:
    """Tests only."""
    with _ip_lock:
        _ip_failures.clear()

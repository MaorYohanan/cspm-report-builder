"""Local password sign-in: hashing, policy, account lockout, session fingerprints and a per-IP throttle.

Hashing is werkzeug's scrypt (explicit parameters, see HASH_METHOD; an older, weaker stored hash is transparently
upgraded at the next successful sign-in). Unknown emails are checked against a dummy hash so the response time does not
reveal whether an account exists; every failure gives the caller the same outcome ("invalid") except the throttles.
The failure counter is updated atomically in SQL (concurrent guesses cannot undercount). A session fingerprint (an HMAC
of the stored hash) lets require_role end every other session when the password changes or an admin resets it.

Throttles (in memory, per process, thread-safe, pruned), both HARD (the password is not even checked): PAIR_MAX_FAILURES
failures in 15 minutes for one (address, email) pair, and an IP_MAX_FAILURES ceiling per address across all emails. Only
FAILED attempts count; a refused attempt never extends a window. Failures of other emails from the same address therefore
do not lock a user out. The per-account lock (MAX_FAILED_LOGINS) is separate. New passwords are also checked against a small
denylist of common passwords.
"""
from __future__ import annotations

import hashlib
import hmac
import logging
import threading
import time
from datetime import UTC, datetime, timedelta

from flask import current_app
from sqlalchemy import inspect as sa_inspect
from werkzeug.security import check_password_hash, generate_password_hash

from backend.database import db
from backend.models import User

_log = logging.getLogger(__name__)

MIN_LENGTH = 10
MAX_LENGTH = 128
MAX_FAILED_LOGINS = 5
LOCK_MINUTES = 15
PAIR_MAX_FAILURES = 10        # failures for one (address, email) pair per window before attempts are refused outright
IP_MAX_FAILURES = 100         # failures from one address (any emails) per window: a ceiling against email-rotating floods
IP_WINDOW_SECONDS = 15 * 60
TEMP_PASSWORD_HOURS = 72      # a temporary password set by an admin stops working this long after it was set

# scrypt N=2**17, r=8, p=1 (OWASP's minimum scrypt profile is N=2**17; werkzeug's default is 2**15). Needs ~128 MiB per hash.
HASH_METHOD = "scrypt:131072:8:1"
_TARGET_SCRYPT = (131072, 8, 1)

# Built at import: the first unknown-email request must not be slower than the others.
_DUMMY_HASH = generate_password_hash("dummy-password-for-timing", method=HASH_METHOD)

# A small built-in denylist (lower case) for NEW passwords; the length rule already refuses anything shorter than MIN_LENGTH.
_COMMON_PASSWORDS = frozenset("""
password1234 password12345 password123456 password1! password123! password123@ password@123 password#123 password!234
passw0rd1234 p@ssw0rd123 p@ssword123 p@ssw0rd1234 passwordpassword qwerty123456 qwertyuiop12 qwertyuiop123 qwertyuiop[]
1qaz2wsx3edc 1q2w3e4r5t6y 1q2w3e4r5t 1qaz@wsx3edc zaq12wsxcde3 qazwsxedcrfv q1w2e3r4t5y6 qwerty1234567 qwerty12345678
1234567890 12345678910 123456789012 1234567890123 12345678901234 0123456789 0987654321 1122334455 11223344556 112233445566
1111111111 2222222222 0000000000 1212121212 123123123123 123456123456 abcdefghij abcdefghijk abcdefghijkl abcd123456
abcd1234567 abc1234567 abc123456789 asdfghjkl123 asdfghjkl1234 asdfghjklqwe zxcvbnm1234 zxcvbnm12345 asdf123456 asdfasdfasdf
letmein1234 letmein12345 letmein123456 welcome1234 welcome12345 welcome123456 welcome123! admin12345 admin123456 admin1234567
administrator administrator1 administrator123 changeme123 changeme1234 changeme12345 change-me123 change-me-now temp123456
temporary123 iloveyou1234 iloveyou123456 monkey123456 dragon123456 football1234 baseball1234 sunshine1234 princess1234
superman1234 trustno1234 mypassword1 mypassword12 mypassword123 mypassword1234 thisisapassword password-1234 my-password-1
correcthorsebatterystaple secret12345 secret123456 secretsecret 9876543210 987654321012 1q2w3e4r5t6y7u
wizi123456 wizi1234567 wizi12345678 wizi@123456 wizi!123456 wizi-cspm-123 wizipassword wizi-password cspm123456 cspm1234567
cspm@123456 cspm!123456 cspm-password cspmpassword cspmreportbuilder cspm-report-builder wizicspm123 wizicspmreport
reportbuilder reportbuilder1 report-builder-1 cloudsecurity cloudsecurity1 cloudsecurity123 cloud-security-1
""".split())

class SlidingWindow:
    """Thread-safe per-key event counter over a sliding time window, with bounded memory.

    Spoofed or random keys cannot grow it without bound: past ``max_keys`` the expired keys are dropped first, then the
    least recently used half.
    """

    def __init__(self, window_seconds: float, max_keys: int = 5000) -> None:
        self.window = window_seconds
        self.max_keys = max_keys
        self._hits: dict[str, list[float]] = {}
        self._lock = threading.Lock()

    def _live(self, key: str, now: float) -> list[float]:
        hits = [t for t in self._hits.get(key, ()) if t > now - self.window]
        if hits:
            self._hits[key] = hits
        else:
            self._hits.pop(key, None)
        return hits

    def count(self, key: str) -> int:
        with self._lock:
            return len(self._live(key, time.monotonic()))

    def add(self, key: str) -> int:
        """Record one event; returns the number of events in the window including this one."""
        now = time.monotonic()
        with self._lock:
            if len(self._hits) >= self.max_keys and key not in self._hits:
                self._sweep(now)
            hits = self._live(key, now)
            hits.append(now)
            self._hits[key] = hits
            return len(hits)

    def _sweep(self, now: float) -> None:
        for k in [k for k, v in self._hits.items() if not v or v[-1] <= now - self.window]:
            del self._hits[k]
        if len(self._hits) >= self.max_keys:
            oldest_first = sorted(self._hits, key=lambda k: self._hits[k][-1])
            for k in oldest_first[: max(1, len(oldest_first) // 2)]:
                del self._hits[k]

    def clear(self) -> None:
        with self._lock:
            self._hits.clear()


_ip_failures = SlidingWindow(IP_WINDOW_SECONDS)
_pair_failures = SlidingWindow(IP_WINDOW_SECONDS)
_flood_marks: dict[str, float] = {}
_FLOOD_SWEEP_AT = 5000
_flood_lock = threading.Lock()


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
    if low in _COMMON_PASSWORDS:
        return "password_common"
    return None


def set_password(user: User, password: str, *, temporary: bool) -> None:
    """Store a new hash (caller commits). `temporary` = the user must choose their own at the next sign-in (and has
    TEMP_PASSWORD_HOURS to do so). Clears any lock.
    The new hash changes the session fingerprint and, for a stored user, the session epoch is bumped in the same UPDATE
    (atomic SQL, `session_epoch + 1`), so every other session of this user ends."""
    user.password_hash = generate_password_hash(password, method=HASH_METHOD)
    user.must_change_password = bool(temporary)
    user.temp_password_set_at = datetime.now(UTC) if temporary else None
    user.failed_logins = 0
    user.locked_until = None
    if sa_inspect(user).persistent:  # a brand-new (transient) user has epoch 0 and nothing to end
        user.session_epoch = User.session_epoch + 1


def temp_password_expired(user: User | None, now: datetime | None = None) -> bool:
    """True when `user` still has a temporary password that was set more than TEMP_PASSWORD_HOURS ago.

    A temporary password with no recorded time (set before the column existed) never expires: the deploy locks nobody out."""
    if user is None or not user.must_change_password:
        return False
    set_at = _aware(user.temp_password_set_at)
    return bool(set_at and (now or datetime.now(UTC)) - set_at > timedelta(hours=TEMP_PASSWORD_HOURS))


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


def needs_rehash(stored: str | None) -> bool:
    """True when a stored hash is not scrypt or uses weaker cost parameters than HASH_METHOD."""
    head = (stored or "").split("$", 1)[0].split(":")
    if len(head) != 4 or head[0] != "scrypt":
        return True
    try:
        n, r, p = (int(x) for x in head[1:])
    except ValueError:
        return True
    return n < _TARGET_SCRYPT[0] or r < _TARGET_SCRYPT[1] or p < _TARGET_SCRYPT[2]


def _rehash_if_weak(user: User, password: str) -> None:
    """After a successful sign-in, transparently upgrade an older/weaker hash. One atomic UPDATE guarded by the old hash
    (a concurrent change wins and is kept); never raises: a failed upgrade must not fail the sign-in.

    The new hash changes the session fingerprint once, so this user's OTHER sessions end at that moment (one time only)."""
    old = user.password_hash
    if not old or not needs_rehash(old):
        return
    try:
        db.session.execute(
            db.update(User).where(User.id == user.id, User.password_hash == old)
            .values(password_hash=generate_password_hash(password, method=HASH_METHOD))
        )
        db.session.commit()
        db.session.refresh(user)
    except Exception:
        db.session.rollback()
        _log.warning("Password hash upgrade skipped", exc_info=True)


def _register_success(user: User) -> None:
    if user.failed_logins or user.locked_until:
        user.failed_logins = 0
        user.locked_until = None
        db.session.commit()


def authenticate(email: str, password: str) -> tuple[User | None, str]:
    """Check an email + password. Returns (user, "ok") or (user_or_None, "invalid" | "locked" | "locked_now" | "temp_expired").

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
        if temp_password_expired(user, now):
            # Only someone who typed the right temporary password learns it has expired (a wrong guess is just "invalid"),
            # and the work done is the same as a normal check. Not a failure: it is not counted against the throttles.
            return user, "temp_expired"
        _rehash_if_weak(user, password)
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


# ── throttles (in memory, per process) ────────────────────────────────────────
# HARD limits: once a (address, email) pair has PAIR_MAX_FAILURES failures in the window, or an address has IP_MAX_FAILURES
# failures across all emails, sign-in is refused WITHOUT checking the password (so a correct guess no longer helps an
# attacker). Only failures are recorded: a refused attempt does not count, so the window ends 15 minutes after the last
# REAL failure and a flood cannot keep itself (or a victim) blocked. The per-account lock (MAX_FAILED_LOGINS) stays as it was.
# Behind a shared proxy this needs the real client address: see app.py (ProxyFix, TRUSTED_PROXY).

def _email_key(email: str | None) -> str:
    return (email or "").strip().lower()[:254]


def _pair_key(ip: str | None, email: str | None) -> str:
    return f"{ip}|{_email_key(email)}"


def throttle_reason(ip: str | None, email: str | None) -> str | None:
    """"pair" / "ip" when this attempt must be refused without a password check, else None. Does not record anything."""
    if ip and _email_key(email) and _pair_failures.count(_pair_key(ip, email)) >= PAIR_MAX_FAILURES:
        return "pair"
    if ip and _ip_failures.count(ip) >= IP_MAX_FAILURES:
        return "ip"
    return None


def record_failure(ip: str | None, email: str | None) -> None:
    """Count one FAILED attempt (wrong password, unknown email or locked account) against the pair and the address."""
    if not ip:
        return
    _ip_failures.add(ip)
    if _email_key(email):
        _pair_failures.add(_pair_key(ip, email))


def ip_failure_count(ip: str | None) -> int:
    return _ip_failures.count(ip) if ip else 0


def pair_failure_count(ip: str | None, email: str | None) -> int:
    return _pair_failures.count(_pair_key(ip, email)) if ip and _email_key(email) else 0


def claim_flood_event(key: str) -> bool:
    """True for the FIRST throttled attempt of `key` ("pair:1.2.3.4|x@y" / "ip:1.2.3.4") in each window: the caller writes one
    aggregated audit event per key per window instead of one row per refused attempt."""
    now = time.monotonic()
    with _flood_lock:
        started = _flood_marks.get(key)
        if started is not None and now - started < IP_WINDOW_SECONDS:
            return False
        if len(_flood_marks) >= _FLOOD_SWEEP_AT:
            for k in [k for k, t in _flood_marks.items() if now - t >= IP_WINDOW_SECONDS]:
                del _flood_marks[k]
            if len(_flood_marks) >= _FLOOD_SWEEP_AT:
                return False  # bounded memory: under a spoofed-key flood further events are only logged, not audited
        _flood_marks[key] = now
        return True


def reset_ip_failures() -> None:
    """Tests only: clears every in-memory throttle."""
    _ip_failures.clear()
    _pair_failures.clear()
    with _flood_lock:
        _flood_marks.clear()

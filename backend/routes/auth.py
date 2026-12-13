"""Sign-in (local password and Google OAuth), current-user info and user management endpoints."""
from __future__ import annotations

import hmac
import logging
import os
import re
import secrets
import time
from datetime import UTC, datetime

from flask import (
    Blueprint,
    jsonify,
    make_response,
    redirect,
    render_template,
    request,
    session,
    url_for,
)

from backend.database import db
from backend.models import FindingTemplate, User
from backend.oauth import oauth
from backend.services import password_service as pw
from backend.services.audit_service import record_event
from backend.services.auth_service import (
    auth_enabled,
    bump_session_epoch,
    get_or_create_user,
    google_enabled,
    require_role,
    session_epoch_ok,
    session_expired,
    session_user,
    stamp_session_epoch,
)
from backend.services.client_ip import get_client_ip

_log = logging.getLogger(__name__)
auth_bp = Blueprint("auth", __name__)

_VALID_ROLES = {"viewer", "editor", "admin"}
_VALID_CATEGORIES = {"CSPM", "KSPM", "DSPM", "VULN", "NEXP", "EAPM", "HSPM", "SECR", "EOLM"}
_VALID_SEVERITIES = {"critical", "high", "medium", "low", "info"}
# BL-66: the DB column limits (String(200) / String(500)); Postgres would answer 500 on a longer value.
_TEMPLATE_LIMITS = {"name": FindingTemplate.name.type.length, "title": FindingTemplate.title.type.length}
_TEMPLATE_TEXT_FIELDS = ("description", "impact", "recommendations")


def _error(message: str, code: str, status: int, **extra):
    """BL-63: `error` stays the human sentence (legacy UI); `code` is the machine-readable reason."""
    return jsonify({"error": message, "code": code, **extra}), status


def _too_long(field: str):
    limit = _TEMPLATE_LIMITS[field]
    return _error(f"{field.capitalize()} must be at most {limit} characters", "too_long", 400, field=field, limit=limit)


def _keep_own_session(user: User) -> None:
    """After "sign out everywhere" bumped `user`'s epoch: when it is the admin's OWN row, this session stays signed in."""
    if user.email == session.get("user_email"):
        stamp_session_epoch(user)


def _admin_count() -> int:
    return db.session.execute(
        db.select(db.func.count()).select_from(User).where(User.role == "admin")
    ).scalar() or 0


# ---------------------------------------------------------------------------
# Sign-in: local password + Google OAuth
# ---------------------------------------------------------------------------

# Messages of /auth/login?error=<code>. One message for a wrong password, an unknown email and a locked account,
# so the page never tells whether an account exists.
_LOGIN_ERRORS = {
    "invalid": f"האימייל או הסיסמה שגויים. אחרי {pw.MAX_FAILED_LOGINS} ניסיונות כושלים החשבון ננעל ל-{pw.LOCK_MINUTES} דקות.",
    "throttled": "יותר מדי ניסיונות כושלים. נסו שוב בעוד 15 דקות.",
    "expired": "תוקף הטופס פג. נסו שוב.",
    "missing": "יש למלא אימייל וסיסמה.",
    "temp_password_expired": f"תוקף הסיסמה הזמנית פג (היא תקפה {pw.TEMP_PASSWORD_HOURS} שעות). יש לבקש ממנהל המערכת סיסמה זמנית חדשה.",
}
_POLICY_MESSAGES = {
    "password_too_short": f"הסיסמה צריכה להכיל לפחות {pw.MIN_LENGTH} תווים.",
    "password_too_long": f"הסיסמה ארוכה מדי (עד {pw.MAX_LENGTH} תווים).",
    "password_is_email": "הסיסמה לא יכולה להיות כתובת האימייל.",
    "password_contains_email": "הסיסמה לא יכולה לכלול את שם המשתמש מהאימייל.",
    "password_mismatch": "שתי הסיסמאות החדשות אינן זהות.",
    "password_current_wrong": "הסיסמה הנוכחית שגויה.",
    "account_locked": f"יותר מדי ניסיונות שגויים. נסו שוב בעוד {pw.LOCK_MINUTES} דקות.",
    "password_same": "הסיסמה החדשה זהה לנוכחית.",
    "password_common": "הסיסמה נפוצה מדי וקלה לניחוש. בחרו סיסמה אחרת.",
    "throttled": "יותר מדי ניסיונות כושלים. נסו שוב בעוד 15 דקות.",
    "expired": "תוקף הטופס פג. נסו שוב.",
}
# A temporary-password session may only be used briefly to pick the new password.
_PENDING_MAX_SECONDS = 10 * 60
_EMAIL_RE = re.compile(r"^[^@\s]{1,64}@[^@\s]{1,189}$")


def _audit_email(value: str) -> str:
    """Only something shaped like an email goes into the audit log (users sometimes paste the password there)."""
    return value if _EMAIL_RE.match(value or "") else "<not-an-email>"


def _csrf_token() -> str:
    token = session.get("_csrf")
    if not token:
        token = secrets.token_urlsafe(32)
        session["_csrf"] = token
    return token


def _csrf_ok() -> bool:
    sent = request.form.get("csrf_token", "")
    expected = session.get("_csrf", "")
    # bytes: compare_digest raises on non-ASCII str input
    return bool(sent and expected and hmac.compare_digest(sent.encode(), expected.encode()))


def _no_store(resp):
    resp.headers["Cache-Control"] = "no-store"  # Back after signing in must not show a stale form
    return resp


def _sign_in(user: User, method: str):
    session.clear()  # nothing from before the sign-in survives (no fixation, no pending state)
    session.permanent = True
    session["user_email"] = user.email
    session["user_role"] = user.role
    session["user_id"] = user.id
    session["pwfp"] = pw.fingerprint(user)  # a later password change / reset ends this session (require_role)
    session["login_at"] = int(time.time())  # absolute session lifetime (auth_service.SESSION_MAX_AGE_SECONDS)
    stamp_session_epoch(user)  # logout / password change / role change / "sign out everywhere" bump it and end this session
    record_event("auth.login", "user", user.id, details={"method": method})
    return redirect("/")


def _any_password_set() -> bool:
    return (db.session.execute(
        db.select(db.func.count()).select_from(User).where(User.password_hash.is_not(None))
    ).scalar() or 0) > 0


@auth_bp.route("/auth/login")
def login():
    """Sign-in page: email + password form, plus the Google button when Google is configured."""
    if not auth_enabled() or session.get("user_email"):
        return redirect("/")
    error = _LOGIN_ERRORS.get(request.args.get("error", ""))
    # The first-admin hint (container name, CLI) only for a local SQLite install, never on a deployment.
    setup_needed = not os.environ.get("DATABASE_URL") and not google_enabled() and not _any_password_set()
    return _no_store(make_response(render_template(
        "login.html", google=google_enabled(), csrf_token=_csrf_token(), error=error, setup_needed=setup_needed,
    )))


@auth_bp.route("/auth/password-login", methods=["POST"])
def password_login():
    if not auth_enabled():
        return redirect("/")
    if not _csrf_ok():
        return redirect(url_for("auth.login", error="expired"))
    ip = get_client_ip()
    email = (request.form.get("email") or "").strip().lower()[:254]
    password = request.form.get("password") or ""
    if not email or not password:
        return redirect(url_for("auth.login", error="missing"))
    # HARD throttle (per address+email pair, and a per-address ceiling): refused WITHOUT checking the password, so a flood
    # gains nothing even with a correct guess. Only failures are counted; a refused attempt does not extend the window.
    if _refuse_if_throttled(ip, email):
        return redirect(url_for("auth.login", error="throttled"))
    user, outcome = pw.authenticate(email, password)
    if outcome == "temp_expired" and user is not None:
        # Right temporary password, but older than pw.TEMP_PASSWORD_HOURS: refused, not signed in, no pending-change session.
        # The password was correct, so it is NOT counted as a failed attempt.
        _log.warning("Sign-in refused (temporary password expired): ip=%s email=%r", ip, _audit_email(email))
        record_event("auth.login_failed", "user", user.id,
                     details={"email": _audit_email(email), "reason": "temp_password_expired", "method": "password"})
        return redirect(url_for("auth.login", error="temp_password_expired"))
    if outcome != "ok" or user is None:
        pw.record_failure(ip, email)
        # Every failure is audited and logged (never the password).
        _log.warning("Failed sign-in: ip=%s email=%r reason=%s", ip, _audit_email(email), outcome)
        record_event("auth.login_failed", "user", user.id if user else None,
                     details={"email": _audit_email(email), "reason": outcome, "method": "password"})
        if outcome == "locked_now" and user is not None:
            record_event("auth.locked", "user", user.id, details={"email": user.email, "minutes": pw.LOCK_MINUTES})
        return redirect(url_for("auth.login", error="invalid"))
    if user.must_change_password:
        # Temporary password: NOT signed in until the user picks their own password. The pending state is bound to
        # this exact temporary hash and expires quickly, so a copied cookie cannot be replayed later.
        session.clear()
        session["pw_change_user_id"] = user.id
        session["pw_change_fp"] = pw.fingerprint(user)
        session["pw_change_at"] = int(time.time())
        return redirect(url_for("auth.change_password"))
    return _sign_in(user, "password")


def _refuse_if_throttled(ip: str, email: str) -> bool:
    """True when this sign-in / re-authentication attempt must be refused unchecked (per-pair or per-address hard limit).

    A refusal is NOT counted (it never extends the window), is written to the app log, and is audited as ONE aggregated
    `auth.login_flood` event per (address, email) pair or per address per 15-minute window instead of a row per refusal."""
    scope = pw.throttle_reason(ip, email)
    if scope is None:
        return False
    safe_email = _audit_email(email)
    _log.warning("Sign-in refused (%s throttle): ip=%s email=%r", scope, ip, safe_email)
    key = f"ip:{ip}" if scope == "ip" else f"pair:{ip}|{email}"
    if pw.claim_flood_event(key):
        count = pw.ip_failure_count(ip) if scope == "ip" else pw.pair_failure_count(ip, email)
        record_event("auth.login_flood", "user", None,
                     details={"scope": scope, "ip": ip, "email": safe_email, "count": count, "window_minutes": 15})
    return True


def _pending_user() -> User | None:
    """The user of a still-valid temporary-password session, else None (and the pending keys are dropped)."""
    user = db.session.get(User, session.get("pw_change_user_id"))
    fresh = time.time() - int(session.get("pw_change_at") or 0) <= _PENDING_MAX_SECONDS
    fp_ok = user is not None and hmac.compare_digest(
        str(session.get("pw_change_fp") or "").encode(), pw.fingerprint(user).encode())
    if user is not None and user.must_change_password and fresh and fp_ok:
        return user
    for key in ("pw_change_user_id", "pw_change_fp", "pw_change_at"):
        session.pop(key, None)
    return None


def _change_password_user() -> tuple[User | None, bool]:
    """(user, pending): pending = came in with a temporary password and is not signed in yet."""
    if session.get("pw_change_user_id") and not session.get("user_email"):
        return _pending_user(), True
    email = session.get("user_email")
    if email and session_expired():
        return None, False  # older than the absolute session lifetime (the session was just cleared)
    if email:
        user = db.session.execute(db.select(User).where(User.email == email)).scalar_one_or_none()
        if user is not None and "pwfp" in session and session["pwfp"] != pw.fingerprint(user):
            session.clear()  # password changed elsewhere: this session ended
            return None, False
        if user is not None and not session_epoch_ok(user):
            session.clear()  # ended server-side (logout / sign out everywhere / role change)
            return None, False
        return user, False
    return None, False


@auth_bp.route("/auth/change-password", methods=["GET", "POST"])
def change_password():
    """Choose a new password: forced after a temporary one (pending), or by a signed-in user."""
    if not auth_enabled():
        return redirect("/")
    user, pending = _change_password_user()
    if user is None:
        return redirect(url_for("auth.login"))
    needs_current = not pending and bool(user.password_hash)
    error_code = None
    if request.method == "POST":
        if not _csrf_ok():
            error_code = "expired"
        else:
            current = request.form.get("current_password") or ""
            new = request.form.get("new_password") or ""
            confirm = request.form.get("confirm_password") or ""
            ip = get_client_ip()
            if needs_current and _refuse_if_throttled(ip, user.email):
                check = "throttled"
            elif needs_current:
                check = pw.check_current(user, current)
                if check != "ok":
                    pw.record_failure(ip, user.email)
            else:
                check = "ok"
            if check == "throttled":
                error_code = "throttled"
            elif check == "locked":
                error_code = "account_locked"
            elif check == "wrong":
                error_code = "password_current_wrong"
            elif new != confirm:
                error_code = "password_mismatch"
            else:
                error_code = pw.policy_error(new, user.email)
                if not error_code and user.password_hash and pw.verify_password(user, new):
                    error_code = "password_same"
            if not error_code:
                pw.set_password(user, new, temporary=False)
                db.session.commit()
                resp = _sign_in(user, "password")  # fresh session bound to the new hash (pending or not)
                record_event("user.password_change", "user", user.id, details={"email": user.email, "forced": pending})
                return resp
    return _no_store(make_response(render_template(
        "change_password.html", csrf_token=_csrf_token(), forced=pending, needs_current=needs_current,
        email=user.email, error=_POLICY_MESSAGES.get(error_code or ""), min_length=pw.MIN_LENGTH,
    ), (429 if error_code == "throttled" else 400) if error_code else 200))


@auth_bp.route("/auth/google")
def google():
    """Start the Google OAuth redirect (the callback URL is unchanged).

    prompt=select_account: Google always shows its account picker, so a user refused for signing in with the wrong
    account can pick another one instead of being signed in silently with the same account again."""
    if not google_enabled():
        return redirect(url_for("auth.login") if auth_enabled() else "/")
    redirect_uri = url_for("auth.callback", _external=True)
    return oauth.google.authorize_redirect(redirect_uri, prompt="select_account")


@auth_bp.route("/auth/callback")
def callback():
    try:
        token = oauth.google.authorize_access_token()
    except Exception:
        _log.exception("OAuth callback error")
        record_event("auth.oauth_denied", "user", None, details={"reason": "token_error", "method": "google"})
        return redirect(url_for("auth.error", reason="invalid"))
    userinfo = token.get("userinfo", {})
    email = (userinfo.get("email") or "").lower().strip()

    if not email or not userinfo.get("email_verified"):
        record_event("auth.oauth_denied", "user", None,
                     details={"reason": "unverified_email", "email": _audit_email(email), "method": "google"})
        return redirect(url_for("auth.error", reason="invalid"))

    # Gate 1: domain whitelist
    allowed_domain = os.environ.get("ALLOWED_DOMAIN", "").strip().lower()
    if allowed_domain and not email.endswith(f"@{allowed_domain}"):
        record_event("auth.oauth_denied", "user", None,
                     details={"reason": "domain_not_allowed", "email": _audit_email(email), "method": "google"})
        return redirect(url_for("auth.error", reason="domain"))

    # Gate 2: DB whitelist + bootstrap (the first admin needs INITIAL_ADMIN_EMAIL, see get_or_create_user)
    user = get_or_create_user(email)
    if user is None:
        record_event("auth.oauth_denied", "user", None,
                     details={"reason": "not_on_allow_list", "email": _audit_email(email), "method": "google"})
        return redirect(url_for("auth.error", reason="unauthorized"))

    return _sign_in(user, "google")


@auth_bp.route("/auth/logout", methods=["GET", "POST"])
def logout():
    """Sign out.

    POST (the app's sign-out button; covered by the Origin / Sec-Fetch-Site CSRF guard) is the real sign-out: it ends EVERY
    session of this user (a copied cookie stops working), then clears this one. A plain GET (a typed URL, or a cross-site
    link / <img>) only clears this browser's session, so another site cannot sign the user out everywhere.
    Only a still-valid session ends the user's sessions: a stale or already-revoked cookie changes nothing."""
    if session.get("user_email"):
        record_event("auth.logout", "user", session.get("user_id"),
                     details={"email": _audit_email(session["user_email"]), "everywhere": request.method == "POST"})
        try:
            user = session_user() if request.method == "POST" else None
            if user is not None:
                bump_session_epoch(user)
        except Exception:
            db.session.rollback()
            _log.warning("Logout could not end the user's other sessions", exc_info=True)
    session.clear()
    return redirect(url_for("auth.login"))


@auth_bp.route("/auth/error")
def error():
    reason = request.args.get("reason", "unknown")
    messages = {
        "domain": "הדומיין שלך אינו מורשה לגשת למערכת. פנה למנהל המערכת.",
        "unauthorized": "חשבונך אינו ברשימת המורשים. פנה למנהל המערכת לקבלת הרשאה.",
        "forbidden": "אין לך הרשאה לגשת לדף זה.",
        "invalid": "שגיאת אימות. אנא נסה שוב.",
        "unknown": "שגיאה לא ידועה. אנא נסה שוב.",
    }
    msg = messages.get(reason, messages["unknown"])
    return render_template("auth_error.html", message=msg), 403


# ---------------------------------------------------------------------------
# Current user info
# ---------------------------------------------------------------------------


@auth_bp.route("/api/me")
def me():
    """`oauth_enabled` keeps its old name for the frontend but means "sign-in is on" (password and/or Google)."""
    email = session.get("user_email")
    role = session.get("user_role")
    if not auth_enabled():
        return jsonify({"oauth_enabled": False, "authenticated": True})
    methods = {"password": True, "google": google_enabled()}
    if email and session_expired():
        email = None  # older than the absolute session lifetime: the session was just cleared
    if not email:
        return jsonify({"oauth_enabled": True, "authenticated": False, "auth": methods}), 401
    user = db.session.execute(db.select(User).where(User.email == email)).scalar_one_or_none()
    if user is None or ("pwfp" in session and session["pwfp"] != pw.fingerprint(user)) or not session_epoch_ok(user):
        session.clear()  # deleted user, password changed / reset, or the session was ended server-side (epoch)
        return jsonify({"oauth_enabled": True, "authenticated": False, "auth": methods}), 401
    return jsonify({"oauth_enabled": True, "authenticated": True, "email": email, "role": role, "auth": methods,
                    "has_password": bool(user.password_hash)})


@auth_bp.route("/api/me/password", methods=["POST"])
@require_role("viewer")
def change_my_password():
    """Profile menu: change (or, for a Google-only account, add) the signed-in user's password."""
    email = session.get("user_email")
    user = db.session.execute(db.select(User).where(User.email == email)).scalar_one_or_none() if email else None
    if user is None:
        return _error("Sign-in is disabled or the session has no user", "no_user", 400)
    data = request.get_json(silent=True) or {}
    current = data.get("current_password") or ""
    new = data.get("new_password") or ""
    if not isinstance(current, str) or not isinstance(new, str):
        return _error("Invalid body", "invalid_body", 400)
    if user.password_hash:
        # same counter + lock + hard throttle as sign-in: a stolen session cannot guess the real password
        ip = get_client_ip()
        if _refuse_if_throttled(ip, user.email):
            return _error(_POLICY_MESSAGES["throttled"], "throttled", 429)
        check = pw.check_current(user, current)
        if check != "ok":
            pw.record_failure(ip, user.email)
        if check == "locked":
            return _error(_POLICY_MESSAGES["account_locked"], "account_locked", 423)
        if check == "wrong":
            return _error(_POLICY_MESSAGES["password_current_wrong"], "password_current_wrong", 400)
    reason = pw.policy_error(new, user.email)
    if reason:
        return _error(_POLICY_MESSAGES[reason], reason, 400, min_length=pw.MIN_LENGTH)
    if user.password_hash and pw.verify_password(user, new):
        return _error(_POLICY_MESSAGES["password_same"], "password_same", 400)
    pw.set_password(user, new, temporary=False)
    db.session.commit()
    session["pwfp"] = pw.fingerprint(user)  # keep THIS session; every other session of the user ends
    stamp_session_epoch(user)  # set_password bumped the epoch: re-stamp this session with the new one
    record_event("user.password_change", "user", user.id, details={"email": user.email, "forced": False})
    return jsonify({"ok": True})


@auth_bp.route("/api/me/sign-out-everywhere", methods=["POST"])
@require_role("viewer")
def sign_out_other_devices():
    """Profile menu: end every OTHER session of the signed-in user (this one stays signed in)."""
    user = session_user()
    if user is None:
        return _error("Sign-in is disabled or the session has no user", "no_user", 400)
    bump_session_epoch(user)
    stamp_session_epoch(user)
    record_event("user.sessions_revoked", "user", user.id, details={"email": user.email, "self": True})
    return jsonify({"ok": True})


# ---------------------------------------------------------------------------
# Admin page
# ---------------------------------------------------------------------------


@auth_bp.route("/admin")
@require_role("admin")
def admin_page():
    """Old bookmark: the admin area lives in the React UI now (users, templates, audit log, backup)."""
    return redirect("/app/admin/users")


# ---------------------------------------------------------------------------
# User management API (admin only)
# ---------------------------------------------------------------------------


@auth_bp.route("/api/users", methods=["GET"])
@require_role("admin")
def list_users():
    users = db.session.execute(db.select(User).order_by(User.created_at)).scalars().all()
    return jsonify([
        {"id": u.id, "email": u.email, "role": u.role,
         "created_at": u.created_at.isoformat() if u.created_at else None,
         "has_password": bool(u.password_hash), "must_change_password": bool(u.must_change_password),
         "locked": pw.is_locked(u)}
        for u in users
    ])


@auth_bp.route("/api/users/<int:user_id>/password", methods=["POST"])
@require_role("admin")
def set_user_password(user_id: int):
    """Admin sets a TEMPORARY password: the user must choose their own at the next sign-in. Also unlocks the account.

    Needs a real signed-in admin: the APP_TOKEN bearer (scripts / CI) may not set passwords, or a leaked token could
    turn into an interactive admin session."""
    if not session.get("user_email"):
        return _error("Setting a password needs a signed-in admin (not the API token)", "session_required", 403)
    user = db.session.get(User, user_id)
    if not user:
        return jsonify({"error": "Not found"}), 404
    data = request.get_json(silent=True) or {}
    new = data.get("password")
    reason = pw.policy_error(new, user.email) if isinstance(new, str) else "password_too_short"
    if reason:
        return _error(_POLICY_MESSAGES[reason], reason, 400, min_length=pw.MIN_LENGTH)
    pw.set_password(user, new, temporary=True)  # also bumps the epoch (ends the user's sessions) and stamps the 72 h expiry
    db.session.commit()
    record_event("user.password_set", "user", user.id, details={"email": user.email, "temporary": True})
    return jsonify({"id": user.id, "has_password": True, "must_change_password": True, "locked": False})


@auth_bp.route("/api/users/<int:user_id>/sign-out-everywhere", methods=["POST"])
@require_role("admin")
def sign_out_user_everywhere(user_id: int):
    """Admin ends every session of a user (a lost laptop, a leaked cookie). Needs a real signed-in admin: the APP_TOKEN
    bearer is refused on /api/users/*. When the admin targets themselves, the current session stays signed in."""
    if not session.get("user_email"):
        return _error("Signing a user out needs a signed-in admin (not the API token)", "session_required", 403)
    user = db.session.get(User, user_id)
    if not user:
        return jsonify({"error": "Not found"}), 404
    bump_session_epoch(user)
    _keep_own_session(user)
    record_event("user.sessions_revoked", "user", user.id,
                 details={"email": user.email, "self": user.email == session.get("user_email")})
    return jsonify({"id": user.id, "ok": True})


@auth_bp.route("/api/users", methods=["POST"])
@require_role("admin")
def create_user():
    data = request.get_json(silent=True) or {}
    email = (data.get("email") or "").lower().strip()
    role = (data.get("role") or "").lower().strip()

    if not email or "@" not in email:
        return _error("Invalid email", "user_invalid_email", 400)
    if role not in _VALID_ROLES:
        return _error(f"Role must be one of: {', '.join(sorted(_VALID_ROLES))}", "user_invalid_role", 400)

    existing = db.session.execute(
        db.select(User).where(User.email == email)
    ).scalar_one_or_none()
    if existing:
        return _error("User already exists", "user_exists", 409)

    user = User(email=email, role=role, created_at=datetime.now(UTC))
    db.session.add(user)
    db.session.commit()
    record_event("user.create", "user", user.id, details={"email": user.email, "role": user.role})
    return jsonify({"id": user.id, "email": user.email, "role": user.role}), 201


@auth_bp.route("/api/users/<int:user_id>", methods=["PATCH"])
@require_role("admin")
def update_user(user_id: int):
    user = db.session.get(User, user_id)
    if not user:
        return jsonify({"error": "Not found"}), 404

    data = request.get_json(silent=True) or {}
    new_role = (data.get("role") or "").lower().strip()
    if new_role not in _VALID_ROLES:
        return _error(f"Role must be one of: {', '.join(sorted(_VALID_ROLES))}", "user_invalid_role", 400)

    # Prevent self-demotion
    if user.email == session.get("user_email") and new_role != "admin":
        return _error("Cannot change your own role", "self_role_change", 400)
    # BL-65: never leave zero admins (reachable with OAuth off or via the APP_TOKEN bearer)
    if user.role == "admin" and new_role != "admin" and _admin_count() <= 1:
        return _error("Cannot demote the last admin", "last_admin", 400)

    old_role = user.role
    user.role = new_role
    if old_role != new_role:
        user.session_epoch = User.session_epoch + 1  # atomic SQL +1: the user's sessions end, they sign in again with the new role
    db.session.commit()
    if old_role != new_role:
        record_event("user.role_change", "user", user.id,
                     details={"email": user.email, "before": old_role, "after": new_role})
    return jsonify({"id": user.id, "email": user.email, "role": user.role})


@auth_bp.route("/api/users/<int:user_id>", methods=["DELETE"])
@require_role("admin")
def delete_user(user_id: int):
    user = db.session.get(User, user_id)
    if not user:
        return jsonify({"error": "Not found"}), 404

    if user.email == session.get("user_email"):
        return _error("Cannot delete your own account", "self_delete", 400)
    if user.role == "admin" and _admin_count() <= 1:
        return _error("Cannot delete the last admin", "last_admin", 400)

    details = {"email": user.email, "role": user.role}
    deleted_id = user.id
    db.session.delete(user)
    db.session.commit()
    record_event("user.delete", "user", deleted_id, details=details)
    return jsonify({"ok": True})


# ---------------------------------------------------------------------------
# Finding Template management API (admin only)
# ---------------------------------------------------------------------------


def _template_audit_state(t: FindingTemplate) -> dict:
    """BL-64: compact snapshot of a template for the audit log (the long texts are only named, never copied)."""
    return {"name": t.name, "category": t.category, "severity": t.severity, "title": t.title, "active": t.active}


def _template_to_dict(t: FindingTemplate) -> dict:
    return {
        "id": t.id,
        "name": t.name,
        "category": t.category,
        "severity": t.severity,
        "title": t.title,
        "description": t.description or "",
        "impact": t.impact or "",
        "recommendations": t.recommendations or "",
        "active": t.active,
        "created_at": t.created_at.isoformat() if t.created_at else None,
    }


@auth_bp.route("/api/admin/templates", methods=["GET"])
@require_role("admin")
def list_templates():
    """List finding templates. Supports ?active=true to filter only active templates."""
    query = db.select(FindingTemplate).order_by(FindingTemplate.created_at)

    # Support filtering by active status
    active_filter = request.args.get("active", "").lower()
    if active_filter == "true":
        query = query.where(FindingTemplate.active.is_(True))
    elif active_filter == "false":
        query = query.where(FindingTemplate.active.is_(False))

    templates = db.session.execute(query).scalars().all()
    return jsonify([_template_to_dict(t) for t in templates])


@auth_bp.route("/api/templates/active", methods=["GET"])
@require_role("viewer")
def list_active_templates():
    """Read-only list of active organisation finding templates for any signed-in role.

    `GET /api/admin/templates` is admin-only (it is the management API), so editors
    never saw the org templates in the Findings template dropdown. This endpoint
    exposes the same read-only data without any write access.
    """
    query = (
        db.select(FindingTemplate)
        .where(FindingTemplate.active.is_(True))
        .order_by(FindingTemplate.created_at)
    )
    templates = db.session.execute(query).scalars().all()
    return jsonify([_template_to_dict(t) for t in templates])


@auth_bp.route("/api/admin/templates/<int:template_id>", methods=["GET"])
@require_role("admin")
def get_template(template_id: int):
    """Get a single finding template by ID."""
    template = db.session.get(FindingTemplate, template_id)
    if not template:
        return jsonify({"error": "Not found"}), 404

    return jsonify({
        "id": template.id,
        "name": template.name,
        "category": template.category,
        "severity": template.severity,
        "title": template.title,
        "description": template.description or "",
        "impact": template.impact or "",
        "recommendations": template.recommendations or "",
        "active": template.active,
        "created_at": template.created_at.isoformat() if template.created_at else None,
    })


@auth_bp.route("/api/admin/templates", methods=["POST"])
@require_role("admin")
def create_template():
    """Create a new finding template."""
    data = request.get_json(silent=True) or {}

    name = (data.get("name") or "").strip()
    category = (data.get("category") or "").upper().strip()
    severity = (data.get("severity") or "").lower().strip()
    title = (data.get("title") or "").strip()
    description = (data.get("description") or "").strip()
    impact = (data.get("impact") or "").strip()
    recommendations = (data.get("recommendations") or "").strip()

    # Validation
    if not name:
        return _error("Name is required", "template_name_empty", 400)
    if not category or category not in _VALID_CATEGORIES:
        return _error(f"Category must be one of: {', '.join(sorted(_VALID_CATEGORIES))}", "template_invalid_category", 400)
    if not severity or severity not in _VALID_SEVERITIES:
        return _error(f"Severity must be one of: {', '.join(sorted(_VALID_SEVERITIES))}", "template_invalid_severity", 400)
    if not title:
        return _error("Title is required", "template_title_empty", 400)
    if len(name) > _TEMPLATE_LIMITS["name"]:
        return _too_long("name")
    if len(title) > _TEMPLATE_LIMITS["title"]:
        return _too_long("title")

    # Check for duplicate name
    existing = db.session.execute(
        db.select(FindingTemplate).where(FindingTemplate.name == name)
    ).scalar_one_or_none()
    if existing:
        return _error("Template with this name already exists", "template_name_taken", 409)

    template = FindingTemplate(
        name=name,
        category=category,
        severity=severity,
        title=title,
        description=description or None,
        impact=impact or None,
        recommendations=recommendations or None,
        active=True,
        created_at=datetime.now(UTC),
    )
    db.session.add(template)
    db.session.commit()
    record_event("template.create", "template", template.id, details={"after": _template_audit_state(template)})

    return jsonify({
        "id": template.id,
        "name": template.name,
        "category": template.category,
        "severity": template.severity,
        "title": template.title,
        "description": template.description or "",
        "impact": template.impact or "",
        "recommendations": template.recommendations or "",
        "active": template.active,
        "created_at": template.created_at.isoformat(),
    }), 201


@auth_bp.route("/api/admin/templates/<int:template_id>", methods=["PATCH"])
@require_role("admin")
def update_template(template_id: int):
    """Update an existing finding template."""
    template = db.session.get(FindingTemplate, template_id)
    if not template:
        return jsonify({"error": "Not found"}), 404

    data = request.get_json(silent=True) or {}
    before = _template_audit_state(template)
    before_texts = {k: getattr(template, k) for k in _TEMPLATE_TEXT_FIELDS}

    # Update fields if provided
    if "name" in data:
        name = (data["name"] or "").strip()
        if not name:
            return _error("Name cannot be empty", "template_name_empty", 400)
        if len(name) > _TEMPLATE_LIMITS["name"]:
            return _too_long("name")
        # Check for duplicate name (excluding current template)
        existing = db.session.execute(
            db.select(FindingTemplate).where(
                FindingTemplate.name == name,
                FindingTemplate.id != template_id
            )
        ).scalar_one_or_none()
        if existing:
            return _error("Template with this name already exists", "template_name_taken", 409)
        template.name = name

    if "category" in data:
        category = (data["category"] or "").upper().strip()
        if category not in _VALID_CATEGORIES:
            return _error(f"Category must be one of: {', '.join(sorted(_VALID_CATEGORIES))}", "template_invalid_category", 400)
        template.category = category

    if "severity" in data:
        severity = (data["severity"] or "").lower().strip()
        if severity not in _VALID_SEVERITIES:
            return _error(f"Severity must be one of: {', '.join(sorted(_VALID_SEVERITIES))}", "template_invalid_severity", 400)
        template.severity = severity

    if "title" in data:
        title = (data["title"] or "").strip()
        if not title:
            return _error("Title cannot be empty", "template_title_empty", 400)
        if len(title) > _TEMPLATE_LIMITS["title"]:
            return _too_long("title")
        template.title = title

    if "description" in data:
        template.description = (data["description"] or "").strip() or None

    if "impact" in data:
        template.impact = (data["impact"] or "").strip() or None

    if "recommendations" in data:
        template.recommendations = (data["recommendations"] or "").strip() or None

    if "active" in data:
        template.active = bool(data["active"])

    after = _template_audit_state(template)
    changed = [k for k in after if before[k] != after[k]]
    changed += [k for k in _TEMPLATE_TEXT_FIELDS if before_texts[k] != getattr(template, k)]
    db.session.commit()
    if changed:
        scalars = [k for k in changed if k in after]
        record_event(
            "template.toggle" if changed == ["active"] else "template.update",
            "template", template.id,
            details={"name": template.name, "changed": changed,
                     "before": {k: before[k] for k in scalars}, "after": {k: after[k] for k in scalars}},
        )

    return jsonify({
        "id": template.id,
        "name": template.name,
        "category": template.category,
        "severity": template.severity,
        "title": template.title,
        "description": template.description or "",
        "impact": template.impact or "",
        "recommendations": template.recommendations or "",
        "active": template.active,
        "created_at": template.created_at.isoformat(),
    })


@auth_bp.route("/api/admin/templates/<int:template_id>", methods=["DELETE"])
@require_role("admin")
def delete_template(template_id: int):
    """Delete a finding template."""
    template = db.session.get(FindingTemplate, template_id)
    if not template:
        return jsonify({"error": "Not found"}), 404

    before = _template_audit_state(template)
    deleted_id = template.id
    db.session.delete(template)
    db.session.commit()
    record_event("template.delete", "template", deleted_id, details={"before": before})
    return jsonify({"success": True})

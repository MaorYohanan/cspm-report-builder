"""Google OAuth authentication and user management endpoints."""
from __future__ import annotations

import logging
import os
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
from backend.services.audit_service import record_event
from backend.services.auth_service import get_or_create_user, require_role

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


def _admin_count() -> int:
    return db.session.execute(
        db.select(db.func.count()).select_from(User).where(User.role == "admin")
    ).scalar() or 0


# ---------------------------------------------------------------------------
# OAuth flow
# ---------------------------------------------------------------------------


@auth_bp.route("/auth/login")
def login():
    """Sign-in page with a single "Sign in with Google" action (starts at /auth/google)."""
    if not os.environ.get("GOOGLE_CLIENT_ID") or session.get("user_email"):
        return redirect("/")
    resp = make_response(render_template("login.html"))
    resp.headers["Cache-Control"] = "no-store"  # Back after signing in must not show a stale sign-in page
    return resp


@auth_bp.route("/auth/google")
def google():
    """Start the Google OAuth redirect (the callback URL is unchanged).

    prompt=select_account: Google always shows its account picker, so a user refused for signing in with the wrong
    account can pick another one instead of being signed in silently with the same account again."""
    if not os.environ.get("GOOGLE_CLIENT_ID"):
        return redirect("/")
    redirect_uri = url_for("auth.callback", _external=True)
    return oauth.google.authorize_redirect(redirect_uri, prompt="select_account")


@auth_bp.route("/auth/callback")
def callback():
    try:
        token = oauth.google.authorize_access_token()
    except Exception:
        _log.exception("OAuth callback error")
        return redirect(url_for("auth.error", reason="invalid"))
    userinfo = token.get("userinfo", {})
    email = (userinfo.get("email") or "").lower().strip()

    if not email or not userinfo.get("email_verified"):
        return redirect(url_for("auth.error", reason="invalid"))

    # Gate 1: domain whitelist
    allowed_domain = os.environ.get("ALLOWED_DOMAIN", "").strip().lower()
    if allowed_domain and not email.endswith(f"@{allowed_domain}"):
        return redirect(url_for("auth.error", reason="domain"))

    # Gate 2: DB whitelist + bootstrap
    user = get_or_create_user(email)
    if user is None:
        return redirect(url_for("auth.error", reason="unauthorized"))

    session.permanent = True
    session["user_email"] = user.email
    session["user_role"] = user.role
    session["user_id"] = user.id
    return redirect("/")


@auth_bp.route("/auth/logout")
def logout():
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
    email = session.get("user_email")
    role = session.get("user_role")
    oauth_enabled = bool(os.environ.get("GOOGLE_CLIENT_ID"))
    if not oauth_enabled:
        return jsonify({"oauth_enabled": False, "authenticated": True})
    if not email:
        return jsonify({"oauth_enabled": True, "authenticated": False}), 401
    return jsonify({"oauth_enabled": True, "authenticated": True, "email": email, "role": role})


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
         "created_at": u.created_at.isoformat() if u.created_at else None}
        for u in users
    ])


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

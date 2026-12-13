from __future__ import annotations

import logging
import re
import unicodedata
import uuid
from datetime import UTC, datetime

from flask import Blueprint, jsonify, request
from sqlalchemy.exc import IntegrityError

from backend.database import db
from backend.models import Finding, Product, ProductMemoryEntry, ReportSnapshot
from backend.scan_state import scan_jobs as _scan_jobs, scan_jobs_lock as _scan_jobs_lock
from backend.services.audit_service import record_event
from backend.services.auth_service import require_role
from backend.services import rate_limit as _rate_limit
from backend.services.input_validation import clean_severity, sanitize_evidence

_log = logging.getLogger(__name__)
products_bp = Blueprint("products", __name__)

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

_MAX_MEMORY_ENTRIES = 2000
_MAX_SUBSCRIPTION_LEN = 200
_MAX_TITLE_LEN = 500
_MAX_REASON_LEN = 1000
_MAX_RULE_KEY_LEN = 300  # BL-24: ProductMemoryEntry.rule_key column width
_MEMORY_SOURCES = ("excepted", "deleted", "temp_excepted", "acknowledged")


def _exception_kind(exc):
    """BL-23: denormalised exception kind.

    NULL = legacy exception / 'exclude' (stays in the PDF with a banner);
    'acknowledge' = hidden entirely from the PDF and the risk score.
    """
    if isinstance(exc, dict) and exc.get("active") and exc.get("kind") == "acknowledge":
        return "acknowledge"
    return None

# ---------------------------------------------------------------------------
# Pure helpers (unchanged — also imported directly by tests)
# ---------------------------------------------------------------------------

def _safe_param(value: str) -> str | None:
    """Return the stripped value, or None when it holds a path separator, '..' or a NUL (audit DATA-12: reject, never
    rewrite, so ``a/../b`` can no longer silently turn into another product's id). Callers answer 400 on a falsy result."""
    if not isinstance(value, str):
        return None
    if "\x00" in value or "/" in value or "\\" in value or ".." in value:
        return None
    return value.strip() or None


def _valid_version_str(ver: str) -> bool:
    r"""Return True only when *ver* matches ``^\d+\.\d+$``."""
    return bool(re.match(r"^\d+\.\d+$", ver))


# Environments a version can scan (the four stages of the report Details). '' = none / unspecified (every version from before the column).
ENVIRONMENTS = ("prod", "preprod", "dev", "test")


def _norm_env(value) -> str | None:
    """'' for a missing / blank value, the lower-case stage for a valid one, None for anything else (the caller answers 400)."""
    if value is None:
        return ""
    if not isinstance(value, str):
        return None
    v = value.strip().lower()
    if v == "":
        return ""
    return v if v in ENVIRONMENTS else None


_HEBREW_TABLE: dict[str, str] = {
    "א": "a",
    "ב": "b",
    "ג": "g",
    "ד": "d",
    "ה": "h",
    "ו": "v",
    "ז": "z",
    "ח": "ch",
    "ט": "t",
    "י": "y",
    "כ": "k",
    "ך": "k",
    "ל": "l",
    "מ": "m",
    "ם": "m",
    "נ": "n",
    "ן": "n",
    "ס": "s",
    "ע": "a",
    "פ": "p",
    "ף": "p",
    "צ": "ts",
    "ץ": "ts",
    "ק": "k",
    "ר": "r",
    "ש": "sh",
    "שׁ": "sh",
    "שׂ": "s",
    "ת": "t",
}


def _slugify(name: str) -> str:
    """Convert an arbitrary product name into a URL-safe ASCII slug."""
    result_chars: list[str] = []
    i = 0
    while i < len(name):
        two = name[i : i + 2]
        if two in _HEBREW_TABLE:
            result_chars.append(_HEBREW_TABLE[two])
            i += 2
            continue
        one = name[i]
        if one in _HEBREW_TABLE:
            result_chars.append(_HEBREW_TABLE[one])
        else:
            result_chars.append(one)
        i += 1
    slug = "".join(result_chars)

    slug = unicodedata.normalize("NFD", slug)
    slug = "".join(c for c in slug if unicodedata.category(c) != "Mn" and ord(c) < 128)
    slug = slug.lower()
    slug = slug.replace(" ", "-").replace("_", "-")
    slug = re.sub(r"[^a-z0-9-]", "", slug)
    slug = re.sub(r"-{2,}", "-", slug)
    slug = slug.strip("-")
    slug = slug[:100]

    if not slug:
        slug = f"product-{uuid.uuid4().hex[:8]}"

    return slug


from backend.utils import compute_risk_score as _compute_risk_score


def _contains_traversal(value: str) -> bool:
    return "../" in value or "..\\" in value or "\x00" in value


def _validate_product_fields(data: dict, require_all: bool = True) -> tuple[dict | None, tuple | None]:
    REQUIRED_FIELDS = ["name", "owner", "ownerEmail", "env", "subscriptionIds"]

    if require_all:
        for field in REQUIRED_FIELDS:
            if field not in data:
                return None, (jsonify({"error": f"Missing required field: {field}"}), 400)

    cleaned: dict = {}

    for key, val in data.items():
        if isinstance(val, str) and _contains_traversal(val):
            return None, (jsonify({"error": f"Invalid field value: {key}"}), 400)
        if isinstance(val, list):
            for item in val:
                if isinstance(item, str) and _contains_traversal(item):
                    return None, (jsonify({"error": f"Invalid field value: {key}"}), 400)

    if "name" in data:
        name = data["name"]
        if not isinstance(name, str) or len(name) > 100:
            return None, (jsonify({"error": "name: must be a string of max 100 characters"}), 400)
        cleaned["name"] = name

    if "owner" in data:
        owner = data["owner"]
        if not isinstance(owner, str) or len(owner) > 100:
            return None, (jsonify({"error": "owner: must be a string of max 100 characters"}), 400)
        cleaned["owner"] = owner

    if "ownerEmail" in data:
        email = data["ownerEmail"]
        if not isinstance(email, str) or "@" not in email or len(email) > 254:
            return None, (jsonify({"error": "ownerEmail: must be a valid email address of max 254 characters"}), 400)
        cleaned["ownerEmail"] = email

    if "env" in data:
        env = data["env"]
        if not isinstance(env, str) or len(env) > 100:
            return None, (jsonify({"error": "env: must be a string of max 100 characters"}), 400)
        cleaned["env"] = env

    if "subscriptionIds" in data:
        subs = data["subscriptionIds"]
        if not isinstance(subs, list) or len(subs) < 1 or len(subs) > 50:
            return None, (jsonify({"error": "subscriptionIds: must be a non-empty array of 1-50 items"}), 400)
        for item in subs:
            if not isinstance(item, str) or len(item) > 100:
                return None, (
                    jsonify({"error": "subscriptionIds: each item must be a string of max 100 characters"}),
                    400,
                )
        cleaned["subscriptionIds"] = subs

    if "scanFrequency" in data:
        freq = data["scanFrequency"]
        if freq not in ("monthly", "quarterly", "annual"):
            return None, (jsonify({"error": "scanFrequency: must be monthly, quarterly, or annual"}), 400)
        cleaned["scanFrequency"] = freq

    return cleaned, None


# ---------------------------------------------------------------------------
# ORM helpers
# ---------------------------------------------------------------------------

def _unique_slug(base: str) -> str:
    """Return *base* if no Product with that id exists; else try ``{base}-2`` … ``{base}-99``."""
    if not db.session.get(Product, base):
        return base
    for suffix in range(2, 100):
        candidate = f"{base}-{suffix}"
        if not db.session.get(Product, candidate):
            return candidate
    raise ValueError("Slug namespace exhausted")


def _latest_snapshot(product_id: str, environment: str | None = None) -> ReportSnapshot | None:
    """Return the highest-versioned ReportSnapshot for a product, or None.

    Snapshots are always inserted with increasing version numbers, so the
    highest id is the latest version. Using ORDER BY id DESC avoids loading
    all rows into Python for sorting.

    ``environment`` None = across every environment (the product's newest snapshot, what the denormalised latest_* fields show);
    a value ('' included) = the newest snapshot of that environment only (versions are numbered per environment).
    """
    q = ReportSnapshot.query.filter_by(product_id=product_id)
    if environment is not None:
        q = q.filter_by(environment=environment)
    return q.order_by(ReportSnapshot.id.desc()).first()


def _find_snapshot(product_id: str, ver: str, env_arg: str | None):
    """The snapshot a ``/versions/<ver>[?env=]`` address names: ``(snapshot, None)`` or ``(None, (json, status))``.

    ``env_arg`` None (no ``env`` query parameter) keeps every old address working: the only version with that number; when several
    environments hold the number the answer is 400 ``ambiguous`` (never a silent pick). ``env`` given = exactly that environment ('' = none).
    """
    if env_arg is not None:
        env = _norm_env(env_arg)
        if env is None:
            return None, (jsonify({"error": "Invalid environment"}), 400)
        snap = ReportSnapshot.query.filter_by(product_id=product_id, version=ver, environment=env).first()
    else:
        rows = ReportSnapshot.query.filter_by(product_id=product_id, version=ver).limit(2).all()
        if len(rows) > 1:
            return None, (jsonify({"error": "ambiguous", "message": "More than one environment has this version: pass ?env="}), 400)
        snap = rows[0] if rows else None
    if snap is None:
        return None, (jsonify({"error": "Version not found"}), 404)
    return snap, None


def _fmt_dt(dt: datetime | None) -> str | None:
    if dt is None:
        return None
    return dt.strftime("%Y-%m-%dT%H:%M:%SZ")


def _snapshot_to_dict(snapshot: ReportSnapshot) -> dict:
    """Reconstruct the full snapshot payload the frontend expects."""
    result = dict(snapshot.snapshot_data or {})
    # Server-only scan bookkeeping (_scan_status/_scan_total/_scan_error,
    # _unmatched_memory) must not leak into version payloads. get_scan_status
    # reads the raw snapshot_data, not this function, so polling is unaffected.
    for k in [k for k in result if k.startswith("_scan_") or k == "_unmatched_memory"]:
        result.pop(k, None)
    result["findings"] = [f.finding_data for f in snapshot.findings]
    result["version"] = snapshot.version
    result["environment"] = snapshot.environment or ""
    result["reportVersion"] = snapshot.report_version
    result["versionNotes"] = snapshot.version_notes
    result["versionType"] = snapshot.version_type
    result["status"] = snapshot.status
    result["savedAt"] = _fmt_dt(snapshot.saved_at)
    result["publishedAt"] = _fmt_dt(snapshot.published_at)
    result["riskScore"] = snapshot.risk_score
    return result


def _version_summary(snapshot: ReportSnapshot) -> dict:
    return {
        "version": snapshot.version,
        "environment": snapshot.environment or "",
        "reportVersion": snapshot.report_version,
        "versionNotes": snapshot.version_notes,
        "versionType": snapshot.version_type,
        "status": snapshot.status,
        "savedAt": _fmt_dt(snapshot.saved_at),
        "publishedAt": _fmt_dt(snapshot.published_at),
        "riskScore": snapshot.risk_score,
    }


def _next_version(product_id: str, requested_type: str, environment: str = "") -> str:
    """Compute the next version string, numbered within one (product, environment)."""
    latest = _latest_snapshot(product_id, environment)

    if latest is None:
        return "1.0"

    if requested_type == "draft":
        return latest.version

    if latest.status != "published":
        return latest.version

    parts = latest.version.split(".")
    try:
        major, minor = int(parts[0]), int(parts[1])
    except (ValueError, IndexError):
        return "1.0"

    if requested_type == "major":
        return f"{major + 1}.0"
    else:
        if minor + 1 >= 10:
            return f"{major + 1}.0"
        return f"{major}.{minor + 1}"


def _refresh_product_latest(product: Product) -> None:
    """Update the denormalized latest_version / latest_risk_score on *product*."""
    latest = _latest_snapshot(product.id)
    if latest is None:
        product.latest_version = None
        product.latest_risk_score = None
    else:
        product.latest_version = latest.version
        product.latest_risk_score = latest.risk_score


# ---------------------------------------------------------------------------
# Product CRUD endpoints
# ---------------------------------------------------------------------------

@products_bp.route("/api/products", methods=["GET"])
@require_role("viewer")
def list_products():
    products = Product.query.order_by(Product.name).all()
    # Item h: which environments each product has versions in, and which of them hold an open draft (one query for all products).
    envs: dict[str, set] = {}
    draft_envs: dict[str, set] = {}
    for pid, env, status in db.session.query(ReportSnapshot.product_id, ReportSnapshot.environment, ReportSnapshot.status).distinct().all():
        if env:
            envs.setdefault(pid, set()).add(env)
        if status == "draft":
            draft_envs.setdefault(pid, set()).add(env or "")
    result = []
    for p in products:
        latest = _latest_snapshot(p.id)
        last_checked = _fmt_dt(latest.saved_at) if latest else None
        result.append({
            "id": p.id,
            "name": p.name,
            "owner": p.owner,
            "env": p.env,
            # The named environments the product has versions in, and the environments ('' = none) that hold an open draft.
            "environments": sorted(envs.get(p.id, ())),
            "draftEnvironments": sorted(draft_envs.get(p.id, ())),
            "latestVersion": p.latest_version,
            "latestRiskScore": p.latest_risk_score if p.latest_version is not None else 0,
            "lastChecked": last_checked,
        })
    return jsonify(result), 200


@products_bp.route("/api/products", methods=["POST"])
@require_role("editor")
def create_product():
    data = request.get_json(silent=True) or {}

    cleaned, err = _validate_product_fields(data, require_all=True)
    if err is not None:
        return err

    base_slug = _slugify(cleaned["name"])
    try:
        slug = _unique_slug(base_slug)
    except ValueError:
        return jsonify({"error": "Slug namespace exhausted"}), 409

    product = Product(
        id=slug,
        name=cleaned["name"],
        owner=cleaned["owner"],
        owner_email=cleaned["ownerEmail"],
        env=cleaned["env"],
        subscription_ids=cleaned["subscriptionIds"],
        scan_frequency=cleaned.get("scanFrequency", "quarterly"),
        created_at=datetime.now(UTC),
    )
    db.session.add(product)
    try:
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        return jsonify({"error": "מוצר בשם זה כבר קיים"}), 409

    return jsonify(_product_to_dict(product)), 201


def _product_to_dict(p: Product) -> dict:
    return {
        "id": p.id,
        "name": p.name,
        "owner": p.owner,
        "ownerEmail": p.owner_email,
        "env": p.env,
        "subscriptionIds": p.subscription_ids,
        "scanFrequency": p.scan_frequency,
        "createdAt": _fmt_dt(p.created_at),
        "latestVersion": p.latest_version,
        "latestRiskScore": p.latest_risk_score,
    }


@products_bp.route("/api/products/<product_id>", methods=["GET"])
@require_role("viewer")
def get_product(product_id: str):
    safe_id = _safe_param(product_id)
    if not safe_id:
        return jsonify({"error": "Invalid parameter"}), 400

    product = db.session.get(Product, safe_id)
    if product is None:
        return jsonify({"error": "Product not found"}), 404

    return jsonify(_product_to_dict(product)), 200


@products_bp.route("/api/products/<product_id>", methods=["PUT"])
@require_role("editor")
def update_product(product_id: str):
    safe_id = _safe_param(product_id)
    if not safe_id:
        return jsonify({"error": "Invalid parameter"}), 400

    product = db.session.get(Product, safe_id)
    if product is None:
        return jsonify({"error": "Product not found"}), 404

    data = request.get_json(silent=True) or {}

    cleaned, err = _validate_product_fields(data, require_all=False)
    if err is not None:
        return err

    if "name" in cleaned:
        product.name = cleaned["name"]
    if "owner" in cleaned:
        product.owner = cleaned["owner"]
    if "ownerEmail" in cleaned:
        product.owner_email = cleaned["ownerEmail"]
    if "env" in cleaned:
        product.env = cleaned["env"]
    if "subscriptionIds" in cleaned:
        product.subscription_ids = cleaned["subscriptionIds"]
    if "scanFrequency" in cleaned:
        product.scan_frequency = cleaned["scanFrequency"]

    db.session.commit()
    return jsonify(_product_to_dict(product)), 200


@products_bp.route("/api/products/<product_id>", methods=["DELETE"])
@require_role("admin")
def delete_product(product_id: str):
    safe_id = _safe_param(product_id)
    if not safe_id:
        return jsonify({"error": "Invalid parameter"}), 400

    product = db.session.get(Product, safe_id)
    if product is None:
        return jsonify({"error": "Product not found"}), 404

    product_name = product.name
    db.session.delete(product)
    db.session.commit()
    record_event("product.delete", "product", safe_id, product_id=safe_id, details={"name": product_name})
    return jsonify({"deleted": True, "id": safe_id}), 200


# ---------------------------------------------------------------------------
# Version endpoints
# ---------------------------------------------------------------------------

@products_bp.route("/api/products/<product_id>/versions", methods=["GET"])
@require_role("viewer")
def list_versions(product_id: str):
    safe_id = _safe_param(product_id)
    if not safe_id:
        return jsonify({"error": "Invalid parameter"}), 400

    if not db.session.get(Product, safe_id):
        return jsonify({"error": "Product not found"}), 404

    rows = (
        db.session.query(
            ReportSnapshot.id,
            ReportSnapshot.version,
            ReportSnapshot.environment,
            ReportSnapshot.report_version,
            ReportSnapshot.status,
            ReportSnapshot.saved_at,
            ReportSnapshot.published_at,
            ReportSnapshot.risk_score,
            ReportSnapshot.version_notes,
            ReportSnapshot.version_type,
        )
        .filter_by(product_id=safe_id)
        .order_by(ReportSnapshot.saved_at.desc())
        .all()
    )
    return jsonify([
        {
            "version": row.version,
            "environment": row.environment or "",
            "reportVersion": row.report_version,
            "versionNotes": row.version_notes,
            "versionType": row.version_type,
            "status": row.status,
            "savedAt": _fmt_dt(row.saved_at),
            "publishedAt": _fmt_dt(row.published_at),
            "riskScore": row.risk_score,
        }
        for row in rows
    ]), 200


@products_bp.route("/api/products/<product_id>/versions", methods=["POST"])
@require_role("editor")
def save_version(product_id: str):
    safe_id = _safe_param(product_id)
    if not safe_id:
        return jsonify({"error": "Invalid parameter"}), 400

    if not db.session.get(Product, safe_id):
        return jsonify({"error": "Product not found"}), 404

    # Read and size-check the raw body BEFORE calling get_json() so the guard
    # is never dead (Flask buffers the body on first read; cache=True ensures
    # the same bytes are available to get_json() immediately after).
    raw_body = request.get_data(cache=True)
    if len(raw_body) > 50 * 1024 * 1024:
        return jsonify({"error": "Snapshot too large"}), 413

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Request body must be a JSON object"}), 400

    for field in ("type", "notes", "snapshot"):
        if field not in data:
            return jsonify({"error": f"Missing required field: {field}"}), 400

    version_type = data["type"]
    if version_type not in ("major", "minor", "draft"):
        return jsonify({"error": "type: must be 'major', 'minor', or 'draft'"}), 400

    notes = data["notes"]
    snapshot = data["snapshot"]

    # Versions are numbered per (product, environment); omitted = '' (none), the behaviour from before the column.
    environment = _norm_env(data.get("environment"))
    if environment is None:
        return jsonify({"error": "environment: must be one of " + ", ".join(ENVIRONMENTS) + " or empty"}), 400

    if not isinstance(snapshot, dict):
        return jsonify({"error": "snapshot: must be an object"}), 400

    # notes: text only. Anything else is ignored (stored as empty), a long text is cut.
    if not isinstance(notes, str):
        notes = ""
    if _contains_traversal(notes):
        return jsonify({"error": "Invalid field value: notes"}), 400
    if len(notes) > _MAX_REASON_LEN:
        notes = notes[:_MAX_REASON_LEN]

    if not isinstance(snapshot.get("findings", []), list):
        return jsonify({"error": "snapshot.findings: must be a list"}), 400

    latest = _latest_snapshot(safe_id, environment)
    latest_status = latest.status if latest else None

    if version_type == "draft":
        if latest is None or latest_status != "draft":
            return jsonify({"error": "אין טיוטה לעדכון"}), 400
    else:
        if latest_status == "draft":
            return jsonify({
                "error": "יש לפרסם או למחוק את הטיוטה הקיימת לפני יצירת גרסה חדשה"
            }), 409

    version_str = _next_version(safe_id, version_type, environment)
    risk_score = _compute_risk_score(snapshot)
    now = datetime.now(UTC)

    # report_version is String(20): a non-text or over-long value falls back to / is cut to fit.
    report_version = "1.0"
    if isinstance(snapshot.get("meta"), dict):
        rv = snapshot["meta"].get("reportVersion", "1.0")
        report_version = (rv.strip()[:20] if isinstance(rv, str) else "") or "1.0"

    findings_list = snapshot.get("findings", [])
    # Evidence is images only: anything that is not a png/jpeg/gif/webp base64 data URL is dropped (audit L10).
    sanitize_evidence(findings_list)
    # Top-level keys starting with "_" are server bookkeeping (_scan_status, ...): never accepted from a client (audit L9).
    snapshot_data = {k: v for k, v in snapshot.items() if k != "findings" and not str(k).startswith("_")}

    if version_type == "draft" and latest is not None:
        # Overwrite the existing draft snapshot
        snap = latest
        # Server-owned "_" keys (_scan_status, ...) of the existing draft survive the overwrite; the client's own are dropped above.
        existing = snap.snapshot_data if isinstance(snap.snapshot_data, dict) else {}
        snapshot_data.update({k: v for k, v in existing.items() if str(k).startswith("_")})
        snap.version_notes = notes
        snap.risk_score = risk_score
        snap.saved_at = now
        snap.report_version = report_version
        snap.snapshot_data = snapshot_data
        # Replace findings
        Finding.query.filter_by(snapshot_id=snap.id).delete()
        for fd in findings_list:
            if isinstance(fd, dict):
                exc = fd.get("exception")
                db.session.add(Finding(
                    snapshot_id=snap.id,
                    severity=clean_severity(fd.get("severity")),
                    exception_active=bool(isinstance(exc, dict) and exc.get("active")),
                    exception_kind=_exception_kind(exc),
                    finding_data=fd,
                ))
    else:
        snap = ReportSnapshot(
            product_id=safe_id,
            version=version_str,
            environment=environment,
            report_version=report_version,
            version_notes=notes,
            version_type=version_type,
            status="draft",
            saved_at=now,
            published_at=None,
            risk_score=risk_score,
            snapshot_data=snapshot_data,
        )
        db.session.add(snap)
        db.session.flush()  # assign snap.id before inserting findings
        for fd in findings_list:
            if isinstance(fd, dict):
                exc = fd.get("exception")
                db.session.add(Finding(
                    snapshot_id=snap.id,
                    severity=clean_severity(fd.get("severity")),
                    exception_active=bool(isinstance(exc, dict) and exc.get("active")),
                    exception_kind=_exception_kind(exc),
                    finding_data=fd,
                ))

    # Keep denormalized fields on Product in sync
    product = db.session.get(Product, safe_id)
    db.session.flush()
    _refresh_product_latest(product)  # the newest snapshot across environments (display only)

    try:
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        return jsonify({"error": "Version conflict — please retry"}), 409

    return jsonify(_version_summary(snap)), 201


@products_bp.route("/api/products/<product_id>/versions/<ver>", methods=["GET"])
@require_role("viewer")
def get_version(product_id: str, ver: str):
    safe_id = _safe_param(product_id)
    if not safe_id:
        return jsonify({"error": "Invalid parameter"}), 400

    if not _valid_version_str(ver):
        return jsonify({"error": "Invalid version format"}), 400

    if not db.session.get(Product, safe_id):
        return jsonify({"error": "Product not found"}), 404

    snap, err = _find_snapshot(safe_id, ver, request.args.get("env"))
    if err is not None:
        return err

    return jsonify(_snapshot_to_dict(snap)), 200


@products_bp.route("/api/products/<product_id>/versions/<ver>", methods=["DELETE"])
@require_role("admin")
def delete_version(product_id: str, ver: str):
    safe_id = _safe_param(product_id)
    if not safe_id:
        return jsonify({"error": "Invalid parameter"}), 400

    if not _valid_version_str(ver):
        return jsonify({"error": "Invalid version format"}), 400

    if not db.session.get(Product, safe_id):
        return jsonify({"error": "Product not found"}), 404

    snap, err = _find_snapshot(safe_id, ver, request.args.get("env"))
    if err is not None:
        return err

    if snap.status == "published":
        return jsonify({"error": "Cannot delete a published version"}), 409

    # Block deletion if ANY scan for this product is currently running.
    # A background scan holds the SQLite write lock repeatedly while batch-committing
    # findings; a concurrent DELETE on the same findings table will time out waiting
    # for the lock.  Check in-memory jobs first (fast), fall back to the DB for
    # multi-worker deployments where the scan may be running in a different process.
    _MAX_SCAN_AGE_SECONDS = 600  # 10 minutes — interrupted scans leave stale "fetching" markers
    with _scan_jobs_lock:
        scan_running = any(
            j.get("product_id") == safe_id and j.get("status") == "fetching"
            for j in _scan_jobs.values()
        )
    if not scan_running:
        # DB fallback: any snapshot for this product whose _scan_status is "fetching"
        # AND whose saved_at is recent enough to represent an active scan.  Without the
        # staleness guard, a crash/restart leaves the flag stuck forever and blocks all
        # future deletes on the same product.
        now = datetime.now(UTC)
        all_snaps = ReportSnapshot.query.filter_by(product_id=safe_id).all()
        for s in all_snaps:
            if (s.snapshot_data or {}).get("_scan_status") != "fetching":
                continue
            if s.saved_at is None:
                continue  # no creation timestamp — treat as stale
            saved_at = s.saved_at if s.saved_at.tzinfo else s.saved_at.replace(tzinfo=UTC)
            if (now - saved_at).total_seconds() < _MAX_SCAN_AGE_SECONDS:
                scan_running = True
                break
    if scan_running:
        return jsonify({"error": "סריקה פעילה — המתן לסיומה לפני מחיקה"}), 409

    summary = _version_summary(snap)
    snap_status = snap.status

    # Bulk-delete findings first to avoid issuing thousands of individual
    # row-level DELETEs via SQLAlchemy's cascade, which holds the write lock
    # for the entire duration.
    Finding.query.filter_by(snapshot_id=snap.id).delete(synchronize_session=False)
    db.session.delete(snap)

    product = db.session.get(Product, safe_id)
    _refresh_product_latest(product)

    db.session.commit()
    record_event("version.delete", "version", ver, product_id=safe_id,
                 details={"version": ver, "status": snap_status})
    return jsonify(summary), 200


_MAX_SCAN_AGE_SECONDS = 600  # 10 minutes: an interrupted scan leaves a stale "fetching" marker


def _snapshot_scan_active(snap: ReportSnapshot) -> bool:
    """True while a background scan is writing into ``snap``: an in-memory job in state "fetching" for that snapshot, or
    (multi-worker fallback) a persisted ``_scan_status == "fetching"`` whose snapshot was saved less than 10 minutes ago."""
    with _scan_jobs_lock:
        job = _scan_jobs.get(snap.id)
        if job is not None and job.get("status") == "fetching":
            return True
    if (snap.snapshot_data or {}).get("_scan_status") == "fetching" and snap.saved_at is not None:
        saved_at = snap.saved_at if snap.saved_at.tzinfo else snap.saved_at.replace(tzinfo=UTC)
        if (datetime.now(UTC) - saved_at).total_seconds() < _MAX_SCAN_AGE_SECONDS:
            return True
    return False


@products_bp.route("/api/products/<product_id>/versions/<ver>/publish", methods=["POST"])
@require_role("editor")
def publish_version(product_id: str, ver: str):
    safe_id = _safe_param(product_id)
    if not safe_id:
        return jsonify({"error": "Invalid parameter"}), 400

    if not _valid_version_str(ver):
        return jsonify({"error": "Invalid version format"}), 400

    if not db.session.get(Product, safe_id):
        return jsonify({"error": "Product not found"}), 404

    snap, err = _find_snapshot(safe_id, ver, request.args.get("env"))
    if err is not None:
        return err

    if snap.status == "published":
        return jsonify({"error": "Version already published"}), 409

    # A running scan would keep writing findings into the snapshot being frozen (audit M10).
    if _snapshot_scan_active(snap):
        return jsonify({"error": "A scan is still running"}), 409

    snap.status = "published"
    snap.published_at = datetime.now(UTC)
    db.session.commit()
    record_event("version.publish", "version", ver, product_id=safe_id,
                 details={"version": ver, "risk_score": snap.risk_score})

    return jsonify(_version_summary(snap)), 200


# ---------------------------------------------------------------------------
# Cross-product exceptions endpoint
# ---------------------------------------------------------------------------

def _latest_published_snapshot(product_id: str) -> ReportSnapshot | None:
    """Return the most recently published ReportSnapshot for a product, or None."""
    return (
        ReportSnapshot.query
        .filter_by(product_id=product_id, status="published")
        .order_by(ReportSnapshot.id.desc())
        .first()
    )


def _latest_published_snapshots(product_id: str) -> list[ReportSnapshot]:
    """The most recently published snapshot of EACH environment of a product (newest first); empty when nothing is published.

    Versions are per environment, so the exceptions of prod must not vanish from the list because dev was published later."""
    rows = (
        ReportSnapshot.query
        .filter_by(product_id=product_id, status="published")
        .order_by(ReportSnapshot.id.desc())
        .all()
    )
    seen: set = set()
    out: list[ReportSnapshot] = []
    for r in rows:
        key = r.environment or ""
        if key not in seen:
            seen.add(key)
            out.append(r)
    return out


@products_bp.route("/api/exceptions", methods=["GET"])
@require_role("viewer")
def list_exceptions():
    try:
        products = Product.query.all()
        result = []
        for p in products:
            snaps = _latest_published_snapshots(p.id)  # one per environment (item h)
            if not snaps:
                result.append({
                    "productName": p.name,
                    "productId": str(p.id),
                    "findingTitle": None,
                    "findingId": None,
                    "severity": None,
                    "category": None,
                    "exceptionReason": None,
                    "kind": None,
                    "publishedAt": None,
                })
            for snap in snaps:
                published_at = _fmt_dt(snap.published_at)
                findings = Finding.query.filter_by(
                    snapshot_id=snap.id, exception_active=True
                ).all()
                for f in findings:
                    fd = f.finding_data or {}
                    exception_reason = (
                        fd.get("exception_reason")
                        or fd.get("exceptionReason")
                        or (fd.get("exception") or {}).get("reason")
                    )
                    exc_obj = fd.get("exception")
                    result.append({
                        "temporary": bool(
                            isinstance(exc_obj, dict) and exc_obj.get("source") == "temp_excepted"
                        ),
                        "productName": p.name,
                        "productId": str(p.id),
                        "findingTitle": fd.get("title"),
                        "findingId": fd.get("id"),
                        "severity": f.severity,
                        "category": fd.get("category"),
                        "exceptionReason": exception_reason,
                        "kind": f.exception_kind or "exclude",
                        "publishedAt": published_at,
                    })

        # Sort: productName asc, then publishedAt desc (None values sort last).
        # ISO-8601 strings are lexicographically equivalent to chronological order,
        # so inverting the string is not needed — a two-pass sort achieves the
        # same result: first by publishedAt descending, then stable-sort by
        # productName ascending.
        result.sort(key=lambda x: x["publishedAt"] or "", reverse=True)
        result.sort(key=lambda x: x["productName"] or "")
        return jsonify(result), 200
    except Exception:
        _log.exception("list_exceptions failed")
        return jsonify({"error": "internal error"}), 500


# ---------------------------------------------------------------------------
# Product Memory endpoints
# ---------------------------------------------------------------------------

# BL-16: Product Memory source -> audit action ("deleted" = a finding removed from the report).
_MEMORY_AUDIT_ACTIONS = {
    "deleted": "finding.delete",
    "excepted": "exception.add",
    "temp_excepted": "exception.temporary",
    "acknowledged": "exception.acknowledge",
}

# BL-16: allowlisted ?reason= markers on DELETE memory/entry (auto-consumed temp / stale drop).
_MEMORY_REMOVE_MARKERS = frozenset({"consumed", "stale_dropped"})


def _memory_key(subscription: str, title: str) -> str:
    return subscription.lower().strip() + "::" + title.lower().strip()


def _memory_to_dict(product_id: str) -> dict:
    """Build the memory response dict from ProductMemoryEntry rows."""
    entries = ProductMemoryEntry.query.filter_by(product_id=product_id).all()
    return {
        "version": 1,
        "entries": {
            _memory_key(e.subscription, e.title): {
                "exception": True,
                "reason": e.reason or "",
                "source": e.source,
                # BL-24: original (normalised) fields so clients can match by rule and drop stale entries
                "subscription": e.subscription,
                "title": e.title,
                "rule_key": e.rule_key,
            }
            for e in entries
        },
    }


@products_bp.route("/api/products/<product_id>/memory", methods=["GET"])
@require_role("viewer")
def get_memory(product_id: str):
    safe_id = _safe_param(product_id)
    if not safe_id:
        return jsonify({"error": "Invalid parameter"}), 400

    if not db.session.get(Product, safe_id):
        return jsonify({"error": "Product not found"}), 404

    return jsonify(_memory_to_dict(safe_id)), 200


@products_bp.route("/api/products/<product_id>/memory/entry", methods=["POST"])
@require_role("editor")
def upsert_memory_entry(product_id: str):
    safe_id = _safe_param(product_id)
    if not safe_id:
        return jsonify({"error": "Invalid parameter"}), 400

    if not db.session.get(Product, safe_id):
        return jsonify({"error": "Product not found"}), 404

    data = request.get_json(silent=True) or {}
    subscription = data.get("subscription", "")
    title = data.get("title", "")
    reason = data.get("reason", "")
    source = data.get("source", "excepted")
    rule_key = data.get("rule_key")

    if not isinstance(subscription, str) or not subscription.strip():
        return jsonify({"error": "subscription: required non-empty string"}), 400
    if not isinstance(title, str) or not title.strip():
        return jsonify({"error": "title: required non-empty string"}), 400
    if len(subscription) > _MAX_SUBSCRIPTION_LEN:
        return jsonify({"error": "subscription: too long"}), 400
    if len(title) > _MAX_TITLE_LEN:
        return jsonify({"error": "title: too long"}), 400
    if not isinstance(reason, str) or len(reason) > _MAX_REASON_LEN:
        reason = ""
    if source not in _MEMORY_SOURCES:
        return jsonify({"error": "source: must be one of " + ", ".join(_MEMORY_SOURCES)}), 400
    if _contains_traversal(subscription) or _contains_traversal(title):
        return jsonify({"error": "Invalid field value"}), 400
    # BL-24: optional stable rule key ("<queryType>|<rule id>"); absent/blank = no key
    if rule_key is not None:
        if not isinstance(rule_key, str):
            return jsonify({"error": "rule_key: must be a string"}), 400
        rule_key = rule_key.lower().strip() or None
        if rule_key is not None:
            if len(rule_key) > _MAX_RULE_KEY_LEN:
                return jsonify({"error": "rule_key: too long"}), 400
            if _contains_traversal(rule_key):
                return jsonify({"error": "Invalid field value"}), 400

    count = ProductMemoryEntry.query.filter_by(product_id=safe_id).count()
    if count >= _MAX_MEMORY_ENTRIES:
        return jsonify({"error": "Memory limit reached"}), 429

    sub_norm = subscription.lower().strip()
    title_norm = title.lower().strip()
    changed = True
    # Two attempts: a concurrent insert of the same (product, subscription, title) makes the first commit fail on the
    # unique constraint; the retry then finds the row and updates it instead (audit DATA-13).
    for attempt in (1, 2):
        existing = ProductMemoryEntry.query.filter_by(
            product_id=safe_id, subscription=sub_norm, title=title_norm,
        ).first()
        changed = True
        if existing:
            changed = existing.reason != reason or existing.source != source
            existing.reason = reason
            existing.source = source
            if rule_key is not None:
                existing.rule_key = rule_key
        else:
            db.session.add(ProductMemoryEntry(
                product_id=safe_id,
                subscription=sub_norm,
                title=title_norm,
                reason=reason,
                source=source,
                rule_key=rule_key,
            ))
        try:
            db.session.commit()
            break
        except IntegrityError:
            db.session.rollback()
            if attempt == 2:
                _log.exception("Memory upsert kept failing for product %s", safe_id)
                return jsonify({"error": "Internal error"}), 500
    if changed:  # BL-16: idempotent re-sends of the same entry are not new actions
        record_event(
            _MEMORY_AUDIT_ACTIONS[source], "finding", title.strip(), product_id=safe_id,
            details={"title": title.strip(), "subscription": subscription.strip(), "source": source,
                     "reason": reason},
        )
    key = _memory_key(subscription, title)
    return jsonify({"ok": True, "key": key}), 200


@products_bp.route("/api/products/<product_id>/memory/entry", methods=["DELETE"])
@require_role("editor")
def delete_memory_entry(product_id: str):
    safe_id = _safe_param(product_id)
    if not safe_id:
        return jsonify({"error": "Invalid parameter"}), 400

    if not db.session.get(Product, safe_id):
        return jsonify({"error": "Product not found"}), 404

    data = request.get_json(silent=True) or {}
    subscription = data.get("subscription", "")
    title = data.get("title", "")

    if not isinstance(subscription, str) or not isinstance(title, str):
        return jsonify({"error": "subscription and title required"}), 400

    # BL-24: optional rule_key, validated like POST (type, strip, length, traversal).
    rule_key = data.get("rule_key")
    if rule_key is not None:
        if not isinstance(rule_key, str):
            return jsonify({"error": "rule_key: must be a string"}), 400
        rule_key = rule_key.lower().strip() or None
        if rule_key is not None:
            if len(rule_key) > _MAX_RULE_KEY_LEN:
                return jsonify({"error": "rule_key: too long"}), 400
            if _contains_traversal(rule_key):
                return jsonify({"error": "rule_key: invalid"}), 400

    # BL-16: optional system marker (query param) for auto-consumed / stale-dropped entries.
    marker = request.args.get("reason")
    if marker is not None and marker not in _MEMORY_REMOVE_MARKERS:
        return jsonify({"error": "reason: must be one of " + ", ".join(sorted(_MEMORY_REMOVE_MARKERS))}), 400

    # BL-31: only a strict boolean true opts in (pipeline-scanned findings, where one finding
    # is stored as one entry per contributing subscription).
    clear_siblings = data.get("clear_siblings") is True

    sub_norm = subscription.lower().strip()
    entry = ProductMemoryEntry.query.filter_by(
        product_id=safe_id,
        subscription=sub_norm,
        title=title.lower().strip(),
    ).first()

    removed_entry = None
    if entry:
        removed_entry = (entry.source, entry.title, entry.subscription)
        # BL-24: entries of the same rule in the same subscription AND of the same memory
        # source (stored under an older title) are cleared too, so an un-excepted finding does
        # not come back from a stale entry. Entries of other sources (deleted / acknowledged /
        # temp) for the same rule are separate decisions and are left alone. Only swept when
        # the exact entry existed.
        entry_source = entry.source
        entry_id = entry.id
        db.session.delete(entry)
        if rule_key and sub_norm:
            ProductMemoryEntry.query.filter(
                ProductMemoryEntry.product_id == safe_id,
                ProductMemoryEntry.subscription == sub_norm,
                ProductMemoryEntry.rule_key == rule_key,
                ProductMemoryEntry.source == entry_source,
                ProductMemoryEntry.id != entry_id,
            ).delete(synchronize_session=False)
        if clear_siblings:
            # BL-31: the finding shrank (e.g. 2 subscriptions -> 1), so the sibling entries the
            # pipeline fan-out wrote under other subscriptions are the same decision: clear
            # them too (same product + source, same rule key, else same title).
            sibling_q = ProductMemoryEntry.query.filter(
                ProductMemoryEntry.product_id == safe_id,
                ProductMemoryEntry.source == entry_source,
                ProductMemoryEntry.id != entry_id,
            )
            if rule_key:
                sibling_q = sibling_q.filter(ProductMemoryEntry.rule_key == rule_key)
            else:
                sibling_q = sibling_q.filter(ProductMemoryEntry.title == title.lower().strip())
            sibling_q.delete(synchronize_session=False)

    db.session.commit()
    # BL-16: the system marker is honoured only when the stored entry is a temp exception
    # (source temp_excepted); on any other source it is ignored so it cannot disguise a real
    # removal. A real user removal is exception.remove, and removing a "deleted"-source entry
    # (un-delete or stale drop) is not a listed action, so nothing is logged for it.
    # Prefer the client-sent original title/subscription over the stored lowercased values.
    if removed_entry:
        orig_title = title.strip() or removed_entry[1]
        orig_sub = subscription.strip() or removed_entry[2]
        details = {"title": orig_title, "subscription": orig_sub, "source": removed_entry[0]}
        if marker and removed_entry[0] == "temp_excepted":
            details["reason"] = marker
            record_event("exception.temporary_consumed", "finding", orig_title,
                         product_id=safe_id, details=details)
        elif removed_entry[0] != "deleted":
            record_event("exception.remove", "finding", orig_title, product_id=safe_id,
                         details=details)
    return jsonify({"ok": True}), 200


# ---------------------------------------------------------------------------
# Duplicate Detection Endpoint
# ---------------------------------------------------------------------------

@products_bp.route("/api/products/<product_id>/findings/detect-duplicates", methods=["GET"])
@require_role("editor")
def detect_duplicate_findings(product_id: str):
    """Detect duplicate findings using AI-powered similarity analysis."""
    safe_id = _safe_param(product_id)
    if not safe_id:
        return jsonify({"error": "Invalid parameter"}), 400

    product = db.session.get(Product, safe_id)
    if product is None:
        return jsonify({"error": "Product not found"}), 404

    # Check if user confirmed large product analysis
    confirmed = request.args.get("confirmed", "").lower() == "true"

    # Optional ?env=: only that environment's versions (versions are numbered per environment); omitted = across all of them.
    env_arg = request.args.get("env")
    env_filter = None
    if env_arg is not None:
        env_filter = _norm_env(env_arg)
        if env_filter is None:
            return jsonify({"error": "Invalid environment"}), 400

    def _snaps(status: str):
        q = ReportSnapshot.query.filter_by(product_id=safe_id, status=status)
        if env_filter is not None:
            q = q.filter_by(environment=env_filter)
        return q.order_by(ReportSnapshot.id.desc()).first()

    # Get snapshot: prefer draft, fall back to latest published
    snapshot = _snaps("draft")
    if snapshot is None:
        # Fall back to latest published
        snapshot = _snaps("published")

    if snapshot is None:
        return jsonify({
            "pairs": [],
            "warnings": ["No snapshot found"]
        }), 200

    # Get findings from snapshot
    findings = [f.finding_data for f in snapshot.findings]

    if len(findings) < 2:
        return jsonify({
            "pairs": [],
            "warnings": ["Product has insufficient findings for duplicate detection"]
        }), 200

    # Group by category and check for confirmation requirement
    by_category: dict[str, int] = {}
    for f in findings:
        if not isinstance(f, dict):
            continue
        cat = str(f.get("category", "")).strip() or "Uncategorized"
        by_category[cat] = by_category.get(cat, 0) + 1

    # Check if any category exceeds 150 findings
    categories_over_limit: list[dict] = []
    for cat, count in by_category.items():
        if count > 150:
            categories_over_limit.append({"category": cat, "count": count})

    # If there are categories over limit and user hasn't confirmed, request confirmation
    if categories_over_limit and not confirmed:
        # Build confirmation message
        if len(categories_over_limit) == 1:
            cat_info = categories_over_limit[0]
            message = (
                f"מוצר זה כולל {cat_info['count']} ממצאים בקטגוריה {cat_info['category']}. "
                "הניתוח יוגבל ל-150 הממצאים הראשונים בכל קטגוריה כדי למנוע "
                "עלויות API מוגזמות וזמן עיבוד ארוך."
            )
        else:
            cat_list = ", ".join(f"{c['category']} ({c['count']})" for c in categories_over_limit)
            message = (
                f"מוצר זה כולל קטגוריות מרובות עם יותר מ-150 ממצאים: {cat_list}. "
                "הניתוח יוגבל ל-150 הממצאים הראשונים בכל קטגוריה כדי למנוע "
                "עלויות API מוגזמות וזמן עיבוד ארוך."
            )

        return jsonify({
            "requiresConfirmation": True,
            "categoriesOverLimit": categories_over_limit,
            "message": message
        }), 200

    # Import and get Gemini service
    from backend.routes.ai import get_gemini_service

    try:
        gemini = get_gemini_service()
    except RuntimeError:
        # "Gemini API key not configured": a fixed text, but anything else raised here stays in the log.
        _log.warning("Duplicate detection: Gemini service unavailable", exc_info=True)
        return jsonify({"error": "AI assist not configured"}), 501

    # Per user, 5 per 10 minutes: one request can fan out to ~100 Gemini calls (audit M9). Counted only when AI work will start.
    if not _rate_limit.duplicate_detection.allow(_rate_limit.user_key()):
        return _rate_limit.too_many_ai_requests()

    # Call duplicate detection service
    try:
        limit = 150 if confirmed and categories_over_limit else None
        # Hard cap on the AI work of one request (audit M9): at most MAX_DUPLICATE_PAIRS candidate pairs
        # (about 100 Gemini calls); the first ones are analysed and `truncated` tells the client.
        from backend.services.ai_service import GeminiService

        max_pairs = GeminiService.MAX_DUPLICATE_PAIRS
        candidate_pairs = GeminiService.count_duplicate_candidate_pairs(findings, limit)
        truncated = candidate_pairs > max_pairs
        pairs, warnings = gemini.detect_duplicate_findings(
            findings=findings,
            limit_per_category=limit,
            temperature=0.2,
            max_pairs=max_pairs,
        )

        # Enrich pairs with full finding objects
        # Build finding lookup map by ID
        findings_by_id = {f.get("id"): f for f in findings if isinstance(f, dict) and f.get("id")}

        enriched_pairs = []
        for pair in pairs:
            finding_id_1 = pair.get("findingId1")
            finding_id_2 = pair.get("findingId2")

            finding_a = findings_by_id.get(finding_id_1)
            finding_b = findings_by_id.get(finding_id_2)

            # Only include pair if both findings are found
            if finding_a and finding_b:
                enriched_pairs.append({
                    "findingA": finding_a,
                    "findingB": finding_b,
                    "similarity": pair.get("similarity")
                })

        body = {"pairs": enriched_pairs, "warnings": warnings}
        if truncated:
            body["truncated"] = True
        return jsonify(body), 200

    except ValueError:
        _log.warning("Duplicate detection rejected its input", exc_info=True)
        return jsonify({"error": "Invalid input for duplicate detection"}), 400
    except RuntimeError as e:
        _log.error("Duplicate detection AI call failed: %s", str(e)[:500])
        return jsonify({"error": "AI request failed"}), 502
    except Exception:
        _log.exception("Unexpected error in detect_duplicate_findings")
        return jsonify({"error": "Internal error"}), 502

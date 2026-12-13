"""Admin routes for backup and restore operations.

This module provides system-level backup/restore functionality for all database tables.
Memory usage: Acceptable for datasets up to ~100K rows. For larger datasets, the
in-memory ZIP creation and JSON serialization may fail naturally with OOM.
"""
from __future__ import annotations

import io
import json
import logging
import os
import tempfile
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from flask import Blueprint, jsonify, request, send_file, session
from sqlalchemy import inspect, text
from sqlalchemy.exc import SQLAlchemyError

from backend.database import db
from backend.models import (
    ExcludeRule,
    Finding,
    FindingTemplate,
    Product,
    ProductMemoryEntry,
    ReportSnapshot,
    User,
)
from backend.services import auth_service
from backend.services.audit_service import list_events, record_event
from backend.services.auth_service import require_role

_log = logging.getLogger(__name__)

admin_bp = Blueprint("admin", __name__, url_prefix="/api/admin")

# Ordered list of models for backup/restore operations
# Order respects foreign key dependencies for restore
_MODELS = [
    (User, "users.json"),
    (Product, "products.json"),
    (FindingTemplate, "finding_templates.json"),
    (ExcludeRule, "exclude_rules.json"),
    (ReportSnapshot, "report_snapshots.json"),
    (Finding, "findings.json"),
    (ProductMemoryEntry, "product_memory.json"),
]

# ZIP validation limits
_MAX_UNCOMPRESSED_SIZE = 500 * 1024 * 1024  # 500 MB
_MAX_FILE_COUNT = 100
_EXPECTED_FILES = {"backup_info.json"} | {name for _, name in _MODELS}


def _serialize_row(row: Any) -> dict[str, Any]:
    """Serialize a SQLAlchemy model instance to a JSON-serializable dict.

    Uses SQLAlchemy inspect() to automatically extract all column values.
    JSON columns are encoded as strings to avoid JSON-within-JSON issues.
    """
    mapper = inspect(row.__class__)
    result = {}

    for column in mapper.columns:
        value = getattr(row, column.name)

        # Handle datetime serialization
        if isinstance(value, datetime):
            result[column.name] = value.isoformat()
        # Handle JSON columns: encode as string to avoid nesting issues
        elif column.type.python_type == dict or column.type.python_type == list:
            result[column.name] = json.dumps(value) if value is not None else None
        else:
            result[column.name] = value

    return result


def _deserialize_row(data: dict[str, Any], model_class: Any) -> dict[str, Any]:
    """Deserialize a dict back to model-compatible values.

    Handles datetime parsing and JSON column decoding.
    """
    mapper = inspect(model_class)
    result = {}

    for column in mapper.columns:
        if column.name not in data:
            continue

        value = data[column.name]

        # Handle datetime deserialization
        if column.type.python_type == datetime and value is not None:
            if isinstance(value, str):
                result[column.name] = datetime.fromisoformat(value)
            else:
                result[column.name] = value
        # Handle JSON columns: decode from string
        elif (column.type.python_type == dict or column.type.python_type == list) and value is not None:
            if isinstance(value, str):
                result[column.name] = json.loads(value)
            else:
                result[column.name] = value
        else:
            result[column.name] = value

    return result


def _validate_zip_safety(zip_file: zipfile.ZipFile) -> tuple[bool, str | None]:
    """Validate ZIP file for safety constraints.

    Returns (is_valid, error_message).
    """
    # Check file count
    if len(zip_file.namelist()) > _MAX_FILE_COUNT:
        return False, f"קובץ ZIP מכיל יותר מדי קבצים (מקסימום: {_MAX_FILE_COUNT})"

    # Check for required files
    file_set = set(zip_file.namelist())
    missing = _EXPECTED_FILES - file_set
    if missing:
        return False, f"חסרים קבצים נדרשים בגיבוי: {', '.join(sorted(missing))}"

    # Check uncompressed size and validate paths
    total_size = 0
    for info in zip_file.infolist():
        total_size += info.file_size

        # Check for path traversal attempts
        # Fix Issue 4: Remove backslash check - ZIP spec uses forward slashes internally
        # even on Windows. Checking for backslash may reject valid archives.
        name = info.filename
        if ".." in name or name.startswith("/"):
            return False, f"שם קובץ לא חוקי בגיבוי: {name}"

        # Reject symlinks (external_attr check)
        # Unix symlink: (info.external_attr >> 16) & 0o170000 == 0o120000
        if (info.external_attr >> 16) & 0o170000 == 0o120000:
            return False, f"גיבוי מכיל קישור סימבולי (לא נתמך): {name}"

    if total_size > _MAX_UNCOMPRESSED_SIZE:
        return False, f"גודל גיבוי גדול מדי ({total_size / 1024 / 1024:.1f} MB, מקסימום: {_MAX_UNCOMPRESSED_SIZE / 1024 / 1024:.0f} MB)"

    return True, None


def _invalidate_all_sessions() -> None:
    """Invalidate all active sessions before restore.

    Flask's sessions are signed cookies with no server-side store. Sessions are ended by the restore itself: a user missing
    from the restored table no longer resolves, and every restored user's `session_epoch` is raised above any live epoch inside
    the restore transaction (see restore()), so no session issued before the restore matches any more.
    """
    _log.info("Session invalidation triggered (restore raises every user's session_epoch)")


def _reset_sequences() -> None:
    """Reset auto-increment sequences to match restored data.

    Prevents ID conflicts on next insert after restore.
    Handles both PostgreSQL and SQLite.

    Raises:
        Exception: If sequence reset fails for any table.
    """
    dialect_name = db.engine.dialect.name

    if dialect_name == "postgresql":
        # PostgreSQL: reset sequences for all tables with serial/identity columns
        for model_class, _ in _MODELS:
            table_name = model_class.__tablename__
            mapper = inspect(model_class)

            for column in mapper.columns:
                if column.primary_key and column.autoincrement:
                    sequence_name = f"{table_name}_{column.name}_seq"
                    # Fix Issue 1: Change false to true
                    # The third parameter indicates whether the value has been "already used"
                    # true = next call to nextval() will return MAX + 1 (correct)
                    # false = next call to nextval() will return MAX (causes duplicate key error)
                    db.session.execute(text(
                        f"SELECT setval('{sequence_name}', COALESCE((SELECT MAX({column.name}) FROM {table_name}), 1), true)"
                    ))

    elif dialect_name == "sqlite":
        # SQLite: reset sqlite_sequence table
        # Note: sqlite_sequence is a system table that only exists after the first
        # autoincrement insert. We cannot create it manually - SQLite manages it.
        # Only update if it exists.
        table_exists = db.session.execute(text(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='sqlite_sequence'"
        )).scalar()

        if table_exists:
            # Clear existing entries
            db.session.execute(text("DELETE FROM sqlite_sequence"))

            # Repopulate with current max values
            for model_class, _ in _MODELS:
                table_name = model_class.__tablename__
                mapper = inspect(model_class)

                for column in mapper.columns:
                    if column.primary_key and column.autoincrement:
                        max_id = db.session.execute(
                            text(f"SELECT MAX({column.name}) FROM {table_name}")
                        ).scalar()

                        if max_id is not None:
                            db.session.execute(text(
                                f"INSERT INTO sqlite_sequence (name, seq) VALUES ('{table_name}', {max_id})"
                            ))
        # else: sqlite_sequence doesn't exist yet - SQLite will create it on first insert

    db.session.commit()


def _restore_error(message: str, code: str, status: int):
    """BL-63: `error` keeps the Hebrew sentence (legacy UI); `code` is the machine-readable reason.

    restore_no_file / restore_not_zip / restore_invalid: rejected, nothing was changed (400).
    restore_failed: the transaction failed or was not applied (500).
    restore_partial: the data WAS restored but the sequence reset failed (500).
    """
    return jsonify({"error": message, "code": code}), status


def _keep_restoring_admin(actor_email: str | None, actor_password_hash: str | None = None) -> str | None:
    """BL-65: a restore replaces the users table, so the admin who restores must not lose access.

    Only with OAuth on and a signed-in session user: when that user is missing from the restored
    users table, re-insert them as admin; when present but not admin, promote them. Runs inside the
    restore transaction (flushed, committed together with the data). Returns "inserted" / "promoted"
    / None (nothing to do). With sign-in disabled nothing changes.

    Local passwords: the restorer's own password hash (read before the restore) is carried over when the restored row
    has none (an older backup, or one taken before the password was set), so they can still sign in afterwards.
    """
    if not auth_service._AUTH_ENABLED or not actor_email:
        return None
    user = db.session.execute(db.select(User).where(User.email == actor_email)).scalar_one_or_none()
    if user is None:
        # An explicit id (max + 1): on PostgreSQL the sequence is only reset after the commit.
        next_id = (db.session.execute(db.select(db.func.max(User.id))).scalar() or 0) + 1
        db.session.add(User(id=next_id, email=actor_email, role="admin", created_at=datetime.now(timezone.utc),
                            password_hash=actor_password_hash))
        db.session.flush()
        return "inserted"
    if actor_password_hash and not user.password_hash:
        user.password_hash = actor_password_hash
        user.must_change_password = False
        db.session.flush()
    if user.role != "admin":
        user.role = "admin"
        db.session.flush()
        return "promoted"
    return None


def _audit_kept_admin(actor_email: str | None, change: str | None) -> None:
    if change and actor_email:
        record_event("user.restore_admin", "user", None, details={"email": actor_email, "change": change})


def _audit_restore(metadata: dict, kept_admin: str | None = None) -> None:
    """BL-16: log the restore itself. The audit table is not part of _MODELS, so earlier
    audit rows survive the overwrite."""
    record_event("system.restore", "system", None, details={
        "backup_timestamp": metadata.get("timestamp"),
        "row_counts": metadata.get("row_counts"),
        **({"kept_admin": kept_admin} if kept_admin else {}),
    })


@admin_bp.route("/audit-log", methods=["GET"])
@require_role("admin")
def audit_log():
    """BL-16: read-only, paged list of audit events (newest first). No mutating verbs exist."""
    try:
        return jsonify(list_events(request.args)), 200
    except ValueError as exc:
        return jsonify({"error": str(exc)}), 400
    except SQLAlchemyError:
        _log.error("Audit log query failed", exc_info=True)
        return jsonify({"error": "שגיאה בטעינת יומן הביקורת"}), 500


@admin_bp.route("/backup", methods=["GET"])
@require_role("admin")
def backup():
    """Create a full system backup as a downloadable ZIP file.

    Returns a ZIP containing:
    - 7 JSON files (one per ORM model)
    - backup_info.json with metadata (timestamp, row counts)

    Uses a database read transaction for consistent snapshot.
    """
    try:
        # Start read transaction for consistent snapshot
        # In SQLite/PostgreSQL READ COMMITTED, this gives us a consistent point-in-time view
        with db.session.begin_nested():
            backup_data: dict[str, list[dict]] = {}
            row_counts: dict[str, int] = {}

            # Serialize all models
            for model_class, filename in _MODELS:
                rows = db.session.execute(db.select(model_class)).scalars().all()
                serialized = [_serialize_row(row) for row in rows]
                backup_data[filename] = serialized
                row_counts[model_class.__tablename__] = len(serialized)

            # Create metadata
            metadata = {
                "timestamp": datetime.now(timezone.utc).isoformat(),
                "system_version": None,  # No system version tracking yet
                "row_counts": row_counts,
            }

        # Create ZIP in memory
        zip_buffer = io.BytesIO()
        with zipfile.ZipFile(zip_buffer, "w", zipfile.ZIP_DEFLATED) as zf:
            # Add metadata
            zf.writestr("backup_info.json", json.dumps(metadata, ensure_ascii=False, indent=2))

            # Add all model data
            for filename, data in backup_data.items():
                zf.writestr(filename, json.dumps(data, ensure_ascii=False, indent=2))

        zip_buffer.seek(0)

        # Generate filename with timestamp
        timestamp_str = datetime.now(timezone.utc).strftime("%Y-%m-%d-%H%M%S")
        filename = f"cspm-backup-{timestamp_str}.zip"

        _log.info(f"Backup created: {filename} ({sum(row_counts.values())} total rows)")
        record_event("system.backup", "system", filename, details={"row_counts": row_counts})

        return send_file(
            zip_buffer,
            mimetype="application/zip",
            as_attachment=True,
            download_name=filename,
        )

    except Exception as e:
        _log.error("Backup failed", exc_info=True)
        return jsonify({"error": "שגיאה ביצירת גיבוי"}), 500


@admin_bp.route("/restore", methods=["POST"])
@require_role("admin")
def restore():
    """Restore system state from a backup ZIP file.

    This is a DESTRUCTIVE operation that:
    1. Validates the uploaded ZIP
    2. Invalidates all active sessions
    3. Drops all existing data
    4. Restores data from backup
    5. Resets auto-increment sequences
    6. Verifies row counts match backup metadata

    All operations are transactional: any failure triggers full rollback.
    """
    # Validate file upload
    if "backup" not in request.files:
        return _restore_error("לא הועלה קובץ גיבוי", "restore_no_file", 400)

    uploaded_file = request.files["backup"]
    if not uploaded_file.filename:
        return _restore_error("שם קובץ חסר", "restore_no_file", 400)

    if not uploaded_file.filename.endswith(".zip"):
        return _restore_error("פורמט קובץ לא חוקי - נדרש קובץ ZIP", "restore_not_zip", 400)

    # BL-65: who is restoring (only meaningful with OAuth on); read before the session is touched
    actor_email = session.get("user_email") if auth_service._AUTH_ENABLED else None
    actor_password_hash = None
    if actor_email:
        _actor = db.session.execute(db.select(User).where(User.email == actor_email)).scalar_one_or_none()
        actor_password_hash = _actor.password_hash if _actor else None

    try:
        # Read uploaded file into memory
        # Note: This loads the entire ZIP into memory. For very large backups (>100MB),
        # consider using a temp file instead. Current limit is 100MB (Flask config).
        zip_data = uploaded_file.read()
        zip_buffer = io.BytesIO(zip_data)

        # Validate ZIP structure and safety
        with zipfile.ZipFile(zip_buffer, "r") as zf:
            is_valid, error_msg = _validate_zip_safety(zf)
            if not is_valid:
                return _restore_error(error_msg, "restore_invalid", 400)

            # Read and validate metadata
            try:
                metadata_json = zf.read("backup_info.json").decode("utf-8")
                metadata = json.loads(metadata_json)
            except (KeyError, json.JSONDecodeError, UnicodeDecodeError) as e:
                _log.warning(f"Metadata validation failed: {e}")
                return _restore_error("מטא-דאטה של הגיבוי פגום או חסר", "restore_invalid", 400)

            if "row_counts" not in metadata or "timestamp" not in metadata:
                return _restore_error("מטא-דאטה של הגיבוי לא שלם", "restore_invalid", 400)

            # Read all JSON files into memory
            restore_data: dict[str, list[dict]] = {}
            for model_class, filename in _MODELS:
                try:
                    data_json = zf.read(filename).decode("utf-8")
                    restore_data[filename] = json.loads(data_json)
                except (KeyError, json.JSONDecodeError, UnicodeDecodeError) as e:
                    _log.warning(f"Failed to read {filename}: {e}")
                    return _restore_error(f"קובץ {filename} פגום או חסר", "restore_invalid", 400)

        # Invalidate all active sessions before destructive operations
        _invalidate_all_sessions()
        # Epoch floor: restored users get an epoch above every live one, so no pre-restore session can match by coincidence.
        epoch_floor = db.session.execute(db.select(db.func.max(User.session_epoch))).scalar() or 0

        # Begin transaction for restore operation
        try:
            # Drop all existing data (in reverse order to respect FK constraints)
            for model_class, _ in reversed(_MODELS):
                db.session.execute(db.delete(model_class))

            # Restore data in correct order (respects FK dependencies)
            for model_class, filename in _MODELS:
                for row_data in restore_data[filename]:
                    # Deserialize and create model instance
                    deserialized = _deserialize_row(row_data, model_class)
                    instance = model_class(**deserialized)
                    db.session.add(instance)

            # Fix Issue 2: Verify row counts BEFORE commit so rollback can work
            db.session.flush()  # Flush to make data visible for counting
            verification_errors = []
            for model_class, _ in _MODELS:
                table_name = model_class.__tablename__
                expected_count = metadata["row_counts"].get(table_name, 0)
                actual_count = db.session.execute(
                    db.select(db.func.count()).select_from(model_class)
                ).scalar()

                if expected_count != actual_count:
                    error_msg = f"Row count mismatch for {table_name}: expected {expected_count}, got {actual_count}"
                    _log.error(error_msg)
                    verification_errors.append(error_msg)

            if verification_errors:
                # Row count mismatch indicates data corruption - trigger rollback
                db.session.rollback()
                _log.error("Restore failed: row count verification failed, transaction rolled back")
                return _restore_error("שחזור נכשל - אימות מספר שורות נכשל", "restore_failed", 500)

            # BL-65: keep the restoring admin signed in (same transaction as the data)
            kept_admin = _keep_restoring_admin(actor_email, actor_password_hash)

            # Every session issued before the restore ends (an older backup carries older / no epochs): epoch = restored + floor + 1.
            db.session.execute(db.update(User).values(session_epoch=User.session_epoch + int(epoch_floor) + 1))

            # Commit all changes
            db.session.commit()

            # The restoring admin stays signed in: re-stamp this session with their new epoch.
            if actor_email:
                _restorer = db.session.execute(db.select(User).where(User.email == actor_email)).scalar_one_or_none()
                if _restorer is not None and "epoch" in session:
                    auth_service.stamp_session_epoch(_restorer)

            # Fix Issue 3: Reset sequences after commit and propagate exceptions
            # Note: If sequence reset fails after commit, data is already committed.
            # We log the error and return failure status so admin can manually fix sequences.
            try:
                _reset_sequences()
            except Exception as e:
                _log.error("Sequence reset failed after successful restore", exc_info=True)
                _audit_restore(metadata, kept_admin)  # the data WAS restored, so the event is still real
                _audit_kept_admin(actor_email, kept_admin)
                return _restore_error("שחזור הושלם אך איפוס מספרים סידוריים נכשל", "restore_partial", 500)

            _log.info(
                f"Restore completed successfully from backup dated {metadata.get('timestamp')} "
                f"({sum(metadata['row_counts'].values())} total rows)"
            )

            _audit_restore(metadata, kept_admin)
            _audit_kept_admin(actor_email, kept_admin)
            return jsonify({"status": "success", **({"kept_admin": kept_admin} if kept_admin else {})}), 200

        except SQLAlchemyError as e:
            db.session.rollback()
            _log.error("Restore failed, transaction rolled back", exc_info=True)
            return _restore_error("שחזור נכשל - שגיאה במסד הנתונים", "restore_failed", 500)

    except zipfile.BadZipFile:
        return _restore_error("קובץ ZIP פגום", "restore_not_zip", 400)
    except Exception as e:
        _log.error("Restore failed", exc_info=True)
        return _restore_error("שחזור נכשל - שגיאה לא צפויה", "restore_failed", 500)

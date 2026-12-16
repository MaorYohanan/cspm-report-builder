from __future__ import annotations

from datetime import datetime, timezone

from backend.database import db


class User(db.Model):
    __tablename__ = "users"
    __table_args__ = (
        db.CheckConstraint("role IN ('admin','editor','viewer')", name="ck_users_role"),
    )

    id = db.Column(db.Integer, primary_key=True)
    email = db.Column(db.String(254), unique=True, nullable=False, index=True)
    role = db.Column(db.String(20), nullable=False)  # admin, editor, viewer
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    # Local password sign-in (2026-12-10). NULL hash = no password (Google-only or not set yet).
    password_hash = db.Column(db.String(255), nullable=True)
    must_change_password = db.Column(db.Boolean, nullable=False, default=False, server_default=db.false())
    failed_logins = db.Column(db.Integer, nullable=False, default=0, server_default="0")
    locked_until = db.Column(db.DateTime, nullable=True)
    # Server-side session revocation (2026-12-13): a signed-in session carries the epoch it was issued under; bumping this
    # counter (logout, password change / reset, role change, "sign out everywhere", restore) ends every session of the user.
    session_epoch = db.Column(db.Integer, nullable=False, default=0, server_default="0")
    # When an admin set the current TEMPORARY password (NULL = not temporary, or set before this column existed: never expires).
    temp_password_set_at = db.Column(db.DateTime(timezone=True), nullable=True)


class Product(db.Model):
    __tablename__ = "products"
    __table_args__ = (
        db.CheckConstraint("scan_frequency IN ('monthly','quarterly','annual')", name="ck_products_scan_frequency"),
    )

    id = db.Column(db.String(100), primary_key=True)  # URL-safe slug
    # NOTE: unique=True applies to new databases only; no migration framework in use
    name = db.Column(db.String(100), nullable=False, unique=True)
    owner = db.Column(db.String(100), nullable=False)
    owner_email = db.Column(db.String(254), nullable=False)
    env = db.Column(db.String(100), nullable=False)
    subscription_ids = db.Column(db.JSON, nullable=False, default=list)
    created_at = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc))
    scan_frequency = db.Column(db.String(20), nullable=False, default="quarterly")  # monthly, quarterly, annual
    # Denormalized for fast listing — kept in sync on every save/delete.
    latest_version = db.Column(db.String(20), nullable=True)
    latest_risk_score = db.Column(db.Integer, nullable=True)

    snapshots = db.relationship(
        "ReportSnapshot", back_populates="product",
        cascade="all, delete-orphan", order_by="ReportSnapshot.id",
    )
    memory_entries = db.relationship(
        "ProductMemoryEntry", back_populates="product",
        cascade="all, delete-orphan",
    )


class ReportSnapshot(db.Model):
    __tablename__ = "report_snapshots"
    __table_args__ = (
        # Versions are numbered per (product, environment): prod 1.0 and dev 1.0 coexist ('' = no environment, every row from before).
        db.UniqueConstraint("product_id", "environment", "version", name="uq_snapshots_product_env_version"),
        db.CheckConstraint("status IN ('draft','published')", name="ck_snapshots_status"),
        db.CheckConstraint("version_type IN ('major','minor','draft')", name="ck_snapshots_version_type"),
    )

    id = db.Column(db.Integer, primary_key=True)
    product_id = db.Column(db.String(100), db.ForeignKey("products.id"), nullable=False, index=True)
    version = db.Column(db.String(20), nullable=False)
    # The environment this version scanned: 'prod' | 'preprod' | 'dev' | 'test', or '' (none / unspecified; all rows from before the column).
    # A real column (not text in snapshot_data) so reports such as "products with no prod version" are a plain query.
    environment = db.Column(db.String(20), nullable=False, default="", server_default="", index=True)
    report_version = db.Column(db.String(20), nullable=False, default="1.0")
    version_notes = db.Column(db.Text, nullable=True)
    version_type = db.Column(db.String(20), nullable=False)  # major, minor, draft
    status = db.Column(db.String(20), nullable=False, default="draft", index=True)  # draft, published
    saved_at = db.Column(db.DateTime, nullable=False)
    published_at = db.Column(db.DateTime, nullable=True, index=True)
    risk_score = db.Column(db.Integer, nullable=False, default=0)
    # Full snapshot payload minus findings (stored separately) and minus version metadata.
    snapshot_data = db.Column(db.JSON, nullable=False, default=dict)

    product = db.relationship("Product", back_populates="snapshots")
    findings = db.relationship(
        "Finding", back_populates="snapshot",
        cascade="all, delete-orphan",
    )


class Finding(db.Model):
    __tablename__ = "findings"

    id = db.Column(db.Integer, primary_key=True)
    snapshot_id = db.Column(db.Integer, db.ForeignKey("report_snapshots.id"), nullable=False, index=True)
    # Indexed columns for efficient risk-score calculation and future cross-snapshot queries.
    # NOTE: nullable=False applies to new databases only; no migration framework in use
    severity = db.Column(db.String(20), nullable=False, default="medium", server_default="medium", index=True)
    exception_active = db.Column(db.Boolean, nullable=False, default=False, index=True)
    # BL-23: NULL or 'exclude' = legacy exception (stays in PDF with banner); 'acknowledge' = hidden entirely from PDF.
    exception_kind = db.Column(db.String(20), nullable=True)
    # Full finding payload (includes all dynamic Wiz fields: policies, resourceId, etc.)
    finding_data = db.Column(db.JSON, nullable=False, default=dict)

    snapshot = db.relationship("ReportSnapshot", back_populates="findings")


class ProductMemoryEntry(db.Model):
    __tablename__ = "product_memory_entries"
    __table_args__ = (
        db.UniqueConstraint("product_id", "subscription", "title"),
        db.CheckConstraint("source IN ('excepted','deleted','temp_excepted','acknowledged')", name="ck_memory_source"),
        db.Index("ix_memory_product_rule_key", "product_id", "rule_key"),
    )

    id = db.Column(db.Integer, primary_key=True)
    product_id = db.Column(db.String(100), db.ForeignKey("products.id"), nullable=False, index=True)
    subscription = db.Column(db.String(200), nullable=False)
    title = db.Column(db.String(500), nullable=False)
    reason = db.Column(db.String(1000), nullable=True)
    source = db.Column(db.String(20), nullable=False, default="excepted")  # excepted, deleted, temp_excepted, acknowledged
    consumed_at = db.Column(db.DateTime, nullable=True)  # BL-12: tracks when temp action was applied (multi-worker safe)
    # BL-24: stable rule-level match key "<queryType>|<rule id>"; NULL for legacy rows and for finding types with no stable id.
    rule_key = db.Column(db.String(300), nullable=True)

    product = db.relationship("Product", back_populates="memory_entries")


class ExcludeRule(db.Model):
    __tablename__ = 'exclude_rules'
    id         = db.Column(db.Integer, primary_key=True)
    field      = db.Column(db.String(20),  nullable=False)   # 'title' | 'category' | 'path' | 'title_resource' | 'title_path' | 'title_namespace' (max 20 chars)
    operator   = db.Column(db.String(20),  nullable=False)   # 'startsWith' | 'contains' | 'regex'
    pattern    = db.Column(db.Text, nullable=False)   # plain rule <= 500 chars; a pair rule is JSON <= 4000 (the API enforces both)
    active     = db.Column(db.Boolean, default=True, nullable=False)
    created_at = db.Column(db.DateTime(timezone=True), default=lambda: datetime.now(timezone.utc))


class FindingTemplate(db.Model):
    __tablename__ = "finding_templates"
    __table_args__ = (
        db.CheckConstraint(
            "category IN ('CSPM','KSPM','DSPM','VULN','NEXP','EAPM','HSPM','SECR','EOLM')",
            name="ck_templates_category"
        ),
        db.CheckConstraint(
            "severity IN ('critical','high','medium','low','info')",
            name="ck_templates_severity"
        ),
    )

    id = db.Column(db.Integer, primary_key=True)
    name = db.Column(db.String(200), unique=True, nullable=False)
    category = db.Column(db.String(20), nullable=False)
    severity = db.Column(db.String(20), nullable=False)
    title = db.Column(db.String(500), nullable=False)
    description = db.Column(db.Text, nullable=True)
    impact = db.Column(db.Text, nullable=True)
    recommendations = db.Column(db.Text, nullable=True)
    active = db.Column(db.Boolean, nullable=False, default=True)
    created_at = db.Column(db.DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))


class AuditEvent(db.Model):
    """BL-16: append-only record of significant actions (who did what, when).

    Rows are only ever inserted (see ``backend/services/audit_service.py``); there is
    no update or delete path in the application. ``actor`` / ``actor_role`` are plain
    strings, not foreign keys, so rows survive user and product deletion.
    """
    __tablename__ = "audit_events"

    id = db.Column(db.Integer, primary_key=True)
    timestamp = db.Column(db.DateTime, nullable=False, default=lambda: datetime.now(timezone.utc), index=True)  # UTC
    actor = db.Column(db.String(254), nullable=False, index=True)
    actor_role = db.Column(db.String(20), nullable=False)
    action = db.Column(db.String(60), nullable=False, index=True)
    entity_type = db.Column(db.String(40), nullable=False)
    entity_id = db.Column(db.String(300), nullable=True)
    product_id = db.Column(db.String(100), nullable=True, index=True)
    details = db.Column(db.Text, nullable=True)  # compact JSON text
    source_ip = db.Column(db.String(64), nullable=True)     # NULL for system events
    user_agent = db.Column(db.String(300), nullable=True)   # inert text; NULL for system events

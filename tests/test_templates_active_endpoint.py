"""B2 (UI upgrade Phase 0): GET /api/templates/active is readable by every signed-in role.

`GET /api/admin/templates` stays admin-only; the new read-only endpoint returns only
active templates so editors/viewers see the org templates in the Findings dropdown.
"""
from __future__ import annotations

import pytest

from backend.database import db
from backend.models import FindingTemplate, User
from backend.routes.auth import auth_bp
from backend.services import auth_service


def _tpl(name: str, active: bool) -> FindingTemplate:
    return FindingTemplate(
        name=name, category="CSPM", severity="high", title=f"{name} title",
        description="d", impact="i", recommendations="r", active=active,
    )


@pytest.fixture
def tpl_client(app, monkeypatch):
    app.config["SECRET_KEY"] = "test"
    if "auth" not in app.blueprints:
        app.register_blueprint(auth_bp)
    monkeypatch.setattr(auth_service, "_OAUTH_ENABLED", True)
    monkeypatch.setattr(auth_service, "_APP_TOKEN", "")
    db.session.add_all([
        _tpl("active-one", True), _tpl("inactive-one", False),
        User(email="v@example.com", role="viewer"),
        User(email="e@example.com", role="editor"),
        User(email="a@example.com", role="admin"),
    ])
    db.session.commit()
    return app.test_client()


def _login(client, email: str) -> None:
    with client.session_transaction() as sess:
        sess["user_email"] = email


def test_unauthenticated_gets_401(tpl_client):
    assert tpl_client.get("/api/templates/active").status_code == 401


@pytest.mark.parametrize("email", ["v@example.com", "e@example.com", "a@example.com"])
def test_every_role_gets_only_active_templates(tpl_client, email):
    _login(tpl_client, email)
    res = tpl_client.get("/api/templates/active")
    assert res.status_code == 200
    names = [t["name"] for t in res.get_json()]
    assert names == ["active-one"]


def test_admin_management_list_stays_admin_only(tpl_client):
    _login(tpl_client, "e@example.com")
    assert tpl_client.get("/api/admin/templates").status_code == 403
    _login(tpl_client, "a@example.com")
    assert tpl_client.get("/api/admin/templates").status_code == 200

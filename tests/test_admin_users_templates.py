"""BL-63 / BL-65 / BL-66: machine-readable codes, last-admin guard and template length limits.

The legacy UI keeps reading the human `error` sentence, so every response keeps it and only ADDS `code`.
"""
from __future__ import annotations

import pytest

from backend.database import db
from backend.models import FindingTemplate, User
from backend.routes.auth import auth_bp
from backend.services import auth_service


@pytest.fixture
def api(app):
    app.config["SECRET_KEY"] = "test"
    if "auth" not in app.blueprints:
        app.register_blueprint(auth_bp)
    return app.test_client()


@pytest.fixture
def oauth_on(monkeypatch):
    monkeypatch.setattr(auth_service, "_AUTH_ENABLED", True)
    monkeypatch.setattr(auth_service, "_APP_TOKEN", "")


@pytest.fixture
def oauth_off(monkeypatch):
    monkeypatch.setattr(auth_service, "_AUTH_ENABLED", False)


def _user(email: str, role: str) -> int:
    u = User(email=email, role=role)
    db.session.add(u)
    db.session.commit()
    return u.id


def _sign_in(client, email: str) -> None:
    with client.session_transaction() as s:
        s["user_email"] = email


_TPL = {"name": "tpl", "category": "CSPM", "severity": "high", "title": "Title"}


def _make_template(client, **over):
    return client.post("/api/admin/templates", json={**_TPL, **over})


# ---------------------------------------------------------------------------
# Users: codes + last-admin guard
# ---------------------------------------------------------------------------

def test_user_create_codes(api, oauth_off):
    r = api.post("/api/users", json={"email": "nope", "role": "viewer"})
    assert (r.status_code, r.json["code"], r.json["error"]) == (400, "user_invalid_email", "Invalid email")
    r = api.post("/api/users", json={"email": "a@x.com", "role": "root"})
    assert (r.status_code, r.json["code"]) == (400, "user_invalid_role")
    assert r.json["error"].startswith("Role must be one of")
    assert api.post("/api/users", json={"email": "a@x.com", "role": "viewer"}).status_code == 201
    r = api.post("/api/users", json={"email": "A@x.com", "role": "viewer"})
    assert (r.status_code, r.json["code"], r.json["error"]) == (409, "user_exists", "User already exists")


def test_user_update_invalid_role_code(api, oauth_off):
    uid = _user("a@x.com", "viewer")
    r = api.patch(f"/api/users/{uid}", json={"role": "root"})
    assert (r.status_code, r.json["code"]) == (400, "user_invalid_role")


def test_self_guards_keep_their_codes(api, oauth_on):
    me = _user("me@x.com", "admin")
    _user("other@x.com", "admin")
    _sign_in(api, "me@x.com")
    r = api.patch(f"/api/users/{me}", json={"role": "viewer"})
    assert (r.status_code, r.json["code"], r.json["error"]) == (400, "self_role_change", "Cannot change your own role")
    r = api.delete(f"/api/users/{me}")
    assert (r.status_code, r.json["code"], r.json["error"]) == (400, "self_delete", "Cannot delete your own account")


def test_last_admin_cannot_be_demoted_or_deleted_oauth_off(api, oauth_off):
    admin = _user("a@x.com", "admin")
    viewer = _user("v@x.com", "viewer")
    r = api.patch(f"/api/users/{admin}", json={"role": "editor"})
    assert (r.status_code, r.json["code"]) == (400, "last_admin")
    assert r.json["error"] == "Cannot demote the last admin"
    r = api.delete(f"/api/users/{admin}")
    assert (r.status_code, r.json["code"]) == (400, "last_admin")
    assert db.session.get(User, admin).role == "admin"
    # a non-admin is never "the last admin"; keeping the admin role is not a demotion
    assert api.patch(f"/api/users/{admin}", json={"role": "admin"}).status_code == 200
    assert api.delete(f"/api/users/{viewer}").status_code == 200


def test_admin_can_be_demoted_or_deleted_while_another_admin_remains(api, oauth_off):
    a = _user("a@x.com", "admin")
    b = _user("b@x.com", "admin")
    assert api.patch(f"/api/users/{a}", json={"role": "editor"}).status_code == 200
    # b is now the last admin
    assert api.delete(f"/api/users/{b}").json["code"] == "last_admin"
    assert api.patch(f"/api/users/{a}", json={"role": "admin"}).status_code == 200
    assert api.delete(f"/api/users/{b}").status_code == 200


def test_app_token_bearer_is_capped_at_editor_so_user_admin_routes_are_forbidden(api, monkeypatch):
    """The bearer used to be implicit admin (it could demote / delete admins); it is now refused on admin routes."""
    monkeypatch.setattr(auth_service, "_AUTH_ENABLED", True)
    monkeypatch.setattr(auth_service, "_APP_TOKEN", "tok")
    admin = _user("a@x.com", "admin")
    h = {"Authorization": "Bearer tok"}
    assert api.patch(f"/api/users/{admin}", json={"role": "viewer"}, headers=h).status_code == 403
    assert api.delete(f"/api/users/{admin}", headers=h).status_code == 403
    assert db.session.get(User, admin).role == "admin"


# ---------------------------------------------------------------------------
# Templates: codes + length validation
# ---------------------------------------------------------------------------

def test_template_create_codes(api, oauth_off):
    for body, code in [({"name": ""}, "template_name_empty"), ({"category": "XXX"}, "template_invalid_category"),
                       ({"severity": "huge"}, "template_invalid_severity"), ({"title": ""}, "template_title_empty")]:
        r = _make_template(api, **body)
        assert (r.status_code, r.json["code"]) == (400, code), body
    assert _make_template(api).status_code == 201
    r = _make_template(api)
    assert (r.status_code, r.json["code"], r.json["error"]) == (409, "template_name_taken", "Template with this name already exists")


def test_template_update_codes(api, oauth_off):
    a = _make_template(api, name="a").json["id"]
    _make_template(api, name="b")
    for body, code, status in [({"name": " "}, "template_name_empty", 400), ({"name": "b"}, "template_name_taken", 409),
                               ({"category": "XXX"}, "template_invalid_category", 400),
                               ({"severity": "huge"}, "template_invalid_severity", 400),
                               ({"title": ""}, "template_title_empty", 400)]:
        r = api.patch(f"/api/admin/templates/{a}", json=body)
        assert (r.status_code, r.json["code"]) == (status, code), body


def test_template_create_length_limits(api, oauth_off):
    assert _make_template(api, name="n" * 200, title="t" * 500).status_code == 201
    r = _make_template(api, name="n" * 201)
    assert (r.status_code, r.json["code"], r.json["field"], r.json["limit"]) == (400, "too_long", "name", 200)
    assert "200" in r.json["error"]
    r = _make_template(api, name="other", title="t" * 501)
    assert (r.status_code, r.json["code"], r.json["field"], r.json["limit"]) == (400, "too_long", "title", 500)
    # characters, not bytes: 200 Hebrew letters are 400 bytes and still fit
    assert _make_template(api, name="א" * 200, title="x").status_code == 201
    assert db.session.query(FindingTemplate).count() == 2


def test_template_update_length_limits_leave_the_row_untouched(api, oauth_off):
    tid = _make_template(api, name="short").json["id"]
    r = api.patch(f"/api/admin/templates/{tid}", json={"name": "n" * 201})
    assert (r.status_code, r.json["code"], r.json["field"]) == (400, "too_long", "name")
    r = api.patch(f"/api/admin/templates/{tid}", json={"title": "t" * 501, "name": "renamed"})
    assert (r.status_code, r.json["code"], r.json["field"]) == (400, "too_long", "title")
    db.session.expire_all()
    row = db.session.get(FindingTemplate, tid)
    assert (row.name, row.title) == ("short", "Title")
    assert api.patch(f"/api/admin/templates/{tid}", json={"name": "n" * 200, "title": "t" * 500}).status_code == 200


def test_long_text_fields_have_no_limit(api, oauth_off):
    r = _make_template(api, description="d" * 5000, impact="i" * 5000, recommendations="r" * 5000)
    assert r.status_code == 201

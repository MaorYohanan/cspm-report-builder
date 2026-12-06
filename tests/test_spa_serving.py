"""Tests for the /app/ route that serves the built React UI beside the legacy UI.

The route reads app.FRONTEND_DIST; the tests point it at a throwaway folder, so no real build is needed and nothing
outside the temp folder is read.

Run with:
    python -m pytest tests/test_spa_serving.py -v
"""
from __future__ import annotations

import os

import pytest


@pytest.fixture(scope="module")
def app_module():
    for var in ("GOOGLE_CLIENT_ID", "APP_TOKEN"):
        os.environ.pop(var, None)
    import app as app_module  # noqa: PLC0415 - deferred: importing the app is slow

    app_module.app.config["TESTING"] = True
    return app_module


@pytest.fixture()
def dist(tmp_path, app_module, monkeypatch):
    (tmp_path / "assets").mkdir()
    (tmp_path / "index.html").write_text("<!doctype html><title>spa</title>", encoding="utf-8")
    (tmp_path / "assets" / "main-abc123.js").write_text("console.log(1)", encoding="utf-8")
    (tmp_path / "robots.txt").write_text("User-agent: *", encoding="utf-8")
    monkeypatch.setattr(app_module, "FRONTEND_DIST", tmp_path)
    return tmp_path


@pytest.fixture()
def client(app_module):
    return app_module.app.test_client()


def test_not_built_is_a_json_404(client, app_module, tmp_path, monkeypatch):
    monkeypatch.setattr(app_module, "FRONTEND_DIST", tmp_path / "missing")
    resp = client.get("/app/")
    assert resp.status_code == 404
    assert resp.get_json()["error"]


@pytest.mark.parametrize("path", ["/app/", "/app/products", "/app/products/some-id/versions", "/app/governance/exceptions"])
def test_client_routes_get_the_html_shell_without_cache(client, dist, path):
    resp = client.get(path)
    assert resp.status_code == 200
    assert b"<title>spa</title>" in resp.data
    assert "no-cache" in resp.headers["Cache-Control"]


def test_bare_app_redirects_to_the_slash_form(client, dist):
    resp = client.get("/app")
    assert resp.status_code in (301, 308)
    assert resp.headers["Location"].endswith("/app/")


def test_hashed_assets_are_cached_for_a_year(client, dist):
    resp = client.get("/app/assets/main-abc123.js")
    assert resp.status_code == 200
    assert resp.data == b"console.log(1)"
    assert "immutable" in resp.headers["Cache-Control"]
    assert "max-age=31536000" in resp.headers["Cache-Control"]


def test_other_files_revalidate(client, dist):
    resp = client.get("/app/robots.txt")
    assert resp.status_code == 200
    assert "no-cache" in resp.headers["Cache-Control"]


def test_a_missing_file_is_a_404_not_the_html_shell(client, dist):
    resp = client.get("/app/assets/main-OLD999.js")
    assert resp.status_code == 404
    assert b"<title>spa</title>" not in resp.data


@pytest.mark.parametrize("path", ["/app/../app.py", "/app/%2e%2e/app.py", "/app/assets/../../app.py", "/app/..%2fapp.py"])
def test_path_traversal_never_leaves_the_build_folder(client, dist, path):
    resp = client.get(path)
    assert b"serve_spa" not in resp.data  # app.py source must never be served
    assert resp.status_code in (200, 301, 308, 404)


def test_root_redirects_to_the_new_ui_when_it_is_built(client, dist):
    resp = client.get("/")
    assert resp.status_code == 302
    assert resp.headers["Location"].endswith("/app/")


def test_root_without_a_build_never_redirects_into_a_404(client, app_module, tmp_path, monkeypatch):
    monkeypatch.setattr(app_module, "FRONTEND_DIST", tmp_path / "missing")
    resp = client.get("/")
    # Legacy page while it still exists in the tree; a clear JSON 503 once it has been removed. Never a redirect to a dead end.
    assert resp.status_code in (200, 503)
    if resp.status_code == 503:
        assert resp.get_json()["error"]


def test_old_admin_bookmark_lands_in_the_new_admin_area(client, dist):
    resp = client.get("/admin")
    assert resp.status_code == 302
    assert resp.headers["Location"].endswith("/app/admin/users")

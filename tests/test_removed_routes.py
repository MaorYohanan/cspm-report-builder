"""UI upgrade phase 8: the dead routes stay removed, and their live neighbours stay.

Removed (nothing in the React UI or the tests called them): POST /api/upload-html, GET /api/wizi/projects, POST /api/wizi/bulk-fetch.
Kept on purpose: POST /api/wizi/bulk-fetch-single (the bulk import calls it once per query type).

Run with:
    python -m pytest tests/test_removed_routes.py -v
"""
from __future__ import annotations

import os

import pytest


@pytest.fixture(scope="module")
def client():
    for var in ("GOOGLE_CLIENT_ID", "APP_TOKEN"):
        os.environ.pop(var, None)
    import app as app_module  # noqa: PLC0415 - deferred: importing the app is slow

    app_module.app.config["TESTING"] = True
    return app_module.app.test_client()


@pytest.mark.parametrize(
    ("method", "path"),
    [("post", "/api/upload-html"), ("get", "/api/wizi/projects"), ("post", "/api/wizi/bulk-fetch")],
)
def test_dead_routes_are_gone(client, method, path):
    assert getattr(client, method)(path).status_code == 404


def test_the_bulk_import_route_is_still_there(client):
    # No Wiz credentials in the test environment: the route answers 501 ("not configured"), which proves it exists.
    resp = client.post("/api/wizi/bulk-fetch-single", json={})
    assert resp.status_code != 404

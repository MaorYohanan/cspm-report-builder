"""Security audit 2026-12-13: Wiz / AI / data-route fixes (H2, M7-M10, M12, L7-L13, INT-10, DATA-12/13).

No Wiz or Gemini network access, no browser. Every directory is a tmp dir (never the real output/ or states/).

Run with:
    python -m pytest tests/test_security_data_integrations.py -v
"""
from __future__ import annotations

import io
import json
import os
import time
import urllib.error
from datetime import UTC, datetime, timedelta
from pathlib import Path
from unittest.mock import patch

import pytest
from flask import Flask
from sqlalchemy.exc import IntegrityError

import backend.routes.ai as ai_mod
import backend.routes.pipeline as pl
import backend.routes.reports as reports_mod
import backend.routes.wiz as wiz_mod
import backend.services.auth_service as auth_mod
from backend.database import db
from backend.models import AuditEvent, Finding, Product, ProductMemoryEntry, ReportSnapshot, User
from backend.routes.files import files_bp, init_directories
from backend.routes.products import products_bp
from backend.services.wiz_service import (
    MAX_PAGES_PER_FETCH, WizFilterRejectedError, WizService, check_readonly_graphql,
)

ROOT = Path(__file__).resolve().parent.parent


# ---------------------------------------------------------------------------
# fixtures
# ---------------------------------------------------------------------------


@pytest.fixture
def app(tmp_path):
    application = Flask(__name__, template_folder=str(ROOT / "templates"))
    application.config["TESTING"] = True
    application.config["SECRET_KEY"] = "test"
    application.config["SQLALCHEMY_DATABASE_URI"] = "sqlite:///:memory:"
    application.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False
    db.init_app(application)
    states, outputs = tmp_path / "states", tmp_path / "output"
    states.mkdir()
    outputs.mkdir()
    init_directories(tmp_path, states, outputs)
    application.config["STATES_DIR"] = states
    application.config["OUTPUT_DIR"] = outputs
    for bp in (wiz_mod.wiz_bp, products_bp, files_bp, reports_mod.reports_bp, ai_mod.ai_bp, pl.pipeline_bp):
        application.register_blueprint(bp)
    with application.app_context():
        import backend.models  # noqa: F401
        db.create_all()
        yield application
        db.session.remove()
        db.drop_all()


@pytest.fixture
def client(app):
    return app.test_client()


@pytest.fixture
def wiz_env(monkeypatch):
    monkeypatch.setenv("WIZI_CLIENT_ID", "x")
    monkeypatch.setenv("WIZI_CLIENT_SECRET", "y")


@pytest.fixture(autouse=True)
def _tmp_output_dir(app, monkeypatch):
    """render-pdf must never write into (or sweep) the real output/ folder during tests."""
    monkeypatch.setattr(reports_mod, "OUTPUT_DIR", app.config["OUTPUT_DIR"])


def _as_role(monkeypatch, client, role):
    """Switch role enforcement on and sign the test client in with ``role`` (a real User row, role re-read per request)."""
    db.session.add(User(email=f"{role}@example.com", role=role))
    db.session.commit()
    monkeypatch.setattr(auth_mod, "_AUTH_ENABLED", True)
    with client.session_transaction() as sess:
        sess["user_email"] = f"{role}@example.com"
        sess["user_role"] = role


def _events(action):
    return AuditEvent.query.filter_by(action=action).all()


def _http_error(code, body=b"SECRET-UPSTREAM-BODY"):
    return urllib.error.HTTPError("https://wiz.example/graphql", code, "x", {}, io.BytesIO(body))


class FakeWiz:
    """Stands in for WizService in the routes."""

    def __init__(self, graphql=None, fetch=None):
        self._g, self._f = graphql, fetch
        self.queries = []

    def _graphql(self, query, variables=None):
        self.queries.append(query)
        if isinstance(self._g, Exception):
            raise self._g
        return self._g if self._g is not None else {"data": {"ok": True}}

    def fetch_all_findings_paginated(self, qtype, filters=None):
        if isinstance(self._f, Exception):
            raise self._f
        return self._f or []


# ---------------------------------------------------------------------------
# H2: raw GraphQL proxy
# ---------------------------------------------------------------------------

READONLY_OK = [
    "query { issues(first: 1) { totalCount } }",
    "{ resource { subscription { name } } }",                     # `subscription` as a field name is fine
    '{ a(s: "mutation") { b } }',                                  # keyword inside a string
    '{ a(s: """mutation { x }""") { b } }',                        # ... or a block string
    "# mutation\n{ a }",                                           # ... or a comment
    "{ __typename }",
]
READONLY_BAD = [
    "mutation { a }",
    "MUTATION M { a }",
    "# c\rmutation M { a }",                                       # bare CR ends a GraphQL comment
    "# c\r\nmutation M { a }",
    "# c\nmutation M { a }",
    "query Q { a }\nmutation M { b }",
    "subscription S { a }",
    "{ __schema { types { name } } }",
    '{ __type(name: "X") { name } }',
    '{ a(s: "unterminated) { b } }',
    "{ a { b }",
    "{ a } }",
    5,
    None,
    ["mutation { a }"],
]


@pytest.mark.parametrize("q", READONLY_OK)
def test_readonly_check_accepts_plain_queries(q):
    assert check_readonly_graphql(q) is None


@pytest.mark.parametrize("q", READONLY_BAD)
def test_readonly_check_rejects_mutations_introspection_and_junk(q):
    assert check_readonly_graphql(q)


def test_proxy_is_404_when_flag_is_off(client, wiz_env, monkeypatch):
    monkeypatch.delenv("WIZ_GRAPHQL_PROXY", raising=False)
    assert client.post("/api/wizi/graphql", json={"query": "{ a }"}).status_code == 404


def test_proxy_flag_must_be_exactly_1(client, wiz_env, monkeypatch):
    monkeypatch.setenv("WIZ_GRAPHQL_PROXY", "true")
    assert client.post("/api/wizi/graphql", json={"query": "{ a }"}).status_code == 404


def test_proxy_404_even_for_non_admin_when_off(client, wiz_env, monkeypatch):
    monkeypatch.delenv("WIZ_GRAPHQL_PROXY", raising=False)
    _as_role(monkeypatch, client, "editor")
    assert client.post("/api/wizi/graphql", json={"query": "{ a }"}).status_code == 404


def test_proxy_on_requires_admin(client, wiz_env, monkeypatch):
    monkeypatch.setenv("WIZ_GRAPHQL_PROXY", "1")
    _as_role(monkeypatch, client, "editor")
    assert client.post("/api/wizi/graphql", json={"query": "{ a }"}).status_code == 403


def test_proxy_on_admin_runs_a_query_and_audits_length_and_hash_only(client, wiz_env, monkeypatch):
    monkeypatch.setenv("WIZ_GRAPHQL_PROXY", "1")
    _as_role(monkeypatch, client, "admin")
    fake = FakeWiz()
    monkeypatch.setattr(wiz_mod, "get_wiz_service", lambda: fake)
    q = "query { issues(first: 1) { totalCount } }"
    rv = client.post("/api/wizi/graphql", json={"query": q})
    assert rv.status_code == 200 and fake.queries == [q]
    (ev,) = _events("wiz.graphql_proxy")
    details = json.loads(ev.details)
    assert details["length"] == len(q) and len(details["sha256"]) == 64 and details["allowed"] is True
    assert "issues" not in ev.details  # the query text itself is never stored


@pytest.mark.parametrize("q", ["# c\rmutation M { a }", "mutation { a }", "{ __schema { a } }"])
def test_proxy_blocks_mutation_and_introspection_and_still_audits(client, wiz_env, monkeypatch, q):
    monkeypatch.setenv("WIZ_GRAPHQL_PROXY", "1")
    fake = FakeWiz()
    monkeypatch.setattr(wiz_mod, "get_wiz_service", lambda: fake)
    assert client.post("/api/wizi/graphql", json={"query": q}).status_code == 403
    assert fake.queries == []
    (ev,) = _events("wiz.graphql_proxy")
    assert json.loads(ev.details)["allowed"] is False


def test_proxy_non_string_query_is_400_not_500(client, wiz_env, monkeypatch):
    monkeypatch.setenv("WIZ_GRAPHQL_PROXY", "1")
    for bad in (123, ["x"], {"a": 1}):
        assert client.post("/api/wizi/graphql", json={"query": bad}).status_code == 400


def test_proxy_upstream_error_body_is_not_returned(client, wiz_env, monkeypatch):
    monkeypatch.setenv("WIZ_GRAPHQL_PROXY", "1")
    monkeypatch.setattr(wiz_mod, "get_wiz_service", lambda: FakeWiz(graphql=_http_error(500)))
    rv = client.post("/api/wizi/graphql", json={"query": "{ a }"})
    assert rv.status_code == 502
    assert "SECRET-UPSTREAM-BODY" not in rv.get_data(as_text=True)
    assert rv.get_json()["error"] == "Wiz request failed (HTTP 500)"


def test_frontend_does_not_use_the_proxy():
    """The proxy is off by default now; nothing in the UI may depend on it."""
    for folder in ("frontend/src", "static/js"):
        for path in (ROOT / folder).rglob("*"):
            if path.suffix in {".ts", ".tsx", ".js"} and path.is_file():
                assert "wizi/graphql" not in path.read_text(encoding="utf-8", errors="ignore"), path


# ---------------------------------------------------------------------------
# M7: ignore-issue audit + reason cap; L11 generic errors
# ---------------------------------------------------------------------------

UUID = "123e4567-e89b-12d3-a456-426614174000"


def test_ignore_issue_is_audited_with_truncated_reason(client, wiz_env, monkeypatch):
    fake = FakeWiz(graphql={"data": {"x": 1}})
    monkeypatch.setattr(wiz_mod, "get_wiz_service", lambda: fake)
    reason = "r" * 900
    rv = client.post("/api/wizi/ignore-issue", json={"issueId": UUID, "reason": reason, "queryType": "configurationFindings"})
    assert rv.status_code == 200
    (ev,) = _events("wiz.ignore_issue")
    d = json.loads(ev.details)
    assert d["queryType"] == "configurationFindings" and d["issueId"] == UUID and d["ok"] is True
    # route cuts at 500; the audit service may cut further (and add an ellipsis), never longer
    assert d["reason"].startswith("r" * 100) and len(d["reason"]) <= 501
    assert ev.entity_id == UUID


def test_ignore_issue_reason_over_1000_chars_is_400_and_not_sent(client, wiz_env, monkeypatch):
    fake = FakeWiz()
    monkeypatch.setattr(wiz_mod, "get_wiz_service", lambda: fake)
    rv = client.post("/api/wizi/ignore-issue", json={"issueId": UUID, "reason": "r" * 1001})
    assert rv.status_code == 400 and fake.queries == []
    assert client.post("/api/wizi/ignore-issue", json={"issueId": UUID, "reason": "r" * 1000}).status_code == 200


def test_ignore_issue_wiz_errors_are_generic_and_audited(client, wiz_env, monkeypatch):
    monkeypatch.setattr(wiz_mod, "get_wiz_service", lambda: FakeWiz(graphql=_http_error(403)))
    rv = client.post("/api/wizi/ignore-issue", json={"issueId": UUID})
    assert rv.status_code == 502 and "SECRET-UPSTREAM-BODY" not in rv.get_data(as_text=True)
    assert json.loads(_events("wiz.ignore_issue")[-1].details)["ok"] is False

    monkeypatch.setattr(wiz_mod, "get_wiz_service",
                        lambda: FakeWiz(graphql={"errors": [{"message": "SECRET-GRAPHQL-DETAIL"}]}))
    rv = client.post("/api/wizi/ignore-issue", json={"issueId": UUID})
    assert rv.status_code == 502 and "SECRET-GRAPHQL-DETAIL" not in rv.get_data(as_text=True)


# ---------------------------------------------------------------------------
# M8: Wiz 400 fails closed; page cap
# ---------------------------------------------------------------------------


def _svc():
    return WizService(client_id="i", client_secret="s", api_url="https://api.example.com/graphql",
                      auth_url="https://auth.example.com/t")


def test_filtered_400_fails_closed_without_an_unfiltered_retry():
    svc = _svc()
    with patch.object(svc, "_graphql", side_effect=_http_error(400)) as g:
        with pytest.raises(WizFilterRejectedError) as ei:
            svc.fetch_all_findings_paginated("configurationFindings", {"severity": ["HIGH"]})
    assert g.call_count == 1  # the old code issued a second, unfiltered request here
    assert str(ei.value) == "Wiz rejected the filter for configurationFindings"
    assert "SECRET-UPSTREAM-BODY" not in str(ei.value)


def test_unfiltered_400_raises_without_the_body():
    svc = _svc()
    with patch.object(svc, "_graphql", side_effect=_http_error(400)):
        with pytest.raises(RuntimeError) as ei:
            svc.fetch_all_findings_paginated("configurationFindings", None)
    assert not isinstance(ei.value, WizFilterRejectedError)
    assert "SECRET-UPSTREAM-BODY" not in str(ei.value)


def test_a_later_page_400_with_filters_also_fails_closed():
    svc = _svc()
    page1 = {"data": {"configurationFindings": {"nodes": [{"id": "a"}], "pageInfo": {"hasNextPage": True, "endCursor": "c"}}}}
    with patch.object(svc, "_graphql", side_effect=[page1, _http_error(400)]) as g:
        with pytest.raises(WizFilterRejectedError):
            svc.fetch_all_findings_paginated("configurationFindings", {"severity": ["HIGH"]})
    assert g.call_count == 2


def test_page_cap_stops_a_runaway_cursor(monkeypatch):
    monkeypatch.setattr("backend.services.wiz_service.MAX_PAGES_PER_FETCH", 3)
    svc = _svc()
    page = {"data": {"configurationFindings": {"nodes": [{"id": "a"}], "pageInfo": {"hasNextPage": True, "endCursor": "c"}}}}
    with patch.object(svc, "_graphql", return_value=page) as g:
        with pytest.raises(RuntimeError, match="exceeded 3 pages"):
            svc.fetch_all_findings_paginated("configurationFindings", None)
    assert g.call_count == 3


def test_default_page_cap_is_500():
    assert MAX_PAGES_PER_FETCH == 500


BULK = {"subscription": "sub-001", "subscriptionWizId": "id-1", "queryType": "configurationFindings"}


def test_bulk_fetch_filter_rejection_is_a_502_naming_the_type(client, wiz_env, monkeypatch):
    monkeypatch.setattr(wiz_mod, "get_wiz_service",
                        lambda: FakeWiz(fetch=WizFilterRejectedError("Wiz rejected the filter for configurationFindings")))
    rv = client.post("/api/wizi/bulk-fetch-single", json=BULK)
    assert rv.status_code == 502
    body = rv.get_json()
    assert body["error"] == "Wiz rejected the filter for configurationFindings" and body["queryType"] == "configurationFindings"


def test_bulk_fetch_unfiltered_400_is_generic(client, wiz_env, monkeypatch):
    monkeypatch.setattr(wiz_mod, "get_wiz_service",
                        lambda: FakeWiz(fetch=RuntimeError("Wiz 400 for 'configurationFindings' (no filter)")))
    rv = client.post("/api/wizi/bulk-fetch-single", json=BULK)
    assert rv.status_code == 502
    assert rv.get_json()["error"] == "Wiz request failed (HTTP 400) for configurationFindings"


def test_bulk_fetch_http_error_body_is_not_returned(client, wiz_env, monkeypatch):
    monkeypatch.setattr(wiz_mod, "get_wiz_service", lambda: FakeWiz(fetch=_http_error(500)))
    rv = client.post("/api/wizi/bulk-fetch-single", json=BULK)
    assert rv.status_code == 502 and "SECRET-UPSTREAM-BODY" not in rv.get_data(as_text=True)


def test_bulk_fetch_graphql_error_forwards_only_the_request_id(client, wiz_env, monkeypatch):
    exc = RuntimeError("GraphQL error: oops! internal error. SECRET-DETAIL for reference purposes, this is your request id: abc-1")
    monkeypatch.setattr(wiz_mod, "get_wiz_service", lambda: FakeWiz(fetch=exc))
    rv = client.post("/api/wizi/bulk-fetch-single", json=BULK)
    assert rv.status_code == 502
    err = rv.get_json()["error"]
    assert "request id: abc-1" in err and "SECRET-DETAIL" not in err and "configurationFindings" in err


def test_issues_route_filter_rejection_and_http_error(client, wiz_env, monkeypatch):
    monkeypatch.setattr(wiz_mod, "get_wiz_service",
                        lambda: FakeWiz(fetch=WizFilterRejectedError("Wiz rejected the filter for vulnerabilityFindings")))
    rv = client.post("/api/wizi/issues", json={"queryType": "vulnerabilityFindings"})
    assert rv.status_code == 502 and rv.get_json()["error"] == "Wiz rejected the filter for vulnerabilityFindings"
    monkeypatch.setattr(wiz_mod, "get_wiz_service", lambda: FakeWiz(fetch=_http_error(500)))
    rv = client.post("/api/wizi/issues", json={"queryType": "vulnerabilityFindings"})
    assert rv.status_code == 502 and "SECRET-UPSTREAM-BODY" not in rv.get_data(as_text=True)


def test_issues_route_manual_page_graphql_errors_are_generic(client, wiz_env, monkeypatch):
    monkeypatch.setattr(wiz_mod, "get_wiz_service",
                        lambda: FakeWiz(graphql={"errors": [{"message": "SECRET-GRAPHQL-DETAIL"}]}))
    rv = client.post("/api/wizi/issues", json={"queryType": "configurationFindings", "after": "cur"})
    assert rv.status_code == 502 and "SECRET-GRAPHQL-DETAIL" not in rv.get_data(as_text=True)
    assert rv.get_json()["queryType"] == "configurationFindings"


# --- pipeline: one failing type does not abort the scan, and nothing upstream leaks ---------------------------------

class _ScanWiz:
    failing = {"vulnerabilityFindings": WizFilterRejectedError("Wiz rejected the filter for vulnerabilityFindings")}

    def __init__(self, **kw):
        pass

    def _get_token(self):
        return "t"

    def resolve_subscription(self, name):
        return {"ids": ["id1"], "externalIds": [], "names": [name]}

    def fetch_all_findings_paginated(self, qtype, filter_by):
        if qtype in self.failing:
            raise self.failing[qtype]
        if qtype == "configurationFindings":
            return [{"id": "c1", "name": "Keep me", "severity": "HIGH", "rule": {"id": "r1", "name": "Keep me"}}]
        return []


def _product_and_snapshot(status="draft", data=None):
    db.session.add(Product(id="p1", name="P1", owner="o", owner_email="o@example.com", env="prod",
                           subscription_ids=["SUB"]))
    snap = ReportSnapshot(product_id="p1", version="1.0", environment="", version_type="major", status=status,
                          saved_at=datetime.now(UTC), risk_score=0,
                          snapshot_data=data or {"meta": {}, "_scan_status": "fetching"})
    db.session.add(snap)
    db.session.commit()
    return snap.id


def _run_scan(app, sid, monkeypatch, wiz_cls=_ScanWiz):
    monkeypatch.setenv("WIZI_CLIENT_ID", "x")
    monkeypatch.setenv("WIZI_CLIENT_SECRET", "y")
    pl._scan_jobs[sid] = {"status": "fetching", "excluded_by_rules": 0, "product_id": "p1"}
    with patch.object(pl, "WizService", wiz_cls), \
            patch.object(pl, "QUERY_TYPE_MAP", {"configurationFindings": None, "vulnerabilityFindings": None}), \
            patch.object(pl, "build_bulk_filter", lambda *a, **k: {}):
        pl._run_wiz_fetch(app, sid, ["SUB"])
    return pl._scan_jobs.pop(sid)


def test_a_failing_query_type_is_reported_per_type_and_the_rest_is_kept(app, monkeypatch):
    sid = _product_and_snapshot()
    job = _run_scan(app, sid, monkeypatch)
    assert job["status"] == "done" and job["failed_types"] == ["vulnerabilityFindings"]
    snap = db.session.get(ReportSnapshot, sid)
    assert snap.snapshot_data["_scan_failed_types"] == ["vulnerabilityFindings"]
    assert Finding.query.filter_by(snapshot_id=sid).count() == 1


def test_scan_error_text_is_generic(app, monkeypatch):
    class Boom(_ScanWiz):
        def resolve_subscription(self, name):
            raise _http_error(500)

    sid = _product_and_snapshot()
    job = _run_scan(app, sid, monkeypatch, Boom)
    assert job["status"] == "error" and job["error"] == "Wiz request failed (HTTP 500)"
    snap = db.session.get(ReportSnapshot, sid)
    assert snap.snapshot_data["_scan_error"] == "Wiz request failed (HTTP 500)"
    assert "SECRET-UPSTREAM-BODY" not in json.dumps(snap.snapshot_data)


def test_public_scan_error_passes_only_our_own_texts():
    f = pl._public_scan_error
    assert f(RuntimeError("Subscription 'S' not found in Wiz cloud accounts. Verify the name")).startswith("Subscription 'S'")
    assert f(RuntimeError("boom with /app/secret/path")) == "Wiz scan failed (see the server log)"
    assert f(WizFilterRejectedError("Wiz rejected the filter for x")) == "Wiz rejected the filter for x"
    assert f(_http_error(429)) == "Wiz request failed (HTTP 429)"


# ---------------------------------------------------------------------------
# M10: publish vs running scan
# ---------------------------------------------------------------------------


def _p1():
    db.session.add(Product(id="p1", name="P1", owner="o", owner_email="o@example.com", env="prod", subscription_ids=["S"]))
    db.session.commit()


def _draft(client):
    _p1()
    rv = client.post("/api/products/p1/versions", json={"type": "minor", "notes": "n", "snapshot": {"meta": {}, "findings": []}})
    assert rv.status_code == 201, rv.get_data(as_text=True)
    return rv.get_json()


def test_publish_is_409_while_an_in_memory_scan_runs(client):
    ver = _draft(client)["version"]
    snap = ReportSnapshot.query.filter_by(product_id="p1").one()
    pl._scan_jobs[snap.id] = {"status": "fetching", "product_id": "p1"}
    try:
        rv = client.post(f"/api/products/p1/versions/{ver}/publish")
        assert rv.status_code == 409 and rv.get_json()["error"] == "A scan is still running"
        assert db.session.get(ReportSnapshot, snap.id).status == "draft"
    finally:
        pl._scan_jobs.pop(snap.id, None)
    assert client.post(f"/api/products/p1/versions/{ver}/publish").status_code == 200


def test_publish_honours_a_fresh_persisted_fetching_marker_but_not_a_stale_one(client):
    ver = _draft(client)["version"]
    snap = ReportSnapshot.query.filter_by(product_id="p1").one()
    snap.snapshot_data = {**(snap.snapshot_data or {}), "_scan_status": "fetching"}
    snap.saved_at = datetime.now(UTC)
    db.session.commit()
    assert client.post(f"/api/products/p1/versions/{ver}/publish").status_code == 409
    snap.saved_at = datetime.now(UTC) - timedelta(minutes=30)  # interrupted scan: marker is stale
    db.session.commit()
    assert client.post(f"/api/products/p1/versions/{ver}/publish").status_code == 200


def test_scan_aborts_without_writing_when_the_snapshot_was_published_during_the_fetch(app, monkeypatch):
    sid = _product_and_snapshot()
    real = pl._lock_snapshot
    calls = []

    def published_before_first_read(snapshot_id):
        calls.append(snapshot_id)
        if len(calls) == 1:  # the publish lands while the Wiz fetch was running
            db.session.get(ReportSnapshot, snapshot_id).status = "published"
            db.session.commit()
        return real(snapshot_id)

    before = dict(db.session.get(ReportSnapshot, sid).snapshot_data)
    with patch.object(pl, "_lock_snapshot", published_before_first_read):
        job = _run_scan(app, sid, monkeypatch)
    assert calls == [sid]  # aborted at the first check, nothing stored
    assert job["status"] == "error" and "published" in job["error"]
    db.session.expire_all()
    snap = db.session.get(ReportSnapshot, sid)
    assert snap.status == "published" and snap.snapshot_data == before  # never written (no _scan_error either)
    assert Finding.query.filter_by(snapshot_id=sid).count() == 0


def test_scan_rolls_back_when_published_right_before_the_final_commit(app, monkeypatch):
    sid = _product_and_snapshot()
    real = pl._lock_snapshot
    calls = []

    def second_call_sees_published(snapshot_id):
        calls.append(snapshot_id)
        snap = real(snapshot_id)
        if len(calls) == 2:
            snap.status = "published"  # as if a publish had committed between the two reads
        return snap

    with patch.object(pl, "_lock_snapshot", second_call_sees_published):
        job = _run_scan(app, sid, monkeypatch)
    assert len(calls) == 2
    assert job["status"] == "error"
    db.session.expire_all()
    snap = db.session.get(ReportSnapshot, sid)
    assert snap.status == "draft" and snap.snapshot_data.get("_scan_status") == "fetching"
    assert Finding.query.filter_by(snapshot_id=sid).count() == 0


# ---------------------------------------------------------------------------
# M9: AI role + cap; L11 generic AI errors
# ---------------------------------------------------------------------------


def test_duplicate_detection_and_diff_summary_need_editor(client, monkeypatch):
    _p1()
    _as_role(monkeypatch, client, "viewer")
    assert client.get("/api/products/p1/findings/detect-duplicates").status_code == 403
    assert client.post("/api/generate-diff-summary", json={}).status_code == 403


def _product_with_findings(n, category="CSPM"):
    _p1()
    snap = ReportSnapshot(product_id="p1", version="1.0", environment="", version_type="major", status="draft",
                          saved_at=datetime.now(UTC), risk_score=0, snapshot_data={})
    db.session.add(snap)
    db.session.flush()
    for i in range(n):
        db.session.add(Finding(snapshot_id=snap.id, severity="low",
                               finding_data={"id": f"F-{i}", "title": f"t{i}", "description": "d", "category": category}))
    db.session.commit()


def test_duplicate_detection_is_capped_at_100_ai_calls_and_flags_truncation(client, monkeypatch):
    from backend.services.ai_service import GeminiService

    _product_with_findings(70)  # 70*69/2 = 2415 pairs > 2000
    svc = GeminiService(api_key="k")
    calls = []

    def fake_call(**kw):
        calls.append(kw)
        return "[]", "m"

    monkeypatch.setattr(svc, "_call_gemini", fake_call)
    monkeypatch.setattr(ai_mod, "get_gemini_service", lambda: svc)
    rv = client.get("/api/products/p1/findings/detect-duplicates")
    assert rv.status_code == 200
    body = rv.get_json()
    assert body["truncated"] is True and len(calls) == 100
    assert any("truncated" in w for w in body["warnings"])


def test_duplicate_detection_under_the_cap_has_no_truncated_flag(client, monkeypatch):
    from backend.services.ai_service import GeminiService

    _product_with_findings(10)
    svc = GeminiService(api_key="k")
    monkeypatch.setattr(svc, "_call_gemini", lambda **kw: ("[]", "m"))
    monkeypatch.setattr(ai_mod, "get_gemini_service", lambda: svc)
    body = client.get("/api/products/p1/findings/detect-duplicates").get_json()
    assert "truncated" not in body and body["pairs"] == []


def test_duplicate_detection_errors_are_generic(client, monkeypatch):
    _product_with_findings(4)

    class Boom:
        def detect_duplicate_findings(self, **kw):
            raise RuntimeError("API error 403: SECRET-GEMINI-BODY")

    monkeypatch.setattr(ai_mod, "get_gemini_service", lambda: Boom())
    rv = client.get("/api/products/p1/findings/detect-duplicates")
    assert rv.status_code == 502 and rv.get_json() == {"error": "AI request failed"}

    def no_key():
        raise RuntimeError("Gemini API key not configured: SECRET")

    monkeypatch.setattr(ai_mod, "get_gemini_service", no_key)
    rv = client.get("/api/products/p1/findings/detect-duplicates")
    assert rv.status_code == 501 and "SECRET" not in rv.get_data(as_text=True)


def test_ai_routes_return_a_generic_message_for_runtime_errors(client, monkeypatch):
    class Boom:
        def improve_text(self, **kw):
            raise RuntimeError("API error 429: SECRET-GEMINI-BODY")

    monkeypatch.setattr(ai_mod, "GEMINI_API_KEY", "k")
    monkeypatch.setattr(ai_mod, "get_gemini_service", lambda: Boom())
    rv = client.post("/api/suggest", json={"text": "hello"})
    assert rv.status_code == 502 and rv.get_json() == {"error": "AI request failed"}


# ---------------------------------------------------------------------------
# L8 / L9 / L10: save_version validation
# ---------------------------------------------------------------------------

GOOD_IMG = "data:image/png;base64,iVBORw0KGgo="
BAD_EVIDENCE = [
    "javascript:alert(1)", "data:image/svg+xml,<svg onload=x>", "https://evil.example/x.png",
    "data:text/html;base64,PGI+", "data:image/png;base64,", "", 5, None, {"url": GOOD_IMG}, 'data:image/png;base64,AA"onerror=x',
]


def _save(client, snapshot, **extra):
    body = {"type": "minor", "notes": "n", "snapshot": snapshot, **extra}
    return client.post("/api/products/p1/versions", json=body)


def _stored():
    snap = ReportSnapshot.query.filter_by(product_id="p1").order_by(ReportSnapshot.id.desc()).first()
    return snap, [f.finding_data for f in Finding.query.filter_by(snapshot_id=snap.id).all()]


def test_save_version_drops_underscore_keys_and_keeps_the_rest(client):
    _p1()
    rv = _save(client, {"meta": {"client": "c"}, "findings": [], "_scan_status": "fetching", "_scan_error": "x",
                        "_anything": 1, "keep": 2})
    assert rv.status_code == 201
    snap, _ = _stored()
    assert set(snap.snapshot_data) == {"meta", "keep"}


def test_save_version_filters_evidence_to_png_jpeg_gif_webp_data_urls(client):
    _p1()
    ok = [GOOD_IMG, "data:image/jpeg;base64,/9j/4AAQ", "data:image/jpg;base64,/9j/4AAQ", "data:image/gif;base64,R0lGOD==",
          "data:image/webp;base64,UklGRg=="]
    rv = _save(client, {"meta": {}, "findings": [{"id": "A", "severity": "high", "evidence": [*BAD_EVIDENCE, *ok]},
                                                {"id": "B", "severity": "low", "evidence": "not-a-list"}]})
    assert rv.status_code == 201
    _, findings = _stored()
    by_id = {f["id"]: f for f in findings}
    assert by_id["A"]["evidence"] == ok
    assert by_id["B"]["evidence"] == []


def test_save_version_field_validation(client):
    _p1()
    # findings must be a list
    assert _save(client, {"meta": {}, "findings": {"a": 1}}).status_code == 400
    assert _save(client, {"meta": {}, "findings": "x"}).status_code == 400
    # body must be an object
    assert client.post("/api/products/p1/versions", json=[1, 2]).status_code == 400
    # severity longer than String(20) is cut instead of breaking the insert; reportVersion is cut to 20
    rv = _save(client, {"meta": {"reportVersion": "9" * 50}, "findings": [{"id": "A", "severity": "X" * 80}]})
    assert rv.status_code == 201, rv.get_data(as_text=True)
    snap, _ = _stored()
    assert snap.report_version == "9" * 20
    assert Finding.query.filter_by(snapshot_id=snap.id).one().severity == "x" * 20
    # a non-text reportVersion falls back to 1.0 (the draft above is updated in place)
    assert _save(client, {"meta": {"reportVersion": {"a": 1}}, "findings": []}, type="draft").status_code == 201
    assert _stored()[0].report_version == "1.0"


def test_save_version_notes_must_be_text_and_at_most_1000(client):
    _p1()
    rv = client.post("/api/products/p1/versions", json={"type": "minor", "notes": {"a": 1}, "snapshot": {"findings": []}})
    assert rv.status_code == 201
    assert _stored()[0].version_notes == ""
    rv = client.post("/api/products/p1/versions", json={"type": "draft", "notes": "n" * 5000, "snapshot": {"findings": []}})
    assert rv.status_code == 201
    assert _stored()[0].version_notes == "n" * 1000


def test_empty_severity_is_stored_with_the_column_default(client):
    _p1()
    assert _save(client, {"findings": [{"id": "A", "severity": ""}, {"id": "B"}]}).status_code == 201
    snap, _ = _stored()
    assert {f.severity for f in Finding.query.filter_by(snapshot_id=snap.id)} == {"medium"}


# ---------------------------------------------------------------------------
# DATA-12 / DATA-13
# ---------------------------------------------------------------------------


def test_product_ids_with_separators_are_rejected_not_rewritten(client):
    _p1()
    # "p..1" used to be rewritten to "p1" and hit the real product
    assert client.get("/api/products/p..1/versions").status_code == 400
    assert client.get("/api/products/p1/versions").status_code == 200


def test_memory_upsert_survives_a_concurrent_insert(client, monkeypatch):
    _p1()
    real_commit = db.session.commit
    state = {"n": 0}

    def racing_commit():
        state["n"] += 1
        if state["n"] == 1:
            db.session.rollback()
            db.session.add(ProductMemoryEntry(product_id="p1", subscription="sub", title="t", reason="old", source="excepted"))
            real_commit()  # the competing writer wins
            raise IntegrityError("INSERT", {}, Exception("UNIQUE constraint failed"))
        real_commit()

    monkeypatch.setattr(db.session, "commit", racing_commit)
    rv = client.post("/api/products/p1/memory/entry", json={"subscription": "Sub", "title": "T", "reason": "new", "source": "excepted"})
    assert rv.status_code == 200, rv.get_data(as_text=True)
    monkeypatch.undo()
    rows = ProductMemoryEntry.query.filter_by(product_id="p1").all()
    assert len(rows) == 1 and rows[0].reason == "new"


# ---------------------------------------------------------------------------
# M12 / L7 / L8 / L12: files
# ---------------------------------------------------------------------------


def test_upload_state_rejects_non_objects_bad_meta_and_bad_bytes(client):
    def post(data):
        return client.post("/api/upload-state", data=data, content_type="application/json")

    assert post(json.dumps([1, 2])).status_code == 400
    assert post(json.dumps("x")).status_code == 400
    assert post(json.dumps({"meta": [1]})).status_code == 400
    assert post(json.dumps({"meta": "x"})).status_code == 400
    assert post(b"\xff\xfe\x00bad").status_code == 400  # UnicodeDecodeError
    assert post(b"[" * 200000 + b"]" * 200000).status_code == 400  # RecursionError
    assert post(json.dumps({"meta": {"client": "c"}})).status_code == 201
    assert post(json.dumps({"findings": []})).status_code == 201  # meta is optional


def test_upload_state_multipart_with_bad_bytes_is_400(client):
    rv = client.post("/api/upload-state", data={"file": (io.BytesIO(b"\xff\xfe"), "s.json")},
                     content_type="multipart/form-data")
    assert rv.status_code == 400


def test_upload_state_size_cap(client, monkeypatch):
    import backend.routes.files as files_mod

    monkeypatch.setattr(files_mod, "MAX_STATE_BYTES", 100)
    big = json.dumps({"meta": {}, "pad": "x" * 500})
    assert client.post("/api/upload-state", data=big, content_type="application/json").status_code == 413
    rv = client.post("/api/upload-state", data={"file": (io.BytesIO(big.encode()), "s.json")}, content_type="multipart/form-data")
    assert rv.status_code == 413


def test_upload_state_count_cap(client, app, monkeypatch):
    import backend.routes.files as files_mod

    monkeypatch.setattr(files_mod, "MAX_STATE_FILES", 3)
    for _ in range(3):
        assert client.post("/api/upload-state", json={"meta": {}}).status_code == 201
    rv = client.post("/api/upload-state", json={"meta": {}})
    assert rv.status_code == 507 and "full" in rv.get_json()["error"]
    assert len(list(app.config["STATES_DIR"].glob("state_*.json"))) == 3
    assert list(app.config["STATES_DIR"].glob(".tmp_*")) == []


def test_list_states_survives_malformed_files(client, app):
    d = app.config["STATES_DIR"]
    (d / "state_aaaaaaaaaaaa.json").write_text(json.dumps({"meta": {"client": "Good", "reportDate": "01/01/2026"}}), encoding="utf-8")
    (d / "state_bbbbbbbbbbbb.json").write_text(json.dumps({"meta": [1, 2]}), encoding="utf-8")     # meta not a dict
    (d / "state_cccccccccccc.json").write_text(json.dumps([1, 2]), encoding="utf-8")               # not an object
    (d / "state_dddddddddddd.json").write_text(json.dumps({"meta": "x"}), encoding="utf-8")
    (d / "state_eeeeeeeeeeee.json").write_bytes(b"\xff\xfe")                                        # not UTF-8
    (d / "state_ffffffffffff.json").write_text("{not json", encoding="utf-8")
    (d / "state_111111111111.json").write_text("[" * 100000, encoding="utf-8")                     # RecursionError
    rv = client.get("/api/list-states")
    assert rv.status_code == 200
    by_id = {s["id"]: s for s in rv.get_json()}
    assert by_id["aaaaaaaaaaaa"]["corrupted"] is False and by_id["aaaaaaaaaaaa"]["client"] == "Good"
    for sid in ("bbbbbbbbbbbb", "cccccccccccc", "dddddddddddd", "eeeeeeeeeeee", "ffffffffffff", "111111111111"):
        assert by_id[sid]["corrupted"] is True and by_id[sid]["client"] == ""


def test_state_id_match_is_full_not_prefix(client):
    assert client.get("/api/download-state/aaaaaaaaaaaa%0A").status_code == 404
    assert client.delete("/api/delete-state/aaaaaaaaaaaa%0A").status_code == 404


def test_output_download_and_delete_require_a_regular_file_inside_output(client, app, tmp_path):
    out = app.config["OUTPUT_DIR"]
    (out / "a.pdf").write_bytes(b"%PDF")
    (out / "subdir").mkdir()
    assert client.get("/api/download-output/a.pdf").status_code == 200
    assert client.get("/api/download-output/subdir").status_code == 404          # a directory
    assert client.delete("/api/delete-output/subdir").status_code == 404
    assert (out / "subdir").is_dir()
    assert client.get("/api/download-output/..%2F..%2Fetc%2Fpasswd").status_code == 404
    # a symlink inside output/ that points outside it
    outside = tmp_path / "outside.txt"
    outside.write_text("secret")
    link = out / "link.txt"
    try:
        link.symlink_to(outside)
    except (OSError, NotImplementedError):
        link = None
    if link is not None:
        assert client.get("/api/download-output/link.txt").status_code == 404
        assert client.delete("/api/delete-output/link.txt").status_code == 404
        assert outside.exists()
    assert client.delete("/api/delete-output/a.pdf").status_code == 200
    assert not (out / "a.pdf").exists()


# ---------------------------------------------------------------------------
# M12: PDF persistence + retention (the Library "Outputs" tab keeps working)
# ---------------------------------------------------------------------------


def test_render_pdf_writes_atomically_streams_from_memory_and_lists_in_outputs(client, app, monkeypatch):
    out = app.config["OUTPUT_DIR"]
    monkeypatch.setattr(reports_mod.pdf_service, "render_pdf", lambda html, meta: b"%PDF-1.4 fake")
    rv = client.post("/api/render-pdf", json={"html": "<p>x</p>", "meta": {"client": "Acme"}})
    assert rv.status_code == 200 and rv.data == b"%PDF-1.4 fake"
    files = [p.name for p in out.iterdir()]
    assert len(files) == 1 and files[0].startswith("cspm_report_") and files[0].endswith(".pdf")  # no .tmp_ leftovers
    listed = client.get("/api/list-outputs").get_json()
    assert [f["filename"] for f in listed["files"]] == files and listed["total"] == 1
    assert client.get(f"/api/download-output/{files[0]}").data == b"%PDF-1.4 fake"


def test_retention_keeps_newest_200_and_drops_files_older_than_30_days(tmp_path):
    now = time.time()
    for i in range(230):  # all recent, distinct mtimes: i=0 is the newest
        f = tmp_path / f"r{i:03d}.pdf"
        f.write_bytes(b"x")
        os.utime(f, (now - i, now - i))
    old = tmp_path / "old.pdf"
    old.write_bytes(b"x")
    os.utime(old, (now - 31 * 86400, now - 31 * 86400))
    (tmp_path / ".gitkeep").write_bytes(b"")
    os.utime(tmp_path / ".gitkeep", (now - 99 * 86400,) * 2)
    removed = reports_mod.enforce_output_retention(tmp_path, now=now)
    left = sorted(p.name for p in tmp_path.iterdir())
    assert removed == 31
    assert ".gitkeep" in left and "old.pdf" not in left
    pdfs = [n for n in left if n.endswith(".pdf")]
    assert len(pdfs) == 200 and pdfs[0] == "r000.pdf" and pdfs[-1] == "r199.pdf"


def test_retention_never_deletes_the_file_just_written_and_clears_stale_tmp_files(tmp_path):
    now = time.time()
    fresh = tmp_path / "fresh.pdf"
    fresh.write_bytes(b"x")
    os.utime(fresh, (now - 40 * 86400,) * 2)  # even an "old" one is kept when named as `keep`
    stale = tmp_path / ".tmp_abc.pdf"
    stale.write_bytes(b"x")
    os.utime(stale, (now - 7200,) * 2)
    young = tmp_path / ".tmp_def.pdf"
    young.write_bytes(b"x")
    reports_mod.enforce_output_retention(tmp_path, keep=fresh, now=now)
    assert fresh.exists() and not stale.exists() and young.exists()


def test_retention_never_raises(tmp_path):
    assert reports_mod.enforce_output_retention(tmp_path / "does-not-exist") == 0


def test_atomic_pdf_write_cleans_up_when_replace_fails(tmp_path, monkeypatch):
    def boom(src, dst):
        raise OSError("disk full")

    work = tmp_path / "work"
    work.mkdir()
    monkeypatch.setattr(reports_mod.os, "replace", boom)
    with pytest.raises(OSError):
        reports_mod._write_output_atomic(work, "x.pdf", b"data")
    assert list(work.iterdir()) == []


# ---------------------------------------------------------------------------
# L8 / L10: meta validation and evidence filtering in the export routes
# ---------------------------------------------------------------------------

BAD_META = [[1, 2], "text", 5, {"client": 5}, {"reportDate": ["01/01/2026"]}, {"footerText": {"a": 1}}, {"env": 1}]


@pytest.mark.parametrize("meta", BAD_META)
def test_render_pdf_validates_meta_before_rendering(client, monkeypatch, meta):
    called = []
    monkeypatch.setattr(reports_mod.pdf_service, "render_pdf", lambda html, m: called.append(1) or b"%PDF")
    rv = client.post("/api/render-pdf", json={"html": "<p>x</p>", "meta": meta})
    assert rv.status_code == 400 and called == []


@pytest.mark.parametrize("meta", BAD_META)
def test_export_zip_validates_meta_before_rendering(client, monkeypatch, meta):
    called = []
    monkeypatch.setattr(reports_mod.pdf_service, "render_pdf", lambda html, m: called.append(1) or b"%PDF")
    rv = client.post("/api/export-zip", json={"html": "<p>x</p>", "meta": meta, "findings": []})
    assert rv.status_code == 400 and called == []


@pytest.mark.parametrize("meta", BAD_META)
def test_export_html_validates_meta_before_rendering(client, meta):
    rv = client.post("/api/export/html", json={"meta": meta, "findings": []})
    assert rv.status_code == 400


def test_meta_null_or_missing_is_still_accepted(client, monkeypatch):
    monkeypatch.setattr(reports_mod.pdf_service, "render_pdf", lambda html, m: b"%PDF")
    assert client.post("/api/export-zip", json={"html": "<p>x</p>", "findings": []}).status_code == 200
    assert client.post("/api/export-zip", json={"html": "<p>x</p>", "meta": None, "findings": []}).status_code == 200
    assert client.post("/api/export/html", json={"findings": []}).status_code == 200


def test_export_html_drops_non_image_evidence(client):
    snapshot = {"version": 1, "meta": {"reportDate": "05/11/2026"}, "findings": [
        {"id": "A", "title": "t", "severity": "high", "evidence": [*BAD_EVIDENCE, GOOD_IMG]}]}
    rv = client.post("/api/export/html", json=snapshot)
    assert rv.status_code == 200
    html = rv.get_data(as_text=True)
    assert GOOD_IMG in html
    assert "svg onload" not in html and "javascript:alert" not in html and "evil.example" not in html


def test_svg_evidence_is_kept(client):
    svg = "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4="
    snapshot = {"version": 1, "meta": {"reportDate": "05/11/2026"}, "findings": [
        {"id": "A", "title": "t", "severity": "high", "evidence": [svg]}]}
    rv = client.post("/api/export/html", json=snapshot)
    assert rv.status_code == 200 and svg in rv.get_data(as_text=True)

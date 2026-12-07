"""Wiz answers some pages with its generic "oops! an internal error has occurred" (seen on a tenant-wide
softwareSupplyChainFindings fetch in the bulk import). fetch_all_findings_paginated retries the SAME page (same cursor)
with half the page size, a bounded number of times, and still fails loudly when Wiz keeps failing.

No Wiz credentials or network access required.

Run with:
    python -m pytest tests/test_wiz_internal_error_retry.py -v
"""
from __future__ import annotations

from unittest.mock import patch

import pytest

from backend.services.wiz_service import WizService

INTERNAL = {"errors": [{"message": "oops! an internal error has occurred. for reference purposes, this is your request id: x"}]}


def _page(nodes, has_next=False, cursor=None):
    return {"data": {"softwareSupplyChainFindings": {"nodes": nodes, "pageInfo": {"hasNextPage": has_next, "endCursor": cursor}}}}


def _svc():
    return WizService(client_id="i", client_secret="s", api_url="https://api.example.com/graphql", auth_url="https://auth.example.com/t")


@pytest.fixture(autouse=True)
def _no_sleep():
    with patch("backend.services.wiz_service.time.sleep") as sl:
        yield sl


def test_a_transient_internal_error_is_retried_with_a_smaller_page(_no_sleep):
    svc = _svc()
    calls = []

    def fake(query, variables):
        calls.append(dict(variables))
        return INTERNAL if len(calls) == 1 else _page([{"id": "a"}])

    with patch.object(svc, "_graphql", side_effect=fake):
        nodes = svc.fetch_all_findings_paginated("softwareSupplyChainFindings", {})
    assert [n["id"] for n in nodes] == ["a"]
    assert [c["first"] for c in calls] == [500, 250]
    assert _no_sleep.called


def test_the_retry_keeps_the_cursor_of_the_failed_page():
    svc = _svc()
    calls = []

    def fake(query, variables):
        calls.append(dict(variables))
        if len(calls) == 1:
            return _page([{"id": "a"}], has_next=True, cursor="CUR1")
        if len(calls) == 2:
            return INTERNAL
        return _page([{"id": "b"}])

    with patch.object(svc, "_graphql", side_effect=fake):
        nodes = svc.fetch_all_findings_paginated("softwareSupplyChainFindings", {})
    assert [n["id"] for n in nodes] == ["a", "b"]  # nothing duplicated, nothing lost
    assert calls[1].get("after") == "CUR1" and calls[2].get("after") == "CUR1"


def test_persistent_internal_errors_still_fail_loudly_after_three_retries():
    svc = _svc()
    with patch.object(svc, "_graphql", return_value=INTERNAL) as g:
        with pytest.raises(RuntimeError, match="internal error"):
            svc.fetch_all_findings_paginated("softwareSupplyChainFindings", {})
    assert g.call_count == 4  # first try + 3 retries


def test_other_graphql_errors_are_not_retried():
    svc = _svc()
    with patch.object(svc, "_graphql", return_value={"errors": [{"message": "Field 'x' not found"}]}) as g:
        with pytest.raises(RuntimeError, match="not found"):
            svc.fetch_all_findings_paginated("softwareSupplyChainFindings", {})
    assert g.call_count == 1


# --- the route: a Wiz-side error is a 502 that names Wiz, not our own "Internal error" 500 -------------------------

@pytest.fixture()
def client(monkeypatch):
    import os

    for var in ("GOOGLE_CLIENT_ID", "APP_TOKEN"):
        os.environ.pop(var, None)
    import app as app_module  # noqa: PLC0415

    app_module.app.config["TESTING"] = True
    monkeypatch.setenv("WIZI_CLIENT_ID", "x")
    monkeypatch.setenv("WIZI_CLIENT_SECRET", "y")
    return app_module.app.test_client()


class _FakeWiz:
    def __init__(self, exc):
        self.exc = exc

    def fetch_all_findings_paginated(self, query_type, filter_by):
        raise self.exc


BODY = {"subscription": "sub-001", "subscriptionWizId": "id-1", "queryType": "softwareSupplyChainFindings"}


def test_a_wiz_graphql_error_is_a_502_with_wizs_message(client, monkeypatch):
    exc = RuntimeError("GraphQL error: oops! an internal error has occurred. for reference purposes, this is your request id: abc")
    monkeypatch.setattr("backend.routes.wiz.get_wiz_service", lambda: _FakeWiz(exc))
    resp = client.post("/api/wizi/bulk-fetch-single", json=BODY)
    assert resp.status_code == 502
    assert "request id: abc" in resp.get_json()["error"]
    assert "softwareSupplyChainFindings" in resp.get_json()["error"]


def test_any_other_failure_is_still_a_plain_500(client, monkeypatch):
    monkeypatch.setattr("backend.routes.wiz.get_wiz_service", lambda: _FakeWiz(RuntimeError("boom with /app/secret/path")))
    resp = client.post("/api/wizi/bulk-fetch-single", json=BODY)
    assert resp.status_code == 500
    assert resp.get_json() == {"error": "Internal error"}


# --- SSC: Wiz cannot filter it by subscription; the route narrows the tenant-wide answer itself ---------------------

class _SscWiz:
    def __init__(self):
        self.filters = None

    def fetch_all_findings_paginated(self, query_type, filter_by):
        self.filters = filter_by
        return [
            {"id": "keep", "resource": {"subscription": {"externalId": "ext-1"}}},
            {"id": "other", "resource": {"subscription": {"externalId": "ext-9"}}},
            {"id": "none", "resource": {"subscription": None}},
        ]


def test_bulk_ssc_returns_only_the_chosen_subscription_with_its_name(client, monkeypatch):
    fake = _SscWiz()
    monkeypatch.setattr("backend.routes.wiz.get_wiz_service", lambda: fake)
    body = {**BODY, "subscriptionExternalId": "ext-1", "subscriptionName": "Sub One"}
    resp = client.post("/api/wizi/bulk-fetch-single", json=body)
    assert resp.status_code == 200
    nodes = resp.get_json()["result"]["nodes"]
    assert [n["id"] for n in nodes] == ["keep"]
    assert nodes[0]["resource"]["subscription"]["name"] == "Sub One"
    assert resp.get_json()["result"]["totalCount"] == 1
    assert fake.filters == {"severity": {"equals": ["CRITICAL", "HIGH"]}, "status": {"equals": ["OPEN", "IN_PROGRESS"]}}

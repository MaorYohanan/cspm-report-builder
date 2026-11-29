"""Bulk import: a stale autocomplete pick must never attach to a differently named subscription, in the real browser.

Same harness as tests/test_smart_templates_v4_account_ids_browser.py (temporary COPY of the app on PORT 8765, Playwright
+ Microsoft Edge, Wiz mocked at the network layer with page.route; never instance/app.db, never port 8080).

Rule (handleBulkImport in wizi.js): the picked ids (subscriptionWizId / subscriptionExternalId / subscriptionName) are
sent to /api/wizi/bulk-fetch-single ONLY when the picked name equals the typed name exactly (case-sensitive); otherwise
only the typed `subscription` is sent and the server resolves it.
"""
from __future__ import annotations

import json

import pytest

from tests.test_bl24_browser import server, page  # noqa: F401  (fixtures)
from tests.test_smart_templates_v4_account_ids_browser import (  # noqa: F401
    SUB_A, SUB_B, EXT_A, _mock, _pick, _type, _unmock, _vulns, _wait)

ID_KEYS = ("subscriptionWizId", "subscriptionExternalId", "subscriptionName")


def _run_bulk_fetch(pg):
    """Click the bulk import button and wait for the 11 stages to finish; return every /api/wizi/* request seen meanwhile."""
    seen = []
    handler = lambda req: seen.append((req.method, req.url.split("/api/wizi/", 1)[1], json.loads(req.post_data or "{}"))) if "/api/wizi/" in req.url else None
    pg.on("request", handler)
    try:
        pg.evaluate("() => document.getElementById('btn-bulk-import').click()")
        _wait(pg, "() => document.getElementById('bulk-import-actions').style.display !== 'none'", "bulk results were not rendered")
    finally:
        pg.remove_listener("request", handler)
    return seen


def test_bulk_typed_b_with_a_picked_elsewhere_sends_b_only(page, server):
    _mock(page, {"vulnerabilityFindings": _vulns(SUB_B)})
    try:
        _type(page, "bulk-import-sub", SUB_B)                      # typed, never picked
        _pick(page, "wizi-project", SUB_A)                         # the stale pick (other field)
        assert page.evaluate("() => document.getElementById('bulk-import-sub').value") == SUB_B
        seen = _run_bulk_fetch(page)
        print("BULK REQUESTS:", len(seen), sorted({s[1] for s in seen}))
        assert len(seen) == 11, seen
        assert {s[1] for s in seen} == {"bulk-fetch-single"}
        assert len({s[2]["queryType"] for s in seen}) == 11
        for _, _, body in seen:
            assert body["subscription"] == SUB_B, body
            for k in ID_KEYS:
                assert k not in body, (k, body)
            assert "wiz-uuid-a" not in json.dumps(body) and EXT_A not in json.dumps(body) and SUB_A not in json.dumps(body)
        assert page.page_errors == []
    finally:
        _unmock(page)


def test_bulk_normal_flow_pick_a_import_a_sends_the_picked_ids(page, server):
    _mock(page, {"vulnerabilityFindings": _vulns(SUB_B)})
    try:
        _pick(page, "bulk-import-sub", SUB_A)
        seen = _run_bulk_fetch(page)
        assert len(seen) == 11, seen
        for _, ep, body in seen:
            assert ep == "bulk-fetch-single"
            assert body["subscription"] == SUB_A
            assert body["subscriptionWizId"] == "wiz-uuid-a" and body["subscriptionExternalId"] == EXT_A and body["subscriptionName"] == SUB_A
        assert page.page_errors == []
    finally:
        _unmock(page)


def test_bulk_picked_a_then_case_changed_is_not_treated_as_a_pick(page, server):
    _mock(page, {"vulnerabilityFindings": _vulns(SUB_B)})
    try:
        _pick(page, "bulk-import-sub", SUB_A)
        _pick(page, "wizi-project", SUB_A)                          # pick lives in the shared state
        _type(page, "bulk-import-sub", SUB_A.lower())               # typing resets the pick
        seen = _run_bulk_fetch(page)
        for _, _, body in seen:
            assert body["subscription"] == SUB_A.lower()
            for k in ID_KEYS:
                assert k not in body, body
    finally:
        _unmock(page)

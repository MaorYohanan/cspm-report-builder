"""Single query: a stale autocomplete pick must never attach to a differently named subscription, in the real browser.

Same harness as tests/test_bulk_stale_pick_browser.py (temporary COPY of the app on PORT 8765, Playwright + Microsoft Edge, Wiz
mocked at the network layer with page.route; never instance/app.db, never port 8080).

Rule (fetchWiziIssues in wizi.js, same guard as handleBulkImport): the picked ids (subscriptionWizId / subscriptionExternalId /
subscriptionName) are sent to /api/wizi/issues ONLY when the picked name equals the typed subscription exactly (case-sensitive);
otherwise only the typed `subscription` is sent and the server resolves it.

The stale state is reachable like this: the autocomplete pick lives in ONE shared state, typing in any autocomplete input resets
it, but the free-text field "wizi-subscription" is not an autocomplete: pick A in the bulk field, then type B in the free-text field.
"""
from __future__ import annotations

import pytest

from tests.test_bl24_browser import server, page  # noqa: F401  (fixtures)
from tests.test_smart_templates_v4_account_ids_browser import (  # noqa: F401
    SUB_A, SUB_B, EXT_A, KINDS, _mock, _pick, _reference, _single_fetch, _single_import_selected, _type, _unmock, _vulns)

ID_KEYS = ("subscriptionWizId", "subscriptionExternalId", "subscriptionName")
QT = "vulnerabilityFindings"


def test_single_typed_b_with_a_picked_elsewhere_sends_b_only(page, server):
    bodies = _mock(page, {QT: _vulns(SUB_B)})
    try:
        _pick(page, "bulk-import-sub", SUB_A)                       # the stale pick (shared state, other field)
        _type_free_text(page, SUB_B)                                # typed in the free-text field: no autocomplete, no reset
        assert page.evaluate("() => document.getElementById('wizi-project').value") == ""
        _single_fetch(page, QT)
        assert len(bodies) == 1, bodies
        body = bodies[0]
        print("SINGLE REQUEST:", body)
        assert body["subscription"] == SUB_B
        for k in ID_KEYS:
            assert k not in body, (k, body)
        assert "wiz-uuid-a" not in str(body) and EXT_A not in str(body) and SUB_A not in str(body)
        assert page.page_errors == []
    finally:
        _unmock(page)


def test_single_normal_flow_pick_a_fetch_a_sends_the_picked_ids_and_import_uses_a(page, server):
    bodies = _mock(page, {QT: _vulns(SUB_A)})
    try:
        _pick(page, "wizi-project", SUB_A)
        _single_fetch(page, QT)
        body = bodies[0]
        assert body["subscription"] == SUB_A
        assert body["subscriptionWizId"] == "wiz-uuid-a" and body["subscriptionExternalId"] == EXT_A and body["subscriptionName"] == SUB_A
        _single_import_selected(page)
        assert _reference(page, QT) == [EXT_A]
        assert page.page_errors == []
    finally:
        _unmock(page)


def test_single_typed_name_that_was_never_picked_sends_the_name_only(page, server):
    bodies = _mock(page, {QT: _vulns(SUB_B)})
    try:
        _type(page, "wizi-project", SUB_B)                          # typed in the autocomplete field, never picked
        _single_fetch(page, QT)
        assert bodies[0]["subscription"] == SUB_B
        assert not any(k in bodies[0] for k in ID_KEYS), bodies[0]
        assert page.page_errors == []
    finally:
        _unmock(page)


def test_single_picked_a_then_case_changed_is_not_treated_as_a_pick(page, server):
    bodies = _mock(page, {QT: _vulns(SUB_A)})
    try:
        _pick(page, "bulk-import-sub", SUB_A)
        _type_free_text(page, SUB_A.lower())                        # same name, other case: not the picked one
        _single_fetch(page, QT)
        assert bodies[0]["subscription"] == SUB_A.lower()
        assert not any(k in bodies[0] for k in ID_KEYS), bodies[0]
    finally:
        _unmock(page)


def test_single_picked_a_and_typed_a_in_the_free_text_field_keeps_the_ids(page, server):
    bodies = _mock(page, {QT: _vulns(SUB_A)})
    try:
        _pick(page, "bulk-import-sub", SUB_A)
        _type_free_text(page, SUB_A)                                # exactly the picked name: the pick still applies
        _single_fetch(page, QT)
        assert bodies[0]["subscription"] == SUB_A and bodies[0]["subscriptionWizId"] == "wiz-uuid-a"
    finally:
        _unmock(page)


def _type_free_text(pg, text):
    """The free-text subscription field (panel may be hidden: no pg.fill). It has no autocomplete, so the shared pick stays."""
    pg.evaluate("""(text) => {
      const el = document.getElementById('wizi-subscription');
      el.value = text;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }""", text)

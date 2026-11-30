"""Smart templates v4, round 5: which cloud-account id goes into the Wiz "Reference:" link, in the real browser.

Same harness as tests/test_smart_templates_v4_vuln_ref_browser.py (temporary COPY of the app on PORT 8765 with its own
brand-new SQLite DB, Playwright + Microsoft Edge, Wiz mocked at the network layer with page.route; never
instance/app.db, never port 8080).

Priority of the account ids, per subscription name of the finding (resolveAccountIds in wizi.js):
  1. the ids carried by the imported items themselves (vulnerableAsset.subscriptionExternalId for VULN / EOL,
     resource.cloudAccount.externalId for SECR);
  2. the subscription list, by exact name;
  3. the autocomplete pick, ONLY when the picked subscription is that very name.
A stale pick can therefore never attach to a differently named subscription, and nothing is invented.

Cases: (1) pick A, fetch, pick B, import A's findings -> A's id; (2) type B in the bulk field, pick A in the project
field, bulk import B -> B's id (from the items or the name), never A's; (3) no item id + name not in the list + a pick of
another subscription -> no Reference; (4) item ids win even when a different id was picked; (5) loading a preset clears
the pick.
"""
from __future__ import annotations

import json
import time
import urllib.parse

import pytest

from tests.test_bl24_browser import server, page  # noqa: F401  (fixtures)
from tests.test_smart_templates_v4_vuln_ref_browser import (  # noqa: F401
    _FINDINGS, _PREPARE, _answer_template_popup, _drop_other_popups, _unmock, _wait)

SUB_A, EXT_A = "Acct-A", "111111111111"
SUB_B, EXT_B = "Acct-B", "222222222222"
UNLISTED = "Not-In-The-List"
ITEM_ID = "item-id-999"
PRESETS_KEY = "cspm_wizi_presets"
RID = {i: f"{i:08x}-0caa-55fb-9561-5cdce468703d" for i in range(1, 9)}


# ── nodes ────────────────────────────────────────────────────────────────────

def _vulns(sub, ext=None):
    out = []
    for i in range(7):
        asset = {"name": f"img-{i % 2}", "type": "CONTAINER_IMAGE", "subscriptionName": sub}
        if ext:
            asset["subscriptionExternalId"] = ext
        out.append({"id": f"v-{i}", "name": f"CVE-2026-{1000 + i}", "severity": "CRITICAL" if i % 2 else "HIGH", "vulnerableAsset": asset})
    return out


def _secrs(sub, ext=None):
    out = []
    for i in (1, 2, 3):
        ca = {"name": sub}
        if ext:
            ca["externalId"] = ext
        out.append({"id": f"s-{i}", "name": "Private Key in Scripts and Code", "severity": "HIGH", "status": "OPEN", "type": "PRIVATE_KEY",
                    "path": f"/home/u{i}/.ssh/id_rsa", "rule": {"name": "Private Key in Scripts and Code"},
                    "resource": {"id": RID[i], "name": f"vm-{i}", "nativeType": "compute#instance", "region": "me-west1",
                                 "cloudPlatform": "GCP", "cloudAccount": ca}})
    return out


def _eols(sub, ext=None):
    out = []
    for i in range(3):
        asset = {"name": f"vm-{i}", "subscriptionName": sub}
        if ext:
            asset["subscriptionExternalId"] = ext
        out.append({"id": f"e-{i}", "name": f"Ubuntu 18.0{i}", "detailedName": f"Ubuntu 18.0{i}", "severity": "HIGH",
                    "technology": {"name": "Ubuntu", "version": f"18.0{i}", "endOfLifeDate": "2023-05-31"}, "vulnerableAsset": asset})
    return out


KINDS = {
    # qt -> (nodes builder, finding picker, URL prefix)
    "vulnerabilityFindings": (_vulns, lambda f: f["title"].startswith("Multiple vulnerabilities"),
                              "https://app.wiz.io/findings/vulnerability-findings?filters="),
    "secretInstances": (_secrs, lambda f: f["title"] == "Private Key in Scripts and Code",
                        "https://app.wiz.io/findings/secret-findings?filters="),
    "endOfLifeFindings": (_eols, lambda f: f["id"].startswith("EOLM"), "https://app.wiz.io/findings/end-of-life-findings?filters="),
}


# ── harness ──────────────────────────────────────────────────────────────────

def _mock(pg, nodes_by_type, bodies=None, presets=None):
    """Wiz status / a subscription list of TWO accounts / single-query / bulk responses; reloads the page."""
    bodies = bodies if bodies is not None else []

    def status(route):
        route.fulfill(status=200, content_type="application/json", body=json.dumps({"enabled": True, "totalIssues": 1}))

    def subs(route):
        route.fulfill(status=200, content_type="application/json", body=json.dumps({"subscriptions": [
            {"name": SUB_A, "id": "wiz-uuid-a", "externalId": EXT_A, "cloudProvider": "AWS"},
            {"name": SUB_B, "id": "wiz-uuid-b", "externalId": EXT_B, "cloudProvider": "AWS"}]}))

    def single(route):
        body = json.loads(route.request.post_data or "{}")
        bodies.append(body)
        qt = body.get("queryType")
        nodes = nodes_by_type.get(qt, [])
        route.fulfill(status=200, content_type="application/json", body=json.dumps({
            "queryType": qt, qt: {"nodes": nodes, "pageInfo": {"hasNextPage": False, "endCursor": None}, "totalCount": len(nodes)}}))

    def bulk(route):
        qt = json.loads(route.request.post_data or "{}").get("queryType")
        route.fulfill(status=200, content_type="application/json", body=json.dumps({
            "resolvedSubscription": {"ids": ["id1"], "externalIds": [], "names": [SUB_A]},
            "result": {"nodes": nodes_by_type.get(qt, []), "pageInfo": {"hasNextPage": False}}}))

    pg.evaluate("([k, v]) => { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); }",
                [PRESETS_KEY, presets])
    pg.route("**/api/wizi/status", status)
    pg.route("**/api/wizi/subscriptions", subs)
    pg.route("**/api/wizi/issues", single)
    pg.route("**/api/wizi/bulk-fetch-single", bulk)
    pg.reload()
    pg.wait_for_selector("#btn-lang-toggle")
    deadline = time.time() + 15
    while time.time() < deadline:
        if pg.evaluate("() => document.getElementById('wizi-status-msg') && document.getElementById('wizi-status-msg').textContent.includes('Wizi')"):
            break
        time.sleep(0.2)
    time.sleep(0.8)
    pg.evaluate(_PREPARE)
    return bodies


def _type(pg, input_id, text):
    """Type into a field: sets the value and fires `input`, which resets any earlier pick (the panel may be hidden: no pg.fill)."""
    pg.evaluate("""([id, text]) => {
      const el = document.getElementById(id);
      el.value = text;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }""", [input_id, text])


def _pick(pg, input_id, label):
    """Type into an autocomplete field and click the entry, like a user (this sets the pre-resolved subscription ids)."""
    _type(pg, input_id, label)
    pg.wait_for_selector(".autocomplete-list.open .autocomplete-item", state="attached", timeout=5000)
    pg.evaluate("""(label) => {
      const it = [...document.querySelectorAll('.autocomplete-list.open .autocomplete-item')].find(e => e.dataset.label === label);
      it.click();
    }""", label)
    assert pg.evaluate("(id) => document.getElementById(id).value", input_id) == label


def _single_fetch(pg, qt):
    pg.evaluate("""(qt) => {
      const sel = document.getElementById('wizi-query-type');
      if (![...sel.options].some(o => o.value === qt)) sel.add(new Option(qt, qt));    // 'endOfLifeFindings' has no dropdown entry
      sel.value = qt;
      sel.dispatchEvent(new Event('change'));
      document.getElementById('btn-wizi-fetch').click();
    }""", qt)
    pg.wait_for_selector(".wizi-check", state="attached", timeout=15000)


def _single_import_selected(pg):
    pg.evaluate("""() => {
      document.querySelectorAll('.toast').forEach(t => t.remove());
      document.querySelectorAll('.wizi-check').forEach(cb => { cb.checked = true; });
      document.getElementById('btn-wizi-import-selected').click();
    }""")
    _wait(pg, "() => document.querySelectorAll('.toast').length > 0", "no toast after the import")
    _answer_template_popup(pg, yes=False)
    _drop_other_popups(pg)


def _bulk_import(pg):
    pg.evaluate("() => document.querySelectorAll('.toast').forEach(t => t.remove())")
    pg.evaluate("() => document.getElementById('btn-bulk-import').click()")
    _wait(pg, "() => document.getElementById('bulk-import-actions').style.display !== 'none'", "bulk results were not rendered")
    pg.evaluate("() => document.getElementById('btn-bulk-select-all').click()")
    pg.evaluate("() => document.getElementById('btn-bulk-import-selected').click()")
    pg.wait_for_selector("#confirm-yes", timeout=10000)
    pg.evaluate("() => document.getElementById('confirm-yes').click()")      # "add to existing"
    _wait(pg, "() => document.querySelectorAll('.toast').length > 0", "no toast after the bulk import")
    _answer_template_popup(pg, yes=False)
    _drop_other_popups(pg)


def _reference(pg, qt):
    """The single Wiz Reference line of the imported finding of this kind: its cloudAccount ids, or None when there is no line."""
    _, pick, prefix = KINDS[qt]
    fs = [f for f in pg.evaluate(_FINDINGS) if pick(f)]
    assert len(fs) == 1, fs
    refs = [l for l in fs[0]["technical"] if l.startswith("Reference:")]
    assert len(refs) <= 1, refs
    assert fs[0]["wizRef"] is None and fs[0]["wizRefAlways"] is None
    if not refs:
        return None
    assert refs[0].startswith("Reference: " + prefix) and fs[0]["technical"][-1] == refs[0], fs[0]["technical"]
    url = refs[0][len("Reference: "):]
    return json.loads(urllib.parse.unquote(url.split("filters=")[1].split("&")[0].replace("+", " ")))["cloudAccount"]["equals"]


# ── (1) pick A, fetch, pick B, import A's findings -> A's id ────────────────────

@pytest.mark.parametrize("qt", ["vulnerabilityFindings", "secretInstances"])
def test_single_pick_a_fetch_pick_b_import_uses_a(page, server, qt):
    build = KINDS[qt][0]
    _mock(page, {qt: build(SUB_A)})
    try:
        _pick(page, "wizi-project", SUB_A)
        _single_fetch(page, qt)
        _pick(page, "wizi-project", SUB_B)                              # the user moved on to B, the fetched findings are A's
        _single_import_selected(page)
        assert _reference(page, qt) == [EXT_A]
        assert page.page_errors == []
    finally:
        _unmock(page)


# ── (2) type B in the bulk field, pick A in the project field, bulk import B -> B's id ──

@pytest.mark.parametrize("qt", ["vulnerabilityFindings", "secretInstances", "endOfLifeFindings"])
@pytest.mark.parametrize("with_item_ids", [False, True], ids=["id-by-name", "id-from-items"])
def test_bulk_typed_b_with_a_picked_in_the_project_field_never_uses_a(page, server, qt, with_item_ids):
    build = KINDS[qt][0]
    _mock(page, {qt: build(SUB_B, EXT_B if with_item_ids else None)})
    try:
        _type(page, "bulk-import-sub", SUB_B)                            # typed, never picked
        _pick(page, "wizi-project", SUB_A)                              # the stale pick of the other field
        assert page.evaluate("() => document.getElementById('bulk-import-sub').value") == SUB_B
        _bulk_import(page)
        assert _reference(page, qt) == [EXT_B]
        assert page.page_errors == []
    finally:
        _unmock(page)


# ── (3) no item id + name not in the list + a pick of another name -> no Reference (nothing invented) ──

@pytest.mark.parametrize("qt", ["vulnerabilityFindings", "secretInstances"])
def test_single_unknown_name_with_a_stale_pick_gets_no_reference(page, server, qt):
    build = KINDS[qt][0]
    _mock(page, {qt: build(UNLISTED)})
    try:
        _pick(page, "wizi-project", SUB_A)
        _single_fetch(page, qt)
        _single_import_selected(page)
        assert _reference(page, qt) is None
        assert page.page_errors == []
    finally:
        _unmock(page)


def test_bulk_unknown_name_with_a_stale_pick_gets_no_reference(page, server):
    _mock(page, {"vulnerabilityFindings": _vulns(UNLISTED), "endOfLifeFindings": _eols(UNLISTED)})
    try:
        _type(page, "bulk-import-sub", UNLISTED)
        _pick(page, "wizi-project", SUB_A)
        _bulk_import(page)
        assert _reference(page, "vulnerabilityFindings") is None
        assert _reference(page, "endOfLifeFindings") is None
        assert page.page_errors == []
    finally:
        _unmock(page)


# ── (4) item ids are used first, even when a different id was picked; and without any list entry ──

@pytest.mark.parametrize("qt", ["vulnerabilityFindings", "secretInstances"])
def test_single_item_ids_win_over_the_picked_and_the_listed_id(page, server, qt):
    build = KINDS[qt][0]
    _mock(page, {qt: build(SUB_A, ITEM_ID)})                              # name A is listed (EXT_A), the items carry another id
    try:
        _pick(page, "wizi-project", SUB_B)
        _single_fetch(page, qt)
        _single_import_selected(page)
        assert _reference(page, qt) == [ITEM_ID]
        assert page.page_errors == []
    finally:
        _unmock(page)


@pytest.mark.parametrize("qt", ["vulnerabilityFindings", "secretInstances", "endOfLifeFindings"])
def test_bulk_item_ids_are_used_even_when_the_name_is_not_in_the_list(page, server, qt):
    build = KINDS[qt][0]
    _mock(page, {qt: build(UNLISTED, ITEM_ID)})
    try:
        _type(page, "bulk-import-sub", UNLISTED)
        _pick(page, "wizi-project", SUB_B)
        _bulk_import(page)
        assert _reference(page, qt) == [ITEM_ID]
        assert page.page_errors == []
    finally:
        _unmock(page)


def test_a_pick_of_the_findings_own_subscription_is_used_when_the_list_has_no_other_source(page, server):
    """The pick is still honoured for the subscription it names (nodes without ids, name resolved by the list as well)."""
    _mock(page, {"vulnerabilityFindings": _vulns(SUB_B)})
    try:
        _pick(page, "wizi-project", SUB_B)
        _single_fetch(page, "vulnerabilityFindings")
        _single_import_selected(page)
        assert _reference(page, "vulnerabilityFindings") == [EXT_B]
        assert page.page_errors == []
    finally:
        _unmock(page)


# ── (5) loading a preset clears the pick ─────────────────────────────────────

def test_loading_a_preset_clears_the_pick(page, server):
    preset = {"name": "P1", "queryType": "vulnerabilityFindings", "project": "Typed-In-Preset", "projectId": "", "subscription": "",
              "severity": [], "status": [], "limit": "10"}
    bodies = _mock(page, {"vulnerabilityFindings": _vulns(SUB_A)}, presets=[preset])
    try:
        _pick(page, "wizi-project", SUB_A)
        _single_fetch(page, "vulnerabilityFindings")
        picked = bodies[-1]
        assert picked.get("subscriptionExternalId") == EXT_A and picked.get("subscriptionWizId") == "wiz-uuid-a"      # the pick is sent
        page.evaluate("() => { const s = document.getElementById('wizi-preset-select'); s.value = '0'; s.dispatchEvent(new Event('change')); }")   # loads the preset: project text set without the autocomplete
        assert page.evaluate("() => document.getElementById('wizi-project').value") == "Typed-In-Preset"
        before = len(bodies)
        _wait(page, "() => !document.getElementById('btn-wizi-fetch').disabled", "the fetch button stayed disabled")
        page.evaluate("() => document.getElementById('btn-wizi-fetch').click()")
        deadline = time.time() + 10
        while len(bodies) == before and time.time() < deadline:
            page.wait_for_timeout(200)             # (not time.sleep: the sync Playwright API runs route handlers only inside its calls)
        assert len(bodies) > before
        sent = bodies[-1]
        assert sent.get("subscription") == "Typed-In-Preset"
        for key in ("subscriptionExternalId", "subscriptionWizId", "subscriptionName"):
            assert key not in sent, (key, sent)                           # the old pick did not survive the preset
        assert page.page_errors == []
    finally:
        _unmock(page)

"""Smart templates v4, review round 4: aggregated VULN / EOL imports in the real browser.

Same harness as tests/test_smart_templates_v4_browser.py (temporary COPY of the app on PORT 8765 with its own
brand-new SQLite DB, Playwright + Microsoft Edge, Wiz mocked at the network layer with page.route; never
instance/app.db, never port 8080).

Covers:
  * the single-query import of an aggregated VULN / EOL finding now offers the smart-template popup
    (it used to return before the popup call) and the VULN-001 / EOLM template applies;
  * an aggregated VULN finding ALWAYS gets the Wiz "Reference:" line (here: only 2 resources, far below the
    5-resource cap), in the single-query AND the bulk import;
  * the cloudAccount id is resolved from the loaded subscription list by the finding's subscription NAME when
    the subscription was typed instead of picked from the autocomplete (single + bulk);
  * a subscription name that is not in the list gives NO link (nothing is invented) and no pointer sentence.
"""
from __future__ import annotations

import json
import time
import urllib.parse

import pytest

from tests.test_bl24_browser import SUB, server, page  # noqa: F401  (fixtures)

EXT_ID = "123456789012"
UNKNOWN_SUB = "Not-In-The-List"
POINTER = "הקישור בפרטים הטכניים"


def _vuln(i, sub, asset):
    return {"id": f"v-{i}", "name": f"CVE-2026-{1000 + i}", "severity": "CRITICAL" if i % 2 else "HIGH",
            "vulnerableAsset": {"name": asset, "type": "CONTAINER_IMAGE", "subscriptionName": sub}}


def _vulns(sub):
    return [_vuln(i, sub, "img-a" if i < 4 else "img-b") for i in range(7)]      # 7 CVEs, only 2 resources


def _eol(i, sub):
    return {"id": f"e-{i}", "name": f"Ubuntu 18.0{i}", "detailedName": f"Ubuntu 18.0{i}", "severity": "HIGH",
            "technology": {"name": "Ubuntu", "version": f"18.0{i}", "endOfLifeDate": "2023-05-31"},
            "vulnerableAsset": {"name": f"vm-{i}", "subscriptionName": sub}}


def _mock(pg, nodes_by_type):
    """Wiz status / subscription list / single-query / bulk responses; the page is reloaded so the list is loaded."""
    def status(route):
        route.fulfill(status=200, content_type="application/json", body=json.dumps({"enabled": True, "totalIssues": 1}))

    def subs(route):
        route.fulfill(status=200, content_type="application/json", body=json.dumps({"subscriptions": [
            {"name": SUB, "id": "wiz-uuid-1", "externalId": EXT_ID, "cloudProvider": "AWS"}]}))

    def single(route):
        qt = json.loads(route.request.post_data or "{}").get("queryType")
        nodes = nodes_by_type.get(qt, [])
        route.fulfill(status=200, content_type="application/json", body=json.dumps({
            "queryType": qt, qt: {"nodes": nodes, "pageInfo": {"hasNextPage": False, "endCursor": None}, "totalCount": len(nodes)}}))

    def bulk(route):
        qt = json.loads(route.request.post_data or "{}").get("queryType")
        route.fulfill(status=200, content_type="application/json", body=json.dumps({
            "resolvedSubscription": {"ids": ["id1"], "externalIds": [], "names": [SUB]},
            "result": {"nodes": nodes_by_type.get(qt, []), "pageInfo": {"hasNextPage": False}}}))

    pg.route("**/api/wizi/status", status)
    pg.route("**/api/wizi/subscriptions", subs)
    pg.route("**/api/wizi/issues", single)
    pg.route("**/api/wizi/bulk-fetch-single", bulk)
    pg.reload()
    pg.wait_for_selector("#btn-lang-toggle")
    deadline = time.time() + 15
    while time.time() < deadline:                                      # the subscription list is loaded after the status call
        if pg.evaluate("() => document.getElementById('wizi-status-msg') && document.getElementById('wizi-status-msg').textContent.includes('Wizi')"):
            break
        time.sleep(0.2)
    time.sleep(0.8)


def _unmock(pg):
    for pattern in ("**/api/wizi/status", "**/api/wizi/subscriptions", "**/api/wizi/issues", "**/api/wizi/bulk-fetch-single"):
        pg.unroute(pattern)


_PREPARE = """
async () => {
  const { state } = await import('/static/js/src/state.js');
  const { ProductsPanel } = await import('/static/js/src/products.js');
  ProductsPanel.selectedProduct = null;
  state.findings.length = 0;
  document.querySelectorAll('#confirm-no').forEach(b => b.click());
  document.querySelectorAll('.toast').forEach(t => t.remove());
}
"""

_FINDINGS = """
async () => {
  const { state } = await import('/static/js/src/state.js');
  return state.findings.map(f => ({ id: f.id, title: f.title, technical: f.technical, description: f.description, recs: f.recs,
                                   wizRef: f._wizRef, wizRefAlways: f._wizRefAlways }));
}
"""


def _wait(pg, js, what, timeout=20):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if pg.evaluate(js):
            return
        time.sleep(0.2)
    pytest.fail(what)


def _popup_text(pg, timeout=8000):
    pg.wait_for_selector("#confirm-yes", timeout=timeout)
    return pg.evaluate("() => (document.querySelector('.confirm-message, #confirm-message') || document.body).innerText")


def _answer_template_popup(pg, yes=True):
    """The smart-template popup must appear; answer it. Returns True when it appeared."""
    try:
        text = _popup_text(pg)
    except Exception:
        return False
    assert "תבניות החכמות" in text, text
    pg.evaluate("() => document.getElementById('%s').click()" % ("confirm-yes" if yes else "confirm-no"))
    time.sleep(0.4)
    return True


def _drop_other_popups(pg):
    for _ in range(2):
        try:
            pg.wait_for_selector("#confirm-no", timeout=1500)
        except Exception:
            return
        pg.evaluate("() => document.getElementById('confirm-no').click()")
        time.sleep(0.2)


def _single_import(pg, query_type, sub_text):
    pg.evaluate(_PREPARE)
    pg.evaluate("""([qt, sub]) => {
      const sel = document.getElementById('wizi-query-type');
      // the dropdown has no 'endOfLifeFindings' option (its early-return branch is only reachable this way): add it for the test
      if (![...sel.options].some(o => o.value === qt)) sel.add(new Option(qt, qt));
      sel.value = qt;
      document.getElementById('wizi-project').value = sub;       // typed, never picked from the autocomplete
      document.getElementById('btn-wizi-fetch').click();
    }""", [query_type, sub_text])
    pg.wait_for_selector(".wizi-check", state="attached", timeout=15000)
    pg.evaluate("""() => {
      document.querySelectorAll('.wizi-check').forEach(cb => { cb.checked = true; });
      document.getElementById('btn-wizi-import-selected').click();
    }""")
    _wait(pg, "() => document.querySelectorAll('.toast').length > 0", "no toast after the import")


def _bulk_import(pg, sub_text):
    pg.evaluate(_PREPARE)
    pg.evaluate("""(sub) => {
      document.getElementById('bulk-import-sub').value = sub;     // typed, never picked from the autocomplete
      document.getElementById('btn-bulk-import').click();
    }""", sub_text)
    _wait(pg, "() => document.getElementById('bulk-import-actions').style.display !== 'none'", "bulk results were not rendered")
    pg.evaluate("() => document.getElementById('btn-bulk-select-all').click()")
    pg.evaluate("() => document.getElementById('btn-bulk-import-selected').click()")
    pg.wait_for_selector("#confirm-yes", timeout=10000)
    pg.evaluate("() => document.getElementById('confirm-yes').click()")      # "add to existing"
    _wait(pg, "() => document.querySelectorAll('.toast').length > 0", "no toast after the bulk import")


def _vuln_finding(pg):
    fs = [f for f in pg.evaluate(_FINDINGS) if f["title"].startswith("Multiple vulnerabilities")]
    assert len(fs) == 1, fs
    return fs[0]


def _check_reference_line(f):
    last = f["technical"][-1]
    assert last.startswith("Reference: https://app.wiz.io/findings/vulnerability-findings?filters="), f["technical"]
    assert sum(1 for l in f["technical"] if l.startswith("Reference:")) == 1
    filters = json.loads(urllib.parse.unquote(last.split("filters=")[1].split("&")[0]))
    assert filters["cloudAccount"] == {"equals": [EXT_ID]}                    # resolved from the subscription list by NAME
    assert f["wizRef"] is None and f["wizRefAlways"] is None                  # import-only markers never stay on the finding
    assert any(l.startswith("Affected Resources: img-a, img-b") for l in f["technical"])      # 2 resources: far below the cap


def _check_template_applied_with_pointer(f):
    assert f["description"].startswith(f"במנוי `{SUB}` זוהו 7 פגיעויות ברמת חומרה גבוהה ומעלה"), f["description"]
    assert POINTER in f["recs"][0], f["recs"]                                 # the pointer sentence appears with the Reference line
    assert f["technical"][-1].startswith("Reference: https://app.wiz.io/findings/vulnerability-findings")   # still last


def test_single_query_aggregated_vuln_offers_the_template_and_always_has_the_reference(page, server):
    _mock(page, {"vulnerabilityFindings": _vulns(SUB)})
    try:
        _single_import(page, "vulnerabilityFindings", SUB)
        assert _answer_template_popup(page), "the smart-template popup was not offered after the single-query aggregated VULN import"
        _drop_other_popups(page)
        f = _vuln_finding(page)
        _check_reference_line(f)
        _check_template_applied_with_pointer(f)
        assert page.page_errors == []
    finally:
        _unmock(page)


def test_bulk_aggregated_vuln_always_has_the_reference_for_a_typed_subscription(page, server):
    _mock(page, {"vulnerabilityFindings": _vulns(SUB)})
    try:
        _bulk_import(page, SUB)
        assert _answer_template_popup(page), "the smart-template popup was not offered after the bulk import"
        _drop_other_popups(page)
        f = _vuln_finding(page)
        _check_reference_line(f)
        _check_template_applied_with_pointer(f)
        assert page.page_errors == []
    finally:
        _unmock(page)


def test_a_subscription_name_that_is_not_in_the_list_gets_no_link_and_no_pointer(page, server):
    _mock(page, {"vulnerabilityFindings": _vulns(UNKNOWN_SUB)})
    try:
        _single_import(page, "vulnerabilityFindings", UNKNOWN_SUB)
        assert _answer_template_popup(page)
        _drop_other_popups(page)
        f = _vuln_finding(page)
        assert not any(l.startswith("Reference:") for l in f["technical"]), f["technical"]      # nothing invented
        assert f["description"].startswith(f"במנוי `{UNKNOWN_SUB}` זוהו 7 פגיעויות")             # the template still applies
        assert POINTER not in f["recs"][0] and f["recs"][0].endswith("תיקון זמין ואימות בזמן ריצה.")
        assert page.page_errors == []
    finally:
        _unmock(page)


def test_single_query_aggregated_eol_offers_the_template(page, server):
    _mock(page, {"endOfLifeFindings": [_eol(i, SUB) for i in range(3)]})
    try:
        _single_import(page, "endOfLifeFindings", SUB)
        assert _answer_template_popup(page), "the smart-template popup was not offered after the single-query aggregated EOL import"
        _drop_other_popups(page)
        fs = [f for f in page.evaluate(_FINDINGS) if f["id"].startswith("EOLM")]
        assert len(fs) == 1, fs
        eol = fs[0]
        assert eol["description"] != "זוהו 3 רכיבים שהגיעו לסוף תמיכה (EOL)", eol["description"]      # the template rewrote it
        assert "Ubuntu 18.00" in eol["description"] or "Ubuntu" in eol["description"]
        assert eol["technical"][-1].startswith("Reference: https://app.wiz.io/findings/end-of-life-findings?filters=")
        assert page.page_errors == []
    finally:
        _unmock(page)

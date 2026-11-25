"""Pod namespace + the `title_namespace` exclude rule: real-browser check of both Wiz import paths and the dialogs.

Runs the real page in Playwright (Microsoft Edge) against a temporary COPY of the app on PORT 8765 with a brand-new
SQLite DB inside the temp copy (never instance/app.db, never port 8080). Wiz is mocked at the network layer
(page.route): no real Wiz calls. Server / page fixtures come from tests/test_bl24_browser.py.

Flow: a "title + namespace" rule is added THROUGH THE UI (exclude-rules tab), then pod nodes of several namespaces are
imported through the single-query path and the bulk path. Only the pods of the excluded namespace are dropped; the
consolidated finding keeps its title and description and gets one de-duplicated `Namespace:` line. The finding-footer
"add filter rule" dialog offers the new field only for findings that have a Namespace line and prefills from it.
"""
from __future__ import annotations

import json
import time
import urllib.request

import pytest

from tests.test_bl24_browser import BASE, SUB, _api, server, page  # noqa: F401  (fixtures)
from tests.test_smart_templates_v4_browser import _FINDINGS, _PREPARE, _TOASTS, _finish_popups, _wait

TITLE = "Pod should not be created with sensitive host file system mount"
EKS = "arn:aws:eks:il-central-1:410859982456:cluster/govforms-preprod-eks-2/pod/{ns}/{pod}"
GKE = "https://container.googleapis.com/v1/projects/p/locations/me-west1/clusters/c/k8s/namespaces/{ns}/pods/x/pod/{ns}/{pod}"


def _node(i, rule_id, title, name, ns, template=EKS):
    res = {"id": f"res-{i}", "name": name, "type": "POD", "nativeType": "Pod", "region": "il-central-1",
           "providerId": template.format(ns=ns, pod=name) if ns else None,
           "subscription": {"name": SUB, "externalId": "ext", "cloudProvider": "AWS"}}
    return {"id": f"node-{i}", "name": f"{title} ({name})", "severity": "HIGH", "status": "OPEN", "result": "FAIL",
            "rule": {"id": rule_id, "name": title, "shortId": f"S{i}", "description": "Rule text. More."}, "resource": res}


NODES = [
    _node(1, "R-T", TITLE, "agent-1", "kube-system"),          # dropped by the rule
    _node(2, "R-T", TITLE, "agent-2", "kube-system", GKE),     # dropped by the rule
    _node(3, "R-T", TITLE, "app-1", "dynatrace"),
    _node(4, "R-T", TITLE, "app-2", "prod"),
    _node(5, "R-T", TITLE, "app-3", "dynatrace"),              # same namespace as app-1: listed once
    _node(6, "R-P", "Privileged container in pod", "agent-3", "kube-system"),     # other title, same namespace: kept
    _node(7, "R-N", "Pod host network", "vm-like", None),      # no namespace (providerId missing): never matches
]
KEPT = len(NODES) - 2


def _mock(pg):
    def single(route):
        route.fulfill(status=200, content_type="application/json", body=json.dumps({
            "queryType": "configurationFindings",
            "configurationFindings": {"nodes": NODES, "pageInfo": {"hasNextPage": False, "endCursor": None}, "totalCount": len(NODES)},
        }))

    def bulk(route):
        body = json.loads(route.request.post_data or "{}")
        nodes = NODES if body.get("queryType") == "configurationFindings" else []
        route.fulfill(status=200, content_type="application/json", body=json.dumps({
            "resolvedSubscription": {"ids": ["id1"], "externalIds": [], "names": [SUB]},
            "result": {"nodes": nodes, "pageInfo": {"hasNextPage": False}},
        }))

    pg.route("**/api/wizi/issues", single)
    pg.route("**/api/wizi/bulk-fetch-single", bulk)


def _rules():
    """The title_namespace rules (a fresh DB also holds the seeded [GovIL] rule, which this test leaves alone)."""
    return [r for r in _api("GET", "/api/wizi/exclude-rules")["rules"] if r["field"] == "title_namespace"]


def _add_rule_through_the_ui(pg):
    pg.evaluate("() => document.getElementById('tab-exclude-rules').click()")
    pg.wait_for_selector("#exclude-rule-field", state="visible")
    pg.select_option("#exclude-rule-field", "title_namespace")
    # the second input appears with the namespace placeholder
    assert pg.is_visible("#exclude-rule-pattern-resource")
    assert pg.get_attribute("#exclude-rule-pattern-resource", "placeholder") == "תבנית Namespace..."
    pg.select_option("#exclude-rule-operator", "startsWith")
    pg.fill("#exclude-rule-pattern", "pod should not")
    pg.fill("#exclude-rule-pattern-resource", "kube-system")
    pg.click("#btn-add-exclude-rule")
    _wait(pg, "() => [...document.querySelectorAll('#exclude-rules-tbody tr[data-rule-id]')].some(r => r.innerText.includes('kube-system'))", "rule row did not appear")
    rules = _rules()
    assert [(r["field"], r["operator"], json.loads(r["pattern"])) for r in rules] == [
        ("title_namespace", "startsWith", {"title": "pod should not", "namespace": "kube-system"})]
    row = pg.inner_text(f"#exclude-rules-tbody tr[data-rule-id='{rules[0]['id']}']")
    assert "כותרת + Namespace" in row and "pod should not" in row and "kube-system" in row


def _check_findings(pg):
    fs = pg.evaluate(_FINDINGS)
    by = {f["title"]: f for f in fs}
    assert set(by) == {TITLE, "Privileged container in pod", "Pod host network"}, sorted(by)
    main = by[TITLE]
    tech = main["technical"]
    # only the pods of the excluded namespace are gone; one de-duplicated, ordered Namespace line right after Type
    assert "Resource: app-1, app-2, app-3" in tech and not any("agent-" in l for l in tech), tech
    assert "Namespace: dynatrace, prod" in tech
    assert tech.index("Namespace: dynatrace, prod") == tech.index("Type: Pod") + 1
    assert sum(1 for l in tech if l.startswith("Namespace:")) == 1
    # the namespace never changes the title or the description (the popup may have rewritten the latter from a template)
    assert main["title"] == TITLE and "dynatrace" not in main["title"]
    # smart template: two namespaces -> the kubectl example keeps its <NAMESPACE> placeholder
    assert "kubectl get pod <POD> -n <NAMESPACE> " in main["recs"][0], main["recs"]
    assert "Namespace: kube-system" in by["Privileged container in pod"]["technical"]
    assert not any(l.startswith("Namespace:") for l in by["Pod host network"]["technical"])


def test_01_rule_added_in_the_ui_drops_only_the_matching_pods_single_query(page, server):
    _mock(page)
    page.evaluate(_PREPARE)
    _add_rule_through_the_ui(page)
    page.evaluate("""(sub) => {
      document.getElementById('wizi-query-type').value = 'configurationFindings';
      document.getElementById('wizi-project').value = sub;
      document.getElementById('btn-wizi-fetch').click();
    }""", SUB)
    page.wait_for_selector(".wizi-check", state="attached", timeout=15000)
    # the display-time filter already removed the two kube-system pods of the rule's title
    assert page.evaluate("() => document.querySelectorAll('.wizi-check').length") == KEPT
    page.evaluate("""() => {
      document.querySelectorAll('.wizi-check').forEach(cb => { cb.checked = true; });
      document.getElementById('btn-wizi-import-selected').click();
    }""")
    _wait(page, "() => document.querySelectorAll('.toast').length > 0", "no toast after the import")
    _finish_popups(page)
    _check_findings(page)
    assert page.page_errors == []


def test_02_bulk_import_drops_only_the_matching_pods_and_counts_them(page, server):
    _mock(page)
    page.evaluate(_PREPARE)
    page.evaluate("""(sub) => {
      document.getElementById('bulk-import-sub').value = sub;
      document.getElementById('btn-bulk-import').click();
    }""", SUB)
    _wait(page, "() => document.getElementById('bulk-import-actions').style.display !== 'none'", "bulk results were not rendered")
    page.evaluate("() => document.getElementById('btn-bulk-select-all').click()")
    page.evaluate("() => document.getElementById('btn-bulk-import-selected').click()")
    page.wait_for_selector("#confirm-yes", timeout=10000)
    page.evaluate("() => document.getElementById('confirm-yes').click()")      # "add to existing"
    _wait(page, "() => document.querySelectorAll('.toast').length > 0", "no toast after the bulk import")
    toasts = page.evaluate(_TOASTS)
    assert any(t.startswith("סוננו 2 ממצאים") for t in toasts), toasts
    _finish_popups(page)
    _check_findings(page)
    assert page.page_errors == []


def test_03_merging_new_pods_into_an_existing_finding_extends_its_namespace_line(page, server):
    """Second import into the report that already holds the finding: the namespaces of the new pods join the line."""
    more = [_node(8, "R-T", TITLE, "app-9", "wiz"), _node(9, "R-T", TITLE, "app-10", "prod"),
            _node(10, "R-T", TITLE, "agent-9", "kube-system")]                                  # the last one is filtered
    page.unroute("**/api/wizi/bulk-fetch-single")

    def bulk(route):
        body = json.loads(route.request.post_data or "{}")
        route.fulfill(status=200, content_type="application/json", body=json.dumps({
            "resolvedSubscription": {"ids": ["id1"], "externalIds": [], "names": [SUB]},
            "result": {"nodes": more if body.get("queryType") == "configurationFindings" else [], "pageInfo": {"hasNextPage": False}},
        }))
    page.route("**/api/wizi/bulk-fetch-single", bulk)
    page.evaluate("""(sub) => {
      document.getElementById('bulk-import-sub').value = sub;
      document.getElementById('btn-bulk-import').click();
    }""", SUB)
    _wait(page, "() => document.getElementById('bulk-import-actions').style.display !== 'none'", "bulk results were not rendered")
    page.evaluate("() => document.querySelectorAll('.toast').forEach(t => t.remove())")
    page.evaluate("() => document.getElementById('btn-bulk-select-all').click()")
    page.evaluate("() => document.getElementById('btn-bulk-import-selected').click()")
    page.wait_for_selector("#confirm-yes", timeout=10000)
    page.evaluate("() => document.getElementById('confirm-yes').click()")
    _wait(page, "() => document.querySelectorAll('.toast').length > 0", "no toast after the bulk import")
    _finish_popups(page)
    fs = page.evaluate(_FINDINGS)
    main = [f for f in fs if f["title"] == TITLE]
    assert len(main) == 1
    tech = main[0]["technical"]
    assert "Namespace: dynatrace, prod, wiz" in tech, tech                       # merged, de-duplicated, order kept
    assert not any("kube-system" in l for l in tech if l.startswith("Namespace:"))
    assert [l for l in tech if l.startswith("Resource:")] == ["Resource: app-1, app-2, app-3, app-9, app-10"]
    assert page.page_errors == []


def test_04_filter_dialog_offers_the_namespace_field_only_for_pod_findings(page, server):
    page.evaluate("() => document.querySelectorAll('.toast').forEach(t => t.remove())")
    res = page.evaluate("""async () => {
      const { state } = await import('/static/js/src/state.js');
      const open = (title) => {
        const idx = state.findings.findIndex(f => f.title === title);
        document.dispatchEvent(new CustomEvent('openAddRuleDialog', { detail: { findingIndex: idx } }));
        const d = document.querySelector('.rule-dialog');
        return {
          fields: [...d.querySelectorAll('select')[0].options].map(o => o.value),
          datalistNs: [...d.querySelectorAll('#rule-dialog-namespaces option')].map(o => o.value),
        };
      };
      const close = () => document.querySelectorAll('.confirm-overlay').forEach(o => o.remove());
      const pod = open('%s'); close();
      const plain = open('Pod host network'); close();
      return { pod, plain };
    }""" % TITLE)
    assert res["pod"]["fields"] == ["title", "category", "title_resource", "title_namespace"]
    assert res["pod"]["datalistNs"] == ["dynatrace", "prod", "wiz"]
    assert "title_namespace" not in res["plain"]["fields"]


def test_05_filter_dialog_prefills_and_saves_a_title_namespace_rule(page, server):
    page.evaluate("""async () => {
      const { state } = await import('/static/js/src/state.js');
      const idx = state.findings.findIndex(f => f.title === 'Privileged container in pod');
      document.dispatchEvent(new CustomEvent('openAddRuleDialog', { detail: { findingIndex: idx } }));
    }""")
    page.wait_for_selector(".rule-dialog", state="visible")
    dlg = page.locator(".rule-dialog")
    dlg.locator("select").nth(0).select_option("title_namespace")
    inputs = dlg.locator("input[type=text]")
    assert inputs.nth(0).input_value() == "Privileged container in pod"
    assert inputs.nth(1).input_value() == "kube-system"                      # prefilled from the finding's Namespace line
    assert inputs.nth(1).is_visible()
    assert dlg.locator(".rule-dialog-label").nth(3).inner_text() == "Namespace"
    page.screenshot(path=_shot("rule-dialog-he"), full_page=False)
    dlg.locator("select").nth(1).select_option("contains")
    inputs.nth(1).fill("")                                                    # an empty namespace pattern is refused
    dlg.locator("button.btn-primary").click()
    assert page.locator(".rule-dialog").count() == 1
    inputs.nth(1).fill("kube-")
    dlg.locator("button.btn-primary").click()
    page.wait_for_selector(".rule-dialog", state="detached", timeout=8000)
    page.evaluate("() => document.querySelectorAll('#confirm-no').forEach(b => b.click())")   # keep the open finding
    rules = [r for r in _rules() if json.loads(r["pattern"]).get("namespace") == "kube-"]
    assert len(rules) == 1 and rules[0]["field"] == "title_namespace" and rules[0]["operator"] == "contains"
    assert json.loads(rules[0]["pattern"]) == {"title": "Privileged container in pod", "namespace": "kube-"}
    assert len(_rules()) == 2                                                  # the UI rule from test_01 + this one
    assert page.page_errors == []


def _shot(name):
    import tempfile
    from pathlib import Path
    return str(Path(tempfile.gettempdir()) / f"cspm-ns-{name}.png")


def test_06_english_label_rtl_form_and_edit_round_trip(page, server):
    page.evaluate("() => document.getElementById('tab-exclude-rules').click()")
    page.wait_for_selector("#exclude-rules-tbody tr[data-rule-id]")
    page.screenshot(path=_shot("rules-tab-he"), full_page=False)
    assert page.evaluate("() => getComputedStyle(document.documentElement).direction") == "rtl"
    # edit the first rule: the form switches to the namespace field and shows both patterns
    first_id = _rules()[0]["id"]
    page.locator(f"#exclude-rules-tbody tr[data-rule-id='{first_id}'] .exclude-rule-edit-btn").click()
    assert page.input_value("#exclude-rule-field") == "title_namespace"
    assert page.input_value("#exclude-rule-pattern") == "pod should not"
    assert page.input_value("#exclude-rule-pattern-resource") == "kube-system"
    assert page.is_visible("#exclude-rule-pattern-resource")
    # an empty namespace pattern is refused with the namespace-specific message
    page.fill("#exclude-rule-pattern-resource", "")
    page.click("#btn-add-exclude-rule")
    assert page.inner_text("#exclude-rules-status") == "יש להזין תבנית ל-Namespace"
    page.fill("#exclude-rule-pattern-resource", "kube-system|wiz")
    page.select_option("#exclude-rule-operator", "regex")
    page.click("#btn-add-exclude-rule")
    _wait(page, "() => !document.getElementById('btn-cancel-edit-exclude-rule') || document.getElementById('btn-cancel-edit-exclude-rule').hidden", "edit mode did not end")
    edited = [r for r in _rules() if r["field"] == "title_namespace" and r["operator"] == "regex"]
    assert len(edited) == 1 and json.loads(edited[0]["pattern"])["namespace"] == "kube-system|wiz"
    # English
    page.click("#btn-lang-toggle")
    page.wait_for_function("() => document.documentElement.lang === 'en' || document.documentElement.dir === 'ltr'")
    opt = page.evaluate("() => [...document.querySelectorAll('#exclude-rule-field option')].find(o => o.value === 'title_namespace').textContent")
    assert opt == "Title + Namespace"
    assert "Title + Namespace" in page.inner_text("#exclude-rules-tbody")
    page.select_option("#exclude-rule-field", "title_namespace")
    assert page.get_attribute("#exclude-rule-pattern-resource", "placeholder") == "Namespace pattern..."
    page.screenshot(path=_shot("rules-tab-en"), full_page=False)
    page.click("#btn-lang-toggle")
    page.wait_for_function("() => document.documentElement.dir === 'rtl'")
    # cleanup: the rules live in the temp DB only, but leave it empty for any later test
    for r in _rules():
        req = urllib.request.Request(BASE + f"/api/wizi/exclude-rules/{r['id']}", method="DELETE")
        urllib.request.urlopen(req, timeout=10).read()
    assert _rules() == []
    assert page.page_errors == []

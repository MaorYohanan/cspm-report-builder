"""Smart templates v4: real-browser check of both Wiz import paths and the finding-templates dropdown.

Runs the real page in Playwright (Microsoft Edge) against a temporary COPY of the app on PORT 8765 with a brand-new
SQLite DB inside the temp copy (never instance/app.db, never port 8080). Wiz is mocked at the network layer
(page.route): no real Wiz calls. Server / page fixtures come from tests/test_bl24_browser.py.

Covers: change A (unused Google default SAs are dropped in the single-query AND the bulk import, counted in the
"סוננו {n} ממצאים" toast, everything else kept), change B (Principal: <email> + Project: <project> only when the
path carries one), the import-time popup rewriting the unused custom SA with template 6, and the new templates in
the dropdown (the text is built from the finding that is open in the form).
"""
from __future__ import annotations

import json
import time

import pytest

from tests.test_bl24_browser import SUB, server, page  # noqa: F401  (fixtures)

COMPUTE = "608712777815-compute@developer.gserviceaccount.com"
APPSPOT = "dgt-gcp-cgov-global-gke-prod@appspot.gserviceaccount.com"
CUSTOM = "argocd-gcp-logs@dgt-gcp-cgov-global-gke-prod.iam.gserviceaccount.com"
CUSTOM_BARE = "other-sa@dgt-gcp-cgov-global-gke-prod.iam.gserviceaccount.com"
BUILD = "334731640818@cloudbuild.gserviceaccount.com"


def _eapm(i, name, remediation):
    return {
        "id": f"eapm-{i}", "name": f"GCP excessive access for service account {name.split('/')[-1]}", "severity": "HIGH",
        "cloudPlatform": "GCP", "remediationType": remediation,
        "description": "The service account is unused. It can therefore be **deleted**.", "remediationInstructions": "",
        "principal": {"graphEntity": {"name": name, "type": "SERVICE_ACCOUNT"}, "cloudAccount": {"name": SUB, "externalId": "ext"}},
    }


NODES = [
    _eapm(1, f"projects/dgt-gcp-cgov-p-govextra/serviceAccounts/{COMPUTE}", "DELETE_PRINCIPAL"),      # dropped (unused default SA, path form)
    _eapm(2, APPSPOT, "DELETE_PRINCIPAL"),                                                           # dropped (unused default SA, bare email)
    _eapm(3, BUILD, "DETACH_POLICY"),                                                                # kept (excessive access of a default SA)
    _eapm(4, f"projects/dgt-gcp-cgov-global-gke-prod/serviceAccounts/{CUSTOM}", "DELETE_PRINCIPAL"),  # kept (custom SA), path -> Principal + Project
    _eapm(5, CUSTOM_BARE, "DELETE_PRINCIPAL"),                                                       # kept (custom SA), bare -> no Project line
]


def _mock(pg):
    def single(route):
        route.fulfill(status=200, content_type="application/json", body=json.dumps({
            "queryType": "excessiveAccessFindings",
            "excessiveAccessFindings": {"nodes": NODES, "pageInfo": {"hasNextPage": False, "endCursor": None}, "totalCount": len(NODES)},
        }))

    def bulk(route):
        body = json.loads(route.request.post_data or "{}")
        nodes = NODES if body.get("queryType") == "excessiveAccessFindings" else []
        route.fulfill(status=200, content_type="application/json", body=json.dumps({
            "resolvedSubscription": {"ids": ["id1"], "externalIds": [], "names": [SUB]},
            "result": {"nodes": nodes, "pageInfo": {"hasNextPage": False}},
        }))

    pg.route("**/api/wizi/issues", single)
    pg.route("**/api/wizi/bulk-fetch-single", bulk)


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
  return state.findings.map(f => ({ title: f.title, technical: f.technical, description: f.description, recs: f.recs }));
}
"""

_TOASTS = "() => [...document.querySelectorAll('.toast span')].map(s => s.textContent)"


def _wait(pg, js, what, timeout=20):
    deadline = time.time() + timeout
    while time.time() < deadline:
        if pg.evaluate(js):
            return
        time.sleep(0.2)
    pytest.fail(what)


def _finish_popups(pg):
    """Answer the smart-template popup (yes) and the AI-enrichment prompt (no)."""
    for _ in range(2):
        try:
            pg.wait_for_selector("#confirm-yes", timeout=4000)
        except Exception:
            return
        text = pg.evaluate("() => (document.querySelector('.confirm-message, #confirm-message') || document.body).innerText")
        if "תבניות החכמות" in text:
            pg.evaluate("() => document.getElementById('confirm-yes').click()")
        else:
            pg.evaluate("() => (document.getElementById('confirm-no') || document.getElementById('confirm-yes')).click()")
        time.sleep(0.3)


def _check_findings(pg):
    fs = pg.evaluate(_FINDINGS)
    by = {f["title"].split()[-1]: f for f in fs}
    # the two unused default SAs never became findings; the other three did
    assert set(by) == {BUILD, CUSTOM, CUSTOM_BARE}, sorted(by)
    # change B: email + Project (only when the path carried a project)
    path_f = by[CUSTOM]["technical"]
    assert f"Principal: {CUSTOM}" in path_f and "Project: dgt-gcp-cgov-global-gke-prod" in path_f
    assert path_f.index(f"Principal: {CUSTOM}") + 1 == path_f.index("Project: dgt-gcp-cgov-global-gke-prod")
    assert not any("projects/" in l for l in path_f)
    bare_f = by[CUSTOM_BARE]["technical"]
    assert f"Principal: {CUSTOM_BARE}" in bare_f and not any(l.startswith("Project:") for l in bare_f)
    # the popup (answered yes) rewrote the unused custom SAs with template 6 and left the DETACH_POLICY one alone
    assert by[CUSTOM]["description"].startswith(f"ה-service account `{CUSTOM}` אינו בשימוש לפי GCP IAM Recommender")
    assert any("gcloud iam service-accounts disable " + CUSTOM in r for r in by[CUSTOM]["recs"])
    assert not any("מדובר ב-SA ברירת המחדל" in r for r in by[CUSTOM]["recs"])
    assert by[CUSTOM_BARE]["description"].startswith(f"ה-service account `{CUSTOM_BARE}` אינו בשימוש")
    assert "gcloud iam service-accounts" not in "\n".join(by[BUILD]["recs"])


def test_single_query_import_drops_unused_default_sas_and_cleans_principal_lines(page, server):
    _mock(page)
    page.evaluate(_PREPARE)
    page.evaluate("""(sub) => {
      document.getElementById('wizi-query-type').value = 'excessiveAccessFindings';
      document.getElementById('wizi-project').value = sub;
      document.getElementById('btn-wizi-fetch').click();
    }""", SUB)
    page.wait_for_selector(".wizi-check", state="attached", timeout=15000)
    assert page.evaluate("() => document.querySelectorAll('.wizi-check').length") == len(NODES)   # all nodes are listed
    page.evaluate("""() => {
      document.querySelectorAll('.wizi-check').forEach(cb => { cb.checked = true; });
      document.getElementById('btn-wizi-import-selected').click();
    }""")
    _wait(page, "() => document.querySelectorAll('.toast').length > 0", "no toast after the import")
    toasts = page.evaluate(_TOASTS)
    assert any(t.startswith("סוננו 2 ממצאים") for t in toasts), toasts                                  # counted in the existing toast
    _finish_popups(page)
    _check_findings(page)
    assert page.page_errors == []


def test_bulk_import_drops_unused_default_sas_and_cleans_principal_lines(page, server):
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


def test_dropdown_offers_the_new_templates_and_fills_them_from_the_open_finding(page, server):
    labels = page.evaluate("() => [...document.querySelectorAll('#f-template option')].map(o => o.textContent)")
    for title in ("Internet-facing container using image affected by <VULN_NAME> and validated in runtime",
                  "Internet-facing container using an image with initial access vulnerabilities and data access to sensitive data",
                  "Pod should not be created with sensitive host file system mount",
                  "Kubernetes namespace should have pod security level assigned",
                  "Multiple vulnerabilities with high and above severity"):
        assert any(title in l for l in labels), title
    res = page.evaluate("""() => {
      const sel = document.getElementById('f-template');
      const idx = [...sel.options].findIndex(o => o.textContent.includes('Pod should not be created with sensitive host file system mount'));
      document.getElementById('f-title').value = 'Pod should not be created with sensitive host file system mount';
      document.getElementById('f-technical').value = 'Resource: pod-a, pod-b ועוד 3...\\nType: Pod\\nReference: https://app.wiz.io/findings/x#abc';
      document.getElementById('f-description').value = 'Pod is created with sensitive host file system mount';
      sel.value = String(sel.options[idx].value);
      sel.dispatchEvent(new Event('change'));
      return { desc: document.getElementById('f-description').value, recs: document.getElementById('f-recs').value, title: document.getElementById('f-title').value };
    }""")
    assert res["title"] == "Pod should not be created with sensitive host file system mount"            # the Wiz title stays
    assert res["desc"] == "ה-Pods הבאים מעלים (mount) ספרייה רגישה של מערכת ההפעלה של ה-node: `pod-a`, `pod-b` ועוד 3."   # no link in the description
    assert res["recs"].split("\n")[0].endswith("kubectl get pod <POD> -n <NAMESPACE> -o jsonpath='{.spec.volumes[*].hostPath.path}'")
    assert page.page_errors == []

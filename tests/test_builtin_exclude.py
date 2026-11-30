"""Smart templates v4, change A: the built-in filter for UNUSED Google default service accounts.

A raw excessiveAccessFindings node is dropped when its remediation is DELETE_PRINCIPAL AND the principal is
one of Google's default service accounts. Defined once per language (static/js/src/builtin-exclude.js +
template-fill.js, backend/services/exclude_matching.py); this file unit-tests both and runs them on the
same vectors (parity), then checks the server-side pipeline scan.
"""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from backend.services.exclude_matching import (
    ExcludeMatcher, GOOGLE_DEFAULT_SA_RE, is_built_in_excluded, is_google_default_sa,
    is_unused_google_default_sa_node, split_service_account_name,
)
from tests.test_bl24_carry_forward import SUB
from tests.test_bl37_pipeline_exclude_rules import _scan, pl

SRC = Path(__file__).resolve().parent.parent / "static" / "js" / "src"
needs_node = pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")

COMPUTE = "608712777815-compute@developer.gserviceaccount.com"
SERVICES = "608712777815@cloudservices.gserviceaccount.com"
BUILD = "334731640818@cloudbuild.gserviceaccount.com"
APPSPOT = "dgt-gcp-cgov-global-gke-prod@appspot.gserviceaccount.com"
CUSTOM = "argocd-gcp-logs@dgt-gcp-cgov-global-gke-prod.iam.gserviceaccount.com"


def _path(email, project="dgt-gcp-cgov-p-govextra"):
    return f"projects/{project}/serviceAccounts/{email}"


def node(name, remediation="DELETE_PRINCIPAL", qt="excessiveAccessFindings"):
    return {"queryType": qt, "name": f"GCP excessive access for service account {name}", "severity": "HIGH",
            "remediationType": remediation, "principal": {"graphEntity": {"name": name, "type": "SERVICE_ACCOUNT"}}}


# (principal name, remediation type, query type, expected "drop it")
VECTORS = [
    (COMPUTE, "DELETE_PRINCIPAL", "excessiveAccessFindings", True),
    (SERVICES, "DELETE_PRINCIPAL", "excessiveAccessFindings", True),
    (BUILD, "DELETE_PRINCIPAL", "excessiveAccessFindings", True),
    (APPSPOT, "DELETE_PRINCIPAL", "excessiveAccessFindings", True),
    # the full resource name form
    (_path(COMPUTE), "DELETE_PRINCIPAL", "excessiveAccessFindings", True),
    (_path(APPSPOT, "dgt-gcp-cgov-global-gke-prod"), "DELETE_PRINCIPAL", "excessiveAccessFindings", True),
    (_path(SERVICES, "-"), "DELETE_PRINCIPAL", "excessiveAccessFindings", True),
    (" " + COMPUTE + " ", "DELETE_PRINCIPAL", "excessiveAccessFindings", True),
    (COMPUTE.upper(), "DELETE_PRINCIPAL", "excessiveAccessFindings", True),
    (COMPUTE, "delete_principal", "excessiveAccessFindings", True),
    # excessive access of a default SA is KEPT (it keeps its "Google default SA" note)
    (COMPUTE, "DETACH_POLICY", "excessiveAccessFindings", False),
    (_path(COMPUTE), "REPLACE_POLICY", "excessiveAccessFindings", False),
    (SERVICES, "", "excessiveAccessFindings", False),
    # an unused CUSTOM service account is kept (it gets template 6)
    (CUSTOM, "DELETE_PRINCIPAL", "excessiveAccessFindings", False),
    (_path(CUSTOM, "dgt-gcp-cgov-global-gke-prod"), "DELETE_PRINCIPAL", "excessiveAccessFindings", False),
    # look-alikes are not Google's default accounts
    ("x@developer.gserviceaccount.com", "DELETE_PRINCIPAL", "excessiveAccessFindings", False),
    ("notcompute@developer.gserviceaccount.com", "DELETE_PRINCIPAL", "excessiveAccessFindings", False),
    ("1-compute@developer.gserviceaccount.com.evil.com", "DELETE_PRINCIPAL", "excessiveAccessFindings", False),
    ("1@cloudbuild.gserviceaccount.org", "DELETE_PRINCIPAL", "excessiveAccessFindings", False),
    ("example-group@example.com", "DELETE_PRINCIPAL", "excessiveAccessFindings", False),
    ("Dynatrace_monitoring_role", "DELETE_PRINCIPAL", "excessiveAccessFindings", False),
    ("", "DELETE_PRINCIPAL", "excessiveAccessFindings", False),
    # only excessive-access nodes are ever dropped by this filter
    (COMPUTE, "DELETE_PRINCIPAL", "configurationFindings", False),
    (COMPUTE, "DELETE_PRINCIPAL", "issues", False),
]


@pytest.mark.parametrize("name,remediation,qt,expected", VECTORS)
def test_python_predicate(name, remediation, qt, expected):
    n = node(name, remediation, qt)
    assert is_unused_google_default_sa_node(n, qt) is expected
    assert is_built_in_excluded(n, qt) is expected


def test_python_edge_shapes_never_raise():
    for bad in (None, {}, {"remediationType": "DELETE_PRINCIPAL"}, {"remediationType": "DELETE_PRINCIPAL", "principal": None},
                {"remediationType": "DELETE_PRINCIPAL", "principal": {"graphEntity": None}},
                {"remediationType": "DELETE_PRINCIPAL", "principal": {"graphEntity": {"name": 5}}},
                {"remediationType": 7, "principal": {"graphEntity": {"name": COMPUTE}}}):
        assert is_unused_google_default_sa_node(bad, "excessiveAccessFindings") is False


def test_default_sa_list_is_exactly_the_four_google_accounts():
    for email in (COMPUTE, SERVICES, BUILD, APPSPOT):
        assert is_google_default_sa(email)
    for email in ("a@developer.gserviceaccount.com", CUSTOM, "", None, 5):
        assert not is_google_default_sa(email)
    assert GOOGLE_DEFAULT_SA_RE.pattern.count("|") == 3


def test_split_service_account_name():
    assert split_service_account_name(COMPUTE) == (COMPUTE, None)
    assert split_service_account_name(_path(COMPUTE, "p1")) == (COMPUTE, "p1")
    assert split_service_account_name(_path(COMPUTE, "-")) == (COMPUTE, None)   # wildcard is not a project
    assert split_service_account_name("example-group") is None                  # group / role name
    assert split_service_account_name("projects/p/other/x@y") is None
    assert split_service_account_name("") is None and split_service_account_name(None) is None


# ── browser twin (Node) ───────────────────────────────────────────────────────

@needs_node
def test_js_and_python_agree_on_every_vector():
    script = (
        f"import * as b from {json.dumps((SRC / 'builtin-exclude.js').as_uri())};"
        f"import * as t from {json.dumps((SRC / 'template-fill.js').as_uri())};"
        f"const vs = {json.dumps([[n, r, q] for n, r, q, _ in VECTORS])};"
        "const out = vs.map(([n, r, q]) => b.isBuiltInExcluded({remediationType: r, principal: {graphEntity: {name: n}}}, q));"
        "const edge = [null, {}, {remediationType: 'DELETE_PRINCIPAL'}, {remediationType: 'DELETE_PRINCIPAL', principal: null},"
        "  {remediationType: 'DELETE_PRINCIPAL', principal: {graphEntity: null}},"
        "  {remediationType: 'DELETE_PRINCIPAL', principal: {graphEntity: {name: 5}}}].map(i => b.isBuiltInExcluded(i, 'excessiveAccessFindings'));"
        "const split = [['a@b.com'], ['projects/p1/serviceAccounts/a@b.com'], ['projects/-/serviceAccounts/a@b.com'], ['grp'], ['']]"
        "  .map(([n]) => t.splitServiceAccountName(n));"
        "console.log(JSON.stringify({out, edge, split, re: t.GOOGLE_DEFAULT_SA_RE.source}));"
    )
    r = json.loads(subprocess.run(["node", "--input-type=module", "-e", script], capture_output=True, text=True,
                                  check=True, timeout=30).stdout)
    assert r["out"] == [e for *_, e in VECTORS]
    assert not any(r["edge"])
    assert r["split"] == [{"email": "a@b.com", "project": None}, {"email": "a@b.com", "project": "p1"},
                          {"email": "a@b.com", "project": None}, None, None]
    # same alternatives in the same order in both languages
    js_alts = r["re"].replace("(?:", "").split(")\\.gserviceaccount")[0].split("|")
    py_alts = GOOGLE_DEFAULT_SA_RE.pattern.replace("(?:", "").split(")\\.gserviceaccount")[0].split("|")
    assert js_alts == py_alts


def test_wizi_applies_the_filter_in_both_import_paths_and_counts_it():
    wizi = (SRC / "wizi.js").read_text(encoding="utf-8")
    assert "from './builtin-exclude.js'" in wizi
    assert wizi.count("isBuiltInExcluded(item, wiziQueryType)") == 1      # single query
    assert wizi.count("isBuiltInExcluded(item, qt)") == 1                  # bulk import
    # both feed the existing "סוננו {n} ממצאים" toast
    assert wizi.count("tFormat('סוננו {n} ממצאים לפי כללי סינון'") == 2
    assert "if (_singleActiveRules.length) {\n          var _beforeExclude" not in wizi   # not gated on user rules any more


# ── server side ───────────────────────────────────────────────────────────────

def test_matcher_applies_the_built_in_filter_without_any_rule():
    assert ExcludeMatcher([]).is_excluded(node(COMPUTE)) is True
    assert ExcludeMatcher([]).is_excluded(node(CUSTOM)) is False
    assert ExcludeMatcher([]).is_excluded(node(COMPUTE, "DETACH_POLICY")) is False
    # it composes with user rules
    rules = [{"id": 1, "field": "title", "operator": "contains", "pattern": "argocd", "active": True}]
    m = ExcludeMatcher(rules)
    assert m.is_excluded(node(CUSTOM)) and m.is_excluded(node(COMPUTE)) and not m.is_excluded(node(CUSTOM.replace("argocd", "x")))
    # matches_values (the rule-only twin of isExcludedByRules) is untouched
    assert ExcludeMatcher([]).matches_values("t", "EAPM") is False


def test_pipeline_scan_drops_unused_default_sas_and_counts_them(app, monkeypatch):
    nodes = [node(COMPUTE), node(_path(APPSPOT, "p1")), node(CUSTOM), node(COMPUTE, "DETACH_POLICY"), node(BUILD, "REPLACE_POLICY")]
    for i, n in enumerate(nodes):
        n["id"] = f"eapm-{i}"
        n["name"] = f"GCP excessive access for service account {n['principal']['graphEntity']['name']}"
        n["_sourceSubscription"] = SUB
    snap, rows = _scan(app, {"excessiveAccessFindings": nodes}, monkeypatch)
    kept = sorted(r["title"] for r in rows)
    assert kept == sorted([nodes[2]["name"], nodes[3]["name"], nodes[4]["name"]])
    assert snap.snapshot_data["_excluded_by_rules"] == 2
    pl._scan_jobs.pop(snap.id, None)

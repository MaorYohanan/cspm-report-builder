"""Smart templates v4, change B on the server: the pipeline scan writes the same EAPM `Principal:` / `Project:`
technical lines as the browser import (principalTechLines in static/js/src/wizi.js).

principalTechLines is a closure inside wizi.js (not exported), so the Node side extracts that one function from the
file text and runs it with the real splitServiceAccountName from template-fill.js. Both languages run on the same
vectors.

Browser-only: the multi-principal reconcile (reconcileProjectLine drops the Project line once a finding lists several
principals) has no server twin. The server builds exactly ONE finding per Wiz item and has no merge path for EAPM
Principal lines, so a server-built finding always carries one Principal line (and at most one Project line).
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

import pytest

from backend.routes import pipeline as pl
from backend.services.exclude_matching import principal_tech_lines
from tests.test_bl24_carry_forward import SUB
from tests.test_bl37_pipeline_exclude_rules import _scan

SRC = Path(__file__).resolve().parent.parent / "static" / "js" / "src"
needs_node = pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")

EMAIL = "argocd-gcp-logs@dgt-gcp-cgov-global-gke-prod.iam.gserviceaccount.com"

# (principal name, expected technical lines)
VECTORS = [
    (f"projects/p1/serviceAccounts/{EMAIL}", [f"Principal: {EMAIL}", "Project: p1"]),     # full path with a project
    (f"projects/-/serviceAccounts/{EMAIL}", [f"Principal: {EMAIL}"]),                    # "-" wildcard is no project
    (EMAIL, [f"Principal: {EMAIL}"]),                                                     # bare email: never guess a project
    (f"Projects/P2/ServiceAccounts/{EMAIL}", [f"Principal: {EMAIL}", "Project: P2"]),   # mixed-case prefix
    (f"\ufeff{EMAIL}", [f"Principal: {EMAIL}"]),                                            # leading BOM: JS trim() strips it, so must Python
    ("arn:aws:iam::123456789012:role/Dynatrace_monitoring_role", ["Principal: arn:aws:iam::123456789012:role/Dynatrace_monitoring_role"]),
    ("Dynatrace_monitoring_role", ["Principal: Dynatrace_monitoring_role"]),             # role / group name
    ("example-group", ["Principal: example-group"]),
    ("projects/p/other/x@y.com", ["Principal: projects/p/other/x@y.com"]),               # not a service-account path
    (f"  {EMAIL}  ", [f"Principal: {EMAIL}"]),                                            # trimmed
    ("", []),
    (None, []),
]


@pytest.mark.parametrize("name,expected", VECTORS)
def test_python_principal_tech_lines(name, expected):
    assert principal_tech_lines(name) == expected


def _node(script: str):
    with tempfile.TemporaryDirectory() as d:
        f = Path(d) / "run.mjs"
        f.write_text(script, encoding="utf-8")
        r = subprocess.run(["node", str(f)], capture_output=True, text=True, check=True, timeout=60, encoding="utf-8")
    return json.loads(r.stdout)


@needs_node
def test_js_and_python_agree_on_every_vector():
    wizi = (SRC / "wizi.js").read_text(encoding="utf-8")
    m = re.search(r"^ *function principalTechLines\(name\) \{.*?^ {6}\}\n", wizi, re.S | re.M)
    assert m, "principalTechLines not found in wizi.js"
    script = (
        f"import {{ splitServiceAccountName }} from {json.dumps((SRC / 'template-fill.js').as_uri())};\n"
        f"{m.group(0)}\n"
        f"const names = {json.dumps([n for n, _ in VECTORS])};\n"
        "console.log(JSON.stringify(names.map(n => principalTechLines(n))));\n"
    )
    js = _node(script)
    assert js == [expected for _, expected in VECTORS]
    assert js == [principal_tech_lines(n) for n, _ in VECTORS]


def _eapm(i, name):
    return {"id": f"eapm-{i}", "queryType": "excessiveAccessFindings", "name": f"GCP excessive access {i}", "severity": "HIGH",
            "cloudPlatform": "GCP", "remediationType": "DELETE_PRINCIPAL", "_sourceSubscription": SUB,
            "principal": {"graphEntity": {"name": name, "type": "SERVICE_ACCOUNT"}, "cloudAccount": {"name": "acct-1"}}}


def test_pipeline_scan_writes_the_clean_principal_lines_and_keeps_the_order(app, monkeypatch):
    names = [f"projects/p1/serviceAccounts/{EMAIL}", EMAIL, "Dynatrace_monitoring_role"]
    snap, rows = _scan(app, {"excessiveAccessFindings": [_eapm(i, n) for i, n in enumerate(names)]}, monkeypatch)
    tech = {r["title"]: r["technical"] for r in rows}
    assert tech["GCP excessive access 0"] == ["Cloud: GCP", "Account: acct-1", f"Principal: {EMAIL}", "Project: p1",
                                              "Principal Type: SERVICE_ACCOUNT", "Remediation Type: DELETE_PRINCIPAL"]
    assert tech["GCP excessive access 1"] == ["Cloud: GCP", "Account: acct-1", f"Principal: {EMAIL}",
                                              "Principal Type: SERVICE_ACCOUNT", "Remediation Type: DELETE_PRINCIPAL"]
    assert tech["GCP excessive access 2"][2] == "Principal: Dynatrace_monitoring_role"
    assert not any(line.startswith("Project:") for line in tech["GCP excessive access 2"])
    pl._scan_jobs.pop(snap.id, None)

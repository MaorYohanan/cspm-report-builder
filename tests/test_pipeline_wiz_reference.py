"""Smart templates v4, round 5: the server scan writes the Wiz "Reference:" line for aggregated findings.

The pipeline (backend/routes/pipeline.py) writes, like the browser import: the aggregated VULN finding always, every EOLM
finding always, a SECR finding only when several nodes of one name were consolidated; always as the LAST technical line;
never invented (no account id -> no line). Account ids: from the nodes first, else the scan's resolved ids of the
subscription. The URL builders themselves are checked byte-for-byte against the browser's in
tests/test_wiz_reference_parity.py. The scan also caps the VULN resource list like the browser.
"""
from __future__ import annotations

import json
import urllib.parse

import pytest

from backend.database import db
from backend.models import Finding, Product, ReportSnapshot
from backend.routes import pipeline as pl
from backend.services.wiz_reference import build_wiz_reference
from tests.test_bl24_carry_forward import SUB
from tests.test_bl37_pipeline_exclude_rules import _FakeWiz, _scan

RIDS = [f"{i:08x}-0caa-55fb-9561-5cdce468703d" for i in range(1, 12)]
VULN_BASE = "https://app.wiz.io/findings/vulnerability-findings?filters="
EOL_BASE = "https://app.wiz.io/findings/end-of-life-findings?filters="
SECR_BASE = "https://app.wiz.io/findings/secret-findings?filters="


def _vuln(i, asset=None, ext=None, sev="HIGH"):
    a = {"name": asset or f"img-{i}", "type": "CONTAINER_IMAGE", "subscriptionName": SUB}
    if ext:
        a["subscriptionExternalId"] = ext
    return {"id": f"v-{i}", "name": f"CVE-2026-{1000 + i}", "severity": sev, "vulnerableAsset": a}


def _eol(i, ext=None, name=None):
    a = {"name": f"vm-{i}", "type": "VIRTUAL_MACHINE", "subscriptionName": SUB}
    if ext:
        a["subscriptionExternalId"] = ext
    return {"id": f"e-{i}", "name": name or f"Ubuntu 18.0{i}", "detailedName": name or f"Ubuntu 18.0{i}", "severity": "HIGH",
            "vulnerableAsset": a}


def _secr(i, name="Private Key in Scripts and Code", rid="auto", ext=None, nid=None):
    res = {"name": f"vm-{i}", "cloudPlatform": "GCP", "cloudAccount": {"name": SUB}}
    if ext:
        res["cloudAccount"]["externalId"] = ext
    if rid == "auto":
        res["id"] = RIDS[i]
    elif rid:
        res["id"] = rid
    return {"id": nid or f"s-{i}", "name": name, "severity": "HIGH", "status": "OPEN", "type": "PRIVATE_KEY",
            "path": f"/home/u{i}/.ssh/id_rsa", "resource": res, "rule": {"name": name}}


@pytest.fixture
def scan_ext_ids(monkeypatch):
    """The scan resolves SUB to this Wiz account external id (what resolve_subscription returns)."""
    def go(ext_ids):
        monkeypatch.setattr(_FakeWiz, "resolve_subscription",
                            lambda self, name: {"ids": ["id1"], "externalIds": list(ext_ids), "names": [name]})
    return go


def _rows(app, monkeypatch, nodes_by_type):
    for model in (Finding, ReportSnapshot, Product):          # one scan per call: start from an empty product table
        model.query.delete()
    db.session.commit()
    snap, rows = _scan(app, nodes_by_type, monkeypatch)
    pl._scan_jobs.pop(snap.id, None)
    return rows


def _only(rows, pred):
    got = [r for r in rows if pred(r)]
    assert len(got) == 1, [r["title"] for r in rows]
    return got[0]


def _filters(line):
    url = line[len("Reference: "):]
    return json.loads(urllib.parse.unquote(url.split("filters=")[1].split("&")[0].replace("+", " ")))


def _refs(f):
    return [l for l in f["technical"] if l.startswith("Reference:")]


# ── VULN ─────────────────────────────────────────────────────────────────────

def test_vuln_aggregate_ends_with_the_reference_built_from_the_scans_account(app, monkeypatch, scan_ext_ids):
    scan_ext_ids(["acct-scan-1"])
    rows = _rows(app, monkeypatch, {"vulnerabilityFindings": [_vuln(i, "img-a" if i < 3 else "img-b") for i in range(7)]})
    f = _only(rows, lambda r: r["category"] == "VULN")
    assert f["technical"][-1] == "Reference: " + build_wiz_reference("vulnerabilityFindings", [], {"subscriptionExternalIds": ["acct-scan-1"]})
    assert f["technical"][-2] == f"Subscriptions: {SUB}"                 # after every other line
    assert len(_refs(f)) == 1 and _filters(f["technical"][-1])["cloudAccount"] == {"equals": ["acct-scan-1"]}


def test_vuln_prefers_the_account_ids_of_the_nodes(app, monkeypatch, scan_ext_ids):
    scan_ext_ids(["acct-scan-1"])
    nodes = [_vuln(i, ext="acct-node-A") for i in range(4)]
    f = _only(_rows(app, monkeypatch, {"vulnerabilityFindings": nodes}), lambda r: r["category"] == "VULN")
    assert _filters(f["technical"][-1])["cloudAccount"] == {"equals": ["acct-node-A"]}     # the scan's id is not added on top


def test_vuln_without_any_account_id_gets_no_reference(app, monkeypatch):
    f = _only(_rows(app, monkeypatch, {"vulnerabilityFindings": [_vuln(0), _vuln(1)]}), lambda r: r["category"] == "VULN")
    assert _refs(f) == []                                                # never invented
    assert f["technical"][-1] == f"Subscriptions: {SUB}"


def test_vuln_resource_list_is_capped_like_the_browser_and_the_full_list_is_kept(app, monkeypatch, scan_ext_ids):
    scan_ext_ids(["acct-scan-1"])
    nodes = [_vuln(i, asset=f"res-{i}") for i in range(8)]
    f = _only(_rows(app, monkeypatch, {"vulnerabilityFindings": nodes}), lambda r: r["category"] == "VULN")
    line = next(l for l in f["technical"] if l.startswith("Affected Resources:"))
    assert line == "Affected Resources: res-0, res-1, res-2, res-3, res-4 ועוד 3..."
    assert f["_resources"] == [f"res-{i}" for i in range(8)]
    assert f["technical"][-1].startswith("Reference: " + VULN_BASE)
    few = _only(_rows(app, monkeypatch, {"vulnerabilityFindings": nodes[:5]}), lambda r: r["category"] == "VULN")
    assert "Affected Resources: res-0, res-1, res-2, res-3, res-4" in few["technical"] and "_resources" not in few


# ── EOLM ─────────────────────────────────────────────────────────────────────

def test_eolm_aggregate_always_gets_the_reference_last(app, monkeypatch, scan_ext_ids):
    scan_ext_ids(["acct-scan-1"])
    rows = _rows(app, monkeypatch, {"endOfLifeFindings": [_eol(0), _eol(1)]})
    f = _only(rows, lambda r: r["category"] == "EOLM")                  # BL-74: ONE finding, not one per technology
    assert len(_refs(f)) == 1 and f["technical"][-1].startswith("Reference: " + EOL_BASE)
    assert _filters(f["technical"][-1]) == {"cloudAccount": {"equals": ["acct-scan-1"]}}
    assert f["technical"][-2] == f"Subscription: {SUB}"


def test_eolm_prefers_the_nodes_account_and_never_invents_one(app, monkeypatch):
    f = _only(_rows(app, monkeypatch, {"endOfLifeFindings": [_eol(0, ext="acct-node-A"), _eol(1)]}), lambda r: r["category"] == "EOLM")
    assert _filters(f["technical"][-1]) == {"cloudAccount": {"equals": ["acct-node-A"]}}
    none = _only(_rows(app, monkeypatch, {"endOfLifeFindings": [_eol(0), _eol(1)]}), lambda r: r["category"] == "EOLM")
    assert _refs(none) == []                                             # no id anywhere -> no line


# ── SECR ─────────────────────────────────────────────────────────────────────

def test_consolidated_secr_gets_the_reference_with_ids_name_case_and_accounts_from_the_nodes(app, monkeypatch, scan_ext_ids):
    scan_ext_ids(["acct-scan-1"])
    nodes = [_secr(1, ext="acct-node-A"), _secr(2, ext="acct-node-A"), _secr(3, ext="acct-node-A")]
    rows = _rows(app, monkeypatch, {"secretInstances": nodes})
    f = _only(rows, lambda r: r["category"] == "SECR")
    last = f["technical"][-1]
    assert last.startswith("Reference: " + SECR_BASE) and len(_refs(f)) == 1
    assert list(_filters(last)) == ["severity", "status", "resourceId", "cloudAccount", "name"]
    assert _filters(last)["resourceId"] == {"equals": RIDS[1:4]}
    assert _filters(last)["cloudAccount"] == {"equals": ["acct-node-A"]}
    assert _filters(last)["name"] == {"equals": ["Private Key in Scripts and Code"]}        # original case
    assert "Private+Key+in+Scripts+and+Code" in last
    assert f["technical"][-3].startswith("Path:") and f["technical"][-2].startswith("Subscription: ")   # the Reference stays the last line (the subscription line, item a 2026-12-07, goes before it)
    expect = build_wiz_reference("secretInstances", [
        {"name": n["name"], "resource": {"id": n["resource"]["id"]}} for n in nodes], {"subscriptionExternalIds": ["acct-node-A"]})
    assert last == "Reference: " + expect


def test_consolidated_secr_falls_back_to_the_scans_account_by_name(app, monkeypatch, scan_ext_ids):
    scan_ext_ids(["acct-scan-1"])
    f = _only(_rows(app, monkeypatch, {"secretInstances": [_secr(1), _secr(2)]}), lambda r: r["category"] == "SECR")
    assert _filters(f["technical"][-1])["cloudAccount"] == {"equals": ["acct-scan-1"]}


def test_secr_drops_the_resource_filter_for_a_node_without_id_or_above_40_ids(app, monkeypatch, scan_ext_ids):
    scan_ext_ids(["acct-scan-1"])
    f = _only(_rows(app, monkeypatch, {"secretInstances": [_secr(1), _secr(2, rid=None)]}), lambda r: r["category"] == "SECR")
    assert "resourceId" not in _filters(f["technical"][-1])
    many = [_secr(1, rid=f"rid-{i}", nid=f"s-{i}") for i in range(41)]
    f = _only(_rows(app, monkeypatch, {"secretInstances": many}), lambda r: r["category"] == "SECR")
    assert "resourceId" not in _filters(f["technical"][-1])
    forty = [_secr(1, rid=f"rid-{i}", nid=f"s-{i}") for i in range(40)]
    f = _only(_rows(app, monkeypatch, {"secretInstances": forty}), lambda r: r["category"] == "SECR")
    assert len(_filters(f["technical"][-1])["resourceId"]["equals"]) == 40


def test_single_secr_never_gets_a_link_and_nor_does_a_repeated_node(app, monkeypatch, scan_ext_ids):
    scan_ext_ids(["acct-scan-1"])
    single = _only(_rows(app, monkeypatch, {"secretInstances": [_secr(1)]}), lambda r: r["category"] == "SECR")
    assert _refs(single) == []
    twice = _only(_rows(app, monkeypatch, {"secretInstances": [_secr(1, nid="same"), _secr(1, nid="same")]}),
                  lambda r: r["category"] == "SECR")
    assert _refs(twice) == []                                            # the same node twice is not a consolidation


def test_consolidated_secr_without_any_account_id_gets_no_reference(app, monkeypatch):
    f = _only(_rows(app, monkeypatch, {"secretInstances": [_secr(1), _secr(2)]}), lambda r: r["category"] == "SECR")
    assert _refs(f) == []


# ── odd data never aborts the scan ───────────────────────────────────────────

LONE_HIGH, LONE_LOW = chr(0xD800), chr(0xDC00)


def test_secr_name_with_lone_surrogates_does_not_abort_the_scan_and_matches_the_js_escaping(app, monkeypatch, scan_ext_ids):
    """A lone surrogate (valid in JSON as an escape) used to make quote() raise; JS writes it as backslash-udXXX (%5Cud800)."""
    scan_ext_ids(["acct-scan-1"])
    name = f"Key {LONE_HIGH} and {LONE_LOW} end"
    rows = _rows(app, monkeypatch, {"secretInstances": [_secr(1, name=name), _secr(2, name=name)]})
    f = _only(rows, lambda r: r["category"] == "SECR")
    last = f["technical"][-1]
    assert last.startswith("Reference: " + SECR_BASE) and len(_refs(f)) == 1
    assert "%5Cud800" in last and "%5Cudc00" in last                       # same text as the browser's URL
    last.encode("ascii")                                                   # a plain ASCII URL, nothing raw left


def test_vuln_and_eol_with_lone_surrogate_account_ids_still_produce_findings(app, monkeypatch):
    ext = "acct" + LONE_HIGH
    rows = _rows(app, monkeypatch, {"vulnerabilityFindings": [_vuln(i, ext=ext) for i in range(3)], "endOfLifeFindings": [_eol(0, ext=ext)]})
    assert {r["category"] for r in rows} == {"VULN", "EOLM"}
    for r in rows:
        assert len(_refs(r)) == 1 and "%5Cud800" in r["technical"][-1]


def test_a_failing_reference_builder_is_swallowed_and_the_finding_is_still_written(app, monkeypatch, scan_ext_ids):
    """_reference_line must never abort the scan: any exception -> no Reference line, the finding is kept."""
    scan_ext_ids(["acct-scan-1"])

    def boom(*a, **k):
        raise RuntimeError("boom")

    monkeypatch.setattr(pl, "build_wiz_reference", boom)
    assert pl._reference_line("vulnerabilityFindings", [_vuln(0)], [SUB], None) is None
    rows = _rows(app, monkeypatch, {"vulnerabilityFindings": [_vuln(i) for i in range(3)],
                                    "secretInstances": [_secr(1), _secr(2)], "endOfLifeFindings": [_eol(0)]})
    assert {r["category"] for r in rows} == {"VULN", "SECR", "EOLM"}
    for r in rows:
        assert _refs(r) == []

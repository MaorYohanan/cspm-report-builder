"""BL-74 / EOL appendix: the server scan folds every end-of-life / inventory / supply-chain node into ONE EOLM finding.

The browser import already did (frontend/src/lib/wiz/build/eol.ts `aggregateEol`); the scan wrote one finding per technology. The finding must read
like the browser's: title, a body of the first rows with a pointer to the PDF appendix, a Subscription line, the Wiz link last, and `_eolRows` (one row per
component and version carrying EVERY resource: the scan must not lose them when nodes of one rule are grouped). It shares the EOLM numbering with nothing
else now, and takes part in Product Memory like the aggregated VULN finding.
"""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from backend.database import db
from backend.models import ExcludeRule, Finding, Product, ReportSnapshot
from backend.routes import pipeline as pl
from tests.test_bl24_carry_forward import SUB, _mem, _product, _snap
from tests.test_bl37_pipeline_exclude_rules import _FakeWiz, _scan

TITLE = "רכיבים בסוף חיים (End of Life)"
APPENDIX = "נספח ב'"
CASES = json.loads((Path(__file__).parent / "fixtures" / "eol_rows_cases.json").read_text(encoding="utf-8"))["cases"]


def _eol(i, name=None, sev="HIGH", date="2024-04-30T00:00:00Z", asset=None, version=None, fixed=None):
    n = name or f"Ubuntu 18.0{i}"
    node = {"id": f"e-{i}", "name": n, "detailedName": n, "severity": sev, "version": version or "",
            "vulnerableAsset": {"name": asset or f"vm-{i}", "type": "VIRTUAL_MACHINE", "subscriptionName": SUB}}
    if date:
        node["technologyEndOfLifeAt"] = date
    if fixed:
        node["fixedVersion"] = fixed
    return node


def _inv(i):
    return {"id": f"i-{i}", "name": f"Inv {i}", "severity": "MEDIUM", "rule": {"id": f"r-{i}", "name": f"Unsupported runtime {i}"},
            "resource": {"name": f"fn-{i}", "cloudAccount": {"name": SUB}}}


def _ssc(i, path=None):
    return {"id": f"s-{i}", "packageName": f"pkg{i}", "packageVersion": "1.0", "severity": "HIGH", "detectedByFilePath": path or f"src/p{i}.json",
            "rule": {"name": "Unmaintained package"}, "resource": {"name": f"r-{i}", "cloudAccount": {"name": SUB}}}


def _rows(app, monkeypatch, nodes_by_type):
    for model in (Finding, ReportSnapshot, Product):
        model.query.delete()
    db.session.commit()
    snap, rows = _scan(app, nodes_by_type, monkeypatch)
    pl._scan_jobs.pop(snap.id, None)
    return rows


def _only(rows):
    assert len(rows) == 1, [r["title"] for r in rows]
    return rows[0]


def _components(f):
    return [(r["component"], r["version"]) for r in f["_eolRows"]]


# ── the rows and body lines: the same cases run in the browser import (frontend/src/lib/wiz/eolRows.test.ts) ─────────────────────────

@pytest.mark.parametrize("case", CASES, ids=[c["name"][:60] for c in CASES])
def test_rows_and_body_lines_equal_the_shared_cases(case):
    nodes = [{**i["node"], "queryType": i["queryType"], "_sourceSubscription": SUB} for i in case["items"]]
    rows = pl._group_eol_rows([pl._eol_row(n) for n in nodes])
    assert rows == case["rows"]
    assert pl._eol_body_lines(rows) == case["body"]


# ── the scan ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

def test_many_technologies_become_one_finding_with_rows(app, monkeypatch):
    f = _only(_rows(app, monkeypatch, {"endOfLifeFindings": [_eol(0), _eol(1, sev="CRITICAL"), _eol(2, date="")]}))
    assert f["category"] == "EOLM" and f["title"] == TITLE and f["severity"] == "critical"
    assert f["technical"][:3] == ["- Ubuntu 18.01, EOL date 2024-04-30.", "- Ubuntu 18.00, EOL date 2024-04-30.", "- Ubuntu 18.02."]
    assert f["technical"][3] == f"- פירוט המשאבים של כל רכיב ב{APPENDIX}." and f["technical"][-1] == f"Subscription: {SUB}"
    assert f["description"] == "זוהו 3 רכיבים שהגיעו לסוף תמיכה (EOL)"
    assert f["owner"] == SUB and f["_sourceSubscription"] == SUB and f["_pipelineScan"] is True
    assert f["priority"] and f["exception"] == {"active": False, "reason": ""}
    assert "_eolAggregate" not in f and "_subscriptions" not in f and "_nodeCount" not in f and "_eolLines" not in f


def test_one_component_on_many_assets_keeps_every_resource(app, monkeypatch):
    """The scan used to group nodes by rule and keep ONE node: the resources of the others were lost."""
    nodes = [_eol(i, name="Debian 9", asset=f"vm-{i}", version="9") for i in range(4)]
    f = _only(_rows(app, monkeypatch, {"endOfLifeFindings": nodes}))
    assert f["description"] == "זוהו 4 רכיבים שהגיעו לסוף תמיכה (EOL)"
    assert [r["resources"] for r in f["_eolRows"]] == [["vm-0", "vm-1", "vm-2", "vm-3"]]
    assert [l for l in f["technical"] if l.startswith("- ") and "EOL date" in l] == ["- Debian 9, EOL date 2024-04-30."]


def test_the_target_version_and_date_come_from_the_new_fields(app, monkeypatch):
    f = _only(_rows(app, monkeypatch, {"endOfLifeFindings": [_eol(0, name="Ubuntu 18.04", version="18.04", fixed="20.04")]}))
    assert f["_eolRows"][0] == {"kind": "eol", "component": "Ubuntu", "version": "18.04", "target": "20.04", "eolDate": "2024-04-30",
                                "resources": ["vm-0"], "note": "", "severity": "high"}


def test_inventory_findings_join_the_same_finding(app, monkeypatch):
    f = _only(_rows(app, monkeypatch, {"endOfLifeFindings": [_eol(0)], "inventoryFindings": [_inv(1), _inv(2)]}))
    assert f["description"].startswith("זוהו 3 ") and f["severity"] == "high"          # EOL is HIGH, inventory is MEDIUM
    assert {r["kind"] for r in f["_eolRows"]} == {"eol", "inventory"}


def test_default_severity_is_medium_and_never_lower(app, monkeypatch):
    assert _only(_rows(app, monkeypatch, {"endOfLifeFindings": [_eol(0, sev="LOW")]}))["severity"] == "medium"


def test_supply_chain_packages_join_the_same_finding(app, monkeypatch):
    f = _only(_rows(app, monkeypatch, {"endOfLifeFindings": [_eol(0)], "softwareSupplyChainFindings": [_ssc(1), _ssc(2), _ssc(2)]}))
    assert [c[0] for c in _components(f)] == ["Ubuntu 18.00", "pkg1", "pkg2"]       # dated first, the packages (no date) after, by name
    assert f["description"] == "זוהו 4 רכיבים שהגיעו לסוף תמיכה (EOL)"            # 1 EOL + 3 package nodes (two of them the same package)
    pkg2 = next(r for r in f["_eolRows"] if r["component"] == "pkg2")
    assert pkg2["note"] == "Unmaintained package · src/p2.json" and pkg2["resources"] == ["r-2"] and pkg2["target"] == "" and pkg2["eolDate"] == ""


def test_only_packages_means_no_wiz_link(app, monkeypatch):
    f = _only(_rows(app, monkeypatch, {"softwareSupplyChainFindings": [_ssc(1)]}))
    assert not any(l.startswith("Reference:") for l in f["technical"])


def test_the_wiz_link_stays_last_when_there_are_eol_nodes(app, monkeypatch):
    monkeypatch.setattr(_FakeWiz, "resolve_subscription", lambda self, name: {"ids": ["id1"], "externalIds": ["acct-1"], "names": [name]})
    f = _only(_rows(app, monkeypatch, {"endOfLifeFindings": [_eol(i, name=f"Tech {i:02d}") for i in range(29)]}))
    t = f["technical"]
    assert t[:5] == [f"- Tech {i:02d}, EOL date 2024-04-30." for i in range(5)]
    assert t[5] == f"- ועוד 24 רכיבים — הרשימה המלאה ב{APPENDIX}."
    assert t[6] == f"Subscription: {SUB}" and t[7].startswith("Reference: https://app.wiz.io/findings/end-of-life-findings")
    assert len(f["_eolRows"]) == 29 and f["description"] == "זוהו 29 רכיבים שהגיעו לסוף תמיכה (EOL)"


def test_no_eol_nodes_no_eol_finding(app, monkeypatch):
    assert _rows(app, monkeypatch, {"endOfLifeFindings": []}) == []


def test_rules_that_exclude_every_eol_node_leave_no_aggregate(app, monkeypatch):
    db.session.add(ExcludeRule(field="title", operator="contains", pattern="ubuntu", active=True))
    db.session.commit()
    assert _rows(app, monkeypatch, {"endOfLifeFindings": [_eol(0), _eol(1)]}) == []


def test_exclude_rule_drops_only_the_matching_components(app, monkeypatch):
    db.session.add(ExcludeRule(field="title", operator="contains", pattern="18.01", active=True))
    db.session.commit()
    f = _only(_rows(app, monkeypatch, {"endOfLifeFindings": [_eol(0), _eol(1), _eol(2)]}))
    assert [c[0] for c in _components(f)] == ["Ubuntu 18.00", "Ubuntu 18.02"] and f["description"].startswith("זוהו 2 ")


def test_two_subscriptions_are_listed_and_remembered_for_each():
    a = {**_eol(0), "queryType": "endOfLifeFindings", "_sourceSubscription": SUB}
    b = {**_eol(1), "queryType": "endOfLifeFindings", "_sourceSubscription": "other-sub"}
    agg = pl._aggregate_eol([a, b])
    assert agg["_sourceSubscription"] == f"{SUB}, other-sub" and agg["_subscriptions"] == [SUB, "other-sub"]
    assert agg["_sourceSubscriptions"] == [SUB, "other-sub"]


def test_product_memory_applies_to_the_aggregate_by_title_and_subscription(app, monkeypatch):
    for model in (Finding, ReportSnapshot, Product):
        model.query.delete()
    db.session.commit()
    _product()
    _mem(TITLE, "excepted", reason="accepted risk")
    db.session.commit()
    sid = _snap()
    agg = pl._aggregate_eol([{**_eol(0), "queryType": "endOfLifeFindings", "_sourceSubscription": SUB}])
    risk, written = pl._store_findings_with_memory(sid, "p1", [agg], scope_subs=[SUB])
    db.session.commit()
    row = Finding.query.filter_by(snapshot_id=sid).one()
    assert written == 1 and risk == 0 and row.exception_active is True
    assert row.finding_data["exception"] == {"active": True, "reason": "accepted risk"}
    assert row.finding_data["id"] == "EOLM-001" and row.finding_data["_eolRows"][0]["resources"] == ["vm-0"]


def test_excluded_eol_nodes_mark_the_aggregate_memory_as_seen(app, monkeypatch):
    # when rules drop every EOL node the aggregate does not exist; its memory entry must not be reported as "unmatched"
    for model in (Finding, ReportSnapshot, Product):
        model.query.delete()
    db.session.commit()
    _product()
    _mem(TITLE, "excepted", reason="r")
    db.session.commit()
    sid = _snap()
    probe = {"title": "ignored", "rule_key": None, "subs": [SUB], "vuln": False, "eol": True}
    unmatched: list = []
    pl._store_findings_with_memory(sid, "p1", [], scope_subs=[SUB], unmatched_out=unmatched, rule_excluded=[probe])
    assert unmatched == []
    unmatched2: list = []
    pl._store_findings_with_memory(sid, "p1", [], scope_subs=[SUB], unmatched_out=unmatched2, rule_excluded=[])
    assert len(unmatched2) == 1                         # without the probe the entry IS unmatched (control)

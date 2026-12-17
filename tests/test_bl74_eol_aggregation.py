"""BL-74: the server scan folds every end-of-life / inventory node into ONE EOLM finding, like VULN.

The browser import already did (frontend/src/lib/wiz/build/eol.ts `aggregateEol`); the scan wrote one finding per technology.
The aggregate must read like the browser's (title, one "- <technology>, EOL date <d>." line each, Subscription line, Reference
last), keep the "N components" count honest when nodes of one technology were grouped, share the EOLM numbering with the
supply-chain findings, and take part in Product Memory like the aggregated VULN finding.
"""
from __future__ import annotations

from backend.database import db
from backend.models import ExcludeRule, Finding, Product, ReportSnapshot
from backend.routes import pipeline as pl
from tests.test_bl24_carry_forward import SUB, _mem, _product, _snap
from tests.test_bl37_pipeline_exclude_rules import _FakeWiz, _scan

TITLE = "רכיבים בסוף חיים (End of Life)"


def _eol(i, name=None, sev="HIGH", date="2024-04-30", asset=None):
    n = name or f"Ubuntu 18.0{i}"
    return {"id": f"e-{i}", "name": n, "detailedName": n, "severity": sev,
            "technology": {"endOfLifeDate": date} if date else {},
            "vulnerableAsset": {"name": asset or f"vm-{i}", "type": "VIRTUAL_MACHINE", "subscriptionName": SUB}}


def _inv(i):
    return {"id": f"i-{i}", "name": f"Inv {i}", "severity": "MEDIUM", "rule": {"id": f"r-{i}", "name": f"Unsupported runtime {i}"},
            "resource": {"name": f"fn-{i}", "cloudAccount": {"name": SUB}}}


def _ssc(i):
    return {"id": f"s-{i}", "packageName": f"pkg{i}", "packageVersion": "1.0", "severity": "HIGH",
            "resource": {"name": f"r-{i}", "cloudAccount": {"name": SUB}}}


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


def test_many_technologies_become_one_finding(app, monkeypatch):
    rows = _rows(app, monkeypatch, {"endOfLifeFindings": [_eol(0), _eol(1, sev="CRITICAL"), _eol(2, date="")]})
    f = _only(rows)
    assert f["category"] == "EOLM" and f["title"] == TITLE and f["severity"] == "critical"
    assert f["technical"][:3] == ["- Ubuntu 18.00, EOL date 2024-04-30.", "- Ubuntu 18.01, EOL date 2024-04-30.", "- Ubuntu 18.02."]
    assert f["technical"][-1] == f"Subscription: {SUB}"
    assert f["description"] == "זוהו 3 רכיבים שהגיעו לסוף תמיכה (EOL)"
    assert f["owner"] == SUB and f["_sourceSubscription"] == SUB and f["_pipelineScan"] is True
    assert f["priority"] and f["exception"] == {"active": False, "reason": ""}
    assert "_eolAggregate" not in f and "_subscriptions" not in f and "_nodeCount" not in f


def test_inventory_findings_join_the_same_finding(app, monkeypatch):
    rows = _rows(app, monkeypatch, {"endOfLifeFindings": [_eol(0)], "inventoryFindings": [_inv(1), _inv(2)]})
    f = rows[0]
    assert len(rows) == 1 and f["description"].startswith("זוהו 3 ")
    assert "- Unsupported runtime 1 (fn-1)." in f["technical"] and "- Unsupported runtime 2 (fn-2)." in f["technical"]
    assert f["severity"] == "high"                      # EOL is HIGH, inventory is MEDIUM


def test_one_technology_on_many_assets_is_counted_per_node_but_listed_once(app, monkeypatch):
    nodes = [_eol(i, name="Debian 9", asset=f"vm-{i}") for i in range(4)]
    f = _rows(app, monkeypatch, {"endOfLifeFindings": nodes})[0]
    assert f["description"] == "זוהו 4 רכיבים שהגיעו לסוף תמיכה (EOL)"
    assert [l for l in f["technical"] if l.startswith("- ")] == ["- Debian 9, EOL date 2024-04-30."]


def test_default_severity_is_medium_and_never_lower(app, monkeypatch):
    f = _rows(app, monkeypatch, {"endOfLifeFindings": [_eol(0, sev="LOW")]})[0]
    assert f["severity"] == "medium"                    # the browser aggregate starts at medium


def test_supply_chain_packages_join_the_same_finding(app, monkeypatch):
    rows = _rows(app, monkeypatch, {"endOfLifeFindings": [_eol(0)], "softwareSupplyChainFindings": [_ssc(1), _ssc(2), _ssc(2)]})
    f = _only(rows)
    assert f["technical"][:3] == ["- Ubuntu 18.00, EOL date 2024-04-30.", "- pkg1 1.0.", "- pkg2 1.0."]
    assert f["description"] == "זוהו 4 רכיבים שהגיעו לסוף תמיכה (EOL)"       # 1 EOL + 3 package nodes (two of them the same package)


def test_only_packages_means_no_wiz_link(app, monkeypatch):
    f = _only(_rows(app, monkeypatch, {"softwareSupplyChainFindings": [_ssc(1)]}))
    assert f["technical"] == ["- pkg1 1.0.", f"Subscription: {SUB}"] and not any(l.startswith("Reference:") for l in f["technical"])


def test_a_long_list_is_cut_and_the_wiz_link_carries_the_rest(app, monkeypatch):
    monkeypatch.setattr(_FakeWiz, "resolve_subscription", lambda self, name: {"ids": ["id1"], "externalIds": ["acct-1"], "names": [name]})
    f = _only(_rows(app, monkeypatch, {"endOfLifeFindings": [_eol(i, name=f"Tech {i:02d}") for i in range(29)]}))
    t = f["technical"]
    assert t[:20] == [f"- Tech {i:02d}, EOL date 2024-04-30." for i in range(20)]
    assert t[20] == "- ועוד 9 רכיבים (הרשימה המלאה בקישור Reference)."
    assert t[21] == f"Subscription: {SUB}" and t[22].startswith("Reference: https://app.wiz.io/findings/end-of-life-findings")
    assert len(f["_eolLines"]) == 29 and f["description"] == "זוהו 29 רכיבים שהגיעו לסוף תמיכה (EOL)"


def test_exactly_twenty_lines_are_not_cut(app, monkeypatch):
    f = _only(_rows(app, monkeypatch, {"endOfLifeFindings": [_eol(i, name=f"Tech {i:02d}") for i in range(20)]}))
    assert len([l for l in f["technical"] if l.startswith("- ")]) == 20 and "_eolLines" not in f


def test_a_cut_list_without_any_link_does_not_mention_one(app, monkeypatch):
    f = _only(_rows(app, monkeypatch, {"softwareSupplyChainFindings": [_ssc(i) for i in range(22)]}))
    assert f["technical"][20] == "- ועוד 2 רכיבים."


def test_no_eol_nodes_no_eol_finding(app, monkeypatch):
    rows = _rows(app, monkeypatch, {"endOfLifeFindings": []})
    assert rows == []


def test_rules_that_exclude_every_eol_node_leave_no_aggregate(app, monkeypatch):
    db.session.add(ExcludeRule(field="title", operator="contains", pattern="ubuntu", active=True))
    db.session.commit()
    rows = _rows(app, monkeypatch, {"endOfLifeFindings": [_eol(0), _eol(1)]})
    assert rows == []


def test_exclude_rule_drops_only_the_matching_components(app, monkeypatch):
    db.session.add(ExcludeRule(field="title", operator="contains", pattern="18.01", active=True))
    db.session.commit()
    f = _rows(app, monkeypatch, {"endOfLifeFindings": [_eol(0), _eol(1), _eol(2)]})[0]
    lines = [l for l in f["technical"] if l.startswith("- ")]
    assert lines == ["- Ubuntu 18.00, EOL date 2024-04-30.", "- Ubuntu 18.02, EOL date 2024-04-30."]
    assert f["description"].startswith("זוהו 2 ")


def test_two_subscriptions_are_listed_and_remembered_for_each():
    # the same technology found in two subscriptions collapses into one node carrying both names
    a = {**_eol(0), "queryType": "endOfLifeFindings", "_sourceSubscription": SUB, "_subscriptions": [SUB, "other-sub"]}
    agg = pl._aggregate_eol([a])
    assert agg["_sourceSubscription"] == f"{SUB}, other-sub" and agg["_subscriptions"] == [SUB, "other-sub"]
    assert agg["_sourceSubscriptions"] == [SUB, "other-sub"] and agg["owner"] == SUB


def test_product_memory_applies_to_the_aggregate_by_title_and_subscription(app, monkeypatch):
    # a permanent exception remembered for the aggregate comes back on the next scan, like the VULN aggregate
    for model in (Finding, ReportSnapshot, Product):
        model.query.delete()
    db.session.commit()
    _product()
    _mem(TITLE, "excepted", reason="accepted risk")
    db.session.commit()
    sid = _snap()
    agg = pl._aggregate_eol([{**_eol(0), "queryType": "endOfLifeFindings", "_sourceSubscription": SUB, "_subscriptions": [SUB]}])
    risk, written = pl._store_findings_with_memory(sid, "p1", [agg], scope_subs=[SUB])
    db.session.commit()
    row = Finding.query.filter_by(snapshot_id=sid).one()
    assert written == 1 and risk == 0 and row.exception_active is True
    assert row.finding_data["exception"] == {"active": True, "reason": "accepted risk"}
    assert row.finding_data["id"] == "EOLM-001"


def test_excluded_eol_nodes_mark_the_aggregate_memory_as_seen(app, monkeypatch):
    # when rules drop every EOL node the aggregate does not exist; its memory entry must not be reported as "unmatched"
    for model in (Finding, ReportSnapshot, Product):
        model.query.delete()
    db.session.commit()
    _product()
    entry = _mem(TITLE, "excepted", reason="r")
    db.session.commit()
    sid = _snap()
    probe = {"title": "ignored", "rule_key": None, "subs": [SUB], "vuln": False, "eol": True}
    unmatched: list = []
    pl._store_findings_with_memory(sid, "p1", [], scope_subs=[SUB], unmatched_out=unmatched, rule_excluded=[probe])
    assert unmatched == []
    unmatched2: list = []
    pl._store_findings_with_memory(sid, "p1", [], scope_subs=[SUB], unmatched_out=unmatched2, rule_excluded=[])
    assert len(unmatched2) == 1                         # without the probe the entry IS unmatched (control)

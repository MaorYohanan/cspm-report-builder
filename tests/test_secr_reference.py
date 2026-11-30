"""Aggregated SECR finding: the Wiz "Reference:" line (round 4 addendum), run through Node.

buildWizReference('secretInstances', ...) in static/js/src/wiz-reference.js, the re-import merge
mergeSecretReference() in static/js/src/resource-cap.js, and the SECR smart templates keeping the line.
The import paths (single query + bulk) are covered in tests/test_smart_templates_v4_secr_ref_browser.py.
"""
from __future__ import annotations

import json
import shutil
import subprocess
import urllib.parse
import uuid
from pathlib import Path

import pytest

SRC = Path(__file__).resolve().parent.parent / "static" / "js" / "src"
pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")

ACCOUNT = "dgt-gcp-ssrv-t-flow"
ID1, ID2 = "6d5112de-0caa-55fb-9561-5cdce468703d", "1c0109e3-3eb8-5ce8-985b-d83e45715893"     # from the user's real link
BASE = "https://app.wiz.io/findings/secret-findings?filters="

# The user's real link, with the two ids above (the real one has 20), exactly as the portal wrote it
USER_LINK = (BASE + "%7B%22severity%22%3A%7B%22notEquals%22%3A%5B%22INFORMATIONAL%22%5D%7D%2C%22status%22%3A%7B%22equals%22"
             "%3A%5B%22OPEN%22%5D%7D%2C%22resourceId%22%3A%7B%22equals%22%3A%5B%226d5112de-0caa-55fb-9561-5cdce468703d%22"
             "%2C%221c0109e3-3eb8-5ce8-985b-d83e45715893%22%5D%7D%2C%22cloudAccount%22%3A%7B%22equals%22%3A%5B%22dgt-gcp-ssrv-t-flow"
             "%22%5D%7D%2C%22name%22%3A%7B%22equals%22%3A%5B%22private+key%22%5D%7D%7D")


def _node(expr: str, data=None):
    script = (f"import * as ref from {json.dumps((SRC / 'wiz-reference.js').as_uri())};"
              f"import * as cap from {json.dumps((SRC / 'resource-cap.js').as_uri())};"
              f"import * as ap from {json.dumps((SRC / 'apply-templates.js').as_uri())};"
              f"const d = {json.dumps(data)}; console.log(JSON.stringify({expr}));")
    out = subprocess.run(["node", "--input-type=module", "-e", script], capture_output=True, text=True,
                         check=True, timeout=30, encoding="utf-8")
    return json.loads(out.stdout)


def _ids(n):
    return [str(uuid.uuid5(uuid.NAMESPACE_DNS, f"r{i}")) for i in range(n)]


def _node_item(i, rid="auto", name="Private Key", sub="Flow"):
    rid = _ids(i + 1)[i] if rid == "auto" else rid
    res = {"name": f"vm-{i}", "cloudAccount": {"name": sub}}
    if rid:
        res["id"] = rid
    return {"id": f"s-{i}", "name": name, "path": f"/p{i}", "resource": res}


def _build(items, ctx=None):
    ctx = {"subscriptionExternalId": ACCOUNT} if ctx is None else ctx
    return _node("ref.buildWizReference('secretInstances', d.items, d.ctx)", {"items": items, "ctx": ctx})


def _decode(url):
    """filters= value -> the JSON text as the portal reads it ('+' is a space), plus the parsed dict (key order kept)."""
    raw = urllib.parse.unquote(url.split("filters=")[1].replace("+", " "))
    return raw, json.loads(raw)


# ── builder ──────────────────────────────────────────────────────────────────

def test_url_is_byte_identical_to_the_users_portal_link():
    # The user's first sample carries the name "private key": the builder writes the name EXACTLY as given (case preserved)
    items = [_node_item(0, ID1, "private key"), _node_item(1, ID2, "private key")]
    assert _build(items) == USER_LINK


def test_decoded_filters_equal_the_users_structure_in_the_same_key_order():
    url = _build([_node_item(0, ID1, "private key"), _node_item(1, ID2, "private key")])
    raw, parsed = _decode(url)
    want = {"severity": {"notEquals": ["INFORMATIONAL"]}, "status": {"equals": ["OPEN"]},
            "resourceId": {"equals": [ID1, ID2]}, "cloudAccount": {"equals": [ACCOUNT]},
            "name": {"equals": ["private key"]}}
    assert parsed == want
    assert raw == json.dumps(want, separators=(",", ":"))                 # key order and compact form
    assert "%20" not in url and "+" in url                                # the space of the name is written as '+'


def test_name_is_the_titles_string_in_its_original_case_and_rule_name_is_the_fallback():
    item = {"id": "s", "rule": {"name": "GCP Service Account Key (ServiceAccount=a@b.iam)"}, "resource": {"id": ID1}}
    assert _decode(_build([item]))[1]["name"] == {"equals": ["GCP Service Account Key (ServiceAccount=a@b.iam)"]}
    both = dict(item, name="Private Key")                                 # item.name wins over rule.name (same as the title)
    assert _decode(_build([both]))[1]["name"] == {"equals": ["Private Key"]}


FULL_TITLE_LINK = (BASE + "%7B%22severity%22%3A%7B%22notEquals%22%3A%5B%22INFORMATIONAL%22%5D%7D%2C%22status%22%3A%7B%22equals%22"
                   "%3A%5B%22OPEN%22%5D%7D%2C%22cloudAccount%22%3A%7B%22equals%22%3A%5B%22dgt-gcp-ssrv-t-flow%22%5D%7D%2C%22name"
                   "%22%3A%7B%22equals%22%3A%5B%22Private+Key+in+Scripts+and+Code%22%5D%7D%7D")


def test_the_full_finding_title_keeps_its_original_case_with_plus_for_spaces():
    # Working portal links carry the FULL finding title in its ORIGINAL case, e.g. name equals ["Private Key in Scripts and Code"]
    items = [_node_item(0, None, "Private Key in Scripts and Code"), _node_item(1, None, "Private Key in Scripts and Code")]
    url = _build(items)
    assert url == FULL_TITLE_LINK                                         # (no resourceId: the user's second link has none)
    assert _decode(url)[1]["name"] == {"equals": ["Private Key in Scripts and Code"]}
    assert "Private+Key+in+Scripts+and+Code" in url and "%20" not in url


def test_resource_ids_are_deduplicated_and_cap_is_40():
    def keys(n, repeat=1):
        items = [_node_item(i % n) for i in range(n * repeat)]
        return _decode(_build(items))[1]
    p40 = keys(40)
    assert p40["resourceId"] == {"equals": _ids(40)}                      # 40 distinct ids keep the filter
    assert list(p40) == ["severity", "status", "resourceId", "cloudAccount", "name"]
    p41 = keys(41)
    assert "resourceId" not in p41                                        # 41 drop it, the rest stays
    assert list(p41) == ["severity", "status", "cloudAccount", "name"]
    assert p41["cloudAccount"] == {"equals": [ACCOUNT]} and p41["name"] == {"equals": ["Private Key"]}
    dup = keys(3, repeat=20)                                              # 60 items, 3 distinct resources
    assert dup["resourceId"] == {"equals": _ids(3)}


def test_a_node_without_resource_id_leaves_the_filter_out_instead_of_narrowing_the_link():
    items = [_node_item(0), _node_item(1, rid=None)]
    parsed = _decode(_build(items))[1]
    assert "resourceId" not in parsed and parsed["name"] == {"equals": ["Private Key"]}
    assert "resourceId" not in _decode(_build([_node_item(0, rid=None)]))[1]       # a node without a resource id


def test_several_accounts_are_all_listed():
    parsed = _decode(_build([_node_item(0)], {"subscriptionExternalIds": ["a1", "b2", "a1"]}))[1]
    assert parsed["cloudAccount"] == {"equals": ["a1", "b2"]}


def test_missing_account_or_name_or_items_gives_no_link():
    assert _build([_node_item(0)], {}) is None                                         # no cloud account id
    assert _build([_node_item(0, name="")], ) is None                                  # no name (nor rule name)
    assert _build([{"id": "s1", "type": "AWS_KEY", "resource": {"id": ID1}}]) is None  # only a type: not a Wiz name
    assert _build([]) is None and _build([{}]) is None
    assert _node("ref.buildWizReference('secretInstances', [], {})") is None
    assert _node("ref.buildWizReference('secretInstances', undefined, undefined)") is None


def test_the_fallback_title_is_not_a_wiz_name():
    # importSecretFinding titles a nameless node 'Secret Finding <id>': that string must never reach the URL
    item = {"id": "abc", "resource": {"id": ID1}}
    assert _build([item]) is None
    assert _node("ref.buildWizReference('secretInstances', d.items, {subscriptionExternalId: 'x', title: 'Secret Finding abc'})",
                 {"items": [item]}) is None


def test_accounts_come_from_the_items_when_the_context_has_none():
    items = [dict(_node_item(0), resource={"id": ID1, "name": "vm-0", "cloudAccount": {"name": "Flow", "externalId": "ext-A"}}),
             dict(_node_item(1), resource={"id": ID2, "name": "vm-1", "cloudAccount": {"name": "Flow", "externalId": "ext-A"}}),
             dict(_node_item(2), resource={"id": "r3", "name": "vm-2", "cloudAccount": {"name": "Other", "externalId": "ext-B"}}),
             dict(_node_item(3), resource={"id": "r4", "name": "vm-3", "cloudAccount": None})]          # nullable: tolerated
    assert _decode(_build(items, {}))[1]["cloudAccount"] == {"equals": ["ext-A", "ext-B"]}               # de-duplicated, item order
    assert _decode(_build(items, {"subscriptionExternalId": "ctx"}))[1]["cloudAccount"] == {"equals": ["ctx"]}   # a caller's ids win
    assert _build([dict(_node_item(0), resource={"id": ID1, "cloudAccount": None})], {}) is None            # nothing invented
    assert _node("ref.itemAccounts('secretInstances', d)", items) == [
        {"id": "ext-A", "name": "Flow"}, {"id": "ext-B", "name": "Other"}]


def test_other_query_types_are_untouched():
    assert _node("ref.buildWizReference('endOfLifeFindings', [], {subscriptionExternalId: '1'})").startswith(
        "https://app.wiz.io/findings/end-of-life-findings?filters=")


# ── re-import merge ──────────────────────────────────────────────────────────

def _finding(items, extra=None):
    technical = ["Cloud: GCP", "Resource: vm-0, vm-1", "Type: compute#instance", "Affected Paths (2): /p0, /p1"] + (extra or [])
    return {"category": "SECR", "title": "Private Key", "technical": technical + ["Reference: " + _build(items)]}


def _merge(f, new_items, extra_accounts=None):
    return _node("(cap.mergeSecretReference(d.f, d.items, d.acc), d.f)", {"f": f, "items": new_items, "acc": extra_accounts or []})


def _wiz_lines(f):
    return [l for l in f["technical"] if l.startswith("Reference: https://app.wiz.io/")]


def test_merge_extends_the_resource_ids_keeps_the_line_last_and_is_idempotent():
    base = [_node_item(0), _node_item(1)]
    f = _finding(base, extra=["Reference: https://example.com/advisory"])       # advisory line, then the Wiz line last
    before = len(f["technical"])
    new = [_node_item(1), _node_item(2)]                                      # one known resource again, one new
    out = _merge(f, new)
    assert len(out["technical"]) == before                                    # replaced in place, not duplicated
    assert out["technical"][-1].startswith("Reference: " + BASE)              # still last
    assert "Reference: https://example.com/advisory" in out["technical"]      # other Reference lines kept
    assert _decode(out["technical"][-1])[1]["resourceId"] == {"equals": _ids(3)}
    assert out["technical"][:4] == f["technical"][:4]                         # nothing else touched
    again = _merge(out, new)                                                  # same nodes re-imported: same URL
    assert again["technical"] == out["technical"]


def test_merge_beyond_the_cap_drops_the_filter_and_it_stays_dropped():
    f = _finding([_node_item(i) for i in range(40)])
    out = _merge(f, [_node_item(40)])
    assert "resourceId" not in _decode(out["technical"][-1])[1]
    again = _merge(out, [_node_item(3)])                                      # a link without ids is never narrowed later
    assert "resourceId" not in _decode(again["technical"][-1])[1]
    assert len(_wiz_lines(again)) == 1


def test_merge_with_an_item_without_id_drops_the_filter_and_adds_accounts():
    f = _finding([_node_item(0), _node_item(1)])
    out = _merge(f, [_node_item(2, rid=None)], ["other-acct"])
    parsed = _decode(out["technical"][-1])[1]
    assert "resourceId" not in parsed and parsed["cloudAccount"] == {"equals": [ACCOUNT, "other-acct"]}
    assert parsed["name"] == {"equals": ["Private Key"]}


def test_merge_does_nothing_without_a_wiz_secret_line():
    plain = {"technical": ["Resource: a", "Path: /x"]}
    assert _merge(plain, [_node_item(2)])["technical"] == ["Resource: a", "Path: /x"]
    other = {"technical": ["Resource: a", "Reference: https://app.wiz.io/findings/vulnerability-findings?filters=%7B%7D",
                           "Reference: https://example.com/secret-findings?filters=%7B%7D"]}
    assert _merge(other, [_node_item(2)]) == other                            # other shapes / hosts are never rewritten
    broken = {"technical": ["Reference: " + BASE + "%7Bnot-json"]}
    assert _merge(broken, [_node_item(2)]) == broken


def test_merge_keeps_the_wiz_line_last_when_a_path_line_is_appended_after_it():
    f = _finding([_node_item(0), _node_item(1)])
    f["technical"] = [l for l in f["technical"] if not l.startswith("Affected Paths")]
    f["technical"].append("Path: /late")                                      # what writeSecrPaths does without a Path line
    out = _merge(f, [_node_item(2)])
    assert out["technical"][-1].startswith("Reference: " + BASE) and out["technical"].count("Path: /late") == 1


# ── applying the SECR smart templates ────────────────────────────────────────

def test_applying_the_secr_templates_keeps_every_technical_line_and_the_reference_last():
    items = [_node_item(0), _node_item(1)]
    cases = {
        "private-key": ("Private Key", "PRIVATE_KEY"),
        "gcp-key": ("GCP Service Account Key (ServiceAccount=a@p.iam.gserviceaccount.com) in Scripts and Code", "CLOUD_KEY"),
        "api-token": ("OpenAI Project-based API Key in Dedicated Secret Files", "SAAS_API_KEY"),
    }
    for name, (title, stype) in cases.items():
        f = {"id": "SECR-001", "category": "SECR", "title": title, "description": "old", "impact": "old", "recs": ["old"],
             "technical": ["Cloud: GCP", "Resource: vm-0, vm-1", "Type: compute#instance", "Region: me-west1",
                           "Secret Type: " + stype, "Affected Paths (2): /p0, /p1", "Reference: " + _build(items)]}
        out = _node("(() => { const f = d; const plan = ap.planTemplates([f]); ap.applyPlan(plan); return {n: plan.length, f}; })()", f)
        assert out["n"] == 1, name                                                  # a template applied
        assert out["f"]["description"] != "old", name
        assert out["f"]["technical"] == f["technical"], name                        # no line dropped / reordered
        assert out["f"]["technical"][-1].startswith("Reference: " + BASE), name
        for field in ("description", "impact", "recs"):                             # no URL in the texts
            assert "app.wiz.io" not in json.dumps(out["f"][field], ensure_ascii=False), (name, field)

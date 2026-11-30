"""Smart templates v4, round 5: the Wiz "Reference" URLs of the server scan are byte-identical to the browser's.

The browser builds them with static/js/src/wiz-reference.js (buildWizReference, itemAccounts) and resource-cap.js
(formatResourceValue, moveReferenceToEnd); the pipeline scan uses the Python twin backend/services/wiz_reference.py.
Both run here on the SAME fixtures (the real JS in Node, no copy of it), so a change to one side that is not mirrored
in the other fails this file.

Covers VULN, EOLM and SECR (consolidated and single), name case, the 40 / 41 resource-id cap, missing id / account /
name -> None, URL encoding (space as '%20' in the JSON links and '+' in the secret link, parentheses, quotes, '~', '+',
'&', non-ASCII, JS-only trim characters), several accounts, and accounts taken from the items.
"""
from __future__ import annotations

import json
import shutil
import subprocess
import tempfile
import urllib.parse
import uuid
from pathlib import Path

import pytest

from backend.services import wiz_reference as wr

SRC = Path(__file__).resolve().parent.parent / "static" / "js" / "src"
needs_node = pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")

ACCT = "dgt-gcp-ssrv-t-flow"
WEIRD_ACCT = "My Acct (prod) it's ~1 * ! é 日本"           # encodeURIComponent keeps ( ) ' ~ * ! and encodes the rest


def _ids(n):
    return [str(uuid.uuid5(uuid.NAMESPACE_DNS, f"r{i}")) for i in range(n)]


def _secr(i, name="Private Key in Scripts and Code", rid="auto", acct="Flow", ext=None):
    res = {"name": f"vm-{i}"}
    if rid == "auto":
        res["id"] = _ids(i + 1)[i]
    elif rid:
        res["id"] = rid
    if acct is not None or ext:
        res["cloudAccount"] = {"name": acct, **({"externalId": ext} if ext else {})}
    node = {"id": f"s-{i}", "path": f"/p{i}", "resource": res}
    if name is not None:
        node["name"] = name
    return node


def _vuln(i, sub="Flow", ext=None):
    asset = {"name": f"img-{i}", "type": "CONTAINER_IMAGE", "subscriptionName": sub}
    if ext:
        asset["subscriptionExternalId"] = ext
    return {"id": f"v-{i}", "name": f"CVE-2026-{1000 + i}", "vulnerableAsset": asset}


def _eol(i, sub="Flow", ext=None, via_resource=False):
    if via_resource:
        return {"id": f"e-{i}", "detailedName": f"Ubuntu 18.0{i}", "resource": {"name": f"vm-{i}", "cloudAccount": {"name": sub, "externalId": ext}}}
    return {"id": f"e-{i}", "detailedName": f"Ubuntu 18.0{i}", "vulnerableAsset": {"name": f"vm-{i}", "subscriptionName": sub,
                                                                                  **({"subscriptionExternalId": ext} if ext else {})}}


def _ctx(*ids):
    return {"subscriptionExternalIds": list(ids)}


# (label, query type, items, ctx)
CASES = [
    # ── VULN ──
    ("vuln one account", "vulnerabilityFindings", [_vuln(0)], _ctx(ACCT)),
    ("vuln several accounts, repeated + trimmed", "vulnerabilityFindings", [_vuln(0)], {"subscriptionExternalIds": [" a1 ", "b2", "a1", ""], "subscriptionExternalId": "b2"}),
    ("vuln single ctx id", "vulnerabilityFindings", [_vuln(0)], {"subscriptionExternalId": ACCT}),
    ("vuln weird account chars", "vulnerabilityFindings", [_vuln(0)], _ctx(WEIRD_ACCT)),
    ("vuln accounts from the items", "vulnerabilityFindings", [_vuln(0, ext="ext-A"), _vuln(1, ext="ext-A"), _vuln(2, "Other", "ext-B"), _vuln(3)], {}),
    ("vuln ctx ids win over item ids", "vulnerabilityFindings", [_vuln(0, ext="ext-A")], _ctx("ctx-1")),
    ("vuln no account at all -> None", "vulnerabilityFindings", [_vuln(0), _vuln(1)], {}),
    ("vuln empty ctx list + no item ids -> None", "vulnerabilityFindings", [_vuln(0)], _ctx()),
    ("vuln no items, ctx id", "vulnerabilityFindings", [], _ctx(ACCT)),
    ("vuln None items, no ctx -> None", "vulnerabilityFindings", None, None),
    ("vuln item without asset, ctx id", "vulnerabilityFindings", [{"id": "x"}, None, {}], _ctx(ACCT)),
    ("vuln JS-only trim chars around ids", "vulnerabilityFindings", [_vuln(0)], _ctx("\ufeff" + ACCT + "\u00a0", "\x1cweird\x1c", "\x85nel")),
    # ── EOL ──
    ("eol one account", "endOfLifeFindings", [], _ctx(ACCT)),
    ("eol weird account chars", "endOfLifeFindings", [_eol(0)], _ctx(WEIRD_ACCT, "b")),
    ("eol accounts from the asset", "endOfLifeFindings", [_eol(0, ext="ext-A"), _eol(1, "Other", "ext-B")], {}),
    ("eol accounts from resource.cloudAccount", "endOfLifeFindings", [_eol(0, ext="ext-R", via_resource=True)], {}),
    ("eol no account -> None", "endOfLifeFindings", [_eol(0)], {}),
    # ── SECR ──
    ("secr two resources", "secretInstances", [_secr(0), _secr(1)], _ctx(ACCT)),
    ("secr name lower case stays lower case", "secretInstances", [_secr(0, name="private key"), _secr(1, name="private key")], _ctx(ACCT)),
    ("secr name original case", "secretInstances", [_secr(0, name="Private Key"), _secr(1, name="Private Key")], _ctx(ACCT)),
    ("secr rule.name fallback", "secretInstances",
     [{"id": "s", "rule": {"name": "GCP Service Account Key (ServiceAccount=a@b.iam) in Scripts and Code"}, "resource": {"id": "r1"}}, _secr(1)], _ctx(ACCT)),
    ("secr name wins over rule.name", "secretInstances", [dict(_secr(0), rule={"name": "other"}), _secr(1)], _ctx(ACCT)),
    ("secr name chars: parens plus amp slash quote non-ascii", "secretInstances",
     [_secr(0, name="Key (A+B) & C/D \"q\" it's é 日本 ~ !"), _secr(1)], _ctx(ACCT)),
    ("secr name with tab and double space", "secretInstances", [_secr(0, name="a\tb  c"), _secr(1)], _ctx(ACCT)),
    ("secr trimmed name", "secretInstances", [_secr(0, name="  Private Key \ufeff\u00a0"), _secr(1)], _ctx(ACCT)),
    ("secr 40 distinct ids keep the filter", "secretInstances", [_secr(i) for i in range(40)], _ctx(ACCT)),
    ("secr 41 distinct ids drop the filter", "secretInstances", [_secr(i) for i in range(41)], _ctx(ACCT)),
    ("secr 60 items, 3 distinct ids", "secretInstances", [_secr(i % 3) for i in range(60)], _ctx(ACCT)),
    ("secr one item without resource id drops the filter", "secretInstances", [_secr(0), _secr(1, rid=None)], _ctx(ACCT)),
    ("secr single item", "secretInstances", [_secr(0)], _ctx(ACCT)),
    ("secr several accounts", "secretInstances", [_secr(0), _secr(1)], _ctx("a1", "b2", "a1")),
    ("secr weird account chars", "secretInstances", [_secr(0), _secr(1)], _ctx(WEIRD_ACCT)),
    ("secr accounts from the items", "secretInstances",
     [_secr(0, ext="ext-A"), _secr(1, ext="ext-A"), _secr(2, acct="Other", ext="ext-B"), _secr(3, acct=None)], {}),
    ("secr cloudAccount null on every item -> None", "secretInstances", [_secr(0, acct=None), _secr(1, acct=None)], {}),
    ("secr no account -> None", "secretInstances", [_secr(0), _secr(1)], {}),
    ("secr no name -> None", "secretInstances", [_secr(0, name=None), _secr(1, name=None)], _ctx(ACCT)),
    ("secr blank name -> None", "secretInstances", [_secr(0, name="  "), _secr(1, name="\ufeff\u2028")], _ctx(ACCT)),
    ("secr only a type, no name -> None", "secretInstances", [{"id": "s", "type": "AWS_KEY", "resource": {"id": "r1"}}], _ctx(ACCT)),
    ("secr no items -> None", "secretInstances", [], _ctx(ACCT)),
    # lone surrogates: well-formed JSON.stringify writes them as the six characters \udXXX; the backslash then becomes %5C
    ("secr name with a lone high surrogate", "secretInstances", [_secr(0, name="Key \ud800 x"), _secr(1)], _ctx(ACCT)),
    ("secr name with a lone low surrogate", "secretInstances", [_secr(0, name="Key \udc00 x"), _secr(1)], _ctx(ACCT)),
    ("secr name with a valid pair (emoji)", "secretInstances", [_secr(0, name="Key \U0001F600 x"), _secr(1)], _ctx(ACCT)),
    ("secr name with an adjacent high+low pair built from code units", "secretInstances", [_secr(0, name="Key \ud83d\ude00 x"), _secr(1)], _ctx(ACCT)),
    ("secr name mixed: pair, lone high, lone low, reversed pair, text", "secretInstances",
     [_secr(0, name="a\U0001F600b\ud800c\udc00d\ude00\ud83de"), _secr(1)], _ctx(ACCT)),
    ("secr account id with lone surrogates", "secretInstances", [_secr(0), _secr(1)], _ctx("acct\ud800", "\udfffacct")),
    ("secr account ids from the items with a lone surrogate", "secretInstances", [_secr(0, ext="ext\ud801"), _secr(1)], {}),
    ("vuln account id with a lone high surrogate", "vulnerabilityFindings", [_vuln(0)], _ctx("acct\ud800")),
    ("vuln account id with a lone low surrogate + emoji", "vulnerabilityFindings", [_vuln(0)], _ctx("\udc00\U0001F600")),
    ("vuln accounts from the items with a lone surrogate", "vulnerabilityFindings", [_vuln(0, ext="e\ud800"), _vuln(1, ext="\U0001F600")], {}),
    ("eol account id with a lone surrogate", "endOfLifeFindings", [], _ctx("a\udbff")),
    ("secr None items -> None", "secretInstances", None, _ctx(ACCT)),
]

_JS = """
import * as ref from {ref};
import * as cap from {cap};
const d = JSON.parse(process.argv[2] ? (await import('node:fs')).readFileSync(process.argv[2], 'utf8') : '{{}}');
const out = {{
  urls: d.cases.map(c => ref.buildWizReference(c.qt, c.items, c.ctx)),
  accounts: d.cases.map(c => ref.itemAccounts(c.qt, c.items)),
  formats: d.names.map(n => cap.formatResourceValue(n)),
  moves: d.lines.map(l => {{ const f = {{ technical: l.slice() }}; cap.moveReferenceToEnd(f); return f.technical; }}),
}};
console.log(JSON.stringify(out));
"""

NAMES = [[], ["a"], list("abcde"), list("abcdef"), [f"r{i}" for i in range(12)], ["é", "日本", "x y", "a,b", "n5", "n6", "n7"]]
LINES = [
    ["a", "Reference: https://x", "b"],
    ["reference: https://x", "b", "REFERENCE: https://y", "c"],
    ["a", "b"],
    [],
    ["Reference: 1", "Referenced thing", "Reference: 2"],
]


def _run_js():
    payload = {"cases": [{"qt": q, "items": i, "ctx": c} for _, q, i, c in CASES], "names": NAMES, "lines": LINES}
    with tempfile.TemporaryDirectory() as d:
        data = Path(d) / "data.json"
        data.write_text(json.dumps(payload), encoding="utf-8")
        script = Path(d) / "run.mjs"
        script.write_text(_JS.format(ref=json.dumps((SRC / "wiz-reference.js").as_uri()), cap=json.dumps((SRC / "resource-cap.js").as_uri())),
                          encoding="utf-8")
        r = subprocess.run(["node", str(script), str(data)], capture_output=True, text=True, check=True, timeout=60, encoding="utf-8")
    return json.loads(r.stdout)


@pytest.fixture(scope="module")
def js():
    if shutil.which("node") is None:
        pytest.skip("node not installed")
    return _run_js()


@needs_node
def test_urls_are_byte_identical_for_every_vector(js):
    py = [wr.build_wiz_reference(q, i, c) for _, q, i, c in CASES]
    for (label, *_), a, b in zip(CASES, js["urls"], py):
        assert a == b, label
    assert js["urls"] == py
    # the vectors really exercise both outcomes
    assert sum(1 for u in py if u) > 20 and sum(1 for u in py if u is None) > 10


@needs_node
def test_item_accounts_agree(js):
    py = [wr.item_accounts(q, i) for _, q, i, _c in CASES]
    for (label, *_), a, b in zip(CASES, js["accounts"], py):
        assert a == b, label


@needs_node
def test_resource_value_cap_and_reference_order_agree(js):
    assert js["formats"] == [wr.format_resource_value(n) for n in NAMES]
    assert js["moves"] == [wr.move_reference_to_end(l) for l in LINES]


# ── facts about the URLs themselves (so a drift in BOTH sides is caught too) ──

def _by_label(label):
    return next((q, i, c) for lab, q, i, c in CASES if lab == label)


def _filters(url):
    return json.loads(urllib.parse.unquote(url.split("filters=")[1].split("&")[0].replace("+", " ")))


def test_known_shapes():
    q, i, c = _by_label("vuln one account")
    assert wr.build_wiz_reference(q, i, c) == (
        "https://app.wiz.io/findings/vulnerability-findings?filters=%7B%22severity%22%3A%7B%22equals%22%3A%5B%22HIGH%22%2C%22CRITICAL%22%5D%7D"
        "%2C%22hasFix%22%3A%7B%22equals%22%3Atrue%7D%2C%22hasExploit%22%3A%7B%22equals%22%3Atrue%7D%2C%22cloudAccount%22%3A%7B%22equals%22"
        "%3A%5B%22dgt-gcp-ssrv-t-flow%22%5D%7D%2C%22validatedInRuntime%22%3A%7B%22equals%22%3Atrue%7D%7D&groupBy=%5B%22VULNERABLE_ASSET%22%5D")
    q, i, c = _by_label("eol one account")
    assert wr.build_wiz_reference(q, i, c) == (
        "https://app.wiz.io/findings/end-of-life-findings?filters=%7B%22cloudAccount%22%3A%7B%22equals%22%3A%5B%22dgt-gcp-ssrv-t-flow%22%5D%7D%7D"
        "&groupBy=%5B%22VULNERABLE_ASSET%22%5D")


def test_secret_link_keeps_the_original_case_uses_plus_and_caps_the_ids():
    q, i, c = _by_label("secr two resources")
    url = wr.build_wiz_reference(q, i, c)
    assert list(_filters(url)) == ["severity", "status", "resourceId", "cloudAccount", "name"]
    assert _filters(url)["name"] == {"equals": ["Private Key in Scripts and Code"]}
    assert "Private+Key+in+Scripts+and+Code" in url and "%20" not in url
    assert "private+key" not in url
    assert "resourceId" in _filters(wr.build_wiz_reference(*_by_label("secr 40 distinct ids keep the filter")))
    assert "resourceId" not in _filters(wr.build_wiz_reference(*_by_label("secr 41 distinct ids drop the filter")))
    assert _filters(wr.build_wiz_reference(*_by_label("secr 60 items, 3 distinct ids")))["resourceId"] == {"equals": _ids(3)}


def test_account_priority_items_then_the_scans_own_ids_by_name():
    items = [_vuln(0, "A", "ext-A"), _vuln(1, "A", "ext-A"), _vuln(2, "B")]
    by_name = {"A": ["scan-A"], "B": ["scan-B1", "scan-B2"], "C": ["scan-C"]}
    # A is covered by its items; B has no item id -> the scan's ids; C is not behind any item but is a contributing name
    assert wr.resolve_account_ids("vulnerabilityFindings", items, ["A", "B", "C"], by_name) == ["ext-A", "scan-B1", "scan-B2", "scan-C"]
    assert wr.resolve_account_ids("vulnerabilityFindings", items, ["A"], by_name) == ["ext-A"]            # item ids first, name map unused
    assert wr.resolve_account_ids("vulnerabilityFindings", [_vuln(0)], ["Unknown"], by_name) == []        # never invented
    assert wr.resolve_account_ids("vulnerabilityFindings", [_vuln(0)], ["A"], None) == []
    assert wr.resolve_account_ids("secretInstances", [_secr(0, acct="Flow", ext="e1")], ["Flow", "X"], {"X": ["x1"]}) == ["e1", "x1"]


def test_lone_surrogates_are_escaped_like_js_and_never_raise():
    """JS JSON.stringify writes a lone surrogate as backslash-udXXX (lower case); encodeURIComponent turns the backslash into %5C."""
    q, i, c = _by_label("secr name with a lone high surrogate")
    url = wr.build_wiz_reference(q, i, c)
    assert url and "%5Cud800" in url
    assert _filters(url)["name"] == {"equals": ["Key \ud800 x"]}
    assert "%5Cudc00" in wr.build_wiz_reference(*_by_label("secr name with a lone low surrogate"))
    emoji = wr.build_wiz_reference(*_by_label("secr name with a valid pair (emoji)"))
    assert "%F0%9F%98%80" in emoji and "%5Cud" not in emoji                    # a valid pair is the emoji, not escaped
    pair = wr.build_wiz_reference(*_by_label("secr name with an adjacent high+low pair built from code units"))
    assert pair == emoji                                                        # joined, exactly like JS
    mixed = wr.build_wiz_reference(*_by_label("secr name mixed: pair, lone high, lone low, reversed pair, text"))
    assert "%F0%9F%98%80b%5Cud800c%5Cudc00d%5Cude00%5Cud83de" in mixed

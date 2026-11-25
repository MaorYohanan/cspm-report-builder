"""Pod namespace in the technical details + the `title_namespace` exclude-rule field.

A Wiz pod finding carries its namespace only inside resource.providerId; the import writes it as a
`Namespace: <ns>` technical line (title and description untouched) and the exclude list can match
title + namespace like title + resource. Python (backend/services/exclude_matching.py) and JS
(static/js/src/pod-namespace.js + exclude_rules.js) twins run on the same vectors.

Covers: extraction (EKS, GKE, dashes, non-pod, mismatch, missing), the joined multi-namespace line and its
placement, the merge / consolidation helpers in Node (incl. the resource cap and the Reference line), the matcher
(Python and JS), the route validation (create / duplicate / edit / audit), the pipeline `_transform_finding` and a
mocked end-to-end scan, and the smart templates reading a multi-namespace line.
"""
from __future__ import annotations

import json
import shutil
import subprocess
import tempfile
from pathlib import Path

import pytest

from backend.database import db
from backend.models import AuditEvent, ExcludeRule
from backend.routes import pipeline as pl
from backend.services.exclude_matching import (
    PAIR_KEYS, ExcludeMatcher, item_namespace, namespace_tech_lines, pod_namespace, with_namespace_line,
)
from tests.test_bl37_pipeline_exclude_rules import _rule, _scan
from tests.test_bl24_carry_forward import SUB
from tests.test_exclude_rules import real_client  # noqa: F401  (fixture)

SRC = Path(__file__).resolve().parent.parent / "static" / "js" / "src"
needs_node = pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")

EKS = "arn:aws:eks:il-central-1:410859982456:cluster/govforms-preprod-eks-2/pod/{ns}/{pod}"
GKE = "https://container.googleapis.com/v1/projects/p/locations/me-west1/clusters/c/k8s/namespaces/{ns}/pods/x/pod/{ns}/{pod}"
TITLE = "Pod should not be created with sensitive host file system mount"


def pod(name, ns, template=EKS, **over):
    res = {"name": name, "type": "POD", "nativeType": "Pod", "region": "il-central-1",
           "providerId": template.format(ns=ns, pod=name), "subscription": {"name": SUB, "cloudProvider": "AWS"}}
    res.update(over)
    return res


def node(title, resource, nid="n"):
    return {"queryType": "configurationFindings", "id": nid, "severity": "HIGH", "rule": {"id": "r-" + title, "name": title},
            "resource": resource, "_sourceSubscription": SUB, "_subscriptions": [SUB]}


# (resource, expected namespace)
RESOURCE_VECTORS = [
    (pod("codemodule-1-965tg", "dynatrace"), "dynatrace"),                                       # EKS
    (pod("web-0", "kube-system", GKE), "kube-system"),                                           # GKE
    (pod("p", "my-app-2.prod_x"), "my-app-2.prod_x"),                                            # dashes, dot, underscore
    (pod("p", "wiz", type="pod", nativeType=""), "wiz"),                                         # type alone is enough (case-insensitive)
    (pod("p", "wiz", type="", nativeType="Pod"), "wiz"),                                         # nativeType alone is enough
    (pod("p", "wiz", type="DEPLOYMENT", nativeType="Deployment"), None),                         # not a pod
    ({"name": "ns1", "type": "NAMESPACE", "nativeType": "Namespace", "providerId": "arn:aws:eks:r:1:cluster/c/namespace/ns1"}, None),
    (pod("other", "dynatrace", providerId="arn:aws:eks:r:1:cluster/c/pod/dynatrace/different"), None),   # pod name mismatch
    (pod("p", "dynatrace", providerId="arn:aws:eks:r:1:cluster/c/pod/p"), None),                 # no namespace segment
    (pod("p", "dynatrace", providerId="arn:aws:eks:r:1:cluster/c/pod/dynatrace/p/extra"), None),  # trailing segment
    (pod("p", "dynatrace", providerId="arn:aws:eks:r:1:cluster/c/pod/dyna,trace/p"), None),      # comma can never enter the line
    (pod("p", "dynatrace", providerId="arn:aws:eks:r:1:cluster/c/pod/dyna trace/p"), None),      # whitespace neither
    (pod("p", "dynatrace", providerId=None), None),
    (pod("p", "dynatrace", providerId=""), None),
    ({"name": "", "type": "POD", "providerId": EKS.format(ns="dynatrace", pod="")}, None),       # no resource name
    ({}, None),
    (None, None),
    ("not-a-dict", None),
]


@pytest.mark.parametrize("resource,expected", RESOURCE_VECTORS)
def test_pod_namespace_python(resource, expected):
    assert pod_namespace(resource) == expected


# (node, queryType, expected). `issues`: kubernetesNamespaceName first, then the pod parse; a namespace entity is None.
NODE_VECTORS = [
    (node("t", pod("p", "dynatrace")), "configurationFindings", "dynatrace"),
    (node("t", pod("p", "dynatrace")), "vulnerabilityFindings", None),                          # other query types never get one
    ({"entitySnapshot": {"kubernetesNamespaceName": "wiz", "type": "DEPLOYMENT", "name": "d"}}, "issues", "wiz"),
    ({"entitySnapshot": {"kubernetesNamespaceName": "wiz", "type": "POD", "name": "p",
                         "providerId": EKS.format(ns="other", pod="p")}}, "issues", "wiz"),     # field wins over the parse
    ({"entitySnapshot": {"type": "POD", "name": "p", "providerId": EKS.format(ns="kube-system", pod="p")}}, "issues", "kube-system"),
    ({"entitySnapshot": {"kubernetesNamespaceName": None, "type": "POD", "name": "p",
                         "providerId": EKS.format(ns="wiz", pod="p")}}, "issues", "wiz"),       # null field falls back
    ({"entitySnapshot": {"kubernetesNamespaceName": "kube-system", "type": "NAMESPACE", "name": "kube-system"}}, "issues", None),
    ({"entitySnapshot": {"kubernetesNamespaceName": "a b", "type": "DEPLOYMENT", "name": "d"}}, "issues", None),   # unsafe value
    ({"entitySnapshot": {"name": "i-123", "type": "VIRTUAL_MACHINE"}}, "issues", None),         # tolerates missing fields
    ({"entitySnapshot": None}, "issues", None),
    ({}, "issues", None),
    (None, "configurationFindings", None),
]


@pytest.mark.parametrize("item,qt,expected", NODE_VECTORS)
def test_item_namespace_python(item, qt, expected):
    assert item_namespace(item, qt) == expected


# (technical lines, namespaces, expected technical lines)
LINE_VECTORS = [
    (["Cloud: AWS", "Resource: p", "Type: Pod", "Result: FAIL"], ["a"], ["Cloud: AWS", "Resource: p", "Type: Pod", "Namespace: a", "Result: FAIL"]),
    (["Resource: p", "Type: Pod"], ["a", "b", "a", "c", "b"], ["Resource: p", "Type: Pod", "Namespace: a, b, c"]),            # de-dup, order kept
    (["Resource: p", "Type: Pod", "Namespace: old"], ["x", "y"], ["Resource: p", "Type: Pod", "Namespace: x, y"]),           # replaced in place
    (["Resource: p", "Namespace: old", "Type: Pod"], ["x"], ["Resource: p", "Namespace: x", "Type: Pod"]),
    (["Entity: e", "Rule: r"], ["a"], ["Entity: e", "Namespace: a", "Rule: r"]),                                             # no Type: after the entity
    (["Rule: r", "Reference: https://x"], ["a"], ["Rule: r", "Namespace: a", "Reference: https://x"]),                       # Reference stays last
    (["Rule: r"], ["a"], ["Rule: r", "Namespace: a"]),
    ([], ["a"], ["Namespace: a"]),
    (["Resource: p", "Type: Pod"], [], ["Resource: p", "Type: Pod"]),                                                        # nothing known: unchanged
    (["Resource: p", "Type: Pod"], [None, "", None], ["Resource: p", "Type: Pod"]),
    (["Resource: p", "Type: Pod", "Namespace: keep"], [], ["Resource: p", "Type: Pod", "Namespace: keep"]),                  # never wipes
]


@pytest.mark.parametrize("technical,namespaces,expected", LINE_VECTORS)
def test_with_namespace_line_python(technical, namespaces, expected):
    original = list(technical)
    assert with_namespace_line(technical, namespaces) == expected
    assert technical == original                       # input is not mutated


def test_namespace_tech_lines_python():
    assert namespace_tech_lines(["a", "b", "a"]) == ["Namespace: a, b"]
    assert namespace_tech_lines([]) == [] and namespace_tech_lines(None) == []
    many = [f"ns-{i}" for i in range(12)]
    assert namespace_tech_lines(many) == ["Namespace: " + ", ".join(many)]             # NOT capped like the Resource line


# ── JS twin: same vectors through Node ─────────────────────────────────────────

def _node(script: str):
    with tempfile.TemporaryDirectory() as d:
        f = Path(d) / "run.mjs"
        f.write_text(script, encoding="utf-8")
        r = subprocess.run(["node", str(f)], capture_output=True, text=True, check=True, timeout=60, encoding="utf-8")
    return json.loads(r.stdout)


def _mod(name):
    return json.dumps((SRC / name).as_uri())


@needs_node
def test_js_and_python_agree_on_extraction_and_lines():
    script = (
        f"import {{ podNamespace, itemNamespace, withNamespaceLine, namespaceTechLines }} from {_mod('pod-namespace.js')};\n"
        f"const res = {json.dumps([r for r, _ in RESOURCE_VECTORS])};\n"
        f"const nodes = {json.dumps([[n, q] for n, q, _ in NODE_VECTORS])};\n"
        f"const lines = {json.dumps([[t, n] for t, n, _ in LINE_VECTORS])};\n"
        "console.log(JSON.stringify({\n"
        "  res: res.map(r => podNamespace(r)),\n"
        "  nodes: nodes.map(([n, q]) => itemNamespace(n, q)),\n"
        "  lines: lines.map(([t, n]) => withNamespaceLine(t, n)),\n"
        "  joined: [['a','b','a'], [], ['x'], Array.from({length: 12}, (_, i) => 'ns-' + i)].map(n => namespaceTechLines(n)),\n"
        "}));\n"
    )
    js = _node(script)
    assert js["res"] == [e for _, e in RESOURCE_VECTORS] == [pod_namespace(r) for r, _ in RESOURCE_VECTORS]
    assert js["nodes"] == [e for _, _, e in NODE_VECTORS] == [item_namespace(n, q) for n, q, _ in NODE_VECTORS]
    assert js["lines"] == [e for _, _, e in LINE_VECTORS]
    many = [f"ns-{i}" for i in range(12)]
    assert js["joined"] == [namespace_tech_lines(n) for n in (["a", "b", "a"], [], ["x"], many)]
    assert js["joined"][0] == ["Namespace: a, b"]


# ── JS-only: how the finding's Namespace line follows consolidation, merge and the resource cap ───────────────

SYNC_SCRIPT = f"""
import {{ syncNamespaceLine, findingNamespaces }} from {_mod('pod-namespace.js')};
import {{ capResourceLine, capResourceLines, moveReferenceToEnd, getFullResources, RESOURCE_CAP }} from {_mod('resource-cap.js')};
const EKS = (ns, p) => 'arn:aws:eks:r:1:cluster/c/pod/' + ns + '/' + p;
const item = (p, ns) => ({{ resource: {{ name: p, type: 'POD', nativeType: 'Pod', providerId: EKS(ns, p) }} }});
const items = (spec) => spec.map(([p, ns]) => item(p, ns));
const out = {{}};

// 1. new finding consolidated from 8 pods in 7 namespaces (two share one): the line is complete and NOT capped
let f = {{ technical: ['Resource: p1', 'Type: Pod', 'Namespace: ns1', 'Result: FAIL'] }};
const spec = [['p1','ns1'],['p2','ns2'],['p3','ns2'],['p4','ns3'],['p5','ns4'],['p6','ns5'],['p7','ns6'],['p8','ns7']];
f.technical[0] = 'Resource: ' + spec.map(s => s[0]).join(', ');
f._wizRef = 'https://app.wiz.io/x';
syncNamespaceLine(f, items(spec), 'configurationFindings', false);
capResourceLines([f]);
out.capped = {{ technical: f.technical, resources: getFullResources(f).length, cap: RESOURCE_CAP }};

// 2. merge new pods into a finding that has a Namespace line
let g = {{ technical: ['Resource: p1', 'Type: Pod', 'Namespace: ns1, ns2', 'Reference: https://r'] }};
syncNamespaceLine(g, items([['p9','ns2'],['p10','ns3'],['p11','ns1']]), 'configurationFindings', true, true);
out.merged = g.technical;

// 3. legacy finding (has resources, no Namespace line): never a partial list
let h = {{ technical: ['Resource: old-pod', 'Type: Pod'] }};
syncNamespaceLine(h, items([['p9','ns2']]), 'configurationFindings', true, true);
out.legacy = h.technical;

// 4. existing finding with no resources at all gets the new nodes' namespaces
let k = {{ technical: ['Rule: r'] }};
syncNamespaceLine(k, items([['p9','ns2']]), 'configurationFindings', true, false);
out.empty = k.technical;

// 5. nodes without a namespace (not pods, or a providerId that does not match) change nothing
let m = {{ technical: ['Resource: vm', 'Type: VM'] }};
syncNamespaceLine(m, [{{ resource: {{ name: 'vm', type: 'VM' }} }}, {{ resource: null }}], 'configurationFindings', false);
out.none = m.technical;

// 6. the resource cap rewrites only the resource line; the Namespace line survives it and Reference stays last
let c = {{ technical: ['Resource: a, b, c, d, e, f, g', 'Type: Pod', 'Namespace: n1, n2, n3, n4, n5, n6, n7', 'Reference: https://r'] }};
capResourceLine(c, ['a','b','c','d','e','f','g']);
out.afterCap = c.technical;
out.parsed = findingNamespaces(c);
console.log(JSON.stringify(out));
"""


@needs_node
def test_namespace_line_follows_consolidation_merge_and_resource_cap():
    out = _node(SYNC_SCRIPT)
    capped = out["capped"]
    assert capped["resources"] == 8 and capped["cap"] == 5
    assert capped["technical"] == [
        "Resource: p1, p2, p3, p4, p5 ועוד 3...",                                 # the Resource line IS capped
        "Type: Pod",
        "Namespace: ns1, ns2, ns3, ns4, ns5, ns6, ns7",                           # all 7 distinct namespaces, de-duplicated, in order
        "Result: FAIL",
        "Reference: https://app.wiz.io/x",                                        # Reference last
    ]
    assert out["merged"] == ["Resource: p1", "Type: Pod", "Namespace: ns1, ns2, ns3", "Reference: https://r"]
    assert out["legacy"] == ["Resource: old-pod", "Type: Pod"]
    assert out["empty"] == ["Rule: r", "Namespace: ns2"]
    assert out["none"] == ["Resource: vm", "Type: VM"]
    assert out["afterCap"] == ["Resource: a, b, c, d, e ועוד 2...", "Type: Pod",
                               "Namespace: n1, n2, n3, n4, n5, n6, n7", "Reference: https://r"]
    assert out["parsed"] == ["n1", "n2", "n3", "n4", "n5", "n6", "n7"]


# ── matcher: title + namespace (Python) ────────────────────────────────────────

def NS(op, title, ns, active=True, rid=1):
    return {"id": rid, "field": "title_namespace", "operator": op,
            "pattern": json.dumps({"title": title, "namespace": ns}), "active": active}


# (rule, title, namespace, expected) -- shared by the Python and Node runs
MATCH_VECTORS = [
    (NS("startsWith", "pod should not", "kube-system"), TITLE, "kube-system", True),
    (NS("startsWith", "pod should not", "kube-system"), TITLE, "kube-system-2", True),                    # startsWith on the namespace
    (NS("startsWith", "pod should not", "kube-system"), TITLE, "my-kube-system", False),
    (NS("startsWith", "pod should not", "kube-system"), TITLE, "dynatrace", False),                       # other namespace kept
    (NS("startsWith", "pod should not", "kube-system"), "Other finding title", "kube-system", False),      # other title, same namespace kept
    (NS("startsWith", "pod should not", "kube-system"), TITLE, None, False),                              # no namespace never matches
    (NS("startsWith", "pod should not", "kube-system"), TITLE, "", False),
    (NS("contains", "SENSITIVE HOST", "TRACE"), TITLE, "dynaTrace", True),                                 # case-insensitive both sides
    (NS("contains", "sensitive host", "trace"), TITLE, "wiz", False),
    (NS("regex", "^pod should", "^(kube-system|dynatrace|wiz)$"), TITLE, "Dynatrace", True),
    (NS("regex", "^pod should", "^(kube-system|dynatrace|wiz)$"), TITLE, "dynatrace-2", False),
    (NS("regex", "^pod should", "^kube-.*$"), TITLE, "kube-public", True),
    (NS("contains", "x", "y", active=False), "x", "y", False),                                             # inactive ignored
]


@pytest.mark.parametrize("rule,title,ns,expected", MATCH_VECTORS)
def test_title_namespace_matcher_python(rule, title, ns, expected):
    assert ExcludeMatcher([rule]).matches_values(title, "CSPM", [], "some-resource", ns) is expected


def test_resource_and_path_pair_rules_are_unchanged_by_the_new_argument():
    res = {"id": 1, "field": "title_resource", "operator": "contains", "active": True,
           "pattern": json.dumps({"title": "pod", "resource": "web"})}
    pth = {"id": 2, "field": "title_path", "operator": "contains", "active": True,
           "pattern": json.dumps({"title": "secret", "path": ".pem"})}
    m = ExcludeMatcher([res, pth])
    assert m.matches_values("Pod x", "C", [], "web-1", "kube-system")        # a namespace never blocks a resource rule
    assert not m.matches_values("Pod x", "C", [], None, "web")               # and is never used as the resource
    assert m.matches_values("Secret", "C", ["/a.pem"], None, None)
    assert not m.matches_values("Secret", "C", [], None, "x.pem")


def test_title_namespace_does_not_use_the_resource_name():
    m = ExcludeMatcher([NS("contains", "pod", "dynatrace")])
    assert not m.matches_values("Pod x", "CSPM", [], "dynatrace", None)       # resource called like the namespace: no match
    assert m.matches_values("Pod x", "CSPM", [], "other", "dynatrace")


def test_is_excluded_extracts_the_namespace_from_the_raw_node():
    m = ExcludeMatcher([NS("startsWith", "pod should not", "kube-system"), NS("contains", "pod should not", "dynatrace", rid=2)])
    assert m.is_excluded(node(TITLE, pod("agent-1", "kube-system")))
    assert m.is_excluded(node(TITLE, pod("agent-2", "dynatrace", GKE)))
    assert not m.is_excluded(node(TITLE, pod("web-1", "prod")))                              # other namespace kept
    assert not m.is_excluded(node("Another rule", pod("agent-1", "kube-system")))            # other title kept
    assert not m.is_excluded(node(TITLE, {"name": "vm-1", "type": "VM"}))                    # no namespace: never matches
    assert not m.is_excluded(node(TITLE, pod("agent-1", "kube-system", providerId="arn:aws:eks:r:1:cluster/c/pod/kube-system/OTHER")))
    issue = {"queryType": "issues", "sourceRules": [{"name": TITLE}],
             "entitySnapshot": {"name": "x", "type": "POD", "kubernetesNamespaceName": "kube-system"}}
    assert m.is_excluded(issue)


def test_old_callers_without_a_namespace_argument_keep_working():
    m = ExcludeMatcher([NS("contains", "a", "b")])
    assert m.matches_values("a", "CSPM") is False and m.matches_values("a", "CSPM", [], "b") is False


def test_pair_keys_cover_the_three_pair_fields_and_fit_the_column():
    assert PAIR_KEYS == {"title_resource": "resource", "title_path": "path", "title_namespace": "namespace"}
    assert len("title_namespace") <= ExcludeRule.__table__.c.field.type.length == 20


_TMP_DIRS: list = []


def _pure_exclude_rules(body: str) -> Path:
    """exclude_rules.js without its imports (it touches the DOM), plus a rules setter, in a temp dir."""
    d = tempfile.TemporaryDirectory()
    _TMP_DIRS.append(d)                      # cleaned up when the interpreter exits
    mod = Path(d.name) / "exclude_rules_pure.mjs"
    mod.write_text(body + "\nexport function __setRules(r) { _rules = r; }\n", encoding="utf-8")
    return mod


@needs_node
def test_js_matcher_agrees_with_python_on_every_vector():
    src = (SRC / "exclude_rules.js").read_text(encoding="utf-8")
    body = "\n".join(l for l in src.splitlines() if not l.startswith("import "))
    mod = _pure_exclude_rules(body)
    payload = [{"rule": r, "title": t, "ns": n} for r, t, n, _ in MATCH_VECTORS]
    script = (
        f"import * as m from {json.dumps(mod.as_uri())};"
        f"const d = {json.dumps(payload)};"
        "console.log(JSON.stringify(d.map(v => { m.__setRules([v.rule]);"
        " return [m.isExcludedByRules(v.title, 'CSPM', [], 'some-resource', v.ns), m.parseRulePair(v.rule)]; })));"
    )
    out = subprocess.run(["node", "--input-type=module", "-e", script], capture_output=True, text=True, check=True, timeout=30)
    js = json.loads(out.stdout)
    assert [r[0] for r in js] == [e for *_, e in MATCH_VECTORS]
    assert all(r[1] is not None and r[1]["second"] for r in js)         # parseRulePair understands the new field
    assert [r[0] for r in js] == [ExcludeMatcher([r]).matches_values(t, "CSPM", [], "some-resource", n)
                                  for r, t, n, _ in MATCH_VECTORS]


@needs_node
def test_js_title_resource_and_title_path_behave_exactly_as_before():
    src = (SRC / "exclude_rules.js").read_text(encoding="utf-8")
    body = "\n".join(l for l in src.splitlines() if not l.startswith("import "))
    mod = _pure_exclude_rules(body)
    pr = lambda f, k, a, b: {"field": f, "operator": "contains", "active": True, "pattern": json.dumps({"title": a, k: b})}  # noqa: E731
    cases = [
        (pr("title_resource", "resource", "pod", "web"), ["Pod x", "C", [], "web-1", "ns"], True),
        (pr("title_resource", "resource", "pod", "web"), ["Pod x", "C", [], None, "web"], False),
        (pr("title_resource", "resource", "pod", "web"), ["Pod x", "C", ["web"], "db", None], False),
        (pr("title_path", "path", "secret", ".pem"), ["Secret", "C", ["/a", "/b.PEM"], "x.pem", "x.pem"], True),
        (pr("title_path", "path", "secret", ".pem"), ["Secret", "C", [], "x.pem", "x.pem"], False),
        (pr("title_path", "path", "secret", ".pem"), ["Other", "C", ["/b.pem"], None, None], False),
    ]
    script = (
        f"import * as m from {json.dumps(mod.as_uri())};"
        f"const d = {json.dumps([[r, a] for r, a, _ in cases])};"
        "console.log(JSON.stringify(d.map(([r, a]) => { m.__setRules([r]); return m.isExcludedByRules(...a); })));"
    )
    out = subprocess.run(["node", "--input-type=module", "-e", script], capture_output=True, text=True, check=True, timeout=30)
    assert json.loads(out.stdout) == [e for *_, e in cases]


# ── routes: validation, duplicates, edit, audit ────────────────────────────────

def _pair(title="Pod should not", namespace="kube-system"):
    return json.dumps({"title": title, "namespace": namespace})


def _create(c, **kw):
    body = {"field": "title_namespace", "operator": "startsWith", "pattern": _pair()}
    body.update(kw)
    return c.post("/api/wizi/exclude-rules", json=body)


def test_create_title_namespace_rule_and_list_it(real_client):
    r = _create(real_client)
    assert r.status_code == 201, r.get_data(as_text=True)
    rule = r.get_json()["rule"]
    assert (rule["field"], rule["operator"], json.loads(rule["pattern"])) == (
        "title_namespace", "startsWith", {"title": "Pod should not", "namespace": "kube-system"})
    assert [x["field"] for x in real_client.get("/api/wizi/exclude-rules").get_json()["rules"]] == ["title_namespace"]


@pytest.mark.parametrize("pattern", [
    "plain text",
    json.dumps({"title": "a"}),
    json.dumps({"title": "a", "namespace": "  "}),
    json.dumps({"title": "", "namespace": "b"}),
    json.dumps({"title": "a", "resource": "b"}),                    # wrong second key
    json.dumps({"title": "a", "path": "b"}),
    json.dumps({"title": "a", "namespace": "b", "x": "c"}),
    json.dumps({"title": "a", "namespace": 5}),
    json.dumps(["a", "b"]),
])
def test_malformed_title_namespace_patterns_are_rejected(real_client, pattern):
    r = _create(real_client, pattern=pattern)
    assert r.status_code == 400 and "title_namespace" in r.get_json()["error"]
    assert real_client.get("/api/wizi/exclude-rules").get_json()["rules"] == []


def test_title_namespace_pattern_must_fit_the_column(real_client):
    assert _create(real_client, pattern=_pair("t" * 300, "n" * 300)).status_code == 400


def test_regex_safety_is_enforced_on_both_title_namespace_patterns(real_client):
    ok = _create(real_client, operator="regex", pattern=_pair("^pod .*not", "^(kube-system|wiz)$"))
    assert ok.status_code == 201, ok.get_data(as_text=True)
    assert _create(real_client, operator="regex", pattern=_pair("(a+)+$", "wiz")).status_code == 400          # unsafe title part
    assert _create(real_client, operator="regex", pattern=_pair("^pod", "(a+)+$")).status_code == 400          # unsafe namespace part
    assert _create(real_client, operator="regex", pattern=_pair("^pod", "([unclosed")).status_code == 400      # not a regex


def test_duplicate_title_namespace_rule_ignoring_case_and_other_pair_field_is_not_a_duplicate(real_client):
    first = _create(real_client)
    assert first.status_code == 201
    dup = _create(real_client, pattern=_pair("POD SHOULD NOT", "KUBE-SYSTEM"))
    assert dup.status_code == 409 and dup.get_json()["rule"]["id"] == first.get_json()["rule"]["id"]
    # the same JSON text under another field / operator is a different rule (and invalid for another second key)
    assert _create(real_client, operator="contains").status_code == 201
    assert _create(real_client, field="title_resource").status_code == 400
    assert _create(real_client, pattern=_pair("Pod should not", "dynatrace")).status_code == 201


def test_edit_a_rule_into_title_namespace_and_back(real_client):
    rid = real_client.post("/api/wizi/exclude-rules",
                           json={"field": "title", "operator": "contains", "pattern": "Old"}).get_json()["rule"]["id"]
    ok = real_client.put(f"/api/wizi/exclude-rules/{rid}", json={"field": "title_namespace", "operator": "regex", "pattern": _pair("^pod", "^wiz$")})
    assert ok.status_code == 200, ok.get_data(as_text=True)
    assert ok.get_json()["rule"]["field"] == "title_namespace"
    bad = real_client.put(f"/api/wizi/exclude-rules/{rid}", json={"pattern": json.dumps({"title": "a", "resource": "b"})})
    assert bad.status_code == 400
    assert json.loads(real_client.get("/api/wizi/exclude-rules").get_json()["rules"][0]["pattern"]) == {"title": "^pod", "namespace": "^wiz$"}
    other = _create(real_client, pattern=_pair("Other", "x")).get_json()["rule"]["id"]
    clash = real_client.put(f"/api/wizi/exclude-rules/{other}", json={"pattern": _pair("^pod", "^wiz$"), "operator": "regex"})
    assert clash.status_code == 409


def test_unknown_field_is_still_rejected_and_the_list_names_the_new_one(real_client):
    r = _create(real_client, field="title_namespaces")
    assert r.status_code == 400 and "title_namespace" in r.get_json()["error"]


def test_audit_event_records_the_new_field(real_client):
    rid = _create(real_client).get_json()["rule"]["id"]
    ev = AuditEvent.query.filter_by(action="exclude_rule.create").all()
    assert len(ev) == 1 and str(ev[0].entity_id) == str(rid)
    assert json.loads(ev[0].details)["after"]["field"] == "title_namespace"


# ── pipeline scan (server) ─────────────────────────────────────────────────────

def test_transform_finding_adds_the_namespace_line_and_leaves_title_and_description_alone():
    n = node(TITLE, pod("agent-1", "dynatrace"))
    f = pl._transform_finding(n, {})
    assert f["title"] == TITLE and f["description"] == TITLE
    assert f["technical"] == ["Cloud: AWS", f"Subscription: {SUB}", "Region: il-central-1", "Resource: agent-1", "Type: Pod",
                              "Namespace: dynatrace"]
    assert "dynatrace" not in f["title"] + f["description"] + f["impact"]


def test_transform_finding_without_a_namespace_is_byte_identical_to_before():
    n = node(TITLE, {"name": "vm-1", "type": "VM", "nativeType": "ec2", "region": "r", "subscription": {"name": SUB}})
    assert pl._transform_finding(n, {})["technical"] == [f"Subscription: {SUB}", "Region: r", "Resource: vm-1", "Type: ec2"]
    no_pid = pod("p", "x", providerId=None)
    assert not any(l.startswith("Namespace:") for l in pl._transform_finding(node(TITLE, no_pid), {})["technical"])


def test_transform_finding_result_line_follows_the_namespace_line():
    n = node(TITLE, pod("agent-1", "wiz"))
    n["result"] = "FAIL"
    t = pl._transform_finding(n, {})["technical"]
    assert t.index("Namespace: wiz") == t.index("Type: Pod") + 1 and t.index("Result: FAIL") == t.index("Namespace: wiz") + 1


def test_transform_finding_issue_uses_kubernetes_namespace_name():
    issue = {"queryType": "issues", "id": "i1", "severity": "HIGH", "sourceRules": [{"id": "r", "name": "Issue title"}],
             "entitySnapshot": {"name": "dep-1", "type": "DEPLOYMENT", "nativeType": "Deployment", "kubernetesNamespaceName": "wiz",
                                "subscriptionName": SUB}}
    t = pl._transform_finding(issue, {})["technical"]
    assert t == [f"Subscription: {SUB}", "Entity: dep-1", "Type: Deployment", "Namespace: wiz"]
    issue["entitySnapshot"].pop("kubernetesNamespaceName")        # no field, not a pod: nothing is invented
    assert not any(l.startswith("Namespace:") for l in pl._transform_finding(issue, {})["technical"])


def test_scan_drops_only_the_pods_of_the_excluded_namespace(app, monkeypatch):
    _rule("title_namespace", "startsWith", _pair("pod should not", "kube-system"))
    other_title = "Privileged container in pod"
    nodes = [
        node(TITLE, pod("agent-1", "kube-system"), "a"),         # dropped
        node(TITLE, pod("agent-2", "kube-system", GKE), "b"),    # dropped (same title, same namespace, other cloud)
        node(other_title, pod("agent-3", "kube-system"), "c"),   # kept: other title
        node("Pod host network", pod("web-1", "prod"), "d"),     # kept: other namespace
        node("Pod host pid", {"name": "vm-1", "type": "VM"}, "e"),   # kept: no namespace
    ]
    snap, rows = _scan(app, {"configurationFindings": nodes}, monkeypatch)
    by = {r["title"]: r for r in rows}
    assert TITLE not in by and set(by) == {other_title, "Pod host network", "Pod host pid"}
    assert "Namespace: kube-system" in by[other_title]["technical"] and "Namespace: prod" in by["Pod host network"]["technical"]
    assert not any(l.startswith("Namespace:") for l in by["Pod host pid"]["technical"])
    assert snap.snapshot_data["_excluded_by_rules"] == 2
    assert pl._scan_jobs[snap.id]["excluded_by_rules"] == 2
    pl._scan_jobs.pop(snap.id, None)


def test_scan_keeps_a_finding_when_only_some_of_its_namespaces_are_excluded(app, monkeypatch):
    _rule("title_namespace", "contains", _pair("pod should not", "kube-system"))
    nodes = [node(TITLE, pod("agent-1", "kube-system"), "a"), node(TITLE, pod("web-1", "prod"), "b")]
    snap, rows = _scan(app, {"configurationFindings": nodes}, monkeypatch)
    assert len(rows) == 1 and "Resource: web-1" in rows[0]["technical"] and "Namespace: prod" in rows[0]["technical"]
    assert not any("kube-system" in l for l in rows[0]["technical"])
    pl._scan_jobs.pop(snap.id, None)


# ── GraphQL selection: the extra fields are requested ─────────────────────────

def test_queries_request_the_provider_id_and_issue_namespace_fields():
    from backend.graphql import queries as q
    cfg_resource = q.CONFIG_FINDINGS_QUERY.split("resource {")[1].split("}")[0]
    assert "providerId" in cfg_resource and "nativeType" in cfg_resource
    ent = q.ISSUES_QUERY.split("entitySnapshot {")[1].split("}")[0]
    assert "providerId" in ent and "kubernetesNamespaceName" in ent
    assert q.QUERY_TYPE_MAP["configurationFindings"][0] is q.CONFIG_FINDINGS_QUERY
    assert q.QUERY_TYPE_MAP["issues"][0] is q.ISSUES_QUERY


# ── smart templates: a comma-separated Namespace line must not break the kubectl command ───────────────

@needs_node
def test_templates_use_the_namespace_only_when_there_is_exactly_one():
    script = (
        f"import {{ extractConfigData }} from {_mod('config-fill.js')};\n"
        "const d = (ns) => extractConfigData({ title: 't', technical: ['Resource: p1, p2', 'Type: Pod'].concat(ns === null ? [] : ['Namespace: ' + ns]) });\n"
        "console.log(JSON.stringify([d('prod'), d('prod, kube-system'), d('a, b, c'), d(null)].map(x => [x.namespace, x.namespaces])));\n"
    )
    assert _node(script) == [["prod", ["prod"]], [None, ["prod", "kube-system"]], [None, ["a", "b", "c"]], [None, []]]

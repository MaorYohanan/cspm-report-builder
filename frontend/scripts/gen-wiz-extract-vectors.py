"""One-time ORACLE for the TypeScript extractors and the rule matcher of `frontend/src/lib/wiz/` (Phase 6, package P1a).

It imports the Python twins (read-only use of backend code: nothing is written outside the output file) and runs them over
  * every node of the SYNTHETIC Wiz fixtures (`frontend/src/api/__fixtures__/wiz.*.json`, hand-built by `wiz_fixture_synth.py`), and
  * a few extra hand-built SYNTHETIC edge nodes (nulls, missing fields, fallbacks, pods, service accounts),
and writes `frontend/src/lib/wiz/__fixtures__/extract-vectors.json`. `extract.test.ts` / `excludeRules.test.ts` assert that the TypeScript port answers the
same for every entry. Only synthetic data goes in (vocabulary of the fixture leak guard: `Example ...`, `example-resource-NNN`, `sub-NNN`, counters).

Python twins used:
  backend/services/exclude_matching.py  item_title, item_resource, item_paths, item_namespace, item_category, is_built_in_excluded, ExcludeMatcher
  backend/routes/pipeline.py            _extract_rule_id (NOT identical to wizi.js getWiziRuleId: the TS test compares it only where the two agree)
  tests/test_pod_namespace.py           MATCH_VECTORS (title_namespace rule vectors, shared by the Python and Node suites)

Run from the repo root:  python frontend/scripts/gen-wiz-extract-vectors.py     (deterministic; no database, no network)
"""
from __future__ import annotations

import glob
import logging
import json
import sys
from pathlib import Path

logging.disable(logging.CRITICAL)  # the matcher logs every skipped rule; the table below skips some on purpose
ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT))

from backend.services import exclude_matching as em  # noqa: E402
from backend.routes.pipeline import _extract_rule_id  # noqa: E402
from tests.test_pod_namespace import MATCH_VECTORS  # noqa: E402

FIXTURES = ROOT / "frontend" / "src" / "api" / "__fixtures__"
OUT = ROOT / "frontend" / "src" / "lib" / "wiz" / "__fixtures__" / "extract-vectors.json"

TYPES = [
    "issues", "configurationFindings", "vulnerabilityFindings", "hostConfigurationRuleAssessments", "dataFindingsV2", "secretInstances",
    "excessiveAccessFindings", "networkExposures", "inventoryFindings", "endOfLifeFindings", "softwareSupplyChainFindings", "malwareFindings",
]

EKS = "arn:aws:eks:region-1:000000000001:cluster/example-cluster/pod/{ns}/{pod}"


def fixture_nodes() -> list[tuple[str, str, dict]]:
    """(source, queryType, node) for every node of the synthetic Wiz fixtures."""
    out: list[tuple[str, str, dict]] = []
    for path in sorted(glob.glob(str(FIXTURES / "wiz.*.json"))):
        name = Path(path).stem
        body = json.loads(Path(path).read_text(encoding="utf-8")).get("body") or {}
        if name.startswith("wiz.issues."):
            qt = body.get("queryType")
            nodes = (body.get(qt) or {}).get("nodes") if qt else None
        elif name.startswith("wiz.bulk-single."):
            qt = name.split(".")[-1]
            nodes = (body.get("result") or {}).get("nodes")
        elif name.startswith("wiz.find-by-id."):
            qt = body.get("queryType")
            nodes = body.get("nodes")
        else:
            continue
        if qt in TYPES and isinstance(nodes, list):
            out += [(f"{name}#{i}", qt, n) for i, n in enumerate(nodes)]
    return out


def pod(name: str, ns: str, **over) -> dict:
    r = {"name": name, "type": "POD", "nativeType": "Pod", "providerId": EKS.format(ns=ns, pod=name)}
    r.update(over)
    return r


def eapm(name: str, remediation: str | None) -> dict:
    return {"id": "x-eapm", "name": "Example finding 001", "remediationType": remediation, "principal": {"graphEntity": {"name": name, "type": "SERVICE_ACCOUNT"}, "cloudAccount": {"name": "sub-001", "externalId": "ext-001"}}}


# Hand-built SYNTHETIC edge nodes: every branch of every extractor, nulls included.
EXTRA: list[tuple[str, dict]] = [
    ("issues", {"id": "e1", "sourceRules": [], "description": "Example text", "entitySnapshot": None}),
    ("issues", {"id": "e2", "sourceRules": [{"id": None, "name": "Example finding 002"}], "entitySnapshot": {"name": "example-resource-001", "type": "KUBERNETES_CLUSTER", "subscriptionName": "sub-001"}}),
    ("issues", {"id": "e3", "sourceRules": [{"id": "r-3", "name": "Example finding 003"}], "entitySnapshot": {"name": "example-resource-002", "type": "DATABASE", "nativeType": "rds"}}),
    ("issues", {"id": "e4", "sourceRules": [{"shortId": "s-4", "name": "Example finding 004"}], "entitySnapshot": {"name": "example-resource-003", "type": "FIREWALL"}}),
    ("issues", {"id": "e5", "sourceRules": [{"name": "Example finding 005"}], "entitySnapshot": {"name": "example-resource-004", "type": "IAM_ROLE"}}),
    ("issues", {"id": "e6", "sourceRules": [{"name": "Example finding 006"}], "entitySnapshot": {"name": "example-resource-005", "nativeType": "ec2"}}),
    ("issues", {"id": "e7", "sourceRules": [{"name": "Example finding 007"}], "entitySnapshot": {"name": "example-resource-006", "type": "SECRET"}}),
    ("issues", {"id": "e8", "sourceRules": [{"name": "Example finding 008"}], "entitySnapshot": {"name": "example-pod-001", "type": "POD", "nativeType": "Pod", "kubernetesNamespaceName": "payments"}}),
    ("issues", {"id": "e9", "sourceRules": [{"name": "Example finding 009"}], "entitySnapshot": {"name": "example-ns", "type": "NAMESPACE", "kubernetesNamespaceName": "payments"}}),
    ("configurationFindings", {"id": "c1", "rule": None, "name": "Example finding 001", "resource": None}),
    ("configurationFindings", {"id": "c2", "rule": {"id": None, "name": None, "shortId": "short-2"}, "name": None, "resource": {"name": "example-resource-001", "type": "VM", "nativeType": None, "subscription": {"name": "sub-001"}}}),
    ("configurationFindings", {"id": "c3", "rule": {"id": "r-3", "name": "Example finding 003"}, "resource": pod("example-pod-001", "payments", subscription={"name": "sub-002"})}),
    ("configurationFindings", {"id": "c4", "rule": {"id": "r-4", "name": "VPC firewall rules should restrict SSH access"}, "resource": {"name": "example-resource-001"}}),
    ("hostConfigurationRuleAssessments", {"id": "h1", "rule": {"id": "h-1", "name": None}, "name": "Example finding 001", "filePath": "/etc/example/conf-001", "resource": {"name": "example-resource-001"}}),
    ("inventoryFindings", {"id": "i1", "rule": {"id": None, "shortId": None, "name": "Example finding 001"}, "resource": {"name": "example-resource-001", "cloudAccount": {"name": "sub-001"}}}),
    ("vulnerabilityFindings", {"id": "v1", "name": None, "detailedName": "example-package on example-host", "vulnerableAsset": None}),
    ("vulnerabilityFindings", {"id": "v2", "name": "CVE-2026-2000", "detailedName": "example-package", "vulnerableAsset": {"name": None, "subscriptionName": "sub-001"}, "projects": [{"name": None}, {"name": "Example project"}]}),
    ("vulnerabilityFindings", {"id": "v3", "name": "CVE-2026-2001", "detailedName": "no-host-here on ", "vulnerableAsset": {}}),
    ("vulnerabilityFindings", {"id": "v4", "name": None, "detailedName": None, "projects": None}),
    ("dataFindingsV2", {"id": "d1", "name": None, "dataClassifier": {"id": "dc-1", "name": "Example classifier"}, "graphEntity": {"name": "example-resource-001"}, "cloudAccount": {"name": "sub-001"}}),
    ("dataFindingsV2", {"id": "d2", "name": "Example finding 002", "dataClassifier": None, "graphEntity": None, "cloudAccount": None}),
    ("secretInstances", {"id": "s1", "name": None, "rule": {"name": "Example finding 001"}, "type": "PRIVATE_KEY", "path": "src/example/key-001.pem", "resource": {"name": "example-resource-001", "cloudAccount": {"name": None}}}),
    ("secretInstances", {"id": "s2", "name": None, "rule": None, "type": "API_KEY", "path": None, "resource": {"name": "example-resource-002"}}),
    ("excessiveAccessFindings", eapm("projects/example-project-001/serviceAccounts/example-compute@developer.gserviceaccount.com", "DELETE_PRINCIPAL")),
    ("excessiveAccessFindings", eapm("example-compute@developer.gserviceaccount.com", "DETACH_POLICY")),
    ("excessiveAccessFindings", eapm("projects/-/serviceAccounts/example@cloudservices.gserviceaccount.com", "delete_principal")),
    ("excessiveAccessFindings", eapm("example@cloudbuild.gserviceaccount.com", " DELETE_PRINCIPAL ")),
    ("excessiveAccessFindings", eapm("example@appspot.gserviceaccount.com", "DELETE_PRINCIPAL")),
    ("excessiveAccessFindings", eapm("svc-001@example.com", "DELETE_PRINCIPAL")),
    ("excessiveAccessFindings", eapm("projects/example-project-001/serviceAccounts/svc-001@example.com", "DELETE_PRINCIPAL")),
    ("excessiveAccessFindings", {"id": "x2", "name": None, "principal": None}),
    ("networkExposures", {"id": "n1", "type": "PUBLIC", "portRange": None, "exposedEntity": {"name": "example-resource-001", "cloudAccount": {"name": "sub-001"}}}),
    ("networkExposures", {"id": "n2", "type": "INTERNAL", "portRange": "22-22", "exposedEntity": None}),
    ("endOfLifeFindings", {"id": "o1", "detailedName": None, "name": "example-runtime", "technology": {"name": "example-tech", "version": "1.2"}, "version": None, "vulnerableAsset": None, "resource": {"name": "example-resource-001", "subscription": {"name": "sub-001"}}}),
    ("endOfLifeFindings", {"id": "o2", "detailedName": "example-runtime 3", "name": None, "version": "3.1", "vulnerableAsset": {"name": "example-resource-002", "subscriptionName": "sub-001"}}),
    ("endOfLifeFindings", {"id": "o3", "detailedName": None, "name": None, "technology": None}),
    ("softwareSupplyChainFindings", {"id": "p1", "packageName": None, "name": "example-package-001", "packageVersion": None, "resource": {"name": "example-resource-001", "subscription": {"name": "sub-001"}}}),
    ("softwareSupplyChainFindings", {"id": "p2", "packageName": "example-package-002", "packageVersion": "2.0.0", "resource": None}),
    ("malwareFindings", {"id": "m1", "name": None, "fileDetails": None, "resource": None}),
    ("malwareFindings", {"id": "m2", "name": "Example malware 002", "fileDetails": {"path": "/tmp/example-002.bin"}, "resource": {"name": "example-resource-001", "cloudAccount": {"name": "sub-001"}}}),
]


def wire_rule(field: str, operator: str, pattern, rid: int, active: bool = True) -> dict:
    """A rule as the API / the legacy cache holds it (pair rules: JSON text in `pattern`)."""
    return {"id": rid, "field": field, "operator": operator, "pattern": pattern if isinstance(pattern, str) else json.dumps(pattern), "active": active}


# One table of rules, run over every node (rule x node): the TS matcher must answer the same as the Python one.
RULES = [
    wire_rule("title", "contains", "example finding 001", 1),
    wire_rule("title", "startsWith", "CVE-2026", 2),
    wire_rule("category", "regex", "^(KSPM|EAPM)$", 3),
    wire_rule("category", "contains", "cspm", 4),
    wire_rule("title_resource", "contains", {"title": "example", "resource": "resource-002"}, 5),
    wire_rule("title_path", "contains", {"title": "example", "path": ".pem"}, 6),
    wire_rule("title_namespace", "startsWith", {"title": "example", "namespace": "pay"}, 7),
    wire_rule("title", "regex", "(", 8),
    wire_rule("title", "regex", "^example-runtime", 9),
    wire_rule("title", "contains", "example", 10, active=False),
    wire_rule("path", "startsWith", "/", 11),
    wire_rule("title_resource", "contains", {"title": "example", "resource": ""}, 12),
    wire_rule("title_resource", "regex", {"title": "^example", "resource": "-00[13]$"}, 13),
    wire_rule("title_path", "regex", {"title": "malware", "path": "\\.bin$"}, 14),
    wire_rule("title", "contains", "NOT-JSON-PAIR", 15),
    {"id": 16, "field": "title_resource", "operator": "contains", "pattern": "not json at all", "active": True},
]


def main() -> None:
    entries: list[dict] = []
    seen: set[str] = set()
    pairs = [(src, qt, node) for src, qt, node in fixture_nodes()] + [(f"extra#{i}", qt, n) for i, (qt, n) in enumerate(EXTRA)]
    for src, qt, node in pairs:
        key = qt + json.dumps(node, sort_keys=True)
        if key in seen:
            continue
        seen.add(key)
        title = em.item_title(node, qt)
        resource = em.item_resource(node, qt)
        category = em.item_category(node, qt)
        paths = em.item_paths(node)
        namespace = em.item_namespace(node, qt)
        matches = [em.ExcludeMatcher([r]).matches_values(title, category, paths, resource, namespace) for r in RULES]
        entries.append({
            "source": src,
            "queryType": qt,
            "node": node,
            "title": title,
            "resource": resource,
            "category": category,
            "paths": paths,
            "namespace": namespace,
            "builtIn": em.is_built_in_excluded(node, qt),
            "pyRuleId": _extract_rule_id({**node, "queryType": qt}),
            "ruleMatches": matches,
        })

    body = {
        "_comment": "GENERATED by frontend/scripts/gen-wiz-extract-vectors.py from the Python twins; synthetic data only. Do not edit by hand.",
        "rules": RULES,
        "nodes": entries,
        "matchVectors": [{"rule": rule, "title": title, "namespace": ns, "expected": expected} for rule, title, ns, expected in MATCH_VECTORS],
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    tmp = OUT.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(body, indent=1, ensure_ascii=False, sort_keys=True) + "\n", encoding="utf-8")
    tmp.replace(OUT)
    print(f"wrote {OUT.relative_to(ROOT)}: {len(entries)} nodes, {len(RULES)} rules, {len(MATCH_VECTORS)} match vectors")


if __name__ == "__main__":
    main()

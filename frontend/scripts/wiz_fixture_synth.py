"""Hand-built SYNTHETIC Wiz fixtures for the Phase 6 Foundation (`frontend/src/api/__fixtures__/wiz.*.json`).

Wiz is not reachable from a test and NO real response may be committed (the repo has a public fork), so nothing here is recorded: every node is
built from a counter. The values only have the SHAPE of the real ones:
* node field lists = the GraphQL selections in backend/graphql/queries.py (`lib/wiz/nodes.contract.test.ts` parses that file and fails when a fixture drifts);
* response envelopes = backend/routes/wiz.py (`/status`, `/subscriptions`, `/issues`, `/bulk-fetch-single`, `/find-by-id`, `/ignore-issue`);
* vocabulary the leak guard of `api/contract.test.ts` allows: `sub-NNN`, `Example finding NNN`, `example-resource-NNN`, `Example text`, ids made of a counter
  (`a001b001-0000-4000-8000-0000c0de0001`), TEST-NET addresses (192.0.2.x), `*@example.com`, and Google default service-account NAMES that start with `example`
  (the built-in import filter reads those).

Run from the repo root:  python frontend/scripts/wiz_fixture_synth.py     (writes frontend/src/api/__fixtures__/wiz.*.json, deterministic; no database, no network)
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

FIXTURES = Path(__file__).resolve().parent.parent / "src" / "api" / "__fixtures__"
# The server's own Hebrew sentences (backend/routes/wiz.py), copied verbatim: they carry no data and are allow-listed WHOLE by the leak guard.
NO_SUBSCRIPTION_SENTENCE = "יש להזין שם Subscription"
NOT_SUPPORTED_SENTENCE = "Network Exposures אינם ניתנים להחרגה דרך API. נהל מ-Wiz Portal."
SOURCE = "hand-built: frontend/scripts/wiz_fixture_synth.py (synthetic; Wiz cannot be recorded)"

TYPES = [
    "issues",
    "configurationFindings",
    "vulnerabilityFindings",
    "hostConfigurationRuleAssessments",
    "dataFindingsV2",
    "secretInstances",
    "excessiveAccessFindings",
    "networkExposures",
    "inventoryFindings",
    "endOfLifeFindings",
    "softwareSupplyChainFindings",
    "malwareFindings",
]


# ------------------------------------------------------------------------------------------------------------------ ids and names
def guid(kind: int, n: int) -> str:
    """A GUID-shaped id built from counters (longest digit run: 4)."""
    return f"a{kind:03x}b{n:03x}-0000-4000-8000-0000c0de{n:04x}"


def acct(i: int) -> dict:
    """Cloud account i (1-3): one per provider."""
    provider = ["Azure", "AWS", "GCP"][(i - 1) % 3]
    return {"id": guid(1, i), "name": f"sub-{i:03d}", "cloudProvider": provider, "externalId": f"ext-{i:03d}"}


def acct_ref(a: dict) -> dict:
    """The `cloudAccount { name externalId cloudProvider }` selection (no id)."""
    return {"name": a["name"], "externalId": a["externalId"], "cloudProvider": a["cloudProvider"]}


def title(n: int) -> str:
    return f"Example finding {n:03d}"


def resource(n: int) -> str:
    return f"example-resource-{n:03d}"


SEVERITIES = ["CRITICAL", "HIGH", "MEDIUM", "LOW", "INFORMATIONAL"]


def sev(i: int) -> str:
    return SEVERITIES[i % 4]


# ------------------------------------------------------------------------------------------------------------------ nodes (one builder per type)
def issue(i: int) -> dict:
    a = acct(1 + (i % 3))
    pod = i == 2
    entity = {
        "name": resource(i + 1),
        "type": "POD" if pod else "VIRTUAL_MACHINE",
        "cloudPlatform": a["cloudProvider"],
        "region": "region-1",
        "subscriptionName": a["name"],
        "subscriptionExternalId": a["externalId"],
        "nativeType": "pod" if pod else "virtualMachine",
        "tags": None,
        "providerId": f"https://example.invalid/clusters/example-cluster-001/pod/payments/{resource(i + 1)}" if pod else f"example-provider-id-{i + 1:03d}",
        "kubernetesNamespaceName": "payments" if pod else None,
    }
    return {
        "id": guid(2, i + 1),
        "control": {"id": guid(20, i + 1), "name": title(i + 1)},
        "sourceRules": [{"id": guid(21, i + 1), "name": title(i + 1), "description": "Example text"}],
        "severity": sev(i),
        "status": ["OPEN", "IN_PROGRESS", "OPEN"][i % 3],
        "description": "Example text",
        "projects": [{"id": guid(22, 1), "name": "Example project"}],
        "cloudAccounts": [a],
        "entitySnapshot": entity,
        "notes": [{"text": "Example text"}] if i == 0 else [],
        "createdAt": f"2026-11-{10 + i:02d}T08:00:00Z",
        "updatedAt": f"2026-11-{20 + i:02d}T08:00:00Z",
    }


def config_finding(i: int) -> dict:
    a = acct(1 + (i % 3))
    pod = i == 1
    return {
        "id": guid(3, i + 1),
        "name": title(i + 1),
        "severity": sev(i),
        "result": ["FAIL", "FAIL", "PASS"][i % 3],
        "status": "OPEN",
        "rule": {
            "id": guid(30, (i % 2) + 1),  # two findings share a rule id: grouped at import
            "name": title((i % 2) + 1),
            "shortId": f"EX-{(i % 2) + 1:03d}",
            "description": "Example text",
            "remediationInstructions": "Example text",
        },
        "resource": {
            "name": resource(i + 1),
            "type": "POD" if pod else "BUCKET",
            "region": "region-1",
            "nativeType": "pod" if pod else "bucket",
            "providerId": f"https://example.invalid/clusters/example-cluster-001/pod/payments/{resource(i + 1)}" if pod else f"example-provider-id-{i + 1:03d}",
            "subscription": {"id": a["id"], "name": a["name"], "cloudProvider": a["cloudProvider"], "externalId": a["externalId"]},
        },
        "securitySubCategories": [{"title": "Example category", "category": {"name": "Example framework"}}],
        "analyzedAt": f"2026-11-{10 + i:02d}T09:00:00Z",
    }


def vuln_asset(i: int) -> dict:
    a = acct(1 + (i % 3))
    return {"name": resource(i + 1), "type": "VIRTUAL_MACHINE", "subscriptionName": a["name"], "subscriptionExternalId": a["externalId"]}


def vulnerability(i: int) -> dict:
    return {
        "id": guid(4, i + 1),
        "name": f"CVE-2026-{1000 + i}",
        "severity": sev(i),
        "score": 9.8 - i,
        "CVEDescription": "Example text",
        "hasExploit": i % 2 == 0,
        "hasFix": True,
        "fixedVersion": "2.0.1",
        "version": "1.4.2",
        "remediation": "Example text",
        "description": "Example text",
        "detailedName": "example-package",
        "status": "OPEN",
        "projects": [{"name": "Example project"}],
        "vulnerableAsset": vuln_asset(i),
        "firstDetectedAt": f"2026-10-{10 + i:02d}T08:00:00Z",
        "lastDetectedAt": f"2026-11-{10 + i:02d}T08:00:00Z",
    }


def end_of_life(i: int) -> dict:
    """endOfLifeFindings = the vulnerability query with isEndOfLife: same node shape."""
    n = vulnerability(i)
    n["id"] = guid(10, i + 1)
    n["name"] = "End of life: example-runtime"
    n["detailedName"] = "example-runtime"
    n["version"] = f"{3 + i}.0"
    n["hasExploit"] = False
    n["hasFix"] = False
    n["fixedVersion"] = None
    # EOL appendix: the three fields of EOL_FINDINGS_QUERY (a node may have a recommended version or not)
    n["recommendedVersion"] = f"{5 + i}.0" if i % 2 == 0 else None
    n["vendorFixedVersion"] = None
    n["technologyEndOfLifeAt"] = "2026-01-31T00:00:00Z"
    return n


def host_config(i: int) -> dict:
    a = acct(1 + (i % 3))
    return {
        "id": guid(5, i + 1),
        "severity": sev(i),
        "result": "FAIL",
        "status": "OPEN",
        "rule": {"id": guid(50, i + 1), "name": title(i + 1), "description": "Example text", "remediationInstructions": "Example text"},
        "resource": {"name": resource(i + 1), "nativeType": "virtualMachine", "region": "region-1", "cloudPlatform": a["cloudProvider"], "subscription": a},
    }


def data_finding(i: int) -> dict:
    a = acct(1 + (i % 3))
    return {
        "id": guid(6, i + 1),
        "name": title(i + 1),
        "severity": sev(i),
        "status": "OPEN",
        "dataClassifier": {"name": "Example classifier", "category": "PII"},
        "graphEntity": {"name": resource(i + 1), "type": "BUCKET"},
        "cloudAccount": {"name": a["name"], "cloudProvider": a["cloudProvider"], "externalId": a["externalId"]},
    }


def secret(i: int) -> dict:
    a = acct(1 + (i % 3))
    return {
        "id": guid(7, i + 1),
        "name": title((i % 2) + 1),
        "severity": sev(i),
        "status": "OPEN",
        "type": "PRIVATE_KEY",
        "path": f"src/example/key-{i + 1:03d}.pem",
        "rule": {"name": title((i % 2) + 1)},
        "resource": {
            "id": guid(70, i + 1),
            "name": resource(i + 1),
            "nativeType": "repositoryFile",
            "region": "region-1",
            "cloudPlatform": a["cloudProvider"],
            "cloudAccount": {"name": a["name"], "externalId": a["externalId"]},
        },
    }


# the built-in import filter reads `remediationType` and `principal.graphEntity.name` (builtin-exclude.js)
EAPM = [
    ("DELETE_PRINCIPAL", "projects/example-project-001/serviceAccounts/example-compute@developer.gserviceaccount.com"),  # unused default SA: filtered
    ("DETACH_POLICY", "example-compute@developer.gserviceaccount.com"),  # default SA but not unused: kept
    ("DELETE_PRINCIPAL", "svc-001@example.com"),  # a custom account: kept
]


def excessive_access(i: int) -> dict:
    a = acct(3)
    remediation, principal = EAPM[i % 3]
    return {
        "id": guid(8, i + 1),
        "name": title(i + 1),
        "severity": sev(i),
        "status": "OPEN",
        "cloudPlatform": a["cloudProvider"],
        "description": "Example text",
        "remediationType": remediation,
        "remediationInstructions": "Example text",
        "projects": [{"name": "Example project"}],
        "principal": {"graphEntity": {"name": principal, "type": "SERVICE_ACCOUNT"}, "cloudAccount": {"name": a["name"], "externalId": a["externalId"]}},
    }


def network_exposure(i: int) -> dict:
    return {
        "id": guid(9, i + 1),
        "sourceIpRange": "192.0.2.0/24" if i % 2 == 0 else "0.0.0.0/0",
        "portRange": ["22", "443", "3389"][i % 3],
        "type": "PUBLIC_IP",
        "exposedEntity": {"name": resource(i + 1), "type": "VIRTUAL_MACHINE"},
    }


def inventory(i: int) -> dict:
    a = acct(1 + (i % 3))
    return {
        "id": guid(11, i + 1),
        "severity": sev(i),
        "status": "OPEN",
        "rule": {"id": guid(110, i + 1), "name": title(i + 1), "description": "Example text"},
        "resource": {"name": resource(i + 1), "nativeType": "virtualMachine", "region": "region-1", "cloudPlatform": a["cloudProvider"], "cloudAccount": acct_ref(a)},
    }


def supply_chain(i: int) -> dict:
    a = acct(1 + (i % 3))
    return {
        "id": guid(12, i + 1),
        "severity": sev(i),
        "status": "OPEN",
        "name": title(i + 1),
        "packageName": f"example-package-{i + 1:03d}",
        "packageVersion": f"1.{i}.0",
        # EOL appendix: why Wiz flags it and where it was found
        "description": "Example text",
        "detectedByFilePath": f"src/example/package-{i + 1:03d}.json",
        "transitivity": "DIRECT",
        "rule": {"name": "Example rule"},
        "resource": {"id": guid(120, i + 1), "type": "REPOSITORY", "name": resource(i + 1), "subscription": {"name": a["name"], "externalId": a["externalId"]}},
    }


def malware(i: int) -> dict:
    a = acct(1 + (i % 3))
    return {
        "id": guid(13, i + 1),
        "name": f"Example malware {i % 2 + 1:03d}",
        "severity": sev(i),
        "status": "OPEN",
        "classification": {"familyName": "ExampleFamily", "type": "TROJAN", "platform": "LINUX"},
        "confidenceLevel": "HIGH",
        "detectionType": "SIGNATURE",
        "description": "Example text",
        "fileDetails": {"path": f"/tmp/example-{i + 1:03d}.bin", "fileSizeBytes": 1024 * (i + 1)},
        "md5": f"{i + 1:032x}"[:32].replace("0", "a"),
        "sha256": f"{i + 1:064x}"[:64].replace("0", "b"),
        "resource": {"name": resource(i + 1), "type": "VIRTUAL_MACHINE", "nativeType": "virtualMachine", "cloudPlatform": a["cloudProvider"], "cloudAccount": acct_ref(a)},
        "projects": [{"name": "Example project"}],
        "createdAt": f"2026-11-{10 + i:02d}T08:00:00Z",
    }


BUILDERS = {
    "issues": issue,
    "configurationFindings": config_finding,
    "vulnerabilityFindings": vulnerability,
    "hostConfigurationRuleAssessments": host_config,
    "dataFindingsV2": data_finding,
    "secretInstances": secret,
    "excessiveAccessFindings": excessive_access,
    "networkExposures": network_exposure,
    "inventoryFindings": inventory,
    "endOfLifeFindings": end_of_life,
    "softwareSupplyChainFindings": supply_chain,
    "malwareFindings": malware,
}


def nodes(query_type: str, count: int = 3) -> list[dict]:
    return [BUILDERS[query_type](i) for i in range(count)]


def page(query_type: str) -> dict:
    ns = nodes(query_type)
    return {"nodes": ns, "totalCount": len(ns), "pageInfo": {"hasNextPage": False, "endCursor": None}}


# ------------------------------------------------------------------------------------------------------------------ fixtures
def fx(url: str, status: int, body, method: str = "GET", request: dict | None = None) -> dict:
    # `method` is reserved by the recorder for fixtures it WROTE into the temp database copy (`_meta.json` writesInCopy): a hand-built POST says `httpMethod`.
    out: dict = {"url": url, "status": status}
    if method != "GET":
        out["httpMethod"] = method
    if request is not None:
        out["request"] = request
    out["body"] = body
    out["source"] = SOURCE
    return out


def build() -> dict[str, dict]:
    out: dict[str, dict] = {}
    # /status: always 200
    out["wiz.status.connected"] = fx("/api/wizi/status", 200, {"enabled": True, "totalIssues": 42})
    out["wiz.status.not-configured"] = fx("/api/wizi/status", 200, {"enabled": False})
    out["wiz.status.unreachable"] = fx("/api/wizi/status", 200, {"enabled": False, "error": "Connection failed"})
    # /subscriptions
    out["wiz.subscriptions"] = fx("/api/wizi/subscriptions", 200, {"subscriptions": [acct(3), acct(1), acct(2)]})
    out["wiz.subscriptions.501"] = fx("/api/wizi/subscriptions", 501, {"error": "Wizi integration not configured"})
    out["wiz.subscriptions.502"] = fx("/api/wizi/subscriptions", 502, {"error": "Internal error"})
    # /issues: one fixture per type, request = the CSPM / default filters of the legacy query form
    for qt in TYPES:
        req = {"queryType": qt, "severity": ["CRITICAL", "HIGH"], "status": ["FAIL"] if qt == "configurationFindings" else ["OPEN", "IN_PROGRESS"], "subscription": "sub-001"}
        if qt in ("networkExposures", "softwareSupplyChainFindings"):
            req = {"queryType": qt, "subscription": "sub-001"}
        out[f"wiz.issues.{qt}"] = fx("/api/wizi/issues", 200, {"queryType": qt, qt: page(qt)}, "POST", req)
    out["wiz.issues.unresolved-scope"] = fx(
        "/api/wizi/issues", 200,
        {"queryType": "issues", "issues": page("issues"), "warning": "Subscription 'sub-404' not found in cloud accounts. Results may be unfiltered."},
        "POST", {"queryType": "issues", "subscription": "sub-404"},
    )
    out["wiz.issues.501"] = fx("/api/wizi/issues", 501, {"error": "Wizi integration not configured"}, "POST", {"queryType": "issues"})
    out["wiz.issues.502"] = fx("/api/wizi/issues", 502, {"error": "Wizi API error: 503", "details": "Example text"}, "POST", {"queryType": "issues"})
    # /bulk-fetch-single
    a1 = acct(1)
    resolved = {"ids": [a1["id"]], "externalIds": [a1["externalId"]], "names": [a1["name"]]}
    for qt in TYPES:
        ns = nodes(qt)
        out[f"wiz.bulk-single.{qt}"] = fx(
            "/api/wizi/bulk-fetch-single", 200, {"result": {"nodes": ns, "totalCount": len(ns)}, "resolvedSubscription": resolved}, "POST",
            {"queryType": qt, "subscription": "sub-001", "subscriptionWizId": a1["id"], "subscriptionExternalId": a1["externalId"], "subscriptionName": a1["name"]},
        )
    out["wiz.bulk-single.unresolved"] = fx(
        "/api/wizi/bulk-fetch-single", 200,
        {"result": {"nodes": nodes("issues"), "totalCount": 3}, "resolvedSubscription": {"ids": [], "externalIds": [], "names": []}}, "POST",
        {"queryType": "issues", "subscription": "sub-404"},
    )
    out["wiz.bulk-single.400-no-subscription"] = fx("/api/wizi/bulk-fetch-single", 400, {"error": NO_SUBSCRIPTION_SENTENCE}, "POST", {"queryType": "issues", "subscription": ""})
    out["wiz.bulk-single.400-bad-type"] = fx("/api/wizi/bulk-fetch-single", 400, {"error": "Invalid query type: nonsense"}, "POST", {"queryType": "nonsense", "subscription": "sub-001"})
    out["wiz.bulk-single.501"] = fx("/api/wizi/bulk-fetch-single", 501, {"error": "Wizi integration not configured"}, "POST", {"queryType": "issues", "subscription": "sub-001"})
    out["wiz.bulk-single.502"] = fx("/api/wizi/bulk-fetch-single", 502, {"error": "Upstream Wiz API error"}, "POST", {"queryType": "issues", "subscription": "sub-001"})
    out["wiz.bulk-single.500"] = fx("/api/wizi/bulk-fetch-single", 500, {"error": "Internal error"}, "POST", {"queryType": "issues", "subscription": "sub-001"})
    # /find-by-id
    cfg = nodes("configurationFindings", 2)
    out["wiz.find-by-id.paged"] = fx(
        "/api/wizi/find-by-id", 200, {"queryType": "configurationFindings", "nodes": cfg, "total": 5, "page": 0, "pageSize": 2, "hasMore": True}, "POST",
        {"id": "EX-001", "pageSize": 2, "page": 0},
    )
    out["wiz.find-by-id.single"] = fx(
        "/api/wizi/find-by-id", 200, {"queryType": "issues", "nodes": nodes("issues", 1), "total": 1, "page": 0, "pageSize": 5, "hasMore": False}, "POST",
        {"id": guid(2, 1)},
    )
    out["wiz.find-by-id.404"] = fx("/api/wizi/find-by-id", 404, {"error": "Finding not found", "id": "nothing-here"}, "POST", {"id": "nothing-here"})
    out["wiz.find-by-id.400"] = fx("/api/wizi/find-by-id", 400, {"error": "No finding ID provided"}, "POST", {"id": ""})
    # /ignore-issue
    out["wiz.ignore.ok"] = fx("/api/wizi/ignore-issue", 200, {"success": True, "issueId": guid(2, 1)}, "POST", {"issueId": guid(2, 1), "queryType": "issues", "reason": "Example text"})
    out["wiz.ignore.not-supported"] = fx(
        "/api/wizi/ignore-issue", 200, {"notSupported": True, "queryType": "networkExposures", "message": NOT_SUPPORTED_SENTENCE}, "POST", {"issueId": guid(9, 1), "queryType": "networkExposures"}
    )
    out["wiz.ignore.400-uuid"] = fx("/api/wizi/ignore-issue", 400, {"error": "issueId must be a valid UUID"}, "POST", {"issueId": "not-a-uuid", "queryType": "issues"})
    out["wiz.ignore.400-type"] = fx("/api/wizi/ignore-issue", 400, {"error": "Unknown queryType: malwareFindings"}, "POST", {"issueId": guid(13, 1), "queryType": "malwareFindings"})
    out["wiz.ignore.502"] = fx("/api/wizi/ignore-issue", 502, {"error": "Wiz API error: 500", "details": "Example text"}, "POST", {"issueId": guid(2, 1), "queryType": "issues"})
    return out


def render(fixture: dict) -> str:
    return json.dumps(fixture, indent=2, ensure_ascii=False) + "\n"


def main(argv: list[str]) -> int:
    check = "--check" in argv
    built = build()
    stale = []
    for name, fixture in built.items():
        path = FIXTURES / f"{name}.json"
        text = render(fixture)
        if check:
            if not path.exists() or path.read_text(encoding="utf-8") != text:
                stale.append(name)
            continue
        path.write_text(text, encoding="utf-8", newline="\n")
    if check:
        extra = sorted(p.stem for p in FIXTURES.glob("wiz.*.json") if p.stem not in built)
        if stale or extra:
            print("stale:", stale, "unknown files:", extra)
            return 1
        print(f"{len(built)} wiz fixtures are up to date")
        return 0
    print(f"wrote {len(built)} fixtures to {FIXTURES}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))

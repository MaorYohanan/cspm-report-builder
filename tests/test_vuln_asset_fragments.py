"""VULN_FINDINGS_QUERY: every VulnerableAsset union member has an inline fragment with the same selection.

The 16 members of the Wiz `VulnerableAsset` union all expose id/externalId/type/name/cloudPlatform/subscriptionExternalId/
subscriptionId/subscriptionName. Round 5 found this by read-only introspection; round 7 re-ran a read-only introspection
(2026-11-29) and saved the schema-level result (type names, field names, type strings only; no data, URLs or credentials)
in tests/fixtures/vulnerable_asset_schema.json, which the fixture-based tests below check the query against.
A member without a fragment returns an empty object, so its findings lose the asset name and the subscription.
"""
import json
import re
from pathlib import Path

import pytest

from backend.graphql.queries import VULN_FINDINGS_QUERY

# Fixture note: tests/fixtures/vulnerable_asset_schema.json is the saved read-only introspection of the Wiz
# VulnerableAsset union (round 7). Keys: "members" (the 16 union member type names), "all_members_four_fields"
# (name/type/subscriptionName/subscriptionExternalId per member), "member_fields" (fuller field list for 5 members).
FIXTURE = Path(__file__).parent / "fixtures" / "vulnerable_asset_schema.json"

MEMBERS = [
    "VirtualMachine", "Serverless", "ContainerImage", "Container", "RepositoryBranch", "Ide", "Endpoint", "PaaSResource",
    "VirtualMachineImage", "Common", "NetworkAddress",
    "Repository", "CIWorkflow", "CIJob", "Device", "Artifact",
]
SELECTION = "name type subscriptionName subscriptionExternalId"


def _fragments():
    return dict(re.findall(r"\.\.\. on VulnerableAsset(\w+) \{ ([^}]*) \}", VULN_FINDINGS_QUERY))


def _schema_fixture():
    return json.loads(FIXTURE.read_text(encoding="utf-8"))


def _fields_per_member(schema):
    """member type name -> set of field names the fixture proves exist on it."""
    fields = {m: set(f) for m, f in schema["all_members_four_fields"].items()}
    for m, f in schema["member_fields"].items():
        fields.setdefault(m, set()).update(k for k in f if k != "_all_field_names")
        fields[m].update(f.get("_all_field_names", []))
    return fields


def test_all_sixteen_members_have_a_fragment_with_the_same_selection():
    frags = _fragments()
    assert sorted(frags) == sorted(MEMBERS)
    for name, sel in frags.items():
        assert " ".join(sel.split()) == SELECTION, name


def test_the_five_new_fragments_exist():
    for name in ("Repository", "CIWorkflow", "CIJob", "Device", "Artifact"):
        assert f"... on VulnerableAsset{name} {{ {SELECTION} }}" in VULN_FINDINGS_QUERY


def test_the_query_parses_with_graphql_core():
    graphql = pytest.importorskip("graphql")
    doc = graphql.parse(VULN_FINDINGS_QUERY)
    assert doc.definitions and doc.definitions[0].name.value == "VulnFindings"


def test_fragments_match_the_saved_live_schema_fixture():
    """Fixture-based; needs no graphql-core. Union members <-> fragments are 1:1 and every selected field exists."""
    schema = _schema_fixture()
    assert schema["union"] == "VulnerableAsset"
    members = schema["members"]
    assert len(members) == 16 and len(set(members)) == 16

    frag_types = {f"VulnerableAsset{n}": sel.split() for n, sel in _fragments().items()}
    assert set(frag_types) == set(members), (
        f"fragments not in union: {sorted(set(frag_types) - set(members))}; "
        f"union members without a fragment: {sorted(set(members) - set(frag_types))}"
    )

    fields = _fields_per_member(schema)
    for member, selected in frag_types.items():
        missing = [f for f in selected if f not in fields.get(member, set())]
        assert not missing, f"{member}: selected fields not in the live schema: {missing}"


def _build_validating_schema(schema):
    """Minimal SDL: the union + members come from the fixture; everything else is a placeholder so the query validates."""
    graphql = pytest.importorskip("graphql")
    fields = _fields_per_member(schema)
    types = {"name": "String", "type": "VulnerableAssetObjectType!", "subscriptionName": "String",
             "subscriptionExternalId": "String", "subscriptionId": "String", "id": "ID!", "externalId": "String",
             "cloudPlatform": "String"}
    sdl = ["enum VulnerableAssetObjectType { PLACEHOLDER }",
           "union VulnerableAsset = " + " | ".join(schema["members"])]
    for m in schema["members"]:
        body = "\n".join(f"  {f}: {types.get(f, 'String')}" for f in sorted(fields[m]))
        sdl.append(f"type {m} {{\n{body}\n}}")
    sdl.append("""
type PageInfo { hasNextPage: Boolean endCursor: String }
type Project { name: String }
type VulnerabilityFinding {
  id: ID name: String severity: String score: Float CVEDescription: String hasExploit: Boolean hasFix: Boolean
  fixedVersion: String version: String remediation: String description: String detailedName: String status: String
  projects: [Project] vulnerableAsset: VulnerableAsset firstDetectedAt: String lastDetectedAt: String
}
type VulnerabilityFindingConnection { totalCount: Int pageInfo: PageInfo nodes: [VulnerabilityFinding] }
input VulnerabilityFindingFilters { placeholder: String }
type Query {
  vulnerabilityFindings(first: Int, after: String, filterBy: VulnerabilityFindingFilters): VulnerabilityFindingConnection
}""")
    return graphql.build_schema("\n".join(sdl))


def test_the_query_validates_against_a_schema_built_from_the_fixture():
    graphql = pytest.importorskip("graphql", reason="graphql-core not installed; fixture-based check above still ran")
    schema = _build_validating_schema(_schema_fixture())
    errors = graphql.validate(schema, graphql.parse(VULN_FINDINGS_QUERY))
    assert not errors, [e.message for e in errors]

"""VULN_FINDINGS_QUERY: every VulnerableAsset union member has an inline fragment with the same selection.

The 16 members of the Wiz `VulnerableAsset` union all expose id/externalId/type/name/cloudPlatform/subscriptionExternalId/
subscriptionId/subscriptionName (round-5 read-only introspection; not re-verified live in round 6). A member without a
fragment returns an empty object, so its findings lose the asset name and the subscription.
"""
import re

import pytest

from backend.graphql.queries import VULN_FINDINGS_QUERY

MEMBERS = [
    "VirtualMachine", "Serverless", "ContainerImage", "Container", "RepositoryBranch", "Ide", "Endpoint", "PaaSResource",
    "VirtualMachineImage", "Common", "NetworkAddress",
    "Repository", "CIWorkflow", "CIJob", "Device", "Artifact",
]
SELECTION = "name type subscriptionName subscriptionExternalId"


def _fragments():
    return dict(re.findall(r"\.\.\. on VulnerableAsset(\w+) \{ ([^}]*) \}", VULN_FINDINGS_QUERY))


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

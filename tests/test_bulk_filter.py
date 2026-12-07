"""Regression tests for build_bulk_filter in backend/services/wiz_service.py.

Locks down the per-query-type filter shape returned to the Wiz GraphQL API.
The Wiz schema is unforgiving — a misnamed field or wrong wrapping silently
returns zero results. Run after any change to backend/services/wiz_service.py:

    python -m pytest tests/test_bulk_filter.py -v
"""
from __future__ import annotations

import pytest

from backend.routes.wiz import build_bulk_filter


SUB_IDS = ["uuid-1", "uuid-2"]
SUB_EXT_IDS = ["ext-1", "ext-2"]


# (query_type, expected_filter_dict)
CASES = [
    (
        "issues",
        {
            "severity": ["CRITICAL", "HIGH"],
            "status": ["OPEN", "IN_PROGRESS"],
            "cloudAccountOrCloudOrganizationId": SUB_IDS,
        },
    ),
    (
        "configurationFindings",
        {
            "severity": ["CRITICAL", "HIGH"],
            "result": ["FAIL"],  # the only query type using "result" instead of "status"
            "resource": {"subscriptionId": SUB_IDS},
        },
    ),
    (
        "vulnerabilityFindings",
        {
            "severity": ["CRITICAL", "HIGH"],
            "status": ["OPEN", "IN_PROGRESS"],
            "subscriptionExternalId": SUB_EXT_IDS,
        },
    ),
    (
        "hostConfigurationRuleAssessments",
        {
            "severity": ["CRITICAL", "HIGH"],
            "status": ["OPEN", "IN_PROGRESS"],
            "resource": {"subscriptionId": SUB_IDS},
        },
    ),
    (
        "dataFindingsV2",
        {
            "severity": {"equals": ["CRITICAL", "HIGH"]},
            "status": {"equals": ["OPEN", "IN_PROGRESS"]},
            "graphEntityCloudAccount": {"equals": SUB_EXT_IDS},
        },
    ),
    (
        "secretInstances",
        {
            "severity": {"equals": ["CRITICAL", "HIGH"]},
            "status": {"equals": ["OPEN", "IN_PROGRESS"]},
            "cloudAccount": {"equals": SUB_EXT_IDS},
        },
    ),
    (
        "excessiveAccessFindings",
        # Wrapped severity filter (High and above); NO status key; scope uses sub_ids (not ext_ids)
        {"severity": {"equals": ["CRITICAL", "HIGH"]}, "scope": {"id": {"equals": SUB_IDS}}},
    ),
    (
        "networkExposures",
        # Custom filter schema — NO severity/status keys, plain cloudAccount list
        {"cloudAccount": SUB_EXT_IDS},
    ),
    (
        "inventoryFindings",
        {
            "severity": {"equals": ["CRITICAL", "HIGH"]},
            "status": {"equals": ["OPEN", "IN_PROGRESS"]},
            "resource": {"subscriptionId": {"equals": SUB_IDS}},
        },
    ),
    (
        # endOfLifeFindings maps to the Wiz 'vulnerabilityFindings' GraphQL query.
        # The filter type is VulnerabilityFindingFilters — uses plain-list severity/status
        # and subscriptionExternalId (NOT resource.subscriptionId which belongs to
        # inventory-type filters). isEndOfLife=True narrows to EOL findings only.
        # Severity is CRITICAL+HIGH (High-and-above), like the other query types.
        # Bulk import has no per-import severity override.
        "endOfLifeFindings",
        {
            "severity": ["CRITICAL", "HIGH"],
            "status": ["OPEN", "IN_PROGRESS"],
            "isEndOfLife": True,
            "subscriptionExternalId": SUB_EXT_IDS,
        },
    ),
    (
        # softwareSupplyChainFindings: SoftwareSupplyChainFindingFilters takes severity /
        # status as {equals: [...]} wrappers (introspected against Wiz 2026-12-07; the
        # plain lists sent once were what Wiz rejected with 400). It has NO subscription
        # field: the nodes are narrowed after the fetch (narrow_ssc_to_subscription).
        "softwareSupplyChainFindings",
        {
            "severity": {"equals": ["CRITICAL", "HIGH"]},
            "status": {"equals": ["OPEN", "IN_PROGRESS"]},
        },
    ),
    (
        "malwareFindings",
        {
            "severity": {"equals": ["CRITICAL", "HIGH"]},
            "status": {"equals": ["OPEN", "IN_PROGRESS"]},
            "cloudAccount": {"id": {"equals": SUB_IDS}},
        },
    ),
]


@pytest.mark.parametrize("query_type,expected", CASES, ids=[c[0] for c in CASES])
def test_build_bulk_filter_per_query_type(query_type, expected):
    """Verify build_bulk_filter returns the exact filter shape for each query type."""
    actual = build_bulk_filter(query_type, SUB_IDS, SUB_EXT_IDS)
    assert actual == expected


def test_excessive_access_severity_is_high_and_above_without_status():
    """excessiveAccessFindings takes a wrapped severity filter ({equals: [...]}), not a plain list."""
    actual = build_bulk_filter("excessiveAccessFindings", SUB_IDS, SUB_EXT_IDS)
    assert actual["severity"] == {"equals": ["CRITICAL", "HIGH"]}
    assert "status" not in actual


def test_ssc_severity_and_status_are_wrapped_never_plain_lists():
    """A plain list is what Wiz rejects with 400 on SoftwareSupplyChainFindingFilters."""
    actual = build_bulk_filter("softwareSupplyChainFindings", SUB_IDS, SUB_EXT_IDS)
    assert actual["severity"] == {"equals": ["CRITICAL", "HIGH"]}
    assert actual["status"] == {"equals": ["OPEN", "IN_PROGRESS"]}
    assert set(actual) == {"severity", "status"}  # no (non-existent) subscription field


# ── SSC subscription narrowing (Wiz has no SSC subscription filter) ───────────
from backend.services.wiz_service import narrow_ssc_to_subscription


def _ssc(node_id, ext):
    return {"id": node_id, "resource": {"id": "r", "subscription": {"externalId": ext} if ext is not None else None}}


def test_narrow_ssc_keeps_only_the_subscription_and_stamps_its_name():
    nodes = [_ssc("a", "ext-1"), _ssc("b", "ext-9"), _ssc("c", None), _ssc("d", "ext-2")]
    kept = narrow_ssc_to_subscription(nodes, ["ext-1", "ext-2"], ["Sub One", "Sub Two"])
    assert [n["id"] for n in kept] == ["a", "d"]
    assert kept[0]["resource"]["subscription"]["name"] == "Sub One"
    assert kept[1]["resource"]["subscription"]["name"] == "Sub Two"


def test_narrow_ssc_without_a_resolved_external_id_narrows_nothing():
    nodes = [_ssc("a", "ext-1"), _ssc("b", None)]
    assert narrow_ssc_to_subscription(nodes, [], ["Sub One"]) == nodes
    assert narrow_ssc_to_subscription(nodes, None) == nodes


def test_narrow_ssc_names_that_cannot_be_paired_are_not_stamped():
    kept = narrow_ssc_to_subscription([_ssc("a", "ext-1")], ["ext-1", "ext-2"], ["Only one name"])
    assert [n["id"] for n in kept] == ["a"]
    assert "name" not in kept[0]["resource"]["subscription"]


def test_ssc_query_never_asks_for_the_subscription_fields_wiz_fails_on():
    """Wiz answers 'internal error' for subscription.name / externalId / cloudProvider on SSC; only id (= the external id) works."""
    import re
    from backend.graphql.queries import SOFTWARE_SUPPLY_CHAIN_QUERY
    code = " ".join(line.split("#")[0] for line in SOFTWARE_SUPPLY_CHAIN_QUERY.splitlines())
    sub = re.search(r"subscription\s*\{([^}]*)\}", code).group(1)
    assert sub.split() == ["externalId:", "id"]


# NOTE: endOfLifeFindings uses VulnerabilityFindingFilters (plain-list severity/status,
# isEndOfLife=True, subscriptionExternalId). softwareSupplyChainFindings uses its own
# filter type with no subscription scope field (narrowed after the fetch).


# ── BL-38: actionable-vulnerability filters ──────────────────────────────────
from backend.services.wiz_service import VULN_ACTIONABLE_FILTERS


def test_vuln_filters_apply_to_vulnerability_findings_only():
    vuln = build_bulk_filter("vulnerabilityFindings", SUB_IDS, SUB_EXT_IDS, vuln_filters=VULN_ACTIONABLE_FILTERS)
    assert vuln["hasExploit"] is True and vuln["hasFix"] is True and vuln["validatedInRuntime"] is True
    assert vuln["severity"] == ["CRITICAL", "HIGH"]
    for qt in ("endOfLifeFindings", "configurationFindings", "issues"):
        f = build_bulk_filter(qt, SUB_IDS, SUB_EXT_IDS, vuln_filters=VULN_ACTIONABLE_FILTERS)
        assert "hasExploit" not in f and "hasFix" not in f and "validatedInRuntime" not in f
    # default call (scheduled pipeline) is unchanged
    assert "hasExploit" not in build_bulk_filter("vulnerabilityFindings", SUB_IDS, SUB_EXT_IDS)

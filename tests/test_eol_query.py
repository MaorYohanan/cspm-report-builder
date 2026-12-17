"""EOL appendix: the end-of-life query is the vulnerability query plus exactly the three EOL fields (a literal, so it cannot silently drift)."""
from __future__ import annotations

import re

from backend.graphql.queries import EOL_FINDINGS_QUERY, QUERY_TYPE_MAP, VULN_FINDINGS_QUERY

EXTRA = "recommendedVersion vendorFixedVersion technologyEndOfLifeAt"


def test_eol_query_is_the_vulnerability_query_plus_the_eol_fields():
    expected = VULN_FINDINGS_QUERY.replace("query VulnFindings", "query EolFindings").replace(
        "firstDetectedAt lastDetectedAt", "firstDetectedAt lastDetectedAt " + EXTRA)
    assert EOL_FINDINGS_QUERY == expected


def test_only_the_end_of_life_type_uses_it():
    assert QUERY_TYPE_MAP["endOfLifeFindings"][0] is EOL_FINDINGS_QUERY
    assert QUERY_TYPE_MAP["vulnerabilityFindings"][0] is VULN_FINDINGS_QUERY
    assert EXTRA not in VULN_FINDINGS_QUERY


def test_supply_chain_query_asks_for_the_reason_and_the_file():
    sel = QUERY_TYPE_MAP["softwareSupplyChainFindings"][0]
    assert re.search(r"description detectedByFilePath transitivity", sel) and "rule { name }" in sel

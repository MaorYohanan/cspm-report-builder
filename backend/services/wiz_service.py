"""
Wiz API Service

A reusable service for interacting with the Wiz security platform API.
Provides methods for fetching security findings, resolving subscriptions,
and managing OAuth authentication.
"""

from __future__ import annotations

import json
import logging
import re
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional

_UUID_RE = re.compile(
    r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$",
    re.IGNORECASE,
)

_log = logging.getLogger(__name__)

# Retries of one page when Wiz answers with its generic "internal error" (see fetch_all_findings_paginated).
_INTERNAL_ERROR_RETRIES = 3
_MIN_RETRY_PAGE_SIZE = 25
# Safety cap on pages fetched for ONE query type (500 pages x 500 rows = 250k rows).
MAX_PAGES_PER_FETCH = 500


class WizFilterRejectedError(RuntimeError):
    """Wiz answered HTTP 400 to a filtered query. Never retried unfiltered (that would widen the data scope)."""

from backend.graphql.queries import (
    CLOUD_ACCOUNTS_QUERY,
    CLOUD_CONFIG_RULES_QUERY,
    CONFIG_FINDINGS_QUERY,
    EXCESSIVE_ACCESS_QUERY,
    HOST_CONFIG_QUERY,
    ISSUES_QUERY,
    PROJECTS_QUERY,
    QUERY_TYPE_MAP,
    VULN_FINDINGS_QUERY,
)


_NAME_RE = re.compile(r"[_A-Za-z][_0-9A-Za-z]*")
_FORBIDDEN_TOP_LEVEL = {"mutation", "subscription"}
_FORBIDDEN_ANYWHERE = {"__schema", "__type"}
# Rejected anywhere in a query (also inside comments/strings): NUL and every other C0 control except tab / LF / CR (this
# covers VT and FF), plus the Unicode line separators U+2028 / U+2029 / U+0085, which some parsers treat as line ends and
# so could end a comment differently from the lexer above (N11).
_BAD_QUERY_CHARS = re.compile("[\x00-\x08\x0b\x0c\x0e-\x1f\u0085\u2028\u2029]")


def check_readonly_graphql(query: Any) -> Optional[str]:
    """Return None when ``query`` looks like a plain read-only query, else a short reason (audit H2).

    graphql-core is not a dependency, so this is a lexer-level check that follows the GraphQL lexical grammar:
    comments end at \\n, \\r\\n or a bare \\r; string literals and block strings (triple quotes) are skipped, so a
    keyword hidden in a string or comment is neither a false positive nor a bypass. Rejected: a non-string query, an
    unterminated string, unbalanced braces, an operation keyword ``mutation`` / ``subscription`` at the top level
    (braces/parentheses depth 0, case-insensitive: stricter than the spec), and introspection (``__schema`` / ``__type``).
    ``subscription`` as a FIELD name inside a selection set (a real Wiz field) is allowed.
    """
    if not isinstance(query, str):
        return "query must be a string"
    if _BAD_QUERY_CHARS.search(query):
        return "invalid character in query"
    i, n = 0, len(query)
    depth = 0  # braces + parentheses + brackets
    while i < n:
        ch = query[i]
        if ch == "#":
            while i < n and query[i] not in "\n\r":
                i += 1
            continue
        if ch == '"':
            if query.startswith('"""', i):
                i += 3
                while True:
                    j = query.find('"""', i)
                    if j == -1:
                        return "unterminated block string"
                    # an escaped triple quote (\""") does not close the block string
                    if j > 0 and query[j - 1] == "\\":
                        i = j + 3
                        continue
                    i = j + 3
                    break
                continue
            i += 1
            while i < n and query[i] != '"':
                if query[i] in "\n\r":
                    return "unterminated string"
                i += 2 if query[i] == "\\" else 1
            if i >= n:
                return "unterminated string"
            i += 1
            continue
        if ch in "{([":
            depth += 1
            i += 1
            continue
        if ch in "})]":
            depth -= 1
            if depth < 0:
                return "unbalanced brackets"
            i += 1
            continue
        m = _NAME_RE.match(query, i)
        if m:
            name = m.group(0)
            low = name.lower()
            if low in _FORBIDDEN_ANYWHERE:
                return "introspection is not allowed"
            if depth == 0 and low in _FORBIDDEN_TOP_LEVEL:
                return f"{low} operations are not allowed"
            i = m.end()
            continue
        i += 1
    if depth != 0:
        return "unbalanced brackets"
    return None


class WizService:
    """
    Service for interacting with the Wiz API.

    Handles OAuth token management, GraphQL queries, pagination,
    and subscription resolution for the Wiz security platform.

    Attributes:
        client_id: OAuth client ID
        client_secret: OAuth client secret
        api_url: GraphQL API endpoint URL
        auth_url: OAuth token endpoint URL
    """

    def __init__(
        self,
        client_id: str,
        client_secret: str,
        api_url: str = "https://api.il1.app.wiz.io/graphql",
        auth_url: str = "https://auth.app.wiz.io/oauth/token",
    ) -> None:
        """
        Initialize the Wiz service.

        Args:
            client_id: OAuth client ID for authentication
            client_secret: OAuth client secret for authentication
            api_url: GraphQL API endpoint (defaults to IL1 region)
            auth_url: OAuth token endpoint
        """
        self.client_id = client_id
        self.client_secret = client_secret
        self.api_url = api_url
        self.auth_url = auth_url
        self._token: Dict[str, Any] = {"access_token": "", "expires_at": 0}
        self._token_lock = threading.Lock()

    def _get_token(self) -> str:
        """
        Get a valid OAuth token, refreshing if expired.

        Thread-safe: a single lock guards both reads and writes of self._token
        so that concurrent callers cannot observe a partially-refreshed token
        or trigger duplicate refresh requests (TOCTOU race).

        Returns:
            Valid OAuth access token

        Raises:
            urllib.error.HTTPError: If authentication fails
        """
        with self._token_lock:
            now = time.time()
            if self._token["access_token"] and self._token["expires_at"] > now + 60:
                return self._token["access_token"]

            payload = urllib.parse.urlencode({
                "grant_type": "client_credentials",
                "client_id": self.client_id,
                "client_secret": self.client_secret,
                "audience": "wiz-api",
            }).encode("utf-8")

            req = urllib.request.Request(
                self.auth_url,
                data=payload,
                headers={"Content-Type": "application/x-www-form-urlencoded"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=15) as resp:
                result = json.loads(resp.read().decode("utf-8"))

            token = result.get("access_token")
            if not token:
                raise RuntimeError(
                    f"Unexpected auth response: missing access_token. Keys: {list(result.keys())}"
                )
            self._token["access_token"] = token
            self._token["expires_at"] = now + result.get("expires_in", 3600)
            return self._token["access_token"]

    def _graphql(self, query: str, variables: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        """
        Execute a GraphQL query against the Wiz API.

        Args:
            query: GraphQL query string
            variables: Query variables

        Returns:
            GraphQL response data

        Raises:
            urllib.error.HTTPError: If the API request fails
        """
        token = self._get_token()
        payload = json.dumps({"query": query, "variables": variables or {}}).encode("utf-8")
        req = urllib.request.Request(
            self.api_url,
            data=payload,
            headers={
                "Authorization": f"Bearer {token}",
                "Content-Type": "application/json",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=30) as resp:
            return json.loads(resp.read().decode("utf-8"))

    def resolve_subscription(self, subscription_name: str) -> Dict[str, List[str]]:
        """
        Resolve a subscription name/ID to Wiz cloud account IDs and external IDs.

        Search order:
        1. Exact text search by name via the Wiz search filter.
        2. Partial token search — for hyphenated names, try each significant part.
        3. UUID fallback — if the input is a UUID and steps 1-2 returned nothing,
           try fetching the cloud account by Wiz internal ID; if that also returns
           nothing, use the UUID directly as an external ID (covers Azure sub UUIDs).

        Raises:
            urllib.error.HTTPError: If the Wiz API returns a non-200 status.
            Exception: Any network or timeout error from _graphql is propagated so
                       the caller can fail fast instead of silently filtering nothing.
        """
        nodes: List[Dict[str, Any]] = []

        # 1. Exact text search
        result = self._graphql(
            CLOUD_ACCOUNTS_QUERY,
            {"first": 100, "filterBy": {"search": subscription_name}},
        )
        if result.get("errors"):
            raise RuntimeError(
                f"Wiz GraphQL error in resolve_subscription: {result['errors']}"
            )
        data = result.get("data") or {}
        nodes = data.get("cloudAccounts", {}).get("nodes", [])

        # 2. Partial token search (for hyphenated names like "M-CGov-Campusil-Dev")
        if not nodes:
            parts = subscription_name.replace("_", "-").split("-")
            significant_parts = [
                p for p in parts
                if len(p) >= 4
                and p.lower() not in ("aws", "azure", "gcp", "dev", "prod", "test", "stg")
            ]
            for part in significant_parts:
                result = self._graphql(
                    CLOUD_ACCOUNTS_QUERY,
                    {"first": 100, "filterBy": {"search": part}},
                )
                if result.get("errors"):
                    raise RuntimeError(
                        f"Wiz GraphQL error in resolve_subscription: {result['errors']}"
                    )
                data2 = result.get("data") or {}
                candidate_nodes = data2.get("cloudAccounts", {}).get("nodes", [])
                # Keep only accounts whose name contains the full original string
                filtered = [
                    n for n in candidate_nodes
                    if subscription_name.lower() in n.get("name", "").lower()
                ]
                if filtered:
                    nodes = filtered
                    break

        # 3. UUID fallback — input is a Wiz cloud account UUID or Azure subscription UUID
        if not nodes and _UUID_RE.match(subscription_name):
            _log.debug(
                "resolve_subscription: text search found nothing for %r; "
                "trying direct UUID lookup.",
                subscription_name,
            )
            try:
                result = self._graphql(
                    CLOUD_ACCOUNTS_QUERY,
                    {"first": 1, "filterBy": {"id": [subscription_name]}},
                )
                if result.get("errors"):
                    raise RuntimeError(
                        f"Wiz GraphQL error in resolve_subscription: {result['errors']}"
                    )
                data3 = result.get("data") or {}
                nodes = data3.get("cloudAccounts", {}).get("nodes", [])
            except Exception:
                _log.exception("UUID subscription lookup failed for %r", subscription_name)
                raise RuntimeError(f"Subscription lookup failed: {subscription_name!r}")

            if not nodes:
                raise RuntimeError(f"Subscription lookup failed: {subscription_name!r}")

        resolved_ids = [n["id"] for n in nodes if n.get("id")]
        resolved_ext_ids = [n["externalId"] for n in nodes if n.get("externalId")]
        resolved_names = [n["name"] for n in nodes if n.get("name")]

        _log.debug(
            "resolve_subscription: %r → ids=%s externalIds=%s",
            subscription_name, resolved_ids, resolved_ext_ids,
        )
        return {
            "ids": resolved_ids,
            "externalIds": resolved_ext_ids,
            "names": resolved_names,
        }

    def fetch_issues(
        self,
        filters: Optional[Dict[str, Any]] = None,
        first: int = 100,
        after: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Fetch issues (legacy findings) from Wiz.

        Args:
            filters: Issue filters (severity, status, project, etc.)
            first: Number of results per page (max 500)
            after: Pagination cursor

        Returns:
            GraphQL response containing issues data with pagination info
        """
        variables: Dict[str, Any] = {"first": min(first, 500)}
        if after:
            variables["after"] = after
        if filters:
            variables["filterBy"] = filters

        result = self._graphql(ISSUES_QUERY, variables)
        return result.get("data", {}).get("issues", {})

    def fetch_all_findings_paginated(
        self,
        query_type: str,
        filters: Optional[Dict[str, Any]] = None,
        page_size: int = 500,
    ) -> List[Dict[str, Any]]:
        """
        Fetch ALL findings of a given type without 500 limit.

        Automatically handles pagination to retrieve all results.
        This method will continue fetching until all pages are retrieved.

        Args:
            query_type: Type of query (e.g., "issues", "configurationFindings")
            filters: Query-specific filters
            page_size: Number of results per page (max 500)

        Returns:
            List of all finding nodes

        Raises:
            ValueError: If query_type is not recognized
            WizFilterRejectedError: Wiz answered HTTP 400 to the filtered query (fail closed, no unfiltered retry)
            RuntimeError: GraphQL error, or more than MAX_PAGES_PER_FETCH pages
        """
        if query_type not in QUERY_TYPE_MAP:
            raise ValueError(f"Unknown query type: {query_type}")

        query, root_key = QUERY_TYPE_MAP[query_type]
        all_nodes: List[Dict[str, Any]] = []
        after: Optional[str] = None

        _internal_error_retries = 0
        pages_fetched = 0
        while True:
            pages_fetched += 1
            if pages_fetched > MAX_PAGES_PER_FETCH:
                # Safety cap: a cursor loop or a runaway tenant must not hold a worker (and RAM) forever.
                _log.error("Wiz fetch for '%s' stopped after %d pages", query_type, MAX_PAGES_PER_FETCH)
                raise RuntimeError(f"Wiz fetch for '{query_type}' exceeded {MAX_PAGES_PER_FETCH} pages")
            variables: Dict[str, Any] = {"first": min(page_size, 500)}
            if after:
                variables["after"] = after
            if filters:
                variables["filterBy"] = filters

            try:
                result = self._graphql(query, variables)
            except urllib.error.HTTPError as http_err:
                if http_err.code != 400:
                    raise
                try:
                    err_body = http_err.read().decode("utf-8", errors="replace")
                except Exception:
                    err_body = "<unreadable>"
                # The body stays in the server log only; it is never put in the exception that reaches a client.
                _log.warning("Wiz 400 for '%s' (filters=%s): %s", query_type, bool(filters), err_body[:400])
                if filters:
                    # FAIL CLOSED (audit M8): never retry without the filters, that would import the whole
                    # tenant's findings as if they belonged to the chosen subscription/project.
                    raise WizFilterRejectedError(f"Wiz rejected the filter for {query_type}") from http_err
                # No filters and still 400: the query type is unsupported or a field name is wrong.
                raise RuntimeError(f"Wiz 400 for '{query_type}' (no filter)") from http_err

            if "errors" in result:
                errors = result["errors"] or []
                error_msg = errors[0].get("message", "GraphQL error") if errors else "GraphQL error"
                if "internal error" in error_msg.lower() and _internal_error_retries < _INTERNAL_ERROR_RETRIES:
                    # Wiz's own "oops! an internal error has occurred" (seen on a tenant-wide softwareSupplyChainFindings
                    # fetch). Often transient or caused by a heavy page: retry the SAME page (same cursor) after a short
                    # pause with half the page size, instead of failing the whole query type.
                    _internal_error_retries += 1
                    page_size = max(_MIN_RETRY_PAGE_SIZE, min(page_size, 500) // 2)
                    _log.warning(
                        "Wiz internal error for '%s' (retry %d/%d, page size now %d): %s",
                        query_type, _internal_error_retries, _INTERNAL_ERROR_RETRIES, page_size, error_msg[:200],
                    )
                    time.sleep(1.5 * _internal_error_retries)
                    continue
                raise RuntimeError(f"GraphQL error: {error_msg}")

            data = result.get("data", {}).get(root_key, {})
            nodes = data.get("nodes", [])
            all_nodes.extend(nodes)

            page_info = data.get("pageInfo", {})
            if not page_info.get("hasNextPage"):
                break

            after = page_info.get("endCursor")

        return all_nodes

    def fetch_projects(self, first: int = 500) -> List[Dict[str, Any]]:
        """
        Fetch all available projects from Wiz, following pagination cursors.

        Args:
            first: Page size for each GraphQL request

        Returns:
            List of all project nodes across all pages
        """
        all_nodes: List[Dict[str, Any]] = []
        after: Optional[str] = None

        while True:
            variables: Dict[str, Any] = {"first": first}
            if after:
                variables["after"] = after

            result = self._graphql(PROJECTS_QUERY, variables)
            page = result.get("data", {}).get("projects", {})
            all_nodes.extend(page.get("nodes", []))

            pi = page.get("pageInfo", {})
            if not pi.get("hasNextPage"):
                break
            after = pi.get("endCursor")
            if not after:
                _log.warning(
                    "fetch_projects: hasNextPage=True but endCursor is None, stopping"
                )
                break

        return all_nodes

    def fetch_cloud_accounts(
        self,
        first: int = 500,
        search: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        """
        Fetch cloud accounts (subscriptions) from Wiz.

        Args:
            first: Number of results to fetch
            search: Optional search filter

        Returns:
            List of cloud account nodes
        """
        variables: Dict[str, Any] = {"first": first}
        if search:
            variables["filterBy"] = {"search": search}

        # Handle pagination for cloud accounts
        all_nodes: List[Dict[str, Any]] = []
        after: Optional[str] = None

        while True:
            if after:
                variables["after"] = after

            result = self._graphql(CLOUD_ACCOUNTS_QUERY, variables)
            data = result.get("data", {}).get("cloudAccounts", {})
            nodes = data.get("nodes", [])
            all_nodes.extend(nodes)

            page_info = data.get("pageInfo", {})
            if not page_info.get("hasNextPage"):
                break

            after = page_info.get("endCursor")

        return all_nodes

    def find_by_rule_short_id(
        self,
        short_id: str,
        subscription_filter: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        """
        Find configuration findings by rule short ID (e.g., EC2-005).

        Two-step process:
        1. Resolve shortId to rule UUID
        2. Fetch configuration findings for that rule

        Args:
            short_id: Rule short ID (e.g., "EC2-005", "Custom-Rule-140")
            subscription_filter: Optional subscription name filter

        Returns:
            List of configuration finding nodes
        """
        # Step 1: Resolve shortId to rule UUID
        rule_lookup = self._graphql(
            CLOUD_CONFIG_RULES_QUERY,
            {"first": 5, "filterBy": {"shortId": {"equals": [short_id]}}}
        )
        rule_nodes = rule_lookup.get("data", {}).get("cloudConfigurationRules", {}).get("nodes", [])

        if not rule_nodes:
            return []

        rule_uuids = [r["id"] for r in rule_nodes]

        # Step 2: Build filter for configuration findings
        filter_by: Dict[str, Any] = {"rule": {"id": rule_uuids}}

        # Add subscription filter if provided
        if subscription_filter:
            resolved = self.resolve_subscription(subscription_filter)
            if resolved["ids"]:
                filter_by["resource"] = {"subscriptionId": resolved["ids"]}

        # Fetch findings
        return self.fetch_all_findings_paginated("configurationFindings", filter_by)

    def introspect_schema(self) -> List[Dict[str, Any]]:
        """
        Introspect the Wiz GraphQL schema to discover available queries.

        Returns:
            List of available query fields with names, descriptions, and args
        """
        from backend.graphql.queries import SCHEMA_INTROSPECTION_QUERY

        result = self._graphql(SCHEMA_INTROSPECTION_QUERY)
        fields = result.get("data", {}).get("__schema", {}).get("queryType", {}).get("fields", [])

        # Return simplified summary
        return [
            {
                "name": f["name"],
                "description": f.get("description", ""),
                "args": [a["name"] for a in f.get("args", [])]
            }
            for f in fields
        ]


# BL-38: the browser Wiz import always narrows vulnerabilityFindings to actionable
# findings: exploit available, fix available, and verified running in runtime.
# (Severity HIGH/CRITICAL is already the default.) Passed explicitly by the browser
# import routes; the scheduled pipeline does not use it.
VULN_ACTIONABLE_FILTERS: Dict[str, bool] = {
    "hasExploit": True,
    "hasFix": True,
    "validatedInRuntime": True,
}


def build_bulk_filter(
    query_type: str,
    sub_ids: List[str],
    sub_ext_ids: List[str],
    sub_names: List[str] | None = None,
    vuln_filters: Dict[str, bool] | None = None,
) -> Dict[str, Any]:
    """Build a filterBy dict for a given query type.

    Canonical implementation — used by api_wizi_bulk_fetch_single (wiz.py)
    and _run_wiz_fetch (pipeline.py) so both flows produce identical Wiz API filters.

    Applies:
    - Severity: CRITICAL + HIGH for every query type that supports it, including
      endOfLifeFindings (schema-appropriate format per query type)
    - Status: OPEN + IN_PROGRESS (or FAIL for configurationFindings)
    - Subscription scope: correct filter field per query type
    - vuln_filters (BL-38): extra hasExploit / hasFix / validatedInRuntime flags,
      applied to vulnerabilityFindings only (never endOfLifeFindings, never the pipeline)
    """
    sub_names = sub_names or []
    filter_by: Dict[str, Any] = {}

    # ── Severity ──────────────────────────────────────────────────────────────
    if query_type in (
        "issues", "configurationFindings", "vulnerabilityFindings",
        "hostConfigurationRuleAssessments",
        # EOL findings use VulnerabilityFindingFilters (plain-list severity). They used to
        # default to Medium-and-above; High-and-above is now the canonical default.
        "endOfLifeFindings",
    ):
        filter_by["severity"] = ["CRITICAL", "HIGH"]
    elif query_type == "excessiveAccessFindings":
        # ExcessiveAccessFindingFilters.severity exists but is a wrapped {equals: [...]} filter
        # (verified against the live schema); a plain list was what used to be rejected.
        # Status is left out on purpose: every excessive-access finding is already open.
        filter_by["severity"] = {"equals": ["CRITICAL", "HIGH"]}
    elif query_type == "networkExposures":
        pass  # Non-standard filter schema — no severity/status fields
    elif query_type in ("malwareFindings", "softwareSupplyChainFindings"):
        # SSC: SoftwareSupplyChainFindingFilters.severity/status are {equals: [...]} wrappers
        # (introspected 2026-12-07; the plain lists sent before were what Wiz rejected).
        filter_by["severity"] = {"equals": ["CRITICAL", "HIGH"]}
    else:
        # dataFindingsV2, secretInstances, inventoryFindings
        filter_by["severity"] = {"equals": ["CRITICAL", "HIGH"]}

    # ── Status ────────────────────────────────────────────────────────────────
    if query_type == "configurationFindings":
        filter_by["result"] = ["FAIL"]
    elif query_type in ("networkExposures", "excessiveAccessFindings"):
        pass  # Non-standard filter schemas — no severity/status fields
    elif query_type in (
        "issues", "vulnerabilityFindings",
        "hostConfigurationRuleAssessments", "endOfLifeFindings",
    ):
        filter_by["status"] = ["OPEN", "IN_PROGRESS"]
    elif query_type in ("malwareFindings", "softwareSupplyChainFindings"):
        filter_by["status"] = {"equals": ["OPEN", "IN_PROGRESS"]}
    else:
        # dataFindingsV2, secretInstances, inventoryFindings
        filter_by["status"] = {"equals": ["OPEN", "IN_PROGRESS"]}

    # ── Subscription scope ────────────────────────────────────────────────────
    if query_type == "issues" and sub_ids:
        filter_by["cloudAccountOrCloudOrganizationId"] = sub_ids
    elif query_type == "configurationFindings" and sub_ids:
        filter_by["resource"] = {"subscriptionId": sub_ids}
    elif query_type == "vulnerabilityFindings" and sub_ext_ids:
        filter_by["subscriptionExternalId"] = sub_ext_ids
    elif query_type == "hostConfigurationRuleAssessments" and sub_ids:
        filter_by["resource"] = {"subscriptionId": sub_ids}
    elif query_type == "dataFindingsV2" and sub_ext_ids:
        filter_by["graphEntityCloudAccount"] = {"equals": sub_ext_ids}
    elif query_type == "secretInstances" and sub_ext_ids:
        filter_by["cloudAccount"] = {"equals": sub_ext_ids}
    elif query_type == "excessiveAccessFindings":
        # ExcessiveAccessFindingFilters uses scope.id.equals for subscription;
        # severity/status are not valid fields in this filter type (causes 400).
        if sub_ids:
            filter_by["scope"] = {"id": {"equals": sub_ids}}
    elif query_type == "networkExposures" and sub_ext_ids:
        filter_by["cloudAccount"] = sub_ext_ids
    elif query_type == "inventoryFindings" and sub_ids:
        filter_by["resource"] = {"subscriptionId": {"equals": sub_ids}}
    elif query_type == "endOfLifeFindings":
        # EOL findings use the vulnerabilityFindings Wiz query with an isEndOfLife flag.
        # The filter type is VulnerabilityFindingFilters — uses subscriptionExternalId.
        filter_by["isEndOfLife"] = True
        if sub_ext_ids:
            filter_by["subscriptionExternalId"] = sub_ext_ids
    # softwareSupplyChainFindings: Wiz's SSC filter type has no subscription scope field
    # (introspected 2026-12-07). The nodes are narrowed after the fetch by
    # narrow_ssc_to_subscription() instead.
    elif query_type == "malwareFindings" and sub_ids:
        filter_by["cloudAccount"] = {"id": {"equals": sub_ids}}

    if query_type == "vulnerabilityFindings" and vuln_filters:
        filter_by.update(vuln_filters)

    return filter_by


def narrow_ssc_to_subscription(
    nodes: List[Dict[str, Any]],
    sub_ext_ids: List[str] | None,
    sub_names: List[str] | None = None,
) -> List[Dict[str, Any]]:
    """Keep only the software-supply-chain nodes of the chosen subscription(s).

    Wiz cannot filter SSC by subscription (no such filter field), so the fetch is tenant-wide
    and narrowed here, by the external id each node carries in ``resource.subscription.externalId``
    (an alias of Wiz's ``subscription.id``, which on this type IS the external id; see
    SOFTWARE_SUPPLY_CHAIN_QUERY). The subscription name, which Wiz cannot return on this type,
    is stamped onto the kept nodes when it can be paired with the external id.

    Nothing is narrowed when no external id was resolved (the callers already report an
    unresolved subscription; the UI then says the results are not narrowed).
    """
    ext_ids = [e for e in (sub_ext_ids or []) if e]
    if not ext_ids:
        return nodes
    names = [n for n in (sub_names or []) if n]
    name_of = dict(zip(ext_ids, names)) if len(names) == len(ext_ids) else {}
    wanted = set(ext_ids)
    kept: List[Dict[str, Any]] = []
    for node in nodes:
        sub = ((node or {}).get("resource") or {}).get("subscription") or {}
        ext = sub.get("externalId")
        if ext not in wanted:
            continue
        if ext in name_of and not sub.get("name"):
            sub["name"] = name_of[ext]
        kept.append(node)
    return kept

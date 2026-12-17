"""
Wiz API routes blueprint.
Handles all /api/wizi/* endpoints for Wiz integration.
"""

from __future__ import annotations

import functools
import hashlib
import json
import logging
import os
import re
import threading
import urllib.error
from typing import Any, Dict, Optional

_log = logging.getLogger(__name__)

from flask import Blueprint, jsonify, request

from backend.graphql.queries import (
    CLOUD_CONFIG_RULES_QUERY,
    CONFIG_FINDINGS_QUERY,
    DATA_FINDINGS_QUERY,
    EXCESSIVE_ACCESS_QUERY,
    HOST_CONFIG_QUERY,
    IGNORE_CONFIG_FINDING_MUTATION,
    IGNORE_DATA_FINDING_MUTATION,
    IGNORE_EXCESSIVE_ACCESS_MUTATION,
    IGNORE_HOST_CONFIG_MUTATION,
    IGNORE_INVENTORY_FINDING_MUTATION,
    IGNORE_SECRET_INSTANCE_MUTATION,
    IGNORE_SSC_FINDING_MUTATION,
    IGNORE_VULN_FINDING_MUTATION,
    INVENTORY_FINDINGS_QUERY,
    ISSUES_QUERY,
    MALWARE_FINDINGS_QUERY,
    NETWORK_EXPOSURE_QUERY,
    PROJECTS_QUERY,
    QUERY_TYPE_MAP,
    REJECT_ISSUE_MUTATION,
    SECRET_INSTANCES_QUERY,
    SOFTWARE_SUPPLY_CHAIN_QUERY,
    VULN_FINDINGS_QUERY,
    EOL_FINDINGS_QUERY,
)
from backend.services.wiz_service import (
    WizFilterRejectedError, WizService, build_bulk_filter, check_readonly_graphql,
    narrow_ssc_to_subscription, VULN_ACTIONABLE_FILTERS,
)
from backend.services.audit_service import record_event
from backend.services.auth_service import require_role
from backend.database import db
from backend.models import ExcludeRule
from sqlalchemy.exc import SQLAlchemyError

wiz_bp = Blueprint('wiz', __name__, url_prefix='/api/wizi')


def _safe_int(value: object, default: int) -> int:
    """Parse an int from user input without raising on bad values."""
    try:
        return int(value)  # type: ignore[arg-type]
    except (TypeError, ValueError):
        return default

# Initialize Wiz service (lazy initialization when credentials are available)
_wiz_service: Optional[WizService] = None
_wiz_service_lock = threading.Lock()


def _proxy_enabled() -> bool:
    """The raw GraphQL proxy exists only when WIZ_GRAPHQL_PROXY=1 (audit H2). Read per call so tests can flip it."""
    return os.environ.get("WIZ_GRAPHQL_PROXY", "") == "1"


def _proxy_flag_required(f):
    """404 (route looks absent) for everyone while the proxy flag is off. Sits OUTSIDE @require_role."""
    @functools.wraps(f)
    def wrapped(*args, **kwargs):
        if not _proxy_enabled():
            return jsonify({"error": "Not found"}), 404
        return f(*args, **kwargs)
    return wrapped


def _upstream_http_error(e: "urllib.error.HTTPError", context: str = ""):
    """Generic 502 for a Wiz HTTP error. The upstream body goes to the server log only (audit L11)."""
    try:
        body = e.read().decode("utf-8", errors="replace")
    except Exception:  # noqa: BLE001
        body = "<unreadable>"
    _log.error("Wiz HTTP %s%s: %s", e.code, f" ({context})" if context else "", body[:500])
    return jsonify({"error": f"Wiz request failed (HTTP {e.code})"}), 502


def get_wiz_service() -> WizService:
    """Get or create the Wiz service instance (thread-safe).

    Credentials are read from os.environ at call time (not at import time)
    so that deferred .env loading takes effect correctly.
    """
    global _wiz_service
    if _wiz_service is not None:
        return _wiz_service
    with _wiz_service_lock:
        if _wiz_service is None:
            client_id = os.environ.get("WIZI_CLIENT_ID", "")
            client_secret = os.environ.get("WIZI_CLIENT_SECRET", "")
            auth_url = os.environ.get("WIZI_AUTH_URL", "https://auth.app.wiz.io/oauth/token")
            api_url = os.environ.get("WIZI_API_URL", "https://api.il1.app.wiz.io/graphql")
            if not client_id or not client_secret:
                raise RuntimeError("Wiz credentials not configured")
            if not auth_url.startswith("https://"):
                raise RuntimeError(f"WIZI_AUTH_URL must use https://, got: {auth_url!r}")
            if not api_url.startswith("https://"):
                raise RuntimeError(f"WIZI_API_URL must use https://, got: {api_url!r}")
            _wiz_service = WizService(
                client_id=client_id,
                client_secret=client_secret,
                api_url=api_url,
                auth_url=auth_url,
            )
    return _wiz_service


# Backwards compatibility - keep old query names
WIZI_ISSUES_QUERY = ISSUES_QUERY
WIZI_CONFIG_FINDINGS_QUERY = CONFIG_FINDINGS_QUERY
WIZI_VULN_FINDINGS_QUERY = VULN_FINDINGS_QUERY
WIZI_EOL_FINDINGS_QUERY = EOL_FINDINGS_QUERY
WIZI_HOST_CONFIG_QUERY = HOST_CONFIG_QUERY
WIZI_DATA_FINDINGS_QUERY = DATA_FINDINGS_QUERY
WIZI_SECRET_INSTANCES_QUERY = SECRET_INSTANCES_QUERY
WIZI_EXCESSIVE_ACCESS_QUERY = EXCESSIVE_ACCESS_QUERY
WIZI_NETWORK_EXPOSURE_QUERY = NETWORK_EXPOSURE_QUERY
WIZI_INVENTORY_FINDINGS_QUERY = INVENTORY_FINDINGS_QUERY
WIZI_SOFTWARE_SUPPLY_CHAIN_QUERY = SOFTWARE_SUPPLY_CHAIN_QUERY
WIZI_MALWARE_FINDINGS_QUERY = MALWARE_FINDINGS_QUERY
WIZI_PROJECTS_QUERY = PROJECTS_QUERY


@wiz_bp.route("/status")
@require_role("viewer")
def api_wizi_status():
    """Check if Wiz integration is configured and reachable."""
    if not os.environ.get("WIZI_CLIENT_ID") or not os.environ.get("WIZI_CLIENT_SECRET"):
        return jsonify({"enabled": False})
    try:
        wiz = get_wiz_service()
        result = wiz._graphql("query { issues(first: 1) { totalCount } }")
        total = result.get("data", {}).get("issues", {}).get("totalCount", 0)
        return jsonify({"enabled": True, "totalIssues": total})
    except Exception:
        _log.exception("Wiz status check failed")
        return jsonify({"enabled": False, "error": "Connection failed"})


@wiz_bp.route("/subscriptions")
@require_role("editor")
def api_wizi_subscriptions():
    """Fetch available subscriptions (cloud accounts) from Wizi."""
    if not os.environ.get("WIZI_CLIENT_ID") or not os.environ.get("WIZI_CLIENT_SECRET"):
        return jsonify({"error": "Wizi integration not configured"}), 501
    try:
        wiz = get_wiz_service()
        all_nodes = wiz.fetch_cloud_accounts()
        return jsonify({"subscriptions": all_nodes})
    except Exception:
        _log.exception("Failed to fetch Wiz subscriptions")
        return jsonify({"error": "Internal error"}), 502


@wiz_bp.route("/graphql", methods=["POST"])
@_proxy_flag_required
@require_role("admin")
def api_wizi_graphql_proxy():
    """Raw read-only GraphQL proxy for debugging — pass {query, variables}.

    Disabled (404) unless WIZ_GRAPHQL_PROXY=1; admin only; queries only (no mutation / subscription /
    introspection); every call is audited by length + hash (never the full text).
    """
    if not os.environ.get("WIZI_CLIENT_ID") or not os.environ.get("WIZI_CLIENT_SECRET"):
        return jsonify({"error": "Wizi integration not configured"}), 501

    data = request.get_json(silent=True)
    data = data if isinstance(data, dict) else {}
    query = data.get("query", "")
    variables = data.get("variables", {})
    if not isinstance(query, str):
        return jsonify({"error": "query must be a string"}), 400
    if not query.strip():
        return jsonify({"error": "No query provided"}), 400
    if not isinstance(variables, dict):
        return jsonify({"error": "variables must be an object"}), 400

    digest = hashlib.sha256(query.encode("utf-8", errors="replace")).hexdigest()
    audit = {"length": len(query), "sha256": digest}

    # Limit query size to prevent abuse
    if len(query) > 10000:
        record_event("wiz.graphql_proxy", "wiz_query", digest[:16], details={**audit, "allowed": False, "reason": "too large"})
        return jsonify({"error": "Query too large (max 10000 chars)"}), 400

    problem = check_readonly_graphql(query)
    record_event("wiz.graphql_proxy", "wiz_query", digest[:16],
                 details={**audit, "allowed": problem is None, **({"reason": problem} if problem else {})})
    if problem:
        return jsonify({"error": "Only read-only queries are allowed"}), 403

    try:
        wiz = get_wiz_service()
        result = wiz._graphql(query, variables)
        return jsonify(result)
    except urllib.error.HTTPError as e:
        return _upstream_http_error(e, "graphql proxy")
    except Exception:
        _log.exception("Unexpected error in GraphQL proxy")
        return jsonify({"error": "Internal error"}), 502


@wiz_bp.route("/discover")
@require_role("admin")
def api_wizi_discover():
    """Discover available root query fields via introspection."""
    if not os.environ.get("WIZI_CLIENT_ID") or not os.environ.get("WIZI_CLIENT_SECRET"):
        return jsonify({"error": "Wizi integration not configured"}), 501
    try:
        wiz = get_wiz_service()
        summary = wiz.introspect_schema()
        return jsonify({"fields": summary})
    except Exception:
        _log.exception("Failed to introspect Wiz schema")
        return jsonify({"error": "Internal error"}), 502


@wiz_bp.route("/introspect-type")
@require_role("admin")
def api_wizi_introspect_type():
    """Introspect a specific GraphQL type or check root query fields.

    Query params:
      type=<TypeName>   — returns inputFields for an input type
      query=1           — returns all root query field names (to check if a query exists)
    """
    if not os.environ.get("WIZI_CLIENT_ID") or not os.environ.get("WIZI_CLIENT_SECRET"):
        return jsonify({"error": "Wizi integration not configured"}), 501

    type_name = request.args.get("type", "").strip()
    check_query = request.args.get("query", "")

    try:
        wiz = get_wiz_service()
        if check_query:
            # List all root query field names so the caller can check which exist
            q = "{ __schema { queryType { fields(includeDeprecated: true) { name } } } }"
            result = wiz._graphql(q)
            fields = result.get("data", {}).get("__schema", {}).get("queryType", {}).get("fields", [])
            return jsonify({"queryFields": [f["name"] for f in fields]})
        if type_name:
            if not re.fullmatch(r"[A-Za-z_][A-Za-z0-9_]*", type_name):
                return jsonify({"error": "Invalid type name"}), 400
            q = """
            query IntrospectType($typeName: String!) {
              __type(name: $typeName) {
                name kind
                inputFields {
                  name
                  type { name kind ofType { name kind ofType { name kind } } }
                }
              }
            }
            """
            result = wiz._graphql(q, {"typeName": type_name})
            return jsonify(result.get("data", {}))
        return jsonify({"error": "Provide ?type=TypeName or ?query=1"}), 400
    except Exception:
        _log.exception("Failed to introspect Wiz type")
        return jsonify({"error": "Internal error"}), 502


@wiz_bp.route("/issues", methods=["POST"])
@require_role("editor")
def api_wizi_issues():
    """Fetch findings from Wizi with optional filters and pagination."""
    if not os.environ.get("WIZI_CLIENT_ID") or not os.environ.get("WIZI_CLIENT_SECRET"):
        return jsonify({"error": "Wizi integration not configured"}), 501

    data = request.get_json(silent=True) or {}
    query_type = data.get("queryType", "issues")
    first = min(_safe_int(data.get("first"), 100), 500)
    after = data.get("after") or None
    severity = data.get("severity") or None
    status = data.get("status") or None
    project_id = data.get("project") or None
    subscription_id = data.get("subscription") or None
    subscription_wiz_id = (data.get("subscriptionWizId") or "").strip()
    subscription_external_id = (data.get("subscriptionExternalId") or "").strip()
    subscription_name = (data.get("subscriptionName") or "").strip()

    variables: Dict[str, Any] = {"first": first}
    if after:
        variables["after"] = after

    # Helper: ensure list
    def as_list(v):
        return v if isinstance(v, list) else [v]

    # Helper: wrap in {equals: [...]} for nested filter objects
    def eq_wrap(v):
        return {"equals": as_list(v)}

    # Resolve subscription search text → cloud account IDs
    wiz = get_wiz_service()
    resolved_sub_ids: list = []
    resolved_sub_ext_ids: list = []
    resolved_sub_names: list = []
    subscription_resolution_failed = False
    if subscription_id:
        if subscription_wiz_id:
            # Frontend already resolved the IDs from the subscription list — use directly
            resolved_sub_ids = [subscription_wiz_id]
            resolved_sub_ext_ids = [subscription_external_id] if subscription_external_id else []
            resolved_sub_names = [subscription_name] if subscription_name else []
        else:
            try:
                resolved = wiz.resolve_subscription(subscription_id)
                resolved_sub_ids = resolved["ids"]
                resolved_sub_ext_ids = resolved["externalIds"]
                resolved_sub_names = resolved["names"]

                # If still no results, mark as failed for user feedback
                if not resolved_sub_ids and not resolved_sub_ext_ids:
                    subscription_resolution_failed = True
            except Exception:
                _log.exception("Subscription resolution failed for %r", subscription_id)
                subscription_resolution_failed = True
                # Log error but continue - client-side filter will still apply

    filter_by: Dict[str, Any] = {}
    gql_root_key = None  # override for when gql root key differs from the HTTP response key

    if query_type == "configurationFindings":
        if severity:
            filter_by["severity"] = as_list(severity)
        if status:
            filter_by["result"] = as_list(status)
        if resolved_sub_ids:
            filter_by["resource"] = {"subscriptionId": resolved_sub_ids}
        if project_id:
            filter_by.setdefault("resource", {})["projectId"] = as_list(project_id)
        # configurationFindings: project filter via resource.projectId
        gql = WIZI_CONFIG_FINDINGS_QUERY
        root_key = "configurationFindings"

    elif query_type == "vulnerabilityFindings":
        if severity:
            filter_by["severity"] = as_list(severity)
        if status:
            filter_by["status"] = as_list(status)
        if resolved_sub_ext_ids:
            filter_by["subscriptionExternalId"] = resolved_sub_ext_ids
        if project_id:
            filter_by["projectIdV2"] = {"equals": as_list(project_id)}
        filter_by.update(VULN_ACTIONABLE_FILTERS)
        gql = WIZI_VULN_FINDINGS_QUERY
        root_key = "vulnerabilityFindings"

    elif query_type == "hostConfigurationRuleAssessments":
        if severity:
            filter_by["severity"] = as_list(severity)
        if status:
            filter_by["status"] = as_list(status)
        if resolved_sub_ids:
            filter_by["resource"] = {"subscriptionId": resolved_sub_ids}
        if project_id:
            filter_by.setdefault("resource", {})["projectId"] = as_list(project_id)
        # hostConfigurationRuleAssessments: project filter via resource.projectId
        gql = WIZI_HOST_CONFIG_QUERY
        root_key = "hostConfigurationRuleAssessments"

    elif query_type == "dataFindingsV2":
        if severity:
            filter_by["severity"] = eq_wrap(severity)
        if status:
            filter_by["status"] = eq_wrap(status)
        if resolved_sub_ext_ids:
            filter_by["graphEntityCloudAccount"] = {"equals": resolved_sub_ext_ids}
        if project_id:
            filter_by["projectId"] = as_list(project_id)
        gql = WIZI_DATA_FINDINGS_QUERY
        root_key = "dataFindingsV2"

    elif query_type == "secretInstances":
        if severity:
            filter_by["severity"] = eq_wrap(severity)
        if status:
            filter_by["status"] = eq_wrap(status)
        if resolved_sub_ext_ids:
            filter_by["cloudAccount"] = {"equals": resolved_sub_ext_ids}
        if project_id:
            filter_by["projectId"] = as_list(project_id)
        gql = WIZI_SECRET_INSTANCES_QUERY
        root_key = "secretInstances"

    elif query_type == "excessiveAccessFindings":
        if severity:
            filter_by["severity"] = eq_wrap(severity)
        if status:
            filter_by["status"] = eq_wrap(status)

        # Filter by scope.id.equals (discovered from Wiz browser dev tools)
        if resolved_sub_ids:
            filter_by["scope"] = {"id": {"equals": resolved_sub_ids}}

        if project_id:
            filter_by["project"] = as_list(project_id)

        gql = WIZI_EXCESSIVE_ACCESS_QUERY
        root_key = "excessiveAccessFindings"

    elif query_type == "networkExposures":
        if resolved_sub_ext_ids:
            filter_by["cloudAccount"] = resolved_sub_ext_ids
        if project_id:
            # networkExposures.projectId is a scalar String, not a list
            pid = project_id if isinstance(project_id, str) else project_id[0]
            filter_by["projectId"] = pid
        gql = WIZI_NETWORK_EXPOSURE_QUERY
        root_key = "networkExposures"

    elif query_type == "inventoryFindings":
        if severity:
            filter_by["severity"] = eq_wrap(severity)
        if status:
            filter_by["status"] = eq_wrap(status)
        if resolved_sub_ids:
            filter_by["resource"] = {"subscriptionId": {"equals": resolved_sub_ids}}
        if project_id:
            filter_by["projects"] = {"equals": as_list(project_id)}
        gql = WIZI_INVENTORY_FINDINGS_QUERY
        root_key = "inventoryFindings"

    elif query_type == "endOfLifeFindings":
        # EOL findings are vulnerabilityFindings with isEndOfLife=True
        filter_by["isEndOfLife"] = True
        if severity:
            filter_by["severity"] = as_list(severity)
        if status:
            filter_by["status"] = as_list(status)
        if resolved_sub_ext_ids:
            filter_by["subscriptionExternalId"] = resolved_sub_ext_ids
        if project_id:
            filter_by["projectIdV2"] = {"equals": as_list(project_id)}
        gql = WIZI_EOL_FINDINGS_QUERY
        root_key = "endOfLifeFindings"
        gql_root_key = "vulnerabilityFindings"

    elif query_type == "softwareSupplyChainFindings":
        # SoftwareSupplyChainFindingFilters: severity / status are {equals: [...]} wrappers (plain
        # lists = Wiz 400). No subscription scope field: narrowed after the fetch below.
        if severity:
            filter_by["severity"] = eq_wrap(severity)
        if status:
            filter_by["status"] = eq_wrap(status)
        if project_id:
            filter_by["project"] = {"equals": as_list(project_id)}
        gql = WIZI_SOFTWARE_SUPPLY_CHAIN_QUERY
        root_key = "softwareSupplyChainFindings"

    elif query_type == "malwareFindings":
        if severity:
            filter_by["severity"] = eq_wrap(severity)
        if status:
            filter_by["status"] = eq_wrap(status)
        if resolved_sub_ids:
            filter_by["cloudAccount"] = {"id": {"equals": resolved_sub_ids}}
        if project_id:
            filter_by["projectId"] = as_list(project_id)
        gql = WIZI_MALWARE_FINDINGS_QUERY
        root_key = "malwareFindings"

    else:
        # Default: issues
        if severity:
            filter_by["severity"] = as_list(severity)
        if status:
            filter_by["status"] = as_list(status)
        else:
            filter_by["status"] = ["OPEN", "IN_PROGRESS"]
        if project_id:
            filter_by["project"] = project_id if isinstance(project_id, list) else [project_id]
        if subscription_id:
            if resolved_sub_ids:
                filter_by["cloudAccountOrCloudOrganizationId"] = resolved_sub_ids
            else:
                filter_by.setdefault("relatedEntity", {})["subscriptionSearch"] = subscription_id
        gql = WIZI_ISSUES_QUERY
        root_key = "issues"

    if filter_by:
        variables["filterBy"] = filter_by

    try:
        # Use paginated fetch if no "after" cursor (i.e., not manual pagination)
        # This ensures we get ALL findings without 500 limit
        if after is None:
            # Fetch all findings with pagination handled automatically
            all_nodes = wiz.fetch_all_findings_paginated(query_type, filter_by if filter_by else None)
            if query_type == "softwareSupplyChainFindings" and subscription_id:
                all_nodes = narrow_ssc_to_subscription(all_nodes, resolved_sub_ext_ids, resolved_sub_names)

            response_data = {
                "queryType": query_type,
                root_key: {
                    "nodes": all_nodes,
                    "totalCount": len(all_nodes),
                    "pageInfo": {
                        "hasNextPage": False,
                        "endCursor": None
                    }
                }
            }
        else:
            # Manual pagination requested - use single page fetch
            result = wiz._graphql(gql, variables)
            if "errors" in result:
                errors = result["errors"] or []
                msg = errors[0].get("message", "GraphQL error") if errors else "GraphQL error"
                _log.error("Wiz GraphQL error for %s: %s", query_type, str(msg)[:400])
                return jsonify({"error": f"Wiz returned an error for {query_type}", "queryType": query_type}), 502

            response_data = {"queryType": query_type, root_key: result.get("data", {}).get(gql_root_key or root_key, {})}

        # Add warning if subscription resolution failed
        if subscription_resolution_failed:
            response_data["warning"] = f"Subscription '{subscription_id}' not found in cloud accounts. Results may be unfiltered."

        return jsonify(response_data)
    except WizFilterRejectedError as e:
        return jsonify({"error": str(e), "queryType": query_type}), 502
    except urllib.error.HTTPError as e:
        return _upstream_http_error(e, query_type)
    except Exception:
        _log.exception("Unexpected error in api_wizi_issues")
        return jsonify({"error": "Internal error"}), 502



@wiz_bp.route("/bulk-fetch-single", methods=["POST"])
@require_role("editor")
def api_wizi_bulk_fetch_single():
    """Fetch findings for a single query type (used for progress tracking)."""
    if not os.environ.get("WIZI_CLIENT_ID") or not os.environ.get("WIZI_CLIENT_SECRET"):
        return jsonify({"error": "Wizi integration not configured"}), 501

    data = request.get_json(silent=True) or {}
    subscription = (data.get("subscription") or "").strip()
    query_type = (data.get("queryType") or "").strip()
    subscription_wiz_id = (data.get("subscriptionWizId") or "").strip()
    subscription_external_id = (data.get("subscriptionExternalId") or "").strip()
    subscription_name = (data.get("subscriptionName") or "").strip()

    if not subscription:
        return jsonify({"error": "יש להזין שם Subscription"}), 400

    if not query_type or query_type not in QUERY_TYPE_MAP:
        return jsonify({"error": f"Invalid query type: {query_type}"}), 400

    try:
        # --- Resolve subscription name → cloud account UUIDs + externalIds ---
        wiz = get_wiz_service()
        if subscription_wiz_id:
            # Frontend already resolved the IDs from the subscription list — use directly
            resolved = {
                "ids": [subscription_wiz_id],
                "externalIds": [subscription_external_id] if subscription_external_id else [],
                "names": [subscription_name] if subscription_name else [],
            }
        else:
            resolved = wiz.resolve_subscription(subscription)
        resolved_sub_ids = resolved["ids"]
        resolved_sub_ext_ids = resolved["externalIds"]
        resolved_sub_names = resolved["names"]

        # --- Fetch single query type ---
        filter_by = build_bulk_filter(
            query_type, resolved_sub_ids, resolved_sub_ext_ids, resolved_sub_names,
            vuln_filters=VULN_ACTIONABLE_FILTERS,
        )

        all_nodes = wiz.fetch_all_findings_paginated(query_type, filter_by)
        if query_type == "softwareSupplyChainFindings":
            all_nodes = narrow_ssc_to_subscription(all_nodes, resolved_sub_ext_ids, resolved_sub_names)

        return jsonify({
            "result": {
                "nodes": all_nodes,
                "totalCount": len(all_nodes),
            },
            "resolvedSubscription": resolved,
        })
    except WizFilterRejectedError as e:
        # Fail closed (audit M8): never fall back to an unfiltered, tenant-wide fetch.
        _log.error("Wiz rejected the filter in bulk fetch for %s", query_type)
        return jsonify({"error": str(e), "queryType": query_type}), 502
    except urllib.error.HTTPError as e:
        return _upstream_http_error(e, query_type)
    except (urllib.error.URLError, ConnectionError, TimeoutError) as e:
        _log.error("Wiz upstream error in bulk fetch: %s", e)
        return jsonify({"error": "Upstream Wiz API error"}), 502
    except RuntimeError as e:
        msg = str(e)
        if msg.startswith("Wiz 400"):
            _log.error("Wiz answered HTTP 400 for %s in bulk fetch: %s", query_type, msg[:400])
            return jsonify({"error": f"Wiz request failed (HTTP 400) for {query_type}", "queryType": query_type}), 502
        if msg.startswith("GraphQL error"):
            # Wiz itself answered with an error (e.g. its generic "internal error" + request id): a 502, not our 500,
            # so the UI says "Wiz failed" and the message carries Wiz's request id for support.
            _log.error("Wiz answered an error for %s in bulk fetch: %s", query_type, msg[:400])
            # Only the request id is forwarded (support reference); the rest of Wiz's text stays in the log (audit L11).
            rid = re.search(r"request id:?\s*([A-Za-z0-9._-]{1,64})", msg, re.IGNORECASE)
            detail = f" (request id: {rid.group(1)})" if rid else ""
            return jsonify({"error": f"Wiz error ({query_type}){detail}", "queryType": query_type}), 502
        _log.exception("Unexpected error in api_wizi_bulk_fetch_single")
        return jsonify({"error": "Internal error"}), 500
    except Exception:
        _log.exception("Unexpected error in api_wizi_bulk_fetch_single")
        return jsonify({"error": "Internal error"}), 500


@wiz_bp.route("/find-by-id", methods=["POST"])
@require_role("editor")
def api_wizi_find_by_id():
    """Fetch findings from Wizi by ID or rule ID. Returns paginated results for user selection."""
    if not os.environ.get("WIZI_CLIENT_ID") or not os.environ.get("WIZI_CLIENT_SECRET"):
        return jsonify({"error": "Wizi integration not configured"}), 501

    data = request.get_json(silent=True) or {}
    finding_id = (data.get("id") or "").strip()
    subscription_filter = (data.get("subscription") or "").strip()
    subscription_wiz_id = (data.get("subscriptionWizId") or "").strip()
    subscription_external_id = (data.get("subscriptionExternalId") or "").strip()
    subscription_name = (data.get("subscriptionName") or "").strip()
    page_size = min(_safe_int(data.get("pageSize"), 5), 500)
    page = _safe_int(data.get("page"), 0)
    if not finding_id:
        return jsonify({"error": "No finding ID provided"}), 400

    # Resolve subscription text → cloud account IDs (if provided)
    wiz = get_wiz_service()
    resolved_sub_ids: list = []
    resolved_sub_ext_ids: list = []
    resolved_sub_names: list = []

    if subscription_filter:
        if subscription_wiz_id:
            # Frontend already resolved the IDs from the subscription list — use directly
            resolved_sub_ids = [subscription_wiz_id]
            resolved_sub_ext_ids = [subscription_external_id] if subscription_external_id else []
            resolved_sub_names = [subscription_name] if subscription_name else []
        else:
            resolved = wiz.resolve_subscription(subscription_filter)
            resolved_sub_ids = resolved["ids"]
            resolved_sub_ext_ids = resolved["externalIds"]
            resolved_sub_names = resolved["names"]

    queries = [
        ("issues", "issues", WIZI_ISSUES_QUERY),
        ("configurationFindings", "configurationFindings", WIZI_CONFIG_FINDINGS_QUERY),
        ("vulnerabilityFindings", "vulnerabilityFindings", WIZI_VULN_FINDINGS_QUERY),
        ("hostConfigurationRuleAssessments", "hostConfigurationRuleAssessments", WIZI_HOST_CONFIG_QUERY),
        ("dataFindingsV2", "dataFindingsV2", WIZI_DATA_FINDINGS_QUERY),
        ("secretInstances", "secretInstances", WIZI_SECRET_INSTANCES_QUERY),
        ("excessiveAccessFindings", "excessiveAccessFindings", WIZI_EXCESSIVE_ACCESS_QUERY),
        ("networkExposures", "networkExposures", WIZI_NETWORK_EXPOSURE_QUERY),
        ("inventoryFindings", "inventoryFindings", WIZI_INVENTORY_FINDINGS_QUERY),
        ("endOfLifeFindings", "vulnerabilityFindings", WIZI_EOL_FINDINGS_QUERY),
        ("softwareSupplyChainFindings", "softwareSupplyChainFindings", WIZI_SOFTWARE_SUPPLY_CHAIN_QUERY),
        ("malwareFindings", "malwareFindings", WIZI_MALWARE_FINDINGS_QUERY),
    ]

    def _add_sub_filter(filter_by: dict, qt: str) -> dict:
        if not subscription_filter:
            return filter_by
        if qt == "issues":
            # Prefer resolved cloud account IDs (exact match) over free-text search
            if resolved_sub_ids:
                filter_by["cloudAccountOrCloudOrganizationId"] = resolved_sub_ids
            else:
                filter_by.setdefault("relatedEntity", {})["subscriptionSearch"] = subscription_filter
        elif qt == "configurationFindings" and resolved_sub_ids:
            filter_by["resource"] = {"subscriptionId": resolved_sub_ids}
        elif qt == "vulnerabilityFindings" and resolved_sub_ext_ids:
            filter_by["subscriptionExternalId"] = resolved_sub_ext_ids
        elif qt == "hostConfigurationRuleAssessments" and resolved_sub_ids:
            filter_by["resource"] = {"subscriptionId": resolved_sub_ids}
        elif qt == "dataFindingsV2" and resolved_sub_ext_ids:
            filter_by["graphEntityCloudAccount"] = {"equals": resolved_sub_ext_ids}
        elif qt == "secretInstances" and resolved_sub_ext_ids:
            filter_by["cloudAccount"] = {"equals": resolved_sub_ext_ids}
        elif qt == "networkExposures" and resolved_sub_ext_ids:
            filter_by["cloudAccount"] = resolved_sub_ext_ids
        elif qt == "inventoryFindings" and resolved_sub_ids:
            filter_by["resource"] = {"subscriptionId": {"equals": resolved_sub_ids}}
        elif qt == "endOfLifeFindings" and resolved_sub_ext_ids:
            filter_by["subscriptionExternalId"] = resolved_sub_ext_ids
        elif qt == "malwareFindings" and resolved_sub_ids:
            filter_by["cloudAccount"] = {"id": {"equals": resolved_sub_ids}}

        return filter_by

    def _client_side_sub_filter(nodes: list) -> list:
        if not subscription_filter or not nodes:
            return nodes

        # If we resolved actual subscription names, use those for exact matching
        if resolved_sub_names:
            resolved_lower = [n.lower() for n in resolved_sub_names]

            def matches(node: dict) -> bool:
                names = []
                names.append((node.get("entitySnapshot") or {}).get("subscriptionName", ""))
                res = node.get("resource") or {}
                res_sub = res.get("subscription") or {}
                names.append(res_sub.get("name", ""))
                ca = node.get("cloudAccount") or res.get("cloudAccount") or {}
                names.append(ca.get("name", ""))
                principal_ca = (node.get("principal") or {}).get("cloudAccount") or {}
                names.append(principal_ca.get("name", ""))
                return any(n.lower() in resolved_lower for n in names if n)

            return [n for n in nodes if matches(n)]

        # Fallback: token-based fuzzy matching from user input
        needle = subscription_filter.lower()
        tokens = [needle]
        parts = [p.lower() for p in subscription_filter.replace("_", "-").split("-") if len(p) >= 4]
        skip = {"aws", "dev", "prod", "stg", "test", "gcp", "azure"}
        tokens.extend([p for p in parts if p not in skip])

        def matches_fuzzy(node: dict) -> bool:
            names = []
            names.append((node.get("entitySnapshot") or {}).get("subscriptionName", ""))
            res = node.get("resource") or {}
            res_sub = res.get("subscription") or {}
            names.append(res_sub.get("name", ""))
            ca = node.get("cloudAccount") or res.get("cloudAccount") or {}
            names.append(ca.get("name", ""))
            principal_ca = (node.get("principal") or {}).get("cloudAccount") or {}
            names.append(principal_ca.get("name", ""))
            combined = " ".join(n.lower() for n in names if n)
            if not combined:
                return False
            return any(t in combined for t in tokens)

        return [n for n in nodes if matches_fuzzy(n)]

    def _paginate(all_nodes: list, qt: str, total: int) -> dict:
        """Return a page of results with metadata."""
        start = page * page_size
        page_nodes = all_nodes[start:start + page_size]
        return {
            "queryType": qt,
            "nodes": page_nodes,
            "total": total,
            "page": page,
            "pageSize": page_size,
            "hasMore": (start + page_size) < total,
        }

    # Strategy 1: Direct ID filter (works for finding UUIDs)
    for qt, root_key, gql in queries:
        try:
            filter_by: Dict[str, Any] = {"id": finding_id}
            if qt == "endOfLifeFindings":
                filter_by["isEndOfLife"] = True
            filter_by = _add_sub_filter(filter_by, qt)
            variables: Dict[str, Any] = {"first": 1, "filterBy": filter_by}
            result = wiz._graphql(gql, variables)
            if "errors" in result:
                continue
            nodes = result.get("data", {}).get(root_key, {}).get("nodes", [])
            if nodes:
                return jsonify({"queryType": qt, "nodes": nodes, "total": 1, "page": 0, "pageSize": page_size, "hasMore": False})
        except Exception:
            continue

    # For rule-based strategies, fetch more results and filter
    fetch_limit = max(50, (page + 1) * page_size + page_size)

    # Strategy 2: Search by rule ID — issues use sourceRule filter
    try:
        filter_by = {"sourceRule": {"id": [finding_id]}}
        filter_by = _add_sub_filter(filter_by, "issues")
        variables = {"first": fetch_limit, "filterBy": filter_by}
        result = wiz._graphql(WIZI_ISSUES_QUERY, variables)
        nodes = result.get("data", {}).get("issues", {}).get("nodes", [])
        if nodes:
            filtered = _client_side_sub_filter(nodes) if subscription_filter else nodes
            if filtered:
                return jsonify(_paginate(filtered, "issues", len(filtered)))
    except Exception:
        pass

    # Strategy 3: Search config findings by rule ID
    try:
        filter_by = {"rule": {"id": [finding_id]}}
        filter_by = _add_sub_filter(filter_by, "configurationFindings")
        variables = {"first": fetch_limit, "filterBy": filter_by}
        result = wiz._graphql(WIZI_CONFIG_FINDINGS_QUERY, variables)
        nodes = result.get("data", {}).get("configurationFindings", {}).get("nodes", [])
        if nodes:
            filtered = _client_side_sub_filter(nodes) if subscription_filter else nodes
            if filtered:
                return jsonify(_paginate(filtered, "configurationFindings", len(filtered)))
    except Exception:
        pass

    # Strategy 4: Search host config by rule ID
    try:
        filter_by = {"ruleV2": {"id": {"equals": [finding_id]}}}
        filter_by = _add_sub_filter(filter_by, "hostConfigurationRuleAssessments")
        variables = {"first": fetch_limit, "filterBy": filter_by}
        result = wiz._graphql(WIZI_HOST_CONFIG_QUERY, variables)
        nodes = result.get("data", {}).get("hostConfigurationRuleAssessments", {}).get("nodes", [])
        if nodes:
            filtered = _client_side_sub_filter(nodes) if subscription_filter else nodes
            if filtered:
                return jsonify(_paginate(filtered, "hostConfigurationRuleAssessments", len(filtered)))
    except Exception:
        pass

    # Strategy 5: Search by rule shortId (e.g. EC2-005, Custom-Rule-140)
    # Two-step: resolve shortId → rule UUID, then search config findings by rule UUID
    try:
        rule_lookup = wiz._graphql(
            CLOUD_CONFIG_RULES_QUERY,
            {"first": 100, "filterBy": {"shortId": {"equals": [finding_id]}}}
        )
        rule_nodes = rule_lookup.get("data", {}).get("cloudConfigurationRules", {}).get("nodes", [])
        if rule_nodes:
            rule_uuids = [r["id"] for r in rule_nodes]
            filter_by = {"rule": {"id": rule_uuids}}
            filter_by = _add_sub_filter(filter_by, "configurationFindings")
            variables = {"first": fetch_limit, "filterBy": filter_by}
            result = wiz._graphql(WIZI_CONFIG_FINDINGS_QUERY, variables)
            nodes = result.get("data", {}).get("configurationFindings", {}).get("nodes", [])
            if nodes:
                filtered = _client_side_sub_filter(nodes) if subscription_filter else nodes
                if filtered:
                    return jsonify(_paginate(filtered, "configurationFindings", len(filtered)))
    except Exception:
        pass

    # Strategy 6: Free-text search via issues (catches partial matches)
    try:
        filter_by = {"search": finding_id}
        filter_by = _add_sub_filter(filter_by, "issues")
        variables = {"first": fetch_limit, "filterBy": filter_by}
        result = wiz._graphql(WIZI_ISSUES_QUERY, variables)
        nodes = result.get("data", {}).get("issues", {}).get("nodes", [])
        if nodes:
            filtered = _client_side_sub_filter(nodes) if subscription_filter else nodes
            if filtered:
                return jsonify(_paginate(filtered, "issues", len(filtered)))
    except Exception:
        pass

    return jsonify({"error": "Finding not found", "id": finding_id}), 404


# 'path' is legacy (plain path rules created before title_path existed); the UI now offers title_path
# 'title_namespace' (pod findings: the namespace is embedded in resource.providerId) is the third pair field.
# Pair fields and their second-pattern key are defined ONCE, in exclude_matching.PAIR_KEYS (the pipeline matcher).
from backend.services.exclude_matching import PAIR_KEYS as _PAIR_KEYS  # noqa: E402
_VALID_FIELDS    = {'title', 'category', 'path'} | set(_PAIR_KEYS)
_VALID_OPERATORS = {'startsWith', 'contains', 'regex'}


def _pattern_problem(field: str, pattern: str, operator: str = None):
    """Return (code, message) for an invalid field/pattern combination, else None.

    The machine `code` is additive: the legacy UI keeps reading the `error` sentence (BL-63).

    A 'title_resource' / 'title_path' / 'title_namespace' rule stores its patterns as JSON in the single pattern
    column: {"title": "...", "resource"|"path"|"namespace": X}. X is either one non-empty string (legacy: uses the
    rule's operator) or a list of 1..20 {"operator": ..., "value": ...} objects, each with its OWN operator (a finding
    matches when ANY value matches). The title always uses the rule's operator. A plain rule is capped at 500
    characters, a pair rule's whole JSON at 4000 (the column is Text), and every single value at 500.

    BL-37: every regex pattern (the title, and each value whose operator is regex) must pass the same static
    validator the server-side pipeline matcher uses (compile + ReDoS/dialect checks).
    """
    from backend.services.exclude_matching import (
        MAX_PAIR_PATTERN_LEN, MAX_PATTERN_LEN, pair_second_values, regex_error)
    if not pattern:
        return 'pattern_empty', 'pattern must be non-empty'
    pair = field in _PAIR_KEYS
    if len(pattern) > (MAX_PAIR_PATTERN_LEN if pair else MAX_PATTERN_LEN):
        return 'pattern_too_long', f'pattern must be ≤{MAX_PAIR_PATTERN_LEN if pair else MAX_PATTERN_LEN} characters'
    checks = [(operator, pattern)]            # (operator, text) of every pattern that must be valid
    if pair:
        second = _PAIR_KEYS[field]
        try:
            parts = json.loads(pattern)
        except ValueError:
            parts = None
        values = pair_second_values(parts.get(second)) if isinstance(parts, dict) and set(parts) == {'title', second} else None
        if (values is None or not isinstance(parts.get('title'), str) or not parts['title'].strip()
                or not all(value.strip() for _op, value in values)):
            return 'pair_malformed', (f'{field} pattern must be {{"title": ..., "{second}": ...}} with both non-empty; '
                                      f'"{second}" is a string or a list of up to 20 {{"operator", "value"}} objects')
        if len(parts['title']) > MAX_PATTERN_LEN or any(len(value) > MAX_PATTERN_LEN for _op, value in values):
            return 'pattern_too_long', f'the title and each value must be ≤{MAX_PATTERN_LEN} characters'
        checks = [(operator, parts['title'])] + [(op or operator, value) for op, value in values]
    for op, text in checks:
        if op == 'regex' and regex_error(text):
            return 'regex_unsafe', 'ביטוי רגולרי לא תקין או לא בטוח (קינון כמתים, חלופות תחת כמת, הסתכלות/הפניה לאחור או יותר מדי כמתים); פשטו את הביטוי'
    return None


def _pattern_error(field: str, pattern: str, operator: str = None):
    """Return an error message for an invalid field/pattern combination, else None."""
    problem = _pattern_problem(field, pattern, operator)
    return problem[1] if problem else None


def _find_duplicate(field: str, operator: str, pattern: str, exclude_id=None):
    """An existing rule (active or not) with the same field + operator + pattern, ignoring case.

    Matching is case-insensitive, so 'Dynatrace' and 'dynatrace' are the same rule.
    """
    wanted = _canonical_pattern(field, operator, pattern)
    for r in ExcludeRule.query.filter_by(field=field, operator=operator).all():
        if r.id != exclude_id and _canonical_pattern(field, operator, r.pattern or '') == wanted:
            return r
    return None


def _canonical_pattern(field: str, operator: str, pattern: str):
    """Identity of a rule's pattern for duplicate detection (case-insensitive).

    A pair rule is compared by its PARSED content, so the legacy string form, a one-element list on the rule's operator,
    other key order or spacing are the same rule; the order of several values still matters. Anything unparseable falls
    back to the plain lower-cased text."""
    text = pattern.strip().lower()
    if field in _PAIR_KEYS:
        from backend.services.exclude_matching import _parse_pair
        pair = _parse_pair(pattern, _PAIR_KEYS[field])
        if pair:
            return (pair[0].strip().lower(), tuple(((op or operator), v.strip().lower()) for op, v in pair[1]))
    return text


def _duplicate_response(rule: ExcludeRule):
    return jsonify({'error': 'duplicate', 'code': 'duplicate', 'rule': _rule_to_dict(rule)}), 409


def _rule_audit_state(rule: ExcludeRule) -> dict:
    """BL-16: compact before/after snapshot of an exclude rule."""
    return {'field': rule.field, 'operator': rule.operator, 'pattern': rule.pattern, 'active': rule.active}


def _rule_to_dict(rule: ExcludeRule) -> dict:
    return {
        'id':         rule.id,
        'field':      rule.field,
        'operator':   rule.operator,
        'pattern':    rule.pattern,
        'active':     rule.active,
        'created_at': rule.created_at.isoformat() if rule.created_at else None,
    }


@wiz_bp.route('/exclude-rules', methods=['GET'])
@require_role('viewer')
def api_exclude_rules_list():
    """Return all exclude rules."""
    try:
        rules = ExcludeRule.query.order_by(ExcludeRule.id).all()
        return jsonify({'rules': [_rule_to_dict(r) for r in rules]})
    except SQLAlchemyError:
        _log.exception("Failed to list exclude rules")
        return jsonify({'error': 'Internal error'}), 500


@wiz_bp.route('/exclude-rules', methods=['POST'])
@require_role('editor')
def api_exclude_rules_create():
    """Create a new exclude rule."""
    data = request.get_json(silent=True) or {}
    field    = (data.get('field') or '').strip()
    operator = (data.get('operator') or '').strip()
    pattern  = (data.get('pattern') or '').strip()
    active   = bool(data.get('active', True))

    if field not in _VALID_FIELDS:
        return jsonify({'error': f"field must be one of {sorted(_VALID_FIELDS)}", 'code': 'rule_bad_field'}), 400
    if operator not in _VALID_OPERATORS:
        return jsonify({'error': f"operator must be one of {sorted(_VALID_OPERATORS)}", 'code': 'rule_bad_operator'}), 400
    problem = _pattern_problem(field, pattern, operator)
    if problem:
        return jsonify({'error': problem[1], 'code': problem[0]}), 400

    dup = _find_duplicate(field, operator, pattern)
    if dup is not None:
        return _duplicate_response(dup)

    try:
        rule = ExcludeRule(field=field, operator=operator, pattern=pattern, active=active)
        db.session.add(rule)
        db.session.commit()
        record_event('exclude_rule.create', 'exclude_rule', rule.id,
                     details={'after': _rule_audit_state(rule)})
        return jsonify({'rule': _rule_to_dict(rule)}), 201
    except SQLAlchemyError:
        db.session.rollback()
        _log.exception("Failed to create exclude rule")
        return jsonify({'error': 'Internal error'}), 500


@wiz_bp.route('/exclude-rules/<int:rule_id>', methods=['PUT'])
@require_role('editor')
def api_exclude_rules_update(rule_id: int):
    """Update an existing exclude rule."""
    rule = db.session.get(ExcludeRule, rule_id)
    if rule is None:
        return jsonify({'error': 'Rule not found'}), 404

    data = request.get_json(silent=True) or {}
    before = _rule_audit_state(rule)

    if 'field' in data:
        field = (data['field'] or '').strip()
        if field not in _VALID_FIELDS:
            return jsonify({'error': f"field must be one of {sorted(_VALID_FIELDS)}", 'code': 'rule_bad_field'}), 400
        rule.field = field

    if 'operator' in data:
        operator = (data['operator'] or '').strip()
        if operator not in _VALID_OPERATORS:
            return jsonify({'error': f"operator must be one of {sorted(_VALID_OPERATORS)}", 'code': 'rule_bad_operator'}), 400
        rule.operator = operator

    if 'pattern' in data:
        rule.pattern = (data['pattern'] or '').strip()

    problem = _pattern_problem(rule.field, rule.pattern, rule.operator)
    if problem:
        db.session.rollback()
        return jsonify({'error': problem[1], 'code': problem[0]}), 400
    dup = _find_duplicate(rule.field, rule.operator, rule.pattern, exclude_id=rule.id)
    if dup is not None:
        db.session.rollback()
        return _duplicate_response(dup)

    if 'active' in data:
        rule.active = bool(data['active'])

    after = _rule_audit_state(rule)
    try:
        db.session.commit()
        if before != after:
            only_active = {k for k in after if before[k] != after[k]} == {'active'}
            record_event('exclude_rule.toggle' if only_active else 'exclude_rule.update',
                         'exclude_rule', rule.id, details={'before': before, 'after': after})
        return jsonify({'rule': _rule_to_dict(rule)})
    except SQLAlchemyError:
        db.session.rollback()
        _log.exception("Failed to update exclude rule %d", rule_id)
        return jsonify({'error': 'Internal error'}), 500


@wiz_bp.route('/exclude-rules/<int:rule_id>', methods=['DELETE'])
@require_role('editor')
def api_exclude_rules_delete(rule_id: int):
    """Delete an exclude rule."""
    rule = db.session.get(ExcludeRule, rule_id)
    if rule is None:
        return jsonify({'error': 'Rule not found'}), 404

    try:
        before = _rule_audit_state(rule)
        db.session.delete(rule)
        db.session.commit()
        record_event('exclude_rule.delete', 'exclude_rule', rule_id, details={'before': before})
        return jsonify({'deleted': rule_id})
    except SQLAlchemyError:
        db.session.rollback()
        _log.exception("Failed to delete exclude rule %d", rule_id)
        return jsonify({'error': 'Internal error'}), 500


_DEFAULT_IGNORE_NOTE = "Marked as ignored via CSPM Report Builder"
_MAX_IGNORE_REASON = 1000

_UUID_RE = re.compile(
    r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
    re.IGNORECASE,
)

# Finding types that use { id, patch: { status, resolutionReason, note } }
_PATCH_IGNORE = {
    "configurationFindings":            IGNORE_CONFIG_FINDING_MUTATION,
    "vulnerabilityFindings":            IGNORE_VULN_FINDING_MUTATION,
    "endOfLifeFindings":                IGNORE_VULN_FINDING_MUTATION,
    "hostConfigurationRuleAssessments": IGNORE_HOST_CONFIG_MUTATION,
    "inventoryFindings":                IGNORE_INVENTORY_FINDING_MUTATION,
    "softwareSupplyChainFindings":      IGNORE_SSC_FINDING_MUTATION,
    "excessiveAccessFindings":          IGNORE_EXCESSIVE_ACCESS_MUTATION,
}

# Finding types that use flat { id, status, resolutionReason[, note] }
# Value: (mutation, include_note_field)
_FLAT_IGNORE = {
    "dataFindingsV2":  (IGNORE_DATA_FINDING_MUTATION, True),
    "secretInstances": (IGNORE_SECRET_INSTANCE_MUTATION, False),  # no note field in schema
}

# Explicit allowlist of all queryType values accepted by api_wizi_ignore_issue.
# "networkExposures" has no Wiz mutation and returns notSupported, but is a
# valid client value — any other string is rejected with 400.
_ALLOWED_QUERY_TYPES = {"issues", "networkExposures"} | set(_PATCH_IGNORE) | set(_FLAT_IGNORE)


@wiz_bp.route("/ignore-issue", methods=["POST"])
@require_role("editor")
def api_wizi_ignore_issue():
    """Reject/ignore a Wiz finding by setting its status to REJECTED.

    Dispatches to the correct Wiz mutation based on queryType.
    networkExposures has no mutation in the Wiz schema — returns notSupported.

    Accepts JSON: { issueId: "<uuid>", reason: "<optional text>", queryType: "<type>" }
    """
    if not os.environ.get("WIZI_CLIENT_ID") or not os.environ.get("WIZI_CLIENT_SECRET"):
        return jsonify({"error": "Wizi integration not configured"}), 501

    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "JSON object expected"}), 400
    issue_id = str(data.get("issueId") or "").strip()
    reason = str(data.get("reason") or "").strip()
    query_type = str(data.get("queryType") or "issues").strip()

    if not issue_id:
        return jsonify({"error": "issueId is required"}), 400
    if not _UUID_RE.match(issue_id):
        return jsonify({"error": "issueId must be a valid UUID"}), 400
    if query_type not in _ALLOWED_QUERY_TYPES:
        return jsonify({"error": f"Unknown queryType: {query_type}"}), 400
    if len(reason) > _MAX_IGNORE_REASON:
        return jsonify({"error": f"reason must be at most {_MAX_IGNORE_REASON} characters"}), 400

    try:
        wiz = get_wiz_service()

        if query_type == "issues":
            mutation = REJECT_ISSUE_MUTATION
            variables = {"input": {
                "ids": [issue_id],
                "patch": {
                    "status": "REJECTED",
                    "note": reason or _DEFAULT_IGNORE_NOTE,
                }
            }}

        elif query_type in _PATCH_IGNORE:
            mutation = _PATCH_IGNORE[query_type]
            variables = {"input": {
                "id": issue_id,
                "patch": {
                    "status": "REJECTED",
                    "resolutionReason": "RISK_ACCEPTED",
                    "note": reason or _DEFAULT_IGNORE_NOTE,
                }
            }}

        elif query_type in _FLAT_IGNORE:
            mutation, include_note = _FLAT_IGNORE[query_type]
            inp: Dict[str, Any] = {
                "id": issue_id,
                "status": "REJECTED",
                "resolutionReason": "RISK_ACCEPTED",
            }
            if include_note:
                inp["note"] = reason or _DEFAULT_IGNORE_NOTE
            variables = {"input": inp}

        else:
            # networkExposures — Wiz has no mutation for this type
            return jsonify({
                "notSupported": True,
                "queryType": query_type,
                "message": "Network Exposures אינם ניתנים להחרגה דרך API. נהל מ-Wiz Portal.",
            })

        audit = {"queryType": query_type, "issueId": issue_id, "reason": reason[:500]}
        result = wiz._graphql(mutation, variables)
        if "errors" in result:
            errors = result.get("errors") or []
            msg = errors[0].get("message", "GraphQL error") if errors else "GraphQL error"
            _log.error("Wiz rejected ignore of %s %s: %s", query_type, issue_id, str(msg)[:400])
            record_event("wiz.ignore_issue", "wiz_finding", issue_id, details={**audit, "ok": False})
            return jsonify({"error": "Wiz rejected the request"}), 502

        record_event("wiz.ignore_issue", "wiz_finding", issue_id, details={**audit, "ok": True})
        return jsonify({"success": True, "issueId": issue_id})

    except urllib.error.HTTPError as e:
        record_event("wiz.ignore_issue", "wiz_finding", issue_id,
                     details={"queryType": query_type, "issueId": issue_id, "reason": reason[:500], "ok": False,
                              "httpStatus": e.code})
        return _upstream_http_error(e, "ignore-issue")
    except Exception:
        _log.exception("Unexpected error in api_wizi_ignore_issue")
        return jsonify({"error": "Internal error"}), 502

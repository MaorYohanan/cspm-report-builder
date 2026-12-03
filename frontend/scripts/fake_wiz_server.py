"""Fake-Wiz launcher for the Phase 6 real-browser check (`frontend/scripts/check-phase6-live.mjs`).

It runs the REAL Flask app (`app.py`, unchanged) with a FAKE Wiz service plugged in, so the Wiz import screens can be driven end to end without Wiz,
without credentials and without any network. NOTHING under `backend/` or `app.py` is edited: the launcher only sets environment variables, imports `app`,
and assigns `backend.routes.wiz._wiz_service` (the route module's own lazy-singleton slot, see `get_wiz_service()`).

The check script copies this file and `wiz_fixture_synth.py` (the SYNTHETIC node builders; nothing recorded, nothing real) into a TEMP directory next to a
copy of the app and a copy of the database, then starts it with its own port. It is never run against the repository tree or the real database.

Environment (all optional):
  PORT                 listen port (the script uses 8768 and neighbours; never 8080)
  FAKE_WIZ_MODE        ok (default)  fake Wiz plugged in, WIZI_* set to obviously fake values (Wiz counts as configured)
                       unconfigured  no WIZI_* at all: /status says enabled:false, the other routes answer 501
                       unreachable   configured, but the REAL WizService is kept and every network call fails: /status says "Connection failed", routes 502/500
  FAKE_WIZ_AI          1 = GEMINI_API_KEY is a fake value and the Gemini service is replaced by a canned one (health says ai_enabled); default: AI off
  FAKE_WIZ_CTL         path of a JSON control file re-read on EVERY request / call (default: <dir>/fake_wiz_ctl.json). Keys:
                         force429 (bool)  the app's own limiter answers 429 to every POST/DELETE/PATCH (the same response path as a real overrun)
                         ai (bool)        override of the `ai_enabled` flag of /api/health (the routes keep working: only the capability flag flips)
                         gen (int)        bumping it resets the per-type failure counters
  FAKE_WIZ_LOG         path of a JSON-lines file that records every call the app made to "Wiz" (type, filter sent, answer size): the script reads it to prove
                       WHAT was asked (e.g. configurationFindings carries `result`, softwareSupplyChainFindings no filter at all)
  FAKE_WIZ_VIEWER_EMAIL / FAKE_WIZ_COOKIE_FILE   OAuth-mode helper: creates that user as a VIEWER in the (temp) database and writes a signed session cookie
                       value to the file (the script also sets GOOGLE_CLIENT_ID=fake-oauth-client, SECRET_KEY and SECURE_COOKIES=0 for that process)

Sentinel subscriptions of the fake account list (they mirror the data of `sub-001`, which is why they have rows):
  sub-fail     the FIRST fetch of vulnerabilityFindings fails with 502 (URLError) and the first of hostConfigurationRuleAssessments with 500; a retry works
  sub-slow     every fetch takes 2.5 s (so the script can cancel a run in the middle)
  any free text that matches no account (e.g. `sub-404`) resolves to nothing: the server adds its "not found, may be unfiltered" warning.
"""
from __future__ import annotations

import json
import os
import re
import socket
import sys
import threading
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

MODE = os.environ.get("FAKE_WIZ_MODE", "ok")
AI_ON = os.environ.get("FAKE_WIZ_AI", "0") == "1"
CTL_FILE = os.environ.get("FAKE_WIZ_CTL", os.path.join(HERE, "fake_wiz_ctl.json"))
LOG_FILE = os.environ.get("FAKE_WIZ_LOG", os.path.join(HERE, "fake_wiz_calls.jsonl"))
PORT = int(os.environ.get("PORT", "8768"))
if PORT == 8080:
    raise SystemExit("refusing to listen on 8080 (the user's own app)")

# ------------------------------------------------------------------------------------------------------------------------------------ no network at all
_LOOPBACK = {"127.0.0.1", "localhost", "::1", "", "0.0.0.0", None}


def _blocked(*_a, **_k):
    raise urllib.error.URLError("network disabled by fake_wiz_server.py (Phase 6 check)")


def _host_of(address) -> object:
    return address[0] if isinstance(address, tuple) and address else address


_real_getaddrinfo = socket.getaddrinfo
_real_connect = socket.socket.connect
_real_connect_ex = socket.socket.connect_ex


def _guard_getaddrinfo(host, *a, **k):
    if host not in _LOOPBACK and not str(host).startswith("127."):
        raise OSError(f"network disabled: DNS lookup of {host!r} refused")
    return _real_getaddrinfo(host, *a, **k)


def _guard_connect(self, address):
    host = _host_of(address)
    if self.family != getattr(socket, "AF_UNIX", -1) and host not in _LOOPBACK and not str(host).startswith("127."):
        raise OSError(f"network disabled: connect to {host!r} refused")
    return _real_connect(self, address)


def _guard_connect_ex(self, address):
    host = _host_of(address)
    if self.family != getattr(socket, "AF_UNIX", -1) and host not in _LOOPBACK and not str(host).startswith("127."):
        return 111  # ECONNREFUSED
    return _real_connect_ex(self, address)


urllib.request.urlopen = _blocked  # the only network entry of backend/services/wiz_service.py (OAuth token + GraphQL)
socket.getaddrinfo = _guard_getaddrinfo
socket.socket.connect = _guard_connect  # type: ignore[method-assign]
socket.socket.connect_ex = _guard_connect_ex  # type: ignore[method-assign]

# ------------------------------------------------------------------------------------------------------------------------------------ environment
for k in [k for k in os.environ if k.startswith(("WIZI_", "GEMINI_"))]:
    del os.environ[k]
if MODE in ("ok", "unreachable"):
    os.environ["WIZI_CLIENT_ID"] = "fake-client-id"  # obviously fake: Wiz only has to count as configured
    os.environ["WIZI_CLIENT_SECRET"] = "fake-client-secret"
if AI_ON:
    os.environ["GEMINI_API_KEY"] = "fake-gemini-key"

import wiz_fixture_synth as S  # noqa: E402  (synthetic builders, copied next to this file)

# ------------------------------------------------------------------------------------------------------------------------------------ control + log
_log_lock = threading.Lock()
_state_lock = threading.Lock()
_fail_counts: dict[str, int] = {}
_seen_gen = [None]


def ctl() -> dict:
    try:
        with open(CTL_FILE, encoding="utf-8") as fh:
            data = json.load(fh)
    except (OSError, ValueError):
        data = {}
    with _state_lock:
        if data.get("gen") != _seen_gen[0]:
            _seen_gen[0] = data.get("gen")
            _fail_counts.clear()
    return data


def log(**entry) -> None:
    entry["t"] = round(time.time(), 3)
    with _log_lock, open(LOG_FILE, "a", encoding="utf-8") as fh:
        fh.write(json.dumps(entry, ensure_ascii=False) + "\n")


# ------------------------------------------------------------------------------------------------------------------------------------ the data
ACCOUNTS = [S.acct(1), S.acct(2), S.acct(3)]
SENTINELS = [
    {"id": S.guid(1, 4), "name": "sub-fail", "cloudProvider": "Azure", "externalId": "ext-004", "mirror": 0},
    {"id": S.guid(1, 5), "name": "sub-slow", "cloudProvider": "AWS", "externalId": "ext-005", "mirror": 0},
]
ALL_ACCOUNTS = ACCOUNTS + SENTINELS
LIST_ORDER = [ACCOUNTS[2], ACCOUNTS[0], ACCOUNTS[1], *SENTINELS]  # the list is NOT sorted: the UI sorts

# rows per type (the synthetic builders spread them over sub-001..003 by `i % 3`, so each subscription gets a third):
#   configurationFindings 36 -> sub-001 has 12: two rules x 6 resources (cap at 5 + Reference line), sub-002 has the POD finding (namespace line)
#   vulnerabilityFindings 21 -> sub-001 has 7 (> 5: one aggregate)      excessiveAccessFindings 3 -> sub-003 (built-in filter: index 0 is a default SA)
COUNTS = {
    "issues": 12, "configurationFindings": 36, "vulnerabilityFindings": 21, "hostConfigurationRuleAssessments": 6, "dataFindingsV2": 6,
    "secretInstances": 6, "excessiveAccessFindings": 3, "networkExposures": 6, "inventoryFindings": 6, "endOfLifeFindings": 6,
    "softwareSupplyChainFindings": 6, "malwareFindings": 6,
}
DATA: dict[str, list[dict]] = {}
for _qt, _n in COUNTS.items():
    _nodes = S.nodes(_qt, _n)
    for _i, _node in enumerate(_nodes):
        if "severity" in _node:
            _node["severity"] = "CRITICAL" if _i % 2 == 0 else "HIGH"  # the fixed bulk filter keeps CRITICAL + HIGH: every row passes it
    DATA[_qt] = _nodes
# configuration rules carry real-looking remediation steps (two lines of 15+ characters, what the importer turns into recommendations), so imported findings are
# candidates for the opt-in AI enrichment (a finding that only has the generic "treat the finding" line is not)
for _node in DATA["configurationFindings"]:
    _node["rule"]["remediationInstructions"] = "Example remediation step one for this rule\nExample remediation step two for this rule"


def _text(obj) -> str:
    return json.dumps(obj, ensure_ascii=False)


def _wrapped(v) -> list:
    """`{equals: [...]}`, a list, or a scalar -> list."""
    if isinstance(v, dict):
        v = v.get("equals", [])
    return v if isinstance(v, list) else [v]


def _scope_tokens(filters) -> list[str]:
    """Names / external ids of the accounts a filter is scoped to (found by the account id or external id it mentions)."""
    text = _text(filters or {})
    tokens: list[str] = []
    for a in ALL_ACCOUNTS:
        if a["id"] in text or a["externalId"] in text:
            real = ACCOUNTS[a.get("mirror", ALL_ACCOUNTS.index(a))]
            tokens += [real["name"], real["externalId"]]
    return tokens


def _in_scope(node: dict, tokens: list[str]) -> bool:
    if not tokens:
        return True
    text = _text(node)
    return any(t in text for t in tokens)


def _matches(node: dict, f: dict) -> bool:
    if "severity" in f and f["severity"] and node.get("severity") not in _wrapped(f["severity"]):
        return False
    if "status" in f and f["status"] and node.get("status") not in _wrapped(f["status"]):
        return False
    if "result" in f and f["result"] and node.get("result") not in _wrapped(f["result"]):
        return False
    if "id" in f and isinstance(f["id"], str) and node.get("id") != f["id"]:
        return False
    if "sourceRule" in f and node.get("sourceRules") is not None:
        ids = _wrapped((f["sourceRule"] or {}).get("id"))
        if not any(r.get("id") in ids or r.get("name") in ids for r in node["sourceRules"]):
            return False
    if "rule" in f and isinstance(f["rule"], dict):
        ids = _wrapped(f["rule"].get("id"))
        rule = node.get("rule") or {}
        if rule.get("id") not in ids:
            return False
    if "ruleV2" in f:
        ids = _wrapped(((f["ruleV2"] or {}).get("id")))
        if (node.get("rule") or {}).get("id") not in ids:
            return False
    if "search" in f and f["search"] and str(f["search"]).lower() not in _text(node).lower():
        return False
    return True


def _select(query_type: str, filters: dict | None) -> list[dict]:
    f = dict(filters or {})
    tokens = _scope_tokens(f)
    nodes = DATA[query_type]
    if query_type == "vulnerabilityFindings" and "isEndOfLife" not in f:
        pass
    return [n for n in nodes if _in_scope(n, tokens) and _matches(n, f)]


_STATUS_QUERY = re.compile(r"^\s*query\s*\{\s*issues\(first:\s*1\)\s*\{\s*totalCount\s*\}\s*\}\s*$")


class FakeWiz:
    """Implements exactly what backend/routes/wiz.py calls on the service: `_graphql`, `resolve_subscription`, `fetch_cloud_accounts`,
    `fetch_all_findings_paginated` (+ `fetch_projects`, `introspect_schema` for the routes the UI never uses)."""

    def __init__(self) -> None:
        from backend.graphql import queries as Q

        self.Q = Q
        self._by_gql: dict[str, list[str]] = {}
        for qt, (gql, _root) in Q.QUERY_TYPE_MAP.items():
            self._by_gql.setdefault(gql, []).append(qt)

    # ---- accounts
    def fetch_cloud_accounts(self, first: int = 500, search: str | None = None):
        log(call="fetch_cloud_accounts")
        return [{k: v for k, v in a.items() if k != "mirror"} for a in LIST_ORDER]

    def resolve_subscription(self, name: str):
        log(call="resolve_subscription", name=name)
        needle = name.strip().lower()
        hits = [a for a in ALL_ACCOUNTS if needle and (needle in a["name"].lower() or needle == a["id"].lower() or needle == a["externalId"].lower())]
        if not hits and re.match(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$", name, re.I):
            raise RuntimeError(f"Subscription lookup failed: {name!r}")
        exact = [a for a in hits if a["name"].lower() == needle]
        hits = exact or hits
        return {"ids": [a["id"] for a in hits], "externalIds": [a["externalId"] for a in hits], "names": [a["name"] for a in hits]}

    # ---- findings
    def _sentinel_effects(self, query_type: str, filters) -> None:
        text = _text(filters or {})
        if S.guid(1, 5) in text or "ext-005" in text:
            time.sleep(2.5)
        if S.guid(1, 4) in text or "ext-004" in text:
            with _state_lock:
                count = _fail_counts.get(query_type, 0)
                if query_type in ("vulnerabilityFindings", "hostConfigurationRuleAssessments"):
                    _fail_counts[query_type] = count + 1
            if query_type == "vulnerabilityFindings" and count == 0:
                log(call="fetch_all", queryType=query_type, filters=filters, outcome="fail-502")
                raise urllib.error.URLError("fake upstream failure (sub-fail)")
            if query_type == "hostConfigurationRuleAssessments" and count == 0:
                log(call="fetch_all", queryType=query_type, filters=filters, outcome="fail-500")
                raise RuntimeError("fake internal failure (sub-fail)")

    def fetch_all_findings_paginated(self, query_type: str, filters=None, page_size: int = 500):
        ctl()
        if query_type not in DATA:
            raise ValueError(f"Unknown query type: {query_type}")
        self._sentinel_effects(query_type, filters)
        nodes = _select(query_type, filters)
        log(call="fetch_all", queryType=query_type, filters=filters, count=len(nodes), outcome="ok")
        return nodes

    def fetch_projects(self, first: int = 500):
        log(call="fetch_projects")
        return []

    def introspect_schema(self):
        return []

    def _graphql(self, query: str, variables=None):
        ctl()
        variables = variables or {}
        if _STATUS_QUERY.match(query):
            log(call="graphql", kind="status")
            return {"data": {"issues": {"totalCount": 42}}}
        if re.match(r"^\s*mutation\b", query) or "mutation" in query.split("{", 1)[0]:
            log(call="graphql", kind="mutation", variables=variables)
            return {"data": {"ignored": {"ok": True}}}
        Q = self.Q
        if query == Q.CLOUD_CONFIG_RULES_QUERY:
            wanted = _wrapped(((variables.get("filterBy") or {}).get("shortId")))
            seen: dict[str, dict] = {}
            for n in DATA["configurationFindings"]:
                rule = n["rule"]
                if rule.get("shortId") in wanted:
                    seen[rule["id"]] = {"id": rule["id"], "shortId": rule["shortId"], "name": rule["name"]}
            log(call="graphql", kind="rules", variables=variables, count=len(seen))
            return {"data": {"cloudConfigurationRules": {"nodes": list(seen.values()), "pageInfo": {"hasNextPage": False, "endCursor": None}}}}
        types = self._by_gql.get(query)
        if not types:
            log(call="graphql", kind="unknown")
            return {"data": {}}
        filters = variables.get("filterBy") or {}
        qt = "endOfLifeFindings" if (len(types) > 1 and filters.get("isEndOfLife")) else types[0]
        _gql, root = Q.QUERY_TYPE_MAP[qt]
        nodes = _select(qt, filters)
        start = int(variables.get("after") or 0)
        first = int(variables.get("first") or 100)
        page = nodes[start:start + first]
        more = start + first < len(nodes)
        log(call="graphql", kind="page", queryType=qt, filters=filters, count=len(page))
        return {"data": {root: {"nodes": page, "totalCount": len(nodes), "pageInfo": {"hasNextPage": more, "endCursor": str(start + first) if more else None}}}}


class FakeGemini:
    """Canned replacement for backend.services.GeminiService (no model, no network)."""

    def summarize_remediation(self, title="", description="", remediation="", model="fake-model"):
        log(call="gemini", kind="summarize", title=title)
        return f"- Fake summary for: {title or 'finding'}\n- Second fake point", model

    def improve_text(self, text="", field_context="", model="fake-model"):
        return text, model


# ------------------------------------------------------------------------------------------------------------------------------------ the app
import app as app_module  # noqa: E402
import backend.routes.wiz as wiz_routes  # noqa: E402

if MODE == "ok":
    wiz_routes._wiz_service = FakeWiz()
if AI_ON:
    import backend.routes.ai as ai_routes  # noqa: E402

    ai_routes._gemini_service = FakeGemini()

# 429 on demand through the app's OWN limiter (same response path as a real overrun): `enforce_auth` looks `check_rate_limit` up in the module at call time
_orig_limit = app_module.check_rate_limit
app_module.check_rate_limit = lambda: False if ctl().get("force429") else _orig_limit()


@app_module.app.before_request
def _ai_capability_flag():
    # only the capability flag of /api/health follows the control file (it reads the environment per request); the routes keep their import-time value
    if AI_ON:
        if ctl().get("ai", True):
            os.environ["GEMINI_API_KEY"] = "fake-gemini-key"
        else:
            os.environ.pop("GEMINI_API_KEY", None)
    return None


viewer = os.environ.get("FAKE_WIZ_VIEWER_EMAIL")
if viewer:
    from backend.database import db  # noqa: E402
    from backend.models import User  # noqa: E402

    with app_module.app.app_context():
        if not db.session.execute(db.select(User).where(User.email == viewer)).scalar_one_or_none():
            db.session.add(User(email=viewer, role="viewer"))
            db.session.commit()
    value = app_module.app.session_interface.get_signing_serializer(app_module.app).dumps({"user_email": viewer, "user_role": "viewer", "_permanent": True})
    with open(os.environ["FAKE_WIZ_COOKIE_FILE"], "w", encoding="utf-8") as fh:
        fh.write(value)

if __name__ == "__main__":
    app_module.app.run(host="127.0.0.1", port=PORT, debug=False, threaded=True, use_reloader=False)

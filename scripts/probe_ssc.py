"""Read-only probe: which part of the softwareSupplyChainFindings query does Wiz fail on?

Run it INSIDE the app container (it reads the credentials from the container's environment, prints no finding data,
only OK / the error message with Wiz's request id and the number of nodes):

    docker exec -i -e PROBE_SUB="<the subscription name or id you import>" cspm-report-builder python - < scripts/probe_ssc.py

Part 1 asks Wiz which fields SoftwareSupplyChainFindingFilters really has (so we can see whether a subscription limit exists).
Part 2 bisects the query. Part 3 tries every subscription-like filter field of part 1 with the subscription in PROBE_SUB.

Nothing is written anywhere. Send the printed table back.
"""
import os
import sys

sys.path.insert(0, os.getcwd())
from backend.services.wiz_service import WizService  # noqa: E402

svc = WizService(
    client_id=os.environ["WIZI_CLIENT_ID"],
    client_secret=os.environ["WIZI_CLIENT_SECRET"],
    api_url=os.environ.get("WIZI_API_URL", "https://api.il1.app.wiz.io/graphql"),
    auth_url=os.environ.get("WIZI_AUTH_URL", "https://auth.app.wiz.io/oauth/token"),
)


INTRO = """query($n: String!) { __type(name: $n) { name kind inputFields { name type { kind name
  ofType { kind name ofType { kind name ofType { kind name } } } } } } }"""


def tdesc(t):
    """GraphQL type -> ('[String!]', base name, base kind, is_list)."""
    is_list, nn = False, ""
    parts = []
    cur = t
    while cur:
        if cur["kind"] == "NON_NULL":
            parts.append("!")
        elif cur["kind"] == "LIST":
            is_list = True
            parts.append("[]")
        else:
            return (cur["name"] + "".join(reversed(parts)).replace("[]", "[]")), cur["name"], cur["kind"], is_list
        cur = cur.get("ofType")
    return "?", None, None, is_list


def introspect(name):
    try:
        r = svc._graphql(INTRO, {"n": name})
    except Exception as e:
        return None, str(e)[:200]
    if r.get("errors"):
        return None, str(r["errors"][0].get("message"))[:200]
    t = (r.get("data") or {}).get("__type")
    return (t["inputFields"] if t else None), ("no such type" if not t else "")


print("== PART 1: fields of SoftwareSupplyChainFindingFilters (from Wiz itself)")
FIELDS, err = introspect("SoftwareSupplyChainFindingFilters")
CANDIDATES = []
if FIELDS is None:
    print("  could not introspect:", err)
else:
    for f in FIELDS:
        desc, base, kind, is_list = tdesc(f["type"])
        print(f"  {f['name']:28} {desc}  ({kind})")
        if kind == "INPUT_OBJECT":
            sub, _ = introspect(base)
            for sf in sub or []:
                print(f"      .{sf['name']:24} {tdesc(sf['type'])[0]}")
        import re as _re
        if _re.search(r"sub|account|cloud|resource|project|scope|org|tenant", f["name"], _re.I):
            CANDIDATES.append((f["name"], base, kind, is_list))

Q = "query P($first: Int) { softwareSupplyChainFindings(first: $first) { %s } }"
VARIANTS = [
    ("V1 totalCount only", 1, "totalCount"),
    ("V2 pageInfo only", 1, "pageInfo { hasNextPage endCursor }"),
    ("V3 nodes{id}", 1, "nodes { id }"),
    ("V4 + severity status", 1, "nodes { id severity status }"),
    ("V5 + name", 1, "nodes { id name }"),
    ("V6 + componentName/Version", 1, "nodes { id packageName: componentName packageVersion: componentVersion }"),
    ("V7 + resource{id type name}", 1, "nodes { id resource { id type name } }"),
    ("V8 + resource.subscription", 1, "nodes { id resource { id subscription { name externalId cloudProvider } } }"),
    ("V9 our full query, 1 row", 1,
     "totalCount pageInfo { hasNextPage endCursor } nodes { id severity status name packageName: componentName "
     "packageVersion: componentVersion resource { id type name subscription { name externalId cloudProvider } } }"),
    ("V10 our full query, 100 rows", 100,
     "totalCount pageInfo { hasNextPage endCursor } nodes { id severity status name packageName: componentName "
     "packageVersion: componentVersion resource { id type name subscription { name externalId cloudProvider } } }"),
]

print("== PART 2: query variants (no filter)")
print(f"{'variant':34} result")
for name, first, sel in VARIANTS:
    try:
        r = svc._graphql(Q % sel, {"first": first})
    except Exception as e:  # HTTP errors etc.
        print(f"{name:34} HTTP/other error: {str(e)[:200]}")
        continue
    if r.get("errors"):
        print(f"{name:34} ERROR: {str(r['errors'][0].get('message'))[:220]}")
        continue
    d = (r.get("data") or {}).get("softwareSupplyChainFindings") or {}
    print(f"{name:34} OK  nodes={len(d.get('nodes') or [])} totalCount={d.get('totalCount')}")


print("\n== PART 3: subscription-like filter fields, with PROBE_SUB =", "set" if os.environ.get("PROBE_SUB") else "NOT SET")
sub = os.environ.get("PROBE_SUB", "").strip()
if not sub:
    print("  skipped: run again with -e PROBE_SUB=<subscription name or id>")
elif not CANDIDATES:
    print("  skipped: the filter type has no subscription-like field")
else:
    try:
        res = svc.resolve_subscription(sub)
    except Exception as e:
        res = {"ids": [], "externalIds": [], "names": []}
        print("  resolve_subscription failed:", str(e)[:160])
    print(f"  resolved: {len(res['ids'])} id(s), {len(res['externalIds'])} externalId(s), {len(res['names'])} name(s)")
    pools = {"id": res["ids"], "externalId": res["externalIds"], "name": res["names"]}
    FQ = ("query P($first: Int, $f: SoftwareSupplyChainFindingFilters) { softwareSupplyChainFindings(first: $first, filterBy: $f) "
          "{ totalCount nodes { id resource { id name subscription { name externalId cloudProvider } } } } }")
    for fname, base, kind, is_list in CANDIDATES:
        shapes = []
        if kind in ("SCALAR", "ENUM"):
            shapes = [("plain", lambda v: [v] if is_list else v)]
        elif kind == "INPUT_OBJECT":
            sub_fields, _ = introspect(base)
            names = {x["name"] for x in (sub_fields or [])}
            if "equals" in names:
                shapes.append(("{equals}", lambda v: {"equals": [v]}))
            for k in ("subscriptionId", "subscriptionExternalId", "cloudAccount", "id", "externalId"):
                if k in names:
                    shapes.append((f"{{{k}}}", lambda v, k=k: {k: [v]}))
        if not shapes:
            print(f"  {fname}: shape not understood by this probe ({kind}), see PART 1")
            continue
        for shape_name, mk in shapes:
            for pool_name, values in pools.items():
                if not values:
                    continue
                try:
                    r = svc._graphql(FQ, {"first": 5, "f": {fname: mk(values[0])}})
                except Exception as e:
                    print(f"  {fname} {shape_name} <{pool_name}>: HTTP/other error {str(e)[:160]}")
                    continue
                if r.get("errors"):
                    print(f"  {fname} {shape_name} <{pool_name}>: ERROR {str(r['errors'][0].get('message'))[:200]}")
                else:
                    d = (r.get("data") or {}).get("softwareSupplyChainFindings") or {}
                    subs = {((n.get("resource") or {}).get("subscription") or {}).get("externalId") for n in (d.get("nodes") or [])}
                    print(f"  {fname} {shape_name} <{pool_name}>: OK totalCount={d.get('totalCount')} nodes={len(d.get('nodes') or [])} "
                          f"distinct subscriptions in sample={len(subs)}")

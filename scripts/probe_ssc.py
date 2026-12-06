"""Read-only probe: which part of the softwareSupplyChainFindings query does Wiz fail on?

Run it INSIDE the app container (it reads the credentials from the container's environment, prints no finding data,
only OK / the error message with Wiz's request id and the number of nodes):

    docker exec -i cspm-report-builder python - < scripts/probe_ssc.py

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

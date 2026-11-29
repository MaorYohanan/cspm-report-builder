"""Wiz portal "Reference" links for aggregated findings: the Python twin of static/js/src/wiz-reference.js.

The browser import adds "Reference: <Wiz portal link>" to consolidated findings (aggregated VULN, the EOLM finding,
a consolidated SECR finding). The server scan (backend/routes/pipeline.py) writes the same lines, so the two paths
must produce byte-identical URLs: tests/test_wiz_reference_parity.py runs the real JS builders in Node and this module on
the same fixtures.

Only the three shapes the scan writes are ported: vulnerabilityFindings, endOfLifeFindings, secretInstances. Every
function is pure (no I/O, no Wiz calls). Nothing is ever invented: no account id, or (SECR) no real Wiz name -> None.
"""
from __future__ import annotations

import json
import re
from typing import Any, Iterable, Mapping
from urllib.parse import quote

BASE = "https://app.wiz.io"

# Secret findings: more distinct resource ids than this and the resourceId filter is left out (URL length). Same as JS.
SECRET_ID_CAP = 40
# Resource names kept in a technical-details line (resource-cap.js RESOURCE_CAP)
RESOURCE_CAP = 5

# JavaScript String.prototype.trim() whitespace (WhiteSpace + LineTerminator). Python's str.strip() differs: it also strips
# U+001C..U+001F and U+0085 (JS does not) and does not strip U+FEFF (JS does).
_JS_WS = ("\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a"
          "\u2028\u2029\u202f\u205f\u3000\ufeff")


def _d(v: Any) -> Mapping:
    return v if isinstance(v, dict) else {}


def _trim(v: Any) -> str:
    """JS ``String(v || '').trim()``."""
    if not v:
        return ""
    return str(v).strip(_JS_WS)


def _encode_uri_component(s: str) -> str:
    """JS encodeURIComponent: everything but A-Z a-z 0-9 - _ . ! ~ * ' ( ) is percent-encoded (UTF-8, upper-case hex)."""
    return quote(s, safe="-_.!~*'()")


_SURROGATE_PAIR = re.compile(r"[\ud800-\udbff][\udc00-\udfff]")
_LONE_SURROGATE = re.compile(r"[\ud800-\udfff]")


def _join_pair(m: "re.Match") -> str:
    hi, lo = m.group()
    return chr(0x10000 + ((ord(hi) - 0xD800) << 10) + (ord(lo) - 0xDC00))


def _js_json_text(obj: Any) -> str:
    """JS ``JSON.stringify(obj)`` (compact, well-formed since ES2019): non-ASCII kept raw, and a LONE surrogate written as the
    six characters backslash-u-d-X-X-X (lower-case hex), exactly like JS. An adjacent high+low pair is one code point (an
    emoji) in JS, so it is joined first; plain ``json.dumps`` would leave a lone surrogate raw and ``quote()`` would raise."""
    text = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    text = _SURROGATE_PAIR.sub(_join_pair, text)
    return _LONE_SURROGATE.sub(lambda m: "\\u%04x" % ord(m.group()), text)


def _json_filters(obj: Any) -> str:
    """JS ``encodeURIComponent(JSON.stringify(obj))``: compact separators, non-ASCII kept raw before the encoding, a lone
    surrogate escaped as JS does (its backslash is then percent-encoded as %5C, in both languages)."""
    return _encode_uri_component(_js_json_text(obj))


def _external_ids(ctx: Mapping) -> list[str]:
    """ctx.subscriptionExternalIds (list) and/or ctx.subscriptionExternalId (single), trimmed and de-duplicated."""
    raw: list = []
    many = ctx.get("subscriptionExternalIds")
    if many:
        raw.extend(many if isinstance(many, (list, tuple)) else [many])
    if ctx.get("subscriptionExternalId"):
        raw.append(ctx["subscriptionExternalId"])
    out: list[str] = []
    for v in raw:
        v = _trim(v)
        if v and v not in out:
            out.append(v)
    return out


def item_accounts(qt: str, items: Iterable | None) -> list[dict]:
    """Cloud accounts carried by the items themselves, as [{"id", "name"}] de-duplicated by id in item order.

    Vulnerability / end-of-life nodes: vulnerableAsset.subscriptionExternalId. Secret instances (and an end-of-life node
    without an asset id): resource.cloudAccount.externalId. An item without an external id contributes nothing."""
    out: list[dict] = []
    for it in items or []:
        it = _d(it)
        acc_id: Any = ""
        name: Any = ""
        if qt in ("vulnerabilityFindings", "endOfLifeFindings"):
            asset = _d(it.get("vulnerableAsset"))
            acc_id, name = asset.get("subscriptionExternalId"), asset.get("subscriptionName")
        if not acc_id and qt in ("secretInstances", "endOfLifeFindings"):
            ca = _d(_d(it.get("resource")).get("cloudAccount"))
            acc_id, name = ca.get("externalId"), ca.get("name")
        acc_id = _trim(acc_id)
        if not acc_id or any(a["id"] == acc_id for a in out):
            continue
        out.append({"id": acc_id, "name": _trim(name)})
    return out


def resolve_account_ids(qt: str, items: Iterable | None, subscription_names: Iterable[str] | None,
                        ext_ids_by_name: Mapping[str, list[str]] | None = None) -> list[str]:
    """Account external ids for a Reference link, per subscription name of the finding, in priority order:

    1. the ids carried by the items themselves (the data the finding is built from), de-duplicated;
    2. for a name no item gave an id for: the scan's own resolved ids for that subscription (``ext_ids_by_name``).

    Server counterpart of resolveAccountIds() in wizi.js (which also has the autocomplete pick as a third source; a scan has
    no pick). Nothing else is added: no id found -> empty list (the caller then writes no link)."""
    ids: list[str] = []
    covered: set[str] = set()
    for a in item_accounts(qt, items):
        if a["id"] not in ids:
            ids.append(a["id"])
        if a["name"]:
            covered.add(a["name"])
    for name in subscription_names or []:
        if not name or name in covered:
            continue
        for acc_id in (ext_ids_by_name or {}).get(name) or []:
            acc_id = _trim(acc_id)
            if acc_id and acc_id not in ids:
                ids.append(acc_id)
    return ids


def _secret_name(items: Iterable | None) -> str:
    """The Wiz name of the secret rule, in its original case: item.name || rule.name (what the importer titles by)."""
    for it in items or []:
        it = _d(it)
        n = _trim(it.get("name") or _d(it.get("rule")).get("name"))
        if n:
            return n
    return ""


def _secret_resource_ids(items: list | None) -> list[str] | None:
    """Distinct resource ids, or None when the filter must be left out: no items, an item without a resource id (a partial
    list would hide resources), or more than SECRET_ID_CAP ids."""
    if not items:
        return None
    ids: list[str] = []
    for it in items:
        rid = _trim(_d(_d(it).get("resource")).get("id"))
        if not rid:
            return None
        if rid not in ids:
            ids.append(rid)
    return ids if len(ids) <= SECRET_ID_CAP else None


def build_wiz_reference(qt: str, items: list | None, ctx: Mapping | None = None) -> str | None:
    """Wiz portal URL for an aggregated finding, or None when no reliable link can be built (never invented).

    ``ctx``: ``subscriptionExternalIds`` (list) and/or ``subscriptionExternalId``; when it gives none, the accounts carried
    by the items are used (item_accounts)."""
    ctx = ctx or {}
    accts = _external_ids(ctx)
    if not accts and qt in ("vulnerabilityFindings", "endOfLifeFindings", "secretInstances"):
        accts = [a["id"] for a in item_accounts(qt, items)]
    if not accts:
        return None

    if qt == "vulnerabilityFindings":
        return (BASE + "/findings/vulnerability-findings?filters=" + _json_filters({
            "severity": {"equals": ["HIGH", "CRITICAL"]},
            "hasFix": {"equals": True},
            "hasExploit": {"equals": True},
            "cloudAccount": {"equals": accts},
            "validatedInRuntime": {"equals": True},
        }) + "&groupBy=" + _encode_uri_component('["VULNERABLE_ASSET"]'))
    if qt == "endOfLifeFindings":
        return (BASE + "/findings/end-of-life-findings?filters=" + _json_filters({
            "cloudAccount": {"equals": accts},
        }) + "&groupBy=" + _encode_uri_component('["VULNERABLE_ASSET"]'))
    if qt == "secretInstances":
        name = _secret_name(items)
        if not name:
            return None
        filters: dict = {"severity": {"notEquals": ["INFORMATIONAL"]}, "status": {"equals": ["OPEN"]}}
        rids = _secret_resource_ids(items)
        if rids:
            filters["resourceId"] = {"equals": rids}
        filters["cloudAccount"] = {"equals": accts}
        filters["name"] = {"equals": [name]}
        return BASE + "/findings/secret-findings?filters=" + _json_filters(filters).replace("%20", "+")
    return None


def format_resource_value(names: list[str]) -> str:
    """resource-cap.js formatResourceValue: the first RESOURCE_CAP names, then ' ועוד N...' for the rest."""
    if len(names) <= RESOURCE_CAP:
        return ", ".join(names)
    return ", ".join(names[:RESOURCE_CAP]) + f" ועוד {len(names) - RESOURCE_CAP}..."


_REFERENCE_LINE = re.compile(r"^Reference:", re.IGNORECASE)


def move_reference_to_end(technical: list) -> list:
    """resource-cap.js moveReferenceToEnd: every 'Reference:' line (any case) ends up last, in their original order."""
    refs = [l for l in technical if isinstance(l, str) and _REFERENCE_LINE.match(l)]
    if not refs:
        return technical
    return [l for l in technical if not (isinstance(l, str) and _REFERENCE_LINE.match(l))] + refs

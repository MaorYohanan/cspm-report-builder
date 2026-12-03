"""Anonymise recorded API responses (used by scripts/record-api-fixtures.py, at record time).

The repo has a public fork, so no real organisation data may be written to disk. NOTHING real is hard-coded here: every mapping
is DERIVED from the recorded data itself, in one fixed order, so the same real value maps to the same synthetic value in every
file (a product id in pipeline, exceptions, audit log, memory and the scan-status URLs stays consistent).

Synthetic vocabulary (what the tests and the leak guard in src/api/contract.test.ts allow):
    product ids        product-a, product-b ...           product names   Product A, Product B ...
    subscription ids   sub-001, sub-002 ...               owners          Owner A, Owner B ... ("" stays "")
    e-mail addresses   owner@example.com                  IPs             192.0.2.N (TEST-NET-1)
    meta               Example Org / Example Client - 000000000000 / Example Consultant / Example Team
    finding titles     "Example finding NNN" (Hebrew titles: Hebrew sentence with the same number)
    free text          the same SHAPE (line count, bullets, numbering, "Label: value" prefixes), generic wording,
                       Hebrew stays Hebrew and English stays English
    rule keys          "<queryType>|rule-NNN" (`_ruleKey` of a finding, `rule_key` of a memory entry; the real rule id is dropped)
    legacy fields      `_sourceSubscription(s)` -> sub-NNN, `_resources` -> example-resource-N, `_tempActionReason` -> an enum word or
                       "Example reason", every `data:` URL (evidence, cover image) -> ONE tiny synthetic PNG (TINY_PNG)

Structure is kept: keys, types, enums, dates, id formats, list lengths.
"""
from __future__ import annotations

import json
import re
from typing import Any

HEBREW_RE = re.compile("[\u0590-\u05FF]")
EMAIL_RE = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
DIGITS_RE = re.compile(r"\d{10,}")
# a label prefix such as "Resource: x", "- Subscription: x", "1. Region: x"
LABEL_RE = re.compile(r"^(\s*(?:[-*•]\s+|\d+\.\s+)?)([A-Za-z][A-Za-z ]{0,24}): (.*)$")

HE_TEXT = "טקסט לדוגמה"  # generic Hebrew sample text
HE_TITLE = "ממצא לדוגמה"  # "sample finding"
HE_REASON = "סיבה לדוגמה"  # "sample reason"
HE_NOTE = "הערה לדוגמה"  # "sample note"
EN_TEXT = "Example text"

# keys whose value is free text: replaced by synthetic text of the same shape
FREE_TEXT_KEYS = {
    "description", "impact", "recs", "recommendations", "technical", "keyTopics", "execSummary",
    "reason", "exceptionReason", "versionNotes", "coverNote", "footerText", "message",
    "suggestion", "summary", "topics",  # AI answers (Phase 5 writes section)
}
# one tiny, valid, fully synthetic 1x1 PNG: what every data URL (evidence, cover image) becomes
TINY_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC"
# values of `_tempActionReason` that are enum words (the pipeline writes one), everything else is user text
TEMP_REASON_ENUM = {"excepted", "deleted", "acknowledged", "temp_excepted"}
META_FIXED = {"orgName": "Example Org", "client": "Example Client - 000000000000", "consultant": "Example Consultant", "teamName": "Example Team"}
# values that only ever contain generic tooling words: keep their value after the label
KEEP_LABELS = {"cloud", "region", "type", "result", "severity", "status"}
# fully synthetic (seeded by the recorder, which REPLACES the real rows inside the temp copy): never touched, never scanned for names
SKIP_FILES = {"templates.active", "templates.admin", "exclude-rules", "users", "list-states", "list-outputs", "list-outputs.paged", "backup.download"}
TITLE_KEYS = {"title", "findingTitle"}


def _letters(n: int) -> str:
    out = ""
    n += 1
    while n:
        n, r = divmod(n - 1, 26)
        out = chr(97 + r) + out
    return out


class Anonymiser:
    def __init__(self, seeded: set[str] | None = None):
        self.prod_id: dict[str, str] = {}
        self.prod_name: dict[str, str] = {}
        self.subs: dict[str, str] = {}      # keyed by lower-case
        self.owners: dict[str, str] = {}
        self.titles: dict[str, str] = {}    # keyed by lower-case; value is the synthetic title (original case)
        self.ips: dict[str, str] = {}
        self.rules: dict[str, str] = {}     # real rule id (lower-case) -> rule-NNN
        self.seeded = {s.lower() for s in (seeded or set())}

    # ------------------------------------------------------------------ registration (pass 1)
    def _prod(self, pid: Any) -> None:
        if isinstance(pid, str) and pid and pid not in self.prod_id:
            self.prod_id[pid] = f"product-{_letters(len(self.prod_id))}"

    def _pname(self, name: Any, pid: Any = None) -> None:
        if isinstance(name, str) and name and name not in self.prod_name:
            idx = list(self.prod_id).index(pid) if pid in self.prod_id else len(self.prod_name)
            self.prod_name[name] = f"Product {_letters(idx).upper()}"

    def _sub(self, s: Any) -> None:
        if isinstance(s, str):
            for part in re.split(r",\s*", s):
                part = part.strip()
                if part and part.lower() not in self.subs:
                    self.subs[part.lower()] = f"sub-{len(self.subs) + 1:03d}"

    def _owner(self, o: Any) -> None:
        if isinstance(o, str) and o and o not in self.owners:
            self.owners[o] = f"Owner {_letters(len(self.owners)).upper()}"

    def _title(self, t: Any) -> None:
        if isinstance(t, str) and t.strip() and t.strip().lower() not in self.titles:
            n = len(self.titles) + 1
            self.titles[t.strip().lower()] = f"{HE_TITLE} {n:03d}" if HEBREW_RE.search(t) else f"Example finding {n:03d}"

    def _rule(self, key: Any) -> None:
        """`<queryType>|<rule id>`: register the rule id (the query type is a generic enum and is kept)."""
        if isinstance(key, str) and "|" in key:
            rid = key.split("|", 1)[1].strip().lower()
            if rid and rid not in self.rules:
                self.rules[rid] = f"rule-{len(self.rules) + 1:03d}"

    def rule_key(self, key: str) -> str:
        qtype, _, rid = key.partition("|")
        if not _:
            return key
        return f"{qtype.strip().lower()}|{self.rules.get(rid.strip().lower(), 'rule-000')}"

    def memory_key(self, key: str) -> str:
        """`subscription::title` (lower-cased), rebuilt from the mapped parts."""
        sub, _, title = key.partition("::")
        return f"{self.sub(sub).lower()}::{self.title(title).lower()}"

    def _ip(self, ip: Any) -> None:
        if isinstance(ip, str) and ip and ip not in self.ips:
            self.ips[ip] = f"192.0.2.{len(self.ips) + 1}"

    @staticmethod
    def _is_product(d: dict) -> bool:
        return "ownerEmail" in d or "scanFrequency" in d or "latestRiskScore" in d

    @staticmethod
    def _is_finding(d: dict) -> bool:
        return "title" in d and "owner" in d and ("severity" in d or "category" in d)

    def collect(self, value: Any, key: str | None = None) -> None:
        if isinstance(value, dict):
            if self._is_product(value):
                self._prod(value.get("id"))
                self._pname(value.get("name"), value.get("id"))
                self._owner(value.get("owner"))
            if "productId" in value:
                self._prod(value["productId"])
                self._pname(value.get("productName"), value["productId"])
            if "product_id" in value:
                self._prod(value["product_id"])
            if self._is_finding(value):
                self._sub(value.get("owner"))
            for lab in ("subscription",):
                if lab in value:
                    self._sub(value[lab])
            if isinstance(value.get("subscriptionIds"), list):
                for s in value["subscriptionIds"]:
                    self._sub(s)
            if isinstance(value.get("subscriptionIds"), str):
                self._sub(value["subscriptionIds"])
            for tk in TITLE_KEYS:
                if isinstance(value.get(tk), str):
                    self._title(value[tk])
            if "entity_type" in value and value.get("entity_type") == "finding":
                self._title(value.get("entity_id"))
            if "source_ip" in value:
                self._ip(value["source_ip"])
            for rk in ("rule_key", "_ruleKey"):
                self._rule(value.get(rk))
            for sk in ("_sourceSubscription", "_sourceSubscriptions"):
                for sv in value[sk] if isinstance(value.get(sk), list) else [value.get(sk)]:
                    self._sub(sv)
            if value.get("ok") is True and isinstance(value.get("key"), str) and "::" in value["key"]:  # memory POST answer
                sub, _, title = value["key"].partition("::")
                self._sub(sub)
                self._title(title)
            tech = value.get("technical")
            lines = tech if isinstance(tech, list) else tech.split("\n") if isinstance(tech, str) else []
            for ln in lines:
                m = LABEL_RE.match(ln) if isinstance(ln, str) else None
                if m and m.group(2).lower() == "subscription":
                    self._sub(m.group(3))
            if isinstance(value.get("entries"), dict):  # memory
                for k, e in value["entries"].items():
                    if isinstance(e, dict):
                        self._sub(e.get("subscription"))
                        self._title(e.get("title"))
            for k, v in value.items():
                self.collect(v, k)
        elif isinstance(value, list):
            for v in value:
                self.collect(v, key)

    # ------------------------------------------------------------------ application (pass 2)
    def sub(self, s: str) -> str:
        parts = re.split(r"(,\s*)", s)
        return "".join(self.subs.get(p.strip().lower(), p) if i % 2 == 0 and p.strip() else p for i, p in enumerate(parts))

    def title(self, t: str) -> str:
        return self.titles.get(t.strip().lower(), f"{HE_TITLE} 000" if HEBREW_RE.search(t) else "Example finding 000")

    def _line(self, line: str, resource_n: list[int]) -> str:
        if not line.strip():
            return line
        m = LABEL_RE.match(line)
        if m:
            prefix, label, rest = m.groups()
            low = label.lower()
            if low == "subscription":
                return f"{prefix}{label}: {self.sub(rest)}"
            if low in KEEP_LABELS:
                return line
            if low == "resource":
                resource_n[0] += 1
                return f"{prefix}{label}: example-resource-{resource_n[0]}"
            body = HE_TEXT if HEBREW_RE.search(rest) else EN_TEXT
            return f"{prefix}{label}: {body}"
        bullet = re.match(r"^(\s*(?:[-*•]\s+|\d+\.\s+)?)", line)
        prefix = bullet.group(1) if bullet else ""
        return prefix + (HE_TEXT if HEBREW_RE.search(line) else EN_TEXT)

    def free_text(self, value: Any, key: str) -> Any:
        if isinstance(value, list):
            return [self.free_text(v, key) for v in value]
        if not isinstance(value, str) or not value:
            return value
        n = [0]
        out = "\n".join(self._line(ln, n) for ln in value.split("\n"))
        # a reason / note keeps a recognisable generic wording
        if key in ("reason", "exceptionReason") and "\n" not in value:
            return HE_REASON if HEBREW_RE.search(value) else "Example reason"
        if key == "versionNotes":
            return HE_NOTE if HEBREW_RE.search(value) else "Example note"
        return out

    def _final_strings(self, s: str) -> str:
        s = EMAIL_RE.sub("owner@example.com", s)
        return DIGITS_RE.sub(lambda m: "0" * len(m.group(0)), s)

    def apply(self, value: Any, key: str | None = None, parent: dict | None = None) -> Any:
        if isinstance(value, dict):
            return self._apply_dict(value)
        if isinstance(value, list):
            if key in FREE_TEXT_KEYS:
                return self.free_text(value, key)
            if key == "subscriptionIds":
                return [self.sub(s) if isinstance(s, str) else s for s in value]
            if key == "_resources":
                return [f"example-resource-{i + 1}" for i, r in enumerate(value) if isinstance(r, str)]
            return [self.apply(v, key, parent) for v in value]
        if isinstance(value, str):
            return self._apply_str(value, key, parent)
        return value

    def _apply_str(self, value: str, key: str | None, parent: dict | None) -> str:
        p = parent or {}
        if key in META_FIXED and value:
            return META_FIXED[key]
        if value.startswith("data:"):  # evidence screenshots, the cover image: never keep the bytes
            return TINY_PNG
        if key == "message" and p.get("requiresConfirmation") is True:  # the server's own confirmation sentence (category + count only)
            return self._final_strings(value)
        if key == "_tempActionReason" and value:
            return value if value in TEMP_REASON_ENUM else (HE_REASON if HEBREW_RE.search(value) else "Example reason")
        if key in ("rule_key", "_ruleKey") and value:
            return self.rule_key(value)
        if key in ("_sourceSubscription", "_sourceSubscriptions") and value:
            return self.sub(value)
        if key == "key" and "::" in value and p.get("ok") is True:
            return self.memory_key(value)
        if key in FREE_TEXT_KEYS and value:
            return self._final_strings(self.free_text(value, key))
        if key in TITLE_KEYS and value:
            return self.title(value)
        if key in ("id", "productId", "product_id") and value in self.prod_id:
            return self.prod_id[value]
        if key in ("productName", "name") and value in self.prod_name:
            return self.prod_name[value]
        if key == "owner" and value:
            if value.lower() in self.subs:
                return self.subs[value.lower()]
            if value in self.owners:
                return self.owners[value]
            if any(part.strip().lower() in self.subs for part in value.split(",")):  # a merged pipeline finding: "<sub>, <sub>"
                return self.sub(value)
        if key == "subscription" and value:
            return self.sub(value)
        if key == "subscriptionIds" and value:
            return self.sub(value)
        if key == "source_ip" and value in self.ips:
            return self.ips[value]
        if key == "entity_id" and value:
            et = p.get("entity_type")
            if et == "finding":
                return self.title(value)
            if et == "product":
                return self.prod_id.get(value, value)
        if key == "pattern" and value:
            return "example-pattern"
        if key == "email" and value:
            return "owner@example.com"
        return self._final_strings(value)

    def _apply_dict(self, d: dict) -> dict:
        if isinstance(d.get("entries"), dict) and "version" in d and not isinstance(d.get("findings"), list):
            # product memory: the map key is `subscription::title` (lower-cased): rebuild it from the mapped parts
            entries = {}
            for _k, e in d["entries"].items():
                ne = {k: self.apply(v, k, e) for k, v in e.items()}
                ne["subscription"] = self.sub(e["subscription"]).lower()
                ne["title"] = self.title(e["title"]).lower()
                entries[f"{ne['subscription']}::{ne['title']}"] = ne
            return {**{k: self.apply(v, k, d) for k, v in d.items() if k != "entries"}, "entries": entries}
        out: dict = {}
        for k, v in d.items():
            if k == "details" and isinstance(v, dict):
                out[k] = {dk: self.apply(dv, dk, v) for dk, dv in v.items()}
            else:
                out[k] = self.apply(v, k, d)
        return out

    def url(self, url: str) -> str:
        for orig, new in self.prod_id.items():
            url = re.sub(rf"(?<=/){re.escape(orig)}(?=/|$|\?)", new, url)
        return url

    def text_with_ids(self, s: str) -> str:
        for orig, new in self.prod_id.items():
            s = s.replace(orig, new)
        return s

    # ------------------------------------------------------------------ leak self-check
    def tracked_originals(self) -> list[tuple[str, str]]:
        tables = {"product id": self.prod_id, "product name": self.prod_name, "subscription": self.subs, "owner": self.owners, "ip": self.ips, "title": self.titles, "rule id": self.rules}
        return [(t, v) for t, tab in tables.items() for v in tab if len(v) >= 4 and v.lower() not in self.seeded and not v.lower().startswith(("example", "fixture-", "sub-"))]


def anonymise(files: dict[str, dict], meta: dict, seeded: set[str] | None = None) -> tuple[dict[str, dict], dict]:
    """files: name -> {url, status, body}. Returns anonymised copies; raises if a tracked real value survived."""
    a = Anonymiser(seeded)
    order = ["pipeline", "products.list", "products.detail", "exceptions", "memory", "versions.detail", "audit-log", "audit-log.filtered"]
    names = [n for n in order if n in files] + [n for n in files if n not in order]
    for n in names:
        if n not in SKIP_FILES:
            a.collect(files[n]["body"])
            if "request" in files[n]:
                a.collect(files[n]["request"])
    # product ids of seeded rows that only appear in URLs / meta
    for n in names:
        for m in re.finditer(r"/api/(?:products|pipeline)/([^/?]+)", files[n].get("url", "")):
            a._prod(m.group(1))
    for key in ("products", "richProduct", "memoryProduct"):
        v = meta.get(key)
        for pid in v if isinstance(v, list) else [v]:
            a._prod(pid)
    for pid in (meta.get("writesInCopy") or {}).get("products", []):
        a._prod(pid)

    out: dict[str, dict] = {}
    for n in files:
        f = files[n]
        body = f["body"] if n in SKIP_FILES else a.apply(f["body"])
        out[n] = {"url": a.url(f.get("url", "")), "status": f["status"], "body": body}
        # optional write-fixture fields: how it was produced (`method`, `request`), response `headers`, `source` of a hand-built one
        if "method" in f:
            out[n] = {"url": out[n]["url"], "method": f["method"], "status": f["status"], **({"request": a.apply(f["request"])} if "request" in f else {}),
                      **({"headers": f["headers"]} if "headers" in f else {}), "body": body}
        elif "source" in f:
            out[n] = {"url": out[n]["url"], "status": f["status"], "source": f["source"], "body": body}

    new_meta = json.loads(json.dumps(meta))
    for key in ("products", "richProduct", "memoryProduct"):
        v = new_meta.get(key)
        if isinstance(v, list):
            new_meta[key] = [a.prod_id.get(x, x) for x in v]
        elif isinstance(v, str):
            new_meta[key] = a.prod_id.get(v, v)
    if "seededInCopy" in new_meta:
        new_meta["seededInCopy"] = [a.text_with_ids(s) for s in new_meta["seededInCopy"]]
    if "writesInCopy" in new_meta:
        w = new_meta["writesInCopy"]
        w["products"] = [a.prod_id.get(x, x) for x in w.get("products", [])]
        for key in ("seeded", "patchedInProcess", "notes"):
            if key in w:
                w[key] = [a.text_with_ids(x) for x in w[key]]

    blob = json.dumps({"files": out, "meta": new_meta}, ensure_ascii=False).lower()
    def present(v: str, text: str) -> bool:
        # whole-token match: a short real id such as "test" must not match inside "latestVersion"
        return re.search(rf"(?<![a-z0-9]){re.escape(v.lower())}(?![a-z0-9])", text) is not None

    leaked = [(t, len(v), [n for n in out if present(v, json.dumps(out[n], ensure_ascii=False).lower())]) for t, v in a.tracked_originals() if present(v, blob)]
    if leaked:
        # never print the value itself
        raise SystemExit(f"ABORT: {len(leaked)} real value(s) survived anonymisation (nothing written): {leaked[:5]} (table, length, files)")
    return out, new_meta

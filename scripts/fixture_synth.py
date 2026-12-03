"""Hand-built SYNTHETIC report data for the Phase 5 fixtures (used by scripts/record-api-fixtures.py, writes section).

Nothing here is real. The values only LOOK real (GUID subscriptions and rule ids, realistic titles, a person's name, a corporate e-mail,
Azure-style resource paths, screenshots as data URLs) so that scripts/fixture_anonymiser.py is exercised on the shapes it must handle:
the recorder aborts, writing nothing, if any of these originals survives into a committed fixture.

The shapes follow the LEGACY app exactly:
* a report snapshot / autosave / state file = `{version: 1, meta, findings, formDraft}` (static/js/src/findings.js buildSnapshot);
* a finding = id, category, title, severity, description, impact, technical[], policies[], recs[], priority, owner, evidence[], exception
  plus the legacy `_` fields `_ruleKey`, `_sourceSubscription(s)`, `_resources`, `_pipelineScan`, `_matchedLoosely`, `_wasTempActioned`,
  `_tempActionReason` (backend/routes/pipeline.py, findings.js applySnapshot).
"""
from __future__ import annotations

import base64
import hashlib
import struct
import zlib

SUB_A = "3f6c1d9a-2b7e-4a58-9c41-d0e5a8b7c612"
SUB_B = "a91e47c0-85d3-4f2b-b6a9-12c3d4e5f607"
SUB_C = "7d2b5e18-0c9f-43a6-8e17-5a6b7c8d9e01"
RULE_1 = "b7e1d2c3-4a5f-4e6d-9c8b-1a2b3c4d5e6f"
RULE_2 = "c8f2e3d4-5b6a-4f7e-8d9c-2b3c4d5e6f70"
RULE_3 = "d9a3f4e5-6c7b-408f-9eac-3c4d5e6f7081"
RULE_4 = "e0b4a5f6-7d8c-419a-8fbd-4d5e6f708192"
PERSON = "Dana Levi"
PERSON_EMAIL = "dana.levi@acme-ministry.example.org"
CLIENT_NAME = "Acme Ministry Cloud Platform"
ORG_NAME = "Acme Ministry"


# ---------------------------------------------------------------------------------------------------------------- screenshots
def _png(size: int, seed: int) -> bytes:
    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    rows = b"".join(b"\x00" + bytes(((x * 17 + y * 31 + seed) % 256) for x in range(size) for _ in range(3)) for y in range(size))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")


def png_data_url(size: int = 12, seed: int = 1) -> str:
    return "data:image/png;base64," + base64.b64encode(_png(size, seed)).decode()


def jpeg_like_data_url() -> str:
    """Not a decodable JPEG: only a long `data:image/jpeg;base64,...` string (deterministic noise), to prove no bytes survive."""
    noise = b"".join(hashlib.sha256(bytes([i])).digest() for i in range(12))
    return "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ" + base64.b64encode(noise).decode()


# ---------------------------------------------------------------------------------------------------------------- building blocks
def tech(sub: str, resource: str, rtype: str = "storageAccount", region: str = "westeurope") -> list[str]:
    return ["Cloud: Azure", f"Subscription: {sub}", f"Region: {region}", f"Resource: {resource}", f"Type: {rtype}"]


def finding(fid: str, title: str, sev: str, cat: str, owner: str, **kw) -> dict:
    f = {
        "id": fid,
        "category": cat,
        "title": title,
        "severity": sev,
        "description": f"{title} was detected on the platform.\nThe exposure allows unintended access from outside the boundary.",
        "impact": "An attacker could read or change data without authorisation.",
        "technical": tech(owner, "stdemo-prod-01"),
        "policies": ["ISO 27001", "NIST CSF", "CIS Controls"],
        "recs": ["1. Restrict the public network access.", "2. Review the access policy.", f"- Contact {PERSON} ({PERSON_EMAIL}) for the exception form."],
        "priority": "",
        "owner": owner,
        "evidence": [],
        "exception": {"active": False, "reason": ""},
    }
    f.update(kw)
    return f


def meta(client: str = CLIENT_NAME, subs: str = f"{SUB_A}, {SUB_B}", **kw) -> dict:
    m = {
        "client": client,
        "subscriptionIds": subs,
        "cloud": "azure",
        "env": "prod,dev",
        "range": "01/11/2026 - 30/11/2026",
        "consultant": PERSON,
        "reportDate": "30/11/2026",
        "reportRisk": "בינונית",
        "execSummary": f"The platform {client} was reviewed.\n\nThe main topics are public exposure and weak identity controls.",
        "keyTopics": "Public network exposure\nWeak identity controls\nMissing logging",
        "teamName": "Cloud Security Team",
        "orgName": ORG_NAME,
        "footerText": f"{ORG_NAME} - confidential",
        "coverNote": f"Prepared by {PERSON}",
        "coverImage": None,
        "reportVersion": "1.0",
        "reportLang": "he",
    }
    m.update(kw)
    return m


def empty_form_draft(next_id: str = "CSPM-001") -> dict:
    return {
        "editingIndex": None, "id": next_id, "title": "", "severity": "medium", "category": "CSPM", "description": "", "impact": "", "technical": "",
        "policies": "", "recs": "", "owner": "", "prioritySelect": "", "priorityCustom": "", "evidence": [],
    }


def snapshot(m: dict, findings: list[dict], form_draft: dict | None = None, **top) -> dict:
    s = {"version": 1, "meta": m, "findings": findings}
    if form_draft is not None:
        s["formDraft"] = form_draft
    s.update(top)
    return s


# ---------------------------------------------------------------------------------------------------------------- version snapshots
def snap_import_published() -> dict:
    """A report built from a Wiz import: rule keys and source subscriptions on every finding, a priority, two categories."""
    fs = [
        finding("CSPM-001", "Storage account allows public blob access", "critical", "CSPM", SUB_A, _ruleKey=f"configurationfindings|{RULE_1}", _sourceSubscription=SUB_A,
                priority="בינונית (30–60 ימים)"),
        finding("CSPM-002", "Key vault has soft delete disabled", "high", "CSPM", SUB_B, _ruleKey=f"configurationfindings|{RULE_2}", _sourceSubscription=SUB_B,
                technical=tech(SUB_B, "kv-demo-02", "keyVault")),
        finding("HSPM-001", "Virtual machine misses the endpoint agent", "medium", "HSPM", SUB_A, _ruleKey=f"hostconfigurationruleassessments|{RULE_3}", _sourceSubscription=SUB_A,
                technical=tech(SUB_A, "vm-demo-03", "virtualMachine")),
    ]
    return snapshot(meta(), fs, empty_form_draft("CSPM-003"))


def snap_legacy_old() -> dict:
    """An old snapshot: `env` holds the cloud provider (no `cloud`), no reportLang / team / cover, no formDraft, lists as newline strings,
    a single evidence string, findings that lack policies / priority / evidence, a Hebrew title."""
    m = {k: v for k, v in meta(env="aws").items() if k not in ("cloud", "reportLang", "teamName", "coverImage", "reportVersion", "footerText", "coverNote")}
    arrays = finding("CSPM-001", "Storage account allows public blob access", "high", "CSPM", SUB_A)
    strings = finding(
        "CSPM-002", "Network security group allows any inbound", "medium", "CSPM", SUB_B,
        technical="\n".join(tech(SUB_B, "nsg-demo-01", "networkSecurityGroup")),
        policies="ISO 27001\nNIST CSF",
        recs="1. Remove the any-any rule.\n2. Document the approved ports.",
        evidence=png_data_url(10, 3),
        exception={"active": True, "reason": f"Accepted by {PERSON}: internal test network."},
    )
    hebrew = finding("EOLM-001", "חשבון אחסון חשוף לציבור", "low", "EOLM", f"{SUB_A}, {SUB_C}")
    for k in ("policies", "priority", "evidence"):
        hebrew.pop(k)
    return snapshot(m, [arrays, strings, hebrew])


def snap_exceptions() -> dict:
    """The four exception kinds the legacy app stores (+ the loose match marker and a plain active finding)."""
    fs = [
        finding("CSPM-001", "Storage account allows public blob access", "high", "CSPM", SUB_A, _ruleKey=f"configurationfindings|{RULE_1}", _sourceSubscription=SUB_A,
                exception={"active": True, "reason": "Accepted risk: public website assets only."}),  # 1. exclude (legacy plain)
        finding("CSPM-002", "Key vault has soft delete disabled", "medium", "CSPM", SUB_B, _ruleKey=f"configurationfindings|{RULE_2}", _sourceSubscription=SUB_B,
                exception={"active": True, "reason": "Acknowledged by the owner, not printed.", "kind": "acknowledge"}),  # 2. acknowledge (hidden)
        finding("CSPM-003", "Virtual machine misses the endpoint agent", "high", "CSPM", SUB_A, _sourceSubscription=SUB_A,
                exception={"active": True, "reason": "Fix planned next sprint.", "source": "temp_excepted"}),  # 3. temporary (one report only)
        finding("CSPM-004", "Database allows public network access", "critical", "CSPM", SUB_C, _sourceSubscription=SUB_C,
                _wasTempActioned=True, _tempActionReason="excepted"),  # 4. a temp exception from the last report, consumed: active again + reminder
        finding("CSPM-005", "Function app uses an old runtime", "low", "CSPM", SUB_B, _ruleKey=f"configurationfindings|{RULE_4}", _sourceSubscription=SUB_B,
                _matchedLoosely=True, exception={"active": True, "reason": "Restored from product memory (loose match)."}),
        finding("CSPM-006", "Container registry allows anonymous pull", "medium", "CSPM", SUB_A),
    ]
    return snapshot(meta(), fs, empty_form_draft("CSPM-007"))


def snap_evidence() -> dict:
    fs = [
        finding("CSPM-001", "Storage account allows public blob access", "high", "CSPM", SUB_A, evidence=[png_data_url(12, 1), png_data_url(16, 2)]),
        finding("CSPM-002", "Key vault has soft delete disabled", "medium", "CSPM", SUB_B, evidence=[jpeg_like_data_url()]),
        finding("CSPM-003", "Virtual machine misses the endpoint agent", "low", "CSPM", SUB_A, evidence=[]),
    ]
    return snapshot(meta(coverImage=png_data_url(20, 9)), fs, empty_form_draft("CSPM-004"))


def snap_formdraft() -> dict:
    fs = [
        finding("CSPM-001", "Storage account allows public blob access", "high", "CSPM", SUB_A),
        finding("CSPM-002", "Key vault has soft delete disabled", "medium", "CSPM", SUB_B),
    ]
    draft = {
        "editingIndex": 1, "id": "CSPM-002", "title": "Key vault has soft delete disabled (edit in progress)", "severity": "high", "category": "CSPM",
        "description": "Edited description that was not saved yet.\nSecond line.", "impact": "An edited impact.", "technical": "\n".join(tech(SUB_B, "kv-demo-02", "keyVault")),
        "policies": "ISO 27001\nNIST CSF", "recs": "1. Enable soft delete.\n2. Enable purge protection.", "owner": SUB_B,
        "prioritySelect": "בינונית (30–60 ימים)", "priorityCustom": "14 ימים", "evidence": [png_data_url(10, 5)],
    }
    return snapshot(meta(), fs, draft)


def pipeline_draft() -> tuple[dict, list[dict]]:
    """What a finished pipeline scan leaves in a DRAFT (backend/routes/pipeline.py): (snapshot_data, finding rows)."""
    resources = [f"/subscriptions/{SUB_A}/resourceGroups/rg-demo/providers/Microsoft.Storage/storageAccounts/stdemo{n:02d}" for n in range(1, 9)]
    capped_tech = tech(SUB_A, "stdemo01") + [f"Resource: {r}" for r in resources[1:4]] + ["ועוד 4..."]
    fs = [
        finding("CSPM-001", "Storage account allows public blob access", "high", "CSPM", f"{SUB_A}, {SUB_B}", _pipelineScan=True, _sourceSubscription=SUB_A,
                _sourceSubscriptions=[SUB_A, SUB_B], _resources=resources, _ruleKey=f"configurationfindings|{RULE_1}", technical=capped_tech),
        finding("CSPM-002", "Key vault has soft delete disabled", "medium", "CSPM", SUB_C, _pipelineScan=True, _sourceSubscription=SUB_C,
                _ruleKey=f"configurationfindings|{RULE_2}"),
        finding("CSPM-003", "Virtual machine misses the endpoint agent", "high", "CSPM", SUB_A, _pipelineScan=True, _sourceSubscription=SUB_A,
                _ruleKey=f"hostconfigurationruleassessments|{RULE_3}", _matchedLoosely=True, exception={"active": True, "reason": "Restored from product memory."}),
        finding("CSPM-004", "Database allows public network access", "critical", "CSPM", SUB_B, _pipelineScan=True, _sourceSubscription=SUB_B,
                _wasTempActioned=True, _tempActionReason="excepted"),
        finding("CSPM-005", "Function app uses an old runtime", "low", "CSPM", SUB_C, _pipelineScan=True, _sourceSubscription=SUB_C,
                _ruleKey=f"inventoryfindings|{RULE_4}", exception={"active": True, "reason": "Acknowledged.", "kind": "acknowledge"}),
        finding("VULN-001", "Vulnerabilities on virtual machines", "high", "VULN", f"{SUB_A}, {SUB_B}", _pipelineScan=True,
                _sourceSubscription=SUB_A, _sourceSubscriptions=[SUB_A, SUB_B]),
    ]
    data = {
        "meta": {"client": CLIENT_NAME, "subscriptionIds": f"{SUB_A}, {SUB_B}, {SUB_C}", "reportVersion": "1.0"},
        "findings_count": len(fs), "_scan_status": "done", "_scan_total": 9, "_excluded_by_rules": 3,
        "_unmatched_memory": [{"subscription": SUB_A, "title": "storage account was removed from scope", "source": "excepted"}],
    }
    return data, fs


def many_findings(n: int, category: str = "CSPM") -> list[dict]:
    return [finding(f"{category}-{i:03d}", f"Storage account {i:03d} allows public blob access", "medium", category, SUB_A) for i in range(1, n + 1)]


# ---------------------------------------------------------------------------------------------------------------- autosave (localStorage)
AUTOSAVE_KEY = "cspm_report_autosave"


def autosave_minimal() -> dict:
    """What the legacy app writes for a brand-new, untouched report."""
    return snapshot(
        {
            "client": "", "subscriptionIds": "", "cloud": "", "env": "", "range": "", "consultant": "", "reportDate": "", "reportRisk": "", "execSummary": "",
            "keyTopics": "", "teamName": "", "orgName": "", "footerText": "", "coverNote": "", "coverImage": None, "reportVersion": "1.0", "reportLang": "he",
        },
        [], empty_form_draft("CSPM-001"),
    )


def autosave_full() -> dict:
    s = snap_exceptions()
    s["meta"] = meta(coverImage=png_data_url(20, 9))
    s["findings"][0]["evidence"] = [png_data_url(12, 1)]
    s["findings"].append(finding("CSPM-007", "Storage account allows public blob access", "high", "CSPM", f"{SUB_A}, {SUB_B}", _pipelineScan=True, _sourceSubscription=SUB_A,
                                 _sourceSubscriptions=[SUB_A, SUB_B], _resources=[f"stdemo{n:02d}" for n in range(1, 7)], _ruleKey=f"configurationfindings|{RULE_1}"))
    s["formDraft"] = snap_formdraft()["formDraft"]
    return s


def autosave_formdraft() -> dict:
    return snap_formdraft()


def autosave_legacy_old() -> dict:
    return snap_legacy_old()


def autosave_unknown_keys() -> dict:
    """Keys this code base does not know (a newer legacy build, a hand-edited file): they must survive a round trip."""
    s = snap_import_published()
    s["meta"]["syntheticExtraMeta"] = "synthetic-extra-1"
    s["findings"][0]["syntheticExtraFinding"] = {"flag": True, "n": 3}
    s["findings"][1]["syntheticExtraList"] = ["synthetic-extra-2"]
    s["syntheticExtraTop"] = "synthetic-extra-3"
    return s


def autosave_future_version() -> dict:
    """`version` > 1: the new UI must not overwrite it (plan: refuse to overwrite an autosave with version > 1)."""
    s = snap_import_published()
    s["version"] = 2
    s["syntheticExtraTop"] = "synthetic-extra-4"
    return s


AUTOSAVES = {
    "minimal": autosave_minimal,
    "full": autosave_full,
    "formdraft": autosave_formdraft,
    "legacy-old": autosave_legacy_old,
    "unknown-keys": autosave_unknown_keys,
    "future-version": autosave_future_version,
}

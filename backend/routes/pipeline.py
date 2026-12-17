from __future__ import annotations

import calendar
import logging
import os
import re
import threading
import time
import urllib.error
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import UTC, datetime, timedelta

from flask import Blueprint, current_app, jsonify, request
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError

from backend.database import db
from backend.models import Finding, Product, ProductMemoryEntry, ReportSnapshot
from backend.scan_state import scan_jobs as _scan_jobs, scan_jobs_lock as _lock
from backend.services.audit_service import record_event
from backend.services.auth_service import require_role
from backend.services.exclude_matching import (
    item_namespace, load_active_matcher, map_category_from_entity as _map_category_from_entity,
    principal_tech_lines, eapm_role_from_description, with_namespace_line,
)
from backend.services.priority_defaults import default_priority_for_severity
from backend.services.memory_matching import MemoryIndex, compute_unmatched, norm, rule_key_for
from backend.graphql.queries import QUERY_TYPE_MAP
from backend.services.wiz_reference import (
    RESOURCE_CAP, build_wiz_reference, format_resource_value, resolve_account_ids,
)
from backend.services.wiz_service import (
    WizFilterRejectedError, WizService, build_bulk_filter, narrow_ssc_to_subscription,
)

pipeline_bp = Blueprint("pipeline", __name__)
_log = logging.getLogger(__name__)

_FREQ_MONTHS = {
    "monthly": 1,
    "quarterly": 3,
    "annual": 12,
}

_STATUS_ORDER = {"overdue": 0, "due_this_month": 1, "upcoming": 2, "no_scans": 3}

# Completed scan jobs are kept in _scan_jobs for this many seconds so in-flight
# polls can still read the final status, then they are evicted.
_SCAN_JOB_TTL = 600  # 10 minutes


# ── Helpers ──────────────────────────────────────────────────────────────────

def _evict_stale_scan_jobs() -> None:
    """Remove completed/errored scan jobs older than _SCAN_JOB_TTL seconds.
    Must be called with _lock already held by the caller.
    """
    cutoff = time.monotonic() - _SCAN_JOB_TTL
    stale = [
        sid for sid, job in _scan_jobs.items()
        if job.get("status") in ("done", "error") and job.get("completed_at", 0) < cutoff
    ]
    for sid in stale:
        _scan_jobs.pop(sid, None)


def _safe_id(v) -> str | None:
    v = str(v or "").strip()
    if not v or ".." in v or "/" in v or "\\" in v:
        return None
    return v


def _add_months(dt: datetime, months: int) -> datetime:
    total_months = dt.month + months - 1
    year = dt.year + total_months // 12
    month = total_months % 12 + 1
    day = min(dt.day, calendar.monthrange(year, month)[1])
    return dt.replace(year=year, month=month, day=day)


def _last_published(product_id: str, environment: str | None = None) -> ReportSnapshot | None:
    """The product's last published snapshot; ``environment`` (item h) limits it to that environment ('' = none), None = any."""
    q = ReportSnapshot.query.filter_by(product_id=product_id, status="published")
    if environment is not None:
        q = q.filter_by(environment=environment)
    return q.order_by(ReportSnapshot.published_at.desc()).first()


def _pipeline_status(published_at: datetime | None, frequency: str) -> tuple[str, str | None]:
    if published_at is None:
        return "no_scans", None

    months = _FREQ_MONTHS.get(frequency, 3)
    if published_at.tzinfo is None:
        published_at = published_at.replace(tzinfo=UTC)
    next_due = _add_months(published_at, months)
    today = datetime.now(UTC)

    if next_due.date() < today.date():
        status = "overdue"
    elif next_due.date() <= (today + timedelta(days=30)).date():
        status = "due_this_month"
    else:
        status = "upcoming"

    return status, next_due.strftime("%Y-%m-%dT%H:%M:%SZ")


def _next_major_version(product_id: str, environment: str = "") -> tuple[str, str]:
    """Return (version_str, "major") for a new scan of one environment (versions are numbered per (product, environment)).

    Uses id DESC so that a published snapshot always beats an old abandoned draft.
    Raises ValueError("draft_exists") if the most recent snapshot OF THAT ENVIRONMENT is a draft.
    """
    last = (
        ReportSnapshot.query
        .filter_by(product_id=product_id, environment=environment)
        .order_by(ReportSnapshot.id.desc())
        .first()
    )
    if last is None:
        return "1.0", "major"
    if last.status == "draft":
        raise ValueError("draft_exists")
    try:
        major = int(last.version.split(".")[0])
    except (ValueError, AttributeError):
        major = 1
    return f"{major + 1}.0", "major"


def _extract_finding_title(f: dict) -> str:
    """Mirror wizi.js import function title extraction for exception-key matching.

    Each branch matches the corresponding importXxxFinding function so that
    titles stored by the UI (via saveToProductMemory) round-trip correctly.
    """
    qtype = f.get("queryType", "")

    if qtype == "issues":
        rules = f.get("sourceRules") or []
        rule_name = rules[0].get("name") if rules else ""
        return rule_name or f.get("description") or f.get("id", "")

    if qtype == "configurationFindings":
        rule = f.get("rule") or {}
        return rule.get("name") or f.get("name") or ""

    if qtype == "inventoryFindings":
        rule = f.get("rule") or {}
        return rule.get("name") or f"Inventory Finding {f.get('id', '')}"

    if qtype == "vulnerabilityFindings":
        return f.get("name") or f.get("detailedName") or ""

    if qtype == "hostConfigurationRuleAssessments":
        rule = f.get("rule") or {}
        return rule.get("name") or ""

    if qtype == "dataFindingsV2":
        classifier = f.get("dataClassifier") or {}
        return f.get("name") or classifier.get("name") or ""

    if qtype == "secretInstances":
        rule = f.get("rule") or {}
        return f.get("name") or rule.get("name") or ""

    if qtype == "excessiveAccessFindings":
        return f.get("name") or ""

    if qtype == "networkExposures":
        entity = f.get("exposedEntity") or {}
        return "Network Exposure — " + (entity.get("name") or f.get("id", ""))

    if qtype == "endOfLifeFindings":
        tech = f.get("technology") or {}
        asset = f.get("vulnerableAsset") or {}
        res = f.get("resource") or {}
        tech_label = f.get("detailedName") or tech.get("name") or "End of Life Asset"
        if not f.get("detailedName") and tech.get("version"):
            tech_label = tech_label + " " + tech.get("version")
        resource_name = asset.get("name") or res.get("name") or ""
        return tech_label + (" — " + resource_name if resource_name else "")

    if qtype == "malwareFindings":
        return f.get("name") or f"Malware Finding {f.get('id', '')}".strip()

    if qtype == "softwareSupplyChainFindings":
        res = f.get("resource") or {}
        pkg_name = f.get("packageName") or f.get("name") or "Software Package"
        pkg_version = f.get("packageVersion") or ""
        return pkg_name + (" " + pkg_version if pkg_version else "") + (" — " + res["name"] if res.get("name") else "")

    return f.get("name") or ""


def _extract_rule_id(f: dict) -> str:
    """Return a stable rule-level key for aggregating findings across subscriptions.

    Mirrors getWiziRuleId() from wizi.js: uses the rule/CVE/classifier ID so the
    same rule found in multiple subscriptions collapses into one Finding record.
    """
    qtype = f.get("queryType", "")
    fid = f.get("id", "")

    if qtype == "issues":
        rules = f.get("sourceRules") or []
        return (rules[0].get("id") or rules[0].get("name") if rules else "") or fid

    if qtype in ("configurationFindings", "hostConfigurationRuleAssessments", "inventoryFindings"):
        rule = f.get("rule") or {}
        return rule.get("id") or rule.get("shortId") or fid

    if qtype == "vulnerabilityFindings":
        return f.get("name") or f.get("detailedName") or fid

    if qtype == "endOfLifeFindings":
        return f.get("detailedName") or f.get("name") or fid

    if qtype == "dataFindingsV2":
        cls = f.get("dataClassifier") or {}
        return cls.get("id") or cls.get("name") or fid

    if qtype == "secretInstances":
        rule = f.get("rule") or {}
        return f.get("name") or rule.get("name") or fid

    if qtype == "excessiveAccessFindings":
        return f.get("name") or fid

    if qtype == "softwareSupplyChainFindings":
        return (f.get("packageName") or "") + "@" + (f.get("packageVersion") or "")

    if qtype == "networkExposures":
        return (f.get("type") or "") + "_" + (f.get("portRange") or "")

    return fid


# ── Finding-transformation helpers (mirror importXxxFinding in wizi.js) ──────

_SEV_MAP = {
    "CRITICAL": "critical", "HIGH": "high", "MEDIUM": "medium",
    "LOW": "low", "INFORMATIONAL": "info", "INFO": "info", "NONE": "info",
}
_SUBSCRIPTION_LINE = re.compile(r"^(Subscriptions?|Account|Cloud Account):", re.IGNORECASE)

_SEV_LABELS = {
    "critical": "קריטי", "high": "גבוה", "medium": "בינוני",
    "low": "נמוך", "info": "מידע",
}


def _map_severity(sev: str) -> str:
    return _SEV_MAP.get((sev or "").upper(), "medium")


def _extract_recs(rule: dict, sev_label: str) -> list:
    """Mirror extractRecommendations() from wizi.js."""
    recs: list = []
    ri = (rule.get("remediationInstructions") or "").strip()
    if ri:
        cleaned = re.sub(r'```(?:\w*\n)?([\s\S]*?)```', lambda m: m.group(1).strip(), ri)
        cleaned = re.sub(r'\s*\n\s*', '\n', cleaned)
        for line in cleaned.split('\n'):
            line = line.strip()
            if len(line) < 15 or re.match(r'^note:', line, re.IGNORECASE):
                continue
            recs.append(line)

    if not recs and rule.get("description"):
        for s in re.split(r'(?:\.\s+|\n)', rule["description"]):
            s = re.sub(r'\s+', ' ', s).strip()
            if re.match(r'^this rule (checks|fails|skips|is)', s, re.IGNORECASE):
                continue
            if re.search(r'it is recommended|you should|we recommend|consider ', s, re.IGNORECASE) and 20 <= len(s) < 400:
                recs.append(s.rstrip('.'))

    if not recs:
        recs.append(f'לטפל בממצא בהתאם לרמת החומרה ({sev_label})')
    return recs


def _first_sentence(text: str) -> str:
    if not text:
        return ""
    lines = [s.strip() for s in re.split(r'[.\n]', text) if s.strip()]
    return lines[0] if lines else ""


def _contributing_subscriptions(f: dict) -> list:
    """BL-31: ordered, de-duplicated subscription names behind a raw node.

    The fetching subscription first, then every subscription merged into the node
    by the cross-subscription aggregation (``_subscriptions``)."""
    out: list = []
    for name in [f.get("_sourceSubscription") or ""] + list(f.get("_subscriptions") or []):
        if name and name not in out:
            out.append(name)
    return out


def _reference_line(qtype: str, items: list, names: list, ext_ids_by_name: dict | None) -> str | None:
    """Wiz portal "Reference: <url>" technical line for an aggregated finding, or None (never invented).

    Account ids: the items' own (vulnerableAsset.subscriptionExternalId / resource.cloudAccount.externalId) first, else the
    scan's resolved ids of each contributing subscription name. Same builders as the browser import (wiz_reference.py)."""
    try:
        ids = resolve_account_ids(qtype, items, names, ext_ids_by_name)
        url = build_wiz_reference(qtype, items, {"subscriptionExternalIds": ids})
    except Exception as exc:  # a Reference line is optional: odd data (e.g. a lone surrogate in a name) must never abort the scan
        _log.warning("Wiz reference line skipped for %s (%s)", qtype, type(exc).__name__)  # no item data in the log
        return None
    return f"Reference: {url}" if url else None


def _transform_finding(f: dict, cat_counters: dict, ext_ids_by_name: dict | None = None) -> dict:
    """Transform a raw Wiz API node into the enriched finding format.

    Mirrors importIssueFinding / importConfigFinding / … from wizi.js so that
    pipeline-scan findings are stored in the same shape as Wizi-bulk-import
    findings and the report editor can render them without special-casing.

    ``ext_ids_by_name``: the scan's resolved Wiz account external ids per subscription name, used for the EOLM / SECR
    "Reference:" line when the nodes themselves carry no account id.
    """
    qtype = f.get("queryType", "")
    subs = f.get("_subscriptions") or []
    owner = ", ".join(subs) if subs else (f.get("_sourceSubscription") or "")

    # ── issues ────────────────────────────────────────────────────────────────
    if qtype == "issues":
        rules = f.get("sourceRules") or []
        rule = rules[0] if rules else {}
        entity = f.get("entitySnapshot") or {}
        sev = _map_severity(f.get("severity", ""))
        cat = _map_category_from_entity(entity)
        sev_label = _SEV_LABELS.get(sev, sev)
        title = rule.get("name") or f.get("description") or f"Wiz Issue {f.get('id', '')}"
        description = f.get("description") or rule.get("name") or ""
        impact = f"חשיפת משאב לסיכון ברמת {sev_label}"
        if entity.get("name"):
            impact += f" — {entity['name']}"
        technical: list = []
        for key, label in [("cloudPlatform", "Cloud"), ("subscriptionName", "Subscription"),
                            ("region", "Region"), ("name", "Entity"), ("nativeType", "Type")]:
            if entity.get(key):
                technical.append(f"{label}: {entity[key]}")
        technical = with_namespace_line(technical, [item_namespace(f, qtype)])  # pod namespace, only when known
        fs = _first_sentence(rule.get("description", ""))
        if fs:
            technical.append(f"Rule: {fs}")
        recs = _extract_recs(rule, sev_label)
        projects = [p.get("name") for p in (f.get("projects") or []) if p.get("name")]
        if projects:
            owner = ", ".join(projects)
        elif entity.get("subscriptionName") and not owner:
            owner = entity["subscriptionName"]
        policies: list = []

    # ── configurationFindings ─────────────────────────────────────────────────
    elif qtype == "configurationFindings":
        rule = f.get("rule") or {}
        resource = f.get("resource") or {}
        sub = resource.get("subscription") or {}
        sev = _map_severity(f.get("severity", ""))
        cat = "CSPM"
        sev_label = _SEV_LABELS.get(sev, sev)
        title = rule.get("name") or f.get("name") or f"Config Finding {f.get('id', '')}"
        description = f.get("name") or rule.get("name") or ""
        impact = f"חשיפת משאב לסיכון ברמת {sev_label}"
        if resource.get("name"):
            impact += f" — {resource['name']}"
        technical = []
        for key, label in [("cloudProvider", "Cloud"), ("name", "Subscription")]:
            if sub.get(key):
                technical.append(f"{label}: {sub[key]}")
        for key, label in [("region", "Region"), ("name", "Resource")]:
            if resource.get(key):
                technical.append(f"{label}: {resource[key]}")
        rtype = resource.get("nativeType") or resource.get("type") or ""
        if rtype:
            technical.append(f"Type: {rtype}")
        # Pod namespace (parsed from resource.providerId), only when known; goes right after the Type line.
        # Like the Resource line, it describes the ONE node kept per rule (the scan does not merge resources).
        technical = with_namespace_line(technical, [item_namespace(f, qtype)])
        if f.get("result"):
            technical.append(f"Result: {f['result']}")
        fs = _first_sentence(rule.get("description", ""))
        if fs:
            technical.append(f"Rule Detail: {fs}")
        recs = _extract_recs(rule, sev_label)
        # Map securitySubCategories → framework names (same logic as JS)
        _framework_priority = [
            "ISO 27001", "NIST CSF", "CIS Controls", "PCI-DSS", "SOC 2",
            "NIST 800-53", "NIST CSF 2.0", "DORA", "NIS2", "CSA CCM",
            "AWS Security Best Practices", "CIS AWS Benchmark", "C5", "IT Security Standards",
        ]
        _framework_patterns = [
            (re.compile(r'^(?:Organizational|Technological|People) controls', re.I), "ISO 27001"),
            (re.compile(r'^\d+ (?:Inventory and Control|Secure Configuration|Account Management|Access Control Management|Malware Defenses|Network Infrastructure|Network Monitoring|Penetration Testing|Reduce Attack|Prevent Compromise|Restrict Internet)', re.I), "CIS Controls"),
            (re.compile(r'^Data and Infrastructure Security|^Access control of cloud service|^Technical vulnerability management|^Security in development', re.I), "CSA CCM"),
            (re.compile(r'^(?:SI|AC|AU|CA|CM|CP|IA|IR|MA|MP|PE|PL|PM|PS|RA|SA|SC|SE) ', re.I), "NIST 800-53"),
            (re.compile(r'^Art \d+.*CHAPTER', re.I), "DORA"),
            (re.compile(r'^Article \d+.*Cybersecurity', re.I), "NIS2"),
            (re.compile(r'^(?:ID|PR|DE|RS|RC|GV)\.[A-Z]{2}', re.I), "NIST CSF"),
            (re.compile(r'^PROTECT -|^IDENTIFY -|^DETECT -|^RESPOND -|^RECOVER -|^GOVERN -', re.I), "NIST CSF 2.0"),
            (re.compile(r'^Elastic Compute Cloud|^Amazon |^AWS ', re.I), "AWS Security Best Practices"),
            (re.compile(r'^A\d+ ', re.I), "CIS AWS Benchmark"),
            (re.compile(r'^\d+\.\d+ (?:System components|Malicious software|Restrict physical|Maintain a policy|Build and maintain|Protect stored|Encrypt transmission|Track and monitor|Regularly test)', re.I), "PCI-DSS"),
            (re.compile(r'^CC\d+', re.I), "SOC 2"),
            (re.compile(r'^Patch Management|^Software & Application Management', re.I), "IT Security Standards"),
        ]
        policy_set: set = set()
        for sc in (f.get("securitySubCategories") or []):
            cat_name = ((sc.get("category") or {}).get("name") or "").strip()
            sc_title = sc.get("title") or ""
            full_text = f"{cat_name} {sc_title}" if cat_name else sc_title
            for pat, name in _framework_patterns:
                if pat.match(full_text) or pat.match(cat_name):
                    policy_set.add(name)
                    break
        policies = [fw for fw in _framework_priority if fw in policy_set][:4]
        if not owner:
            owner = sub.get("name") or ""

    # ── vulnerabilityFindings ─────────────────────────────────────────────────
    elif qtype == "vulnerabilityFindings":
        sev = _map_severity(f.get("severity", ""))
        cat = "VULN"
        sev_label = _SEV_LABELS.get(sev, sev)
        title = f.get("name") or f.get("detailedName") or f"Vuln Finding {f.get('id', '')}"
        description = f.get("CVEDescription") or f.get("description") or title
        impact = f"פגיעות ברמת {sev_label}"
        score = f.get("score")
        if score is not None:
            impact += f" (CVSS: {score})"
        if f.get("hasExploit"):
            impact += " — קיים Exploit ידוע"
        technical = []
        if score is not None:
            technical.append(f"CVSS Score: {score}")
        if f.get("version"):
            technical.append(f"Affected Version: {f['version']}")
        if f.get("hasExploit"):
            technical.append("Exploit Available: כן")
        if f.get("hasFix"):
            technical.append("Fix Available: כן")
        if f.get("fixedVersion"):
            technical.append(f"Fixed Version: {f['fixedVersion']}")
        projects = [p.get("name") for p in (f.get("projects") or []) if p.get("name")]
        if projects:
            technical.append(f"Projects: {', '.join(projects)}")
        if f.get("firstDetectedAt"):
            technical.append(f"First Detected: {f['firstDetectedAt'][:10]}")
        recs = []
        if f.get("remediation"):
            recs.append(f.get("remediation"))
        if f.get("fixedVersion"):
            recs.append(f"עדכון לגרסה: {f['fixedVersion']}")
        if not recs:
            recs.append(f"לטפל בפגיעות בהתאם לרמת החומרה ({sev_label})")
        policies = []
        if not owner and projects:
            owner = ", ".join(projects)

    # ── hostConfigurationRuleAssessments ─────────────────────────────────────
    elif qtype == "hostConfigurationRuleAssessments":
        rule = f.get("rule") or {}
        res = f.get("resource") or {}
        sub = res.get("subscription") or {}
        sev = _map_severity(f.get("severity", ""))
        cat = "HSPM"
        sev_label = _SEV_LABELS.get(sev, sev)
        title = rule.get("name") or f"Host Config Finding {f.get('id', '')}"
        description = rule.get("name") or ""
        impact = f"חשיפת Host לסיכון ברמת {sev_label}"
        if res.get("name"):
            impact += f" — {res['name']}"
        technical = []
        if res.get("cloudPlatform"):
            technical.append(f"Cloud: {res['cloudPlatform']}")
        if sub.get("name"):
            technical.append(f"Subscription: {sub['name']}")
        for key, label in [("region", "Region"), ("name", "Resource"), ("nativeType", "Type")]:
            if res.get(key):
                technical.append(f"{label}: {res[key]}")
        if f.get("result"):
            technical.append(f"Result: {f['result']}")
        if f.get("filePath"):
            technical.append(f"File Path: {f['filePath']}")
        fs = _first_sentence(rule.get("description", ""))
        if fs:
            technical.append(f"Rule Detail: {fs}")
        recs = _extract_recs(rule, sev_label)
        policies = []
        if not owner:
            owner = sub.get("name") or ""

    # ── malwareFindings ───────────────────────────────────────────────────────
    elif qtype == "malwareFindings":
        res = f.get("resource") or {}
        account = res.get("cloudAccount") or {}
        file_details = f.get("fileDetails") or {}
        clf = f.get("classification") or {}
        clf_label = " / ".join(filter(None, [clf.get("familyName"), clf.get("type"), clf.get("platform")]))
        sev = _map_severity(f.get("severity", ""))
        cat = "HSPM"
        sev_label = _SEV_LABELS.get(sev, sev)
        title = f.get("name") or f"Malware Finding {f.get('id', '')}"
        description = f.get("description") or (clf_label + " malware detected" if clf_label else title)
        impact = f"זוהתה תוכנה זדונית ברמת חומרה {sev_label}"
        if res.get("name"):
            impact += f" — {res['name']}"
        technical = []
        if account.get("cloudProvider"):
            technical.append(f"Cloud: {account['cloudProvider']}")
        if account.get("name"):
            technical.append(f"Subscription: {account['name']}")
        if res.get("name"):
            technical.append(f"Resource: {res['name']}")
        rtype = res.get("nativeType") or res.get("type") or ""
        if rtype:
            technical.append(f"Type: {rtype}")
        if file_details.get("path"):
            technical.append(f"File Path: {file_details['path']}")
        if clf_label:
            technical.append(f"Classification: {clf_label}")
        if f.get("detectionType"):
            technical.append(f"Detection Type: {f['detectionType']}")
        if f.get("confidenceLevel"):
            technical.append(f"Confidence: {f['confidenceLevel']}")
        if f.get("sha256"):
            technical.append(f"SHA256: {f['sha256']}")
        recs = [
            "לבצע בידוד מיידי של המשאב הנגוע",
            f"לזהות ולהסיר את קובץ התוכנה הזדונית: {file_details.get('path', 'לא ידוע')}",
            "לבצע סריקה מלאה של הסביבה לזיהוי התפשטות",
        ]
        policies = []
        projects = [p.get("name") for p in (f.get("projects") or []) if p.get("name")]
        if projects:
            owner = ", ".join(projects)
        elif not owner:
            owner = account.get("name") or ""

    # ── dataFindingsV2 ────────────────────────────────────────────────────────
    elif qtype == "dataFindingsV2":
        classifier = f.get("dataClassifier") or {}
        entity = f.get("graphEntity") or {}
        account = f.get("cloudAccount") or {}
        sev = _map_severity(f.get("severity", ""))
        cat = "DSPM"
        sev_label = _SEV_LABELS.get(sev, sev)
        title = f.get("name") or classifier.get("name") or f"Data Finding {f.get('id', '')}"
        description = f"זוהה מידע רגיש מסוג {classifier.get('name') or f.get('name') or 'לא ידוע'}"
        if entity.get("name"):
            description += f" במשאב {entity['name']}"
        impact = f"חשיפת נתונים רגישים ברמת {sev_label}"
        if classifier.get("category"):
            impact += f" (קטגוריה: {classifier['category']})"
        technical = []
        if account.get("cloudProvider"):
            technical.append(f"Cloud: {account['cloudProvider']}")
        if account.get("name"):
            technical.append(f"Account: {account['name']}")
        if entity.get("name"):
            technical.append(f"Entity: {entity['name']}")
        if entity.get("type"):
            technical.append(f"Type: {entity['type']}")
        if classifier.get("category"):
            technical.append(f"Category: {classifier['category']}")
        recs = ["לבצע סיווג נתונים ולהגדיר בקרות גישה מתאימות", "לוודא הצפנת נתונים רגישים"]
        policies = []
        if not owner:
            owner = account.get("name") or ""

    # ── secretInstances ───────────────────────────────────────────────────────
    elif qtype == "secretInstances":
        rule = f.get("rule") or {}
        res = f.get("resource") or {}
        sev = _map_severity(f.get("severity", ""))
        cat = "SECR"
        sev_label = _SEV_LABELS.get(sev, sev)
        title = f.get("name") or rule.get("name") or f"Secret Finding {f.get('id', '')}"
        description = f"זוהה סוד חשוף מסוג {f.get('type') or title or 'לא ידוע'}"
        impact = f"חשיפת סוד ברמת {sev_label} — עלול לאפשר גישה לא מורשית למשאבים"
        technical = []
        if res.get("cloudPlatform"):
            technical.append(f"Cloud: {res['cloudPlatform']}")
        for key, label in [("name", "Resource"), ("nativeType", "Type"), ("region", "Region")]:
            if res.get(key):
                technical.append(f"{label}: {res[key]}")
        if f.get("type"):
            technical.append(f"Secret Type: {f['type']}")
        if f.get("path"):
            technical.append(f"Path: {f['path']}")
        # Consolidated SECR (several nodes of one name were merged by the scan): the Wiz link lists them all. A single
        # resource never gets a link. Always the last technical line.
        secr_items = f.get("_refItems") or [f]
        if len(secr_items) > 1:
            ref = _reference_line("secretInstances", secr_items, _contributing_subscriptions(f), ext_ids_by_name)
            if ref:
                technical.append(ref)
        recs = ["לבצע רוטציה מיידית של הסוד החשוף", "להעביר סודות ל-Secrets Manager / Key Vault"]
        policies = []
        if not owner:
            owner = res.get("name") or res.get("cloudPlatform") or ""

    # ── excessiveAccessFindings ───────────────────────────────────────────────
    elif qtype == "excessiveAccessFindings":
        principal = f.get("principal") or {}
        ge = principal.get("graphEntity") or {}
        ca = principal.get("cloudAccount") or {}
        sev = _map_severity(f.get("severity", ""))
        cat = "EAPM"
        sev_label = _SEV_LABELS.get(sev, sev)
        title = f.get("name") or f"Excessive Access {f.get('id', '')}"
        description = f.get("description") or title
        impact = f"הרשאות יתר ברמת {sev_label}"
        if ge.get("name"):
            impact += f" — {ge['name']}"
        if ge.get("type"):
            impact += f" ({ge['type']})"
        technical = []
        if f.get("cloudPlatform"):
            technical.append(f"Cloud: {f['cloudPlatform']}")
        if ca.get("name"):
            technical.append(f"Account: {ca['name']}")
        if ge.get("name"):
            technical.extend(principal_tech_lines(ge["name"]))
        if ge.get("type"):
            technical.append(f"Principal Type: {ge['type']}")
        _role = eapm_role_from_description(f.get("description"), ge.get("name"))
        if _role:
            technical.append(f"{_role[0]}: {_role[1]}")
        if f.get("remediationType"):
            technical.append(f"Remediation Type: {f['remediationType']}")
        for pol in (f.get("involvedPolicies") or []):
            if isinstance(pol, dict):
                pname = pol.get("name", str(pol))
                ptype = pol.get("type", "")
                technical.append(f"  • {pname}{(' (' + ptype + ')') if ptype else ''}")
        fake_rule = {
            "remediationInstructions": f.get("remediationInstructions") or "",
            "description": f.get("description") or "",
        }
        recs = _extract_recs(fake_rule, sev_label)
        policies = []
        if not owner:
            owner = ca.get("name") or ""

    # ── networkExposures ──────────────────────────────────────────────────────
    elif qtype == "networkExposures":
        entity = f.get("exposedEntity") or {}
        cat = "NEXP"
        is_public = "0.0.0.0" in (f.get("sourceIpRange") or "")
        sev = "high" if is_public else "medium"
        sev_label = _SEV_LABELS.get(sev, sev)
        title = f"Network Exposure — {entity.get('name') or f.get('id', '')}"
        description = f"חשיפת רשת של {entity.get('name') or 'משאב'} מ-{f.get('sourceIpRange') or 'unknown'}"
        if f.get("portRange"):
            description += f" בפורטים {f['portRange']}"
        impact = f"חשיפת רשת ברמת {sev_label}"
        if is_public:
            impact += " — המשאב נגיש מהאינטרנט (0.0.0.0/0)"
        technical = []
        if entity.get("name"):
            technical.append(f"Entity: {entity['name']}")
        if entity.get("type"):
            technical.append(f"Type: {entity['type']}")
        if f.get("sourceIpRange"):
            technical.append(f"Source IP: {f['sourceIpRange']}")
        if f.get("portRange"):
            technical.append(f"Port Range: {f['portRange']}")
        if f.get("type"):
            technical.append(f"Exposure Type: {f['type']}")
        recs = []
        if is_public:
            recs.append("להגביל גישה מ-0.0.0.0/0 לטווחי IP ספציפיים")
        recs.extend(["לוודא שרק פורטים נדרשים פתוחים", "להשתמש ב-Private Endpoint / VPN במידת האפשר"])
        policies = []
        if not owner:
            owner = entity.get("name") or ""

    # ── inventoryFindings ─────────────────────────────────────────────────────
    elif qtype == "inventoryFindings":
        rule = f.get("rule") or {}
        res = f.get("resource") or {}
        ca = res.get("cloudAccount") or {}
        sev = _map_severity(f.get("severity", ""))
        cat = "EOLM"
        sev_label = _SEV_LABELS.get(sev, sev)
        title = rule.get("name") or f"Inventory Finding {f.get('id', '')}"
        description = f.get("name") or rule.get("name") or ""
        impact = f"משאב בסוף חיים (EOL) ברמת {sev_label}"
        if res.get("name"):
            impact += f" — {res['name']}"
        technical = []
        if res.get("cloudPlatform"):
            technical.append(f"Cloud: {res['cloudPlatform']}")
        if ca.get("name"):
            technical.append(f"Account: {ca['name']}")
        for key, label in [("region", "Region"), ("name", "Resource"), ("nativeType", "Type")]:
            if res.get(key):
                technical.append(f"{label}: {res[key]}")
        fs = _first_sentence(rule.get("description", ""))
        if fs:
            technical.append(f"Rule Detail: {fs}")
        recs = ["לעדכן או להחליף את המשאב לגרסה נתמכת", "לתכנן מיגרציה בהתאם ללוח הזמנים של הספק"]
        policies = []
        if not owner:
            owner = ca.get("name") or ""

    # ── endOfLifeFindings ─────────────────────────────────────────────────────
    elif qtype == "endOfLifeFindings":
        tech = f.get("technology") or {}
        asset = f.get("vulnerableAsset") or {}
        res = f.get("resource") or {}
        ca = res.get("cloudAccount") or {}
        sev = _map_severity(f.get("severity", ""))
        cat = "EOLM"
        sev_label = _SEV_LABELS.get(sev, sev)
        tech_label = f.get("detailedName") or tech.get("name") or "End of Life Asset"
        if not f.get("detailedName") and tech.get("version"):
            tech_label += f" {tech['version']}"
        resource_name = asset.get("name") or res.get("name") or ""
        subscription_name = asset.get("subscriptionName") or ca.get("name") or ""
        eol_date = tech.get("endOfLifeDate") or ""
        vendor_status = tech.get("vendorSupportStatus") or ""
        title = tech_label + (f" — {resource_name}" if resource_name else "")
        description = f"{tech_label} הגיע לסוף תמיכה (EOL)"
        if eol_date:
            description += f" בתאריך {eol_date}"
        if vendor_status:
            description += f". סטטוס תמיכת ספק: {vendor_status}"
        impact = f"רכיב בסוף חיים ברמת {sev_label}"
        if resource_name:
            impact += f" — {resource_name}"
        if eol_date:
            impact += f" (EOL: {eol_date})"
        technical = []
        cloud = subscription_name or res.get("cloudPlatform") or ""
        if cloud:
            technical.append(f"Subscription: {cloud}")
        if resource_name:
            technical.append(f"Resource: {resource_name}")
        asset_type = asset.get("type") or res.get("nativeType") or ""
        if asset_type:
            technical.append(f"Type: {asset_type}")
        ver = f.get("version") or tech.get("version") or ""
        if ver:
            technical.append(f"Version: {ver}")
        if eol_date:
            technical.append(f"EOL Date: {eol_date}")
        if vendor_status:
            technical.append(f"Vendor Support Status: {vendor_status}")
        if f.get("hasFix"):
            fv = f.get("fixedVersion") or ""
            technical.append(f"Fix Available: Yes{(' (' + fv + ')') if fv else ''}")
        # EOLM always gets the Wiz end-of-life view of its account(s), last
        ref = _reference_line("endOfLifeFindings", [f], _contributing_subscriptions(f), ext_ids_by_name)
        if ref:
            technical.append(ref)
        recs = [
            f"לשדרג את {tech_label} לגרסה נתמכת בהקדם",
            "לתכנן מיגרציה בהתאם ללוח הזמנים של הספק",
            "לבחון חשיפות אבטחה הנובעות מחוסר עדכוני אבטחה ב-EOL",
        ]
        policies = []
        if not owner:
            owner = subscription_name

    # ── softwareSupplyChainFindings ───────────────────────────────────────────
    elif qtype == "softwareSupplyChainFindings":
        res = f.get("resource") or {}
        ca = res.get("cloudAccount") or {}
        sev = _map_severity(f.get("severity", ""))
        cat = "EOLM"
        sev_label = _SEV_LABELS.get(sev, sev)
        pkg_name = f.get("packageName") or f.get("name") or "Software Package"
        pkg_version = f.get("packageVersion") or ""
        title = pkg_name + (f" {pkg_version}" if pkg_version else "") + (f" — {res['name']}" if res.get("name") else "")
        description = f"ממצא אבטחה בשרשרת האספקה: {pkg_name}"
        if pkg_version:
            description += f" גרסה {pkg_version}"
        if res.get("name"):
            description += f" ב-{res['name']}"
        impact = f"רכיב תוכנה ברמת {sev_label}"
        if res.get("name"):
            impact += f" — {res['name']}"
        technical = []
        if res.get("cloudPlatform"):
            technical.append(f"Cloud: {res['cloudPlatform']}")
        if ca.get("name"):
            technical.append(f"Account: {ca['name']}")
        for key, label in [("region", "Region"), ("name", "Resource"), ("nativeType", "Type")]:
            if res.get(key):
                technical.append(f"{label}: {res[key]}")
        if pkg_name:
            technical.append(f"Package: {pkg_name}")
        if pkg_version:
            technical.append(f"Version: {pkg_version}")
        recs = [
            f"לעדכן את {pkg_name} לגרסה נתמכת ומאובטחת",
            "לבחון את תלויות שרשרת האספקה ולצמצם חשיפה",
            "לבדוק אם קיימים ניצולים ידועים (CVEs) עבור גרסה זו",
        ]
        policies = []
        if not owner:
            owner = ca.get("name") or ""

    # ── fallback ──────────────────────────────────────────────────────────────
    else:
        sev = _map_severity(f.get("severity", ""))
        cat = "CSPM"
        sev_label = _SEV_LABELS.get(sev, sev)
        title = f.get("name") or f.get("description") or f"Finding {f.get('id', '')}"
        description = title
        impact = f"ממצא ברמת {sev_label}"
        technical = []
        recs = [f"לטפל בממצא בהתאם לרמת החומרה ({sev_label})"]
        policies = []

    # Generate sequential ID per category (mirrors generateNextId() in wizi.js)
    cat_counters[cat] = cat_counters.get(cat, 0) + 1
    finding_id = f"{cat}-{cat_counters[cat]:03d}"

    # BL-31: stamp the Product Memory source subscription(s) so the editor can save
    # exceptions / deletes / temp exceptions for pipeline findings. One name ->
    # single _sourceSubscription; a merged finding keeps the first name there and
    # lists every contributor in _sourceSubscriptions (one memory entry each).
    contributing = _contributing_subscriptions(f)
    # User request 2026-12-07 (item a): every finding names the subscription(s) it was scanned for in its technical details (network exposure and
    # secret nodes carry no account of their own). Same rule as the browser import (frontend/src/lib/wiz/pipeline.ts `ensureSubscription`):
    # nothing is added when a Subscription(s): / Account: / Cloud Account: line exists; the line goes before a trailing "Reference:" link.
    if contributing and not any(_SUBSCRIPTION_LINE.match(str(line)) for line in technical):
        label = "Subscriptions" if len(contributing) > 1 else "Subscription"
        sub_line = f"{label}: {', '.join(contributing)}"
        if technical and str(technical[-1]).startswith("Reference:"):
            technical.insert(len(technical) - 1, sub_line)
        else:
            technical.append(sub_line)
    provenance: dict = {}
    if contributing:
        provenance["_pipelineScan"] = True  # BL-31: lets the editor clear sibling memory entries
        provenance["_sourceSubscription"] = contributing[0]
        if len(contributing) > 1:
            provenance["_sourceSubscriptions"] = contributing

    return {
        **provenance,
        "id": finding_id,
        "category": cat,
        "title": title,
        "severity": sev,
        "description": description,
        "impact": impact,
        "technical": technical,
        "policies": policies,
        "recs": recs,
        "priority": default_priority_for_severity(sev),  # BL-39
        "owner": owner,
        "evidence": [],
        "exception": {"active": False, "reason": ""},
        "notes": [],
    }


def _fetch_qtype(wiz, qtype: str, sub_name: str, sub_ids: list, sub_ext_ids: list, sub_names: list) -> tuple:
    """Fetch one query type for one subscription. Runs in a thread-pool worker."""
    filter_by = build_bulk_filter(qtype, sub_ids, sub_ext_ids, sub_names)
    nodes = wiz.fetch_all_findings_paginated(qtype, filter_by)
    if qtype == "softwareSupplyChainFindings":
        # Wiz cannot filter SSC by subscription: the fetch is tenant-wide, narrow it to this subscription.
        nodes = narrow_ssc_to_subscription(nodes, sub_ext_ids, sub_names)
    for n in nodes:
        n["queryType"] = qtype
        n["_sourceSubscription"] = sub_name
    return qtype, nodes


def _add_ref_item(target: dict, node: dict) -> None:
    """Remember the minimal identity of a secret node merged into ``target`` (one per distinct node id) for the Wiz link:
    name, resource id and cloud account. ``target["_refItems"]`` has more than one entry only when several nodes of the
    same secret name were consolidated."""
    items = target.setdefault("_refItems", [])
    nid = node.get("id")
    if nid and any(i.get("id") == nid for i in items):
        return
    res = node.get("resource") or {}
    ca = res.get("cloudAccount") or {}
    items.append({
        "id": nid, "name": node.get("name"), "rule": {"name": (node.get("rule") or {}).get("name")},
        "resource": {"id": res.get("id"), "cloudAccount": {"name": ca.get("name"), "externalId": ca.get("externalId")}},
    })


VULN_AGG_TITLE = "Multiple vulnerabilities with high and above severity"


def _aggregate_vulns(vuln_nodes: list, ext_ids_by_name: dict | None = None) -> dict:
    """Combine all vulnerability findings into a single summary finding.

    Mirrors the wizi.js >5-vuln special-case aggregation so pipeline scans
    produce one tidy VULN finding instead of hundreds of individual CVE rows.
    The resource list is capped like the browser (RESOURCE_CAP names + "ועוד N...", full list kept in ``_resources``)
    and the finding always ends with the Wiz "Reference:" line (when an account id is known; never invented).
    ``ext_ids_by_name``: the scan's resolved account external ids per subscription name (used when the nodes carry none).
    """
    crit_count = high_count = 0
    highest_sev = "low"
    resource_names: list = []
    subscription_names: list = []
    contributing: list = []  # every subscription behind the aggregated nodes (for the account ids of the link)

    for item in vuln_nodes:
        sev = _map_severity(item.get("severity", ""))
        if sev == "critical":
            crit_count += 1
            highest_sev = "critical"
        elif sev == "high":
            high_count += 1
            if highest_sev != "critical":
                highest_sev = "high"

        asset = item.get("vulnerableAsset") or {}
        res_name = asset.get("name") or ""
        if res_name and res_name not in resource_names:
            resource_names.append(res_name)

        sub_name = (item.get("_sourceSubscription") or "")
        if sub_name and sub_name not in subscription_names:
            subscription_names.append(sub_name)
        for c in _contributing_subscriptions(item):
            if c not in contributing:
                contributing.append(c)

    total = len(vuln_nodes)
    technical: list = [f"Total Vulnerabilities: {total}"]
    if crit_count:
        technical.append(f"Critical: {crit_count}")
    if high_count:
        technical.append(f"High: {high_count}")
    if resource_names:
        technical.append(f"Affected Resources: {format_resource_value(resource_names)}")
    if subscription_names:
        technical.append(f"Subscriptions: {', '.join(subscription_names)}")
    ref = _reference_line("vulnerabilityFindings", vuln_nodes, contributing, ext_ids_by_name) if vuln_nodes else None
    if ref:
        technical.append(ref)

    agg_extra = {"_pipelineScan": True} if subscription_names else {}
    if len(resource_names) > RESOURCE_CAP:
        agg_extra["_resources"] = list(resource_names)  # full list, as the browser keeps it when the line is capped
    if len(subscription_names) > 1:
        agg_extra["_sourceSubscriptions"] = list(subscription_names)
    return {
        **agg_extra,
        "id": "VULN-001",
        "category": "VULN",
        "title": VULN_AGG_TITLE,
        "severity": highest_sev,
        "description": f"נמצאו {total} פגיעויות ברמת חומרה גבוהה ומעלה",
        "impact": f"פגיעויות מרובות ברמת חומרה גבוהה ומעלה — {crit_count} קריטיות, {high_count} גבוהות",
        "technical": technical,
        "policies": [],
        "recs": ["לטפל בפגיעויות בהתאם לרמת החומרה ולעדכן את הרכיבים הפגיעים"],
        "priority": default_priority_for_severity(highest_sev),  # BL-39
        "owner": ", ".join(subscription_names),
        "evidence": [],
        "exception": {"active": False, "reason": ""},
        "notes": [],
        # BL-24: Product Memory key for the aggregate = comma-joined subscription
        # names (how the browser stores it); individual names stay matchable via
        # _subscriptions (consumed by _store_findings_with_memory, not persisted).
        "_sourceSubscription": ", ".join(subscription_names),
        "_subscriptions": list(subscription_names),
    }


# BL-74 / EOL appendix: the one combined End of Life finding (same title and rows as the browser import, frontend/src/lib/wiz/eolRows.ts)
EOL_AGG_TITLE = "רכיבים בסוף חיים (End of Life)"
_EOL_QTYPES = ("endOfLifeFindings", "inventoryFindings", "softwareSupplyChainFindings")
EOL_SUMMARY_ROWS = 5            # rows listed in the finding body; the PDF appendix prints all of them
EOL_MAX_ROWS = 500
EOL_MAX_ROW_RESOURCES = 200
EOL_APPENDIX_LABEL = "נספח ב'"
_SEV_RANK = {"critical": 0, "high": 1, "medium": 2, "low": 3, "info": 4}


def _txt(v) -> str:
    """frontend `txt`: a string as is, a non-zero finite number as text, anything else ''."""
    if isinstance(v, str):
        return v
    if isinstance(v, (int, float)) and not isinstance(v, bool) and v == v and v not in (0, float("inf"), float("-inf")):
        return str(v)
    return ""


def _first(*values) -> str:
    for v in values:
        if isinstance(v, str) and v:
            return v
    return ""


def _eol_first_sentence(text) -> str:
    """frontend `firstSentence`: split on '.' + whitespace or a line break, first non-empty part."""
    text = _txt(text)
    for part in re.split(r"\.\s+|\n", text):
        if part.strip():
            return part.strip()
    return ""


def _eol_date_only(value) -> str:
    s = _txt(value).strip()
    m = re.match(r"^(\d{4}-\d{2}-\d{2})", s)
    return m.group(1) if m else s


def _strip_version(component: str, version: str) -> str:
    if version and len(component) > len(version) and component.endswith(" " + version):
        return component[: len(component) - len(version) - 1].strip()
    return component


def _eol_row(node: dict) -> dict:
    """One raw node as the row of one resource (twin of ``eolRowFromItem``)."""
    sev = _map_severity(node.get("severity", ""))
    res = node.get("resource") or {}
    qtype = node.get("queryType")
    if qtype == "inventoryFindings":
        rule = node.get("rule") or {}
        return {"kind": "inventory", "component": _first(rule.get("name"), node.get("name")), "version": "", "target": "", "eolDate": "",
                "resources": [n for n in [_txt(res.get("name"))] if n], "note": "", "severity": sev}
    if qtype == "softwareSupplyChainFindings":
        why = _first((node.get("rule") or {}).get("name")) or _eol_first_sentence(node.get("description"))
        note = " · ".join(x for x in [why, _txt(node.get("detectedByFilePath"))] if x)
        return {"kind": "package", "component": _first(node.get("packageName"), node.get("name")), "version": _txt(node.get("packageVersion")),
                "target": "", "eolDate": "", "resources": [n for n in [_txt(res.get("name"))] if n], "note": note, "severity": sev}
    tech = node.get("technology") or {}
    asset = node.get("vulnerableAsset") or {}
    version = _first(node.get("version"), tech.get("version"))
    name = _first(node.get("detailedName"), tech.get("name"), node.get("name"))
    return {"kind": "eol", "component": _strip_version(name, version), "version": version,
            "target": _first(node.get("recommendedVersion"), node.get("fixedVersion"), node.get("vendorFixedVersion")),
            "eolDate": _eol_date_only(_first(node.get("technologyEndOfLifeAt"), tech.get("endOfLifeDate"))),
            "resources": [n for n in [_first(asset.get("name"), res.get("name"))] if n], "note": "", "severity": sev}


def _group_eol_rows(rows: list) -> list:
    """Rows of nodes grouped by component and version, in report order (twin of ``groupEolRows``)."""
    by_key: dict = {}
    for r in rows:
        if not r["component"]:
            continue
        key = (r["kind"], r["component"].lower(), r["version"].lower())
        have = by_key.get(key)
        if have is None:
            by_key[key] = {**r, "resources": list(r["resources"])}
            continue
        for name in r["resources"]:
            if name not in have["resources"] and len(have["resources"]) < EOL_MAX_ROW_RESOURCES:
                have["resources"].append(name)
        have["target"] = have["target"] or r["target"]
        have["eolDate"] = have["eolDate"] or r["eolDate"]
        notes = have["note"].split(" | ") if have["note"] else []
        if r["note"] and r["note"] not in notes and len(notes) < 3:
            have["note"] = have["note"] + " | " + r["note"] if have["note"] else r["note"]
        if _SEV_RANK.get(r["severity"], 5) < _SEV_RANK.get(have["severity"], 5):
            have["severity"] = r["severity"]
    out = sorted(by_key.values(), key=lambda r: (_SEV_RANK.get(r["severity"], 5), r["eolDate"] or "9999", r["component"], r["version"]))
    return out[:EOL_MAX_ROWS]


def _eol_row_line(r: dict) -> str:
    line = "- " + (f"{r['component']} {r['version']}" if r["version"] else r["component"])
    if r["kind"] == "inventory" and r["resources"]:
        line += " (" + ", ".join(r["resources"][:3]) + (f" +{len(r['resources']) - 3}" if len(r["resources"]) > 3 else "") + ")"
    if r["target"]:
        line += " → " + r["target"]
    if r["eolDate"]:
        line += ", EOL date " + r["eolDate"]
    return line + "."


def _eol_body_lines(rows: list) -> list:
    """The first rows, then ONE line pointing at the appendix (twin of ``eolBodyLines``)."""
    lines = [_eol_row_line(r) for r in rows[:EOL_SUMMARY_ROWS]]
    more = len(rows) - EOL_SUMMARY_ROWS
    lines.append(f"- ועוד {more} רכיבים — הרשימה המלאה ב{EOL_APPENDIX_LABEL}." if more > 0 else f"- פירוט המשאבים של כל רכיב ב{EOL_APPENDIX_LABEL}.")
    return lines


def _eol_subscription_name(node: dict) -> str:
    """Account a raw EOL / inventory / package node belongs to (browser: itemSubscriptionName, bulk path)."""
    res = node.get("resource") or {}
    own = (res.get("subscription") or res.get("cloudAccount") or {}).get("name") or ""
    if node.get("queryType") == "endOfLifeFindings":
        return (node.get("vulnerableAsset") or {}).get("subscriptionName") or own
    return own


def _aggregate_eol(eol_nodes: list, ext_ids_by_name: dict | None = None) -> dict:
    """Combine every end-of-life / inventory / supply-chain node into ONE EOLM finding, like VULN (``_aggregate_vulns``).

    Mirrors ``aggregateEol`` of the browser bulk import: the finding body lists the first rows and points at the PDF appendix, which prints
    every row (``_eolRows``, one per component and version with all its resources); a Subscription line; the Wiz link last (a secondary
    pointer: it can show more than the filter rules leave in). ``eol_nodes`` are ALL the nodes (each with its ``_sourceSubscription``),
    not grouped by rule, so no resource is lost.
    """
    highest = "medium"
    subscriptions: list = []
    contributing: list = []
    for node in eol_nodes:
        sev = _map_severity(node.get("severity", ""))
        if sev == "critical":
            highest = "critical"
        elif sev == "high" and highest != "critical":
            highest = "high"
        sub = _eol_subscription_name(node)
        if sub and sub not in subscriptions:
            subscriptions.append(sub)
        for c in _contributing_subscriptions(node):
            if c not in contributing:
                contributing.append(c)

    rows = _group_eol_rows([_eol_row(n) for n in eol_nodes])
    technical = _eol_body_lines(rows)
    if subscriptions:
        technical.append(f"Subscription: {', '.join(subscriptions)}")
    # the Wiz link is the end-of-life view of the account(s): built from the EOL / inventory nodes only
    link_nodes = [n for n in eol_nodes if n.get("queryType") != "softwareSupplyChainFindings"]
    ref = _reference_line("endOfLifeFindings", link_nodes, contributing, ext_ids_by_name) if link_nodes else None
    if ref:
        technical.append(ref)

    total = len(eol_nodes)
    out = {
        "_eolAggregate": True,  # tells _store_findings_with_memory to keep it as is (the id is assigned there); never persisted
        "category": "EOLM",
        "title": EOL_AGG_TITLE,
        "severity": highest,
        "description": f"זוהו {total} רכיבים שהגיעו לסוף תמיכה (EOL)",
        "impact": f"רכיבים בסוף חיים — {total} ממצאים",
        "technical": technical,
        "policies": [],
        "recs": [
            "לשדרג את הרכיבים שהגיעו לסוף תמיכה לגרסאות נתמכות",
            "לתכנן מיגרציה בהתאם ללוחות הזמנים של הספקים",
            "לבחון חשיפות אבטחה הנובעות מחוסר עדכוני אבטחה ב-EOL",
        ],
        "priority": default_priority_for_severity(highest),
        "owner": ", ".join(subscriptions or contributing),
        "evidence": [],
        "exception": {"active": False, "reason": ""},
        "notes": [],
        # Product Memory key = comma-joined scanned subscription names (like the aggregated VULN finding)
        "_sourceSubscription": ", ".join(contributing),
        "_subscriptions": list(contributing),
    }
    if rows:
        out["_eolRows"] = rows
    if contributing:
        out["_pipelineScan"] = True
    if len(contributing) > 1:
        out["_sourceSubscriptions"] = list(contributing)
    return out


def _store_findings_with_memory(snapshot_id: int, product_id: str, findings_to_store: list,
                                scope_subs: list | None = None, unmatched_out: list | None = None,
                                failed_types: set | None = None, consumed_out: list | None = None,
                                rule_excluded: list | None = None, ext_ids_by_name: dict | None = None):
    """Add Finding rows for a snapshot, applying Product Memory. Does NOT commit.

    BL-24 matching: a stable rule key (``_ruleKey``, derived from the raw node)
    is tried first, ``(subscription, title)`` is the fallback; a rule-only match
    (title changed) restores the exception and flags the finding
    ``_matchedLoosely`` (UI-only).  See ``backend/services/memory_matching.py``.

    Permanent 'excepted' entries mark the finding as an exception, 'deleted'
    entries drop it. BL-12 temporary exceptions are NOT applied to the report
    that arrives next: the finding comes in as a normal ACTIVE finding (counts
    toward risk), flagged ``_wasTempActioned`` for a UI-only reminder, and the
    temp entry row is deleted in the caller's transaction (single use).

    When ``unmatched_out`` is a list, it receives the remembered entries (all
    sources) in ``scope_subs`` that matched no finding in this scan.

    ``rule_excluded`` (BL-37): probes ``{"title", "rule_key", "subs"}`` of raw nodes that an
    ExcludeRule dropped before this call. Their memory entries count as "seen" for the
    unmatched report only (the finding exists in Wiz, the user chose to hide it), and are
    never consumed or applied: temp entries are only consumed by findings actually stored.

    Returns (risk, written_count).
    """
    all_entries = ProductMemoryEntry.query.filter_by(product_id=product_id).all()
    index = MemoryIndex(all_entries)
    matched_ids: set = set()

    weights = {"critical": 4, "high": 3, "medium": 2, "low": 1}
    risk = 0
    cat_counters: dict = {}

    # Batch-flush every 200 findings to keep each write transaction short.
    _BATCH = 200
    written_count = 0
    temp_entries_to_delete: dict = {}

    for raw in findings_to_store:
        # Aggregated VULN finding is already in enriched format;
        # all other raw nodes need transformation.
        is_eol_agg = bool(raw.get("_eolAggregate"))
        is_vuln_agg = raw.get("id") == "VULN-001" and raw.get("category") == "VULN"
        if is_eol_agg:
            enriched = dict(raw)
            enriched.pop("_subscriptions", None)
            enriched.pop("_eolAggregate", None)
            cat_counters["EOLM"] = cat_counters.get("EOLM", 0) + 1  # shares the EOLM numbering with supply-chain findings
            enriched = {"id": f"EOLM-{cat_counters['EOLM']:03d}", **enriched}
            is_vuln_agg = True  # an aggregate has no rule key; memory matches it by title + subscriptions
        elif is_vuln_agg:
            enriched = dict(raw)
            enriched.pop("_subscriptions", None)
        else:
            enriched = _transform_finding(raw, cat_counters, ext_ids_by_name)
        sev = enriched.get("severity") or ""
        title = enriched.get("title", "")

        # Candidate subscriptions: the source subscription plus every contributing
        # subscription of an aggregated (multi-subscription) finding.
        subs = [raw.get("_sourceSubscription") or ""] + list(raw.get("_subscriptions") or [])
        rule_key = None if is_vuln_agg else rule_key_for(raw)
        if rule_key:
            enriched["_ruleKey"] = rule_key
        res = index.resolve(title, rule_key, subs)
        for e in res.matched:
            matched_ids.add(e.id)
        loose = False

        # BL-12: a temp exception was set in the previous report only. Flag
        # the finding as active + reminder, and consume the entry (even when a
        # permanent entry also matches, which keeps its own behaviour below).
        temp_entry, temp_loose = res.pick("temp_excepted")
        if temp_entry is not None:
            enriched["_wasTempActioned"] = True
            enriched["_tempActionReason"] = "excepted"
            # A rule-only temp match does not set the loose flag: the finding stays active.
            for e in res.matched:
                if e.source == "temp_excepted":
                    # BL-16: remember the original (un-lowercased) title for the audit row
                    temp_entries_to_delete[e.id] = (e, title)

        # DEV-CRIT-2: skip findings that the user has permanently deleted -- only on an
        # EXACT (subscription, title) match. A rule-only deleted match never drops silently;
        # it is restored below as a flagged loose exception (same as the browser).
        if "deleted" in res.exact:
            continue
        # BL-23: 'acknowledged' restores as exception kind 'acknowledge' (hidden from
        # the PDF); legacy 'excepted' restores as an exclusion. Order mirrors the browser:
        # excepted, loose deleted, acknowledged.
        mem_entry, exc_loose = res.pick("excepted")
        if mem_entry is None:
            mem_entry, exc_loose = res.pick("deleted")
        if mem_entry is None:
            mem_entry, exc_loose = res.pick("acknowledged")
        is_excepted = mem_entry is not None
        if is_excepted:
            loose = loose or exc_loose
            enriched["exception"] = {"active": True, "reason": mem_entry.reason or ""}
            if mem_entry.source == "acknowledged":
                enriched["exception"]["kind"] = "acknowledge"
        if loose:
            enriched["_matchedLoosely"] = True
        db.session.add(Finding(
            snapshot_id=snapshot_id,
            severity=sev,
            finding_data=enriched,
            exception_active=is_excepted,
            exception_kind="acknowledge" if is_excepted and mem_entry.source == "acknowledged" else None,
        ))
        if not is_excepted:
            risk += weights.get(sev, 0)
        written_count += 1
        if written_count % _BATCH == 0:
            db.session.flush()

    # Consume temp entries in the same transaction as the findings. Guard
    # against another worker having already removed the row.
    for entry_id, (entry_obj, orig_title) in temp_entries_to_delete.items():
        # Query-level DELETE: a row already removed by another worker is a no-op.
        deleted = ProductMemoryEntry.query.filter_by(id=entry_id).delete(
            synchronize_session=False
        )
        # BL-16: collect only rows THIS call removed; the caller logs them after commit.
        if deleted and consumed_out is not None:
            consumed_out.append({
                "title": orig_title or entry_obj.title,
                "subscription": entry_obj.subscription,
                "source": entry_obj.source,
            })

    if unmatched_out is not None:
        seen_ids = set(matched_ids)
        vuln_subs: set = set()
        eol_subs: set = set()
        for probe in rule_excluded or []:
            seen_ids.update(
                e.id for e in index.resolve(probe["title"], probe["rule_key"], probe["subs"]).matched
            )
            if probe.get("vuln"):
                vuln_subs.update(norm(s) for s in probe["subs"] if norm(s))
            if probe.get("eol"):
                eol_subs.update(norm(s) for s in probe["subs"] if norm(s))
        # BL-37 / BL-74: excluded vulnerability (or end-of-life) nodes would have fed the aggregate finding
        # (stored under the aggregate title + comma-joined subscriptions). When rules drop every node
        # the aggregate never exists, so its entries count as seen here (never applied).
        for agg_title, agg_subs in ((norm(VULN_AGG_TITLE), vuln_subs), (norm(EOL_AGG_TITLE), eol_subs)):
            if not agg_subs:
                continue
            for e in all_entries:
                if norm(e.title) != agg_title:
                    continue
                parts = [p.strip() for p in norm(e.subscription).split(",") if p.strip()]
                if any(p in agg_subs for p in parts):
                    seen_ids.add(e.id)
        unmatched_out.extend(compute_unmatched(
            all_entries, seen_ids, scope_subs or [], failed_types,
        ))

    return risk, written_count


def _audit_consumed_temp(product_id: str, consumed: list) -> None:
    """BL-16: log one exception.temporary_consumed row per temp entry removed by a scan.

    Call after the commit that removed the rows. Outside a request the actor is
    ``system`` / ``system``."""
    for c in consumed:
        record_event("exception.temporary_consumed", "finding", c["title"],
                     product_id=product_id, details={**c, "reason": "consumed"})


def _excluded_probe(node: dict, sub_name: str) -> dict:
    """BL-37: identity of a rule-excluded raw node for Product Memory bookkeeping."""
    try:
        title = _transform_finding(node, {}).get("title", "")
    except Exception:  # noqa: BLE001 - best-effort; falls back to rule key matching only
        title = ""
    return {"title": title, "rule_key": rule_key_for(node),
            "subs": [sub_name, node.get("_sourceSubscription") or ""],
            "vuln": node.get("queryType") == "vulnerabilityFindings",
            "eol": node.get("queryType") in _EOL_QTYPES}


def _lock_snapshot(snapshot_id: int):
    """Re-read a snapshot fresh from the DB and row-lock it (SELECT ... FOR UPDATE; a no-op on SQLite)."""
    return db.session.get(ReportSnapshot, snapshot_id, populate_existing=True, with_for_update=True)


def _abort_scan_published(snapshot_id: int) -> None:
    """The snapshot was published (or deleted) while its scan ran: end the scan job WITHOUT touching the snapshot row."""
    db.session.rollback()
    _log.error("scan aborted: snapshot %s is published or missing", snapshot_id)
    with _lock:
        if snapshot_id in _scan_jobs:
            _scan_jobs[snapshot_id]["status"] = "error"
            _scan_jobs[snapshot_id]["error"] = "aborted: snapshot was published"
            _scan_jobs[snapshot_id]["completed_at"] = time.monotonic()


def _public_scan_error(exc: BaseException) -> str:
    """A client-safe text for a failed scan. Only messages WE wrote are passed through; anything that can carry an
    upstream body (HTTP errors, GraphQL errors) is reduced to a fixed text. Details stay in the server log."""
    if isinstance(exc, urllib.error.HTTPError):
        return f"Wiz request failed (HTTP {exc.code})"
    if isinstance(exc, WizFilterRejectedError):
        return str(exc)  # "Wiz rejected the filter for <type>": generic by construction
    if isinstance(exc, RuntimeError):
        msg = str(exc)
        if msg.startswith("Subscription '") and "not found in Wiz cloud accounts" in msg:
            return msg  # our own text: names the subscription so the user can fix the product settings
        if msg.startswith("Subscription lookup failed"):
            return msg
    return "Wiz scan failed (see the server log)"


def _run_wiz_fetch(app, snapshot_id: int, selected_subs: list) -> None:
    """Background thread: fetch from Wiz and persist findings to the snapshot."""
    with app.app_context():
        client_id = os.environ.get("WIZI_CLIENT_ID", "")
        client_secret = os.environ.get("WIZI_CLIENT_SECRET", "")
        api_url = os.environ.get("WIZI_API_URL", "https://api.il1.app.wiz.io/graphql")
        auth_url = os.environ.get("WIZI_AUTH_URL", "https://auth.app.wiz.io/oauth/token")

        if not client_id or not client_secret:
            with _lock:
                if snapshot_id in _scan_jobs:
                    _scan_jobs[snapshot_id]["status"] = "error"
                    _scan_jobs[snapshot_id]["error"] = "Wiz credentials not configured"
            return

        wiz = WizService(
            client_id=client_id,
            client_secret=client_secret,
            api_url=api_url,
            auth_url=auth_url,
        )

        QUERY_TYPES = list(QUERY_TYPE_MAP.keys())
        scan_total = len(selected_subs) * len(QUERY_TYPES)
        done = 0

        # Pre-authenticate once so thread-pool workers share the cached token
        # without racing on the OAuth refresh path.
        wiz._get_token()

        excluded_by_rules = 0
        rules_load_failed = False
        skipped_rules: list = []
        try:
            # Aggregate by (queryType, ruleId) across all subscriptions.
            # Same rule in multiple subscriptions → one Finding record with
            # all contributing subscriptions listed in _subscriptions.
            aggregated: dict = {}
            eol_nodes_all: list = []  # BL-74: every end-of-life / inventory / supply-chain node, ungrouped
            failed_types: set = set()  # BL-24: query types that failed for any subscription
            # BL-37: active ExcludeRules drop raw nodes BEFORE consolidation (same as the browser)
            excluder = load_active_matcher()
            rules_load_failed = excluder.load_failed
            skipped_rules = list(excluder.skipped_ids)
            rule_excluded: list = []
            _probe_seen: set = set()
            ext_ids_by_name: dict = {}  # subscription name -> its resolved Wiz account external ids (Reference links)
            with _lock:
                if snapshot_id in _scan_jobs:
                    _scan_jobs[snapshot_id].update(
                        rules_load_failed=rules_load_failed, skipped_rules=skipped_rules)

            for sub_name in selected_subs:
                resolved = wiz.resolve_subscription(sub_name)
                if not resolved["ids"] and not resolved["externalIds"]:
                    raise RuntimeError(
                        f"Subscription '{sub_name}' not found in Wiz cloud accounts. "
                        "Verify the subscription name in product settings exactly "
                        "matches a Wiz cloud account name."
                    )
                sub_ids = resolved["ids"]
                sub_ext_ids = resolved["externalIds"]
                sub_names = resolved.get("names", [])
                ext_ids_by_name[sub_name] = [e for e in sub_ext_ids if e]
                _log.info(
                    "pipeline fetch: sub=%r ids=%s extIds=%s",
                    sub_name, sub_ids, sub_ext_ids,
                )

                # Run all query types for this subscription in parallel (max 3
                # concurrent Wiz API calls to stay within rate limits).
                futures = {}
                with ThreadPoolExecutor(max_workers=3) as pool:
                    for qtype in QUERY_TYPES:
                        fut = pool.submit(
                            _fetch_qtype, wiz, qtype,
                            sub_name, sub_ids, sub_ext_ids, sub_names,
                        )
                        futures[fut] = qtype

                    for fut in as_completed(futures):
                        qtype = futures[fut]
                        try:
                            _, nodes = fut.result()
                            for n in nodes:
                                if excluder.is_excluded(n):
                                    excluded_by_rules += 1
                                    probe = _excluded_probe(n, sub_name)
                                    pk = (probe["rule_key"], probe["title"], sub_name)
                                    if pk not in _probe_seen:
                                        _probe_seen.add(pk)
                                        rule_excluded.append(probe)
                                    continue
                                if qtype in _EOL_QTYPES:
                                    # BL-74 / EOL appendix: every node is kept (a row lists ALL the resources of a component);
                                    # they are folded into the one EOLM finding below, not grouped by rule
                                    eol_nodes_all.append(n)
                                    continue
                                key = (qtype, _extract_rule_id(n))
                                if key in aggregated:
                                    subs = aggregated[key]["_subscriptions"]
                                    if sub_name not in subs:
                                        subs.append(sub_name)
                                    if qtype == "secretInstances":
                                        _add_ref_item(aggregated[key], n)
                                else:
                                    n["_subscriptions"] = [sub_name]
                                    if qtype == "secretInstances":
                                        _add_ref_item(n, n)
                                    aggregated[key] = n
                        except Exception as exc:
                            failed_types.add(qtype)
                            _log.warning(
                                "pipeline fetch skipped %s/%s: %s",
                                sub_name, qtype, exc,
                            )
                        done += 1
                        with _lock:
                            if snapshot_id in _scan_jobs:
                                _scan_jobs[snapshot_id].update(
                                    done=done, total=scan_total,
                                    excluded_by_rules=excluded_by_rules,
                                )

            raw_findings = list(aggregated.values())

            # ── VULN aggregation ─────────────────────────────────────────────
            # Combine all vulnerability findings into a single summary finding
            # (mirrors wizi.js >5-vuln special-case) so the report shows one
            # tidy VULN finding instead of hundreds of individual CVE rows.
            vuln_raw = [f for f in raw_findings if f.get("queryType") == "vulnerabilityFindings"]
            other_raw = [f for f in raw_findings if f.get("queryType") != "vulnerabilityFindings"]
            # BL-74: every end-of-life / inventory / supply-chain node becomes ONE EOLM finding too (as in the browser import)
            findings_to_store = (other_raw
                                 + ([_aggregate_eol(eol_nodes_all, ext_ids_by_name)] if eol_nodes_all else [])
                                 + ([_aggregate_vulns(vuln_raw, ext_ids_by_name)] if vuln_raw else []))

            # DEV-CRIT-3 / audit M10: abort if the snapshot was published while we were fetching. The row is re-read
            # fresh (populate_existing) and locked (FOR UPDATE where the dialect has it; SQLite ignores it) so a
            # concurrent publish cannot slip in between this check and our commit. A published snapshot is NEVER written.
            snap = _lock_snapshot(snapshot_id)
            if snap is None or snap.status == "published":
                _abort_scan_published(snapshot_id)
                return
            unmatched_memory: list = []
            consumed_temp: list = []
            risk, written_count = _store_findings_with_memory(
                snapshot_id, snap.product_id, findings_to_store,
                scope_subs=list(selected_subs), unmatched_out=unmatched_memory,
                failed_types=failed_types, consumed_out=consumed_temp,
                rule_excluded=rule_excluded, ext_ids_by_name=ext_ids_by_name,
            )

            # Final commit + update snapshot metadata. Re-check right before the commit (audit M10): the findings above
            # are only flushed, so on a publish in the meantime they are rolled back and nothing is written.
            snap = _lock_snapshot(snapshot_id)
            if snap is None or snap.status == "published":
                db.session.rollback()
                _abort_scan_published(snapshot_id)
                return
            snap.risk_score = risk
            snap_data = dict(snap.snapshot_data or {})
            snap_data["findings_count"] = written_count
            snap_data["_scan_status"] = "done"
            snap_data["_excluded_by_rules"] = excluded_by_rules  # BL-37
            snap_data["_rules_load_failed"] = rules_load_failed
            snap_data["_skipped_rules"] = skipped_rules
            snap_data["_unmatched_memory"] = unmatched_memory  # BL-24 (multi-worker status fallback)
            snap_data["_scan_failed_types"] = sorted(failed_types)  # query types that errored (the data of those types is missing)
            snap.snapshot_data = snap_data

            product = db.session.get(Product, snap.product_id)
            if product:
                product.latest_risk_score = risk

            db.session.commit()

            # BL-16: one audit row per temp entry consumed by this scan (system actor,
            # best-effort, after the commit that actually removed the rows).
            _audit_consumed_temp(snap.product_id, consumed_temp)

            with _lock:
                if snapshot_id in _scan_jobs:
                    _scan_jobs[snapshot_id]["status"] = "done"
                    _scan_jobs[snapshot_id]["findings_count"] = written_count
                    _scan_jobs[snapshot_id]["unmatched_memory"] = unmatched_memory
                    _scan_jobs[snapshot_id]["excluded_by_rules"] = excluded_by_rules
                    _scan_jobs[snapshot_id]["rules_load_failed"] = rules_load_failed
                    _scan_jobs[snapshot_id]["skipped_rules"] = skipped_rules
                    _scan_jobs[snapshot_id]["failed_types"] = sorted(failed_types)
                    _scan_jobs[snapshot_id]["completed_at"] = time.monotonic()

        except Exception as exc:
            db.session.rollback()
            # The full exception (upstream text included) goes to the log only; clients get a generic message (audit L11).
            _log.exception("Background Wiz fetch failed for snapshot %s: %s", snapshot_id, exc)
            public_error = _public_scan_error(exc)
            with _lock:
                if snapshot_id in _scan_jobs:
                    _scan_jobs[snapshot_id]["status"] = "error"
                    _scan_jobs[snapshot_id]["error"] = public_error
                    _scan_jobs[snapshot_id]["completed_at"] = time.monotonic()
            try:
                snap = db.session.get(ReportSnapshot, snapshot_id)
                if snap and snap.status != "published":  # a published version is immutable
                    _d = dict(snap.snapshot_data or {})
                    _d["_scan_status"] = "error"
                    _d["_scan_error"] = public_error
                    _d["_excluded_by_rules"] = excluded_by_rules
                    _d["_rules_load_failed"] = rules_load_failed
                    _d["_skipped_rules"] = skipped_rules
                    snap.snapshot_data = _d
                    db.session.commit()
            except Exception:
                pass  # best-effort; in-memory status already set
        finally:
            # Release the thread-local session back to the pool so the
            # SQLite connection is not kept open past this thread's lifetime.
            db.session.remove()


# ── Routes ───────────────────────────────────────────────────────────────────

@pipeline_bp.route("/api/pipeline", methods=["GET"])
@require_role("viewer")
def get_pipeline():
    # Single query: for each product, find the most recent published snapshot.
    # Subquery: per product_id, the highest snapshot id among published rows.
    latest_pub_sq = (
        db.session.query(
            ReportSnapshot.product_id,
            func.max(ReportSnapshot.id).label("max_id"),
        )
        .filter(ReportSnapshot.status == "published")
        .group_by(ReportSnapshot.product_id)
        .subquery()
    )
    # LEFT OUTER JOIN so products with no published snapshot still appear.
    # select_from(Product) anchors the FROM clause to products only — without it
    # SQLAlchemy puts both mapped entities in FROM producing a cartesian product.
    results = (
        db.session.query(Product, ReportSnapshot)
        .select_from(Product)
        .outerjoin(latest_pub_sq, latest_pub_sq.c.product_id == Product.id)
        .outerjoin(ReportSnapshot, ReportSnapshot.id == latest_pub_sq.c.max_id)
        .order_by(Product.name)
        .all()
    )

    rows = []
    for p, snap in results:
        published_at = snap.published_at if snap else None
        status, next_due = _pipeline_status(published_at, p.scan_frequency)

        published_iso = None
        if published_at:
            if published_at.tzinfo is None:
                published_at = published_at.replace(tzinfo=UTC)
            published_iso = published_at.strftime("%Y-%m-%dT%H:%M:%SZ")

        rows.append({
            "id": p.id,
            "name": p.name,
            "owner": p.owner,
            "env": p.env,
            "scanFrequency": p.scan_frequency,
            "subscriptionIds": p.subscription_ids or [],
            "lastPublishedAt": published_iso,
            "lastPublishedVersion": snap.version if snap else None,
            "latestRiskScore": snap.risk_score if snap else None,
            "nextDueAt": next_due,
            "status": status,
        })

    rows.sort(key=lambda r: (_STATUS_ORDER.get(r["status"], 9), r["name"]))
    return jsonify(rows), 200


@pipeline_bp.route("/api/pipeline/<product_id>/start-scan", methods=["POST"])
@require_role("editor")
def start_scan(product_id):
    """Create a new draft snapshot and start a background Wiz fetch."""
    safe_id = _safe_id(product_id)
    if not safe_id:
        return jsonify({"error": "Invalid parameter"}), 400

    if not os.environ.get("WIZI_CLIENT_ID") or not os.environ.get("WIZI_CLIENT_SECRET"):
        return jsonify({"error": "Wiz integration not configured"}), 501

    product = db.session.get(Product, safe_id)
    if product is None:
        return jsonify({"error": "Product not found"}), 404

    data = request.get_json(silent=True) or {}
    selected_subs = data.get("subscription_ids", [])
    if not selected_subs or not isinstance(selected_subs, list):
        return jsonify({"error": "No subscriptions selected"}), 400
    if not all(isinstance(s, str) and 0 < len(s) <= 200 for s in selected_subs):
        return jsonify({"error": "Invalid subscription_ids"}), 400
    allowed = set(product.subscription_ids or [])
    if not allowed or not all(s in allowed for s in selected_subs):
        return jsonify({"error": "subscription_ids must be a subset of the product's configured subscriptions"}), 400

    # Item h: the environment this scan covers ('' = none, the behaviour from before); versions are numbered within (product, environment).
    from backend.routes.products import ENVIRONMENTS, _norm_env
    environment = _norm_env(data.get("environment"))
    if environment is None:
        return jsonify({"error": "environment: must be one of " + ", ".join(ENVIRONMENTS) + " or empty"}), 400

    try:
        version, ver_type = _next_major_version(safe_id, environment)
    except ValueError as exc:
        if str(exc) == "draft_exists":
            return jsonify({
                "error": "draft_exists",
                "message": "טיוטה פעילה קיימת. השלם או מחק אותה לפני פתיחת סריקה חדשה.",
            }), 409
        raise

    # The report meta carries over from the last published version of the SAME environment, else of any environment.
    last = _last_published(safe_id, environment) or _last_published(safe_id)
    snap_data = dict(last.snapshot_data or {}) if last else {}

    # Ensure a minimal meta block exists so the report editor can open this
    # snapshot without the "JSON format mismatch" error from applySnapshot().
    if "meta" not in snap_data:
        snap_data["meta"] = {
            "client": product.name,
            "subscriptionIds": ", ".join(selected_subs),
            "reportVersion": "1.0",
        }

    if environment:
        meta = dict(snap_data.get("meta") or {})
        meta["env"] = environment  # the stage chip of Details shows the environment this version scans
        snap_data["meta"] = meta

    scan_total = len(selected_subs) * len(QUERY_TYPE_MAP)
    snap_data["_scan_status"] = "fetching"
    snap_data["_scan_total"] = scan_total

    new_snap = ReportSnapshot(
        product_id=safe_id,
        version=version,
        environment=environment,
        version_type=ver_type,
        version_notes="",
        status="draft",
        saved_at=datetime.now(UTC),
        risk_score=0,
        snapshot_data=snap_data,
    )
    db.session.add(new_snap)
    try:
        db.session.flush()
        snapshot_id = new_snap.id
        db.session.commit()
    except IntegrityError:
        db.session.rollback()
        return jsonify({
            "error": "draft_exists",
            "message": "טיוטה פעילה קיימת. השלם או מחק אותה לפני פתיחת סריקה חדשה.",
        }), 409

    with _lock:
        _scan_jobs[snapshot_id] = {
            "status": "fetching",
            "done": 0,
            "total": scan_total,
            "findings_count": 0,
            "excluded_by_rules": 0,
            "rules_load_failed": False,
            "skipped_rules": [],
            "error": None,
            "product_id": safe_id,  # cached for ownership check without a DB round-trip
        }

    app_obj = current_app._get_current_object()
    t = threading.Thread(
        target=_run_wiz_fetch,
        args=(app_obj, snapshot_id, selected_subs),
        daemon=True,
    )
    t.start()

    return jsonify({"snapshot_id": snapshot_id, "version": version, "environment": environment, "status": "fetching"}), 202


@pipeline_bp.route("/api/pipeline/<product_id>/scan-status/<int:snapshot_id>", methods=["GET"])
@require_role("viewer")
def get_scan_status(product_id, snapshot_id):
    """Poll the status of an in-progress background scan."""
    safe_id = _safe_id(product_id)
    if not safe_id:
        return jsonify({"error": "Invalid parameter"}), 400

    with _lock:
        _evict_stale_scan_jobs()
        job = _scan_jobs.get(snapshot_id)
        if job is not None:
            # Ownership check via the cached product_id — no DB round-trip needed.
            if job.get("product_id") != safe_id:
                return jsonify({"error": "Job not found"}), 404
            # Strip internal fields before returning to the client.
            public = {k: v for k, v in job.items() if k not in ("product_id", "completed_at")}
            return jsonify(public), 200

    # Job not in this worker — read status from DB (handles multi-worker gunicorn)
    snap = db.session.get(ReportSnapshot, snapshot_id)
    if snap is None or snap.product_id != safe_id:
        return jsonify({"error": "Job not found"}), 404

    scan_data = snap.snapshot_data or {}
    scan_status = scan_data.get("_scan_status")
    total = scan_data.get("_scan_total", 0)

    rules_info = {"excluded_by_rules": scan_data.get("_excluded_by_rules", 0),
                  "rules_load_failed": scan_data.get("_rules_load_failed", False),
                  "skipped_rules": scan_data.get("_skipped_rules", [])}
    if scan_status == "fetching":
        return jsonify({"status": "fetching", "done": 0, "total": total,
                        "findings_count": 0, "error": None, **rules_info}), 200
    elif scan_status == "done":
        return jsonify({"status": "done", "done": total, "total": total,
                        "findings_count": scan_data.get("findings_count", 0), "error": None,
                        "unmatched_memory": scan_data.get("_unmatched_memory", []),
                        "failed_types": scan_data.get("_scan_failed_types", []),
                        **rules_info}), 200
    elif scan_status == "error":
        return jsonify({"status": "error", "done": 0, "total": total,
                        "findings_count": 0,
                        "error": scan_data.get("_scan_error", "שגיאה לא ידועה"),
                        **rules_info}), 200
    else:
        return jsonify({"error": "Job not found"}), 404

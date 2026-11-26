"""Smart templates v4 (2026-11-24): CSPM-001..004, VULN-001, the unused service account (EAPM DELETE_PRINCIPAL),
the cleaner `Principal:` / `Project:` lines (change B) and the namespace filter-rule guard (change C).

Change A (built-in filter for unused Google default service accounts) is tested in tests/test_builtin_exclude.py.
The wording is in .plan/smart-templates-draft-text.md ("Version 4"). Texts here are checked for structure and for
"no invented data"; the Hebrew wording itself is guarded by tests/test_template_spelling.py.

Replay tests read a READ-ONLY COPY of the app database (never instance/app.db): <tempdir>/dbcopy2/app.db, or the
path in $CSPM_DB_COPY. They skip with a message when the copy does not exist.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import sqlite3
import subprocess
import tempfile
import urllib.parse
from pathlib import Path

import pytest

from backend.services.exclude_matching import ExcludeMatcher, regex_error

SRC = Path(__file__).resolve().parent.parent / "static" / "js" / "src"
pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")

ADV = "https://app.wiz.io/boards/threat-center/wiz-adv-2026-191"
IA = "https://docs.wiz.io/wiz-docs/docs/vulnerability-findings?lng=en#initial-access"
PSS = "https://kubernetes.io/docs/concepts/security/pod-security-standards"
REF = "https://app.wiz.io/findings/configuration-findings/cloud#%7E%28filters%7E%28rule%7E%28equals%7E%28%7E%27r1%29%29%29%29"
REF_V = "https://app.wiz.io/findings/vulnerability-findings?filters=%7B%22severity%22%3A%7B%22equals%22%3A%5B%22HIGH%22%5D%7D%7D"
BLOG = "https://www.wiz.io/blog/cve-2026-111497-brotli-rce-node-js"
C1 = "Internet-facing container using image affected by {} and validated in runtime"
C2 = "Internet-facing container using an image with initial access vulnerabilities and data access to sensitive data"
C3 = "Pod should not be created with sensitive host file system mount"
C4 = "Kubernetes namespace should have pod security level assigned"
V1 = "Multiple vulnerabilities with high and above severity"

# The exact Broccoli2Shell sentence of the approved spec (known-vulnerability lookup)
BROCCOLI = ("**Broccoli2Shell (CVE-2026-111497)** היא פגיעות קריטית בספריית הדחיסה Brotli: כתיבה מחוץ לגבולות הזיכרון ב-decoder. "
            "תוקף מרוחק ללא הזדהות יכול, כאשר האפליקציה או אחת התלויות שלה מפענחת מידע דחוס שבשליטתו (למשל בקשת HTTP), "
            "לגרום להשחתת זיכרון, לדליפת מידע, לקריסה ואף להרצת קוד בהרשאות התהליך. "
            "הפגיעות משפיעה, בין היתר, על Node.js, Bun, Envoy Proxy ו-Istio. (לפי Wiz Blog, הקישור בפרטים הטכניים)")


def F(category, title, technical, description="", recs=None):
    return {"id": "X-001", "category": category, "title": title, "description": description, "impact": "old",
            "technical": technical, "recs": recs or ["old"]}


def _node(script: str):
    """Run an ES-module script in Node (through a temp file: the replay scripts are too long for the Windows command line)."""
    with tempfile.TemporaryDirectory() as d:
        f = Path(d) / "run.mjs"
        f.write_text(script, encoding="utf-8")
        r = subprocess.run(["node", str(f)], capture_output=True, text=True, check=True, timeout=180, encoding="utf-8")
    return json.loads(r.stdout)


_HEAD = (f"import * as ap from {json.dumps((SRC / 'apply-templates.js').as_uri())};"
         f"import * as cf from {json.dumps((SRC / 'config-fill.js').as_uri())};"
         f"import * as tf from {json.dumps((SRC / 'template-fill.js').as_uri())};")

_RENDER = """
const cases = %s;
const out = {};
for (const [name, f] of Object.entries(cases)) {
  const plan = ap.planTemplates([JSON.parse(JSON.stringify(f))]);
  const src = {title: f.title, description: f.description, impact: f.impact, technical: f.technical, recs: f.recs};
  let variant = null, missing = null;
  if (f.category === 'EAPM') {
    const d = tf.extractEapmData(src); variant = tf.pickEapmVariant(d);
    const b = variant && tf.buildEapmFinding(variant, d); missing = b && b.missing;
  } else {
    variant = cf.pickConfigVariant(f.category, f.title);
    const b = variant && cf.buildConfigFinding(variant, cf.extractConfigData(src), f.title); missing = b && b.missing;
  }
  out[name] = {fields: plan.length ? plan[0].fields : null, variant, missing};
}
console.log(JSON.stringify(out));
"""


def render(cases: dict) -> dict:
    return _node(_HEAD + _RENDER % json.dumps(cases))


def lines(fields) -> list:
    return fields["recs"].split("\n")


def text_of(fields) -> str:
    """description + impact + recommendations: the three fields that must never carry a link."""
    return "\n".join([fields["description"], fields["impact"], fields["recs"]])


# ── "no invented data" ─────────────────────────────────────────────────────────

_URL = re.compile(r"https?://[^\s)\]]+")
_TICK = re.compile(r"`([^`]+)`")
_NUM = re.compile(r"\d+")
_PLACEHOLDER = re.compile(r"<[A-Z_]+>")


def _tokens(text: str):
    urls = _URL.findall(text)
    rest = _URL.sub(" ", text)
    ticks = _TICK.findall(rest)
    rest = _TICK.sub(" ", rest)
    return urls, ticks, _NUM.findall(rest)


def _blob(f: dict) -> str:
    return "\n".join([str(f.get("title", "")), str(f.get("description", "")), "\n".join(f.get("technical") or []),
                      "\n".join(f.get("recs") or [])])


def _derived_numbers(f: dict) -> set:
    """Numbers the templates compute from the finding: list sizes and the 'ועוד N' remainders."""
    out = set()
    for line in f.get("technical") or []:
        m = re.match(r"\s*(Resource|Entity|Affected Resources|Subscriptions?)\s*:\s*(.+)$", line, re.I)
        if not m:
            continue
        cut = re.search(r"[\s,]*ועוד\s+(\d+)\.*\s*$", m.group(2))
        more = int(cut.group(1)) if cut else 0
        body = m.group(2)[:cut.start()] if cut else m.group(2)
        names = [n for n in re.split(r",\s*", body) if n.strip()]
        for cap in (5, 8):
            out.add(str(len(names) + more))
            out.add(str(more + max(0, len(names) - cap)))
    return out


def fixed_pool(variant_sample_fields: list) -> tuple:
    """URLs / numbers that belong to the template's own fixed text (rendered from an empty finding) + the lookup."""
    urls, nums = {BLOG}, set()
    for text in variant_sample_fields + [BROCCOLI]:
        u, _, n = _tokens(text)
        urls.update(u)
        nums.update(n)
    return urls, nums


def assert_no_invented_data(finding: dict, fields: dict, pool: tuple, extra_numbers=()):
    text = "\n".join([fields["description"], fields["impact"], fields["recs"]])
    blob = _blob(finding)
    urls, ticks, nums = _tokens(text)
    fixed_urls, fixed_nums = pool
    assert not urls, f"link in description / impact / recommendations: {urls}"       # links live only in the technical details
    for line in fields.get("technicalAdd") or []:
        assert re.fullmatch(r"Reference: https?://\S+", line), line
        u = line[len("Reference: "):]
        assert u in blob or u in fixed_urls, f"Reference URL not from the finding or the known-vulnerability table: {u}"
    for t in ticks:
        assert t in blob, f"name not from the finding: {t}"
    allowed = set(re.findall(r"\d+", _URL.sub(" ", blob))) | fixed_nums | _derived_numbers(finding) | {str(x) for x in extra_numbers}
    for n in nums:
        assert n in allowed, f"number not from the finding: {n}"
    # command examples are the only placeholders a COMPLETE template may keep
    assert set(_PLACEHOLDER.findall(text)) <= {"<POD>", "<NAMESPACE>"}, _PLACEHOLDER.findall(text)


def _empty_pool() -> tuple:
    cases = {
        "c1": F("CSPM", C1.format("X"), []), "c2": F("CSPM", C2, []), "c3": F("CSPM", C3, []), "c4": F("CSPM", C4, []),
        "v1": F("VULN", V1, []),
        "sa": F("EAPM", "x", ["Principal: a@p.iam.gserviceaccount.com", "Principal Type: SERVICE_ACCOUNT", "Remediation Type: DELETE_PRINCIPAL"]),
        "sad": F("EAPM", "x", ["Principal: 1-compute@developer.gserviceaccount.com", "Principal Type: SERVICE_ACCOUNT", "Remediation Type: DELETE_PRINCIPAL"]),
    }
    script = _HEAD + """
const out = [];
for (const [v, t] of [['cspm-internet-container-vuln', %s], ['cspm-internet-initial-access', %s], ['cspm-pod-host-mount', %s], ['cspm-namespace-pss', %s], ['vuln-aggregated', %s]]) {
  const b = cf.buildConfigFinding(v, cf.extractConfigData({title: t, technical: []}), t);
  out.push(b.fields.description, b.fields.impact, b.fields.recs);
}
for (const email of ['a@p.iam.gserviceaccount.com', '1-compute@developer.gserviceaccount.com']) {
  const b = tf.buildEapmFinding('gcp-sa', {serviceAccount: email, remediation: 'DELETE_PRINCIPAL'});
  out.push(b.fields.description, b.fields.impact, b.fields.recs);
}
console.log(JSON.stringify(out));
""" % tuple(json.dumps(x) for x in (C1.format("X"), C2, C3, C4, V1))
    return fixed_pool(_node(script))


# ── CSPM-001 ───────────────────────────────────────────────────────────────────

T1 = ["Cloud: Kubernetes", "Subscription: sub-1", "Region: me-west1", "Entity: api-deployment", "Type: Deployment", "Rule: x"]
D1 = f"This host uses an image affected by Broccoli2Shell. Please see our [Threat Center Advisory]({ADV}) for more details."

CASES = {
    "c1_hit": F("CSPM", C1.format("Broccoli2Shell"), T1, D1),
    "c1_hit_noadv": F("CSPM", C1.format("Broccoli2Shell"), T1, "no link here"),
    "c1_nohit": F("CSPM", C1.format("OtherVuln"), T1, D1.replace("Broccoli2Shell", "OtherVuln")),
    "c1_nohit_noadv": F("CSPM", C1.format("OtherVuln"), T1, "no link here"),
    "c1_hit_lowercase": F("CSPM", C1.format("broccoli2SHELL"), T1, D1),
    "c1_multi": F("CSPM", C1.format("OtherVuln"), [*T1[:3], "Entity: a, b, c, d, e ועוד 7...", "Type: Pod"], D1),
    "c1_no_entity": F("CSPM", C1.format("OtherVuln"), ["Type: Deployment"], D1),
    "c1_no_type": F("CSPM", C1.format("OtherVuln"), ["Entity: a"], D1),
    "c1_title_edited": F("CSPM", C1.format("x").replace("x", "<VULN_NAME>"), T1, D1),
    # CSPM-002
    "c2_link": F("CSPM", C2, [*T1[:3], "Entity: govextra-fe, govextra-be", "Type: Deployment"], f"has a [initial access vulnerability]({IA}). However"),
    "c2_nolink": F("CSPM", C2, [*T1[:3], "Entity: govextra-fe", "Type: Deployment"], "no link here"),
    "c2_cut": F("CSPM", C2, [*T1[:3], "Entity: a, b, c ועוד 9...", "Type: Deployment"], ""),
    "c2_no_entity": F("CSPM", C2, ["Type: Deployment"], ""),
    # CSPM-003
    "c3_single": F("CSPM", C3, ["Cloud: GCP", "Resource: pod-1", "Type: Pod", "Result: FAIL"], "d"),
    "c3_two": F("CSPM", C3, ["Resource: pod-1, pod-2", "Type: Pod"], "d"),
    "c3_cut_ref": F("CSPM", C3, ["Resource: p1, p2, p3, p4, p5 ועוד 6...", "Type: Pod", f"Reference: {REF}"], "d"),
    "c3_ns": F("CSPM", C3, ["Resource: pod-1", "Namespace: prod"], "d"),
    "c3_nine": F("CSPM", C3, ["Resource: " + ", ".join(f"p{i}" for i in range(9)), "Type: Pod"], "d"),
    "c3_no_resource": F("CSPM", C3, ["Type: Pod"], "d"),
    # CSPM-004
    "c4_single": F("CSPM", C4, ["Resource: ns-1", "Rule Detail: part of the [Pod Security Standards (PSS) policies](" + PSS + ")"], "d"),
    "c4_cut_ref": F("CSPM", C4, ["Resource: a, b, c, d, e ועוד 15...", "Rule Detail: See " + PSS, f"Reference: {REF}"], "d"),
    "c4_nolink": F("CSPM", C4, ["Resource: a, b"], "d"),
    "c4_no_resource": F("CSPM", C4, [], "d"),
    # VULN-001
    "v1_full": F("VULN", V1, ["Total Vulnerabilities: 207", "Critical: 29", "High: 178", "Affected Resources: i1, i2, i3, i4, i5 ועוד 19...",
                              "Subscriptions: s1, s2", f"Reference: {REF_V}"]),
    "v1_noref": F("VULN", V1, ["Total Vulnerabilities: 12", "Critical: 2", "High: 10", "Affected Resources: i1, i2, i3", "Subscriptions: s1"]),
    "v1_singular": F("VULN", V1, ["Total Vulnerabilities: 1", "Critical: 1", "Affected Resources: only-one", "Subscriptions: s1"]),
    "v1_one_each": F("VULN", V1, ["Total Vulnerabilities: 2", "Critical: 1", "High: 1", "Affected Resources: a, b", "Subscriptions: s1"]),
    "v1_high_only": F("VULN", V1, ["Total Vulnerabilities: 6", "High: 6", "Affected Resources: a, b, c, d, e, f", "Subscriptions: s1"]),
    "v1_no_subs": F("VULN", V1, ["Total Vulnerabilities: 6", "High: 6", "Affected Resources: a, b"]),
    "v1_no_resources": F("VULN", V1, ["Total Vulnerabilities: 6", "High: 6", "Subscriptions: s1"]),
    "v1_no_total": F("VULN", V1, ["High: 6", "Affected Resources: a, b", "Subscriptions: s1"]),
    "v1_no_counts": F("VULN", V1, ["Total Vulnerabilities: 6", "Affected Resources: a, b", "Subscriptions: s1"]),
    "v1_legacy": F("VULN", V1, ["Total Vulnerabilities: 893", "Critical: 58", "Affected Resources is displayed in the following link: https://x"]),
}

SA_C = "argocd-gcp-logs@dgt-gcp-cgov-global-gke-prod.iam.gserviceaccount.com"
SA_D = "608712777815-compute@developer.gserviceaccount.com"


def eapm(principal, extra=(), remediation="DELETE_PRINCIPAL", desc="The service account is unused.", recs=None):
    return F("EAPM", "GCP excessive access for service account x", ["Cloud: GCP", "Principal: " + principal, "Principal Type: SERVICE_ACCOUNT",
                                                                    "Remediation Type: " + remediation, *extra], desc, recs)


CASES.update({
    "e_custom": eapm("projects/dgt-gcp-cgov-global-gke-prod/serviceAccounts/" + SA_C),
    "e_custom_new": eapm(SA_C, ["Project: dgt-gcp-cgov-global-gke-prod"]),
    "e_custom_bare": eapm(SA_C),
    "e_default": eapm("projects/dgt-gcp-cgov-p-govextra/serviceAccounts/" + SA_D),
    "e_default_new": eapm(SA_D, ["Project: dgt-gcp-cgov-p-govextra"]),
    "e_appspot": eapm("p@appspot.gserviceaccount.com"),
    "e_services": eapm("1@cloudservices.gserviceaccount.com"),
    "e_detach_default": eapm(SA_D, remediation="DETACH_POLICY", recs=['gcloud projects remove-iam-policy-binding p1 --member="serviceAccount:x" --role="roles/editor"'],
                             desc="The service account `%s` is currently assigned the `Editor` role, but it has `2` unused services and `9` unused permissions." % SA_D),
    "e_lookalike": eapm("x@developer.gserviceaccount.com"),
    "e_aws_delete": F("EAPM", "AWS excessive access for role r1", ["Cloud: AWS", "Principal: r1", "Principal Type: SERVICE_ACCOUNT", "Remediation Type: DELETE_PRINCIPAL"]),
    "e_no_principal": F("EAPM", "GCP excessive access", ["Cloud: GCP", "Principal Type: SERVICE_ACCOUNT", "Remediation Type: DELETE_PRINCIPAL"]),
})


@pytest.fixture(scope="module")
def R():
    return render(CASES)


@pytest.fixture(scope="module")
def pool():
    return _empty_pool()


# ── CSPM-001 ───────────────────────────────────────────────────────────────────

def test_cspm001_known_vulnerability_sentence_follows_the_advisory_sentence(R):
    f = R["c1_hit"]["fields"]
    d = f["description"]
    assert d.startswith("ב-`Deployment` הבא קונטיינר חשוף לאינטרנט משתמש ב-image המושפע מהפגיעות `Broccoli2Shell`, והפגיעות אומתה בזמן ריצה (Validated in Runtime): `api-deployment`.")
    assert "פרטי הפגיעות מופיעים ב-Threat Center Advisory של Wiz (הקישור בפרטים הטכניים)." in d
    assert d.endswith("\n\n" + BROCCOLI)                       # a new paragraph, exactly the approved text
    assert d.index("Threat Center Advisory") < d.index("Broccoli2Shell (CVE")
    assert f["impact"] == "תוקף מהאינטרנט עשוי לנצל את הפגיעות כדי לגשת לקונטיינר או למארח, להריץ פקודות ולדלוף מידע שנמצא בהם."
    assert lines(f) == ["לעדכן את ה-image לגרסה מתוקנת, לפי ההנחיות ב-Advisory של Wiz (הקישור בפרטים הטכניים), ולפרוס מחדש."]   # ONE line
    assert "http" not in text_of(f)                                                    # no link outside the technical details
    assert f["technicalAdd"] == [f"Reference: {ADV}", f"Reference: {BLOG}"]            # advisory (from the finding) + the fixed lookup source
    assert R["c1_hit"]["missing"] == []
    assert R["c1_hit_lowercase"]["fields"]["description"].endswith(BROCCOLI)   # lookup ignores case


def test_cspm001_without_a_lookup_entry_the_extra_sentence_is_omitted(R):
    d = R["c1_nohit"]["fields"]["description"]
    assert "Broccoli2Shell" not in d and "CVE-" not in d and "\n" not in d
    assert d.endswith("Threat Center Advisory של Wiz (הקישור בפרטים הטכניים).")
    assert R["c1_nohit"]["fields"]["technicalAdd"] == [f"Reference: {ADV}"]            # no lookup entry: only the finding's own advisory


def test_cspm001_without_the_advisory_link_there_is_no_wiz_mention(R):
    f = R["c1_nohit_noadv"]["fields"]
    assert "Threat Center" not in f["description"] and "Advisory" not in f["recs"]
    assert "wiz.io" not in text_of(f) and f["technicalAdd"] == []   # no link at all (and none was invented)
    assert "[" not in f["recs"]
    assert lines(f) == ["לעדכן את ה-image לגרסה מתוקנת ולפרוס מחדש."]
    # no advisory link -> the first sentence does not attribute to Wiz either
    assert f["description"].endswith("(Validated in Runtime): `api-deployment`. לא בהכרח הרכיב הפגיע עצמו חשוף החוצה.")
    assert "Wiz" not in f["description"] and "Wiz" not in f["recs"] and "Wiz" not in f["impact"]
    # a known vulnerability still gets its fixed explanation, but the finding's own advisory sentence stays out
    h = R["c1_hit_noadv"]["fields"]
    assert "Threat Center" not in h["description"] and h["description"].endswith(BROCCOLI) and "Advisory" not in h["recs"]
    first = h["description"].split("\n\n")[0]                    # the Broccoli2Shell sentence has its own fixed source (Reference line)
    assert "Wiz" not in first and "Wiz" not in h["recs"]
    assert h["technicalAdd"] == [f"Reference: {BLOG}"]
    assert first.endswith("`api-deployment`. לא בהכרח הרכיב הפגיע עצמו חשוף החוצה.")


def test_cspm001_with_the_advisory_link_keeps_the_wiz_attribution(R):
    d = R["c1_nohit"]["fields"]["description"]
    assert "(Validated in Runtime): `api-deployment`. לפי Wiz, לא בהכרח הרכיב הפגיע עצמו חשוף החוצה. פרטי הפגיעות" in d
    assert "לפי Wiz, לא בהכרח" in R["c1_hit"]["fields"]["description"]


def test_advisory_url_host_is_anchored_to_wiz_io():
    cases = {
        "https://app.wiz.io/boards/threat-center/a1": "https://app.wiz.io/boards/threat-center/a1",
        "https://wiz.io/boards/threat-center/a1": "https://wiz.io/boards/threat-center/a1",
        "http://a.b.wiz.io/boards/threat-center/a1)": "http://a.b.wiz.io/boards/threat-center/a1",
        "https://evilwiz.io/boards/threat-center/x": None,
        "https://evil.com/wiz.io/boards/threat-center/x": None,
        "https://wiz.io.evil.com/boards/threat-center/x": None,
        "https://x.evil-wiz.io/boards/threat-center/x": None,
        "see [adv](https://evilwiz.io/boards/threat-center/x) then [ok](https://app.wiz.io/boards/threat-center/y)":
            "https://app.wiz.io/boards/threat-center/y",
    }
    script = _HEAD + ("const cases = %s;"
                      "console.log(JSON.stringify(cases.map(c => cf.extractConfigData({title: 't', description: c, technical: []}).advisoryUrl)));"
                      % json.dumps(list(cases)))
    assert _node(script) == list(cases.values())


def test_cspm001_lists_cut_entities_and_leaves_incomplete_findings_alone(R):
    assert "`a`, `b`, `c`, `d`, `e` ועוד 7" in R["c1_multi"]["fields"]["description"]
    for name in ("c1_no_entity", "c1_no_type", "c1_title_edited"):
        assert R[name]["fields"] is None, name                   # no <PLACEHOLDER> is ever written into a finding
    assert R["c1_no_entity"]["missing"] == ["ENTITY"] and R["c1_no_type"]["missing"] == ["TYPE"]
    assert R["c1_title_edited"]["missing"] == ["VULN_NAME"]


# ── CSPM-002 ───────────────────────────────────────────────────────────────────

def test_cspm002_link_comes_only_from_the_finding(R):
    f = R["c2_link"]["fields"]
    assert "ומכילים פגיעות Initial Access ברמת חומרה קריטית/גבוהה: `govextra-fe`, `govextra-be`. ייתכן שהאפליקציה הפגיעה עצמה אינה נגישה מהאינטרנט." in f["description"]
    assert "http" not in text_of(f) and "[" not in f["description"] and f["technicalAdd"] == [f"Reference: {IA}"]
    n = R["c2_nolink"]["fields"]
    assert "ומכילים פגיעות Initial Access ברמת חומרה" in n["description"] and "wiz.io" not in text_of(n) and "[" not in n["description"]
    assert n["technicalAdd"] == []
    assert len(lines(f)) == 5 and "Wiz" not in f["recs"] and "Wiz" not in n["recs"]       # the finding has no per-finding Wiz link
    assert lines(f)[-1] == "אם יש צורך עסקי בכך, יש לציין את הסיבה ונשקול החרגה."
    assert "`a`, `b`, `c` ועוד 9" in R["c2_cut"]["fields"]["description"]
    assert R["c2_no_entity"]["fields"] is None


# ── CSPM-003 / CSPM-004 ────────────────────────────────────────────────────────

def test_cspm003_description_never_carries_the_full_list_link(R):
    one = R["c3_single"]["fields"]
    assert one["description"] == "ה-Pods הבאים מעלים (mount) ספרייה רגישה של מערכת ההפעלה של ה-node: `pod-1`."
    assert "הרשימה המלאה" not in one["description"] and "Wiz" not in one["description"]
    cut = R["c3_cut_ref"]["fields"]["description"]
    assert cut.endswith("`p5` ועוד 6.") and "http" not in cut and "הרשימה המלאה" not in cut     # the Reference line stays in the technical details
    assert R["c3_cut_ref"]["fields"]["technicalAdd"] == [] and one["technicalAdd"] == []      # nothing new to add: the finding has its link
    assert len(lines(one)) == 5 and "kubectl get pod pod-1 -n <NAMESPACE> -o jsonpath='{.spec.volumes[*].hostPath.path}'" in lines(one)[0]
    # several pods: the command keeps its example placeholders; a Namespace line fills <NAMESPACE>
    assert "kubectl get pod <POD> -n <NAMESPACE>" in lines(R["c3_two"]["fields"])[0]
    assert "kubectl get pod pod-1 -n prod " in lines(R["c3_ns"]["fields"])[0]
    assert R["c3_single"]["missing"] == []                      # command placeholders are examples, not missing data


def test_cspm003_list_is_capped_at_eight_and_missing_resources_leave_it_alone(R):
    d = R["c3_nine"]["fields"]["description"]
    assert "`p7`" in d and "`p8`" not in d and "ועוד 1." in d
    assert R["c3_no_resource"]["fields"] is None and R["c3_no_resource"]["missing"] == ["RESOURCES"]


def test_cspm004_pss_link_comes_from_rule_detail_and_commands_use_the_namespace(R):
    one = R["c4_single"]["fields"]
    assert one["description"] == "ב-namespaces הבאים לא הוגדרה רמת Pod Security Standards (PSS): `ns-1`."
    assert one["technicalAdd"] == [f"Reference: {PSS}"]       # the PSS link goes to the technical details (merge skips it when already there)
    assert lines(one)[0] == "לבדוק מה היה קורה לפני אכיפה, באמצעות הפקודה: kubectl label --dry-run=server --overwrite ns ns-1 pod-security.kubernetes.io/enforce=baseline"
    assert lines(one)[1].endswith("kubectl label --overwrite ns ns-1 pod-security.kubernetes.io/enforce=baseline")
    assert len(lines(one)) == 4 and not any("system namespaces" in l or "namespaces של המערכת" in l for l in lines(one))
    cut = R["c4_cut_ref"]["fields"]
    assert "Pod Security Standards (PSS)" in cut["description"] and "ועוד 15." in cut["description"] and "http" not in text_of(cut)
    assert cut["description"].endswith("ועוד 15.")
    assert "ns <NAMESPACE> " in lines(cut)[0]                  # several namespaces: example placeholder stays
    nolink = R["c4_nolink"]["fields"]["description"]
    assert "Pod Security Standards (PSS): `a`, `b`." in nolink and "[" not in nolink and "הרשימה המלאה" not in nolink
    assert R["c4_nolink"]["fields"]["technicalAdd"] == []
    assert R["c4_no_resource"]["fields"] is None


# ── VULN-001 ───────────────────────────────────────────────────────────────────

def test_vuln001_counts_resources_and_the_first_recommendation_pointer(R):
    f = R["v1_full"]["fields"]
    assert f["description"].startswith("במנויים `s1`, `s2` זוהו 207 פגיעויות ברמת חומרה גבוהה ומעלה (29 קריטיות ו-178 גבוהות) ב-24 משאבים, ביניהם: `i1`, `i2`, `i3`, `i4`, `i5` ועוד 19. הרשימה המלאה בפרטים הטכניים.")
    assert lines(f)[0] == "לתעדף: קודם הקריטיות, ובתוכן אלה עם Exploit ידוע, תיקון זמין ואימות בזמן ריצה. אפשר לסנן כך ב-Wiz (הקישור בפרטים הטכניים)."
    assert "http" not in text_of(f) and f["technicalAdd"] == []      # the finding already has its Reference line
    assert len(lines(f)) == 5
    n = R["v1_noref"]["fields"]
    assert lines(n)[0] == "לתעדף: קודם הקריטיות, ובתוכן אלה עם Exploit ידוע, תיקון זמין ואימות בזמן ריצה."   # no Wiz mention, no dangling "אפשר לסנן כך"
    assert "Wiz" not in n["recs"] and "ב-3 משאבים, ביניהם: `i1`, `i2`, `i3`." in n["description"] and "ועוד" not in n["description"]
    assert "במנוי `s1` זוהו 12 פגיעויות" in n["description"] and "(2 קריטיות ו-10 גבוהות)" in n["description"]
    assert "claim" not in f["impact"] and "exploit" not in f["description"].lower()          # nothing claimed about exploit / fix / runtime for the counts


def test_vuln001_singular_and_plural_forms(R):
    s = R["v1_singular"]["fields"]["description"]
    assert s == "במנוי `s1` זוהתה פגיעות אחת ברמת חומרה גבוהה ומעלה (קריטית אחת) במשאב אחד: `only-one`."
    assert "(קריטית אחת וגבוהה אחת)" in R["v1_one_each"]["fields"]["description"] and "ב-2 משאבים" in R["v1_one_each"]["fields"]["description"]
    h = R["v1_high_only"]["fields"]["description"]
    assert "(6 גבוהות)" in h and "קריטיות" not in h and "ב-6 משאבים" in h                  # a zero part is left out, not invented


def test_vuln001_incomplete_or_legacy_findings_are_left_alone(R):
    for name in ("v1_no_subs", "v1_no_resources", "v1_no_total", "v1_no_counts", "v1_legacy"):
        assert R[name]["fields"] is None, name
    assert R["v1_no_subs"]["missing"] == ["SUBSCRIPTIONS"] and R["v1_no_resources"]["missing"] == ["RESOURCES"]


# ── EAPM: unused service account ───────────────────────────────────────────────

def test_unused_custom_service_account_template(R):
    f = R["e_custom"]["fields"]
    assert R["e_custom"]["variant"] == "gcp-sa" and R["e_custom"]["missing"] == []
    assert f["description"] == f"ה-service account `{SA_C}` אינו בשימוש לפי GCP IAM Recommender, ולכן ניתן למחוק אותו ללא פגיעה בפונקציונליות ובכך ליישם את עקרון ה-Least Privilege."
    assert "role" not in f["description"].lower() or "least" in f["description"].lower()      # no role needed / mentioned
    assert f["impact"].startswith("חשבון שירות שאינו בשימוש אינו מנוטר")
    assert lines(f) == [
        "לוודא שאין משאב שמוגדר איתו (מכונה, Cloud Run, Cloud Function, GKE node pool), ושאין עבודה תקופתית שרצה לעיתים רחוקות.",
        f"להשבית קודם, ולעקוב תקופה, באמצעות הפקודה: gcloud iam service-accounts disable {SA_C}",
        f"אחרי תקופת המעקב, למחוק באמצעות הפקודה: gcloud iam service-accounts delete {SA_C}",
        "אפשר לשחזר חשבון שנמחק רק עד 30 יום.",
        "אם ה-SA הוגדר ב-Terraform, למחוק אותו גם משם.",
    ]
    assert all(R[k]["fields"] == f for k in ("e_custom_new", "e_custom_bare"))                # old path, new email + Project, bare email


def test_unused_default_service_account_gets_the_two_notes_first(R):
    f = R["e_default"]["fields"]
    ls = lines(f)
    assert ls[0] == "מדובר ב-SA ברירת המחדל של גוגל - לא אמורים להשתמש בו אלא למטרות שאין ברירה"
    assert ls[1] == "משאבים שנוצרו בלי service account מפורש עשויים להשתמש בו כברירת מחדל, ולכן יש לוודא זאת לפני השבתה."
    assert len(ls) == 7 and ls[2].startswith("לוודא שאין משאב")
    assert R["e_default_new"]["fields"] == f
    for k in ("e_appspot", "e_services"):
        assert lines(R[k]["fields"])[0].startswith("מדובר ב-SA ברירת המחדל")


def test_detach_policy_of_a_default_sa_and_aws_roles_are_unchanged(R):
    f = R["e_detach_default"]["fields"]
    assert "gcloud iam service-accounts" not in f["recs"] and f["recs"].count("מדובר ב-SA ברירת המחדל של גוגל") == 1
    assert "`Editor`" in f["description"] and "2 שירותים ו-9 הרשאות" in f["description"]
    aws = R["e_aws_delete"]
    assert aws["variant"] == "aws-role" and "gcloud" not in aws["fields"]["recs"]
    assert R["e_no_principal"]["fields"] is None


def test_default_sa_note_uses_the_strict_google_list(R):
    """Behaviour change: x@developer.gserviceaccount.com (no -compute) is not one of Google's accounts, so no note."""
    assert "מדובר ב-SA" not in R["e_lookalike"]["fields"]["recs"]


# ── no invented data ──────────────────────────────────────────────────────────

def test_synthetic_outputs_contain_only_data_from_the_finding_or_the_fixed_text(R, pool):
    checked = 0
    for name, case in CASES.items():
        fields = R[name]["fields"]
        if fields is None:
            continue
        assert_no_invented_data(case, fields, pool)
        checked += 1
    assert checked >= 30


def test_the_checker_itself_catches_invented_data(pool):
    f = F("CSPM", C3, ["Resource: pod-1"], "d")
    good = {"description": "ה-Pods: `pod-1`.", "impact": "x", "recs": "y"}
    assert_no_invented_data(f, good, pool)
    for bad in ({"description": "ה-Pods: `pod-2`."}, {"description": "see https://app.wiz.io/invented"}, {"description": "ב-77 pods"},
                {"description": "kubectl get <SOMETHING>"}, {"recs": "[x](https://app.wiz.io/findings/x)"},
                {"technicalAdd": ["Reference: https://app.wiz.io/invented"]}):
        with pytest.raises(AssertionError):
            assert_no_invented_data(f, {**good, **bad}, pool)


# ── real data replay (read-only DB copy) ───────────────────────────────────────

DB_COPY = Path(os.environ.get("CSPM_DB_COPY") or Path(tempfile.gettempdir()) / "dbcopy2" / "app.db")
needs_db = pytest.mark.skipif(not DB_COPY.exists(), reason=f"read-only DB copy not found at {DB_COPY}: copy instance/app.db (+ -wal, -shm) "
                                                         "to a temp dir OUTSIDE the repo (as <tempdir>/dbcopy2/app.db) or set CSPM_DB_COPY")


def _snapshots() -> dict:
    con = sqlite3.connect(DB_COPY.as_uri() + "?mode=ro", uri=True)       # read-only: the copy is never modified
    try:
        out: dict = {}
        for pid, ver, data in con.execute("SELECT s.product_id, s.version, f.finding_data FROM report_snapshots s JOIN findings f ON f.snapshot_id = s.id ORDER BY s.id, f.id"):
            out.setdefault(f"{pid}@{ver}", []).append(json.loads(data))
        return out
    finally:
        con.close()


@pytest.fixture(scope="module")
def snapshots():
    return _snapshots()


def _plan_all(snapshots: dict) -> dict:
    """{snapshot: {finding id: fields}} for every finding the import-time popup would rewrite (real planTemplates)."""
    script = _HEAD + f"""
const all = {json.dumps(snapshots)};
const out = {{}};
for (const [k, fs] of Object.entries(all)) {{
  out[k] = {{}};
  for (const p of ap.planTemplates(fs)) out[k][p.finding.id] = p.fields;
}}
console.log(JSON.stringify(out));
"""
    return _node(script)


@pytest.fixture(scope="module")
def plans(snapshots):
    return _plan_all(snapshots)


V4_TITLE = re.compile(r"Internet-facing container using|Pod should not be created with sensitive host|Kubernetes namespace should have pod security level|Multiple vulnerabilities with high and above", re.I)


def _is_v4(f: dict) -> bool:
    tech = "\n".join(f.get("technical") or [])
    return bool(V4_TITLE.search(f.get("title", ""))) or (f.get("category") == "EAPM" and "DELETE_PRINCIPAL" in tech and "SERVICE_ACCOUNT" in tech and "AWS" not in tech)


@needs_db
def test_replay_govextra_draft_is_fully_covered(snapshots, plans, capsys):
    if "govextra@2.0" not in snapshots:
        pytest.skip("govextra v2.0 is not in the DB copy")
    fs = snapshots["govextra@2.0"]
    covered = set(plans["govextra@2.0"])
    with capsys.disabled():
        print(f"\n[replay] govextra v2.0 draft: planTemplates covers {len(covered)}/{len(fs)}")
    assert covered == {f["id"] for f in fs}, [f["id"] for f in fs if f["id"] not in covered]


@needs_db
def test_replay_other_products_v4_findings_and_no_invented_data(snapshots, plans, pool, capsys):
    total = planned = 0
    unplanned = []
    for key, fs in snapshots.items():
        for f in (f for f in fs if _is_v4(f)):
            total += 1
            if f["id"] in plans[key]:
                planned += 1
                assert_no_invented_data(f, plans[key][f["id"]], pool)     # numbers / names / links all come from the finding
            else:
                unplanned.append((key, f["id"], f["title"][:60]))
    with capsys.disabled():
        print(f"\n[replay] v4-relevant findings across all products: planned {planned}/{total}; left alone: {unplanned}")
    assert total >= 8
    # the only findings a v4 template may leave alone are hand-written VULN-001 summaries (no standard technical lines)
    for key, fid, title in unplanned:
        assert title.startswith("Multiple vulnerabilities"), (key, fid, title)


# ── change B: Principal / Project technical lines ─────────────────────────────

def _slice_function(src: str, name: str) -> str:
    """Source text of `function name(...) {...}` (brace matching that skips strings and comments)."""
    start = src.index(f"function {name}(")
    i = src.index("{", src.index(")", start))
    depth, quote = 0, None
    while i < len(src):
        c = src[i]
        if quote:
            if c == "\\":
                i += 1
            elif c == quote:
                quote = None
        elif c in "'\"":
            quote = c
        elif src.startswith("//", i):
            i = src.index("\n", i)
            continue
        elif c == "{":
            depth += 1
        elif c == "}":
            depth -= 1
            if depth == 0:
                return src[start:i + 1]
        i += 1
    raise AssertionError(name)


def _wizi_helpers(body: str):
    """Run the REAL helper functions of wizi.js (sliced out of the import closure) with small stubs."""
    wizi = (SRC / "wizi.js").read_text(encoding="utf-8")
    fns = "\n".join(_slice_function(wizi, n) for n in (
        "principalTechLines", "listedResourceName", "extractResourceName", "extractListedResourceName",
        "existingListedResources", "reconcileProjectLine", "importExcessiveAccessFinding"))
    script = (f"import {{ splitServiceAccountName }} from {json.dumps((SRC / 'template-fill.js').as_uri())};"
              f"import {{ getFullResources }} from {json.dumps((SRC / 'resource-cap.js').as_uri())};"
              "const state = {findings: [], severityMap: {high: {text: 'גבוה'}}};"
              "function generateNextId() { return 'EAPM-001'; }"
              "function mapWiziSeverity() { return 'high'; }"
              "function extractRecommendations() { return []; }"
              + fns + body)
    return _node(script)


def _item(name, type_="SERVICE_ACCOUNT", remediation="DELETE_PRINCIPAL"):
    return {"name": "GCP excessive access for service account x", "id": "i1", "severity": "HIGH", "cloudPlatform": "GCP", "remediationType": remediation,
            "principal": {"graphEntity": {"name": name, "type": type_}, "cloudAccount": {"name": "acct"}}}


def test_import_writes_email_plus_project_for_service_accounts():
    r = _wizi_helpers(f"""
const out = [];
for (const [n, t] of [['projects/dgt-p/serviceAccounts/{SA_C}', 'SERVICE_ACCOUNT'], ['{SA_C}', 'SERVICE_ACCOUNT'],
                      ['projects/-/serviceAccounts/{SA_C}', 'SERVICE_ACCOUNT'], ['example-group@example.com', 'GROUP'],
                      ['user3', 'USER_ACCOUNT'], ['Dynatrace_monitoring_role', 'SERVICE_ACCOUNT'], ['', 'SERVICE_ACCOUNT']]) {{
  state.findings.length = 0;
  importExcessiveAccessFinding({{name: 'x', id: 'i', severity: 'HIGH', cloudPlatform: 'GCP', remediationType: 'DELETE_PRINCIPAL',
    principal: {{graphEntity: {{name: n, type: t}}, cloudAccount: {{name: 'acct'}}}}}});
  out.push(state.findings[0].technical);
}}
console.log(JSON.stringify(out));
""")
    assert r[0] == ["Cloud: GCP", "Account: acct", f"Principal: {SA_C}", "Project: dgt-p", "Principal Type: SERVICE_ACCOUNT", "Remediation Type: DELETE_PRINCIPAL"]
    assert r[1] == ["Cloud: GCP", "Account: acct", f"Principal: {SA_C}", "Principal Type: SERVICE_ACCOUNT", "Remediation Type: DELETE_PRINCIPAL"]   # bare email: no Project (never guess)
    assert r[2] == r[1]                                                                                                                       # "-" is a wildcard, not a project
    # groups, users and AWS roles are not changed
    assert "Principal: example-group@example.com" in r[3] and not any(l.startswith("Project:") for l in r[3])
    assert "Principal: user3" in r[4] and "Principal: Dynatrace_monitoring_role" in r[5] and not any(l.startswith("Project:") for l in r[5])
    assert not any(l.startswith("Principal:") for l in r[6])


def test_same_account_in_old_and_new_form_merges_as_one_principal():
    r = _wizi_helpers(f"""
const old = {{technical: ['Cloud: GCP', 'Principal: projects/p/serviceAccounts/{SA_C}', 'Principal Type: SERVICE_ACCOUNT']}};
const item = {json.dumps(_item(SA_C))};
const itemPath = {json.dumps(_item('projects/p/serviceAccounts/' + SA_C))};
console.log(JSON.stringify({{
  existing: existingListedResources(old, 'excessiveAccessFindings'),
  fromItem: extractListedResourceName(item, 'excessiveAccessFindings'),
  fromPath: extractListedResourceName(itemPath, 'excessiveAccessFindings'),
  raw: extractResourceName(itemPath, 'excessiveAccessFindings'),                 // exclude rules still match on the raw name
  other: extractListedResourceName({{resource: {{name: 'projects/p/serviceAccounts/x@y'}}}}, 'configurationFindings')
}}));
""")
    assert r["existing"] == [SA_C] and r["fromItem"] == SA_C and r["fromPath"] == SA_C
    assert r["raw"] == "projects/p/serviceAccounts/" + SA_C
    assert r["other"] == "projects/p/serviceAccounts/x@y"                       # only EAPM principals are normalised


def test_project_line_is_dropped_when_a_finding_lists_several_principals():
    r = _wizi_helpers("""
const mk = (line) => ({technical: ['Cloud: GCP', line, 'Project: p1', 'Principal Type: SERVICE_ACCOUNT', 'Reference: https://x']});
const out = {};
for (const [k, line] of [['one', 'Principal: a@p1.iam.gserviceaccount.com'], ['two', 'Principal: a@p1.iam.gserviceaccount.com, b@p1.iam.gserviceaccount.com'],
                         ['capped', 'Principal: a@x, b@x, c@x, d@x, e@x ועוד 2...']]) {
  const f = mk(line); reconcileProjectLine(f); out[k] = f.technical;
}
const g = {technical: ['Cloud: AWS', 'Principal: r1, r2']}; reconcileProjectLine(g); out.aws = g.technical;
const h = {technical: ['Cloud: GCP']}; reconcileProjectLine(h); out.none = h.technical;
console.log(JSON.stringify(out));
""")
    assert "Project: p1" in r["one"]
    assert not any(l.startswith("Project:") for l in r["two"] + r["capped"])
    assert r["two"][-1] == "Reference: https://x" and r["aws"] == ["Cloud: AWS", "Principal: r1, r2"] and r["none"] == ["Cloud: GCP"]


def test_wizi_uses_the_new_helpers_in_both_merge_paths():
    wizi = (SRC / "wizi.js").read_text(encoding="utf-8")
    assert wizi.count("extractListedResourceName(item, wiziQueryType)") == 2     # single query: new items + existing finding
    assert wizi.count("extractListedResourceName(item, queryType)") == 2         # bulk import
    assert wizi.count("existingListedResources(existingFinding,") == 2
    assert wizi.count("reconcileProjectLine(") == 4 + 1                          # 4 call sites + the definition
    assert wizi.count("principalTechLines(") == 2 + 1                            # importExcessiveAccessFinding, extractResourceInfo + definition
    assert "if (ge.name) technical.push('Principal: '" not in wizi


def _wiz_ref_helpers(body: str, subscriptions=None, picked=None, picked_name=None):
    """The REAL attachWizRef / resolveAccountIds / externalIdsByName / eolReferenceLine of wizi.js with the module state stubbed."""
    wizi = (SRC / "wizi.js").read_text(encoding="utf-8")
    fns = "\n".join(_slice_function(wizi, n) for n in ("attachWizRef", "resolveAccountIds", "externalIdsByName", "eolReferenceLine"))
    script = (f"import {{ buildWizReference, itemAccounts }} from {json.dumps((SRC / 'wiz-reference.js').as_uri())};"
              f"var wiziSubscriptions = {json.dumps(subscriptions or [])}; var selectedSubExternalId = {json.dumps(picked)};"
              f"var selectedSubName = {json.dumps(picked_name)};"
              + fns + body)
    return _node(script)


SUBS = [{"label": "prod-a", "externalId": "111"}, {"label": "prod-b", "externalId": "222"},
        {"label": "no-ext", "externalId": ""}, {"label": "dup", "externalId": "333"}, {"label": "dup", "externalId": "444"}]


def _cloud_accounts(url):
    return json.loads(urllib.parse.unquote(url.split("filters=")[1].split("&")[0]))["cloudAccount"]["equals"]


def test_vuln_reference_ids_come_from_the_items_then_the_subscription_names_then_a_matching_pick():
    r = _wiz_ref_helpers("""
const run = (names) => { const f = {title: 'T'}; attachWizRef(f, 'vulnerabilityFindings', [], {always: true, subscriptionNames: names}); return f; };
console.log(JSON.stringify({
  typed_one: run(['prod-a']), typed_two: run(['prod-a', 'prod-b', 'prod-a']), unknown: run(['nope']), no_ext: run(['no-ext']),
  empty: run([]), dup: run(['dup']), mixed: run(['nope', 'prod-b'])
}));""", SUBS)
    assert _cloud_accounts(r["typed_one"]["_wizRef"]) == ["111"] and r["typed_one"]["_wizRefAlways"] is True
    assert _cloud_accounts(r["typed_two"]["_wizRef"]) == ["111", "222"]                 # several names -> several ids, no repeats
    assert _cloud_accounts(r["mixed"]["_wizRef"]) == ["222"]                            # an unknown name is skipped, the known one is used
    assert _cloud_accounts(r["dup"]["_wizRef"]) == ["333"]                              # same rule as the EOL line: first match per name
    for k in ("unknown", "no_ext", "empty"):                                            # no id found -> no link, nothing invented
        assert "_wizRef" not in r[k] and "_wizRefAlways" not in r[k], k
    # the list resolves a name before the pick does; a stale pick (another name) adds nothing
    p = _wiz_ref_helpers("""
const f = {title: 'T'}; attachWizRef(f, 'vulnerabilityFindings', [], {always: true, subscriptionNames: ['prod-a', 'prod-b']});
console.log(JSON.stringify(f));""", SUBS, picked="999", picked_name="prod-a")
    assert _cloud_accounts(p["_wizRef"]) == ["111", "222"]
    # the pick is used only for the very name it belongs to (a name the list does not know), never for another one
    q = _wiz_ref_helpers("""
const run = (names) => { const f = {title: 'T'}; attachWizRef(f, 'vulnerabilityFindings', [], {always: true, subscriptionNames: names}); return f; };
console.log(JSON.stringify({own: run(['ghost']), other: run(['nope']), mixed: run(['ghost', 'prod-b'])}));""", SUBS, picked="999", picked_name="ghost")
    assert _cloud_accounts(q["own"]["_wizRef"]) == ["999"] and _cloud_accounts(q["mixed"]["_wizRef"]) == ["999", "222"]
    assert "_wizRef" not in q["other"]
    # ids carried by the items come first and cover their own subscription name
    i = _wiz_ref_helpers("""
const items = [{vulnerableAsset: {name: 'x', subscriptionName: 'prod-a', subscriptionExternalId: 'item-1'}}];
const f = {title: 'T'}; attachWizRef(f, 'vulnerabilityFindings', items, {always: true, subscriptionNames: ['prod-a', 'prod-b']});
console.log(JSON.stringify(f));""", SUBS, picked="999", picked_name="prod-b")
    assert _cloud_accounts(i["_wizRef"]) == ["item-1", "222"]                           # prod-a: the item's id (not the list's 111); prod-b: the list


def test_attach_wiz_ref_for_other_query_types_is_unchanged():
    r = _wiz_ref_helpers("""
const cfg = {title: 'T'}; attachWizRef(cfg, 'configurationFindings', [{rule: {id: 'r1'}, resource: {subscription: {id: 'acc1'}}}]);
const vulnPlain = {title: 'T'}; attachWizRef(vulnPlain, 'vulnerabilityFindings', []);            // no opts: picked id only, as before
const issues = {title: 'An issue'}; attachWizRef(issues, 'issues', []);
console.log(JSON.stringify({cfg, vulnPlain, issues}));""", SUBS)
    assert r["cfg"]["_wizRef"].startswith("https://app.wiz.io/findings/configuration-findings/cloud#") and "_wizRefAlways" not in r["cfg"]
    assert "_wizRef" not in r["vulnPlain"]                                              # no picked id and no names given: still no link
    assert r["issues"]["_wizRef"].startswith("https://app.wiz.io/issues?filters=") and "_wizRefAlways" not in r["issues"]


def test_eol_reference_line_resolves_items_then_names_then_a_matching_pick():
    r = _wiz_ref_helpers("console.log(JSON.stringify({one: eolReferenceLine(['prod-a']), two: eolReferenceLine(['prod-a', 'prod-b']), none: eolReferenceLine(['nope'])}));", SUBS)
    assert _cloud_accounts(r["one"].split("Reference: ")[1]) == ["111"] and _cloud_accounts(r["two"].split("Reference: ")[1]) == ["111", "222"]
    assert r["none"] is None
    p = _wiz_ref_helpers("console.log(JSON.stringify(eolReferenceLine(['prod-a', 'prod-b'])));", SUBS, picked="999", picked_name="prod-a")
    assert _cloud_accounts(p.split("Reference: ")[1]) == ["111", "222"]                 # a stale pick adds nothing
    g = _wiz_ref_helpers("console.log(JSON.stringify(eolReferenceLine(['ghost'])));", SUBS, picked="999", picked_name="ghost")
    assert _cloud_accounts(g.split("Reference: ")[1]) == ["999"]                        # the pick of that very name
    it = _wiz_ref_helpers("console.log(JSON.stringify(eolReferenceLine(['ghost'], [{vulnerableAsset: {subscriptionName: 'ghost', subscriptionExternalId: 'item-1'}}])));", SUBS)
    assert _cloud_accounts(it.split("Reference: ")[1]) == ["item-1"]


def test_aggregated_vuln_imports_mark_the_reference_and_the_early_return_branches_offer_templates():
    wizi = (SRC / "wizi.js").read_text(encoding="utf-8")
    assert wizi.count("{ always: true, subscriptionNames: subscriptionNames }") == 2             # single-query + bulk aggregated VULN only
    assert wizi.count("offerSmartTemplates(") == 4 + 1                                           # main path, VULN + EOL early returns, bulk + definition
    assert wizi.count("offerSmartTemplates(stampAndApplyMemory(beforeSet, subscription))") == 2


def test_template_extraction_works_for_old_and_new_principal_lines():
    r = _node(_HEAD + f"""
const mk = (tech) => tf.extractEapmData({{title: 't', description: '', technical: tech, recs: ''}});
console.log(JSON.stringify({{
  old: mk(['Principal: projects/dgt-p/serviceAccounts/{SA_C}', 'Principal Type: SERVICE_ACCOUNT']),
  neu: mk(['Principal: {SA_C}', 'Project: dgt-p', 'Principal Type: SERVICE_ACCOUNT']),
  bare: mk(['Principal: {SA_D}', 'Principal Type: SERVICE_ACCOUNT']),
  wildcard: mk(['Principal: projects/-/serviceAccounts/{SA_D}']),
  projects: mk(['Projects: a, b', 'Principal: {SA_D}'])
}}));
""")
    for k in ("old", "neu"):
        assert (r[k]["serviceAccount"], r[k]["principal"], r[k]["project"]) == (SA_C, SA_C, "dgt-p")
    assert r["bare"]["serviceAccount"] == SA_D and r["bare"].get("project") is None          # a bare default SA: nothing to guess from
    assert r["wildcard"]["serviceAccount"] == SA_D and r["wildcard"].get("project") is None
    assert r["projects"].get("project") is None                                               # "Projects:" (vulnerabilities) is not a Project line


def test_old_and_new_formats_of_a_detach_policy_finding_fill_the_same_command():
    r = render({
        "old": eapm("projects/dgt-p/serviceAccounts/" + SA_C, remediation="DETACH_POLICY",
                    desc="ל-service account `%s` מוקצה ה-role `Editor`. role זה כולל 2 שירותים ו-9 הרשאות." % SA_C),
        "new": eapm(SA_C, ["Project: dgt-p"], remediation="DETACH_POLICY",
                    desc="ל-service account `%s` מוקצה ה-role `Editor`. role זה כולל 2 שירותים ו-9 הרשאות." % SA_C),
    })
    # the gcloud remove-binding command needs the project: it must be found in both formats (ROLE_ID is genuinely unknown here)
    assert r["old"]["missing"] == r["new"]["missing"] == ["ROLE_ID"]


# ── change C: the documented namespace filter rule (guard only; nothing is written to any DB) ─────────────────────

GOVEXTRA_NAMESPACES = [
    "gke-managed-networking-dra-driver", "govextra", "haryeda", "mybenefits", "kube-public", "external-secrets", "gatekeeper-system",
    "default", "backstage", "argocd", "gke-managed-volumepopulator", "gke-managed-system", "gke-managed-parallelstorecsi",
    "gke-managed-dpv2-observability", "gke-managed-cim", "gke-gmp-system", "kube-node-lease", "gmp-public", "gke-managed-filestorecsi",
    "dynatrace",
]
KEPT_NAMESPACES = ["govextra", "haryeda", "mybenefits", "default", "backstage"]
NAMESPACE_RULE = {
    "field": "title_resource", "operator": "regex",
    "pattern": json.dumps({
        "title": "PSS level|pod security level",
        "resource": "^(kube-(system|public|node-lease)|gke-managed-.*|gke-gmp-system|gmp-system|gmp-public|gke-system|gke-connect|gatekeeper-system|"
                    "aws-observability|amazon-cloudwatch|amazon-guardduty|wiz|dynatrace|splunk|argocd|external-secrets)$"}),
}


def test_documented_namespace_rule_compiles_and_drops_15_of_20_govextra_namespaces():
    assert len(GOVEXTRA_NAMESPACES) == 20 and len(set(GOVEXTRA_NAMESPACES)) == 20
    rule = json.loads(json.dumps(NAMESPACE_RULE))
    pair = json.loads(rule["pattern"])
    assert regex_error(pair["title"]) is None and regex_error(pair["resource"]) is None      # passes the server-side regex safety check
    m = ExcludeMatcher([{"id": 1, **rule, "active": True}])                                   # in-memory only
    assert len(m) == 1 and m.skipped_ids == []
    title = "Kubernetes namespace should have pod security level assigned"
    kept = [n for n in GOVEXTRA_NAMESPACES if not m.matches_values(title, "CSPM", [], n)]
    assert kept == KEPT_NAMESPACES
    assert len(GOVEXTRA_NAMESPACES) - len(kept) == 15
    # the raw-node path used by the pipeline scan agrees
    node = lambda ns: {"queryType": "configurationFindings", "rule": {"name": title}, "resource": {"name": ns}}   # noqa: E731
    assert [n for n in GOVEXTRA_NAMESPACES if not m.is_excluded(node(n))] == KEPT_NAMESPACES


def test_documented_namespace_rule_leaves_other_findings_and_lookalike_namespaces_alone():
    m = ExcludeMatcher([{"id": 1, **NAMESPACE_RULE, "active": True}])
    other_title = "Pod should not be created with sensitive host file system mount"
    assert not m.matches_values(other_title, "CSPM", [], "kube-system")                      # other rule, same namespace
    assert m.matches_values("Namespace does not have PSS level assigned", "CSPM", [], "kube-system")
    for ns in ("kube-system-extra", "my-wiz", "argocd-prod", "kube", "wizard"):
        assert not m.matches_values("Kubernetes namespace should have pod security level assigned", "CSPM", [], ns), ns
    assert m.matches_values("x pod security level y", "CSPM", [], "GKE-MANAGED-whatever")   # matching is case-insensitive


# ── review round 3: link-free text, Reference lines in the technical details, VULN-001 short names ───────────────────

def _apply(findings: list) -> list:
    """Real planTemplates + applyPlan on copies of `findings`; returns the findings after the import-time popup was accepted."""
    script = _HEAD + f"const fs = {json.dumps(findings)}; ap.applyPlan(ap.planTemplates(fs)); console.log(JSON.stringify(fs));"
    return _node(script)


def test_cspm004_accepts_the_wiz_title_and_only_that_title_exists_in_the_data():
    """The user reviewed 'Kubernetes namespace should have pod security level assigned'; the DB copy holds only that wording
    (9 findings, 9 products/versions). The other wording is NOT a Wiz title anywhere in the data, so the pattern is not widened."""
    script = _HEAD + """
const t = ['Kubernetes namespace should have pod security level assigned', 'kubernetes NAMESPACE should have pod security level assigned',
           'Kubernetes namespace without a pod security level'];
console.log(JSON.stringify(t.map(x => cf.pickConfigVariant('CSPM', x))));
"""
    assert _node(script) == ["cspm-namespace-pss", "cspm-namespace-pss", None]


def test_apply_adds_the_advisory_and_the_known_source_as_reference_lines_before_the_wiz_link():
    f = F("CSPM", C1.format("Broccoli2Shell"), [*T1, f"Reference: {REF}"], D1)
    out = _apply([f])[0]
    assert out["technical"][-3:] == [f"Reference: {ADV}", f"Reference: {BLOG}", f"Reference: {REF}"]   # the Wiz portal link stays LAST
    assert out["technical"][:len(T1)] == T1                                                           # the finding's own lines are untouched
    assert "http" not in "\n".join([out["description"], out["impact"], *out["recs"]])
    # applying the template again changes nothing: the links are now only in the technical details, nothing is added twice
    again = _apply([out])[0]
    assert again["technical"] == out["technical"] and again["description"] == out["description"]


def test_apply_does_not_repeat_a_url_the_technical_details_already_hold():
    tech = ["Resource: ns-1", "Rule Detail: part of the [Pod Security Standards (PSS) policies](" + PSS + "/)", f"Reference: {REF}"]
    out = _apply([F("CSPM", C4, tech, "d")])[0]
    assert out["technical"] == tech                                   # the PSS URL is there (trailing "/" does not matter)
    out2 = _apply([F("CSPM", C4, ["Resource: ns-1", f"Reference: {REF}"], "see " + PSS + ".")])[0]
    assert out2["technical"] == ["Resource: ns-1", f"Reference: {PSS}", f"Reference: {REF}"]      # found only in the description: moved to technical
    assert "http" not in out2["description"] and "[" not in out2["description"]


def test_apply_never_invents_a_reference_for_a_vulnerability_that_has_no_lookup_entry():
    f = F("CSPM", C1.format("OtherVuln"), T1, "no link here")
    assert _apply([f])[0]["technical"] == T1


def test_merge_technical_lines_edge_cases():
    script = _HEAD + """
const m = cf.mergeTechnicalLines;
const a = 'Reference: https://a.example/x';
console.log(JSON.stringify([
  m(['r: 1'], [a]),                                         // no reference line: appended
  m(['r: 1', 'Reference: https://w.example/f'], [a]),        // before the existing (Wiz) Reference line
  m(['r: 1', 'See HTTPS://A.EXAMPLE/x/', 'Reference: https://w.example/f'], [a]),   // same URL, other case / trailing slash: skipped
  m('r: 1\\n\\nReference: https://w.example/f\\n', [a, 'Reference: https://b.example']),  // string input, two new lines in order
  m(['r: 1'], []), m([], [a]),
]));
"""
    assert _node(script) == [
        ["r: 1", "Reference: https://a.example/x"],
        ["r: 1", "Reference: https://a.example/x", "Reference: https://w.example/f"],
        ["r: 1", "See HTTPS://A.EXAMPLE/x/", "Reference: https://w.example/f"],
        ["r: 1", "Reference: https://a.example/x", "Reference: https://b.example", "Reference: https://w.example/f"],
        ["r: 1"], ["Reference: https://a.example/x"],
    ]


def _short(names: list, tech_extra=()) -> dict:
    tech = ["Total Vulnerabilities: 12", "Critical: 2", "High: 10", "Affected Resources: " + ", ".join(names), "Subscriptions: s1", *tech_extra]
    return render({"x": F("VULN", V1, tech)})["x"]["fields"]


def test_vuln001_description_lists_image_names_only_while_the_technical_list_keeps_full_names():
    full = ["me-west1-docker.pkg.dev/dgt-gcp-cgov-registry/my-benefits/cms@de73be51", "quay.io/cilium/hubble-ui@bcb369c4"]
    f = _short(full)
    assert "`cms@de73be51`, `hubble-ui@bcb369c4`" in f["description"]
    assert "docker.pkg.dev" not in f["description"] and "quay.io" not in f["description"] and "/" not in f["description"].split("ביניהם:")[1]
    # the technical list is not touched by the template: applying keeps the FULL names
    tech = ["Total Vulnerabilities: 12", "Critical: 2", "High: 10", "Affected Resources: " + ", ".join(full), "Subscriptions: s1"]
    out = _apply([F("VULN", V1, tech)])[0]
    assert out["technical"] == tech


def test_vuln001_short_names_edge_cases():
    assert "ב-3 משאבים, ביניהם: `plain`, `a@b`, `last`." in _short(["plain", "x/a@b", "p/q/last"])["description"]       # no "/" -> unchanged
    d = _short(["reg.io/team/img/", "reg.io/team/img2//", "/", "//", "no-slash"])["description"]
    assert "`img`, `img2`, `/`, `//`, `no-slash`" in d            # trailing "/" ignored; a name that would be empty is kept as written
    one = render({"x": F("VULN", V1, ["Total Vulnerabilities: 1", "Critical: 1", "Affected Resources: quay.io/c/h@1", "Subscriptions: s1"])})["x"]["fields"]
    assert "במשאב אחד: `h@1`." in one["description"]               # singular
    cut = _short(["a/b1@1", "a/b2@2", "a/b3@3", "a/b4@4", "a/b5@5", "a/b6@6", "a/b7@7"])["description"]
    assert "`b1@1`, `b2@2`, `b3@3`, `b4@4`, `b5@5` ועוד 2." in cut and "b6" not in cut              # plural, capped at five
    wiz_cut = render({"x": F("VULN", V1, ["Total Vulnerabilities: 207", "Critical: 29", "High: 178", "Affected Resources: q.io/a/i1@1, q.io/a/i2@2 ועוד 19...",
                                          "Subscriptions: s1"])})["x"]["fields"]
    assert "ב-21 משאבים, ביניהם: `i1@1`, `i2@2` ועוד 19." in wiz_cut["description"]          # Wiz's own "ועוד N" is kept

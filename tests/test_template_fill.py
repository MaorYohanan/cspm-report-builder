"""Smart EAPM templates (static/js/src/template-fill.js): data is pulled from the open finding."""
from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

MOD = (Path(__file__).resolve().parent.parent / "static" / "js" / "src" / "template-fill.js").as_uri()

pytestmark = pytest.mark.skipif(shutil.which("node") is None, reason="node not installed")


def _run(variant, src):
    script = (
        f"import * as m from {json.dumps(MOD)};"
        f"const src = {json.dumps(src)};"
        f"const d = m.extractEapmData(src);"
        f"console.log(JSON.stringify({{data: d, built: m.buildEapmFinding({json.dumps(variant)}, d)}}));"
    )
    out = subprocess.run(["node", "--input-type=module", "-e", script],
                         capture_output=True, text=True, check=True, timeout=30)
    return json.loads(out.stdout)


GCP_SA_EN = {
    "title": "GCP excessive access for service account subnet-calculator@dgt-gcp-cgov-net-office-0.iam.gserviceaccount.com",
    "description": ("The service account `subnet-calculator@dgt-gcp-cgov-net-office-0.iam.gserviceaccount.com` is currently "
                    "assigned the `Compute Network Admin` role, but it has `10` unused services and `775` unused permissions "
                    "that can be **fully removed** without losing any functionality."),
    "technical": ["Cloud: GCP",
                  "Principal: projects/dgt-gcp-cgov-net-office-0/serviceAccounts/subnet-calculator@dgt-gcp-cgov-net-office-0.iam.gserviceaccount.com",
                  "Principal Type: SERVICE_ACCOUNT", "Remediation Type: DETACH_POLICY"],
    "recs": ['gcloud projects remove-iam-policy-binding dgt-gcp-cgov-net-office-0 --member="serviceAccount:x@y" --role="roles/compute.networkAdmin"'],
}


def test_gcp_service_account_english_wiz_text_fills_everything():
    r = _run("gcp-sa", GCP_SA_EN)
    d, b = r["data"], r["built"]
    assert d["serviceAccount"] == "subnet-calculator@dgt-gcp-cgov-net-office-0.iam.gserviceaccount.com"
    assert (d["role"], d["services"], d["permissions"], d["project"], d["roleId"]) == \
        ("Compute Network Admin", 10, 775, "dgt-gcp-cgov-net-office-0", "compute.networkAdmin")
    assert b["missing"] == []
    f = b["fields"]
    assert f["title"].endswith("subnet-calculator@dgt-gcp-cgov-net-office-0.iam.gserviceaccount.com")
    assert "`Compute Network Admin`" in f["description"] and "10 שירותים ו-775 הרשאות" in f["description"]
    assert "ניתן להסיר" in f["description"]                                   # DETACH_POLICY wording
    assert 'gcloud projects remove-iam-policy-binding dgt-gcp-cgov-net-office-0 --member="serviceAccount:subnet-calculator@' in f["recs"]
    assert 'roles/compute.networkAdmin"' in f["recs"]
    assert "<" not in f["recs"] and "<" not in f["description"]


def test_gcp_service_account_hebrew_text_and_replace_policy():
    r = _run("gcp-sa", {
        "title": "GCP excessive access for service account t-flow-gke-mng@dgt-gcp-ssrv-t-flow.iam.gserviceaccount.com",
        "description": "ל-service account `t-flow-gke-mng@dgt-gcp-ssrv-t-flow.iam.gserviceaccount.com` מוקצה ה-role מסוג `Kubernetes Engine Admin`. role זה כולל 3 שירותים ו-366 הרשאות שאינם בשימוש.",
        "technical": ["Cloud: GCP", "Principal: projects/dgt-gcp-ssrv-t-flow/serviceAccounts/t-flow-gke-mng@dgt-gcp-ssrv-t-flow.iam.gserviceaccount.com",
                      "Principal Type: SERVICE_ACCOUNT", "Remediation Type: REPLACE_POLICY"],
        "recs": "יש לבדוק האם ניתן לצמצם הרשאות.",
    })
    d, f = r["data"], r["built"]["fields"]
    assert (d["role"], d["services"], d["permissions"], d["project"]) == ("Kubernetes Engine Admin", 3, 366, "dgt-gcp-ssrv-t-flow")
    assert "3 שירותים ו-366 הרשאות" in f["description"] and "custom role" in f["description"]
    assert "gcloud" not in f["recs"]            # replace-policy: no remove-binding command


def test_single_service_and_default_google_sa():
    r = _run("gcp-sa", {
        "title": "GCP excessive access for service account 183967726178-compute@developer.gserviceaccount.com",
        "description": "The service account `183967726178-compute@developer.gserviceaccount.com` is currently assigned the `Service Usage Admin` role, but it has `1` unused service and `10` unused permissions.",
        "technical": ["Principal: 183967726178-compute@developer.gserviceaccount.com", "Remediation Type: DETACH_POLICY"],
    })
    f = r["built"]["fields"]
    assert "שירות אחד ו-10 הרשאות" in f["description"]
    assert "ברירת המחדל של גוגל" in f["recs"]
    assert "PROJECT_ID" in r["built"]["missing"] and "ROLE_ID" in r["built"]["missing"]   # nothing says the project / role id
    assert "<PROJECT_ID>" in f["recs"]


def test_gcp_group():
    r = _run("gcp-group", {
        "title": "GCP excessive access for group flowdevops",
        "description": "לקבוצת `flowdevops` מוקצה תפקיד `Storage Admin` הכולל שירות אחד ו-32 הרשאות שאינם בשימוש.",
        "technical": ["Cloud: GCP", "Principal: flowdevops", "Principal Type: GROUP", "Remediation Type: REPLACE_POLICY"],
    })
    d, f = r["data"], r["built"]["fields"]
    assert (d["group"], d["role"], d["services"], d["permissions"]) == ("flowdevops", "Storage Admin", 1, 32)
    assert f["title"] == "GCP excessive access for group flowdevops"
    assert "שירות אחד ו-32 הרשאות" in f["description"] and r["built"]["missing"] == []


def test_aws_unused_role_is_deleted():
    r = _run("aws-role", {
        "title": "AWS excessive access for role Dynatrace_monitoring_role",
        "description": "ה-role `Dynatrace_monitoring_role` אינו בשימוש. מחיקתו תאפשר עמידה בעקרון ה-least privilege.",
        "technical": ["Cloud: AWS", "Principal: Dynatrace_monitoring_role", "Principal Type: SERVICE_ACCOUNT", "Remediation Type: DELETE_PRINCIPAL"],
    })
    f = r["built"]["fields"]
    assert "`Dynatrace_monitoring_role` אינו בשימוש" in f["description"] and "למחוק" in f["description"]
    assert r["built"]["missing"] == []


def test_aws_policy_replace_with_only_permissions():
    r = _run("aws-role", {
        "title": "AWS excessive access for role ecr-secret-updater-govforms-preprod-eks-2",
        "description": "The role `ecr-secret-updater-govforms-preprod-eks-2` currently has the policy `ecr-secret-updater-govforms-preprod-eks-2` attached, but it has `4` unused permissions. This policy can therefore be **replaced**.",
        "technical": ["Cloud: AWS", "Principal: ecr-secret-updater-govforms-preprod-eks-2", "Remediation Type: REPLACE_POLICY"],
    })
    d, f = r["data"], r["built"]["fields"]
    assert (d["roleName"], d["policy"], d["services"], d["permissions"]) == \
        ("ecr-secret-updater-govforms-preprod-eks-2", "ecr-secret-updater-govforms-preprod-eks-2", None, 4)
    assert "4 הרשאות שאינן בשימוש" in f["description"] and "custom policy" in f["description"]
    assert r["built"]["missing"] == []          # no services is normal for AWS policies


def test_missing_data_leaves_visible_placeholders_and_reports_them():
    r = _run("gcp-sa", {"title": "", "description": "", "technical": "", "recs": ""})
    b = r["built"]
    assert "SERVICE_ACCOUNT_EMAIL" in b["missing"] and "ROLE" in b["missing"]
    assert "<SERVICE_ACCOUNT_EMAIL>" in b["fields"]["title"]
    assert "<UNUSED_SERVICES> שירותים ו-<UNUSED_PERMISSIONS> הרשאות" in b["fields"]["description"]


def test_unknown_variant_returns_null():
    assert _run("nope", {})["built"] is None


def test_gcp_user_replace_policy_with_display_name_and_project_from_wiz_gcloud():
    r = _run("gcp-user", {
        "title": "GCP excessive access for user user1@example.com",
        "description": ("The user `user1@example.com` is currently assigned the `Compute Instance Admin (v1)` role, but it has "
                        "`1` unused service and `373` unused permissions. This role can therefore be **replaced** by the custom role."),
        "technical": ["Cloud: GCP", "Principal: Test User One", "Principal Type: USER_ACCOUNT", "Remediation Type: REPLACE_POLICY"],
        "recs": ['gcloud projects remove-iam-policy-binding dgt-gcp-cgov-p-govextra --member="user:user1@example.com" --role="roles/compute.instanceAdmin.v1"'],
    })
    d, f = r["data"], r["built"]["fields"]
    assert (d["user"], d["displayName"], d["role"], d["services"], d["permissions"], d["project"]) == \
        ("user1@example.com", "Test User One", "Compute Instance Admin (v1)", 1, 373, "dgt-gcp-cgov-p-govextra")
    assert f["title"] == "GCP excessive access for user user1@example.com"
    assert "`user1@example.com` (Test User One)" in f["description"] and "שירות אחד ו-373 הרשאות" in f["description"]
    assert "לפי מדיניות הארגון" in f["recs"] and "gcloud" not in f["recs"]   # replace: no remove-binding command
    assert r["built"]["missing"] == []
    # round 4, Option A: the closing sentence sends the permissions to a group instead of a custom role
    assert GCP_USER_REPLACE_SENTENCE in f["description"]
    assert "custom role" not in f["description"]
    assert f["description"].startswith("למשתמש `user1@example.com` (Test User One) מוקצה ה-role `Compute Instance Admin (v1)`. role זה כולל ")
    assert f["description"].endswith("\n\n" + IAM_RECOMMENDER_PARAGRAPH)


GCP_USER_REPLACE_SENTENCE = ("אין להקצות הרשאות למשתמש: הרשאות ניתנות רק לקבוצה או ל-Service account. "
                             "מומלץ להסיר את ההרשאות מהמשתמש ולהקצות אותן לקבוצה (ראו המלצות).")
IAM_RECOMMENDER_PARAGRAPH = "ההמלצה מבוססת על ה-GCP IAM Recommender וכוללת הסרת הרשאות בהתאם להמלצות GCP."
CUSTOM_ROLE_SENTENCE = "מומלץ להחליף את ה-role ב-custom role המכיל רק את ההרשאות הנדרשות."
DETACH_SENTENCE = "ניתן להסיר את ה-role במלואו ללא פגיעה בפונקציונליות."
LEAST_PRIVILEGE_SENTENCE = "מומלץ לצמצם את ההרשאות לעקרון ה-Least Privilege."


def _user(remediation):
    technical = ["Principal Type: USER_ACCOUNT"] + ([f"Remediation Type: {remediation}"] if remediation else [])
    return _run("gcp-user", {
        "title": "GCP excessive access for user a@b.gov.il",
        "description": "The user `a@b.gov.il` is currently assigned the `Editor` role, but it has `2` unused services and `5` unused permissions.",
        "technical": technical, "recs": "",
    })["built"]["fields"]


def test_gcp_user_detach_policy_description_is_unchanged():
    d = _user("DETACH_POLICY")["description"]
    assert d.endswith(DETACH_SENTENCE + "\n\n" + IAM_RECOMMENDER_PARAGRAPH)
    assert GCP_USER_REPLACE_SENTENCE not in d and "custom role" not in d


def test_gcp_user_fallback_keeps_least_privilege_sentence():
    d = _user(None)["description"]
    assert d.endswith(LEAST_PRIVILEGE_SENTENCE + "\n\n" + IAM_RECOMMENDER_PARAGRAPH)
    assert GCP_USER_REPLACE_SENTENCE not in d and "custom role" not in d


def test_other_variants_keep_their_remediation_sentences():
    sa = {**GCP_SA_EN, "technical": ["Principal Type: SERVICE_ACCOUNT", "Remediation Type: REPLACE_POLICY"]}
    d = _run("gcp-sa", sa)["built"]["fields"]["description"]
    assert CUSTOM_ROLE_SENTENCE in d and GCP_USER_REPLACE_SENTENCE not in d
    d = _run("gcp-sa", {**sa, "technical": ["Principal Type: SERVICE_ACCOUNT", "Remediation Type: DETACH_POLICY"]})["built"]["fields"]["description"]
    assert DETACH_SENTENCE in d and GCP_USER_REPLACE_SENTENCE not in d
    grp = {"title": "GCP excessive access for group g", "description": "x",
           "technical": ["Principal: g", "Principal Type: GROUP", "Remediation Type: REPLACE_POLICY"]}
    d = _run("gcp-group", grp)["built"]["fields"]["description"]
    assert "מותאם אישית (custom role)" in d and GCP_USER_REPLACE_SENTENCE not in d
    aws = {"title": "AWS excessive access for role r", "description": "policy `P` role `r` 2 permissions",
           "technical": ["Cloud: AWS", "Principal: r", "Remediation Type: REPLACE_POLICY"]}
    d = _run("aws-role", aws)["built"]["fields"]["description"]
    assert "custom policy" in d and GCP_USER_REPLACE_SENTENCE not in d


def test_gcp_user_detach_policy_builds_gcloud_with_user_member():
    r = _run("gcp-user", {
        "title": "GCP excessive access for user test-user@example.com",
        "description": ("The user `test-user@example.com` is currently assigned the `Editor (Legacy)` role, but it has "
                        "`255` unused services and `8618` unused permissions that can be **fully removed**."),
        "technical": ["Principal: test-user test-user", "Principal Type: USER_ACCOUNT", "Remediation Type: DETACH_POLICY"],
        "recs": 'gcloud projects remove-iam-policy-binding dgt-gcp-ssrv-s-sec-lab --member="user:test-user@example.com" --role="roles/editor"',
    })
    f = r["built"]["fields"]
    assert 'gcloud projects remove-iam-policy-binding dgt-gcp-ssrv-s-sec-lab --member="user:test-user@example.com" --role="roles/editor"' in f["recs"]
    assert "255 שירותים ו-8618 הרשאות" in f["description"] and "ניתן להסיר" in f["description"]
    assert r["built"]["missing"] == []


NEW_RECS = [
    'יש לבחון האם ההרשאה הנ"ל נדרשת או שניתן לצמצם הרשאות ל role יותר מתאים.',
    "במידה ונדרשות הרשאות מועטות יש לשקול ליצור custom role המכיל את ההרשאות הנדרשות בלבד.",
    "מבדיקה ב GCP IAM Recommender ניתן להסיר את כל ההרשאות המצוינות בתיאור ומפורטות בממצא ב WIZ.",
]
OLD_RECS = ["(כפי שמפורט בממצא ב-Wiz) ולהחליף בו את ה-role הנוכחי", "בהתאם ל-GCP IAM Recommender",
            "יש לבחון מה משתמש ב-SA ומדוע הוא קיבל הרשאה כל כך גבוהה"]


@pytest.mark.parametrize("remediation", ["REPLACE_POLICY", "DETACH_POLICY"])
def test_service_account_recs_start_with_the_three_lines_and_user_recs_do_not_have_them(remediation):
    sa = _run("gcp-sa", {**GCP_SA_EN, "technical": ["Principal Type: SERVICE_ACCOUNT", f"Remediation Type: {remediation}"]})
    usr = _run("gcp-user", {
        "title": "GCP excessive access for user a@b.gov.il",
        "description": "The user `a@b.gov.il` is currently assigned the `Editor` role, but it has `2` unused services and `5` unused permissions.",
        "technical": [f"Remediation Type: {remediation}"], "recs": "",
    })
    sa_lines = sa["built"]["fields"]["recs"].split("\n")
    assert sa_lines[:3] == NEW_RECS
    for old in OLD_RECS:
        assert old not in sa["built"]["fields"]["recs"] and old not in usr["built"]["fields"]["recs"]
    # the user template drops the three generic role-review lines (user decision 2026-11-25)
    for line in NEW_RECS:
        assert line not in usr["built"]["fields"]["recs"]


GCP_USER_POLICY = ("לפי מדיניות הארגון לא ניתן להקצות הרשאות למשתמש בודד: הרשאות ניתנות רק לקבוצה או ל-service account. "
                   "יש להסיר את ההרשאות מהמשתמש ולהקצות אותן לקבוצה מתאימה, באופן זמני (Just-in-Time) ככל האפשר.")
GCP_USER_OLD_BULLET = "יש להעדיף מתן הרשאות באמצעות קבוצה ובאופן זמני (Just-in-Time) על פני הרשאות קבועות למשתמש"


@pytest.mark.parametrize("remediation", ["REPLACE_POLICY", "DETACH_POLICY"])
def test_gcp_user_policy_bullet_is_first_and_precedes_the_gcloud_command(remediation):
    usr = _run("gcp-user", {
        "title": "GCP excessive access for user a@b.gov.il",
        "description": "The user `a@b.gov.il` is currently assigned the `Editor` role, but it has `2` unused services and `5` unused permissions.",
        "technical": ["Principal: Some Person", "Principal Type: USER_ACCOUNT", f"Remediation Type: {remediation}"],
        "recs": 'gcloud projects remove-iam-policy-binding p1 --member="user:a@b.gov.il" --role="roles/editor"',
    })
    lines = usr["built"]["fields"]["recs"].split("\n")
    assert lines[0] == GCP_USER_POLICY                 # the policy bullet is the first line
    assert not any(line in lines for line in NEW_RECS)  # the three generic role-review lines are gone
    assert GCP_USER_OLD_BULLET not in usr["built"]["fields"]["recs"]
    if remediation == "DETACH_POLICY":
        assert len(lines) == 2 and lines[1].startswith("gcloud projects remove-iam-policy-binding p1 ")      # command after the bullet
    else:
        assert len(lines) == 1
    # a person's name (here the Wiz display name) never goes into the recommendations
    assert "Some Person" not in usr["built"]["fields"]["recs"]


def test_service_account_variant_has_no_user_policy_bullet():
    sa = _run("gcp-sa", {**GCP_SA_EN, "technical": ["Principal Type: SERVICE_ACCOUNT", "Remediation Type: DETACH_POLICY"]})
    assert "מדיניות הארגון" not in sa["built"]["fields"]["recs"]

"""Generates the five static screens from one set of components (design exploration only).
Run: python build.py   -> overview.html findings.html edit.html findings-alt.html findings-en.html
All styling lives in calm.css; this file only assembles markup + labels."""
import math, re
from pathlib import Path

OUT = Path(__file__).parent

# ---------- icons (24px grid, 1.5 stroke, round caps) ----------
P = {
 "overview": '<rect x="3.5" y="3.5" width="7" height="9" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="5" rx="1.5"/><rect x="13.5" y="11.5" width="7" height="9" rx="1.5"/><rect x="3.5" y="15.5" width="7" height="5" rx="1.5"/>',
 "report": '<path d="M14 3.5H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5z"/><path d="M14 3.5v5h5"/><path d="M9 13h6M9 16.5h4"/>',
 "products": '<path d="M20.5 7.5L12 3 3.5 7.5 12 12l8.5-4.5z"/><path d="M3.5 7.5v9L12 21l8.5-4.5v-9"/><path d="M12 12v9"/>',
 "gov": '<path d="M12 3l7.5 2.8v5.7c0 4.4-3 7.7-7.5 9-4.5-1.3-7.5-4.6-7.5-9V5.8z"/><path d="M9 12l2.2 2.2L15.5 10"/>',
 "library": '<path d="M5.5 4.5h9.5a3 3 0 0 1 3 3v12H8.5a3 3 0 0 1-3-3z"/><path d="M5.5 16.5a3 3 0 0 1 3-3H18"/>',
 "admin": '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
 "search": '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
 "bell": '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15z"/><path d="M10 21a2 2 0 0 0 4 0"/>',
 "check": '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
 "checkc": '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 12.3l2.5 2.5 4.5-5"/>',
 "chev-d": '<path d="M6 9.5l6 6 6-6"/>',
 "chev-s": '<path d="M14.5 6l-6 6 6 6"/>',
 "chev-e": '<path d="M9.5 6l6 6-6 6"/>',
 "chev-ud": '<path d="M8 9.5l4-4 4 4M8 14.5l4 4 4-4"/>',
 "more": '<circle cx="5.5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="18.5" cy="12" r="1.3" fill="currentColor"/>',
 "edit": '<path d="M4.5 19.5l.9-3.8L16.6 4.5a2 2 0 0 1 2.9 2.9L8.3 18.6z"/><path d="M14.5 6.6l2.9 2.9"/>',
 "x": '<path d="M6 6l12 12M18 6L6 18"/>',
 "sparkle": '<path d="M11 3.5l1.7 4.8 4.8 1.7-4.8 1.7L11 16.5 9.3 11.7 4.5 10l4.8-1.7z"/><path d="M18.5 15l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
 "download": '<path d="M12 4v11"/><path d="M7.5 11l4.5 4.5 4.5-4.5"/><path d="M5 20h14"/>',
 "upload": '<path d="M12 16V5"/><path d="M7.5 9L12 4.5 16.5 9"/><path d="M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3"/>',
 "ext": '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>',
 "filter": '<path d="M4 7h16M7 12h10M10 17h4"/>',
 "clock": '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
 "up": '<path d="M12 19V6M6.5 11.5L12 6l5.5 5.5"/>',
 "down": '<path d="M12 5v13M6.5 12.5L12 18l5.5-5.5"/>',
 "dash": '<path d="M6 12h12"/>',
 "panel": '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M9.5 4.5v15"/>',
 "alert": '<path d="M12 4.2l8.6 15H3.4z"/><path d="M12 10v4M12 17v.01"/>',
 "play": '<path d="M8 5.5l10 6.5-10 6.5z"/>',
 "plus": '<path d="M12 5v14M5 12h14"/>',
 "ban": '<circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/>',
 "file": '<path d="M14 3.5H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5z"/><path d="M14 3.5v5h5"/>',
 "shield": '<path d="M12 3l7.5 2.8v5.7c0 4.4-3 7.7-7.5 9-4.5-1.3-7.5-4.6-7.5-9V5.8z"/>',
}
def ic(name, cls="", flip=False):
    c = "i " + cls + (" flip" if flip else "")
    return f'<svg class="{c.strip()}" viewBox="0 0 24 24" aria-hidden="true">{P[name]}</svg>'

# ---------- data ----------
SEV_ORDER = ["critical", "high", "medium", "low", "info"]
SEV_COUNTS = {"critical": 6, "high": 23, "medium": 41, "low": 18, "info": 9}
CATS = [("CSPM", 38), ("EAPM", 24), ("VULN", 19), ("SECR", 8), ("HSPM", 6), ("KSPM", 2)]
FINDINGS = [
 ("EAPM-003","critical","EAPM","Service account with Owner role on project is not restricted","","owner0","P1"),
 ("SECR-001","critical","SECR","Private key found in repository file","","owner1","P1"),
 ("CSPM-014","high","CSPM","VPC firewall rules should restrict MULTIPLE accesses","","owner2","P2"),
 ("VULN-001","high","VULN","Internet-facing container with a named vulnerability: log4j-core 2.14.1 (CVE-2021-44228) reachable through a public load balancer","temp","owner3","P2"),
 ("CSPM-021","high","CSPM","Cloud Storage bucket allows public access to allUsers","","owner2","P2"),
 ("EAPM-011","medium","EAPM","User has excessive permissions: roles/editor on folder","ack","owner0","P3"),
 ("HSPM-004","medium","HSPM","SSH root login is enabled on host","","owner1","P3"),
 ("CSPM-033","medium","CSPM","Kubernetes namespace without Pod Security Standards enforcement in cluster gke-prod-1 and 11 other namespaces","excluded","owner3","P4"),
 ("VULN-007","low","VULN","Aggregated vulnerabilities: 31 low-severity packages on 6 hosts","","owner3","P4"),
 ("CSPM-045","low","CSPM","Default network exists in project","","owner2","P4"),
 ("EOLM-002","info","VULN","End-of-life operating system detected: Ubuntu 18.04","","owner1","P4"),
]
OWNERS = {"he": ["רוני לוי","איתי שמש","מיכל ברק","אורי דהן"], "en": ["Roni Levi","Itai Shemesh","Michal Barak","Uri Dahan"]}
INITIALS = {"he": ["רל","איש","מב","אד"], "en": ["RL","IS","MB","UD"]}

L = {
 "he": dict(
  lang="he", dir="rtl", brand="מחולל דוחות", brand_sub="CSPM",
  nav=["סקירה","דוח נוכחי","מוצרים","ממשל","ספרייה","ניהול"],
  profile=("דנה כהן","יועצת אבטחה"), search="חיפוש או פעולה…", saved="נשמר 12:16", export="ייצוא PDF",
  steps=[("פרטים","הושלם"),("ממצאים","97 ממצאים"),("סקירה","3 לבדיקה"),("ייצוא","טרם בוצע")],
  stepper_nav=("פרטים","סקירה"), steps_aria="שלבי הדוח",
  crumb_report="דוח נוכחי", crumb_client="חברת הדוגמה בע\"מ · v2.1", title_findings="ממצאים",
  sev={"critical":"קריטי","high":"גבוה","medium":"בינוני","low":"נמוך","info":"מידע"},
  cat={"CSPM":"תצורת ענן","EAPM":"הרשאות עודפות","VULN":"חולשות","SECR":"סודות חשופים","HSPM":"תצורת שרתים","KSPM":"תצורת Kubernetes"},
  state={"temp":"זמני","ack":"אושר","excluded":"מוחרג"},
  all="הכל", search_ph="חיפוש לפי כותרת, מזהה או משאב", more_filters="עוד מסננים",
  list_count="מציג 11 מתוך 97", sort="חומרה", select_all="בחירת הכל",
  selected="2 נבחרו", bulk=["החרגה","אישור","זמני","שיוך בעלים"], bulk_clear="ביטול",
  edit="עריכה", dismiss="החרגה", more_aria="פעולות נוספות", dismiss_aria="אפשרויות החרגה",
  meta=[("בעלים",),("עדיפות",),("סטטוס",),("זוהה לראשונה",)],
  prio_word="דחוף", status_val="ממתין לטיפול", first_seen="12/11/2026",
  tabs=["תיאור","השפעה","טכני","המלצות","תקנים","הוכחות","הערות","חריגה"],
  h_desc="תיאור", h_impact="השפעה", h_recs="המלצות", h_tech="פרטים טכניים",
  desc='לחשבון השירות <span class="code">sa-deploy@acme-prod.iam.gserviceaccount.com</span> מוקצה תפקיד Owner ברמת הפרויקט. הרשאה זו מאפשרת שליטה מלאה בכל המשאבים.',
  impact="פגיעה בחשבון השירות מאפשרת לתוקף להשתלט על הפרויקט כולו, למחוק משאבים ולגשת למידע רגיש.",
  recs=["להסיר את תפקיד Owner ולהגדיר תפקיד מותאם עם הרשאות מינימליות","להפעיל Workload Identity במקום מפתחות סטטיים","לבצע סקירת הרשאות רבעונית"],
  tech=[("Principal","sa-deploy@acme-prod.iam.gserviceaccount.com"),("Project","acme-prod"),("Role","roles/owner"),("Reference","Wiz portal")],
 ),
 "en": dict(
  lang="en", dir="ltr", brand="Report Builder", brand_sub="CSPM",
  nav=["Overview","Current report","Products","Governance","Library","Admin"],
  profile=("Dana Cohen","Security consultant"), search="Search or run a command…", saved="Saved 12:16", export="Export PDF",
  steps=[("Details","Done"),("Findings","97 findings"),("Review","3 to check"),("Export","Not exported")],
  stepper_nav=("Details","Review"), steps_aria="Report steps",
  crumb_report="Current report", crumb_client="Example Ltd. · v2.1", title_findings="Findings",
  sev={"critical":"Critical","high":"High","medium":"Medium","low":"Low","info":"Info"},
  cat={"CSPM":"Cloud config","EAPM":"Excessive permissions","VULN":"Vulnerabilities","SECR":"Exposed secrets","HSPM":"Host config","KSPM":"Kubernetes config"},
  state={"temp":"Temporary","ack":"Acknowledged","excluded":"Excluded"},
  all="All", search_ph="Search by title, ID or resource", more_filters="More filters",
  list_count="Showing 11 of 97", sort="Severity", select_all="Select all",
  selected="2 selected", bulk=["Exclude","Acknowledge","Temporary","Assign owner"], bulk_clear="Clear",
  edit="Edit", dismiss="Exclude", more_aria="More actions", dismiss_aria="Exclusion options",
  meta=[("Owner",),("Priority",),("Status",),("First seen",)],
  prio_word="Urgent", status_val="Awaiting fix", first_seen="12/11/2026",
  tabs=["Description","Impact","Technical","Remediation","Standards","Evidence","Notes","Exception"],
  h_desc="Description", h_impact="Impact", h_recs="Recommendations", h_tech="Technical details",
  desc='The service account <span class="code">sa-deploy@acme-prod.iam.gserviceaccount.com</span> is granted the Owner role at the project level. This permission gives full control over every resource.',
  impact="A compromised service account lets an attacker take over the entire project, delete resources and reach sensitive data.",
  recs=["Remove the Owner role and define a custom role with minimal permissions","Enable Workload Identity instead of static keys","Run a quarterly permissions review"],
  tech=[("Principal","sa-deploy@acme-prod.iam.gserviceaccount.com"),("Project","acme-prod"),("Role","roles/owner"),("Reference","Wiz portal")],
 ),
}

# ---------- shell ----------
def sidebar(t, active):
    items = [("overview", t["nav"][0], '<span class="nav-badge alert" title="2">2</span>'),
             ("report", t["nav"][1], '<span class="nav-badge">97</span>'),
             ("products", t["nav"][2], ""), ("gov", t["nav"][3], ""), ("library", t["nav"][4], "")]
    def item(k, label, badge, cur):
        return f'<a class="nav-item" href="#" {"aria-current=\"page\"" if cur else ""}>{ic(k)}<span>{label}</span>{badge}</a>'
    nav = "".join(item(k, l, b, k == active) for k, l, b in items)
    admin = item("admin", t["nav"][5], "", False)
    name, role = t["profile"]
    init = "דכ" if t["lang"] == "he" else "DC"
    return f'''<aside class="sidebar" aria-label="{t["nav"][0]}">
  <div class="brand"><div class="brand-mark">{ic("shield")}</div><div><div class="brand-name">{t["brand"]}</div><div class="brand-sub">{t["brand_sub"]}</div></div>
    <button class="collapse" aria-label="collapse">{ic("panel", "sm", True)}</button></div>
  <nav class="nav">{nav}</nav>
  <div class="sidebar-spacer"></div>
  <div class="nav-bottom nav">{admin}</div>
  <button class="profile" aria-haspopup="menu"><span class="avatar">{init}</span><span><div class="profile-name">{name}</div><div class="profile-role">{role}</div></span>{ic("chev-ud", "sm")}</button>
</aside>'''

def topbar(t, crumbs, title, primary):
    sep = ic("chev-e", "xs", True)
    cr = f' {sep} '.join(crumbs)
    return f'''<header class="topbar">
  <div><div class="crumbs">{cr}</div><h1 class="page-title">{title}</h1></div>
  <div class="topbar-end">
    <div class="search" role="search">{ic("search", "sm")}<span class="ph">{t["search"]}</span><kbd>Ctrl K</kbd></div>
    <span class="save-status">{ic("checkc", "sm")}{t["saved"]}</span>
    <button class="icon-btn" aria-label="notifications">{ic("bell")}<span class="dot">3</span></button>
    {primary}
  </div>
</header>'''

def stepper(t, cur=1):
    out = []
    for i, (lab, sub) in enumerate(t["steps"]):
        cls = "done" if i < cur else ("current" if i == cur else "")
        dot = ic("check", "xs") if i < cur else str(i + 1)
        out.append(f'<a class="step {cls}" href="#" {"aria-current=\"step\"" if i == cur else ""}><span class="step-dot">{dot}</span><span><div class="step-label">{lab}</div><div class="step-sub">{sub}</div></span></a>')
        if i < len(t["steps"]) - 1:
            out.append(f'<span class="step-join {"done" if i < cur else ""}"></span>')
    prev, nxt = t["stepper_nav"]
    return f'''<nav class="stepper" aria-label="{t["steps_aria"]}"><div class="steps">{"".join(out)}</div>
  <div class="stepper-nav"><button class="btn ghost sm">{ic("chev-s","xs",True)}{prev}</button><button class="btn secondary sm">{nxt}{ic("chev-e","xs",True)}</button></div></nav>'''

def page(t, body, theme="light", extra="", title="CSPM"):
    th = f' data-theme="{theme}"' if theme != "light" else ""
    return f'''<!doctype html>
<html lang="{t["lang"]}" dir="{t["dir"]}"{th}>
<head><meta charset="utf-8"><meta name="viewport" content="width=1600"><title>{title}</title>
<link rel="stylesheet" href="../../shared/fonts.css"><link rel="stylesheet" href="calm.css"></head>
<body>{body}{extra}</body></html>'''

# ---------- findings ----------
def row(t, f, idx, checked, active):
    fid, sev, cat, title, state, own, prio = f
    dim = state in ("temp", "ack", "excluded")
    dim = state in ("ack", "excluded")
    badge = ""
    if state == "temp": badge = f'<span class="badge temp">{ic("clock","xs")}{t["state"]["temp"]}</span>'
    if state == "ack": badge = f'<span class="badge ack">{ic("check","xs")}{t["state"]["ack"]}</span>'
    if state == "excluded": badge = f'<span class="badge excl">{ic("ban","xs")}{t["state"]["excluded"]}</span>'
    cls = f"row sev-{sev}" + (" active" if active else "") + (" dim" if dim else "")
    on = "on" if checked else ""
    o = OWNERS[t["lang"]][int(own[-1])]
    return f'''<div class="{cls}" role="option" {"aria-selected=\"true\"" if active else ""}><span class="cb {on}" role="checkbox" aria-checked="{"true" if checked else "false"}">{ic("check")}</span>
  <div class="row-main"><div class="row-title" title="{title}">{title}</div>
  <div class="row-meta"><span class="sev-label">{t["sev"][sev]}</span><span class="id">{fid}</span>{badge}<span class="sp"><span>{o}</span><span class="prio">{prio}</span></span></div></div></div>'''

def list_pane(t, selected=(2, 4)):
    sev_chips = f'<button class="fchip" aria-pressed="true">{t["all"]} <span class="n">97</span></button>' + "".join(
        f'<button class="fchip sev sev-{s}" aria-pressed="false">{t["sev"][s]} <span class="n">{SEV_COUNTS[s]}</span></button>' for s in SEV_ORDER)
    cat_chips = "".join(f'<button class="fchip" aria-pressed="false"><span class="mono">{c}</span> <span class="n">{n}</span></button>' for c, n in CATS)
    bulk = "".join(f'<button class="btn sm">{b}</button>' for b in t["bulk"])
    head = f'''<div class="list-head bulk"><span class="cb mixed">{ic("dash")}</span><span class="count">{t["selected"]}</span>
  <div class="bulk-actions">{bulk}</div><button class="btn sm plain">{t["bulk_clear"]}</button></div>''' if selected else f'''<div class="list-head"><span class="cb">{ic("check")}</span><span>{t["list_count"]}</span><span class="sort">{t["sort"]} {ic("chev-d","xs")}</span></div>'''
    rows = "".join(row(t, f, i, i in selected, i == 0) for i, f in enumerate(FINDINGS))
    return f'''<section class="list-pane" aria-label="{t["title_findings"]}">
  <div class="filters">
    <div class="filter-row"><div class="field-search">{ic("search","sm")}<span class="ph">{t["search_ph"]}</span></div><button class="btn secondary">{ic("filter","sm")}{t["more_filters"]}</button></div>
    <div class="filter-row wrap">{sev_chips}</div>
    <div class="filter-row wrap">{cat_chips}</div>
  </div>
  {head}
  <div class="rows" role="listbox">{rows}</div>
</section>'''

def detail_pane(t):
    lang = t["lang"]
    f = FINDINGS[0]
    tabs = ""
    counts = {5: "1", 6: "2"}
    for i, lab in enumerate(t["tabs"]):
        n = f'<span class="n">{counts[i]}</span>' if i in counts else ""
        tabs += f'<button class="tab" role="tab" aria-selected="{"true" if i == 0 else "false"}">{lab}{n}</button>'
    recs = "".join(f'<li class="check-item"><span class="cb">{ic("check")}</span><span>{r}</span></li>' for r in t["recs"])
    kv = ""
    for k, v in t["tech"]:
        if k == "Reference":
            val = f'<a class="link" href="#">{v}{ic("ext","xs")}</a>'
        else:
            val = f'<span class="code">{v}</span>'
        kv += f'<dt>{k}</dt><dd>{val}</dd>'
    return f'''<section class="detail-pane" aria-label="detail"><article class="detail sev-critical">
  <div class="detail-top"><span class="sev-chip">{t["sev"]["critical"]}</span><span class="id">EAPM-003</span><span class="cat">{t["cat"]["EAPM"]}</span>
    <div class="detail-actions">
      <button class="btn secondary">{ic("edit","sm")}{t["edit"]}</button>
      <span class="split"><button class="btn secondary">{t["dismiss"]}</button><button class="btn secondary caret" aria-label="{t["dismiss_aria"]}" aria-haspopup="menu">{ic("chev-d","sm")}</button></span>
      <button class="icon-btn" aria-label="{t["more_aria"]}" aria-haspopup="menu">{ic("more")}</button>
    </div></div>
  <h2 class="detail-title">{f[3]}</h2>
  <div class="meta-strip">
    <div class="meta-item"><div class="k">{t["meta"][0][0]}</div><div class="v"><span class="avatar sm">{INITIALS[lang][0]}</span>{OWNERS[lang][0]}</div></div>
    <div class="meta-item"><div class="k">{t["meta"][1][0]}</div><div class="v"><span class="id">P1</span>{t["prio_word"]}</div></div>
    <div class="meta-item"><div class="k">{t["meta"][2][0]}</div><div class="v"><span class="badge warning">{t["status_val"]}</span></div></div>
    <div class="meta-item"><div class="k">{t["meta"][3][0]}</div><div class="v num">{t["first_seen"]}</div></div>
  </div>
  <div class="tabs" role="tablist">{tabs}</div>
  <div class="prose-block"><h3>{t["h_desc"]}</h3><p class="prose">{t["desc"]}</p></div>
  <div class="prose-block"><h3>{t["h_impact"]}</h3><p class="prose">{t["impact"]}</p></div>
  <div class="prose-block"><h3>{t["h_recs"]}</h3><ul class="checklist">{recs}</ul></div>
  <div class="prose-block"><h3>{t["h_tech"]}</h3><dl class="kv">{kv}</dl></div>
</article></section>'''

def findings_body(t):
    primary = f'<button class="btn primary">{ic("download","sm")}{t["export"]}</button>'
    top = topbar(t, [f'<a href="#">{t["crumb_report"]}</a>', t["crumb_client"]], t["title_findings"], primary)
    return f'''<div class="app">{sidebar(t, "report")}<div class="main">{top}{stepper(t, 1)}
<div class="master-detail">{list_pane(t)}{detail_pane(t)}</div></div></div>'''

# ---------- edit slide-over ----------
def sheet_he():
    def sel(label, val, extra=""):
        return f'<div class="field"><label>{label}</label><div class="control"><span class="val">{val}</span>{ic("chev-d","sm")}</div></div>'
    def ai(label):
        return f'<button class="btn sm ai ghost">{ic("sparkle","sm")}שפר ניסוח בעזרת AI</button>'
    return f'''<div class="scrim"></div>
<aside class="sheet" role="dialog" aria-modal="true" aria-labelledby="sh-t">
  <div class="sheet-head"><div><h2 id="sh-t">עריכת ממצא</h2><div class="sub"><span class="id">EAPM-003</span> · שינויים שלא נשמרו</div></div><button class="icon-btn" aria-label="סגירה">{ic("x")}</button></div>
  <div class="sheet-body">
    <div class="field"><label>תבנית</label><div class="control"><span class="ph">בחירת תבנית ממצא…</span>{ic("search","sm")}</div><div class="hint">ממלאת כותרת, תיאור והמלצות. אפשר לערוך הכול אחר כך.</div></div>
    <div class="field"><label>כותרת</label><div class="control focus" dir="ltr"><span class="val" style="text-align:start">Service account with Owner role on project is not restricted</span></div></div>
    <div class="grid-4">{sel("חומרה", '<span class="sev-label sev-critical">קריטי</span>')}{sel("קטגוריה","הרשאות עודפות")}{sel("עדיפות","P1 · דחוף")}{sel("בעלים","רוני לוי")}</div>
    <div class="field"><div class="label-row"><label>תיאור</label>{ai("")}</div><div class="control area r3">לחשבון השירות <span class="code">sa-deploy@acme-prod.iam.gserviceaccount.com</span> מוקצה תפקיד Owner ברמת הפרויקט. הרשאה זו מאפשרת שליטה מלאה בכל המשאבים.</div></div>
    <div class="field"><div class="label-row"><label>השפעה</label>{ai("")}</div><div class="control area r2">פגיעה בחשבון השירות מאפשרת לתוקף להשתלט על הפרויקט כולו, למחוק משאבים ולגשת למידע רגיש.</div></div>
    <div class="field"><div class="label-row"><label>המלצות</label>{ai("")}</div><div class="control area r3">להסיר את תפקיד Owner ולהגדיר תפקיד מותאם עם הרשאות מינימליות<br>להפעיל Workload Identity במקום מפתחות סטטיים<br>לבצע סקירת הרשאות רבעונית</div><div class="hint">כל שורה היא המלצה נפרדת ברשימת הסימון.</div></div>
    <div class="field"><label>פרטים טכניים</label><div class="kv-edit">
      <div class="r"><div class="control"><span class="val">Principal</span></div><div class="control"><span class="val">sa-deploy@acme-prod.iam.gserviceaccount.com</span></div></div>
      <div class="r"><div class="control"><span class="val">Project</span></div><div class="control"><span class="val">acme-prod</span></div></div>
      <div class="r"><div class="control"><span class="val">Role</span></div><div class="control"><span class="val">roles/owner</span></div></div>
      <div><button class="btn sm ghost" style="padding-inline:var(--space-2)">{ic("plus","sm")}הוספת שדה</button></div></div></div>
    <div class="field"><label>הוכחות</label><div class="dropzone">{ic("upload")}<div><div class="t">גררו קבצים לכאן או <a class="link" href="#">בחרו מהמחשב</a></div><div class="hint">PNG, JPG או PDF · עד 5MB לקובץ</div></div></div></div>
    <div class="exception"><div class="head"><span class="cb on" role="checkbox" aria-checked="true" style="margin-block-start:3px">{ic("check")}</span><div><div class="t">חריגה זמנית</div><div class="hint">הממצא יישאר בדוח עם תג &quot;זמני&quot; ולא יחושב בציון הסיכון עד תאריך התפוגה.</div></div></div>
      <div class="grid-2" style="grid-template-columns:1fr 170px"><div class="field"><label>סיבה</label><div class="control"><span class="val">נדרש לפריסה חד-פעמית עד סוף הרבעון</span></div></div><div class="field"><label>תוקף עד</label><div class="control"><span class="val num">31/12/2026</span>{ic("clock","sm")}</div></div></div></div>
  </div>
  <div class="sheet-foot"><button class="btn primary">שמירה</button><button class="btn secondary">ביטול</button><span class="hint-keys"><span class="ltr"><kbd>Ctrl</kbd> + <kbd>Enter</kbd></span> לשמירה</span></div>
</aside>'''

# ---------- overview ----------
def donut():
    r, cx, cy, sw = 62, 74, 74, 18
    C = 2 * math.pi * r
    tot = sum(SEV_COUNTS.values())
    gap = 2.5
    off = 0
    segs = ""
    for s in SEV_ORDER:
        ln = SEV_COUNTS[s] / tot * C
        segs += f'<circle class="sev-{s}" cx="{cx}" cy="{cy}" r="{r}" fill="none" stroke="var(--s-solid)" stroke-width="{sw}" stroke-dasharray="{ln-gap:.2f} {C-ln+gap:.2f}" stroke-dashoffset="{-off:.2f}" transform="rotate(-90 {cx} {cy})"/>'
        off += ln
    return f'<div class="donut"><svg viewBox="0 0 148 148" width="148" height="148" role="img" aria-label="התפלגות חומרה">{segs}</svg><div class="c"><b>{tot}</b><span>ממצאים</span></div></div>', tot

def trend():
    data = [("1.0", 63), ("1.1", 58), ("2.0", 53), ("2.1", 47)]
    W, H = 380, 170
    x0, x1, ytop, ybot = 40, 352, 30, 128
    lo, hi = 40, 70
    xs = [x0 + (x1 - x0) * i / 3 for i in range(4)]
    y = lambda v: ybot - (v - lo) / (hi - lo) * (ybot - ytop)
    grid = "".join(f'<line class="grid" x1="{x0-12}" x2="{x1+12}" y1="{y(v):.1f}" y2="{y(v):.1f}"/><text x="{x0-18}" y="{y(v)+4:.1f}" text-anchor="end">{v}</text>' for v in (40, 55, 70))
    pts = " ".join(f"{x:.1f},{y(v):.1f}" for x, (_, v) in zip(xs, data))
    dots = ""
    for i, (x, (lab, v)) in enumerate(zip(xs, data)):
        last = i == 3
        dots += f'<circle class="pt {"last" if last else ""}" cx="{x:.1f}" cy="{y(v):.1f}" r="{5.5 if last else 4.5}"/><text class="val" x="{x:.1f}" y="{y(v)-12:.1f}" text-anchor="middle">{v}</text><text x="{x:.1f}" y="{ybot+30}" text-anchor="middle">v{lab}</text>'
    return f'<svg class="chart" viewBox="0 0 {W} {H}" role="img" aria-label="מגמת ציון סיכון">{grid}<polyline class="line" points="{pts}"/>{dots}</svg>'

def overview():
    t = L["he"]
    dn, tot = donut()
    legend = "".join(f'<li class="sev-{s}"><span>{t["sev"][s]}</span><span class="n">{SEV_COUNTS[s]}</span><span class="p">{round(SEV_COUNTS[s]/tot*100)}%</span></li>' for s in SEV_ORDER)
    mx = CATS[0][1]
    cats = "".join(f'<div class="bar-row"><span class="lbl">{t["cat"][c]}</span><div class="bar-track"><div class="bar-fill" style="inline-size:{n/mx*100:.0f}%"></div></div><span class="n">{n}</span></div>' for c, n in CATS)
    def delta(v, label):
        if v == 0: return f'<span class="delta flat">{ic("dash","xs")}ללא שינוי</span>'
        good = v < 0
        return f'<span class="delta {"good" if good else "bad"}">{ic("down" if good else "up","xs")}{abs(v)}</span><span class="delta-sub">{label}</span>'
    kp = [("critical", 6, -2), ("high", 23, 3), ("medium", 41, -5), ("low", 18, 0)]
    kpis = f'''<div class="kpi risk"><div class="k">ציון סיכון · payments-platform</div><div class="big">47<small class="ltr">/100</small></div>
      <div class="row2"><span class="tier t3">גבוה</span><span class="delta good">{ic("down","xs")}6</span><span class="delta-sub">מהסריקה הקודמת (53)</span></div></div>'''
    for s, n, d in kp:
        kpis += f'<div class="kpi sev-{s}"><div class="k"><span class="sev-label" style="color:var(--text-muted)">{t["sev"][s]}</span></div><div class="big">{n}</div><div class="row2">{delta(d,"מהסריקה הקודמת")}</div></div>'
    prods = [
     ("internal-tools","dev","לא נסרק","neutral","clock","—","71","t4","קריטי","סריקה ראשונה"),
     ("payments-platform","prod","באיחור","danger","alert","28/11/2026","47","t3","גבוה","סרוק עכשיו"),
     ("customer-portal","prod","עד חודש","warning","clock","14/11/2026","22","t2","בינוני","סרוק"),
     ("data-lake","preprod","תקין","success","checkc","02/11/2026","9","t1","נמוך","סרוק"),
    ]
    trs = ""
    meta = {"internal-tools": ("1.0","איתי שמש"), "payments-platform": ("2.1","דנה כהן"), "customer-portal": ("1.4","רוני לוי"), "data-lake": ("3.0","מיכל ברק")}
    for n, env, st, cls, icn, last, risk, tr, tl, act in prods:
        ver, own = meta[n]
        btn = f'<button class="btn sm secondary">{ic("play","xs")}{act}</button>'
        trs += f'<tr><td><div class="prod"><a href="#">{n}</a><span class="m"><span class="env">{env}</span>· v{ver} · {own}</span></div></td><td><span class="badge {cls}">{ic(icn,"xs")}{st}</span></td><td class="date">{last}</td><td><span class="tier {tr}"><span class="num">{risk}</span> · {tl}</span></td><td>{btn}</td></tr>'
    acts = [("לפני 12 דק'", 'יובאו 38 ממצאים מ-Wiz <span class="code">acme-prod</span>'), ("לפני 40 דק'", 'דנה כהן עדכנה את <span class="id">EAPM-003</span> לעדיפות P1'),
            ("לפני שעה", "גרסה 2.0 של payments-platform פורסמה"), ("אתמול", "סריקה של customer-portal הסתיימה (3 חריגים מוחרגים)")]
    act = "".join(f'<li class="act"><span class="t">{a}</span><span class="x">{b}</span></li>' for a, b in acts)
    primary = f'<button class="btn primary">{ic("plus","sm")}דוח חדש</button>'
    top = topbar(t, ['<a href="#">סביבת עבודה</a>', "חברת הדוגמה בע\"מ"], "סקירה", primary)
    body = f'''<div class="app">{sidebar(t, "overview")}<div class="main">{top}
<main class="page">
  <section class="card kpis" aria-label="KPI">{kpis}</section>
  <section class="card triple">
    <div class="sect"><h2>התפלגות לפי חומרה</h2><div class="sub">כל הממצאים בדוח הנוכחי</div><div class="donut-wrap">{dn}<ul class="legend">{legend}</ul></div></div>
    <div class="sect"><h2>ממצאים לפי קטגוריה</h2><div class="sub">מספר ממצאים בכל קטגוריה</div><div class="bars">{cats}</div></div>
    <div class="sect"><h2>מגמת סיכון לפי גרסה</h2><div class="sub">ירידה של 16 נקודות מגרסה 1.0</div>{trend()}</div>
  </section>
  <div class="two">
    <section class="card"><div class="card-head"><h2>סריקות לביצוע</h2><span class="sub">2 דורשות טיפול</span><a class="link" href="#">כל המוצרים</a></div>
      <table class="tbl"><thead><tr><th>מוצר</th><th>סטטוס סריקה</th><th>סריקה אחרונה</th><th>סיכון</th><th><span class="sr-only">פעולה</span></th></tr></thead><tbody>{trs}</tbody></table></section>
    <section class="card"><div class="card-head"><h2>פעילות אחרונה</h2></div><ul class="activity">{act}</ul></section>
  </div>
</main></div></div>'''
    return page(t, body, title="סקירה")

def main():
    he, en = L["he"], L["en"]
    (OUT / "overview.html").write_text(overview(), encoding="utf-8")
    (OUT / "findings.html").write_text(page(he, findings_body(he), title="ממצאים"), encoding="utf-8")
    (OUT / "findings-alt.html").write_text(page(he, findings_body(he), theme="dark", title="ממצאים (כהה)"), encoding="utf-8")
    (OUT / "findings-en.html").write_text(page(en, findings_body(en), title="Findings"), encoding="utf-8")
    (OUT / "edit.html").write_text(page(he, findings_body(he), extra=sheet_he(), title="עריכת ממצא"), encoding="utf-8")
    print("built")

main()

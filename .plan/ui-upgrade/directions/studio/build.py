"""Generates the static Report Studio screens (HTML + inline sprite) from one place.
Output files are plain static HTML; build.py only exists so the shell is not copy-pasted 6 times.
Run: python build.py
"""
from pathlib import Path

OUT = Path(__file__).parent

# ---------------------------------------------------------------- icons (Lucide-style, 1.5px stroke, round caps)
ICONS = {
    "layout": '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>',
    "file": '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M16 13H8"/><path d="M16 17H8"/><path d="M10 9H8"/>',
    "box": '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><path d="M3.3 7 12 12l8.7-5"/><path d="M12 22V12"/>',
    "shield": '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
    "book": '<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
    "sliders": '<path d="M21 4h-7"/><path d="M10 4H3"/><path d="M21 12h-9"/><path d="M8 12H3"/><path d="M21 20h-5"/><path d="M12 20H3"/><path d="M14 2v4"/><path d="M8 10v4"/><path d="M16 18v4"/>',
    "search": '<circle cx="11" cy="11" r="7.5"/><path d="m21 21-4.3-4.3"/>',
    "bell": '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
    "check": '<path d="M20 6 9 17l-5-5"/>',
    "alert": '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    "chev-down": '<path d="m6 9 6 6 6-6"/>',
    "chev-r": '<path d="m9 18 6-6-6-6"/>',
    "chev-ud": '<path d="m7 15 5 5 5-5"/><path d="m7 9 5-5 5 5"/>',
    "x": '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    "plus": '<path d="M5 12h14"/><path d="M12 5v14"/>',
    "pencil": '<path d="M21.2 6.8a1 1 0 0 0-4-4L3.8 16.2a2 2 0 0 0-.5.8l-1.3 4.4a.5.5 0 0 0 .6.6l4.4-1.3a2 2 0 0 0 .8-.5z"/><path d="m15 5 4 4"/>',
    "more": '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
    "download": '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
    "upload": '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
    "archive": '<rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/>',
    "code": '<path d="m16 18 6-6-6-6"/><path d="m8 6-6 6 6 6"/>',
    "table": '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/><path d="M9 3v18"/>',
    "list": '<path d="M8 6h13"/><path d="M8 12h13"/><path d="M8 18h13"/><path d="M3 6h.01"/><path d="M3 12h.01"/><path d="M3 18h.01"/>',
    "sparkles": '<path d="M9.9 15.5A2 2 0 0 0 8.5 14.1l-6.1-1.6a.5.5 0 0 1 0-1L8.5 9.9A2 2 0 0 0 9.9 8.5l1.6-6.1a.5.5 0 0 1 1 0l1.6 6.1a2 2 0 0 0 1.4 1.4l6.1 1.6a.5.5 0 0 1 0 1l-6.1 1.6a2 2 0 0 0-1.4 1.4l-1.6 6.1a.5.5 0 0 1-1 0z"/><path d="M20 3v4"/><path d="M22 5h-4"/>',
    "ban": '<circle cx="12" cy="12" r="9"/><path d="m5.7 5.7 12.6 12.6"/>',
    "circle-check": '<circle cx="12" cy="12" r="9"/><path d="m9 12 2 2 4-4"/>',
    "hourglass": '<path d="M5 22h14"/><path d="M5 2h14"/><path d="M17 22v-4.2a2 2 0 0 0-.6-1.4L12 12l-4.4 4.4a2 2 0 0 0-.6 1.4V22"/><path d="M7 2v4.2a2 2 0 0 0 .6 1.4L12 12l4.4-4.4A2 2 0 0 0 17 6.2V2"/>',
    "ext": '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
    "panel": '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M15 3v18"/>',
    "trend-down": '<path d="M16 17h6v-6"/><path d="m22 17-8.5-8.5-5 5L2 7"/>',
    "trend-up": '<path d="M16 7h6v6"/><path d="m22 7-8.5 8.5-5-5L2 17"/>',
    "minus": '<path d="M5 12h14"/>',
    "scan": '<path d="M3 7V5a2 2 0 0 1 2-2h2"/><path d="M17 3h2a2 2 0 0 1 2 2v2"/><path d="M21 17v2a2 2 0 0 1-2 2h-2"/><path d="M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/>',
    "lock": '<rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
    "activity": '<path d="M22 12h-2.5a2 2 0 0 0-1.9 1.5l-2.4 8.4a.25.25 0 0 1-.5 0L9.2 2.2a.25.25 0 0 0-.5 0l-2.3 8.4A2 2 0 0 1 4.5 12H2"/>',
    "star": '<path d="M11.5 2.3a.53.53 0 0 1 .95 0l2.3 4.7a2.1 2.1 0 0 0 1.6 1.2l5.2.8a.53.53 0 0 1 .3.9l-3.7 3.6a2.1 2.1 0 0 0-.6 1.9l.9 5.1a.53.53 0 0 1-.8.6l-4.6-2.4a2.1 2.1 0 0 0-2 0L6.4 21a.53.53 0 0 1-.8-.6l.9-5.1a2.1 2.1 0 0 0-.6-1.9L2.2 9.8a.53.53 0 0 1 .3-.9l5.2-.8a2.1 2.1 0 0 0 1.6-1.2z"/>',
    "info": '<circle cx="12" cy="12" r="9"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
    "globe": '<circle cx="12" cy="12" r="9"/><path d="M12 3a14 14 0 0 0 0 18 14 14 0 0 0 0-18"/><path d="M3 12h18"/>',
    "calendar": '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/>',
    "copy": '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2"/>',
    "logo": '<rect x="4" y="3" width="16" height="18" rx="2.5"/><path d="M8 17v-4"/><path d="M12 17V8"/><path d="M16 17v-6"/>',
}


def sprite():
    body = "".join(f'<symbol id="i-{k}" viewBox="0 0 24 24">{v}</symbol>' for k, v in ICONS.items())
    return f'<svg width="0" height="0" style="position:absolute" aria-hidden="true">{body}</svg>'


def ic(name, cls=""):
    c = f"ic {cls}".strip()
    return f'<svg class="{c}" aria-hidden="true"><use href="#i-{name}"/></svg>'


# ---------------------------------------------------------------- language helper
class Lang:
    def __init__(self, he=True):
        self.he = he
        self.code = "he" if he else "en"
        self.dir = "rtl" if he else "ltr"

    def t(self, he, en):
        return he if self.he else en

    def pair(self, d):
        return d[0] if self.he else d[1]


# ---------------------------------------------------------------- data (from shared/data.js, plus English renderings)
OWN = {"רוני לוי": ("רוני לוי", "Roni Levi"), "איתי שמש": ("איתי שמש", "Itai Shemesh"), "מיכל ברק": ("מיכל ברק", "Michal Barak"),
       "אורי דהן": ("אורי דהן", "Ori Dahan"), "דנה כהן": ("דנה כהן", "Dana Cohen")}
INI = {"רוני לוי": ("רל", "RL"), "איתי שמש": ("איש", "IS"), "מיכל ברק": ("מב", "MB"), "אורי דהן": ("אד", "OD"), "דנה כהן": ("דכ", "DC")}
CATS = {"CSPM": ("תצורת ענן", "Cloud configuration"), "EAPM": ("הרשאות עודפות", "Excessive permissions"), "VULN": ("חולשות", "Vulnerabilities"),
        "SECR": ("סודות חשופים", "Exposed secrets"), "HSPM": ("תצורת שרתים", "Host configuration"), "KSPM": ("תצורת Kubernetes", "Kubernetes configuration")}
CAT_N = {"CSPM": 38, "EAPM": 24, "VULN": 19, "SECR": 8, "HSPM": 6, "KSPM": 2}
SEV_N = {"critical": 6, "high": 23, "medium": 41, "low": 18, "info": 9}
SEV_L = {"critical": ("קריטי", "Critical"), "high": ("גבוה", "High"), "medium": ("בינוני", "Medium"), "low": ("נמוך", "Low"), "info": ("מידע", "Info")}
F = [
    ("EAPM-003", "critical", "EAPM", "Service account with Owner role on project is not restricted", "", "רוני לוי", "P1"),
    ("SECR-001", "critical", "SECR", "Private key found in repository file", "", "איתי שמש", "P1"),
    ("CSPM-014", "high", "CSPM", "VPC firewall rules should restrict MULTIPLE accesses", "", "מיכל ברק", "P2"),
    ("VULN-001", "high", "VULN", "Internet-facing container with a named vulnerability: log4j-core 2.14.1", "temp", "אורי דהן", "P2"),
    ("CSPM-021", "high", "CSPM", "Cloud Storage bucket allows public access to allUsers", "", "מיכל ברק", "P2"),
    ("EAPM-011", "medium", "EAPM", "User has excessive permissions: roles/editor on folder", "ack", "רוני לוי", "P3"),
    ("HSPM-004", "medium", "HSPM", "SSH root login is enabled on host", "", "איתי שמש", "P3"),
    ("CSPM-033", "medium", "CSPM", "Kubernetes namespace without Pod Security Standards enforcement", "excluded", "אורי דהן", "P4"),
    ("VULN-007", "low", "VULN", "Aggregated vulnerabilities: 31 low-severity packages on 6 hosts", "", "אורי דהן", "P4"),
    ("CSPM-045", "low", "CSPM", "Default network exists in project", "", "מיכל ברק", "P4"),
    ("EOLM-002", "info", "VULN", "End-of-life operating system detected: Ubuntu 18.04", "", "איתי שמש", "P4"),
]
CLIENT = ("חברת הדוגמה בע״מ", "Example Company Ltd.")
PRODUCT = "payments-platform"
CHECKED = {"CSPM-014", "CSPM-021"}
SELECTED = "EAPM-003"

HEAD = '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'


def avatar(name, L, sm=False):
    return f'<span class="avatar{" avatar-sm" if sm else ""}" title="{L.pair(OWN[name])}">{L.pair(INI[name])}</span>'


def sev_chip(sev, L, sm=False):
    return f'<span class="sev" data-sev="{sev}">{L.pair(SEV_L[sev])}</span>'


def state_badge(state, L):
    if state == "temp":
        return f'<span class="badge badge-warning">{ic("hourglass")}{L.t("זמני", "Temporary")}</span>'
    if state == "ack":
        return f'<span class="badge badge-info">{ic("circle-check")}{L.t("אושר", "Acknowledged")}</span>'
    if state == "excluded":
        return f'<span class="badge badge-neutral">{ic("ban")}{L.t("מוחרג", "Excluded")}</span>'
    return ""


# ---------------------------------------------------------------- shell
def sidebar(L, active):
    items = [
        ("overview", "layout", L.t("סקירה", "Overview"), "", '<span class="nav-badge is-alert" title="2">2</span>'),
        ("report", "file", L.t("דוח נוכחי", "Current report"), PRODUCT, '<span class="nav-badge">97</span>'),
        ("products", "box", L.t("מוצרים", "Products"), "", ""),
        ("gov", "shield", L.t("ממשל", "Governance"), "", ""),
        ("library", "book", L.t("ספרייה", "Library"), "", ""),
    ]
    li = ""
    for key, icon, label, cap, badge in items:
        cls = " is-active" if key == active else ""
        cur = ' aria-current="page"' if key == active else ""
        capx = f'<span class="nav-cap">{cap}</span>' if cap else ""
        li += f'<li><a class="nav-item{cls}" href="#"{cur}>{ic(icon, "ic-lg")}<span class="nav-text"><span>{label}</span>{capx}</span>{badge}</a></li>'
    admin = f'<a class="nav-item" href="#">{ic("sliders", "ic-lg")}<span class="nav-text"><span>{L.t("ניהול", "Admin")}</span></span></a>'
    return f'''<aside class="sidebar" aria-label="{L.t("ניווט ראשי", "Main navigation")}">
  <div class="brand">{ic("logo", "brand-mark")}<div><div class="brand-name">CSPM Studio</div><div class="brand-sub">{L.t("בונה הדוחות", "Report Builder")}</div></div>
    <button class="sb-collapse" aria-label="{L.t("כיווץ תפריט", "Collapse sidebar")}">{ic("panel")}</button></div>
  <ul class="nav">{li}</ul>
  <div class="sb-spacer"></div>
  <ul class="nav"><li>{admin}</li></ul>
  <a class="profile" href="#" title="{L.t("ערכת נושא, שפה, מודל AI, קיצורי מקלדת", "Theme, language, AI model, shortcuts")}"><span class="avatar">{L.pair(INI["דנה כהן"])}</span>
    <span class="grow"><div class="profile-name">{L.pair(OWN["דנה כהן"])}</div><div class="profile-role">{L.t("יועצת אבטחה · עורכת", "Security consultant · Editor")}</div></span>{ic("chev-ud", "ic-sm")}</a>
</aside>'''


def topbar(L, crumbs, title, action):
    cr = f'<span aria-hidden="true">{ic("chev-r", "ic-dir")}</span>'.join(f"<span>{c}</span>" for c in crumbs)
    act_icon, act_label = action
    return f'''<header class="topbar">
  <div class="tb-title"><nav class="crumbs" aria-label="breadcrumb">{cr}</nav><div class="page-title">{title}</div></div>
  <div class="tb-search"><label class="field">{ic("search")}<input type="search" placeholder="{L.t("חיפוש או פקודה…", "Search or run a command…")}"><span class="kbd">Ctrl K</span></label></div>
  <div class="tb-end">
    <span class="save-status">{ic("check")}{L.t("נשמר 12:16", "Saved 12:16")}</span>
    <button class="icon-btn" aria-label="{L.t("התראות", "Notifications")}">{ic("bell", "ic-lg")}<span class="dot">3</span></button>
    <button class="btn btn-primary">{ic(act_icon)}{act_label}</button>
  </div>
</header>'''


def stepper(L, current, ready=2):
    S = {
        "details": (L.t("פרטים", "Details"), "done", L.t("הושלם · 9 שדות", "Complete · 9 fields")),
        "findings": (L.t("ממצאים", "Findings"), "done", L.t("97 ממצאים · 3 הוחרגו", "97 findings · 3 excluded")),
        "review": (L.t("סקירה", "Review"), "attn", L.t("2 שדות חסרים", "2 missing fields")),
        "export": (L.t("ייצוא", "Export"), "pending", L.t("ממתין לסקירה", "Waiting for review")),
    }
    order = ["details", "findings", "review", "export"]
    lis = ""
    for i, k in enumerate(order, 1):
        label, state, sub = S[k]
        if k == current:
            state = "current"
            if k == "findings":
                sub = L.t("97 ממצאים · 3 הוחרגו", "97 findings · 3 excluded")
            if k == "export":
                sub = L.t("מוכן, עם 3 אזהרות", "Ready, with 3 warnings")
        if state == "done":
            num, st_icon = ic("check"), ic("circle-check")
        elif state == "attn":
            num, st_icon = ic("alert"), ic("alert")
        elif state == "current":
            num, st_icon = str(i), ic("pencil") if k != "export" else ic("download")
            st_icon = ""
        else:
            num, st_icon = str(i), ic("lock")
        cls = {"done": "is-done", "current": "is-current", "attn": "is-attn", "pending": ""}[state]
        cur = ' aria-current="step"' if state == "current" else ""
        lis += f'''<li style="display:contents"><a class="step {cls}" href="#"{cur}><span class="step-num">{num}</span>
          <span><div class="step-label">{label}</div><div class="step-state">{st_icon}{sub}</div></span></a></li>'''
    return f'''<section class="stepper-hd" aria-label="{L.t("שלבי הדוח", "Report steps")}">
  <ol class="steps">{lis}</ol>
  <div class="ready"><div class="ready-n num">{ready}<small>/4</small></div>
    <div class="ready-l">{L.t("שלבים מוכנים", "steps ready")}<b>{ic("alert")}{L.t("2 שדות חסרים בסקירה", "2 missing fields in Review")}</b></div></div>
</section>'''


def page(L, theme, title, active, crumbs, ptitle, action, body, stepper_html="", extra="", css=""):
    return f'''<!doctype html>
<html lang="{L.code}" dir="{L.dir}" data-theme="{theme}">
<head>{HEAD}<title>{title}</title>
<link rel="stylesheet" href="../../shared/fonts.css"><link rel="stylesheet" href="studio.css">{f"<style>{css}</style>" if css else ""}</head>
<body>{sprite()}
<div class="app">
{sidebar(L, active)}
<div class="main">
{topbar(L, crumbs, ptitle, action)}
{stepper_html}
<main class="content">{body}</main>
</div>
</div>
{extra}
</body></html>'''


# ---------------------------------------------------------------- findings screen pieces
def filterbar(L):
    sev = "".join(f'<button class="chip" data-sev="{s}">{L.pair(SEV_L[s])} <b>{n}</b></button>' for s, n in SEV_N.items())
    cats = "".join(f'<button class="chip"><span class="chip-code">{c}</span> <b>{CAT_N[c]}</b></button>' for c in ["CSPM", "EAPM", "VULN", "SECR"])
    return f'''<div class="filterbar" role="search">
  <label class="field field-sm">{ic("search")}<input type="search" placeholder="{L.t("חיפוש ממצא, ID או משאב", "Search findings")}"></label>
  <div class="fb-div"></div>
  <div class="fb-group" aria-label="{L.t("חומרה", "Severity")}">{sev}</div>
  <div class="fb-div fb-cats"></div>
  <div class="fb-group fb-cats" aria-label="{L.t("קטגוריה", "Category")}">{cats}<button class="chip">+2</button></div>
  <span class="grow"></span>
  <button class="btn btn-sm">{ic("sliders")}{L.t("עוד מסננים", "More filters")}</button>
  <button class="btn btn-sm">{ic("plus")}{L.t("הוספת ממצא", "Add finding")}</button>
</div>'''


def rows(L):
    out = ""
    for fid, sev, cat, title, state, owner, pri in F:
        cls = ["row"]
        if state:
            cls.append("is-dim")
        if fid in CHECKED:
            cls.append("is-checked")
        if fid == SELECTED:
            cls.append("is-selected")
        chk = "checked" if fid in CHECKED else ""
        out += f'''<div class="{" ".join(cls)}" data-sev="{sev}">
  <input class="cb" type="checkbox" {chk} aria-label="{fid}">
  <div class="row-main">
    <div class="row-top"><span class="idp">{fid}</span>{sev_chip(sev, L)}{state_badge(state, L)}<span class="grow"></span><span class="row-pri">{pri}</span>{avatar(owner, L, True)}</div>
    <div class="row-title" title="{title}"><span>{title}</span></div>
  </div></div>'''
    return out


def list_pane(L):
    hd = f'''<div class="list-hd bulk" role="toolbar" aria-label="{L.t("פעולות על הנבחרים", "Bulk actions")}">
  <strong>{L.t("2 נבחרו", "2 selected")}</strong>
  <button class="btn">{ic("ban")}{L.t("החרגה", "Exclude")}</button>
  <button class="btn">{ic("circle-check")}{L.t("אישור", "Acknowledge")}</button>
  <button class="btn">{ic("hourglass")}{L.t("זמני", "Temporary")}</button>
  <span class="grow"></span>
  <button class="icon-btn" style="width:28px;height:28px;color:var(--accent)" aria-label="{L.t("נקה בחירה", "Clear selection")}">{ic("x")}</button>
</div>'''
    return f'''<section class="list" aria-label="{L.t("רשימת ממצאים", "Findings list")}">
  {hd}
  <div class="rows">{rows(L)}</div>
  <div class="list-ft">{L.t("מוצגים 11 מתוך 97", "Showing 11 of 97")} · <a href="#">{L.t("טעינת עוד", "Load more")}</a></div>
</section>'''


def detail_pane(L):
    h = L.he
    title = F[0][3]
    desc = ('לחשבון השירות <span class="idp">sa-deploy@acme-prod.iam.gserviceaccount.com</span> מוקצה תפקיד Owner ברמת הפרויקט. הרשאה זו מאפשרת שליטה מלאה בכל המשאבים בפרויקט.'
            if h else 'The service account <span class="idp">sa-deploy@acme-prod.iam.gserviceaccount.com</span> is granted the Owner role at project level. This permission gives full control over every resource in the project.')
    impact = ("פגיעה בחשבון השירות מאפשרת לתוקף להשתלט על הפרויקט כולו, למחוק משאבים ולגשת למידע רגיש." if h
              else "Compromising this service account lets an attacker take over the whole project, delete resources and reach sensitive data.")
    recs = (["להסיר את תפקיד Owner ולהגדיר תפקיד מותאם עם הרשאות מינימליות", "להפעיל Workload Identity במקום מפתחות סטטיים", "לבצע סקירת הרשאות רבעונית"] if h
            else ["Remove the Owner role and define a custom role with least-privilege permissions", "Enable Workload Identity instead of static keys", "Run a quarterly permissions review"])
    done = {0}
    rl = "".join(f'<li><input class="cb" type="checkbox" {"checked" if i in done else ""} aria-label="rec {i + 1}"><span>{r}</span></li>' for i, r in enumerate(recs))
    kv = [("Principal", "sa-deploy@acme-prod.iam.gserviceaccount.com"), ("Project", "acme-prod"), ("Role", "roles/owner")]
    kvh = "".join(f"<dt>{k}</dt><dd><span>{v}</span></dd>" for k, v in kv)
    kvh += f'<dt>Reference</dt><dd><span style="direction:inherit"><a href="#">{L.t("פורטל Wiz", "Wiz portal")}{ic("ext", "ic-sm")}</a></span></dd>'
    tabs = [L.t("תיאור", "Description"), L.t("השפעה", "Impact"), L.t("טכני", "Technical"), L.t("המלצות", "Fixes"), L.t("תקנים", "Standards"),
            L.t("הוכחות", "Evidence"), L.t("הערות", "Notes"), L.t("חריגה", "Exception")]
    th = "".join(f'<a class="tab{" is-on" if i == 0 else ""}" href="#">{t}</a>' for i, t in enumerate(tabs))
    return f'''<section class="detail" aria-label="{L.t("פרטי ממצא", "Finding detail")}">
  <div class="dt-hd">
    <div class="dt-row">{sev_chip("critical", L)}<span class="idp idp-lg">EAPM-003</span><span class="badge badge-neutral">{L.pair(CATS["EAPM"])}</span><span class="grow"></span>
      <button class="btn btn-sm">{ic("pencil")}{L.t("עריכה", "Edit")}</button>
      <span class="btn-split"><button class="btn btn-sm">{ic("ban")}{L.t("החרגה", "Dismiss")}</button><button class="btn btn-sm" aria-label="{L.t("אפשרויות החרגה", "Dismiss options")}">{ic("chev-down", "ic-sm")}</button></span>
      <button class="icon-btn" style="width:32px;height:32px" aria-label="{L.t("עוד", "More")}">{ic("more")}</button></div>
    <div class="dt-title"><h2>{title}</h2></div>
    <div class="dt-meta">
      <div><span>{L.t("אחראי", "Owner")}</span><span class="who" style="color:var(--text-heading);font-size:var(--fs-sm);font-weight:var(--fw-semibold)">{avatar("רוני לוי", L, True)}{L.pair(OWN["רוני לוי"])}</span></div>
      <div><span>{L.t("עדיפות", "Priority")}</span>P1</div>
      <div><span>{L.t("סטטוס", "Status")}</span>{L.t("פתוח", "Open")}</div>
      <div><span>{L.t("נצפה לראשונה", "First seen")}</span><bdi class="num">03/11/2026</bdi></div>
      <div><span>{L.t("מקור", "Source")}</span>Wiz</div>
    </div>
  </div>
  <nav class="tabs" aria-label="{L.t("מקטעי ממצא", "Finding sections")}">{th}</nav>
  <div class="dt-body">
    <div><div class="sec-h">{L.t("תיאור", "Description")}</div><p class="prose">{desc}</p></div>
    <div><div class="sec-h">{L.t("השפעה", "Impact")}</div><div class="callout">{impact}</div></div>
    <div><div class="sec-h">{L.t("המלצות", "Recommendations")} <span class="badge badge-neutral">{L.t("1 מתוך 3", "1 of 3")}</span></div><ul class="checklist">{rl}</ul></div>
    <div><div class="sec-h">{L.t("פרטים טכניים", "Technical details")}</div><dl class="kv" style="margin:0">{kvh}</dl></div>
  </div>
</section>'''


def rail(L):
    n = {s: SEV_N[s] for s in SEV_N}
    bar = "".join(f'<i data-sev="{s}" style="flex:{v}" title="{L.pair(SEV_L[s])} {v}"></i>' for s, v in n.items())
    nums = "".join(f'<div data-sev="{s}"><b>{v}</b>{L.pair(SEV_L[s])}</div>' for s, v in n.items())
    g5 = "".join(f'<li><span class="idp">{f[0]}</span><span class="ttl" title="{f[3]}"><span>{f[3]}</span></span></li>' for f in F[:5])
    ol = [(L.t("עמוד שער", "Cover"), "1", ""), (L.t("תקציר וציון סיכון", "Summary and risk score"), "2", " is-warn"), (L.t("5 המובילים", "Golden 5"), "3", ""),
          (L.t("פירוט ממצאים (94)", "Finding details (94)"), "4–13", ""), (L.t("נספחים", "Appendices"), "14", "")]
    outline = "".join(f'<li class="{c.strip()}">{t}' + (ic("alert", "ic-sm") if c else "") + f'<span class="grow"></span><b>{p}</b></li>' for t, p, c in ol)
    return f'''<aside class="rail" aria-label="{L.t("תצוגת דוח", "Report preview")}">
  <div class="rail-hd">{L.t("תצוגת דוח", "Report preview")}<span class="live">{L.t("מתעדכן", "Live")}</span><span class="grow"></span>
    <button class="icon-btn" style="width:30px;height:30px" aria-label="{L.t("כיווץ", "Collapse")}" aria-expanded="true">{ic("panel", "ic-dir")}</button></div>
  <div class="rail-bd">
    <div class="cover-row">
      <div class="paper paper-thumb" aria-hidden="true"><span class="l1">CSPM · GCP</span><span class="l2">{L.pair(CLIENT)}</span><span class="bar"></span><span class="bar" style="width:70%"></span><span class="tl"></span><span class="big">47</span></div>
      <div class="facts">
        <div><span>{L.t("לקוח", "Client")}</span>{L.pair(CLIENT)}</div>
        <div><span>{L.t("ענן · סביבות", "Cloud · environments")}</span><bdi>GCP · prod, preprod</bdi></div>
        <div><span>{L.t("גרסה", "Version")}</span><bdi>{PRODUCT} v2.1</bdi></div>
        <div><span>{L.t("ציון סיכון", "Risk score")}</span><span class="tier" data-tier="3" style="margin-top:2px;width:max-content">47 · {L.t("גבוה", "High")}</span></div>
      </div>
    </div>
    <div><div class="rail-sec-h">{L.t("סיכום חומרה", "Severity summary")}<span>{L.t("97 ממצאים", "97 findings")}</span></div><div class="sevbar" role="img" aria-label="severity distribution">{bar}</div><div class="sevnums">{nums}</div></div>
    <div><div class="rail-sec-h"><span style="display:inline-flex;align-items:center;gap:5px">{ic("star", "ic-sm")}{L.t("5 המובילים (Golden 5)", "Golden 5 (top findings)")}</span></div><ol class="g5">{g5}</ol></div>
    <div><div class="rail-sec-h"><span>{L.t("מבנה הדוח", "Report outline")}</span><span>{L.t("עמ׳", "pg.")}</span></div><ol class="outline">{outline}</ol></div>
  </div>
  <div class="rail-ft">{ic("file", "ic-lg")}<div><strong class="num"><bdi>~14</bdi></strong> {L.t("עמודים משוערים", "estimated pages")}</div><span class="grow"></span><a href="#" style="font-weight:var(--fw-bold);font-size:var(--fs-sm)">{L.t("פתיחה", "Open")}</a></div>
</aside>
<aside class="rail-mini" aria-label="{L.t("תצוגת דוח (מכווצת)", "Report preview (collapsed)")}">
  <button class="icon-btn" aria-label="{L.t("הרחבה", "Expand")}">{ic("panel", "ic-dir")}</button>
  <span class="vtxt">{L.t("תצוגת דוח · <bdi>~14</bdi> עמודים", "Report preview · ~14 pages")}</span>
  <span class="tier" data-tier="3" style="writing-mode:horizontal-tb;padding-inline:6px">47</span>
</aside>'''


def findings_body(L):
    return f'''<div class="fx">
  {filterbar(L)}
  <div class="fx-body">
    <div class="fx-left"><div class="split">{list_pane(L)}{detail_pane(L)}</div></div>
    {rail(L)}
  </div>
</div>'''


def findings_page(L, theme, name):
    return page(L, theme, f"{L.t('ממצאים', 'Findings')} · CSPM Studio", "report",
                [L.t("דוח נוכחי", "Current report"), L.t("ממצאים", "Findings")],
                f'{PRODUCT} <small class="ltr" style="font-size:var(--fs-md);font-weight:var(--fw-medium);color:var(--text-muted)">v2.1</small>' if False else f'<bdi>{PRODUCT}</bdi> · {L.t("גרסה", "version")} 2.1 <span class="badge badge-warning">{L.t("טיוטה", "Draft")}</span>',
                ("download", L.t("ייצוא PDF", "Export PDF")),
                findings_body(L), stepper(L, "findings"))


# ---------------------------------------------------------------- overview
def overview(L, theme="light"):
    def kpi_delta(v, good_down=True):
        if v == 0:
            return f'<span class="kpi-d flat">{ic("minus")}0 <span>{L.t("ללא שינוי", "no change")}</span></span>'
        cls = "good" if v < 0 else "bad"
        icn = "trend-down" if v < 0 else "trend-up"
        return f'<span class="kpi-d {cls}">{ic(icn)}<bdi class="num">{v:+d}</bdi> <span>{L.t("מהסריקה הקודמת", "vs previous scan")}</span></span>'.replace("-", "−") if False else \
            f'<span class="kpi-d {cls}">{ic(icn)}<bdi class="num">{("+" if v > 0 else "−")}{abs(v)}</bdi> <span>{L.t("מהסריקה הקודמת", "vs previous scan")}</span></span>'

    deltas = {"critical": -2, "high": 3, "medium": -5, "low": 0}
    kp = ""
    for s in ["critical", "high", "medium", "low"]:
        kp += f'<div class="card kpi" data-sev="{s}"><span class="kpi-l">{L.pair(SEV_L[s])}</span><span class="kpi-v">{SEV_N[s]}</span>{kpi_delta(deltas[s])}</div>'
    tierbar = "".join(f'<i class="{"on" if i <= 3 else ""}"></i>' for i in range(1, 5))
    risk = f'''<div class="card kpi kpi-risk" data-tier="3"><div><span class="kpi-l">{L.t("ציון סיכון", "Risk score")}</span><span class="kpi-v" style="color:var(--tier-3)">47</span></div>
      <div class="grow"><span class="tier" data-tier="3">{L.t("דרגה 3 מתוך 4 · גבוה", "Tier 3 of 4 · High")}</span><div class="tierbar" aria-hidden="true">{tierbar}</div>
      <div style="margin-top:8px">{kpi_delta(-6)}</div></div></div>'''

    # severity distribution
    tot = sum(SEV_N.values())
    segs = "".join(f'<i data-sev="{s}" style="flex:{v}"></i>' for s, v in SEV_N.items())
    pct = {"critical": 6, "high": 24, "medium": 42, "low": 19, "info": 9}
    leg = "".join(f'<li data-sev="{s}"><span>{L.pair(SEV_L[s])}</span><span class="n">{v}</span><span class="p">{pct[s]}%</span></li>' for s, v in SEV_N.items())
    sevcard = f'''<section class="card"><div class="card-hd"><h2 class="card-title">{L.t("התפלגות חומרה", "Severity distribution")}</h2><span class="grow"></span><span class="card-sub"><b class="num" style="color:var(--text-heading);font-size:var(--fs-lg)">{tot}</b> {L.t("ממצאים", "findings")}</span></div>
      <div class="card-bd">
      <div class="sevbar" style="height:16px;gap:2px" role="img" aria-label="severity distribution">{segs}</div><ul class="legend">{leg}</ul></div></section>'''
    # categories
    mx = max(CAT_N.values())
    hb = "".join(f'<div class="hbar"><span class="nm"><span class="chip-code mono" style="font-size:12px;font-weight:700">{c}</span><small>{L.pair(CATS[c])}</small></span><span class="tr"><i style="width:{n / mx * 100:.0f}%"></i></span><b>{n}</b></div>' for c, n in CAT_N.items())
    catcard = f'''<section class="card"><div class="card-hd"><h2 class="card-title">{L.t("ממצאים לפי קטגוריה", "Findings by category")}</h2></div><div class="card-bd"><div class="hbars">{hb}</div></div></section>'''
    # trend
    pts = [(70, 45.7, "63", "1.0"), (170, 64, "58", "1.1"), (270, 82.3, "53", "2.0"), (370, 104.3, "47", "2.1")]
    path = " ".join(("M" if i == 0 else "L") + f"{x} {y}" for i, (x, y, _, _) in enumerate(pts))
    grid = "".join(f'<line class="gl" x1="42" x2="400" y1="{y}" y2="{y}"/><text x="34" y="{y + 4}" text-anchor="end">{v}</text>' for v, y in [(70, 20), (60, 56.7), (50, 93.3), (40, 130)])
    dots = ""
    for i, (x, y, v, lab) in enumerate(pts):
        last = i == len(pts) - 1
        dots += f'<circle class="{"pt-last" if last else "pt"}" cx="{x}" cy="{y}" r="{7 if last else 5}"/><text class="val" x="{x}" y="{y - 14}" text-anchor="middle">{v}</text><text x="{x}" y="150" text-anchor="middle">v{lab}</text>'
    trend = f'''<section class="card"><div class="card-hd"><h2 class="card-title">{L.t("מגמת סיכון לפי גרסה", "Risk trend by version")}</h2><span class="grow"></span><span class="kpi-d good">{ic("trend-down")}<bdi class="num">−16</bdi> <span>{L.t("מגרסה 1.0", "since v1.0")}</span></span></div>
      <div class="card-bd"><svg class="chart" viewBox="0 0 420 158" style="margin-block:8px" role="img" aria-label="risk trend 63, 58, 53, 47">{grid}<path class="ln" d="{path}"/>{dots}</svg></div></section>'''

    # scans table
    P = [("payments-platform", "דנה כהן", "prod", "28/11/2026", "overdue", 47, 3), ("customer-portal", "רוני לוי", "prod", "14/11/2026", "due", 22, 2),
         ("data-lake", "מיכל ברק", "preprod", "02/11/2026", "ok", 9, 1), ("internal-tools", "איתי שמש", "dev", "—", "none", 71, 4)]
    TIER = {1: ("נמוך", "Low"), 2: ("בינוני", "Medium"), 3: ("גבוה", "High"), 4: ("קריטי", "Critical")}
    ST = {"overdue": ("badge-danger", ("באיחור", "Overdue")), "due": ("badge-warning", ("בתוך חודש", "Due this month")),
          "ok": ("badge-success", ("תקין", "On schedule")), "none": ("badge-neutral", ("ללא סריקה", "Never scanned"))}
    tr = ""
    for name, owner, env, last, st, rk, tier in P:
        cls, lab = ST[st]
        btn_cls = "btn btn-sm btn-accent-outline" if st in ("overdue", "none") else "btn btn-sm"
        tr += f'''<tr><td><a class="pname" href="#">{name}</a><div class="sub">{L.pair(OWN[owner])}</div></td><td><span class="idp">{env}</span></td>
          <td class="num" style="direction:ltr;text-align:start">{last}</td><td><span class="badge {cls}">{L.pair(lab)}</span></td>
          <td><span class="tier" data-tier="{tier}"><bdi class="num">{rk}</bdi> · {L.pair(TIER[tier])}</span></td>
          <td style="text-align:end"><button class="{btn_cls}">{ic("scan")}{L.t("סריקה", "Scan")}</button></td></tr>'''
    scans = f'''<section class="card"><div class="card-hd" style="padding-bottom:var(--sp-3)"><h2 class="card-title">{L.t("סריקות לביצוע", "Scans due")}</h2><span class="badge badge-danger">{L.t("1 באיחור", "1 overdue")}</span><span class="grow"></span><a href="#" style="font-size:var(--fs-sm);font-weight:700">{L.t("כל המוצרים", "All products")}</a></div>
      <table class="tbl"><thead><tr><th>{L.t("מוצר", "Product")}</th><th>{L.t("סביבה", "Env")}</th><th>{L.t("סריקה אחרונה", "Last scan")}</th><th>{L.t("סטטוס", "Status")}</th><th>{L.t("דרגת סיכון", "Risk tier")}</th><th></th></tr></thead><tbody>{tr}</tbody></table></section>'''
    ev = [(L.t("לפני 12 דק׳", "12 min ago"), L.t("יובאו 38 ממצאים מ־<bdi>Wiz</bdi> לפרויקט <bdi>acme-prod</bdi>", "38 findings imported from Wiz into acme-prod"), "download"),
          (L.t("לפני שעה", "1 hour ago"), L.t("גרסה 2.0 של <bdi>payments-platform</bdi> פורסמה", "payments-platform v2.0 was published"), "archive"),
          (L.t("אתמול", "Yesterday"), L.t("הסריקה של <bdi>customer-portal</bdi> הסתיימה, 3 חריגים הוחרגו", "customer-portal scan finished, 3 exceptions excluded"), "scan")]
    fe = "".join(f'<li>{ic(i)}<div>{t}<time>{w}</time></div></li>' for w, t, i in ev)
    activity = f'''<section class="card"><div class="card-hd"><h2 class="card-title">{L.t("פעילות אחרונה", "Recent activity")}</h2></div><div class="card-bd" style="padding-top:var(--sp-2)"><ul class="feed">{fe}</ul><a href="#" style="display:inline-block;margin-top:var(--sp-3);font-size:var(--fs-sm);font-weight:700">{L.t("כל הפעילות", "All activity")}</a></div></section>'''

    steps = "".join(f'<div class="{c}">{n}</div>' for c, n in [("d", L.t("1 פרטים", "1 Details")), ("c", L.t("2 ממצאים", "2 Findings")), ("", L.t("3 סקירה", "3 Review")), ("", L.t("4 ייצוא", "4 Export"))])
    hero = f'''<section class="hero" aria-label="{L.t("המשך דוח", "Continue report")}">
  <div><span class="hero-eyebrow">{ic("pencil", "ic-sm")}{L.t("טיוטה בעבודה", "Draft in progress")}</span>
    <h1 class="hero-title"><bdi>{PRODUCT}</bdi> <small>{L.t("גרסה", "version")} 2.1</small></h1>
    <p class="hero-sub">{L.t("נשמר היום ב-12:16 · 97 ממצאים · שלב 2 מתוך 4", "Saved today at 12:16 · 97 findings · step 2 of 4")}</p></div>
  <div class="grow" style="display:flex;justify-content:center"><div style="width:100%;max-width:480px"><div class="hero-steps">{steps}</div>
    <div class="hero-warn">{ic("alert")}{L.t("2 שדות חסרים בשלב הסקירה לפני ייצוא", "2 fields are missing in Review before you can export")}</div></div></div>
  <div style="display:flex;flex-direction:column;gap:8px;align-items:stretch"><a class="btn btn-lg btn-inverse" href="#">{L.t("המשך בשלב ממצאים", "Continue to Findings")}{ic("chev-r", "ic-dir")}</a>
    <a href="#" style="color:var(--text-inverse);font-size:var(--fs-sm);text-align:center;font-weight:600">{L.t("דוח חדש במקום", "Start a new report instead")}</a></div>
</section>'''
    body = f'''<div class="page" style="gap:var(--sp-4)">{hero}
  <div class="kpis">{risk}{kp}</div>
  <div class="grid3">{sevcard}{catcard}{trend}</div>
  <div class="grid-2-1">{scans}{activity}</div></div>'''
    return page(L, theme, f"{L.t('סקירה', 'Overview')} · CSPM Studio", "overview", [L.t("ראשי", "Home"), L.t("סקירה", "Overview")], L.t("סקירה", "Overview"),
                ("plus", L.t("דוח חדש", "New report")), body)


# ---------------------------------------------------------------- edit slide-over
def edit_page(L, theme="light"):
    base = findings_body(L)
    base = f'<div class="dimmed" aria-hidden="true" style="height:100%">{base}</div>'
    tech = "Principal: sa-deploy@acme-prod.iam.gserviceaccount.com\nProject: acme-prod\nRole: roles/owner"
    ai = f'<button class="ai-btn">{ic("sparkles")}שפר ניסוח בעזרת AI</button>'
    so = f'''<div class="scrim"></div>
<aside class="slideover" role="dialog" aria-modal="true" aria-labelledby="so-t">
  <div class="so-hd"><h2 id="so-t">עריכת ממצא</h2><span class="idp idp-lg">EAPM-003</span><span class="grow"></span><span class="badge badge-neutral">נשמרה טיוטה מקומית</span>
    <button class="icon-btn" aria-label="סגירה">{ic("x")}</button></div>
  <div class="so-bd">
    <div><div class="lbl"><span>תבנית ממצא</span><span class="muted" style="font-weight:400;font-size:var(--fs-xs)">מילוי אוטומטי של התיאור וההמלצות</span></div>
      <div class="ctl sel">{ic("search")}<span class="grow"><span class="idp">EAPM</span> הרשאות עודפות: תפקיד Owner על פרויקט</span>{ic("chev-down")}</div></div>
    <div><div class="lbl"><span>כותרת <span class="req">*</span></span><span class="muted" style="font-weight:400;font-size:var(--fs-xs)">כותרת Wiz באנגלית</span></div>
      <div class="ctl ltr-text">Service account with Owner role on project is not restricted</div></div>
    <div class="row4">
      <div><div class="lbl">חומרה</div><div class="ctl sel" data-sev="critical"><span class="sev" style="border:0;background:none;padding:0;color:var(--text)">קריטי</span>{ic("chev-down")}</div></div>
      <div><div class="lbl">קטגוריה</div><div class="ctl sel"><span class="grow">EAPM · הרשאות</span>{ic("chev-down")}</div></div>
      <div><div class="lbl">עדיפות</div><div class="ctl sel"><span class="grow">P1</span>{ic("chev-down")}</div></div>
      <div><div class="lbl">אחראי</div><div class="ctl sel">{avatar("רוני לוי", L, True)}<span class="grow">רוני לוי</span>{ic("chev-down")}</div></div>
    </div>
    <div><div class="lbl"><span>תיאור</span>{ai}</div><textarea class="ctl" rows="3" style="height:64px">לחשבון השירות sa-deploy@acme-prod.iam.gserviceaccount.com מוקצה תפקיד Owner ברמת הפרויקט. הרשאה זו מאפשרת שליטה מלאה בכל המשאבים בפרויקט.</textarea></div>
    <div><div class="lbl"><span>השפעה</span>{ai}</div><textarea class="ctl" rows="2" style="height:56px">פגיעה בחשבון השירות מאפשרת לתוקף להשתלט על הפרויקט כולו, למחוק משאבים ולגשת למידע רגיש.</textarea></div>
    <div><div class="lbl"><span>המלצות <span class="muted" style="font-weight:400">· שורה לכל המלצה</span></span>{ai}</div><textarea class="ctl" rows="3" style="height:76px">להסיר את תפקיד Owner ולהגדיר תפקיד מותאם עם הרשאות מינימליות
להפעיל Workload Identity במקום מפתחות סטטיים
לבצע סקירת הרשאות רבעונית</textarea></div>
    <div><div class="lbl"><span>פרטים טכניים</span><span class="muted" style="font-weight:400;font-size:var(--fs-xs)">שורה לכל פריט, בפורמט <bdi>Key: value</bdi></span></div><textarea class="ctl mono ltr-text" rows="3" style="height:68px;font-size:12.5px">{tech}</textarea></div>
    <div><div class="lbl"><span>הוכחות</span></div><div class="drop">{ic("upload")}<span><b style="color:var(--text-heading)">גררו צילומי מסך או קבצים לכאן</b> או <a href="#">בחרו מהמחשב</a><br>PNG, JPG, PDF · עד 10MB</span></div></div>
    <div class="exc"><label><input class="cb" type="checkbox" checked> סימון כחריגה זמנית<span class="grow"></span><span class="badge badge-warning">תפוגה 30/12/2026</span></label>
      <div class="ctl" style="min-height:36px"><span class="muted">סיבה לחריגה (נדרשת)</span></div></div>
  </div>
  <div class="so-ft"><button class="btn btn-primary btn-lg" style="height:42px;font-size:var(--fs-md)">{ic("check")}שמירה</button><button class="btn" style="height:42px">ביטול</button><span class="grow"></span><span class="muted" style="font-size:var(--fs-xs)"><span class="kbd">Ctrl</span> + <span class="kbd">Enter</span> לשמירה · <span class="kbd">Esc</span> לסגירה</span></div>
</aside>'''
    return page(L, theme, "עריכת ממצא · CSPM Studio", "report", ["דוח נוכחי", "ממצאים"],
                f'<bdi>{PRODUCT}</bdi> · גרסה 2.1 <span class="badge badge-warning">טיוטה</span>', ("download", "ייצוא PDF"), base, stepper(L, "findings"), so)


# ---------------------------------------------------------------- export
def export_page(L, theme="light"):
    nums = "".join(f'<div data-sev="{s}" style="display:flex;flex-direction:column;font-size:11px;color:var(--text-muted);line-height:1.2"><b style="font-size:var(--fs-lg);font-weight:800;color:var(--s-text)">{v}</b>{L.pair(SEV_L[s])}</div>' for s, v in SEV_N.items())
    bar = "".join(f'<i data-sev="{s}" style="flex:{v}"></i>' for s, v in SEV_N.items())
    cover = f'''<div class="paper cover" role="img" aria-label="{L.t("תצוגת עמוד שער", "Cover page preview")}">
    <div class="eyebrow">{ic("logo", "ic-sm")}{L.t("דוח סקירת אבטחת ענן · CSPM", "Cloud security posture review · CSPM")}</div>
    <div class="client">{L.pair(CLIENT)}</div>
    <div class="sub"><bdi>GCP</bdi> · <bdi>prod</bdi> · <bdi>preprod</bdi></div>
    <div class="rule"></div>
    <div class="score"><b>47</b><span>{L.t("ציון סיכון", "Risk score")}<br>{L.t("דרגה 3 · גבוה", "Tier 3 · High")}</span></div>
    <dl><div><dt>{L.t("תקופת סריקה", "Scan period")}</dt><dd class="num"><bdi>01/11 – 28/11/2026</bdi></dd></div><div><dt>{L.t("גרסה", "Version")}</dt><dd>2.1</dd></div>
      <div><dt>{L.t("תאריך הפקה", "Issued")}</dt><dd class="num"><bdi>30/11/2026</bdi></dd></div><div><dt>{L.t("יועצת", "Consultant")}</dt><dd>{L.pair(OWN["דנה כהן"])}</dd></div></dl>
    <div class="foot"><div class="sevbar" style="height:8px">{bar}</div><div class="sevnums">{nums}</div><small>{L.t("סודי · לשימוש הלקוח בלבד", "Confidential · for the client only")}</small></div>
  </div>'''
    thumbs = "".join(f'<div class="paper" style="width:52px;aspect-ratio:1/1.414;padding:10px 6px;gap:3px;{"outline:2px solid var(--accent);outline-offset:2px" if i == 0 else ""}"><span style="height:3px;background:var(--border-strong);border-radius:2px"></span><span style="height:3px;background:var(--border-strong);border-radius:2px;width:70%"></span><span style="height:14px;background:var(--bg-sunken);border-radius:2px;margin-top:4px"></span></div>' for i in range(5))
    desk = f'''<section class="desk" aria-label="{L.t("תצוגה מקדימה", "Preview")}">
  <div class="desk-cap"><strong>{L.t("עמוד שער", "Cover page")}</strong><span>{L.t("עמוד 1 מתוך 14", "Page 1 of 14")}</span></div>
  {cover}
  <div style="display:flex;gap:10px;align-items:center">{thumbs}<span class="muted" style="font-size:var(--fs-xs)"><bdi>+9</bdi></span></div>
  <p class="muted" style="font-size:var(--fs-xs);text-align:center">{L.t("התצוגה מתעדכנת לפי האפשרויות. המראה הסופי נקבע בתבנית ה-PDF.", "The preview follows your options. The final look is set by the PDF template.")}</p>
</section>'''
    primary = f'''<section class="card card-primary"><div class="card-bd" style="padding-bottom:var(--sp-5)">
  <div style="display:flex;align-items:center;gap:var(--sp-3)"><span class="avatar" style="width:44px;height:44px;border-radius:var(--radius-md);background:var(--accent-tint);color:var(--accent)">{ic("file", "ic-lg")}</span>
    <div class="grow"><h2 class="card-title" style="font-size:var(--fs-xl)">{L.t("ייצוא דוח PDF", "Export PDF report")}</h2><div class="card-sub">{L.t("14 עמודים משוערים · A4 · <bdi>2.4MB</bdi> בערך", "~14 pages · A4 · about 2.4 MB")}</div></div>
    <span class="badge badge-accent">{L.t("מומלץ ללקוח", "Recommended for client")}</span></div>
  <div class="opts">
    <div><div class="opt-h">{L.t("עמוד פתיחה", "Opening page")}</div><div class="opt-row"><span class="switch is-on" role="switch" aria-checked="true"></span><div><b>Golden 5</b><small>{L.t("5 הממצאים החשובים בפתיחה", "Top 5 findings up front")}</small></div></div></div>
    <div><div class="opt-h">{L.t("מיון ממצאים", "Sort findings")}</div><div class="seg"><button class="is-on">{L.t("חומרה", "Severity")}</button><button>{L.t("קטגוריה", "Category")}</button><button>{L.t("עדיפות", "Priority")}</button></div></div>
    <div><div class="opt-h">{L.t("שפה", "Language")}</div><div class="seg"><button class="is-on">{L.t("עברית", "Hebrew")}</button><button>English</button></div></div>
  </div>
  <div class="actions"><button class="btn btn-primary btn-lg">{ic("download", "ic-lg")}{L.t("ייצוא PDF", "Export PDF")}</button><button class="btn btn-lg" style="font-weight:600">{L.t("תצוגה מקדימה מלאה", "Full preview")}</button><span class="grow"></span><span class="muted" style="font-size:var(--fs-xs)">{L.t("יצירת הקובץ אורכת 12 שניות בערך", "Takes about 12 seconds")}</span></div>
</div></section>'''
    fm = [("archive", "ZIP", "report.zip"), ("globe", L.t("HTML אינטראקטיבי", "Interactive HTML"), "report.html"), ("table", "XLSX", "findings.xlsx"), ("list", "CSV", "findings.csv")]
    fmts = "".join(f'<a class="fmt" href="#">{ic(i)}<span>{n}<small>{f}</small></span></a>' for i, n, f in fm)
    other = f'''<section class="card" style="box-shadow:none"><div class="card-bd" style="padding-block:var(--sp-4)"><div style="display:flex;align-items:baseline;gap:var(--sp-3)"><h3 class="card-title" style="font-size:var(--fs-md)">{L.t("פורמטים נוספים", "Other formats")}</h3><span class="card-sub">{L.t("לשימוש פנימי ולניתוח", "For internal use and analysis")}</span></div><div class="fmts">{fmts}</div></div></section>'''
    chk = [("warn", "alert", L.t("<b>2 שדות חסרים</b> בשלב הסקירה: תקציר מנהלים, מסקנות", "<b>2 missing fields</b> in Review: executive summary, conclusions"), L.t("מעבר לסקירה", "Go to Review")),
           ("warn", "alert", L.t("<b>3 ממצאים ללא התאמה בזיכרון</b>: לא יתמלאו אוטומטית בדוחות הבאים", "<b>3 findings unmatched in memory</b>: they will not auto-fill in future reports"), L.t("בדיקה", "Review")),
           ("note", "ban", L.t("<b>3 ממצאים מוחרגים</b> לא ייכללו בדוח", "<b>3 excluded findings</b> will not appear in the report"), ""),
           ("note", "circle-check", L.t("<b>5 ממצאים מאושרים</b> יסומנו בתג ״אושר״", "<b>5 acknowledged findings</b> will carry an “Acknowledged” tag"), ""),
           ("ok", "check", L.t("<b>97 ממצאים</b> בדוח, כולם עם חומרה ועדיפות", "<b>97 findings</b> in report, all with severity and priority"), "")]
    ci = "".join(f'<li><span class="ico {k}">{ic(i)}</span><span class="tx">{t}</span>{f"<a class=go href=#>{g}</a>" if g else ""}</li>' for k, i, t, g in chk)
    ver = f'''<section class="card"><div class="card-bd" style="padding-block:var(--sp-4)"><div style="display:flex;align-items:center;gap:var(--sp-3)"><h3 class="card-title" style="font-size:var(--fs-md)">{L.t("שמירה כגרסת מוצר", "Save as product version")}</h3><span class="badge badge-neutral"><bdi>{PRODUCT}</bdi> · v2.1</span><span class="grow"></span><span class="card-sub" style="display:flex;gap:4px;align-items:center">{ic("lock", "ic-sm")}{L.t("גרסה שנשמרה אינה ניתנת לעריכה", "A saved version is immutable")}</span></div>
  <ul class="chk">{ci}</ul>
  <div style="display:flex;align-items:center;gap:var(--sp-3);margin-top:var(--sp-3)"><button class="btn">{ic("archive")}{L.t("שמירה כגרסה 2.1", "Save as version 2.1")}</button><span class="muted" style="font-size:var(--fs-xs)">{L.t("אפשר לשמור גם עם אזהרות; מומלץ להשלים קודם.", "You can save with warnings; completing them first is recommended.")}</span></div></div></section>'''
    body = f'<div class="ex">{desk}<div class="ex-col">{primary}{other}{ver}</div></div>'
    return page(L, theme, f"{L.t('ייצוא', 'Export')} · CSPM Studio", "report", [L.t("דוח נוכחי", "Current report"), L.t("ייצוא", "Export")],
                f'<bdi>{PRODUCT}</bdi> · {L.t("גרסה", "version")} 2.1 <span class="badge badge-warning">{L.t("טיוטה", "Draft")}</span>', ("download", L.t("ייצוא PDF", "Export PDF")), body, stepper(L, "export"))


def write(name, html):
    (OUT / name).write_text(html, encoding="utf-8")
    print("wrote", name)


if __name__ == "__main__":
    he, en = Lang(True), Lang(False)
    write("overview.html", overview(he))
    write("findings.html", findings_page(he, "light", "findings"))
    write("findings-alt.html", findings_page(he, "dark", "findings-alt"))
    write("findings-en.html", findings_page(en, "light", "findings-en"))
    write("edit.html", edit_page(he))
    write("export.html", export_page(he))

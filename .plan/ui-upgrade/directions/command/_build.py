"""Generates the static HTML screens for the COMMAND CENTER direction.
Run: python _build.py   (writes *.html next to this file). All styling lives in command.css."""
import json, re
from pathlib import Path

HERE = Path(__file__).parent

# ---------------------------------------------------------------- data (inlined from shared/data.js, so the HTML needs no JS)
SEV_ORDER = ["critical", "high", "medium", "low", "info"]
SEV_COUNTS = {"critical": 6, "high": 23, "medium": 41, "low": 18, "info": 9}
TOTAL = sum(SEV_COUNTS.values())  # 97
CATS = [("CSPM", 38), ("EAPM", 24), ("VULN", 19), ("SECR", 8), ("HSPM", 6), ("KSPM", 2)]
FINDINGS = [
    ("EAPM-003", "critical", "EAPM", "Service account with Owner role on project is not restricted", "", 0, "P1"),
    ("SECR-001", "critical", "SECR", "Private key found in repository file", "", 1, "P1"),
    ("CSPM-014", "high", "CSPM", "VPC firewall rules should restrict MULTIPLE accesses", "", 2, "P2"),
    ("VULN-001", "high", "VULN", "Internet-facing container with a named vulnerability: log4j-core 2.14.1", "temp", 3, "P2"),
    ("CSPM-021", "high", "CSPM", "Cloud Storage bucket allows public access to allUsers", "", 2, "P2"),
    ("EAPM-011", "medium", "EAPM", "User has excessive permissions: roles/editor on folder", "ack", 0, "P3"),
    ("HSPM-004", "medium", "HSPM", "SSH root login is enabled on host", "", 1, "P3"),
    ("CSPM-033", "medium", "CSPM", "Kubernetes namespace without Pod Security Standards enforcement", "excluded", 3, "P4"),
    ("VULN-007", "low", "VULN", "Aggregated vulnerabilities: 31 low-severity packages on 6 hosts", "", 3, "P4"),
    ("CSPM-045", "low", "CSPM", "Default network exists in project", "", 2, "P4"),
    ("EOLM-002", "info", "VULN", "End-of-life operating system detected: Ubuntu 18.04", "", 1, "P4"),
]
OWNERS = {
    "he": ["רוני לוי", "איתי שמש", "מיכל ברק", "אורי דהן"],
    "en": ["Roni Levi", "Itai Shemesh", "Michal Barak", "Uri Dahan"],
}
CHECKED = {"CSPM-014", "CSPM-021"}
ACTIVE = "EAPM-003"

T = {
    "he": {
        "lang": "he", "dir": "rtl",
        "brand_sub": "בונה דוחות", "collapse": "כיווץ סרגל צד",
        "nav": ["סקירה", "דוח נוכחי", "מוצרים", "ממשל", "ספרייה"], "admin": "ניהול",
        "sync": "סנכרון Wiz", "sync_t": "לפני 12 דק'", "profile_name": "דנה כהן", "profile_role": "אנליסטית · ערכת נושא, שפה, מודל AI",
        "crumb_report": "דוח נוכחי", "crumb_findings": "ממצאים", "crumb_overview": "סקירה",
        "cmd_ph": "חיפוש עמודים, ממצאים ופעולות", "saved": "נשמר 12:16", "export": "ייצוא PDF", "import": "ייבוא מתוך Wiz",
        "steps": ["פרטים", "ממצאים", "סקירה", "ייצוא"], "step_meta": ["", "97", "3 אזהרות", ""],
        "client": "חברת הדוגמה בע\"מ", "draft": "טיוטה", "ver": "גרסה 2.1", "risk_lbl": "סיכון",
        "filter_ph": "סינון ממצאים", "all": "הכל", "sev": {"critical": "קריטי", "high": "גבוה", "medium": "בינוני", "low": "נמוך", "info": "מידע"},
        "more_filters": "עוד מסננים",
        "sel": "נבחרו", "b_excl": "החרג", "b_ack": "אשר", "b_temp": "זמני", "b_assign": "שיוך", "b_prio": "עדיפות", "b_clear": "בטל בחירה",
        "h_id": "מזהה", "h_title": "כותרת", "h_state": "מצב", "h_own": "בעלים", "h_pr": "עדיפות", "sort_sev": "מיון: חומרה",
        "of": "מתוך", "state": {"temp": "זמני", "ack": "אושר", "excluded": "מוחרג"},
        "whatif": "אם יוחרגו {n} הנבחרים · ציון סיכון", "load_more": "טעינת {n} ממצאים נוספים", "showing": "מוצגים", "dist": "התפלגות חומרה בדוח",
        "edit": "עריכה", "dismiss": "החרגה", "ackbtn": "אישור", "more": "עוד פעולות", "copy": "העתקת מזהה",
        "cat_lbl": {"EAPM": "הרשאות עודפות", "SECR": "סודות חשופים", "CSPM": "תצורת ענן", "VULN": "חולשות", "HSPM": "תצורת שרתים", "KSPM": "תצורת Kubernetes"},
        "meta": ["בעלים", "עדיפות", "סטטוס", "זוהה לראשונה", "תרומה לציון"], "prio_urgent": "דחוף", "status_open": "פתוח", "contrib": "9 נק'",
        "tabs": ["תיאור", "השפעה", "טכני", "המלצות", "תקנים", "הוכחות", "הערות", "חריגה"], "tab_counts": [None, None, None, 3, 2, 1, 2, None],
        "s_desc": "תיאור", "s_impact": "השפעה", "s_recs": "המלצות", "s_tech": "פרטים טכניים", "ref": "Reference", "ref_val": "Wiz portal",
        "desc": "לחשבון השירות sa-deploy@acme-prod.iam.gserviceaccount.com מוקצה תפקיד Owner ברמת הפרויקט. הרשאה זו מאפשרת שליטה מלאה בכל המשאבים.",
        "impact": "פגיעה בחשבון השירות מאפשרת לתוקף להשתלט על הפרויקט כולו, למחוק משאבים ולגשת למידע רגיש.",
        "recs": ["להסיר את תפקיד Owner ולהגדיר תפקיד מותאם עם הרשאות מינימליות", "להפעיל Workload Identity במקום מפתחות סטטיים", "לבצע סקירת הרשאות רבעונית"],
        "recs_done": [True, False, False],
        "kv_keys": ["Principal", "Project", "Role"],
        "k_hints": [("J", "K", "ניווט"), ("X", "", "בחירה"), ("E", "", "החרגה"), ("D", "", "אישור"), ("T", "", "חריגה זמנית"), ("/", "", "סינון"), ("Ctrl K", "", "פקודות")],
        "hint_nav": "ניווט", "hint_sel": "בחירה", "hint_excl": "החרגה", "hint_ack": "אישור", "hint_temp": "חריגה זמנית", "hint_filter": "סינון", "hint_cmd": "פקודות", "hint_edit": "עריכה",
        "loaded": "נטענו 11 מתוך 97", "report_lbl": "דוח",
        # edit
        "e_title": "עריכת ממצא", "e_dirty": "שינויים שלא נשמרו", "e_tpl": "תבנית ממצא", "e_tpl_ph": "בחירת תבנית, למשל <span class=\"ltr\">[SECR] Private Key</span>", "e_t": "כותרת", "e_sev": "חומרה", "e_cat": "קטגוריה", "e_prio": "עדיפות", "e_own": "בעלים",
        "e_desc": "תיאור", "e_impact": "השפעה", "e_recs": "המלצות", "e_tech": "פרטים טכניים", "ai": "שפר ניסוח בעזרת AI",
        "e_tech_ph": "Principal: …\nProject: …\nRole: …\nReference: https://…", "e_ev": "הוכחות", "drop1": "גררו קבצים או לחצו לבחירה", "drop2": "קבצי <span class=\"ltr\">PNG, JPG, PDF</span> עד <span class=\"ltr\">10MB</span>", "file": "iam-binding-owner.png",
        "e_exc": "סימון כחריגה זמנית", "e_reason": "סיבת החריגה", "e_reason_v": "ממתין לסיום מיגרציה של pipeline הפריסה; הוסרה הצורך ב-Owner עד סוף הרבעון.", "e_until": "בתוקף עד", "e_until_v": "31/12/2026",
        "e_save": "שמירה", "e_cancel": "ביטול", "e_close": "סגירה", "e_hint": "לשמירה מהירה",
        "e_desc_v": "לחשבון השירות sa-deploy@acme-prod.iam.gserviceaccount.com מוקצה תפקיד Owner ברמת הפרויקט. הרשאה זו מאפשרת שליטה מלאה בכל המשאבים.",
        "e_impact_v": "פגיעה בחשבון השירות מאפשרת לתוקף להשתלט על הפרויקט כולו, למחוק משאבים ולגשת למידע רגיש.",
        "e_recs_v": "להסיר את תפקיד Owner ולהגדיר תפקיד מותאם עם הרשאות מינימליות\nלהפעיל Workload Identity במקום מפתחות סטטיים\nלבצע סקירת הרשאות רבעונית",
        "e_tech_v": "Principal: sa-deploy@acme-prod.iam.gserviceaccount.com\nProject: acme-prod\nRole: roles/owner\nReference: Wiz portal",
        # palette
        "p_q": "החרג", "p_all": "הכל", "p_pages": "עמודים", "p_findings": "ממצאים", "p_actions": "פעולות", "p_scope": "היקף", "p_nav": "ניווט", "p_open": "פתיחה", "p_close": "סגירה", "p_pref": "פקודות",
        "p_pages_items": [("governance", "ממשל", "החרגות וחריגות", "G M")],
        "p_find_hint": ["חריגה זמנית פעילה", "מוחרג מהדוח"],
        "p_acts": [("החרג את", "EAPM-003", "E"), ("החרג את הנבחרים", "(2)", "Shift E"), ("ביטול החרגה", "של CSPM-033", "U")],
        # overview
        "o_title": "סקירה", "o_meta": "payments-platform · גרסה 2.1 · סריקה 01/11–28/11", "o_range": ["גרסה אחרונה", "30 יום", "רבעון"],
        "k_risk": "ציון סיכון", "k_vs": "לעומת גרסה 2.0", "k_vs2": "מהסריקה הקודמת", "tier_lbl": {1: "נמוך", 2: "בינוני", 3: "גבוה", 4: "קריטי"},
        "c_dist": "התפלגות חומרה", "c_total": "סה\"כ", "c_cat": "ממצאים לפי קטגוריה", "c_trend": "מגמת סיכון לפי גרסה", "c_target": "יעד 40",
        "c_scans": "סריקות לביצוע ובאיחור", "c_scans_sub": "4 מוצרים דורשים תשומת לב", "c_feed": "פעילות אחרונה", "all_btn": "הכל",
        "th": ["מוצר", "בעלים", "סביבה", "גרסה", "ציון סיכון", "סריקה אחרונה", "סטטוס", ""],
        "due": {"overdue": "באיחור", "none": "לא נסרק", "due-month": "החודש", "ok": "תקין"}, "scan": "סרוק",
        "feed": [("download", "יובאו 38 ממצאים מתוך Wiz", "לפני 12 דק'"), ("check", "גרסה 2.0 של payments-platform פורסמה", "לפני שעה"),
                 ("scan", "סריקה של customer-portal הסתיימה (3 חריגים מוחרגים)", "אתמול"), ("clock", "חריגה זמנית VULN-001 תפוג בעוד 6 ימים", "אתמול"),
                 ("pencil", "רוני לוי עדכנה את EAPM-003", "לפני 2 ימים")],
        "ver_short": "v",
    },
    "en": {
        "lang": "en", "dir": "ltr",
        "brand_sub": "Report Builder", "collapse": "Collapse sidebar",
        "nav": ["Overview", "Current report", "Products", "Governance", "Library"], "admin": "Admin",
        "sync": "Wiz sync", "sync_t": "12 min ago", "profile_name": "Dana Cohen", "profile_role": "Analyst · theme, language, AI model",
        "crumb_report": "Current report", "crumb_findings": "Findings", "crumb_overview": "Overview",
        "cmd_ph": "Search pages, findings and actions", "saved": "Saved 12:16", "export": "Export PDF", "import": "Import from Wiz",
        "steps": ["Details", "Findings", "Review", "Export"], "step_meta": ["", "97", "3 warnings", ""],
        "client": "Example Co. Ltd.", "draft": "Draft", "ver": "Version 2.1", "risk_lbl": "Risk",
        "filter_ph": "Filter findings", "all": "All", "sev": {"critical": "Critical", "high": "High", "medium": "Medium", "low": "Low", "info": "Info"},
        "more_filters": "More filters",
        "sel": "selected", "b_excl": "Exclude", "b_ack": "Ack", "b_temp": "Temp", "b_assign": "Assign", "b_prio": "Priority", "b_clear": "Clear",
        "h_id": "ID", "h_title": "Title", "h_state": "State", "h_own": "Owner", "h_pr": "Pri", "sort_sev": "Sort: severity",
        "of": "of", "state": {"temp": "Temp", "ack": "Acked", "excluded": "Excluded"},
        "whatif": "If the {n} selected are excluded · risk score", "load_more": "Load {n} more findings", "showing": "Showing", "dist": "Severity distribution in report",
        "edit": "Edit", "dismiss": "Exclude", "ackbtn": "Acknowledge", "more": "More actions", "copy": "Copy ID",
        "cat_lbl": {"EAPM": "Excessive permissions", "SECR": "Exposed secrets", "CSPM": "Cloud configuration", "VULN": "Vulnerabilities", "HSPM": "Host configuration", "KSPM": "Kubernetes configuration"},
        "meta": ["Owner", "Priority", "Status", "First detected", "Score impact"], "prio_urgent": "Urgent", "status_open": "Open", "contrib": "9 pts",
        "tabs": ["Description", "Impact", "Technical", "Fixes", "Standards", "Evidence", "Notes", "Exception"], "tab_counts": [None, None, None, 3, 2, 1, 2, None],
        "s_desc": "Description", "s_impact": "Impact", "s_recs": "Recommendations", "s_tech": "Technical details", "ref": "Reference", "ref_val": "Wiz portal",
        "desc": "The service account sa-deploy@acme-prod.iam.gserviceaccount.com is granted the Owner role at project level. This permission gives full control over every resource.",
        "impact": "A compromised service account lets an attacker take over the whole project, delete resources and access sensitive data.",
        "recs": ["Remove the Owner role and define a custom role with least-privilege permissions", "Enable Workload Identity instead of static keys", "Run a quarterly access review"],
        "recs_done": [True, False, False],
        "kv_keys": ["Principal", "Project", "Role"],
        "hint_nav": "Navigate", "hint_sel": "Select", "hint_excl": "Exclude", "hint_ack": "Acknowledge", "hint_temp": "Temporary exception", "hint_filter": "Filter", "hint_cmd": "Commands", "hint_edit": "Edit",
        "loaded": "11 of 97 loaded", "report_lbl": "Report",
        "e_title": "Edit finding", "e_dirty": "Unsaved changes", "e_tpl": "Finding template", "e_tpl_ph": "Choose a template, e.g. [SECR] Private Key", "e_t": "Title", "e_sev": "Severity", "e_cat": "Category", "e_prio": "Priority", "e_own": "Owner",
        "e_desc": "Description", "e_impact": "Impact", "e_recs": "Recommendations", "e_tech": "Technical details", "ai": "Improve wording with AI",
        "e_tech_ph": "Principal: …", "e_ev": "Evidence", "drop1": "Drop files or click to browse", "drop2": "PNG, JPG, PDF up to 10MB", "file": "iam-binding-owner.png",
        "e_exc": "Mark as temporary exception", "e_reason": "Exception reason", "e_reason_v": "Waiting for the deploy pipeline migration to finish; Owner is no longer needed after end of quarter.", "e_until": "Valid until", "e_until_v": "2026-12-31",
        "e_save": "Save", "e_cancel": "Cancel", "e_close": "Close", "e_hint": "Quick save",
        "e_desc_v": "The service account sa-deploy@acme-prod.iam.gserviceaccount.com is granted the Owner role at project level. This permission gives full control over every resource.",
        "e_impact_v": "A compromised service account lets an attacker take over the whole project, delete resources and access sensitive data.",
        "e_recs_v": "Remove the Owner role and define a custom role with least-privilege permissions\nEnable Workload Identity instead of static keys\nRun a quarterly access review",
        "e_tech_v": "Principal: sa-deploy@acme-prod.iam.gserviceaccount.com\nProject: acme-prod\nRole: roles/owner\nReference: Wiz portal",
        "p_q": "exclu", "p_all": "All", "p_pages": "Pages", "p_findings": "Findings", "p_actions": "Actions", "p_scope": "Scope", "p_nav": "Navigate", "p_open": "Open", "p_close": "Close", "p_pref": "Commands",
        "p_pages_items": [("governance", "Governance", "Exclusions and exceptions", "G M")],
        "p_find_hint": ["Temporary exception active", "Excluded from report"],
        "p_acts": [("Exclude", "EAPM-003", "E"), ("Exclude selected", "(2)", "Shift E"), ("Undo exclusion", "of CSPM-033", "U")],
        "o_title": "Overview", "o_meta": "payments-platform · version 2.1 · scan 01/11 to 28/11", "o_range": ["Latest version", "30 days", "Quarter"],
        "k_risk": "Risk score", "k_vs": "vs version 2.0", "k_vs2": "vs previous scan", "tier_lbl": {1: "Low", 2: "Medium", 3: "High", 4: "Critical"},
        "c_dist": "Severity distribution", "c_total": "Total", "c_cat": "Findings by category", "c_trend": "Risk trend by version", "c_target": "Target 40",
        "c_scans": "Scans due and overdue", "c_scans_sub": "4 products need attention", "c_feed": "Recent activity", "all_btn": "View all",
        "th": ["Product", "Owner", "Env", "Version", "Risk score", "Last scan", "Status", ""],
        "due": {"overdue": "Overdue", "none": "Never scanned", "due-month": "Due this month", "ok": "On track"}, "scan": "Scan",
        "feed": [("download", "38 findings imported from Wiz", "12 min ago"), ("check", "payments-platform version 2.0 published", "1 hour ago"),
                 ("scan", "customer-portal scan finished (3 exceptions excluded)", "Yesterday"), ("clock", "Temporary exception VULN-001 expires in 6 days", "Yesterday"),
                 ("pencil", "Roni Levi updated EAPM-003", "2 days ago")],
        "ver_short": "v",
    },
}

# ---------------------------------------------------------------- icons (24px grid, 1.5 stroke, round caps)
ICONS = {
    "dashboard": '<rect x="3.5" y="3.5" width="7" height="8" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="5" rx="1.5"/><rect x="13.5" y="11.5" width="7" height="9" rx="1.5"/><rect x="3.5" y="14.5" width="7" height="6" rx="1.5"/>',
    "report": '<path d="M14 3.5H7.5a1 1 0 0 0-1 1v15a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1V7z"/><path d="M14 3.5V7h3.5"/><path d="M9.5 12h5M9.5 15.5h5"/>',
    "products": '<path d="M12 3.5l8 4.2v8.6l-8 4.2-8-4.2V7.7z"/><path d="M4 7.7l8 4.3 8-4.3M12 12v8.5"/>',
    "governance": '<path d="M12 3.5l7 2.8v5.4c0 4.2-2.9 7.3-7 8.8-4.1-1.5-7-4.6-7-8.8V6.3z"/><path d="M9 12l2.2 2.2L15.2 10"/>',
    "library": '<rect x="4.5" y="4.5" width="4" height="15" rx=".8"/><rect x="10.5" y="4.5" width="4" height="15" rx=".8"/><rect x="16.2" y="5.2" width="3.6" height="14" rx=".8" transform="rotate(-12 18 12.2)"/>',
    "admin": '<circle cx="12" cy="12" r="3"/><path d="M12 3.5v2.2M12 18.3v2.2M3.5 12h2.2M18.3 12h2.2M6 6l1.6 1.6M16.4 16.4L18 18M18 6l-1.6 1.6M7.6 16.4L6 18"/>',
    "search": '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
    "bell": '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
    "check": '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    "x": '<path d="M6 6l12 12M18 6L6 18"/>',
    "chev-d": '<path d="M6 9.5l6 6 6-6"/>',
    "chev-r": '<path d="M9.5 6l6 6-6 6"/>',
    "download": '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14"/>',
    "pencil": '<path d="M4.5 19.5l1-4L16 5a2 2 0 0 1 3 3L8.5 18.5z"/><path d="M14.5 6.5l3 3"/>',
    "eye-off": '<path d="M4 4l16 16"/><path d="M10 6.2A9 9 0 0 1 12 6c4.5 0 8 3.5 9 6-.4 1-1.2 2.2-2.4 3.3M6.5 8C4.9 9.1 3.7 10.6 3 12c1 2.5 4.5 6 9 6 1.3 0 2.5-.3 3.5-.8"/>',
    "clock": '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
    "copy": '<rect x="8.5" y="8.5" width="11" height="11" rx="1.5"/><path d="M15.5 8.5V5.5a1 1 0 0 0-1-1h-9a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h3"/>',
    "external": '<path d="M13 5h6v6M19 5l-8 8M17 14v4.5a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1h4.5"/>',
    "dots": '<circle cx="5.5" cy="12" r="1.1"/><circle cx="12" cy="12" r="1.1"/><circle cx="18.5" cy="12" r="1.1"/>',
    "up": '<path d="M12 19V5M6 11l6-6 6 6"/>',
    "down": '<path d="M12 5v14M6 13l6 6 6-6"/>',
    "minus": '<path d="M6 12h12"/>',
    "upload": '<path d="M12 16V5M7.5 9.5L12 5l4.5 4.5M5 19.5h14"/>',
    "sparkle": '<path d="M11 4l1.6 4.4L17 10l-4.4 1.6L11 16l-1.6-4.4L5 10l4.4-1.6z"/><path d="M18 15v4M16 17h4"/>',
    "sliders": '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
    "scan": '<path d="M4 8V5.5a1 1 0 0 1 1-1H8M16 4.5h3a1 1 0 0 1 1 1V8M20 16v2.5a1 1 0 0 1-1 1h-3M8 19.5H5a1 1 0 0 1-1-1V16"/><path d="M4 12h16"/>',
    "alert": '<path d="M12 4l9 15.5H3z"/><path d="M12 10v4M12 17v.01"/>',
    "calendar": '<rect x="4" y="5.5" width="16" height="14" rx="1.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
    "image": '<rect x="4" y="5" width="16" height="14" rx="1.5"/><circle cx="9" cy="10" r="1.5"/><path d="M5 17l4.5-4.5 3 3L15 13l4 4"/>',
    "enter": '<path d="M19 6v6a1 1 0 0 1-1 1H6M10 8.5L5.5 13 10 17.5"/>',
    "panel": '<rect x="3.5" y="4.5" width="17" height="15" rx="1.5"/><path d="M9 4.5v15"/>',
    "updown": '<path d="M8 9.5l4-4 4 4M8 14.5l4 4 4-4"/>',
    "sort": '<path d="M12 5v14M7 14l5 5 5-5"/>',
    "shield": '<path d="M12 3.5l7 2.8v5.4c0 4.2-2.9 7.3-7 8.8-4.1-1.5-7-4.6-7-8.8V6.3z"/>',
    "file": '<path d="M14 3.5H7.5a1 1 0 0 0-1 1v15a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1V7z"/><path d="M14 3.5V7h3.5"/>',
    "layers": '<path d="M12 4l8.5 4.5L12 13 3.5 8.5z"/><path d="M3.5 12.5L12 17l8.5-4.5M3.5 16.5L12 21l8.5-4.5"/>',
    "arrow": '<path d="M5 12h14M13 6l6 6-6 6"/>',
    "tag": '<path d="M4 4h7.5l8.5 8.5-7.5 7.5L4 11.5z"/><circle cx="8.5" cy="8.5" r="1.2"/>',
}


def icon(name, cls="", flip=False):
    c = "i" + (" " + cls if cls else "") + (" i-dir" if flip else "")
    return f'<svg class="{c}" viewBox="0 0 24 24" aria-hidden="true">{ICONS[name]}</svg>'


def kbd(*keys):
    return '<span class="kbd-seq">' + "".join(f'<kbd class="kbd">{k}</kbd>' for k in keys if k) + "</span>"


def owner_initials(lang, idx):
    n = OWNERS[lang][idx]
    parts = n.split()
    return parts[0][0] + parts[1][0] if lang == "he" else parts[0][0] + parts[1][0]


# ---------------------------------------------------------------- shell
def sidebar(t, active):
    items = ["dashboard", "report", "products", "governance", "library"]
    out = ['<aside class="sidebar">',
           f'<div class="sb-brand"><div class="sb-logo">{icon("shield")}</div><div class="sb-name"><b>CSPM</b><span>{t["brand_sub"]}</span></div>'
           f'<button class="btn btn-ghost btn-icon btn-sm sb-collapse" title="{t["collapse"]}" aria-label="{t["collapse"]}">{icon("panel")}</button></div>',
           '<nav class="sb-nav" aria-label="main">']
    for i, (ic, label) in enumerate(zip(items, t["nav"])):
        badge = ""
        if i == 0:
            badge = '<span class="count-badge alert" title="1">1</span>'
        if i == 1:
            badge = '<span class="count-badge accent">97</span>'
        cur = ' aria-current="page"' if i == active else ""
        out.append(f'<a class="sb-item{" active" if i == active else ""}" href="#"{cur}>{icon(ic)}<span>{label}</span>{badge}</a>')
    out.append('</nav><div class="sb-spacer"></div>')
    out.append(f'<div class="sb-sync"><div class="row1"><span class="pulse"></span>{t["sync"]}</div><div class="row2">{t["sync_t"]} · acme-prod</div></div>')
    out.append(f'<div class="sb-bottom"><a class="sb-item" href="#">{icon("admin")}<span>{t["admin"]}</span></a>'
               f'<a class="sb-profile" href="#"><span class="avatar avatar-md">{"דכ" if t["lang"] == "he" else "DC"}</span>'
               f'<span class="who"><b>{t["profile_name"]}</b><span>{t["profile_role"]}</span></span>{icon("updown")}</a></div>')
    out.append('</aside>')
    return "\n".join(out)


def topbar(t, mode):
    if mode == "overview":
        crumbs = f'<h1>{t["crumb_overview"]}</h1>'
        save = f'<span class="save-state"><span class="pulse"></span>{t["sync"]} · {t["sync_t"]}</span>'
        action = f'<button class="btn btn-primary">{icon("download")}{t["import"]}</button>'
    else:
        crumbs = (f'<span>{t["crumb_report"]}</span>{icon("chev-r", "", True)}<h1>{t["crumb_findings"]}</h1>')
        save = f'<span class="save-state">{icon("check")}{t["saved"]}</span>'
        action = f'<button class="btn btn-primary">{icon("download")}{t["export"]}</button>'
    return (f'<header class="topbar"><div class="crumbs">{crumbs}</div>'
            f'<button class="cmd-trigger">{icon("search")}<span class="lbl">{t["cmd_ph"]}</span>{kbd("Ctrl", "K")}</button>'
            f'<div class="top-actions">{save}<span class="bell"><button class="btn btn-ghost btn-icon" aria-label="notifications">{icon("bell")}</button>'
            f'<span class="count-badge alert">3</span></span>{action}</div></header>')


def substrip(t):
    parts = ['<div class="substrip"><nav class="stepper" aria-label="report steps">']
    for i, (s, m) in enumerate(zip(t["steps"], t["step_meta"])):
        cls = "done" if i == 0 else ("current" if i == 1 else "")
        no = icon("check") if i == 0 else str(i + 1)
        cur = ' aria-current="step"' if i == 1 else ""
        meta = f'<span class="meta">{m}</span>' if m else ""
        parts.append(f'<a class="step {cls}" href="#"{cur}><span class="no">{no}</span><span>{s}</span>{meta}</a>')
        if i < 3:
            parts.append(f'<span class="step-sep">{icon("chev-r", "", True)}</span>')
    parts.append('</nav>')
    parts.append(f'<div class="ctx"><b>{t["client"]}</b><span class="div"></span><span class="mono">GCP · prod, preprod</span><span class="div"></span>'
                 f'<span>{t["ver"]}</span><span class="badge badge-warn">{t["draft"]}</span>'
                 f'<span class="tier-badge tier-3">{t["risk_lbl"]} <span class="num">47</span></span></div></div>')
    return "".join(parts)


def statusbar(t):
    h = lambda keys, label: f'<span class="hint">{kbd(*keys)}{label}</span>'
    return ('<footer class="statusbar">'
            + h(("J", "K"), t["hint_nav"]) + h(("X",), t["hint_sel"]) + h(("Enter",), t["hint_edit"])
            + h(("E",), t["hint_excl"]) + h(("D",), t["hint_ack"]) + h(("T",), t["hint_temp"])
            + h(("/",), t["hint_filter"]) + h(("Ctrl", "K"), t["hint_cmd"])
            + f'<span class="end"><span class="num">{t["loaded"]}</span></span></footer>')


# ---------------------------------------------------------------- findings screen
def level_glyph(sev):
    n = {"critical": 4, "high": 3, "medium": 2, "low": 1, "info": 0}[sev]
    rects = "".join(f'<rect class="{"f" if k < n else ""}" x="{0.5 + k * 3.5}" y="{14 - (4 + k * 3)}" width="2.5" height="{4 + k * 3}" rx=".6"/>' for k in range(4))
    return f'<svg class="lvl" viewBox="0 0 14 14" aria-hidden="true">{rects}</svg>'


def filterbar(t):
    sev = "".join(f'<button class="chip sev-{s}" aria-pressed="false"><span class="dot"></span>{t["sev"][s]}<span class="n">{SEV_COUNTS[s]}</span></button>' for s in SEV_ORDER)
    cats = "".join(f'<button class="chip chip-code" aria-pressed="false">{c}<span class="n">{n}</span></button>' for c, n in CATS)
    return (f'<div class="filterbar" role="search"><div class="search">{icon("search")}<input class="input" placeholder="{t["filter_ph"]}" aria-label="{t["filter_ph"]}"><kbd class="kbd">/</kbd></div>'
            f'<span class="fb-div"></span><button class="chip on" aria-pressed="true">{t["all"]}<span class="n">{TOTAL}</span></button>{sev}'
            f'<span class="fb-div"></span>{cats}'
            f'<button class="btn btn-sm more">{icon("sliders", "i-sm")}{t["more_filters"]}</button></div>')


def bulkbar(t):
    return (f'<div class="bulkbar" role="toolbar"><span class="sel"><span class="num">{len(CHECKED)}</span> {t["sel"]}</span>'
            f'<button class="btn btn-sm">{icon("eye-off", "i-sm")}{t["b_excl"]}{kbd("E")}</button>'
            f'<button class="btn btn-sm">{icon("check", "i-sm")}{t["b_ack"]}{kbd("D")}</button>'
            f'<button class="btn btn-sm">{icon("clock", "i-sm")}{t["b_temp"]}{kbd("T")}</button>'
            f'<button class="btn btn-sm">{t["b_assign"]}{icon("chev-d", "i-sm")}</button>'
            f'<button class="btn btn-sm">{t["b_prio"]}{icon("chev-d", "i-sm")}</button>'
            f'<button class="btn btn-sm clr">{t["b_clear"]}{kbd("Esc")}</button></div>')


def rows(t):
    lang = t["lang"]
    out = []
    last = None
    shown = {s: sum(1 for f in FINDINGS if f[1] == s) for s in SEV_ORDER}
    for fid, sev, cat, title, state, own, pr in FINDINGS:
        if sev != last:
            out.append(f'<div class="group sev-{sev}"><span class="dot"></span><b>{t["sev"][sev]}</b><span class="of">{shown[sev]} {t["of"]} {SEV_COUNTS[sev]}</span></div>')
            last = sev
        cls = ["row", f"sev-{sev}"]
        if fid in CHECKED: cls.append("checked")
        if fid == ACTIVE: cls += ["active", "focus"]
        if state: cls.append("dim")
        badge = ""
        if state == "temp": badge = f'<span class="badge badge-warn">{icon("clock")}{t["state"]["temp"]}</span>'
        if state == "ack": badge = f'<span class="badge badge-info">{icon("check")}{t["state"]["ack"]}</span>'
        if state == "excluded": badge = f'<span class="badge badge-muted">{icon("eye-off")}{t["state"]["excluded"]}</span>'
        chk = f'<span class="check{" on" if fid in CHECKED else ""}">{icon("check")}</span>'
        hot = " hot" if pr == "P1" else ""
        out.append(f'<div class="{" ".join(cls)}" role="row" title="{title}">{chk}{level_glyph(sev)}<span class="id">{fid}</span>'
                   f'<span class="ttl"><span class="title">{title}</span></span><span class="st">{badge}</span>'
                   f'<span class="avatar" title="{OWNERS[lang][own]}">{owner_initials(lang, own)}</span><span class="pr{hot} num">{pr}</span></div>')
    out.append(f'<div class="more-row">{icon("down", "i-sm")}{t["load_more"].format(n=f"<span class=num>{TOTAL - len(FINDINGS)}</span>")}</div>')
    return "\n".join(out)


def list_pane(t, bulk=True):
    head = (f'<div class="list-head"><span class="check">{icon("minus")}</span><span></span><span>{t["h_id"]}</span>'
            f'<span class="sortable">{t["h_title"]} <span class="subtle">·</span> {t["sort_sev"]}{icon("sort")}</span><span>{t["h_state"]}</span><span></span><span style="text-align:end">{t["h_pr"]}</span></div>')
    total = TOTAL
    dist = "".join(f'<i class="sev-{s}" style="flex:{SEV_COUNTS[s]}"></i>' for s in SEV_ORDER)
    wi = (f'<div class="whatif"><span class="lab">{icon("sparkle", "i-sm")}{t["whatif"].format(n=len(CHECKED))}</span>'
          f'<span class="flow num ltr"><span>47</span>{icon("arrow", "i-sm")}<b>42</b></span>{delta(-5, "")}</div>') if bulk else ""
    foot = (f'<div class="list-foot">{wi}<div class="hdr"><span>{t["dist"]}</span><span><b class="num">{len(FINDINGS)}</b> / <span class="num">{total}</span> {t["showing"]}</span></div>'
            f'<div class="distbar">{dist}</div></div>')
    return (f'<section class="listpane" aria-label="findings">{bulkbar(t) if bulk else ""}{head}<div class="list">{rows(t)}</div>{foot}</section>')


def detail_pane(t):
    lang = t["lang"]
    f = FINDINGS[0]
    tabs = "".join(
        f'<a class="tab{" on" if i == 0 else ""}" href="#">{lab}' + (f'<span class="count-badge">{c}</span>' if c else "") + '</a>'
        for i, (lab, c) in enumerate(zip(t["tabs"], t["tab_counts"])))
    recs = "".join(f'<li class="{"done" if d else ""}"><span class="check{" on" if d else ""}">{icon("check")}</span><span>{r}</span></li>' for r, d in zip(t["recs"], t["recs_done"]))
    kv_vals = ["sa-deploy@acme-prod.iam.gserviceaccount.com", "acme-prod", "roles/owner"]
    kv = "".join(f'<dt class="ltr">{k}</dt><dd>{v}</dd>' for k, v in zip(t["kv_keys"], kv_vals))
    kv += f'<dt class="ltr">{t["ref"]}</dt><dd><a href="#">{t["ref_val"]}{icon("external", "i-sm")}</a></dd>'
    assign = (f'<span class="avatar">{owner_initials(lang, 0)}</span>{OWNERS[lang][0]}')
    return f'''<section class="detail" aria-label="finding detail">
<div class="d-head">
  <div class="d-top"><span class="sev-chip sev-critical">{t["sev"]["critical"]}</span><span class="id sev-critical">{f[0]}</span>
    <span class="badge badge-muted"><span class="mono">{f[2]}</span> · {t["cat_lbl"][f[2]]}</span>
    <button class="btn btn-ghost btn-icon btn-sm" title="{t["copy"]}" aria-label="{t["copy"]}">{icon("copy")}</button>
    <div class="nav"><span class="pos num ltr">1 / {TOTAL}</span><button class="btn btn-sm" aria-label="prev">{icon("up", "i-sm")}{kbd("K")}</button><button class="btn btn-sm" aria-label="next">{icon("down", "i-sm")}{kbd("J")}</button></div></div>
  <h2 class="d-title">{f[3]}</h2>
  <div class="d-actions">
    <button class="btn">{icon("pencil")}{t["edit"]}{kbd("Enter")}</button>
    <div class="split"><button class="btn">{icon("eye-off")}{t["dismiss"]}{kbd("E")}</button><button class="btn" aria-label="menu" aria-haspopup="menu">{icon("chev-d", "i-sm")}</button></div>
    <button class="btn">{icon("check")}{t["ackbtn"]}{kbd("D")}</button>
    <span class="grow"></span>
    <button class="btn btn-icon" aria-label="{t["more"]}" title="{t["more"]}">{icon("dots")}</button>
  </div>
  <div class="metastrip">
    <div class="cell"><span class="k">{t["meta"][0]}</span><span class="v">{assign}</span></div>
    <div class="cell"><span class="k">{t["meta"][1]}</span><span class="v"><span class="badge badge-bad"><span class="mono">P1</span></span>{t["prio_urgent"]}</span></div>
    <div class="cell"><span class="k">{t["meta"][2]}</span><span class="v"><span class="badge badge-ok">{t["status_open"]}</span></span></div>
    <div class="cell"><span class="k">{t["meta"][3]}</span><span class="v mono ltr">01/11/2026</span></div>
    <div class="cell"><span class="k">{t["meta"][4]}</span><span class="v num">{t["contrib"]}</span></div>
  </div>
  <div class="tabs" role="tablist">{tabs}</div>
</div>
<div class="d-body sev-critical">
  <div class="sec"><h3>{icon("file")}{t["s_desc"]}</h3><p>{t["desc"]}</p></div>
  <div class="sec"><h3>{icon("alert")}{t["s_impact"]}</h3><div class="callout"><p>{t["impact"]}</p></div></div>
  <div class="sec"><h3>{icon("check")}{t["s_recs"]} <span class="num subtle">1/3</span></h3><ul class="checklist">{recs}</ul></div>
  <div class="sec"><h3>{icon("tag")}{t["s_tech"]}</h3><dl class="kv">{kv}</dl></div>
</div>
</section>'''


def findings_main(t):
    return f'''<main class="main">
{topbar(t, "report")}
{substrip(t)}
{filterbar(t)}
<div class="split-view">{list_pane(t)}{detail_pane(t)}</div>
{statusbar(t)}
</main>'''


# ---------------------------------------------------------------- overlays
def edit_overlay(t):
    sev_dot = '<span class="chip sev-critical" style="border:0;padding:0;block-size:auto"><span class="dot"></span></span>'
    def ta(lbl, val, rows_=3, ai=True):
        mh = {2: 56, 3: 78}.get(rows_, 78)
        aib = f'<button class="ai-btn" type="button">{icon("sparkle")}{t["ai"]}</button>' if ai else ""
        return f'<div class="field"><label>{lbl}{aib}</label><textarea class="textarea" rows="{rows_}" style="block-size:{mh}px;min-block-size:0;resize:none">{val}</textarea></div>'
    ltr = "ltr"
    return f'''<div class="scrim"></div>
<aside class="slideover" role="dialog" aria-modal="true" aria-label="{t["e_title"]}">
  <div class="so-head"><h2>{t["e_title"]}</h2><span class="id">EAPM-003</span><span class="dirty">{t["e_dirty"]}</span>
    <button class="btn btn-ghost btn-icon btn-sm" aria-label="{t["e_close"]}">{icon("x")}</button></div>
  <div class="so-body">
    <div class="tpl">{icon("layers")}<b>{t["e_tpl"]}</b><span>{t["e_tpl_ph"]}</span>{kbd("Ctrl", "T")}</div>
    <div class="field"><label><span>{t["e_t"]}<span class="req">*</span></span></label><input class="input is-focus ltr" style="text-align:start" value="Service account with Owner role on project is not restricted"></div>
    <div class="grid4">
      <div class="field"><label>{t["e_sev"]}</label><div class="select"><span class="chip sev-critical" style="border:0;padding:0;color:var(--text);gap:8px"><span class="dot"></span>{t["sev"]["critical"]}</span>{icon("chev-d", "i-sm")}</div></div>
      <div class="field"><label>{t["e_cat"]}</label><div class="select"><span class="mono">EAPM</span>{icon("chev-d", "i-sm")}</div></div>
      <div class="field"><label>{t["e_prio"]}</label><div class="select"><span class="mono">P1</span>{icon("chev-d", "i-sm")}</div></div>
      <div class="field"><label>{t["e_own"]}</label><div class="select"><span style="display:flex;gap:6px;align-items:center;min-width:0"><span class="avatar" style="inline-size:18px;block-size:18px">{owner_initials(t["lang"], 0)}</span>{OWNERS[t["lang"]][0].split()[0]}</span>{icon("chev-d", "i-sm")}</div></div>
    </div>
    {ta(t["e_desc"], t["e_desc_v"], 2)}
    {ta(t["e_impact"], t["e_impact_v"], 2)}
    {ta(t["e_recs"], t["e_recs_v"], 3)}
    <div class="field"><label>{t["e_tech"]}</label><textarea class="textarea mono ltr" style="font-size:12px;block-size:90px;min-block-size:0;resize:none" rows="4">{t["e_tech_v"]}</textarea></div>
    <div class="field drop"><label>{t["e_ev"]}</label><div class="drop2">
      <div class="dropzone"><span class="ic">{icon("upload")}</span><div><b>{t["drop1"]}</b><span>{t["drop2"]}</span></div></div>
      <div class="filechip">{icon("image")}<span class="fn"><span class="mono ltr">{t["file"]}</span><span class="sz ltr">142 KB</span></span><button class="btn btn-ghost btn-icon btn-sm" aria-label="remove">{icon("x", "i-sm")}</button></div></div></div>
    <div class="exception"><div class="top"><span class="check on">{icon("check")}</span>{icon("clock")}<span>{t["e_exc"]}</span>
      <span class="untl"><span class="muted">{t["e_until"]}</span><span class="input" style="display:flex;align-items:center;justify-content:space-between;inline-size:150px"><span class="mono ltr">{t["e_until_v"]}</span>{icon("calendar", "i-sm")}</span></span></div>
      <div class="field"><label>{t["e_reason"]}</label><textarea class="textarea" rows="2" style="block-size:56px;min-block-size:0;resize:none">{t["e_reason_v"]}</textarea></div></div>
  </div>
  <div class="so-foot"><button class="btn btn-primary">{t["e_save"]}{kbd("Ctrl", "Enter")}</button><button class="btn">{t["e_cancel"]}{kbd("Esc")}</button><span class="grow"></span>
    <span class="hint">{icon("check", "i-sm")}{t["saved"]}</span></div>
</aside>'''


def mark(text, q):
    return text.replace(q, f"<mark>{q}</mark>", 1)


def palette_overlay(t):
    q = t["p_q"]
    he = t["lang"] == "he"
    pages = ""
    for ic, area, label, seq in t["p_pages_items"]:
        a, b = label.split(" ", 1) if False else (label, "")
        shown = mark(label, q if he else "xclu") if he else label.replace("Exclu", "<mark>Exclu</mark>", 1)
        pages += (f'<div class="pal-item active"><span class="pi-main">{icon(ic)}<span class="sub">{area}</span>{icon("chev-r", "i-sm", True)}<span>{shown}</span></span>'
                  f'<span class="end">{kbd(*seq.split())}{kbd("Enter")}</span></div>')
    finds = ""
    for (fid, title, st, label) in [("VULN-001", FINDINGS[3][3], "temp", t["p_find_hint"][0]), ("CSPM-033", FINDINGS[7][3], "excluded", t["p_find_hint"][1])]:
        bd = (f'<span class="badge badge-warn">{icon("clock")}{t["state"]["temp"]}</span>' if st == "temp" else f'<span class="badge badge-muted">{icon("eye-off")}{t["state"]["excluded"]}</span>')
        finds += (f'<div class="pal-item"><span class="pi-main">{icon("file")}<span class="id">{fid}</span><span class="ttl">{title}</span></span>'
                  f'<span class="end">{bd}</span></div>')
    acts = ""
    for lab, tgt, key in t["p_acts"]:
        shown = mark(lab, q) if he else lab.replace("Exclu", "<mark>Exclu</mark>", 1).replace("Undo exclusion", "Undo <mark>exclu</mark>sion")
        if not he and lab == "Undo exclusion":
            shown = "Undo <mark>exclu</mark>sion"
        tg = f'<span class="id id-flat">{tgt}</span>' if re.match(r"^[A-Z]{4}-\d+$", tgt) else f'<span class="sub">{tgt}</span>'
        if tgt.startswith("of ") or tgt.startswith("של "):
            pre, idv = tgt.split(" ", 1)
            tg = f'<span class="sub">{pre}</span><span class="id id-flat">{idv}</span>'
        ic = "eye-off" if "E" in key and "U" not in key else "up"
        acts += (f'<div class="pal-item"><span class="pi-main">{icon(ic if key != "U" else "x")}<span>{shown}</span>{tg}</span><span class="end">{kbd(*key.split())}</span></div>')
    scopes = "".join(f'<button class="chip{" on" if i == 0 else ""}">{lab}</button>' for i, lab in enumerate([t["p_all"], t["p_pages"], t["p_findings"], t["p_actions"]]))
    return f'''<div class="scrim"></div>
<div class="palette" role="dialog" aria-modal="true" aria-label="{t["cmd_ph"]}">
  <div class="pal-input">{icon("search")}<div class="q"><span>{q}</span><span class="caret"></span></div>{kbd("Esc")}</div>
  <div class="pal-scopes">{scopes}<span class="grow"></span><span class="hintx">{kbd(">")} {t["p_pref"]}</span></div>
  <div class="pal-list">
    <div class="pal-group"><span>{t["p_pages"]}</span><span class="num">1</span></div>{pages}
    <div class="pal-group"><span>{t["p_findings"]}</span><span class="num">2</span></div>{finds}
    <div class="pal-group"><span>{t["p_actions"]}</span><span class="num">3</span></div>{acts}
  </div>
  <div class="pal-foot"><span class="hint">{kbd("↑", "↓")}{t["p_nav"]}</span><span class="hint">{kbd("Enter")}{t["p_open"]}</span><span class="hint">{kbd("Esc")}{t["p_close"]}</span>
    <span class="end hint">{t["p_scope"]}: {kbd("Tab")}</span></div>
</div>'''


# ---------------------------------------------------------------- overview
def spark(vals, w=96, h=32, rtl=True):
    lo, hi = min(vals), max(vals)
    span = (hi - lo) or 1
    pts = []
    for i, v in enumerate(vals):
        x = 3 + i * (w - 6) / (len(vals) - 1)
        if rtl: x = w - x
        y = h - 4 - (v - lo) / span * (h - 8)
        pts.append((x, y))
    d = " ".join(f"{x:.1f},{y:.1f}" for x, y in pts)
    ex, ey = pts[-1]
    return f'<svg class="spark" width="{w}" height="{h}" viewBox="0 0 {w} {h}" aria-hidden="true"><polyline class="l" points="{d}"/><circle class="e" cx="{ex:.1f}" cy="{ey:.1f}" r="3"/></svg>'


def delta(n, t_vs, up_is_bad=True, unit=""):
    if n == 0:
        return '<span class="delta flat">' + icon("minus") + '0</span>'
    good = (n < 0) if up_is_bad else (n > 0)
    arrow = "down" if n < 0 else "up"
    sign = "−" if n < 0 else "+"
    return f'<span class="delta {"good" if good else "bad"}">{icon(arrow)}{sign}{abs(n)}{unit}</span>'


def line_chart(t, rtl):
    W, H = 475, 214
    padl, padr, padt, padb = 34, 14, 22, 30
    vs = [("1.0", 63), ("1.1", 58), ("2.0", 53), ("2.1", 47)]
    lo, hi = 30, 70
    def X(i):
        x = padl + i * (W - padl - padr - 40) / 3 + 20
        return (W - x) if rtl else x
    def Y(v): return padt + (hi - v) / (hi - lo) * (H - padt - padb)
    g = ""
    axis_x = W - padl + 8 if rtl else padl - 8
    anchor = "start" if rtl else "end"
    for v in (30, 40, 50, 60, 70):
        g += f'<line class="grid{" dash" if v != 30 else ""}" x1="{padr if rtl else padl}" x2="{W - padl if rtl else W - padr}" y1="{Y(v):.1f}" y2="{Y(v):.1f}"/>'
        g += f'<text x="{axis_x}" y="{Y(v) + 4:.1f}" text-anchor="{anchor}">{v}</text>'
    pts = [(X(i), Y(s)) for i, (_, s) in enumerate(vs)]
    line = " ".join(f"{x:.1f},{y:.1f}" for x, y in pts)
    area = line + f" {pts[-1][0]:.1f},{Y(lo):.1f} {pts[0][0]:.1f},{Y(lo):.1f}"
    tgt_y = Y(40)
    tlabel_x = (padr + 2) if rtl else (W - padr - 2)
    tg = (f'<line class="target" x1="{padr if rtl else padl}" x2="{W - padl if rtl else W - padr}" y1="{tgt_y:.1f}" y2="{tgt_y:.1f}"/>'
          f'<text class="tgt" x="{tlabel_x}" y="{tgt_y - 6:.1f}" text-anchor="{"start" if rtl else "end"}">{t["c_target"]}</text>')
    marks = ""
    for i, ((v, s), (x, y)) in enumerate(zip(vs, pts)):
        last = i == len(vs) - 1
        marks += f'<circle class="pt{" last" if last else ""}" cx="{x:.1f}" cy="{y:.1f}" r="{5 if last else 4}"/>'
        marks += f'<text class="val" x="{x:.1f}" y="{y - 11:.1f}" text-anchor="middle">{s}</text>'
        marks += f'<text x="{x:.1f}" y="{H - 8}" text-anchor="middle">v{v}</text>'
    return (f'<svg class="chart" viewBox="0 0 {W} {H}" role="img" aria-label="{t["c_trend"]}">{g}{tg}<polygon class="area" points="{area}"/>'
            f'<polyline class="line" points="{line}"/>{marks}</svg>')


def overview_main(t):
    rtl = t["dir"] == "rtl"
    series = {"risk": [63, 58, 53, 47], "critical": [9, 8, 8, 6], "high": [17, 19, 20, 23], "medium": [52, 49, 46, 41], "low": [14, 16, 18, 18]}
    deltas = {"critical": -2, "high": 3, "medium": -5, "low": 0}
    kp = [f'''<div class="card kpi risk tier-3"><div class="lbl">{t["k_risk"]}<span class="tier-badge tier-3" style="margin-inline-start:auto">{t["tier_lbl"][3]}</span></div>
      <div class="mid"><div class="val"><span class="big">47</span><span class="of ltr">/ 100</span></div>{spark(series["risk"], 120, 40, rtl)}</div>
      <div class="foot"><span style="display:flex;gap:8px;align-items:center">{delta(-6, "")}<span class="vs">{t["k_vs"]}</span></span></div></div>''']
    for s in ("critical", "high", "medium", "low"):
        kp.append(f'''<div class="card kpi sev-{s}"><div class="lbl"><span class="dot"></span>{t["sev"][s]}</div>
        <div class="mid"><div class="val"><span class="big">{SEV_COUNTS[s]}</span></div>{spark(series[s], 84, 34, rtl)}</div>
        <div class="foot"><span style="display:flex;gap:8px;align-items:center">{delta(deltas[s], "")}<span class="vs">{t["k_vs2"]}</span></span></div></div>''')
    stack = "".join(f'<i class="sev-{s}" style="flex:{SEV_COUNTS[s]}"></i>' for s in SEV_ORDER)
    legend = "".join(f'<div class="lr sev-{s}"><span class="dot"></span><span>{t["sev"][s]}</span><span class="num">{SEV_COUNTS[s]}</span><span class="pct">{SEV_COUNTS[s] / TOTAL * 100:.0f}%</span></div>' for s in SEV_ORDER)
    legend += f'<div class="lr tot"><span></span><span>{t["c_total"]}</span><span class="num">{TOTAL}</span><span class="pct">100%</span></div>'
    mx = max(n for _, n in CATS)
    cats = "".join(f'<div class="bar-row cap-split"><span class="cap" style="flex-direction:row;gap:8px;align-items:center"><span class="id id-flat">{c}</span><span>{t["cat_lbl"][c]}</span></span>'
                   f'<span class="bar-track"><i style="inline-size:{n / mx * 100:.0f}%"></i></span><span class="num">{n}</span></div>' for c, n in CATS)
    products = [
        ("payments-platform", 0, "prod", "2.1", 47, 3, "28/11/2026", "overdue"),
        ("internal-tools", 3, "dev", "1.0", 71, 4, "—", "none"),
        ("customer-portal", 0, "prod", "1.4", 22, 2, "14/11/2026", "due-month"),
        ("mobile-backend", 3, "prod", "1.2", 31, 2, "20/11/2026", "due-month"),
        ("data-lake", 2, "preprod", "3.0", 9, 1, "02/11/2026", "ok"),
        ("hr-system", 2, "prod", "2.3", 14, 1, "25/11/2026", "ok"),
    ]
    prod_owner = {"payments-platform": 0, "internal-tools": 1, "customer-portal": 0, "mobile-backend": 3, "data-lake": 2, "hr-system": 2}
    dcls = {"overdue": "badge-bad", "none": "badge-muted", "due-month": "badge-warn", "ok": "badge-ok"}
    dic = {"overdue": "alert", "none": "scan", "due-month": "calendar", "ok": "check"}
    trs = ""
    for name, _, env, ver, risk, tier, last, due in products:
        o = OWNERS[t["lang"]][prod_owner[name]]
        btn = (f'<button class="btn btn-sm{" btn-primary" if due == "overdue" else ""}">{icon("scan", "i-sm")}{t["scan"]}</button>' if due != "ok"
               else f'<button class="btn btn-sm btn-ghost">{icon("scan", "i-sm")}{t["scan"]}</button>')
        trs += (f'<tr class="{"over" if due == "overdue" else ""}"><td><a class="pname" href="#">{name}</a></td><td>{o}</td><td class="envc">{env}</td><td class="date">{t["ver_short"]}{ver}</td>'
                f'<td><span class="tier-badge tier-{tier}"><span class="num">{risk}</span>{t["tier_lbl"][tier]}</span></td><td class="date">{last}</td>'
                f'<td><span class="badge {dcls[due]}">{icon(dic[due])}{t["due"][due]}</span></td><td>{btn}</td></tr>')
    th = "".join(f"<th>{h}</th>" for h in t["th"])
    feed = "".join(f'<li><span class="ic">{icon(ic)}</span><div><div class="tx">{tx}</div><div class="tm">{tm}</div></div></li>' for ic, tx, tm in t["feed"])
    rng = "".join(f'<span class="{"on" if i == 0 else ""}">{r}</span>' for i, r in enumerate(t["o_range"]))
    return f'''<main class="main">
{topbar(t, "overview")}
<div class="page">
  <div class="page-head"><span class="meta mono ltr">{t["o_meta"] if t["lang"] == "en" else "payments-platform · v2.1 · 01/11–28/11"}</span><span class="grow"></span><div class="seg">{rng}</div></div>
  <section class="kpis">{"".join(kp)}</section>
  <section class="grid-3">
    <div class="card"><div class="card-h"><h3>{t["c_dist"]}</h3></div><div class="card-b"><div class="stack">{stack}</div><div class="legend">{legend}</div></div></div>
    <div class="card"><div class="card-h"><h3>{t["c_cat"]}</h3><span class="end sub num">{TOTAL}</span></div><div class="card-b"><div class="bars">{cats}</div></div></div>
    <div class="card"><div class="card-h"><h3>{t["c_trend"]}</h3><span class="end">{delta(-16, "")}</span></div><div class="card-b" style="padding-block:var(--space-2) var(--space-3)">{line_chart(t, rtl)}</div></div>
  </section>
  <section class="grid-2">
    <div class="card"><div class="card-h"><h3>{t["c_scans"]}</h3><span class="sub">{t["c_scans_sub"]}</span><span class="end"><button class="btn btn-sm btn-ghost">{t["all_btn"]}{icon("chev-r", "i-sm", True)}</button></span></div>
      <div style="overflow:hidden"><table class="tbl"><thead><tr>{th}</tr></thead><tbody>{trs}</tbody></table></div></div>
    <div class="card"><div class="card-h"><h3>{t["c_feed"]}</h3></div><ul class="feed">{feed}</ul></div>
  </section>
</div>
</main>'''


# ---------------------------------------------------------------- document
def doc(t, body, title, theme="dark", active=1):
    return f'''<!doctype html>
<html lang="{t["lang"]}" dir="{t["dir"]}" data-theme="{theme}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=1600">
<title>{title}</title>
<link rel="stylesheet" href="../../shared/fonts.css">
<link rel="stylesheet" href="command.css">
</head>
<body>
<div class="app">
{sidebar(t, active)}
{body}
</div>
</body>
</html>
'''


def write(name, html):
    (HERE / name).write_text(html, encoding="utf8")
    print("wrote", name)


he, en = T["he"], T["en"]
write("overview.html", doc(he, overview_main(he), "Overview - Command Center", active=0))
write("findings.html", doc(he, findings_main(he), "Findings - Command Center"))
write("findings-alt.html", doc(he, findings_main(he), "Findings (light) - Command Center", theme="light"))
write("findings-en.html", doc(en, findings_main(en), "Findings (EN) - Command Center"))
fm = findings_main(he)
write("edit.html", doc(he, fm.replace("</main>", "</main>" + edit_overlay(he)) , "Edit finding - Command Center"))
write("command.html", doc(he, fm.replace("</main>", "</main>" + palette_overlay(he)), "Command palette - Command Center"))

/* Shared realistic (fictional) sample data for all design directions.
   Hebrew UI text with English Wiz-style titles/IDs mixed in, as in the real app.
   Include with <script src="../../shared/data.js"></script> or paste the pieces you need. */
window.DATA = {
  report: {
    client: "חברת הדוגמה בע\"מ", cloud: "GCP", env: ["prod", "preprod"],
    consultant: "דנה כהן", team: "צוות אבטחת ענן", date: "30/11/2026",
    scanFrom: "01/11/2026", scanTo: "28/11/2026", version: "2.1", systemVersion: "1.8.0",
    risk: 47, riskTier: "red", status: "draft", savedAt: "12:16"
  },
  severityCounts: { critical: 6, high: 23, medium: 41, low: 18, info: 9 },
  categoryCounts: [
    { code: "CSPM", label: "תצורת ענן", n: 38 }, { code: "EAPM", label: "הרשאות עודפות", n: 24 },
    { code: "VULN", label: "חולשות", n: 19 }, { code: "SECR", label: "סודות חשופים", n: 8 },
    { code: "HSPM", label: "תצורת שרתים", n: 6 }, { code: "KSPM", label: "תצורת Kubernetes", n: 2 }
  ],
  kpiDelta: { critical: -2, high: +3, medium: -5, low: 0, risk: -6 },
  findings: [
    { id: "EAPM-003", sev: "critical", cat: "EAPM", title: "Service account with Owner role on project is not restricted", state: "", owner: "רוני לוי", priority: "P1",
      desc: "לחשבון השירות sa-deploy@acme-prod.iam.gserviceaccount.com מוקצה תפקיד Owner ברמת הפרויקט. הרשאה זו מאפשרת שליטה מלאה בכל המשאבים.",
      impact: "פגיעה בחשבון השירות מאפשרת לתוקף להשתלט על הפרויקט כולו, למחוק משאבים ולגשת למידע רגיש.",
      recs: ["להסיר את תפקיד Owner ולהגדיר תפקיד מותאם עם הרשאות מינימליות", "להפעיל Workload Identity במקום מפתחות סטטיים", "לבצע סקירת הרשאות רבעונית"],
      technical: ["Principal: sa-deploy@acme-prod.iam.gserviceaccount.com", "Project: acme-prod", "Role: roles/owner", "Reference: Wiz portal"] },
    { id: "SECR-001", sev: "critical", cat: "SECR", title: "Private key found in repository file", state: "", owner: "איתי שמש", priority: "P1",
      desc: "נמצא מפתח פרטי בקובץ deploy/keys/id_rsa בתוך מאגר הקוד. המפתח פעיל ומאפשר גישת SSH לשרתי הייצור.",
      impact: "כל מי שיש לו גישה לקוד יכול להתחבר לשרתי הייצור.", recs: ["לבטל את המפתח מיידית ולהנפיק מפתח חדש", "להעביר סודות ל-Secret Manager"],
      technical: ["Path: deploy/keys/id_rsa", "Repository: acme/infra", "Reference: Wiz portal"] },
    { id: "CSPM-014", sev: "high", cat: "CSPM", title: "VPC firewall rules should restrict MULTIPLE accesses", state: "", owner: "מיכל ברק", priority: "P2",
      desc: "נמצאו 14 כללי חומת אש המאפשרים גישה מכל כתובת (0.0.0.0/0) לפורטים רגישים.",
      impact: "חשיפת שירותים פנימיים לאינטרנט מגדילה את משטח התקיפה.", recs: ["להגביל את טווחי המקור לכתובות מורשות בלבד", "להשתמש ב-IAP לגישה ניהולית"],
      technical: ["Resources: fw-allow-ssh, fw-allow-rdp, fw-allow-db ועוד 11...", "Region: me-west1", "Subscriptions: acme-prod, acme-data"] },
    { id: "VULN-001", sev: "high", cat: "VULN", title: "Internet-facing container with a named vulnerability: log4j-core 2.14.1", state: "temp", owner: "אורי דהן", priority: "P2",
      desc: "בתמונת הקונטיינר payments-api:3.4 קיימת חולשת Log4Shell (CVE-2021-44228) וחשופה לאינטרנט.",
      impact: "הרצת קוד מרחוק ללא הזדהות.", recs: ["לשדרג ל-log4j-core 2.17.1 ומעלה", "לבנות מחדש את התמונה ולפרוס"],
      technical: ["Image: payments-api:3.4", "CVE: CVE-2021-44228", "Reference: Wiz portal"] },
    { id: "CSPM-021", sev: "high", cat: "CSPM", title: "Cloud Storage bucket allows public access to allUsers", state: "", owner: "מיכל ברק", priority: "P2",
      desc: "הדלי acme-exports-prod פתוח לקריאה לכל משתמש באינטרנט.", impact: "דליפת קבצי לקוחות.", recs: ["להפעיל Public Access Prevention", "להסיר את הקצאת allUsers"],
      technical: ["Bucket: acme-exports-prod", "Project: acme-prod"] },
    { id: "EAPM-011", sev: "medium", cat: "EAPM", title: "User has excessive permissions: roles/editor on folder", state: "ack", owner: "רוני לוי", priority: "P3",
      desc: "למשתמש dev.lead@acme.com מוקצה Editor ברמת התיקייה.", impact: "גישה רחבה מהנדרש.", recs: ["להחליף בתפקידים ייעודיים"],
      technical: ["Principal: dev.lead@acme.com", "Folder: engineering"] },
    { id: "HSPM-004", sev: "medium", cat: "HSPM", title: "SSH root login is enabled on host", state: "", owner: "איתי שמש", priority: "P3",
      desc: "בשרתים app-01..app-04 מופעלת התחברות root באמצעות SSH.", impact: "הגדלת סיכון להשתלטות.", recs: ["להגדיר PermitRootLogin no", "להשתמש בחשבון רגיל עם sudo"],
      technical: ["Hosts: app-01, app-02, app-03 ועוד 1...", "File: /etc/ssh/sshd_config"] },
    { id: "CSPM-033", sev: "medium", cat: "CSPM", title: "Kubernetes namespace without Pod Security Standards enforcement", state: "excluded", owner: "אורי דהן", priority: "P4",
      desc: "ב-12 מרחבי שמות לא מוגדר אכיפת Pod Security Standards.", impact: "הרצת פודים מורשים יתר על המידה.", recs: ["להוסיף תווית pod-security.kubernetes.io/enforce=baseline"],
      technical: ["Namespace: batch-jobs", "Cluster: gke-prod-1"] },
    { id: "VULN-007", sev: "low", cat: "VULN", title: "Aggregated vulnerabilities: 31 low-severity packages on 6 hosts", state: "", owner: "אורי דהן", priority: "P4",
      desc: "נמצאו 31 חולשות בדרגה נמוכה בחבילות מערכת ההפעלה.", impact: "סיכון נמוך, מצטבר.", recs: ["לעדכן חבילות בחלון התחזוקה הקרוב"], technical: ["Hosts: 6", "Packages: 31"] },
    { id: "CSPM-045", sev: "low", cat: "CSPM", title: "Default network exists in project", state: "", owner: "מיכל ברק", priority: "P4",
      desc: "ברשת ברירת המחדל קיימים כללי חומת אש פתוחים.", impact: "תצורה לא מחמירה.", recs: ["למחוק את רשת ברירת המחדל"], technical: ["Project: acme-sandbox"] },
    { id: "EOLM-002", sev: "info", cat: "VULN", title: "End-of-life operating system detected: Ubuntu 18.04", state: "", owner: "איתי שמש", priority: "P4",
      desc: "בשלושה שרתים פועלת מערכת הפעלה שתמיכתה הסתיימה.", impact: "אין עדכוני אבטחה.", recs: ["לשדרג ל-Ubuntu 22.04"], technical: ["Hosts: 3", "Reference: Wiz portal"] }
  ],
  products: [
    { name: "payments-platform", owner: "דנה כהן", env: "prod", version: "2.1", risk: 47, tier: "red", lastScan: "28/11/2026", due: "overdue" },
    { name: "customer-portal", owner: "רוני לוי", env: "prod", version: "1.4", risk: 22, tier: "orange", lastScan: "14/11/2026", due: "due-month" },
    { name: "data-lake", owner: "מיכל ברק", env: "preprod", version: "3.0", risk: 9, tier: "green", lastScan: "02/11/2026", due: "ok" },
    { name: "internal-tools", owner: "איתי שמש", env: "dev", version: "1.0", risk: 71, tier: "crimson", lastScan: "—", due: "none" }
  ],
  trend: [{ v: "1.0", s: 63 }, { v: "1.1", s: 58 }, { v: "2.0", s: 53 }, { v: "2.1", s: 47 }],
  recent: [
    { t: "לפני 12 דק'", text: "יובאו 38 ממצאים מ-Wiz (acme-prod)" },
    { t: "לפני שעה", text: "גרסה 2.0 של payments-platform פורסמה" },
    { t: "אתמול", text: "סריקה של customer-portal הסתיימה (3 חריגים מוחרגים)" }
  ],
  nav: ["סקירה", "דוח נוכחי", "מוצרים", "ממשל", "ספרייה", "ניהול"],
  steps: ["פרטים", "ממצאים", "סקירה", "ייצוא"]
};

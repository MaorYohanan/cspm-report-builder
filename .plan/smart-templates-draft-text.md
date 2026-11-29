# Smart templates: draft text, version 3 (after review)

**Status:** IMPLEMENTED 2026-11-16 in `static/js/src/config-fill.js` (approved by the user; the pe-subnet wording was dropped by user decision).
**Source:** findings of product `test`, v1.3 draft, plus the EOLM findings of the other products (all read-only).
64 findings in the draft, 52 already covered by a smart template (35 EAPM, 14 SECR, 3 "VPC MULTIPLE").
The 12 templates below cover the findings that still carry Wiz's raw English text.

## Review log (what was wrong in version 2, and what changed)

| # | Problem found in v2 | Fix in v3 |
|---|---|---|
| 1 | Singular wording ("החוק X מאפשר") breaks when the finding lists several rules. In this report CSPM-007 has 6 rules, CSPM-004 has 2 machines, CSPM-006 has 8 subnets. | Every description now opens with a plural-neutral lead and a colon list: "זוהו חוקי firewall ...: `<RESOURCES>`". It reads correctly for 1 or many. |
| 2 | Template 3 said "בכל פרוטוקול". The rule detail only says "all ports", so that was an unsupported claim. | Removed. |
| 3 | Template 4 said the rule opens all five ports. The rule flags "one or more" of them. | Now "לפחות אחד מהפורטים". |
| 4 | Template 1 mentioned only 0.0.0.0/0. The rule also covers `::/0` (IPv6). | Added `::/0`. |
| 5 | Template 10 described protected-mode as blocking outside connections "when no password is set". Real behaviour: it applies when no password **and** no explicit `bind` are set. | Corrected. |
| 6 | Template 8 asserted privilege escalation to root. The only source is Wiz's rule detail ("kernel exploitation vectors"). | Softened to what the source supports, and kept the "to verify" flag. Also added `modprobe -r`, because `install ... /bin/false` does not unload a module that is already loaded. |
| 7 | Template 7: removing Editor from the default service account can break other VMs that rely on it. Also `--scopes` is not the main control, IAM roles are. | Added a check for other users of the account and an IAM-roles line. |
| 8 | Template 12 (EOLM) was wrong about the data. The count in the old description is the number of Wiz items, not the number of components listed, and components can be libraries (`pkg:go/...`) or products (Ubuntu, Edge). Several subscriptions are possible. Some lines carry ", EOL date YYYY-MM-DD". | The description now uses the listed components, caps the list at 8 with "ועוד N", supports several subscriptions, and the recs separate libraries from OS / runtimes / applications. |
| 9 | Commands mixed with Hebrew mid-sentence (templates 8, 9) can scramble in the RTL PDF. | Every command now ends its line, nothing Hebrew after it. |
| 10 | Numbered lists in this file suggested numbers in the finding. | Stated below: the real recs are plain lines, like Private Key. |
| 11 | Placeholders inside commands (`<ZONE>`, `<PORT>`) looked like "missing data". | Defined below: only `<UPPERCASE>` values in the **תיאור** are filled from the finding; those inside commands are examples the team fills in. |
| 12 | Templates 4 and 5 match the existing VPC merge pattern (`VPC firewall rule(s) should restrict .+ access`). | Added the interaction note below. |
| 13 | Redis without a password was left open, but the recs never said to check whether someone already used it. | Added a "check for compromise" rec (templates 9 and 11). |
| 14 | IAP / Bastion advice without the one detail teams get wrong: IAP needs its own source range open. | Added `35.235.240.0/20` in template 4. |

## How to read this file

Each template has four parts, all in Hebrew:

| Part | Meaning |
|---|---|
| **תיאור** | What was found, filled in from the finding's data. |
| **השפעה** | What an attacker can do because of this. Written so a team lead understands it. |
| **המלצות** | Concrete steps in order. The real finding gets them as plain lines with no numbers, like `[SECR] Private Key`. |
| **נשלף מהממצא** | Which values come from the finding. |

Rules for the values:
- `<RESOURCES>`, `<REGION>`, `<SUBSCRIPTIONS>`, `<COUNT>`, `<COMPONENTS>` in the **תיאור** are filled from the finding's technical details.
  If one of them is missing, the popup leaves that finding alone (same rule as EAPM / SECR).
- `<RESOURCES>` is the "Resource:" line. If Wiz shortened it ("ועוד 3..."), the text keeps "ועוד 3".
- Placeholders inside **commands** (`<PORT>`, `<ZONE>`, `<NEW_SA>`...) are examples for the team to fill in. They are not "missing data". When the finding has exactly one resource, `<SUBNET>` / `<INSTANCE>` are filled with its name.
- The title stays exactly as Wiz wrote it, so product memory and exception rules still match by title. Matching is case-insensitive on the trimmed title.
- Exception line, used wherever an exception is realistic: **"אם יש צורך עסקי בכך, יש לציין את הסיבה ונשקול החרגה."**

**Interaction with the VPC merge (important):** the import already merges two or more VPC findings on the same firewall rule into "VPC firewall rules should restrict MULTIPLE accesses". Templates 4 and 5 have titles of the form "should restrict ... access", so if one rule trips both checks it is merged and the MULTIPLE template applies instead. Templates 1, 2 and 3 are never merged.

---

# A. VPC firewall (5 templates)

### 1. VPC firewall rule should not allow access from any IP
- **תיאור:** זוהו חוקי firewall המאפשרים גישה מכל כתובת IP (0.0.0.0/0 או ::/0): `<RESOURCES>`. כלומר, כל כתובת באינטרנט יכולה לנסות להתחבר למשאבים שהחוקים חושפים, בפורטים שהחוקים מאפשרים.
- **השפעה:** פתיחה לכל האינטרנט חושפת את השירות לסריקות אוטומטיות, לניסיונות ניחוש סיסמאות ולניצול פגיעויות ידועות. כל תוקף בעולם יכול לנסות, בלי גישה מוקדמת לרשת הארגון.
- **המלצות:**
  1. יש להחליף את מקור הגישה בטווחי ה-IP שבאמת צריכים גישה (כתובות הארגון, VPN או ה-Load Balancer).
  2. אם השירות מיועד לציבור (למשל אתר HTTP/HTTPS), יש לוודא שהוא מאחורי Load Balancer / WAF, ולהגביל את החוק לפורטים הנדרשים בלבד.
  3. אם יש צורך עסקי בכך, יש לציין את הסיבה ונשקול החרגה.
- **נשלף מהממצא:** שמות החוקים.
- **הערה למבקר:** בדוח הזה מסומן גם `allow-http-https-argocs-server`, שנראה כמו חשיפה מכוונת, ולכן שורת ההחרגה רלוונטית.

### 2. VPC firewall rule should allow access to specific private networks only
- **תיאור:** זוהו חוקי firewall המאפשרים גישה מכל הטווחים הפרטיים (10.0.0.0/8, 172.16.0.0/12 ו-192.168.0.0/16): `<RESOURCES>`. כלומר, הגישה פתוחה מכל מכונה ברשת הפנימית ולא רק ממכונות שצריכות אותה.
- **השפעה:** אם מכונה כלשהי ברשת נפרצת, התוקף יכול לגשת ממנה למשאבים האלה ולהתקדם הלאה ברשת (תנועה לרוחב). ככל שהטווח רחב יותר, יותר מכונות יכולות לשמש נקודת פתיחה לתוקף.
- **המלצות:**
  1. יש לבדוק אילו מכונות או subnets צריכים גישה בפועל, ולהגדיר אותם בלבד כמקור (source ranges, network tags או service accounts).
  2. אם נדרשת גישה מכל הרשת הפנימית, יש לציין את הסיבה ונשקול החרגה.
- **נשלף מהממצא:** שמות החוקים.

### 3. VPC firewall rule should allow access over specific ports only
- **תיאור:** זוהו חוקי firewall המאפשרים גישה בכל הפורטים: `<RESOURCES>`. כלומר, הגישה פתוחה גם לפורטים שהשירות לא צריך.
- **השפעה:** כל שירות שרץ על המכונות, כולל שירותי ניהול ובסיסי נתונים שלא נועדו לגישה מבחוץ, נגיש למי שמגיע לחוק. תוקף יכול למצוא שירות חלש או לא מוגן ולהיכנס דרכו.
- **המלצות:**
  1. יש לבדוק באילו פורטים השירות באמת מקבל חיבורים, ולהגדיר בחוק רק אותם (`--allow tcp:<PORT>`).
  2. יש להגביל גם את המקור (source ranges) למי שצריך גישה.
  3. אם יש צורך עסקי בפתיחת כל הפורטים, יש לציין את הסיבה ונשקול החרגה.
- **נשלף מהממצא:** שמות החוקים.

### 4. VPC firewall rule should restrict access over uncommon ports
The Wiz title is misleading: the rule detail lists database and RDP ports, so the text says so.
- **תיאור:** זוהו חוקי firewall המאפשרים גישה לפחות לאחד מהפורטים של בסיסי נתונים ושל RDP: 1433 (SQL Server), 1521 (Oracle), 3306 (MySQL), 3389 (RDP) ו-5432 (PostgreSQL): `<RESOURCES>`.
- **השפעה:** פורטים אלה מיועדים לבסיסי נתונים ולשולחן עבודה מרוחק, ואינם אמורים להיות חשופים לרשת רחבה. תוקף שמגיע אליהם יכול לנסות ניחוש סיסמאות, לנצל פגיעויות ולהגיע ישירות לנתונים או לשליטה מלאה במכונה.
- **המלצות:**
  1. יש לסגור את הפורטים האלה, או להגביל אותם רק למכונות וכתובות שצריכות אותם.
  2. לגישה של אנשים (תחזוקה, ניהול) יש להעדיף VPN, IAP או Bastion במקום פתיחת הפורט. אם משתמשים ב-IAP, יש להתיר בחוק רק את טווח ה-IP שלו: 35.235.240.0/20.
  3. אם יש צורך עסקי בכך, יש לציין את הסיבה ונשקול החרגה.
- **נשלף מהממצא:** שמות החוקים. הפורטים כתובים בטקסט הקבוע, כי Wiz כותב אותם בשורת "Rule Detail".

### 5. VPC firewall rule should restrict VNC access (TCP - ports 5500, 5800 and 5900)
- **תיאור:** זוהו חוקי firewall המאפשרים גישה לפורטי VNC (TCP 5500, 5800 ו-5900): `<RESOURCES>`. VNC הוא פרוטוקול לשליטה גרפית מרחוק במכונה.
- **השפעה:** VNC נותן שליטה מלאה במסך ובמקלדת של המכונה. הוא בדרך כלל מוגן רק בסיסמה פשוטה, ולעיתים התעבורה אינה מוצפנת. מי שנכנס דרכו שולט במכונה כאילו ישב מולה.
- **המלצות:**
  1. יש לסגור את פורטים 5500, 5800 ו-5900 בחוקים.
  2. לגישה מרחוק יש להשתמש ב-IAP TCP forwarding, ב-SSH tunnel או ב-VPN.
  3. אם VNC חייב להישאר פתוח, יש להגביל אותו לכתובות ספציפיות, לציין את הסיבה ונשקול החרגה.
- **נשלף מהממצא:** שמות החוקים.

---

# B. Other CSPM (2 templates)

### 6. VPC subnet should have Private Google Access enabled
- **תיאור:** ב-subnets הבאים באזור `<REGION>` לא מופעל Private Google Access: `<RESOURCES>`. מכונות ב-subnet שאין להן כתובת IP חיצונית לא יכולות לגשת לשירותי Google (כמו Cloud Storage ו-API של GCP) דרך הרשת הפרטית.
- **השפעה:** כשאין Private Google Access, הצוותים נאלצים לתת למכונות כתובת חיצונית או להעביר את התעבורה דרך האינטרנט. זה מרחיב את החשיפה לאינטרנט, ומקשה להגביל את הגישה ל-API של Google לערוץ פרטי בלבד.
- **המלצות:**
  1. יש להפעיל Private Google Access בכל subnet שיש בו מכונות שפונות ל-API של Google, באמצעות הפקודה: `gcloud compute networks subnets update <SUBNET> --region=<REGION> --enable-private-ip-google-access`
  2. אם ב-subnet אין מכונות שצריכות גישה ל-API של Google, יש לציין זאת ונשקול החרגה.
- **נשלף מהממצא:** שמות ה-subnets והאזור. אם יש כמה אזורים, התיאור כותב "באזורים" ומפרט אותם.

### 7. Compute instance should not use the default Compute Engine service account with full API access
- **תיאור:** זוהו מכונות שרצות עם ה-service account של ברירת המחדל של Compute Engine, כשה-access scope שלהן הוא Full access to all Cloud APIs: `<RESOURCES>`.
- **השפעה:** אם תוקף משיג הרצת קוד על המכונה (למשל דרך פגיעות באפליקציה), הוא יכול לבקש מהמכונה token של ה-service account ולפעול מול שירותי GCP בהרשאות שלו. בפרויקטים רבים יש לחשבון ברירת המחדל הרשאת Editor על כל הפרויקט, ולכן פריצה של מכונה אחת עלולה להפוך לפריצה של הפרויקט כולו.
- **המלצות:**
  1. יש ליצור service account ייעודי לכל מכונה (או סוג מכונה) עם ההרשאות IAM שהיא צריכה בלבד.
  2. יש להחליף אותו במכונה (היא צריכה להיות כבויה) ולהגדיר scopes מצומצמים, באמצעות הפקודה: `gcloud compute instances set-service-account <INSTANCE> --zone=<ZONE> --service-account=<NEW_SA> --scopes=<MINIMAL_SCOPES>`
  3. יש לבדוק אילו הרשאות יש לחשבון ברירת המחדל בפרויקט, ולהסיר ממנו Editor רק אחרי שמוודאים שאף מכונה אחרת לא נשענת עליו.
  4. אם יש צורך עסקי בהרשאה המלאה, יש לציין את הסיבה ונשקול החרגה.
- **נשלף מהממצא:** שמות המכונות. ה-zone לא מופיע בממצא (רק ה-region), ולכן נשאר `<ZONE>` בפקודה כדוגמה.

---

# C. HSPM, host configuration (4 templates)

### 8. Ensure CopyFail2 and DirtyFrag vulnerable kernel modules are disabled
- **תיאור:** במכונות הבאות לא נחסמה האפשרות לטעון את מודולי הליבה esp4, esp6 ו-rxrpc, שבהם יש פגיעויות (CopyFail2 ו-DirtyFrag): `<RESOURCES>`.
- **השפעה:** פגיעות בליבה (kernel) ניתנת לניצול ממכונה שהתוקף כבר נכנס אליה, למשל דרך אפליקציה פגיעה או סיסמה גנובה. ניצול כזה עלול לתת לו שליטה רחבה בהרבה מההרשאות שקיבל בכניסה.
- **המלצות:**
  1. יש לעדכן את ה-kernel לגרסה שבה הפגיעויות תוקנו.
  2. עד העדכון, יש לחסום את טעינת המודולים באמצעות קובץ תחת `/etc/modprobe.d` עם השורות: install esp4 /bin/false, install esp6 /bin/false, install rxrpc /bin/false
  3. אם המודולים כבר טעונים, יש להסיר אותם באמצעות הפקודה: modprobe -r esp4 esp6 rxrpc
  4. esp4 ו-esp6 משמשים ל-IPsec, ולכן לפני החסימה יש לוודא שהמכונה לא משתמשת ב-IPsec.
- **נשלף מהממצא:** שמות המכונות.
- **לאימות:** הטקסט מבוסס רק על שורת "Rule Detail" של Wiz ועל שם הכלל. לא בדקתי את תיאור ה-CVE, ויש לאשר אותו לפני שמוסיפים את התבנית.

### 9. Check if CUPS browsed was installed and was active at least once
- **תיאור:** במכונות הבאות הותקן השירות cups-browsed (שירות לגילוי מדפסות ברשת), והוא פעל לפחות פעם אחת: `<RESOURCES>`.
- **השפעה:** השירות מקבל הודעות מהרשת, ונמצאו בו פגיעויות להרצת קוד מרחוק (למשל CVE-2024-47176). לשרת אין צורך בהדפסה, ולכן זהו משטח תקיפה מיותר שמאפשר לתוקף ברשת להריץ פקודות על המכונה.
- **המלצות:**
  1. יש להשבית את השירות באמצעות הפקודה: systemctl disable --now cups-browsed
  2. יש להסיר את החבילה (`apt remove cups-browsed`, או הפקודה המקבילה בהפצה).
  3. מאחר שהשירות פעל, יש לבדוק שלא נעשה בו שימוש חריג, למשל מדפסות לא מוכרות שהוגדרו במכונה.
  4. אם השירות נדרש, יש לעדכן אותו לגרסה האחרונה ולחסום UDP 631 ב-firewall, ולציין את הסיבה ונשקול החרגה.
- **נשלף מהממצא:** שמות המכונות.

### 10. Ensure Redis is in 'protected-mode'
- **תיאור:** בשרתי Redis במכונות הבאות מצב protected-mode כבוי: `<RESOURCES>`. מצב זה חוסם חיבורים מכתובות חיצוניות כשלא הוגדרו סיסמה ו-`bind` מפורש.
- **השפעה:** בלי protected-mode ובלי הגבלות רשת, כל מי שמגיע לפורט 6379 יכול לקרוא, לשנות ולמחוק את כל הנתונים ב-Redis. ידועה גם שיטת תקיפה שמנצלת את פקודת `CONFIG` כדי לכתוב קובץ למכונה (למשל מפתח SSH) ולקבל גישה אליה.
- **המלצות:**
  1. יש להפעיל `protected-mode yes` ולהגביל את `bind` לכתובת פנימית.
  2. יש לחסום את פורט 6379 ב-firewall, ולאפשר אותו רק למכונות שצריכות לגשת ל-Redis.
  3. אם ה-Redis הוא חלק ממוצר של יצרן, יש לוודא מול היצרן לפני שינוי, לציין זאת ונשקול החרגה.
- **נשלף מהממצא:** שמות המכונות.
- **הערה למבקר:** המכונה שסומנה בדוח היא `cma-checkpoint-mangement` (שרת ניהול של Check Point), שבו Redis כנראה מגיע מהיצרן, ולכן שורה 3 רלוונטית.

### 11. Ensure Redis is configured with a strong password
- **תיאור:** שרתי Redis במכונות הבאות פועלים ללא סיסמה (לא הוגדרו `requirepass`, `user` או `aclfile`), ולכן כל מי שמגיע אליהם יכול להתחבר בלי הזדהות: `<RESOURCES>`.
- **השפעה:** כל מי שמגיע לפורט 6379 מקבל גישה מלאה לנתונים ולפקודות הניהול, בלי להזדהות. אפשר לגנוב או למחוק נתונים, ולעיתים להשתמש בפקודות הניהול כדי להשתלט על המכונה.
- **המלצות:**
  1. יש להגדיר סיסמה חזקה (`requirepass`), או משתמשי ACL ייעודיים לכל אפליקציה.
  2. יש להגביל את הגישה לפורט 6379 למכונות שצריכות אותו בלבד.
  3. מאחר שהשירות היה פתוח, יש לבדוק שלא נכתבו במכונה מפתחות SSH או משימות cron לא מוכרים, ושלא נוספו או נמחקו מפתחות ב-Redis.
  4. אם ה-Redis הוא חלק ממוצר של יצרן, יש לוודא מול היצרן לפני שינוי, לציין זאת ונשקול החרגה.
- **נשלף מהממצא:** שמות המכונות.

---

# D. EOLM, end of life (1 template)

Data in the finding (checked against EOLM findings of four products): the technical details hold one line per component (`- Linux Ubuntu.`, `- OpenSSL.`, `- pkg:python/boto.`, sometimes with `, EOL date 2025-01-31`), then `Subscription: a, b`. The machines are **not** in the finding, so the text does not mention machines.

### 12. רכיבים בסוף חיים (End of Life)
- **תיאור:** במנויים `<SUBSCRIPTIONS>` זוהו `<COUNT>` רכיבים שהגיעו לסוף תמיכה (End of Life): `<COMPONENTS>`.
  - `<COUNT>` is the number of component lines, not the old Wiz item count.
  - `<COMPONENTS>` lists at most 8 names, then "ועוד N". The full list stays in the technical details.
  - One subscription is written "במנוי".
- **השפעה:** רכיב שהגיע לסוף תמיכה לא מקבל עוד עדכוני אבטחה. פגיעויות חדשות שיתגלו בו לא יתוקנו ויישארו ניתנות לניצול לאורך זמן, ובדרך כלל מתפרסמות פרטיהן ברבים.
- **המלצות:**
  1. ספריות (רכיבים שמופיעים כ-`pkg:...`): יש לעדכן את התלות בקוד לגרסה נתמכת ולבנות מחדש את ה-image או את האפליקציה.
  2. מערכות הפעלה, runtime ואפליקציות (למשל Ubuntu, Python, Edge): יש לשדרג לגרסה נתמכת, או לתכנן מיגרציה בהתאם ללוח הזמנים של היצרן.
  3. אם לא ניתן לשדרג כעת, יש לבודד את הרכיב (הגבלת גישת רשת) ולהקשיח אותו עד לשדרוג.
  4. אם יש צורך עסקי בכך, יש לציין את תוכנית המיגרציה ונשקול החרגה זמנית.
- **נשלף מהממצא:** המנויים, מספר הרכיבים ושמותיהם.

---

# Still open for the user

1. **Templates 8, 9, 10, 11:** they rely on Wiz's rule detail and public knowledge, not on your environment. Please confirm the facts, especially the CopyFail2 / DirtyFrag description in template 8.
2. **"הערה למבקר" lines:** they flag exception candidates (the Check Point Redis host) and stay in this file only, not in the finding text. Say so if you want them in the finding.
3. **Naming:** if you want a rule's title shown differently in the dropdown, say so. By default the dropdown shows Wiz's title and the finding keeps it.


---
---

# Version 4 (2026-11-24): govextra v2.0 draft — 8 findings without a smart template

**Status:** APPROVED by the user 2026-11-24, IMPLEMENTED, QA passed with notes (2 cycles); review round 3 (2026-11-25) implemented, QA in progress, awaiting merge approval — branch `feature/smart-templates-v4` (uncommitted). See the last section.
**Source:** product `govextra`, v2.0 **draft**, 37 findings (read from a COPY of `instance/app.db` incl. `-wal`/`-shm`; the real DB is never touched).
`planTemplates` already covers 29 of 37. The 8 below are not covered: CSPM-001, CSPM-002, CSPM-003, CSPM-004, VULN-001, EAPM-004, EAPM-014, EAPM-015.
CSPM-003 / CSPM-004 / VULN-001 and the unused-service-account case repeat across the user's other products (6 / 9 / 20 / 9 times), so every template must work for any product, not just govextra.

## Writing rules (unchanged from v3)
Plural-neutral lead with a colon list; plain-line recommendations; the finding title stays as Wiz wrote it; nothing is filled in unless it is in the finding or in the fixed text below. `<…>` is filled from the finding; `<…>` stays only inside commands (as in the existing templates).

## Link rules (user decisions 2026-11-24) — SUPERSEDED by review round 3: no link inside description / impact / recommendations, URLs only as technical `Reference:` lines (last section)
- Every place a v4 template refers to Wiz carries a link that comes FROM THE FINDING (never invented). If the finding has no such link, the Wiz mention is left out.
- An aggregated finding has ONE link that filters everything (built by `wiz-reference.js`, stored as the last technical line `Reference: <url>`). It exists only when the resource list was capped ("ועוד N…") — except EOLM, which always has it. So the "full list in Wiz" sentence is added **only when the finding has a `Reference:` line**; otherwise the sentence is omitted.
- Do NOT remove or change any reference/link in the EXISTING smart templates, even where Wiz is not mentioned.

## 1. Internet-facing container with a named vulnerability — CSPM-001
- **תיאור:** ב-`<TYPE>` הבא קונטיינר חשוף לאינטרנט משתמש ב-image המושפע מהפגיעות `<VULN_NAME>`, והפגיעות אומתה בזמן ריצה (Validated in Runtime): `<ENTITY>`. לפי Wiz, לא בהכרח הרכיב הפגיע עצמו חשוף החוצה. פרטי הפגיעות מופיעים ב-[Threat Center Advisory של Wiz](`<ADVISORY_URL>`).
  - `<ADVISORY_URL>` = the `wiz.io/boards/threat-center/…` link already inside the finding's own description (host must be wiz.io or *.wiz.io). If it is not there, drop the whole last sentence AND the Wiz mention in the recommendation, AND drop "לפי Wiz, " from the first sentence (user decision 2026-11-25: no Wiz mention without a link), so it reads "…: `<ENTITY>`. לא בהכרח הרכיב הפגיע עצמו חשוף החוצה."
  - **Known-vulnerability lookup (small table keyed by the vulnerability name; no entry → this extra sentence is omitted):**
    - `Broccoli2Shell`: "**Broccoli2Shell (CVE-2026-111497)** היא פגיעות קריטית בספריית הדחיסה Brotli: כתיבה מחוץ לגבולות הזיכרון ב-decoder. תוקף מרוחק ללא הזדהות יכול, כאשר האפליקציה או אחת התלויות שלה מפענחת מידע דחוס שבשליטתו (למשל בקשת HTTP), לגרום להשחתת זיכרון, לדליפת מידע, לקריסה ואף להרצת קוד בהרשאות התהליך. הפגיעות משפיעה, בין היתר, על Node.js, Bun, Envoy Proxy ו-Istio. ([Wiz Blog](https://www.wiz.io/blog/cve-2026-111497-brotli-rce-node-js))"
    - Source: Wiz blog https://www.wiz.io/blog/cve-2026-111497-brotli-rce-node-js (read 2026-11-24). Deliberately NOT stated: PoC / KEV status (sources disagree), fixed version numbers (they change).
- **השפעה:** תוקף מהאינטרנט עשוי לנצל את הפגיעות כדי לגשת לקונטיינר או למארח, להריץ פקודות ולדלוף מידע שנמצא בהם.
- **המלצות (ONE line only, user decision):**
  - לעדכן את ה-image לגרסה מתוקנת, לפי ההנחיות ב-[Advisory של Wiz](`<ADVISORY_URL>`), ולפרוס מחדש.

## 2. Internet-facing, sensitive data access, initial-access vulnerability — CSPM-002
- **תיאור:** המשאבים הבאים חשופים לאינטרנט ברמת חשיפה גבוהה, מחזיקים הרשאה לגישה לנתונים רגישים, ומכילים [פגיעות Initial Access](`<INITIAL_ACCESS_URL>`) ברמת חומרה קריטית/גבוהה: `<ENTITY>`. ייתכן שהאפליקציה הפגיעה עצמה אינה נגישה מהאינטרנט.
  - `<INITIAL_ACCESS_URL>` = the `docs.wiz.io/…#initial-access` link already inside the finding. If missing, write "פגיעות Initial Access" without a link.
- **השפעה:** תוקף יכול להשתמש בפגיעות ידועה כדי להריץ קוד על משאב חשוף, ומשם לנצל את ההרשאות שלו כדי להגיע לנתונים הרגישים. שילוב של חשיפה, הרשאות ופגיעות הופך פריצה אחת לדליפת מידע.
- **המלצות:**
  - לעדכן את הרכיבים הפגיעים ב-image ולפרוס מחדש. *(No "details are in Wiz" — the finding has no per-finding Wiz link.)*
  - לצמצם את הרשאות ה-service account / role של המשאב לנתונים הנדרשים בלבד.
  - עד התיקון, להגביל את החשיפה לאינטרנט.
  - לבדוק ב-audit logs גישה חריגה לנתונים הרגישים.
  - אם יש צורך עסקי בכך, יש לציין את הסיבה ונשקול החרגה.

## 3. Pod with a sensitive host mount — CSPM-003
- **תיאור:** ה-Pods הבאים מעלים (mount) ספרייה רגישה של מערכת ההפעלה של ה-node: `<RESOURCES>`. *(only if the finding has a `Reference:` line, append:)* הרשימה המלאה ב-[Wiz](`<REFERENCE_URL>`).
- **השפעה:** מי שמשיג הרצת קוד ב-Pod כזה מקבל גישה לקבצי ה-node. בהרשאת כתיבה הוא יכול לשנות קבצי מערכת, להשתלט על ה-node ולהתקדם משם בקלאסטר.
- **המלצות:**
  - לבדוק מי הבעלים של כל Pod (Deployment / DaemonSet / Job) ולמה נדרש ה-mount, באמצעות הפקודה: `kubectl get pod <POD> -n <NAMESPACE> -o jsonpath='{.spec.volumes[*].hostPath.path}'`
  - אם ה-mount אינו נחוץ, להסיר אותו מה-manifest של הבעלים (לא מה-Pod עצמו, שנוצר מחדש).
  - אם הוא נחוץ, להגדיר `readOnly: true` ולהגביל את `hostPath` לתת-ספרייה הנדרשת בלבד.
  - למניעה: PSS ברמת baseline אוסר `hostPath` ב-namespaces של האפליקציות.
  - רכיבי מערכת או ניטור של הקלאסטר יכולים להזדקק ל-mount בתכנון. במקרה כזה יש לוודא מול הספק, לציין זאת ונשקול החרגה.

## 4. Namespace without a PSS level — CSPM-004
- **תיאור:** ב-namespaces הבאים לא הוגדרה רמת [Pod Security Standards (PSS)](https://kubernetes.io/docs/concepts/security/pod-security-standards): `<RESOURCES>`. *(only if the finding has a `Reference:` line, append:)* הרשימה המלאה ב-[Wiz](`<REFERENCE_URL>`).
  - The kubernetes.io link is already in the finding's "Rule Detail" line; use it from there when present, else leave "Pod Security Standards (PSS)" unlinked.
- **השפעה:** בלי רמת PSS אפשר ליצור ב-namespace Pods עם הרשאות מופרזות (privileged, hostPath, host network). תוקף שמגיע ל-Pod כזה יכול לברוח ל-node ולהתקדם בקלאסטר.
- **המלצות (4 lines — the "system namespaces" line was DROPPED by user decision, system namespaces are filtered at import):**
  - לבדוק מה היה קורה לפני אכיפה, באמצעות הפקודה: `kubectl label --dry-run=server --overwrite ns <NAMESPACE> pod-security.kubernetes.io/enforce=baseline`
  - להגדיר ב-namespaces של האפליקציות את הרמה baseline במצב enforce, באמצעות הפקודה: `kubectl label --overwrite ns <NAMESPACE> pod-security.kubernetes.io/enforce=baseline`
  - enforce לא מפסיק Pods שרצים, אבל חוסם Pods חדשים שלא עומדים בתקן, למשל אחרי rollout. לכן כדאי להתחיל ב-`warn` ו-`audit`.
  - את התווית יש להוסיף גם ל-manifest של ה-namespace ב-IaC, כדי שלא תיעלם ב-deploy הבא.

## 5. Aggregated vulnerabilities — VULN-001
- **תיאור:** במנויים `<SUBSCRIPTIONS>` זוהו `<TOTAL>` פגיעויות ברמת חומרה גבוהה ומעלה (`<CRITICAL>` קריטיות ו-`<HIGH>` גבוהות) ב-`<N>` משאבים, ביניהם: `<first 5 names>` ועוד `<N-5>`. הרשימה המלאה בפרטים הטכניים.
- **השפעה:** פגיעויות ברמה גבוהה ומעלה ברכיבים שרצים בסביבה עלולות לאפשר לתוקף הרצת קוד, גניבת מידע או השבתת שירות. ככל שיש יותר פגיעויות ומשאבים, קשה יותר לתקן הכול ושטח התקיפה גדל.
- **המלצות:**
  - לתעדף: קודם הקריטיות, ובתוכן אלה עם Exploit ידוע, תיקון זמין ואימות בזמן ריצה. אפשר לסנן כך ב-[Wiz](`<REFERENCE_URL>`). *(No `Reference:` line → write "אפשר לסנן כך" without the Wiz mention, i.e. drop the last sentence.)*
  - לעדכן את הרכיבים הפגיעים, ובמיוחד את ה-base image המשותף, ולבנות ולפרוס מחדש. עדכון base image אחד מתקן הרבה פגיעויות בבת אחת.
  - משאבים שאינם בשימוש (למשל image ישן שאינו רץ) עדיף למחוק מאשר לתקן.
  - להוסיף סריקת פגיעויות ב-CI/CD שחוסמת פגיעויות Critical/High.
  - פגיעות ללא תיקון זמין: לציין זאת ונשקול החרגה.
- Only counts, resources and subscriptions are stated; the text claims nothing about exploit / fix / runtime for the counts.
- NOTE for the user (not for the code): the `Reference:` link filters on the subscription picked in the import box, not on the subscriptions listed in the finding. The user will check this; do not change `wiz-reference.js` for it.

## 6. Unused service account — EAPM `DELETE_PRINCIPAL` (service accounts only; user/group variants are NOT written: they do not occur in the data)
Extends the existing `gcp-sa` variant so it also covers findings with no role.
- **תיאור:** ה-service account `<SA>` אינו בשימוש לפי GCP IAM Recommender, ולכן ניתן למחוק אותו ללא פגיעה בפונקציונליות ובכך ליישם את עקרון ה-Least Privilege.
- **השפעה:** חשבון שירות שאינו בשימוש אינו מנוטר, ולכן שימוש בו על ידי תוקף (מפתח שדלף או התחזות) עלול לא להתגלות. הוא ממשיך להחזיק בהרשאות בפרויקט.
- **המלצות:**
  - *(only when `isGoogleDefaultSa(<SA>)`, FIRST bullets, user: "important note":)* מדובר ב-SA ברירת המחדל של גוגל - לא אמורים להשתמש בו אלא למטרות שאין ברירה
  - *(same condition:)* משאבים שנוצרו בלי service account מפורש עשויים להשתמש בו כברירת מחדל, ולכן יש לוודא זאת לפני השבתה.
  - לוודא שאין משאב שמוגדר איתו (מכונה, Cloud Run, Cloud Function, GKE node pool), ושאין עבודה תקופתית שרצה לעיתים רחוקות.
  - להשבית קודם, ולעקוב תקופה, באמצעות הפקודה: `gcloud iam service-accounts disable <SA>`
  - אחרי תקופת המעקב, למחוק באמצעות הפקודה: `gcloud iam service-accounts delete <SA>`
  - אפשר לשחזר חשבון שנמחק רק עד 30 יום.
  - אם ה-SA הוגדר ב-Terraform, למחוק אותו גם משם.
- The title stays as Wiz wrote it ("GCP excessive access for service account …").
- Reuse `isGoogleDefaultSa` in `template-fill.js` (compute, appspot, cloudservices, cloudbuild).

---

## Code / behaviour changes (besides the template text)

### A. Import: exclude UNUSED Google default service accounts (built-in, user decision 2026-11-24)
- Drop raw `excessiveAccessFindings` nodes when BOTH: remediation type is `DELETE_PRINCIPAL` AND the principal is a Google built-in default SA: ends with `-compute@developer.gserviceaccount.com`, `@cloudservices.gserviceaccount.com`, `@cloudbuild.gserviceaccount.com` or `@appspot.gserviceaccount.com` (the principal name may be the bare email or `projects/<p>/serviceAccounts/<email>`).
- Excessive-access (`DETACH_POLICY` / `REPLACE_POLICY`) findings of default SAs are KEPT as findings (they keep their existing "Google default SA" note).
- Custom SAs with `DELETE_PRINCIPAL` (e.g. EAPM-014 `argocd-gcp-logs@…`) are KEPT and get template 6.
- Must work in BOTH import paths in `wizi.js` (single query + bulk import) AND in the server-side pipeline scan (`backend/services/exclude_matching.py` mirrors the browser; BL-37 parity tests). Count the dropped items in the existing "סוננו {n} ממצאים" toast. Write it so the predicate is defined once per language and unit-tested.
- Expected on the govextra v2.0 data: EAPM-004 and EAPM-015 would no longer be imported; EAPM-014 stays; the 6 default-SA `DETACH_POLICY` findings stay.

### B. Cleaner `Principal:` technical line for service accounts (user decision)
Today the line is inconsistent: some findings show `Principal: projects/<project>/serviceAccounts/<email>`, others only `<email>`. New format for every service-account EAPM finding:
```
Principal: 608712777815-compute@developer.gserviceaccount.com
Project: dgt-gcp-cgov-p-govextra
```
- `Project:` only when the path carries a project; a bare email gets no `Project:` line (never guess).
- Both import paths (`wizi.js` ~line 1998 single, ~2926 bulk) AND the code that merges / de-duplicates `Principal:` lines (`wizi.js` ~1356, ~1539, ~4141, ~4255) must keep working; check what an aggregated multi-principal finding looks like.
- `template-fill.js` extraction must keep working for OLD saved findings (full path) and NEW ones (email + Project line).
- Groups / users / AWS roles are not changed.

### C. Namespace exclusion = ONE FILTER-PAGE RULE the user adds (NO code, NO DB writes by us)
Field "כותרת + משאב" (`title_resource`), operator Regex. Tested on the real data with `ExcludeMatcher` (15 of 20 namespaces dropped; kept: govextra, haryeda, mybenefits, default, backstage):
- title `PSS level|pod security level`, resource `^(kube-(system|public|node-lease)|gke-managed-.*|gke-gmp-system|gmp-system|gmp-public|gke-system|gke-connect|gatekeeper-system|aws-observability|amazon-cloudwatch|amazon-guardduty|wiz|dynatrace|splunk|argocd|external-secrets)$`
- The service-account filter rule that was discussed is NOT needed and must NOT be added: default SAs are handled by change A.
- Sources: Google "Policy Controller exclude namespaces" list, AWS EKS Fargate-logging doc (`aws-observability`), AWS CloudWatch add-on doc (`amazon-cloudwatch`), the user's own data (7 `gke-managed-*` names), and the user's extra list (wiz, dynatrace, splunk, argocd, external-secrets). `amazon-guardduty` is from general knowledge, not confirmed in a doc this session. `default` is deliberately NOT filtered.
- We only add a test that this rule JSON compiles in `ExcludeMatcher` and drops/keeps the expected names (guard for the documented values).
- **Pod findings (added 2026-11-25): use "כותרת + Namespace" (`title_namespace`) instead.** A pod finding such as "Pod should not be created with sensitive host file system mount" has the pod as its resource, so the rule above cannot filter it by namespace. The import now writes a `Namespace: <ns>[, <ns>...]` technical line for pod findings (parsed from `resource.providerId`, `.../pod/<namespace>/<pod>`; title and description stay unchanged) and the exclude list accepts a title + namespace pair rule, same operators as title + resource. Example: field "כותרת + Namespace", operator Regex, title `Pod should not be created with sensitive host`, namespace `^(kube-system|kube-public|kube-node-lease|gke-managed-.*|dynatrace|wiz)$`. Pods without an extractable namespace are never matched. For findings where the resource IS the namespace (this section) keep using `title_resource`.

## Test plan
1. **Real data:** run the real `planTemplates` on all 37 findings of the draft (copy of the DB): 37 of 37 covered.
2. **No invented data:** automated check that every name, number and URL in a template's output appears in the finding's own data or in the fixed text above (and the known-vulnerability table). Anything else fails.
3. **Links:** link present ⇔ the source link is in the finding; no `Reference:` line → no "הרשימה המלאה ב-Wiz" sentence and no Wiz mention in VULN-001's first recommendation.
4. **Other products:** replay the same rules on govforms, datagov, mygov and others (single resource, many resources, "ועוד N" cut lists, missing fields, missing links).
5. **Clarity:** render in the finding editor (RTL, commands at the end of the line), read each finding as someone who has never seen the rule. Browser-verify (Playwright msedge, port 8765, never port 8080, never the user's DB).
6. Spelling guard (`tests/test_template_spelling.py`) must cover the new templates; unit tests for A and B; `python scripts/run_tests.py` while iterating, `--all` once at the end.
7. Bump `?v=` for `main.js` in `index.html`.

## Decisions log (user, 2026-11-24)
CSPM-001 recs = one line; Wiz links wherever Wiz is mentioned; one link per aggregated finding; existing templates' references untouched; EAPM `DELETE_PRINCIPAL` = service accounts only; Principal line cleaned (change B); namespaces list approved (+ wiz, dynatrace, splunk, argocd, external-secrets); Broccoli2Shell description approved; only UNUSED default SAs are excluded, excessive-access default SAs stay; CSPM-004 "system namespaces" bullet dropped; VULN-001 link behaviour: user will check.


## v4 review round 3 (2026-11-25)
User feedback after the round-2 review (real user approval, relayed). **Status:** implemented, QA in progress, awaiting merge approval (branch `feature/smart-templates-v4`, uncommitted). Changed rules:

1. **Link-free description / impact / recommendations (supersedes the "Link rules" above).** No URL and no markdown link in the description, impact or recommendations of ANY smart template. Every reference URL lives ONLY in the technical details as a `Reference: <url>` line.
   - Templates return the URLs in an extra output `technicalAdd` (lines `Reference: <url>`); `applyPlan` and the finding-form template dropdown merge them into the technical list with `mergeTechnicalLines` (config-fill.js): the finding's own lines are never dropped, a URL already anywhere in the technical list (normalised: scheme/host case, trailing "/") is not added again, new lines go before the first existing `Reference:` line so the Wiz portal link stays the LAST line.
   - URLs are never invented: only a URL found in the finding (CSPM-001 advisory, CSPM-002 initial-access, CSPM-004 PSS) or in the fixed known-vulnerability table (Broccoli2Shell source blog). A vulnerability without a table entry gets no source line. Bare URLs found in text are cut before a trailing `.`/`,`.
   - New wording. CSPM-001 description: `פרטי הפגיעות מופיעים ב-Threat Center Advisory של Wiz (הקישור בפרטים הטכניים).`; CSPM-001 rec: `לעדכן את ה-image לגרסה מתוקנת, לפי ההנחיות ב-Advisory של Wiz (הקישור בפרטים הטכניים), ולפרוס מחדש.`; Broccoli2Shell sentence ends `(לפי Wiz Blog, הקישור בפרטים הטכניים)`; VULN-001 first rec: `... אפשר לסנן כך ב-Wiz (הקישור בפרטים הטכניים).` (only when the finding has a Reference line). Dropped without replacement: the CSPM-002 / CSPM-004 definition links (the words stay), the CSPM-003 / CSPM-004 sentence `הרשימה המלאה ב-Wiz`.
   - Existing pre-v4 templates were audited: none writes a URL in description / impact / recs. Only exception, by design: SECR git credentials names the affected repository clone URL (data, not a reference; also in the Wiz title). The VPC "MULTIPLE" template keeps the finding's own description as it is.
2. **GCP excessive access for a single user (policy).** The `gcp-user` bullet "יש להעדיף מתן הרשאות באמצעות קבוצה ..." is replaced, after the three opening lines and before the gcloud command, by: `לפי מדיניות הארגון לא ניתן להקצות הרשאות למשתמש בודד: הרשאות ניתנות רק לקבוצה או ל-service account. יש להסיר את ההרשאות מהמשתמש ולהקצות אותן לקבוצה מתאימה, באופן זמני (Just-in-Time) ככל האפשר.` No person's name in the text.
3. **VULN-001 short resource names.** The description lists the image name only (last path segment incl. `@digest`: `me-west1-docker.pkg.dev/.../cms@de73be51` -> `cms@de73be51`); a name without `/` is unchanged, trailing `/` are ignored, a name that would become empty is kept as written. The technical list keeps the FULL names.
4. **CSPM-004 title.** The DB copy holds one title only (`Kubernetes namespace should have pod security level assigned`, 9 findings in 9 snapshots); `Kubernetes namespace without a pod security level` appears nowhere, so the pattern is not widened (a test pins both).
5. **Report text for the technical details (HTML / PDF).** The first 12 non-Reference lines are shown, then the `... ועוד N פריטים נוספים (לפירוט המלא: <link>)` note, then ALL `Reference:` lines (never hidden by the cap). Every "see the full details" note carries the finding's Reference URL as a link (the Wiz portal link, else the last Reference URL); only a finding without a Reference URL keeps `(לפירוט המלא יש להתחבר ל WIZ)`. A cut resource blob ends `ועוד M... (לפירוט המלא: <link>)` (M = hidden names + the blob's own `ועוד N`); an item that holds a URL is never cut. Code: `report-technical.js`.
6. **Clickable URLs (read-only text only).** New `linkify.js` (`linkifyText(text, {mode:'app'|'report'})`): escape first, then link; http/https only; markdown `[text](url)` -> anchor with that text (nested parentheses work); bare URLs and `Reference:` URLs print the full URL as the link text; trailing `) , . ; : ! ? ' *` are not part of the URL (a `)` belongs to it only when balanced); app mode opens a new tab (`rel="noopener noreferrer"`), report mode is a plain link; LTR-isolated (`dir`, `unicode-bidi:isolate`, class `finding-link`). Used in the findings detail pane and in the HTML / PDF report (description, impact, technical, recommendations). Not linkified: textareas / inputs, the XLSX / CSV export (`export.js`), the duplicates dialog (cut text).

- 2026-11-25 (user): EAPM **user** variant (gcp-user) no longer carries the three generic role-review lines (GCP_ROLE_REVIEW_RECS); its recommendations are now the organisation-policy bullet first, then the gcloud remove-binding command when the remediation is DETACH_POLICY. The service-account variant keeps the three lines. main.js v=264.

## v4 review round 4 (2026-11-25)
User decisions, implemented (main.js v=265):
1. **Single-query import offers templates for aggregated VULN / EOL.** The two early-return branches of the single-query import (aggregated VULN above 5 CVEs, aggregated EOL) now pass the new findings to the smart-template popup, like the normal path and the bulk import. (The single-query dropdown has no `endOfLifeFindings` option, so the EOL branch cannot be reached from the page today; the popup call is in place for when it is.)
2. **Aggregated VULN always has a `Reference:` line** ("they need to see the CVEs to fix"): the Wiz vulnerability view is added at any resource count (before: only above 5 resources), in both import paths. Only the aggregated VULN finding is marked (`_wizRefAlways`); every other query type keeps the "only when the resource list is capped" rule. The line stays last; only a previous Wiz portal Reference line is replaced. VULN-001's first recommendation carries `(הקישור בפרטים הטכניים)` exactly when the finding has the Reference line.
3. **The link never silently disappears for a typed subscription.** The vulnerability link needs the subscription external id (cloudAccount filter). Picked from the autocomplete: used first. Otherwise resolved from the loaded subscription list by the finding's subscription names (same rule as the EOL link; first match per name; several names give several ids). No id found (subscription list not loaded, name not in the list, account without an external id) -> no link, nothing is invented. The link filters on the imported subscription(s); the user checks that themselves. Open: the server pipeline scan's aggregated VULN-001 has no Reference line (a Python URL builder would be needed).

### Round 4 addendum: SECR Reference (2026-11-26, main.js v=266)
A consolidated SECR finding (more than one imported secret instance) always gets one `Reference:` technical line, last, in the single-query and the bulk import: `https://app.wiz.io/findings/secret-findings?filters=<JSON>` with keys in this order `severity {notEquals:[INFORMATIONAL]}`, `status {equals:[OPEN]}`, `resourceId {equals:[ids]}`, `cloudAccount {equals:[external ids]}`, `name {equals:[rule name lower-cased]}` (`encodeURIComponent`, `+` for spaces, like the issues link; shape copied from the user's real link). No URL in description / impact / recs; the SECR templates never touch the technical lines, so the line survives them (tested).
- Rule name: `item.name || rule.name` (the title / grouping string), lower-cased because the user's link writes `private key` while the Wiz name in the data is `Private Key`. Whether the portal filter is case-sensitive cannot be known offline. A finding with the fallback title `Secret Finding <id>` has no real Wiz name: no link.
- Resource ids: read from `item.resource.id`; distinct, at most 40 (above 40, or when any node has no id, the `resourceId` filter is left out so the link never shows fewer resources than the finding). `SECRET_INSTANCES_QUERY` does not request `resource { id }` yet (not confirmable from the repo): until it does, live links have no `resourceId` filter.
- Re-import merge: the finding's own Reference URL carries the ids; `mergeSecretReference()` (resource-cap.js) rewrites that one line in place (ids and cloud accounts unioned, other Reference lines kept, line kept last). No Wiz secret line on the finding (a single-resource finding that later grows, or one imported before this change) -> nothing is added.
- Same account resolution as the aggregated VULN link (picked subscription first, else by name from the loaded list; the stale `selectedSubExternalId` issue of QA round 4 is not changed and applies here as well).
- Not done: the server pipeline scan writes no Reference for SECR (nor VULN / EOLM); a port is one Python URL builder plus ids from the scan nodes (about 40 lines + tests).

### Round 4 addendum: gcp-user REPLACE_POLICY wording, "Option A" (2026-11-26, main.js v=267)
EAPM **user** variant (gcp-user) only: when the remediation is REPLACE_POLICY the description's closing sentence is no longer "מומלץ להחליף את ה-role ב-custom role המכיל רק את ההרשאות הנדרשות." but exactly "אין להקצות הרשאות למשתמש: הרשאות ניתנות רק לקבוצה או ל-Service account. מומלץ להסיר את ההרשאות מהמשתמש ולהקצות אותן לקבוצה (ראו המלצות)." (new `gcpUserRemediation()`; the shared `gcpRemediation()` is untouched, so gcp-sa / gcp-group / aws-role are byte-identical; DETACH_POLICY and the fallback still use the shared sentences). Opening sentence, the IAM Recommender paragraph, title, impact and recs are unchanged. Replay over the DB copy: 295 EAPM findings, only 3 gcp-user REPLACE_POLICY descriptions differ (description field only). Existing saved findings are not rewritten (templates run client-side when the user picks them). Open wording point: the closing paragraph "ההמלצה מבוססת על ה-GCP IAM Recommender..." now follows a sentence that recommends a group, so "ההמלצה" can be read as the group recommendation (kept as specified).

### Round 5 (2026-11-26, main.js v=268): ids from the imported data, original-case name, server scan parity
Facts from the read-only Wiz schema introspection: `SecretInstance.resource` has `id` and `cloudAccount { externalId name }` (nullable); the vulnerability asset union members all expose `subscriptionExternalId`; `endOfLifeFindings` does not exist in this tenant (the EOL import runs through `vulnerabilityFindings` with `isEndOfLife: true`).
- Queries: `SECRET_INSTANCES_QUERY` adds `resource.id` and `cloudAccount.externalId`; the 11 `VULN_FINDINGS_QUERY` fragments add `subscriptionExternalId`. Nothing else changed (the vulnerable-asset members Repository, CIWorkflow, CIJob, Device, Artifact are still not in the query: such assets come back empty; a separate issue).
- SECR link name: the raw name (`item.name || rule.name`), original case, spaces as `+` (the user's working links carry the full title, e.g. `Private Key in Scripts and Code`). The lower-case sample is kept only as a case-preservation test.
- Account ids per subscription name of the finding, in order: (1) the ids carried by the imported items (`vulnerableAsset.subscriptionExternalId`, `resource.cloudAccount.externalId`; de-duplicated), (2) the loaded subscription list by exact name, (3) the autocomplete pick only when the picked subscription IS that name. No id -> no link. `resolveAccountIds()` in wizi.js is used by `attachWizRef`, `mergeSecretWizRef` and `eolReferenceLine` (single and bulk). `wiz-reference.js`: new exported `itemAccounts()` and an additive fallback to it when the caller passes no ids; URL shapes unchanged. Loading a preset clears the pick.
- Server scan (`backend/routes/pipeline.py` + new `backend/services/wiz_reference.py`): VULN-001 always, every EOLM finding (endOfLifeFindings only) always, SECR only when the scan merged more than one distinct node of one name; `Reference:` last; ids from the nodes first, else the ids the scan resolved for each contributing subscription. SECR resource ids are collected from the merged nodes (cap 40 like the browser). VULN-001's `Affected Resources` is capped to 5 + `ועוד N...` with the full list in `_resources`. `tests/test_wiz_reference_parity.py` runs the real JS builders and the Python port on the same vectors (byte-identical).

### Round 6 (2026-11-26, main.js v=270): no URL in the notes, bulk stale-pick guard, VulnerableAsset fragments, surrogate parity
- The 'full details' notes (technical list cap note in the app and the report) carry NO URL; they point to the Reference line with `(לפירוט המלא: ראו שורת Reference)` (RTL isolate, the word Reference in `<bdi dir="ltr">`). The old `(לפירוט המלא יש להתחבר ל WIZ)` is used only when the finding has no Reference URL.
- A Reference `li` longer than 300 characters gets class `long-ref` with `break-inside: auto` in the report print CSS (it may split across pages instead of jumping whole).
- Duplicate-URL rule: the sweep tests cover 9 categories; a URL appears once per finding (the Reference line), never again in description / impact / recommendations / notes.
- Bulk import stale-pick guard (wizi.js, handleBulkImport): `subscriptionWizId` / `subscriptionExternalId` / `subscriptionName` are sent to `/api/wizi/bulk-fetch-single` only when the picked name equals the typed name (exact, case-sensitive); otherwise only the typed `subscription` is sent and the server resolves it. The single-query path (fetchWiziIssues) still sends the pick unguarded: reported, not changed.
- `VULN_FINDINGS_QUERY` gets the five missing `VulnerableAsset` union members (Repository, CIWorkflow, CIJob, Device, Artifact), same selection as the other 11 (16 of 16). This rests on the round-5 read-only introspection (all union members expose the same fields); it was NOT re-verified live in round 6.
- Surrogate parity: `_json_filters` in wiz_reference.py now writes a lone surrogate as the six characters backslash-udXXX (lower case), like well-formed `JSON.stringify`, so the URL is identical to wiz-reference.js (backslash becomes %5C); an adjacent high+low pair is the emoji. `_reference_line` in pipeline.py catches any exception and returns None (a Reference line is optional; the scan never aborts).
- (Round 6) a card-splitter change in `backend/services/pdf_service.py` was pending user approval; approved and APPLIED in round 7, see below.

### Round 7 (2026-11-29, main.js v=271, hardening follow-up v=272): named links, single-query stale pick, test DB copy
- Named links (render-only, `linkify.js` `linkifyText(text, {mode, lang})`): a bare http(s) URL (also the URL of a `Reference:` line) is an anchor whose visible text is a short name; `href` = `title` = the full URL WITHOUT userinfo (round-7 follow-up: userinfo is dropped from the href too, in app and report mode, so a pasted `https://user:pw@host/` opens as `https://host/` and a private repo prompts for login instead of authenticating; credentials are in no href, tooltip or label). Stored text stays `Reference: <full url>`; XLSX/CSV, interactive export and the edit textareas stay raw. The printed PDF no longer shows URL text (user decision).
- Labels (he / en; `lang` default he; app detail pane passes the UI language, report / PDF / HTML export the report language): app.wiz.io (any portal path) = "פתיחה ב-Wiz" / "Open in Wiz" (Hebrew label is an RTL link with `Wiz` as an inner LTR `bdi`); wiz.io or *.wiz.io `/boards/threat-center` = "Wiz Threat Center Advisory"; wiz.io / www.wiz.io `/blog` = "Wiz Blog"; docs.wiz.io = "Wiz Docs"; kubernetes.io / www.kubernetes.io = "Kubernetes docs"; anything else = its lower-case hostname (no userinfo, port, trailing dot; IDNA hosts shown as punycode; fallback "קישור" / "link"). Host matching is exact / anchored, a backslash ends the authority like a browser does (evilwiz.io, wiz.io.evil.com, app.wiz.io@evil.com get the real host as label). Markdown `[text](url)` keeps its text (+ title); an empty text gets the name. Port is ignored for matching.
- `long-ref` (round 6) REMOVED: the class, its print rule in findings.js and its tests; a Reference line is now always short. The pointer note `(לפירוט המלא: ראו שורת Reference)` is `white-space:nowrap`; `technicalListHtml` takes `opts.lang` (English pointer / notes for an English report; Hebrew default unchanged).
- Duplicate rule re-expressed (tests/test_linkify.py `url_violations`): no visible http(s) text anywhere in a finding card (DOM text, attributes ignored); the same href as a NAMED anchor at most once per card (markdown-label anchors may repeat an href); notes carry no http text. Sweep: 9 categories + HTML export path (test_linkify_browser.py).
- Single-query stale-pick guard (wizi.js `fetchWiziIssues`): `subscriptionWizId` / `subscriptionExternalId` / `subscriptionName` are sent only when the picked name equals the typed subscription exactly (case-sensitive), as in the bulk import. Probe: tests/test_single_stale_pick_browser.py (pick A in the bulk field, type B in the free-text field -> B only). The handleBulkImport comment now says 11 query types.
- Test DB copy: replay tests get a fresh session copy of instance/app.db (+ -wal, -shm) in a temp dir outside the repo (tests/db_copy.py, fixture `replay_db_copy`), `PRAGMA quick_check` on the copy, removed at session end; `CSPM_DB_COPY` still wins, then the manual `<tempdir>/dbcopy2/app.db`, else skip. See TESTING.md.
- Schema check (Developer B): a user-approved read-only introspection of the Wiz `VulnerableAsset` union (2026-11-29) verified that all 16 members (the 11 old + Repository, CIWorkflow, CIJob, Device, Artifact) expose `name`, `type`, `subscriptionName`, `subscriptionExternalId`: the five round-6 fragments are valid live (this supersedes the "NOT re-verified" note above). Saved as `tests/fixtures/vulnerable_asset_schema.json` (type / field names and type strings only; no URLs, tenants, tokens or data). `tests/test_vuln_asset_fragments.py` checks (no graphql-core needed) that fragments and union members are 1:1 and every selected field exists per the fixture, and (when graphql-core is installed) validates the query against a minimal SDL built from the fixture (placeholders for non-union types). Residual caveat: `subscriptionExternalId` is nullable and can be empty at runtime for non-cloud asset types (repositories, CI workflows, devices).
- Round-7 link hardening (follow-up, main.js v=272, `linkify.js`): (1) no userinfo in any href (all three anchor call sites use the userinfo-free URL; stored text and textareas stay raw); (2) if sanitising the host deleted characters (`https://evil.com.wiz!.io/...`, `https://app.w!iz.io/x`, `https://evil.com%40app.wiz.io/...`) the URL is ambiguous and gets ONLY the generic label "קישור" / "link"; (3) a backslash right after the authority (`https://app.wiz.io\@evil.com`), a control character / white space in the authority, or a ":" that is not a port outside an IPv6 literal is ambiguous too (was "Open in Wiz" for the backslash case). Ordinary hosts keep their hostname label, legitimate app.wiz.io keeps "Open in Wiz"; non-ASCII markdown hosts still show punycode. Note: Wiz's literal `https://---REDACTED---@host/...` (starts with "-" after the scheme) is still not linkified at all (VALID_URL needs a letter or digit first) and stays plain text.
- Card-splitter packer change APPLIED (user-approved, one edit in `backend/services/pdf_service.py`, the packer's `afterHeader.forEach`, after `crossesCap`): (a) an empty `currentChunk` (right after an oversized element) starts a new chunk with `el` (without it the old code pushed an EMPTY chunk, i.e. a blank page, because `chunkFirstBcr` was stale); (b) an element taller than MAX_PACK_HEIGHT_PX that crosses the cap and is not preceded by a section title stays in the current chunk and Chromium fragments it in place (before: the chunk above it was pushed alone, leaving a short page, then the oversized element on the next page). Identical to the proposal, no deviation. A/B real render (scratch app, port 8765): 33 -> 31 pages; cards without an oversized element positionally identical (word positions per page); no text lost. Not affected: an oversized element directly after a `finding-section-title` (a huge description paragraph) still leaves the header-only page (the existing orphan guard).

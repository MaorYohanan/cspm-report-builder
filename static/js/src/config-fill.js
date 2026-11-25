// ═══════════════════════════════════════════
// Smart CSPM / HSPM / EOLM / VULN templates (firewall rules, subnets, default service account, host
// configuration, end of life, Kubernetes / internet-exposure findings, aggregated vulnerabilities). Same idea as the SECR templates: the text is rebuilt from the data of
// the finding (resource names, region, subscriptions, components). The wording is in
// .plan/smart-templates-draft-text.md. Values that cannot be found stay as visible <PLACEHOLDERS>.
// Pure functions (no DOM) so they can be tested in Node.
// ═══════════════════════════════════════════
import { techValue, toText, pick } from './template-fill.js';
import { findUrls, normalizeUrl, trimUrlEnd } from './linkify.js';

var EXCEPTION = 'אם יש צורך עסקי בכך, יש לציין את הסיבה ונשקול החרגה.';
var MAX_LISTED = 8;

function splitList(text) {
  return String(text || '').split(/,\s*/).map(function(s) { return s.trim(); }).filter(Boolean);
}

// "a, b ועוד 3..." (Wiz shortened list written by the import) -> names + the number that was cut
function namesOf(text) {
  var more = 0;
  var cleaned = String(text || '').replace(/[\s,]*ועוד\s+(\d+)\.*\s*$/, function(_, n) { more = parseInt(n, 10); return ''; });
  return { names: splitList(cleaned), more: more };
}

/**
 * Read the data these findings carry.
 * src: {title, technical} (strings or arrays, as in the edit form).
 * Everything comes from the technical details, so it also works on findings whose text was rewritten by hand.
 */
export function extractConfigData(src) {
  src = src || {};
  var res = namesOf(techValue(src.technical, 'Resource'));
  var out = { resources: res.names, moreResources: res.more };
  out.regions = splitList(techValue(src.technical, 'Region'));
  out.subscriptions = splitList(techValue(src.technical, 'Subscription'));
  // End of life: one "- name." (optionally ", EOL date YYYY-MM-DD") line per component
  var lines = Array.isArray(src.technical) ? src.technical : String(src.technical || '').split('\n');
  out.components = [];
  lines.forEach(function(line) {
    var m = /^\s*-\s+(.+?)\s*$/.exec(String(line));
    if (!m) return;
    var name = m[1].replace(/,\s*EOL date\b.*$/i, '').replace(/\.$/, '').trim();
    if (name && out.components.indexOf(name) === -1) out.components.push(name);
  });
  // v4 templates (CSPM-001..004, VULN-001). Links are read ONLY from the finding, never built here.
  var ent = namesOf(techValue(src.technical, 'Entity'));
  out.entities = ent.names;
  out.moreEntities = ent.more;
  out.type = techValue(src.technical, 'Type');
  // "Namespace: a, b" (import writes every namespace of the consolidated pods). A command example can use the
  // namespace only when there is exactly ONE; with several it stays the visible <NAMESPACE> placeholder.
  out.namespaces = splitList(techValue(src.technical, 'Namespace'));
  out.namespace = out.namespaces.length === 1 ? out.namespaces[0] : null;
  // Last "Reference:" line = the Wiz portal link (it is always kept last; other Reference lines come before it)
  out.reference = null;
  lines.forEach(function(line) {
    var rm = /^\s*Reference\s*:\s*(https?:\/\/\S+)\s*$/i.exec(String(line));
    if (rm) out.reference = rm[1];
  });
  var haystack = toText(src.description) + '\n' + toText(src.technical);
  // Host anchored: only wiz.io or *.wiz.io (not evilwiz.io, not evil.com/wiz.io/...)
  out.advisoryUrl = firstUrl(haystack, /https?:\/\/(?:[\w-]+\.)*wiz\.io\/boards\/threat-center\/[^\s)\]]*/i);
  out.initialAccessUrl = firstUrl(haystack, /https?:\/\/docs\.wiz\.io\/[^\s)\]]*#initial-access/i);
  out.pssUrl = firstUrl(haystack, /https?:\/\/kubernetes\.io\/[^\s)\]]*pod-security-standards[^\s)\]]*/i);
  out.vulnName = vulnNameOf(src.title) || descVulnName(src.description);
  // Aggregated vulnerabilities (VULN-001): counts and resources from the technical lines
  var lines2 = Array.isArray(src.technical) ? src.technical : String(src.technical || '').split('\n');
  var tv = numValue(techValue(lines2, 'Total Vulnerabilities'));
  out.vuln = {
    total: tv,
    critical: numValue(techValue(lines2, 'Critical')),
    high: numValue(techValue(lines2, 'High')),
    resources: namesOf(techValue(lines2, 'Affected Resources')),
    subscriptions: splitList(techValue(lines2, 'Subscriptions') || techValue(lines2, 'Subscription'))
  };
  return out;
}

function firstUrl(text, re) {
  var m = re.exec(text);
  return m ? trimUrlEnd(m[0]) : null;   // a sentence-ending "." or "," is not part of the URL
}

function numValue(v) {
  return v !== null && /^\d+$/.test(String(v).trim()) ? parseInt(v, 10) : null;
}

// "Internet-facing container using image affected by Broccoli2Shell and validated in runtime" -> "Broccoli2Shell"
function vulnNameOf(title) {
  var m = /image affected by\s+(.+?)\s+and validated in runtime/i.exec(String(title || ''));
  var name = m ? m[1].trim() : '';
  return name && !/^<.*>$/.test(name) ? name : null;
}

// Fallback when the title was edited: "This host uses an image affected by Broccoli2Shell, the vulnerability has been validated ..."
function descVulnName(description) {
  var m = /image affected by\s+([^,.\s][^,.]*?)\s*,/i.exec(toText(description));
  var name = m ? m[1].trim() : '';
  return name && !/^<.*>$/.test(name) ? name : null;
}

// Known vulnerabilities (CSPM-001): a short, fixed explanation keyed by the lower-case vulnerability name, and the
// URL of its source. No entry -> the extra sentence and the source Reference line are simply left out.
// The URL never appears in the description: it is added to the technical details as a "Reference:" line.
// Source of the Broccoli2Shell text (PoC / KEV status and fixed versions are deliberately not stated): its `ref`.
var KNOWN_VULNS = {
  'broccoli2shell': { ref: 'https://www.wiz.io/blog/cve-2026-111497-brotli-rce-node-js', text: '**Broccoli2Shell (CVE-2026-111497)** היא פגיעות קריטית בספריית הדחיסה Brotli: כתיבה מחוץ לגבולות הזיכרון ב-decoder. ' +
    'תוקף מרוחק ללא הזדהות יכול, כאשר האפליקציה או אחת התלויות שלה מפענחת מידע דחוס שבשליטתו (למשל בקשת HTTP), ' +
    'לגרום להשחתת זיכרון, לדליפת מידע, לקריסה ואף להרצת קוד בהרשאות התהליך. ' +
    'הפגיעות משפיעה, בין היתר, על Node.js, Bun, Envoy Proxy ו-Istio. (לפי Wiz Blog, הקישור בפרטים הטכניים)' }
};

// `a`, `b` ועוד 3  (the list is capped; a number that Wiz or the cap cut is written as "ועוד N")
function listText(names, more, cap, fmt) {
  var shown = names.slice(0, cap || MAX_LISTED);
  var rest = (more || 0) + names.length - shown.length;
  return shown.map(function(n) { return '`' + (fmt ? fmt(n) : n) + '`'; }).join(', ') + (rest > 0 ? ' ועוד ' + rest : '');
}

function resourcesText(d, missing) {
  return d.resources.length ? listText(d.resources, d.moreResources) : pick(null, 'RESOURCES', missing);
}

// The one name a command example can use; the placeholder stays when the finding has several
function singleName(d, placeholder) {
  return d.resources.length === 1 && !d.moreResources ? d.resources[0] : '<' + placeholder + '>';
}

// "<n> <many>" or the singular form ("פגיעות אחת")
function countText(n, one, many) {
  return n === 1 ? one : n + ' ' + many;
}

// Entities (CSPM-001 / 002): the "Entity:" line of the finding, same list format as the resources
function entitiesText(d, missing) {
  return d.entities && d.entities.length ? listText(d.entities, d.moreEntities) : pick(null, 'ENTITY', missing);
}

// Reference URLs live ONLY in the technical details (never in description / impact / recommendations):
// the builders return them as "Reference: <url>" lines in `technicalAdd`, and mergeTechnicalLines puts them in.
function refLines(urls) {
  return urls.filter(Boolean).map(function(u) { return 'Reference: ' + u; });
}

// Name of the image only: "me-west1-docker.pkg.dev/proj/repo/cms@de73be51" -> "cms@de73be51" (names without "/" unchanged;
// trailing "/" are ignored; a name that would become empty is kept as it was)
export function shortImageName(name) {
  var n = String(name == null ? '' : name);
  var last = n.replace(/\/+$/, '').split('/').pop();
  return last || n;
}

/**
 * Add `add` lines (e.g. "Reference: <url>") to a technical-details list; returns a new list.
 * A line whose URL is already somewhere in the list (same URL after normalising) is skipped, so nothing is
 * listed twice. New lines go BEFORE the first existing Reference line: the Wiz portal link stays the last line.
 */
export function mergeTechnicalLines(technical, add) {
  var lines = Array.isArray(technical) ? technical.slice() : String(technical || '').split('\n').filter(Boolean);
  var seen = {};
  lines.forEach(function(l) { findUrls(l).forEach(function(u) { seen[normalizeUrl(u)] = true; }); });
  var fresh = [];
  (add || []).forEach(function(line) {
    var urls = findUrls(line);
    if (urls.length && urls.every(function(u) { return seen[normalizeUrl(u)]; })) return;
    urls.forEach(function(u) { seen[normalizeUrl(u)] = true; });
    fresh.push(line);
  });
  if (!fresh.length) return lines;
  var at = -1;
  for (var i = 0; i < lines.length; i++) { if (/^\s*Reference\s*:/i.test(String(lines[i]))) { at = i; break; } }
  if (at < 0) at = lines.length;
  return lines.slice(0, at).concat(fresh, lines.slice(at));
}

var VARIANTS = {
  'vpc-any-ip': {
    category: 'CSPM',
    title: 'VPC firewall rule should not allow access from any IP',
    titleRe: /should not allow access from any IP/i,
    build: function(d, missing) {
      return {
        description: 'זוהו חוקי firewall המאפשרים גישה מכל כתובת IP (0.0.0.0/0 או ::/0): ' + resourcesText(d, missing) +
          '. כלומר, כל כתובת באינטרנט יכולה לנסות להתחבר למשאבים שהחוקים חושפים, בפורטים שהחוקים מאפשרים.',
        impact: 'פתיחה לכל האינטרנט חושפת את השירות לסריקות אוטומטיות, לניסיונות ניחוש סיסמאות ולניצול פגיעויות ידועות. כל תוקף בעולם יכול לנסות, בלי גישה מוקדמת לרשת הארגון.',
        recs: [
          'יש להחליף את מקור הגישה בטווחי ה-IP שבאמת צריכים גישה (כתובות הארגון, VPN או ה-Load Balancer).',
          'אם השירות מיועד לציבור (למשל אתר HTTP/HTTPS), יש לוודא שהוא מאחורי Load Balancer / WAF, ולהגביל את החוק לפורטים הנדרשים בלבד.',
          EXCEPTION
        ]
      };
    }
  },
  'vpc-private-networks': {
    category: 'CSPM',
    title: 'VPC firewall rule should allow access to specific private networks only',
    titleRe: /allow access to specific private networks only/i,
    build: function(d, missing) {
      return {
        description: 'זוהו חוקי firewall המאפשרים גישה מכל הטווחים הפרטיים (10.0.0.0/8, 172.16.0.0/12 ו-192.168.0.0/16): ' + resourcesText(d, missing) +
          '. כלומר, הגישה פתוחה מכל מכונה ברשת הפנימית ולא רק ממכונות שצריכות אותה.',
        impact: 'אם מכונה כלשהי ברשת נפרצת, התוקף יכול לגשת ממנה למשאבים האלה ולהתקדם הלאה ברשת (תנועה לרוחב). ככל שהטווח רחב יותר, יותר מכונות יכולות לשמש נקודת פתיחה לתוקף.',
        recs: [
          'יש לבדוק אילו מכונות או subnets צריכים גישה בפועל, ולהגדיר אותם בלבד כמקור (source ranges, network tags או service accounts).',
          'אם נדרשת גישה מכל הרשת הפנימית, יש לציין את הסיבה ונשקול החרגה.'
        ]
      };
    }
  },
  'vpc-all-ports': {
    category: 'CSPM',
    title: 'VPC firewall rule should allow access over specific ports only',
    titleRe: /allow access over specific ports only/i,
    build: function(d, missing) {
      return {
        description: 'זוהו חוקי firewall המאפשרים גישה בכל הפורטים: ' + resourcesText(d, missing) + '. כלומר, הגישה פתוחה גם לפורטים שהשירות לא צריך.',
        impact: 'כל שירות שרץ על המכונות, כולל שירותי ניהול ובסיסי נתונים שלא נועדו לגישה מבחוץ, נגיש למי שמגיע לחוק. תוקף יכול למצוא שירות חלש או לא מוגן ולהיכנס דרכו.',
        recs: [
          'יש לבדוק באילו פורטים השירות באמת מקבל חיבורים, ולהגדיר בחוק רק אותם, באמצעות הפרמטר: --allow tcp:<PORT>',
          'יש להגביל גם את המקור (source ranges) למי שצריך גישה.',
          'אם יש צורך עסקי בפתיחת כל הפורטים, יש לציין את הסיבה ונשקול החרגה.'
        ]
      };
    }
  },
  'vpc-uncommon-ports': {
    category: 'CSPM',
    title: 'VPC firewall rule should restrict access over uncommon ports',
    titleRe: /restrict access over uncommon ports/i,
    build: function(d, missing) {
      return {
        description: 'זוהו חוקי firewall המאפשרים גישה לפחות לאחד מהפורטים של בסיסי נתונים ושל RDP: 1433 (SQL Server), 1521 (Oracle), 3306 (MySQL), 3389 (RDP) ו-5432 (PostgreSQL): ' +
          resourcesText(d, missing) + '.',
        impact: 'פורטים אלה מיועדים לבסיסי נתונים ולשולחן עבודה מרוחק, ואינם אמורים להיות חשופים לרשת רחבה. תוקף שמגיע אליהם יכול לנסות ניחוש סיסמאות, לנצל פגיעויות ולהגיע ישירות לנתונים או לשליטה מלאה במכונה.',
        recs: [
          'יש לסגור את הפורטים האלה, או להגביל אותם רק למכונות וכתובות שצריכות אותם.',
          'לגישה של אנשים (תחזוקה, ניהול) יש להעדיף VPN, IAP או Bastion במקום פתיחת הפורט. אם משתמשים ב-IAP, יש להתיר בחוק רק את טווח ה-IP שלו: 35.235.240.0/20',
          EXCEPTION
        ]
      };
    }
  },
  'vpc-vnc': {
    category: 'CSPM',
    title: 'VPC firewall rule should restrict VNC access (TCP - ports 5500, 5800 and 5900)',
    titleRe: /restrict VNC access/i,
    build: function(d, missing) {
      return {
        description: 'זוהו חוקי firewall המאפשרים גישה לפורטי VNC (TCP 5500, 5800 ו-5900): ' + resourcesText(d, missing) +
          '. VNC הוא פרוטוקול לשליטה גרפית מרחוק במכונה.',
        impact: 'VNC נותן שליטה מלאה במסך ובמקלדת של המכונה. הוא בדרך כלל מוגן רק בסיסמה פשוטה, ולעיתים התעבורה אינה מוצפנת. מי שנכנס דרכו שולט במכונה כאילו ישב מולה.',
        recs: [
          'יש לסגור את פורטים 5500, 5800 ו-5900 בחוקים.',
          'לגישה מרחוק יש להשתמש ב-IAP TCP forwarding, ב-SSH tunnel או ב-VPN.',
          'אם VNC חייב להישאר פתוח, יש להגביל אותו לכתובות ספציפיות, לציין את הסיבה ונשקול החרגה.'
        ]
      };
    }
  },
  'subnet-private-google-access': {
    category: 'CSPM',
    title: 'VPC subnet should have Private Google Access enabled',
    titleRe: /subnet should have Private Google Access enabled/i,
    build: function(d, missing) {
      var region = d.regions.length ? d.regions[0] : null;
      var where = d.regions.length > 1 ? 'באזורים ' + listText(d.regions, 0) : 'באזור ' + (region ? '`' + region + '`' : pick(null, 'REGION', missing));
      return {
        description: 'ב-subnets הבאים ' + where + ' לא מופעל Private Google Access: ' + resourcesText(d, missing) +
          '. מכונות ב-subnet שאין להן כתובת IP חיצונית לא יכולות לגשת לשירותי Google (כמו Cloud Storage ו-API של GCP) דרך הרשת הפרטית.',
        impact: 'כשאין Private Google Access, הצוותים נאלצים לתת למכונות כתובת חיצונית או להעביר את התעבורה דרך האינטרנט. זה מרחיב את החשיפה לאינטרנט, ומקשה להגביל את הגישה ל-API של Google לערוץ פרטי בלבד.',
        recs: [
          'יש להפעיל Private Google Access בכל subnet שיש בו מכונות שפונות ל-API של Google, באמצעות הפקודה: gcloud compute networks subnets update ' +
            singleName(d, 'SUBNET') + ' --region=' + (d.regions.length === 1 ? d.regions[0] : '<REGION>') + ' --enable-private-ip-google-access',
          'אם ב-subnet אין מכונות שצריכות גישה ל-API של Google, יש לציין זאת ונשקול החרגה.'
        ]
      };
    }
  },
  'default-service-account': {
    category: 'CSPM',
    title: 'Compute instance should not use the default Compute Engine service account with full API access',
    titleRe: /default Compute Engine service account with full API access/i,
    build: function(d, missing) {
      return {
        description: 'זוהו מכונות שרצות עם ה-service account של ברירת המחדל של Compute Engine, כשה-access scope שלהן הוא Full access to all Cloud APIs: ' + resourcesText(d, missing) + '.',
        impact: 'אם תוקף משיג הרצת קוד על המכונה (למשל דרך פגיעות באפליקציה), הוא יכול לבקש מהמכונה token של ה-service account ולפעול מול שירותי GCP בהרשאות שלו. בפרויקטים רבים יש לחשבון ברירת המחדל הרשאת Editor על כל הפרויקט, ולכן פריצה של מכונה אחת עלולה להפוך לפריצה של הפרויקט כולו.',
        recs: [
          'יש ליצור service account ייעודי לכל מכונה (או סוג מכונה) עם ההרשאות IAM שהיא צריכה בלבד.',
          'יש להחליף אותו במכונה (היא צריכה להיות כבויה) ולהגדיר scopes מצומצמים, באמצעות הפקודה: gcloud compute instances set-service-account ' +
            singleName(d, 'INSTANCE') + ' --zone=<ZONE> --service-account=<NEW_SA> --scopes=<MINIMAL_SCOPES>',
          'יש לבדוק אילו הרשאות יש לחשבון ברירת המחדל בפרויקט, ולהסיר ממנו Editor רק אחרי שמוודאים שאף מכונה אחרת לא נשענת עליו.',
          'אם יש צורך עסקי בהרשאה המלאה, יש לציין את הסיבה ונשקול החרגה.'
        ]
      };
    }
  },
  'hspm-kernel-modules': {
    category: 'HSPM',
    title: 'Ensure CopyFail2 and DirtyFrag vulnerable kernel modules are disabled',
    titleRe: /CopyFail2 and DirtyFrag/i,
    build: function(d, missing) {
      return {
        description: 'במכונות הבאות לא נחסמה האפשרות לטעון את מודולי הליבה esp4, esp6 ו-rxrpc, שבהם יש פגיעויות (CopyFail2 ו-DirtyFrag): ' + resourcesText(d, missing) + '.',
        impact: 'פגיעות בליבה (kernel) ניתנת לניצול ממכונה שהתוקף כבר נכנס אליה, למשל דרך אפליקציה פגיעה או סיסמה גנובה. ניצול כזה עלול לתת לו שליטה רחבה בהרבה מההרשאות שקיבל בכניסה.',
        recs: [
          'יש לעדכן את ה-kernel לגרסה שבה הפגיעויות תוקנו.',
          'עד העדכון, יש לחסום את טעינת המודולים באמצעות הוספת השורות הבאות לקובץ ב-/etc/modprobe.d: install esp4 /bin/false, install esp6 /bin/false, install rxrpc /bin/false',
          'אם המודולים כבר טעונים, יש להסיר אותם באמצעות הפקודה: modprobe -r esp4 esp6 rxrpc',
          'esp4 ו-esp6 משמשים ל-IPsec, ולכן לפני החסימה יש לוודא שהמכונה לא משתמשת ב-IPsec.'
        ]
      };
    }
  },
  'hspm-cups-browsed': {
    category: 'HSPM',
    title: 'Check if CUPS browsed was installed and was active at least once',
    titleRe: /CUPS browsed/i,
    build: function(d, missing) {
      return {
        description: 'במכונות הבאות הותקן השירות cups-browsed (שירות לגילוי מדפסות ברשת), והוא פעל לפחות פעם אחת: ' + resourcesText(d, missing) + '.',
        impact: 'השירות מקבל הודעות מהרשת, ונמצאו בו פגיעויות להרצת קוד מרחוק (למשל CVE-2024-47176). לשרת אין צורך בהדפסה, ולכן זהו משטח תקיפה מיותר שמאפשר לתוקף ברשת להריץ פקודות על המכונה.',
        recs: [
          'יש להשבית את השירות באמצעות הפקודה: systemctl disable --now cups-browsed',
          'יש להסיר את החבילה מהמכונה (בהפצות מבוססות Debian / Ubuntu): apt remove cups-browsed',
          'מאחר שהשירות פעל, יש לבדוק שלא נעשה בו שימוש חריג, למשל מדפסות לא מוכרות שהוגדרו במכונה.',
          'אם השירות נדרש, יש לעדכן אותו לגרסה האחרונה ולחסום UDP 631 ב-firewall, ולציין את הסיבה ונשקול החרגה.'
        ]
      };
    }
  },
  'hspm-redis-protected-mode': {
    category: 'HSPM',
    title: "Ensure Redis is in 'protected-mode'",
    titleRe: /Redis is in .?protected-mode.?/i,
    build: function(d, missing) {
      return {
        description: 'בשרתי Redis במכונות הבאות מצב protected-mode כבוי: ' + resourcesText(d, missing) +
          '. מצב זה חוסם חיבורים מכתובות חיצוניות כשלא הוגדרו סיסמה ו-bind מפורש.',
        impact: 'בלי protected-mode ובלי הגבלות רשת, כל מי שמגיע לפורט 6379 יכול לקרוא, לשנות ולמחוק את כל הנתונים ב-Redis. ידועה גם שיטת תקיפה שמנצלת את הפקודה CONFIG כדי לכתוב קובץ למכונה (למשל מפתח SSH) ולקבל גישה אליה.',
        recs: [
          'יש להפעיל את מצב protected-mode ולהגביל את כתובת ה-bind לכתובת פנימית, בקובץ ההגדרות של Redis.',
          'יש לחסום את פורט 6379 ב-firewall, ולאפשר אותו רק למכונות שצריכות לגשת ל-Redis.',
          'אם ה-Redis הוא חלק ממוצר של יצרן, יש לוודא מול היצרן לפני שינוי, לציין זאת ונשקול החרגה.'
        ]
      };
    }
  },
  'hspm-redis-password': {
    category: 'HSPM',
    title: 'Ensure Redis is configured with a strong password',
    titleRe: /Redis is configured with a strong password/i,
    build: function(d, missing) {
      return {
        description: 'שרתי Redis במכונות הבאות פועלים ללא סיסמה (לא הוגדרו requirepass, user או aclfile), ולכן כל מי שמגיע אליהם יכול להתחבר בלי הזדהות: ' +
          resourcesText(d, missing) + '.',
        impact: 'כל מי שמגיע לפורט 6379 מקבל גישה מלאה לנתונים ולפקודות הניהול, בלי להזדהות. אפשר לגנוב או למחוק נתונים, ולעיתים להשתמש בפקודות הניהול כדי להשתלט על המכונה.',
        recs: [
          'יש להגדיר סיסמה חזקה (הפרמטר requirepass), או משתמשי ACL ייעודיים לכל אפליקציה.',
          'יש להגביל את הגישה לפורט 6379 למכונות שצריכות אותו בלבד.',
          'מאחר שהשירות היה פתוח, יש לבדוק שלא נכתבו במכונה מפתחות SSH או משימות cron לא מוכרים, ושלא נוספו או נמחקו מפתחות ב-Redis.',
          'אם ה-Redis הוא חלק ממוצר של יצרן, יש לוודא מול היצרן לפני שינוי, לציין זאת ונשקול החרגה.'
        ]
      };
    }
  },
  'eolm-end-of-life': {
    category: 'EOLM',
    title: 'רכיבים בסוף חיים (End of Life)',
    titleRe: /End of Life|סוף חיים/i,
    severity: 'medium',
    build: function(d, missing) {
      var subs = d.subscriptions.length
        ? (d.subscriptions.length > 1 ? 'במנויים ' : 'במנוי ') + listText(d.subscriptions, 0)
        : 'במנוי ' + pick(null, 'SUBSCRIPTIONS', missing);
      var n = d.components.length;
      var what;
      if (!n) {
        what = 'זוהו ' + pick(null, 'COUNT', missing) + ' רכיבים שהגיעו לסוף תמיכה (End of Life): ' + pick(null, 'COMPONENTS', missing);
      } else {
        what = (n === 1 ? 'זוהה רכיב אחד שהגיע' : 'זוהו ' + n + ' רכיבים שהגיעו') + ' לסוף תמיכה (End of Life): ' + listText(d.components, 0);
      }
      return {
        description: subs + ' ' + what + '.',
        impact: 'רכיב שהגיע לסוף תמיכה לא מקבל עוד עדכוני אבטחה. פגיעויות חדשות שיתגלו בו לא יתוקנו ויישארו ניתנות לניצול לאורך זמן, ובדרך כלל פרטיהן מתפרסמים ברבים.',
        recs: [
          'ספריות (רכיבים שמופיעים כ-pkg): יש לעדכן את התלות בקוד לגרסה נתמכת ולבנות מחדש את ה-image או את האפליקציה.',
          'מערכות הפעלה, runtime ואפליקציות (למשל Ubuntu, Python, Edge): יש לשדרג לגרסה נתמכת, או לתכנן מיגרציה בהתאם ללוח הזמנים של היצרן.',
          'אם לא ניתן לשדרג כעת, יש לבודד את הרכיב (הגבלת גישת רשת) ולהקשיח אותו עד לשדרוג.',
          'אם יש צורך עסקי בכך, יש לציין את תוכנית המיגרציה ונשקול החרגה זמנית.'
        ]
      };
    }
  },
  'cspm-internet-container-vuln': {
    category: 'CSPM',
    title: 'Internet-facing container using image affected by <VULN_NAME> and validated in runtime',
    titleRe: /Internet-facing container using image affected by .+ and validated in runtime/i,
    build: function(d, missing) {
      var type = pick(d.type, 'TYPE', missing);
      var vuln = pick(d.vulnName, 'VULN_NAME', missing);
      var known = d.vulnName && KNOWN_VULNS[d.vulnName.toLowerCase()];
      return {
        description: 'ב-`' + type + '` הבא קונטיינר חשוף לאינטרנט משתמש ב-image המושפע מהפגיעות `' + vuln + '`, והפגיעות אומתה בזמן ריצה (Validated in Runtime): ' +
          entitiesText(d, missing) + '. ' + (d.advisoryUrl ? 'לפי Wiz, ' : '') + 'לא בהכרח הרכיב הפגיע עצמו חשוף החוצה.' +
          (d.advisoryUrl ? ' פרטי הפגיעות מופיעים ב-Threat Center Advisory של Wiz (הקישור בפרטים הטכניים).' : '') +
          (known ? '\n\n' + known.text : ''),
        impact: 'תוקף מהאינטרנט עשוי לנצל את הפגיעות כדי לגשת לקונטיינר או למארח, להריץ פקודות ולדלוף מידע שנמצא בהם.',
        recs: [
          'לעדכן את ה-image לגרסה מתוקנת' + (d.advisoryUrl ? ', לפי ההנחיות ב-Advisory של Wiz (הקישור בפרטים הטכניים),' : '') + ' ולפרוס מחדש.'
        ],
        technicalAdd: refLines([d.advisoryUrl, known && known.ref])
      };
    }
  },
  'cspm-internet-initial-access': {
    category: 'CSPM',
    title: 'Internet-facing container using an image with initial access vulnerabilities and data access to sensitive data',
    severity: 'critical',
    titleRe: /Internet-facing container using an image with initial access vulnerabilities and data access to sensitive data/i,
    build: function(d, missing) {
      return {
        description: 'המשאבים הבאים חשופים לאינטרנט ברמת חשיפה גבוהה, מחזיקים הרשאה לגישה לנתונים רגישים, ומכילים ' +
          'פגיעות Initial Access ברמת חומרה קריטית/גבוהה: ' + entitiesText(d, missing) + '. ייתכן שהאפליקציה הפגיעה עצמה אינה נגישה מהאינטרנט.',
        impact: 'תוקף יכול להשתמש בפגיעות ידועה כדי להריץ קוד על משאב חשוף, ומשם לנצל את ההרשאות שלו כדי להגיע לנתונים הרגישים. שילוב של חשיפה, הרשאות ופגיעות הופך פריצה אחת לדליפת מידע.',
        recs: [
          'לעדכן את הרכיבים הפגיעים ב-image ולפרוס מחדש.',
          'לצמצם את הרשאות ה-service account / role של המשאב לנתונים הנדרשים בלבד.',
          'עד התיקון, להגביל את החשיפה לאינטרנט.',
          'לבדוק ב-audit logs גישה חריגה לנתונים הרגישים.',
          EXCEPTION
        ],
        technicalAdd: refLines([d.initialAccessUrl])
      };
    }
  },
  'cspm-pod-host-mount': {
    category: 'CSPM',
    title: 'Pod should not be created with sensitive host file system mount',
    titleRe: /Pod should not be created with sensitive host file system mount/i,
    build: function(d, missing) {
      return {
        description: 'ה-Pods הבאים מעלים (mount) ספרייה רגישה של מערכת ההפעלה של ה-node: ' + resourcesText(d, missing) + '.',
        impact: 'מי שמשיג הרצת קוד ב-Pod כזה מקבל גישה לקבצי ה-node. בהרשאת כתיבה הוא יכול לשנות קבצי מערכת, להשתלט על ה-node ולהתקדם משם בקלאסטר.',
        recs: [
          'לבדוק מי הבעלים של כל Pod (Deployment / DaemonSet / Job) ולמה נדרש ה-mount, באמצעות הפקודה: kubectl get pod ' +
            singleName(d, 'POD') + ' -n ' + (d.namespace || '<NAMESPACE>') + " -o jsonpath='{.spec.volumes[*].hostPath.path}'",
          'אם ה-mount אינו נחוץ, להסיר אותו מה-manifest של הבעלים (לא מה-Pod עצמו, שנוצר מחדש).',
          'אם הוא נחוץ, להגדיר readOnly: true ולהגביל את hostPath לתת-ספרייה הנדרשת בלבד.',
          'למניעה: PSS ברמת baseline אוסר hostPath ב-namespaces של האפליקציות.',
          'רכיבי מערכת או ניטור של הקלאסטר יכולים להזדקק ל-mount בתכנון. במקרה כזה יש לוודא מול הספק, לציין זאת ונשקול החרגה.'
        ]
      };
    }
  },
  'cspm-namespace-pss': {
    category: 'CSPM',
    title: 'Kubernetes namespace should have pod security level assigned',
    titleRe: /Kubernetes namespace should have pod security level assigned/i,
    build: function(d, missing) {
      var ns = singleName(d, 'NAMESPACE');
      return {
        description: 'ב-namespaces הבאים לא הוגדרה רמת Pod Security Standards (PSS): ' + resourcesText(d, missing) + '.',
        impact: 'בלי רמת PSS אפשר ליצור ב-namespace Pods עם הרשאות מופרזות (privileged, hostPath, host network). תוקף שמגיע ל-Pod כזה יכול לברוח ל-node ולהתקדם בקלאסטר.',
        recs: [
          'לבדוק מה היה קורה לפני אכיפה, באמצעות הפקודה: kubectl label --dry-run=server --overwrite ns ' + ns + ' pod-security.kubernetes.io/enforce=baseline',
          'להגדיר ב-namespaces של האפליקציות את הרמה baseline במצב enforce, באמצעות הפקודה: kubectl label --overwrite ns ' + ns + ' pod-security.kubernetes.io/enforce=baseline',
          'enforce לא מפסיק Pods שרצים, אבל חוסם Pods חדשים שלא עומדים בתקן, למשל אחרי rollout. לכן כדאי להתחיל ב-warn ו-audit.',
          'את התווית יש להוסיף גם ל-manifest של ה-namespace ב-IaC, כדי שלא תיעלם ב-deploy הבא.'
        ],
        technicalAdd: refLines([d.pssUrl])
      };
    }
  },
  'vuln-aggregated': {
    category: 'VULN',
    title: 'Multiple vulnerabilities with high and above severity',
    titleRe: /Multiple vulnerabilities with high and above severity/i,
    build: function(d, missing) {
      var v = d.vuln || {};
      var subs = v.subscriptions && v.subscriptions.length
        ? (v.subscriptions.length > 1 ? 'במנויים ' : 'במנוי ') + listText(v.subscriptions, 0)
        : 'במנוי ' + pick(null, 'SUBSCRIPTIONS', missing);
      var total = v.total;
      var crit = v.critical || 0;
      var high = v.high || 0;
      if (total === null || total === undefined) { pick(null, 'TOTAL', missing); }
      if (!crit && !high) { pick(null, 'CRITICAL', missing); }
      var res = v.resources || { names: [], more: 0 };
      var n = res.names.length + res.more;
      if (!n) pick(null, 'RESOURCES', missing);
      // "(29 קריטיות ו-178 גבוהות)"; a zero part is left out, 'ו-' before a number and plain 'ו' before a word
      var parts = [];
      if (crit) parts.push(countText(crit, 'קריטית אחת', 'קריטיות'));
      if (high) parts.push(countText(high, 'גבוהה אחת', 'גבוהות'));
      var split = parts.length === 2 ? parts[0] + (/^\d/.test(parts[1]) ? ' ו-' : ' ו') + parts[1] : parts.join('');
      var found = total === 1 ? 'זוהתה פגיעות אחת' : 'זוהו ' + (total === null || total === undefined ? '<TOTAL>' : total) + ' פגיעויות';
      var where = n === 1
        ? 'במשאב אחד: ' + listText(res.names, res.more, 5, shortImageName) + '.'
        : 'ב-' + (n || '<RESOURCES>') + ' משאבים, ביניהם: ' + (n ? listText(res.names, res.more, 5, shortImageName) : '<RESOURCES>') + '. הרשימה המלאה בפרטים הטכניים.';
      return {
        description: subs + ' ' + found + ' ברמת חומרה גבוהה ומעלה (' + (split || '<CRITICAL>') + ') ' + where,
        impact: 'פגיעויות ברמה גבוהה ומעלה ברכיבים שרצים בסביבה עלולות לאפשר לתוקף הרצת קוד, גניבת מידע או השבתת שירות. ככל שיש יותר פגיעויות ומשאבים, קשה יותר לתקן הכול ושטח התקיפה גדל.',
        recs: [
          'לתעדף: קודם הקריטיות, ובתוכן אלה עם Exploit ידוע, תיקון זמין ואימות בזמן ריצה.' +
            (d.reference ? ' אפשר לסנן כך ב-Wiz (הקישור בפרטים הטכניים).' : ''),
          'לעדכן את הרכיבים הפגיעים, ובמיוחד את ה-base image המשותף, ולבנות ולפרוס מחדש. עדכון base image אחד מתקן הרבה פגיעויות בבת אחת.',
          'משאבים שאינם בשימוש (למשל image ישן שאינו רץ) עדיף למחוק מאשר לתקן.',
          'להוסיף סריקת פגיעויות ב-CI/CD שחוסמת פגיעויות Critical/High.',
          'פגיעות ללא תיקון זמין: לציין זאת ונשקול החרגה.'
        ]
      };
    }
  }
};

export var CONFIG_VARIANTS = Object.keys(VARIANTS);

/** Entries for the finding templates dropdown. */
export function configDropdownEntries() {
  return CONFIG_VARIANTS.map(function(key) {
    var v = VARIANTS[key];
    return { category: v.category, smart: key, title: v.title, severity: v.severity || 'high' };
  });
}

/** Which variant fits a finding (null when none does). Matches the category and the Wiz rule title. */
export function pickConfigVariant(category, title) {
  var t = String(title || '');
  for (var i = 0; i < CONFIG_VARIANTS.length; i++) {
    var v = VARIANTS[CONFIG_VARIANTS[i]];
    if (v.category === category && v.titleRe.test(t)) return CONFIG_VARIANTS[i];
  }
  return null;
}

/**
 * Build the finding text for one variant. The title is kept as Wiz wrote it when it already fits the variant.
 * Returns {fields:{title, description, impact, recs, technicalAdd}, missing:[PLACEHOLDER names left unresolved]} or null.
 */
export function buildConfigFinding(variant, data, currentTitle) {
  var v = VARIANTS[variant];
  if (!v) return null;
  var missing = [];
  var b = v.build(data || {}, missing);
  var t = toText(currentTitle).trim();
  return {
    fields: {
      title: t && v.titleRe.test(t) ? t : v.title,
      description: b.description,
      impact: b.impact,
      recs: b.recs.join('\n'),
      technicalAdd: b.technicalAdd || []    // "Reference: <url>" lines to merge into the technical details (see mergeTechnicalLines)
    },
    missing: missing
  };
}

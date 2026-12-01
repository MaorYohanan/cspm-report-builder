/* Deterministic synthetic findings for the framework spike. Shapes follow .plan/ui-upgrade/shared/data.js. */

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'info';
export type FindingState = '' | 'excluded' | 'temp' | 'ack';

export interface Finding {
  id: string;
  sev: Severity;
  cat: string;
  title: string;
  state: FindingState;
  owner: string;
  priority: 'P1' | 'P2' | 'P3' | 'P4';
  desc: string;
  impact: string;
  recs: string[];
  technical: string[];
}

export const SEVERITY_ORDER: readonly Severity[] = ['critical', 'high', 'medium', 'low', 'info'];
export const SEVERITY_RANK: Record<Severity, number> = { critical: 0, high: 1, medium: 2, low: 3, info: 4 };

const OWNERS = ['רוני לוי', 'איתי שמש', 'מיכל ברק', 'אורי דהן', 'דנה כהן', 'נועה אברהם', 'יובל מזרחי'];
const CATEGORIES = ['CSPM', 'EAPM', 'VULN', 'SECR', 'HSPM', 'KSPM'];
const TITLES = [
  'Service account with Owner role on project is not restricted',
  'Private key found in repository file',
  'VPC firewall rules should restrict MULTIPLE accesses to sensitive ports from the public internet and from unmanaged peer networks',
  'Internet-facing container with a named vulnerability: log4j-core 2.14.1',
  'Cloud Storage bucket allows public access to allUsers',
  'User has excessive permissions: roles/editor on folder',
  'SSH root login is enabled on host',
  'Kubernetes namespace without Pod Security Standards enforcement',
  'Aggregated vulnerabilities: 31 low-severity packages on 6 hosts',
  'Default network exists in project',
  'End-of-life operating system detected: Ubuntu 18.04',
  'Compute instance has an external IP address and a service account with cloud-platform scope',
  'Cloud SQL instance does not require SSL connections for authorized networks',
  'BigQuery dataset is accessible to allAuthenticatedUsers',
];
const DESCS = [
  'לחשבון השירות מוקצה תפקיד Owner ברמת הפרויקט. הרשאה זו מאפשרת שליטה מלאה בכל המשאבים ולכן חורגת מעקרון ההרשאה המינימלית.',
  'נמצא מפתח פרטי בקובץ בתוך מאגר הקוד. המפתח פעיל ומאפשר גישת SSH לשרתי הייצור, וכל מי שיש לו גישה לקוד יכול להשתמש בו.',
  'נמצאו כללי חומת אש המאפשרים גישה מכל כתובת (0.0.0.0/0) לפורטים רגישים, בהם 22, 3389 ו-5432.',
  'בתמונת הקונטיינר קיימת חולשה מוכרת שחשופה לאינטרנט וניתנת לניצול ללא הזדהות.',
];
const IMPACTS = [
  'פגיעה בחשבון השירות מאפשרת לתוקף להשתלט על הפרויקט כולו, למחוק משאבים ולגשת למידע רגיש.',
  'חשיפת שירותים פנימיים לאינטרנט מגדילה משמעותית את משטח התקיפה.',
  'הרצת קוד מרחוק ללא הזדהות והשתלטות על הסביבה.',
];
const RECS = [
  'להסיר את ההרשאה העודפת ולהגדיר תפקיד מותאם עם הרשאות מינימליות',
  'להפעיל Workload Identity במקום מפתחות סטטיים',
  'לבצע סקירת הרשאות רבעונית',
  'לבטל את המפתח מיידית ולהנפיק מפתח חדש',
  'להעביר סודות ל-Secret Manager',
];
const TECH = [
  'Principal: sa-deploy@acme-prod.iam.gserviceaccount.com',
  'Project: acme-prod',
  'Role: roles/owner',
  'Region: me-west1',
  'Resources: fw-allow-ssh, fw-allow-rdp, fw-allow-db',
  'Image: payments-api:3.4',
  'CVE: CVE-2021-44228',
];

/** mulberry32: tiny deterministic PRNG so every run (and every measurement) sees identical data. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function weightedSeverity(r: number): Severity {
  if (r < 0.06) return 'critical';
  if (r < 0.28) return 'high';
  if (r < 0.7) return 'medium';
  if (r < 0.9) return 'low';
  return 'info';
}

export function generateFindings(count = 3000, seed = 20261130): Finding[] {
  const rand = rng(seed);
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(rand() * list.length)] as T;
  const out: Finding[] = [];
  for (let i = 0; i < count; i++) {
    const sev = weightedSeverity(rand());
    const cat = pick(CATEGORIES);
    const stateRoll = rand();
    const state: FindingState = stateRoll < 0.06 ? 'excluded' : stateRoll < 0.1 ? 'temp' : stateRoll < 0.15 ? 'ack' : '';
    const recCount = 1 + Math.floor(rand() * 3);
    out.push({
      id: `${cat}-${String(i + 1).padStart(3, '0')}`,
      sev,
      cat,
      title: pick(TITLES) + (rand() < 0.3 ? ` (${1 + Math.floor(rand() * 40)} resources)` : ''),
      state,
      owner: pick(OWNERS),
      priority: (['P1', 'P2', 'P3', 'P4'] as const)[Math.min(3, SEVERITY_RANK[sev])] ?? 'P4',
      desc: pick(DESCS),
      impact: pick(IMPACTS),
      recs: Array.from({ length: recCount }, () => pick(RECS)),
      technical: Array.from({ length: 2 + Math.floor(rand() * 3) }, () => pick(TECH)),
    });
  }
  return out;
}

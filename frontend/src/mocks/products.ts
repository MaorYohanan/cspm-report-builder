import { FINDINGS } from './findings';
import { RISK_WEIGHTS, countBySeverity, riskScore, riskTier, scanDue } from './selectors';
import { lastPublished } from '../lib/versioning';
import type { ScanFrequency } from '../lib/productRules';
import type { Cloud, Env, PipelineRow, Product, ProductVersion, Severity, VersionDiff, WizSubscription } from './types';

/* ------------------------------------------------------------------ Wiz subscriptions */
export const WIZ_SUBSCRIPTIONS: readonly WizSubscription[] = [
  { id: 'sub-acme-prod', name: 'acme-prod', cloud: 'GCP', providerId: 'projects/acme-prod', env: 'prod', productId: 'payments-platform' },
  { id: 'sub-acme-data', name: 'acme-data', cloud: 'GCP', providerId: 'projects/acme-data', env: 'prod', productId: 'data-lake' },
  { id: 'sub-acme-preprod', name: 'acme-preprod', cloud: 'GCP', providerId: 'projects/acme-preprod', env: 'preprod', productId: 'payments-platform' },
  { id: 'sub-acme-portal', name: 'acme-portal-prod', cloud: 'GCP', providerId: 'projects/acme-portal-prod', env: 'prod', productId: 'customer-portal' },
  { id: 'sub-acme-tools', name: 'acme-internal-tools', cloud: 'GCP', providerId: 'projects/acme-internal-tools', env: 'dev', productId: 'internal-tools' },
  { id: 'sub-acme-auth', name: 'acme-identity', cloud: 'GCP', providerId: 'projects/acme-identity', env: 'prod', productId: 'auth-gateway' },
  { id: 'sub-acme-mobile', name: 'acme-mobile-backend', cloud: 'AWS', providerId: '482910557301', env: 'prod', productId: 'mobile-api' },
  { id: 'sub-acme-analytics', name: 'acme-analytics-wh', cloud: 'Azure', providerId: '7c1d2f08-3a14-4e6b-9b55-0d2a8f6e1c93', env: 'prod', productId: 'analytics-warehouse' },
  { id: 'sub-acme-billing', name: 'acme-billing-legacy', cloud: 'AWS', providerId: '319045872264', env: 'prod', productId: 'legacy-billing' },
  { id: 'sub-acme-sandbox', name: 'acme-sandbox', cloud: 'GCP', providerId: 'projects/acme-sandbox', env: 'dev', productId: null },
];

/* ------------------------------------------------------------------ products */
interface ProductSeed {
  id: string;
  name: string;
  description: string;
  owner: string;
  ownerEmail: string;
  env: Env;
  cloud: Cloud;
  version: string;
  /** Overrides the weighted sum (the current report's score also accounts for dismissed findings). */
  risk?: number;
  scanFrequency: ScanFrequency;
  subscriptionIds: string[];
  severity: Record<Severity, number>;
}

const sev = (critical: number, high: number, medium: number, low: number, info: number): Record<Severity, number> => ({ critical, high, medium, low, info });

const CURRENT_SEVERITY = countBySeverity(FINDINGS);
export const CURRENT_RISK = riskScore(FINDINGS);

/** Other products carry only a severity distribution; their risk is the same weighted sum as the report formula. */
const weighted = (d: Record<Severity, number>): number => (Object.keys(d) as Severity[]).reduce((n, k) => n + d[k] * RISK_WEIGHTS[k], 0);

const SEEDS: ProductSeed[] = [
  { id: 'payments-platform', name: 'payments-platform', description: 'פלטפורמת סליקה ותשלומים: API, עיבוד אצווה ומסד נתונים ראשי', owner: 'דנה כהן', ownerEmail: 'dana.cohen@acme.example', env: 'prod', cloud: 'GCP', version: '2.1', risk: CURRENT_RISK, scanFrequency: 'quarterly', subscriptionIds: ['sub-acme-prod', 'sub-acme-preprod'], severity: CURRENT_SEVERITY },
  { id: 'customer-portal', name: 'customer-portal', description: 'פורטל לקוחות: אתר, שירות התחברות וחשבונות', owner: 'רוני לוי', ownerEmail: 'roni.levi@acme.example', env: 'prod', cloud: 'GCP', version: '1.4', scanFrequency: 'monthly', subscriptionIds: ['sub-acme-portal'], severity: sev(0, 2, 5, 6, 3) },
  { id: 'data-lake', name: 'data-lake', description: 'אגם נתונים ארגוני: BigQuery, Dataflow ודליי Cloud Storage', owner: 'מיכל ברק', ownerEmail: 'michal.barak@acme.example', env: 'preprod', cloud: 'GCP', version: '3.0', scanFrequency: 'quarterly', subscriptionIds: ['sub-acme-data'], severity: sev(0, 0, 2, 3, 4) },
  { id: 'internal-tools', name: 'internal-tools', description: 'כלי עבודה פנימיים: ניהול תקלות, לוחות בקרה ואוטומציות', owner: 'איתי שמש', ownerEmail: 'itai.shemesh@acme.example', env: 'dev', cloud: 'GCP', version: '1.0', scanFrequency: 'monthly', subscriptionIds: ['sub-acme-tools'], severity: sev(5, 9, 10, 5, 2) },
  { id: 'auth-gateway', name: 'auth-gateway', description: 'שער הזדהות מרכזי: OIDC, SSO ו-API gateway', owner: 'אורי דהן', ownerEmail: 'uri.dahan@acme.example', env: 'prod', cloud: 'GCP', version: '2.3', scanFrequency: 'quarterly', subscriptionIds: ['sub-acme-auth'], severity: sev(0, 1, 3, 4, 2) },
  { id: 'mobile-api', name: 'mobile-api', description: 'שרת ה-backend של אפליקציית הנייד, ריצה ב-AWS', owner: 'נועה אברהם', ownerEmail: 'noa.abraham@acme.example', env: 'prod', cloud: 'AWS', version: '4.2', scanFrequency: 'monthly', subscriptionIds: ['sub-acme-mobile'], severity: sev(1, 3, 6, 5, 2) },
  { id: 'analytics-warehouse', name: 'analytics-warehouse', description: 'מחסן נתונים אנליטי ב-Azure Synapse עם צינורות ETL', owner: 'יובל מזרחי', ownerEmail: 'yuval.mizrahi@acme.example', env: 'prod', cloud: 'Azure', version: '1.8', scanFrequency: 'quarterly', subscriptionIds: ['sub-acme-analytics'], severity: sev(1, 2, 5, 7, 1) },
  { id: 'legacy-billing', name: 'legacy-billing', description: 'מערכת חיוב ישנה בתהליך פרישה, ריצה ב-AWS', owner: 'דנה כהן', ownerEmail: 'dana.cohen@acme.example', env: 'prod', cloud: 'AWS', version: '5.7', scanFrequency: 'monthly', subscriptionIds: ['sub-acme-billing'], severity: sev(2, 6, 8, 3, 1) },
];

/* ------------------------------------------------------------------ versions */
function v(productId: string, version: string, status: 'draft' | 'published', risk: number, findingsCount: number, date: string, author: string, note: string): ProductVersion {
  return { id: `${productId}@${version}`, productId, version, status, risk, tier: riskTier(risk), findingsCount, date, author, note };
}

/** Oldest first. The latest version of payments-platform is a draft whose risk is the live computed score. */
export const PRODUCT_VERSIONS: readonly ProductVersion[] = [
  v('payments-platform', '1.0', 'published', 78, 64, '2026-02-20', 'דנה כהן', 'דוח בסיס ראשון לאחר העלייה לייצור'),
  v('payments-platform', '1.1', 'published', 69, 58, '2026-05-08', 'דנה כהן', 'תיקון חשבונות שירות ופתיחת מפתחות ישנים'),
  v('payments-platform', '2.0', 'published', 64, 55, '2026-08-14', 'רוני לוי', 'מעבר ל-GKE והחלפת מסד הנתונים'),
  v('payments-platform', '2.1', 'draft', CURRENT_RISK, FINDINGS.length, '2026-11-30', 'דנה כהן', 'טיוטה בעבודה: ייבוא מ-Wiz וסקירת חריגים'),
  v('customer-portal', '1.2', 'published', 31, 22, '2026-06-02', 'רוני לוי', ''),
  v('customer-portal', '1.3', 'published', 26, 19, '2026-09-10', 'רוני לוי', 'חיזוק מדיניות ה-TLS'),
  v('customer-portal', '1.4', 'published', 22, 16, '2026-11-14', 'רוני לוי', 'סריקה רבעונית'),
  v('data-lake', '2.8', 'published', 17, 13, '2026-07-21', 'מיכל ברק', ''),
  v('data-lake', '3.0', 'published', 7, 9, '2026-11-24', 'מיכל ברק', 'גרסה ראשית לאחר ארגון מחדש של הדליים'),
  v('internal-tools', '1.0', 'draft', 72, 31, '2026-11-20', 'איתי שמש', 'טיוטה ראשונה, טרם נסרקה'),
  v('auth-gateway', '2.2', 'published', 19, 12, '2026-08-30', 'אורי דהן', ''),
  v('auth-gateway', '2.3', 'published', 13, 10, '2026-11-20', 'אורי דהן', ''),
  v('mobile-api', '4.1', 'published', 44, 21, '2026-08-09', 'נועה אברהם', ''),
  v('mobile-api', '4.2', 'published', 30, 17, '2026-11-09', 'נועה אברהם', ''),
  v('analytics-warehouse', '1.7', 'published', 36, 18, '2026-08-31', 'יובל מזרחי', ''),
  v('analytics-warehouse', '1.8', 'published', 27, 16, '2026-11-02', 'יובל מזרחי', ''),
  v('legacy-billing', '5.6', 'published', 61, 22, '2026-07-15', 'דנה כהן', ''),
  v('legacy-billing', '5.7', 'published', 45, 20, '2026-09-15', 'דנה כהן', 'ללא סריקה חדשה מאז'),
];

export function versionsOf(productId: string): ProductVersion[] {
  return PRODUCT_VERSIONS.filter((x) => x.productId === productId);
}

export const PRODUCTS: readonly Product[] = SEEDS.map((s) => {
  const versions = PRODUCT_VERSIONS.filter((x) => x.productId === s.id);
  const published = lastPublished(versions);
  const lastPublishedAt = published?.date ?? null;
  const due = scanDue(lastPublishedAt, s.scanFrequency);
  return {
    id: s.id,
    name: s.name,
    description: s.description,
    owner: s.owner,
    ownerEmail: s.ownerEmail,
    env: s.env,
    cloud: s.cloud,
    version: s.version,
    risk: s.risk ?? weighted(s.severity),
    tier: riskTier(s.risk ?? weighted(s.severity)),
    lastPublishedAt,
    lastPublishedVersion: published?.version ?? null,
    draftExists: versions.at(-1)?.status === 'draft',
    scanFrequency: s.scanFrequency,
    scanStatus: due.status,
    subscriptionIds: s.subscriptionIds,
    openFindings: Object.values(s.severity).reduce((a, b) => a + b, 0),
    severity: s.severity,
  };
});

export const PRODUCT_BY_ID: ReadonlyMap<string, Product> = new Map(PRODUCTS.map((p) => [p.id, p]));

/** Mock "current user" owns payments-platform and legacy-billing. */
export const CURRENT_PRODUCT_ID = 'payments-platform';

/* ------------------------------------------------------------------ diff (payments-platform 2.0 -> 2.1) */
export const VERSION_DIFFS: readonly VersionDiff[] = [
  {
    productId: 'payments-platform',
    from: '2.0',
    to: '2.1',
    added: [
      { id: 'CSPM-002', title: 'Cloud Storage bucket allows public access to allUsers', severity: 'critical' },
      { id: 'SECR-005', title: 'Cloud API key found in container image layer', severity: 'high' },
      { id: 'DSPM-001', title: 'Sensitive data (credit card numbers) stored in a publicly reachable database snapshot', severity: 'high' },
      { id: 'NEXP-001', title: 'Publicly exposed internal admin panel reachable on port 8443', severity: 'medium' },
    ],
    removed: [
      { id: 'CSPM-010', title: 'Cloud SQL instance has a public IP address', severity: 'high' },
      { id: 'EAPM-002', title: 'Service account with Editor role on project', severity: 'high' },
      { id: 'HSPM-003', title: 'Unattended upgrades are not enabled on host', severity: 'medium' },
      { id: 'VULN-006', title: 'Aggregated vulnerabilities: 44 low-severity packages on 9 hosts', severity: 'low' },
      { id: 'EOLM-001', title: 'End-of-life operating system detected: CentOS 7', severity: 'info' },
    ],
    changed: [
      { id: 'EAPM-003', title: 'Service account with Owner role on project is not restricted', severity: 'critical', change: 'החומרה עלתה מ-גבוה ל-קריטי' },
      { id: 'CSPM-014', title: 'VPC firewall rules should restrict MULTIPLE accesses to sensitive ports', severity: 'high', change: 'מספר הכללים עלה מ-9 ל-14' },
      { id: 'VULN-001', title: 'Internet-facing container with a named vulnerability: log4j-core 2.14.1', severity: 'critical', change: 'הוחרג זמנית עד פרסום גרסה 3.5' },
    ],
    riskBefore: 64,
    riskAfter: CURRENT_RISK,
    narrative:
      'בין גרסה 2.0 ל-2.1 ציון הסיכון ירד, אך תמונת החומרה השתנתה: נסגרו שני ממצאים בחומרה גבוהה (חשיפת Cloud SQL והרשאות Editor), ובמקביל התווספו חשיפה ציבורית של דלי ייצוא ושל צילום מסד נתונים עם נתוני כרטיסי אשראי. מומלץ לטפל בשני אלה לפני פרסום הגרסה, שכן הם חושפים נתוני לקוחות. הרשאת Owner של חשבון השירות עלתה לחומרה קריטית ועדיין פתוחה.',
  },
  {
    productId: 'payments-platform',
    from: '1.1',
    to: '2.0',
    added: [{ id: 'KSPM-002', title: 'Container is running in privileged mode', severity: 'high' }],
    removed: [
      { id: 'CSPM-004', title: 'Compute instance allows project-wide SSH keys', severity: 'medium' },
      { id: 'VULN-009', title: 'Virtual machine with a named vulnerability: bash 5.0 (CVE-2022-3715)', severity: 'low' },
    ],
    changed: [{ id: 'CSPM-021', title: 'Cloud SQL instance does not require SSL connections', severity: 'high', change: 'עבר ממכונה ל-Cloud SQL מנוהל' }],
    riskBefore: 69,
    riskAfter: 64,
    narrative: 'המעבר ל-GKE הוריד את מספר הממצאים ברמת השרת, אך הכניס ממצא חדש של קונטיינר מורשה בחומרה גבוהה.',
  },
];

export function diffFor(productId: string, from: string, to: string): VersionDiff | undefined {
  return VERSION_DIFFS.find((d) => d.productId === productId && d.from === from && d.to === to);
}

/* ------------------------------------------------------------------ pipeline rows */
export const PIPELINE: readonly PipelineRow[] = PRODUCTS.map((p) => {
  const due = scanDue(p.lastPublishedAt, p.scanFrequency);
  return {
    productId: p.id,
    name: p.name,
    owner: p.owner,
    env: p.env,
    status: due.status,
    lastPublishedAt: p.lastPublishedAt,
    daysOverdue: due.daysOverdue,
    nextDue: due.nextDue,
    frequency: p.scanFrequency,
    risk: p.risk,
    tier: p.tier,
    trend: versionsOf(p.id).map((x) => x.risk),
  };
});

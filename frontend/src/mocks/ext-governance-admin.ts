/**
 * Fixture EXTENSION of the governance-admin screens (additive only; the shared fixtures are untouched).
 * Everything here is derived from them or clearly fictional, in the same frozen mock world (today = 2026-11-30).
 */
import { ORG_TEMPLATES, AUDIT_EVENTS, USERS } from './admin';
import { FILTER_RULES, MEMORY_ENTRIES } from './governance';
import { PRODUCT_VERSIONS, PRODUCTS } from './products';
import type { AuditEvent, Category, MemoryEntry, OrgTemplate, Priority, Severity } from './types';

/* ------------------------------------------------------------------ organisation templates: ALL fields */
export interface FullTemplate {
  id: string;
  name: string;
  category: Category;
  severity: Severity;
  /** Finding title the template fills in (English, Wiz style). */
  title: string;
  description: string;
  impact: string;
  recommendations: string;
  technical: string;
  policies: string;
  priority: Priority;
  owner: string;
  active: boolean;
  createdAt: string;
  createdBy: string;
}

const IMPACT: Record<Category, string> = {
  CSPM: 'חשיפה של משאבי ענן עלולה לאפשר גישה לא מורשית לנתוני הארגון.',
  EAPM: 'הרשאות עודפות מאפשרות לתוקף שהשיג זהות אחת להתפשט ולשלוט בסביבה.',
  VULN: 'ניצול החולשה עלול לאפשר הרצת קוד מרחוק ושליטה בשירות.',
  SECR: 'סוד שנחשף מאפשר התחזות לשירות או למשתמש ללא כל אימות נוסף.',
  HSPM: 'תצורת שרת חלשה מקלה על תוקף להסלים הרשאות לאחר חדירה ראשונית.',
  KSPM: 'היעדר בקרות ברמת האשכול מאפשר לעומס עבודה פרוץ לפגוע בעומסים אחרים.',
  DSPM: 'נתונים רגישים בלתי מוגנים חושפים את הארגון לדליפה ולחבות רגולטורית.',
  EOLM: 'מערכת ללא תמיכה אינה מקבלת תיקוני אבטחה ומהווה נקודת תורפה קבועה.',
};

const RECOMMENDATION: Record<Category, string> = {
  CSPM: 'להגביל את ההגדרה לפי עקרון הנחיצות ולהפעיל מדיניות ארגונית שמונעת חזרה.',
  EAPM: 'להחליף את ההרשאה בתפקיד מותאם עם הרשאות מינימליות ולבצע סקירה תקופתית.',
  VULN: 'לשדרג לגרסה מתוקנת, לפרוס מחדש ולהפעיל סריקת חולשות בצנרת הפריסה.',
  SECR: 'לבטל את הסוד, להנפיק חדש ולשמור אותו ב-Secret Manager במקום בקוד.',
  HSPM: 'להחיל את ההקשחה לפי ה-Benchmark ולהטמיע אותה בתבנית ההתקנה של השרתים.',
  KSPM: 'להוסיף אכיפה ברמת מרחב השמות ולוודא שעומסי העבודה עומדים בה.',
  DSPM: 'למסך או להצפין את הנתונים ולהגביל את הגישה לבעלי צורך עסקי.',
  EOLM: 'לתכנן שדרוג לגרסה נתמכת ובינתיים לבודד את המערכת מהרשת הכללית.',
};

const TECHNICAL: Record<Category, string> = {
  CSPM: 'Resource: {resource}\nProject: {project}\nRule: {rule}',
  EAPM: 'Principal: {principal}\nRole: {role}\nProject: {project}',
  VULN: 'Image: {image}\nCVE: {cve}\nFixed in: {fixedVersion}',
  SECR: 'Path: {path}\nType: {secretType}\nFirst seen: {firstSeen}',
  HSPM: 'Host: {host}\nBenchmark: {benchmark}\nRule: {rule}',
  KSPM: 'Cluster: {cluster}\nNamespace: {namespace}\nWorkload: {workload}',
  DSPM: 'Dataset: {dataset}\nClassifier: {classifier}\nRecords: {count}',
  EOLM: 'Host: {host}\nOS: {os}\nEnd of support: {eol}',
};

const POLICIES: Record<Category, string> = {
  CSPM: 'CIS GCP Foundations 3.0\nISO 27001 A.8.9',
  EAPM: 'CIS GCP Foundations 3.0 (IAM)\nNIST 800-53 AC-6',
  VULN: 'NIST 800-53 RA-5\nPCI DSS 6.3.3',
  SECR: 'NIST 800-53 IA-5\nISO 27001 A.5.17',
  HSPM: 'CIS Ubuntu Linux 22.04 Benchmark\nISO 27001 A.8.9',
  KSPM: 'CIS GKE Benchmark 1.5',
  DSPM: 'ISO 27001 A.8.10\nGDPR Art. 32',
  EOLM: 'NIST 800-53 SA-22\nISO 27001 A.8.8',
};

const PRIORITY_BY_SEVERITY: Record<Severity, Priority> = { critical: 'P1', high: 'P2', medium: 'P3', low: 'P4', info: 'P4' };

export function toFullTemplate(t: OrgTemplate): FullTemplate {
  return {
    id: t.id,
    name: t.name,
    category: t.category,
    severity: t.severity,
    title: t.titlePattern,
    description: t.body,
    impact: IMPACT[t.category],
    recommendations: RECOMMENDATION[t.category],
    technical: TECHNICAL[t.category],
    policies: POLICIES[t.category],
    priority: PRIORITY_BY_SEVERITY[t.severity],
    owner: t.updatedBy,
    active: t.active,
    createdAt: t.updatedAt,
    createdBy: t.updatedBy,
  };
}

export const FULL_TEMPLATES: readonly FullTemplate[] = ORG_TEMPLATES.map(toFullTemplate);

/* ------------------------------------------------------------------ product memory: history of one entry */
export type MemoryHistoryKind = 'created' | 'matched' | 'looseMatched' | 'stale' | 'consumed';
export interface MemoryHistoryItem {
  kind: MemoryHistoryKind;
  at: string;
  by?: string;
  /** Report version the event happened in, when known. */
  version?: string;
}

/** Derived timeline (newest first): creation, the latest match, and the lifecycle step that produced the current status. */
export function memoryHistory(e: MemoryEntry): MemoryHistoryItem[] {
  const items: MemoryHistoryItem[] = [{ kind: 'created', at: e.createdAt, by: e.createdBy }];
  if (e.lastSeen && e.lastSeen !== e.createdAt) items.push({ kind: e.looseMatch ? 'looseMatched' : 'matched', at: e.lastSeen, version: '2.1' });
  if (e.status === 'stale') items.push({ kind: 'stale', at: '2026-11-28' });
  if (e.status === 'tempConsumed') items.push({ kind: 'consumed', at: e.lastSeen ?? e.createdAt, version: '2.0' });
  return items.sort((a, b) => b.at.localeCompare(a.at));
}

/* ------------------------------------------------------------------ audit log: pretty JSON details */
/** The structured `details` payload of an event (the real log stores compact JSON text; this is its parsed shape). */
export function auditDetails(e: AuditEvent): Record<string, unknown> {
  const base: Record<string, unknown> = { summary: e.details };
  switch (e.action) {
    case 'user.role_change':
      return { ...base, user_id: e.entity.id, from: 'editor', to: 'viewer' };
    case 'wiz.import':
      return { ...base, imported: 60, query_types: ['configurationFindings', 'vulnerabilityFindings', 'excessiveAccessFindings'], subscription: 'acme-prod' };
    case 'scan.finish':
      return { ...base, status: e.outcome === 'error' ? 'partial' : 'done', fetched: 118, imported: 16, excluded_by_rules: 4, failed_query_types: e.outcome === 'error' ? ['networkExposures', 'inventoryFindings'] : [] };
    case 'rule.create':
      return { ...base, rule_id: e.entity.id, field: 'title_namespace', operator: 'regex' };
    case 'backup.create':
      return { ...base, filename: 'cspm-backup-20261102-110000.zip', row_counts: { users: 10, products: 8, findings: 412 } };
    default:
      return { ...base, ...(e.productId ? { product_id: e.productId } : {}), outcome: e.outcome };
  }
}

/** Entity types and the products that appear in the log (filter options). */
export const AUDIT_ENTITY_TYPES: readonly string[] = [...new Set(AUDIT_EVENTS.map((e) => e.entity.type))].sort();
export const AUDIT_ACTORS: readonly string[] = [...new Set(AUDIT_EVENTS.map((e) => e.actor))].sort((a, b) => a.localeCompare(b, 'he'));

/* ------------------------------------------------------------------ backup: entities of the real backup ZIP */
export interface BackupEntity {
  /** File inside the ZIP (backend/routes/admin.py `_MODELS`). */
  file: string;
  count: number;
}

const versionFindings = PRODUCT_VERSIONS.reduce((sum, v) => sum + v.findingsCount, 0);

/** The seven entity files of a backup ZIP with today's row counts (derived from the fixtures). */
export const BACKUP_ENTITIES: readonly BackupEntity[] = [
  { file: 'users.json', count: USERS.length },
  { file: 'products.json', count: PRODUCTS.length },
  { file: 'finding_templates.json', count: ORG_TEMPLATES.length },
  { file: 'exclude_rules.json', count: FILTER_RULES.length },
  { file: 'report_snapshots.json', count: PRODUCT_VERSIONS.length },
  { file: 'findings.json', count: versionFindings },
  { file: 'product_memory.json', count: MEMORY_ENTRIES.length },
];

/** Row counts inside an (older) restorable backup: the mock restore preview compares these with BACKUP_ENTITIES. */
export const RESTORE_PREVIEW_COUNTS: Readonly<Record<string, number>> = {
  'users.json': USERS.length - 1,
  'products.json': PRODUCTS.length,
  'finding_templates.json': ORG_TEMPLATES.length - 1,
  'exclude_rules.json': FILTER_RULES.length - 3,
  'report_snapshots.json': PRODUCT_VERSIONS.length - 4,
  'findings.json': versionFindings - 86,
  'product_memory.json': MEMORY_ENTRIES.length - 5,
};

/** Limits enforced by the real restore endpoint (backend/routes/admin.py). */
export const RESTORE_LIMITS = { maxBytes: 500 * 1024 * 1024, maxFiles: 100 } as const;

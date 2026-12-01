/**
 * Fixture extension of the `import-export` owner group (Wiz result rows, smart templates, scan scripts).
 * Everything here is deterministic (seeded) and derived from the shared fixtures; nothing is random at runtime.
 */
import { FINDINGS } from './findings';
import { PRODUCT_BY_ID, WIZ_SUBSCRIPTIONS } from './products';
import { SCAN_RESULTS } from './scans';
import { WIZ_QUERY_TYPES, WIZ_QUERY_TYPE_BY_ID } from './wiz';
import type { Severity, WizQueryTypeId, WizSubscription } from './types';

/* ------------------------------------------------------------------ Wiz result rows */
export const WIZ_STATUSES = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'REJECTED'] as const;
export type WizStatus = (typeof WIZ_STATUSES)[number];

export interface WizRow {
  id: string;
  typeId: WizQueryTypeId;
  title: string;
  severity: Severity;
  status: WizStatus;
  /** Cloud resource the finding is about. */
  resource: string;
  subscription: string;
  /** 8-hex short id and the full UUID (by-id mode accepts both). */
  shortId: string;
  uuid: string;
  /** Native Wiz rule / control id (by-id mode also accepts it). */
  ruleId: string;
  createdAt: string;
}

/** How many rows each query type holds before the default bulk filter (High + Critical) is applied. */
const COUNTS: Record<WizQueryTypeId, number> = {
  issues: 34,
  configurationFindings: 41,
  vulnerabilityFindings: 28,
  hostConfigurationRuleAssessments: 16,
  dataFindingsV2: 12,
  secretInstances: 10,
  excessiveAccessFindings: 14,
  networkExposures: 11,
  inventoryFindings: 8,
  endOfLifeFindings: 9,
  softwareSupplyChainFindings: 9,
  malwareFindings: 4,
};

const RESOURCE_KINDS: Record<string, string[]> = {
  CSPM: ['bucket', 'vm-instance', 'firewall-rule', 'sql-instance', 'load-balancer'],
  EAPM: ['service-account', 'iam-binding', 'role-grant'],
  VULN: ['container-image', 'vm-instance', 'pod'],
  SECR: ['repo-file', 'image-layer', 'config-file'],
  HSPM: ['vm-instance', 'node-pool'],
  KSPM: ['pod', 'namespace'],
  DSPM: ['dataset', 'bucket', 'db-snapshot'],
  EOLM: ['vm-instance', 'os-image'],
};

const SEVERITY_WHEEL: Severity[] = ['critical', 'high', 'high', 'medium', 'low', 'high', 'critical', 'medium', 'info', 'high', 'medium', 'low'];

/** Small deterministic generator (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hex = (rand: () => number, len: number): string => Array.from({ length: len }, () => Math.floor(rand() * 16).toString(16)).join('');

function titlePool(typeId: WizQueryTypeId): string[] {
  const type = WIZ_QUERY_TYPE_BY_ID.get(typeId);
  const category = type?.category ?? 'CSPM';
  const titles = [...new Set(FINDINGS.filter((f) => f.category === category).map((f) => f.title))];
  // Types that share a category get disjoint slices so a table does not repeat another type's titles.
  const siblings = WIZ_QUERY_TYPES.filter((t) => t.category === category);
  const index = siblings.findIndex((t) => t.id === typeId);
  const sliced = titles.filter((_, i) => siblings.length === 0 || i % siblings.length === index);
  return sliced.length > 0 ? sliced : titles.length > 0 ? titles : ['Wiz finding without a template'];
}

function buildRows(typeId: WizQueryTypeId): WizRow[] {
  const type = WIZ_QUERY_TYPE_BY_ID.get(typeId);
  const category = type?.category ?? 'CSPM';
  const rand = rng(typeId.length * 7919 + (typeId.codePointAt(0) ?? 1) * 104729);
  const pool = titlePool(typeId);
  const kinds = RESOURCE_KINDS[category] ?? ['resource'];
  const subs = WIZ_SUBSCRIPTIONS.filter((s) => s.productId === 'payments-platform' || s.env === 'prod');
  const count = COUNTS[typeId];
  const rows: WizRow[] = [];
  for (let i = 0; i < count; i += 1) {
    const title = pool[i % pool.length] ?? 'Wiz finding';
    const sub = subs[Math.floor(rand() * subs.length)] ?? WIZ_SUBSCRIPTIONS[0];
    const kind = kinds[Math.floor(rand() * kinds.length)] ?? 'resource';
    const short = hex(rand, 8);
    const uuid = `${short}-${hex(rand, 4)}-4${hex(rand, 3)}-a${hex(rand, 3)}-${hex(rand, 12)}`;
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24);
    rows.push({
      id: `${typeId}-${String(i + 1).padStart(3, '0')}`,
      typeId,
      title,
      severity: SEVERITY_WHEEL[(i + Math.floor(rand() * 4)) % SEVERITY_WHEEL.length] ?? 'medium',
      status: i % 9 === 4 ? 'IN_PROGRESS' : i % 13 === 7 ? 'RESOLVED' : 'OPEN',
      resource: `${kind}-${String(100 + Math.floor(rand() * 899))}`,
      subscription: sub?.name ?? 'acme-prod',
      shortId: short,
      uuid,
      ruleId: `wc-${category.toLowerCase()}-${slug.length % 7}${(slug.codePointAt(0) ?? 97) % 90}`,
      createdAt: `2026-11-${String(1 + Math.floor(rand() * 28)).padStart(2, '0')}`,
    });
  }
  return rows;
}

const ROW_CACHE = new Map<WizQueryTypeId, WizRow[]>();

/** All rows of a query type (before any filter). */
export function wizRowsFor(typeId: WizQueryTypeId): readonly WizRow[] {
  let rows = ROW_CACHE.get(typeId);
  if (!rows) {
    rows = buildRows(typeId);
    ROW_CACHE.set(typeId, rows);
  }
  return rows;
}

export interface WizQueryParams {
  typeId: WizQueryTypeId;
  severities: readonly Severity[];
  statuses: readonly WizStatus[];
  /** Subscription name filter; null = every subscription. */
  subscription: string | null;
}

/** Filtered query (also used by bulk with the default filter: High + Critical, any status except RESOLVED/REJECTED). */
export function queryWizRows({ typeId, severities, statuses, subscription }: WizQueryParams): WizRow[] {
  return wizRowsFor(typeId).filter(
    (r) => (severities.length === 0 || severities.includes(r.severity)) && (statuses.length === 0 || statuses.includes(r.status)) && (subscription === null || r.subscription === subscription),
  );
}

/** Rule of the bulk default filter (shown in the "defaults" note). */
export const BULK_DEFAULT_SEVERITIES: readonly Severity[] = ['critical', 'high'];
export const BULK_DEFAULT_STATUSES: readonly WizStatus[] = ['OPEN', 'IN_PROGRESS'];

/** Rows the mock marks as excluded by active filter rules, per type (the bulk summary links to the rules). */
export function excludedByRulesFor(typeId: WizQueryTypeId): number {
  const raw = wizRowsFor(typeId).filter((r) => BULK_DEFAULT_SEVERITIES.includes(r.severity) && BULK_DEFAULT_STATUSES.includes(r.status)).length;
  return Math.floor(raw * 0.4);
}

export type ByIdLookup = { kind: 'found'; row: WizRow; matches: number } | { kind: 'not-found' } | { kind: 'invalid' };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHORT_RE = /^[0-9a-f]{8}$/i;
const RULE_RE = /^[a-z][a-z0-9]*([-_][a-z0-9]+)+$/i;

export const isWizIdFormat = (value: string): boolean => UUID_RE.test(value.trim()) || SHORT_RE.test(value.trim()) || RULE_RE.test(value.trim());

/** By-id lookup: UUID, 8-hex short id or a native rule id. Only types with `findById` are searched. */
export function lookupWizId(value: string, subscription: string | null): ByIdLookup {
  const q = value.trim().toLowerCase();
  if (!isWizIdFormat(q)) return { kind: 'invalid' };
  const pool = WIZ_QUERY_TYPES.filter((t) => t.findById).flatMap((t) => wizRowsFor(t.id));
  const scoped = subscription === null ? pool : pool.filter((r) => r.subscription === subscription);
  const hits = scoped.filter((r) => r.uuid === q || r.shortId === q || r.ruleId === q);
  const first = hits[0];
  return first ? { kind: 'found', row: first, matches: hits.length } : { kind: 'not-found' };
}

/** A real short id, a UUID and a rule id of the fixtures (used as input examples). */
export const WIZ_ID_EXAMPLES = ((): { short: string; uuid: string; rule: string } => {
  const row = wizRowsFor('issues')[0];
  return { short: row?.shortId ?? '1a2b3c4d', uuid: row?.uuid ?? '1a2b3c4d-0000-4000-a000-000000000000', rule: row?.ruleId ?? 'wc-cspm-123' };
})();

/* ------------------------------------------------------------------ async project autocomplete */
export interface WizProject {
  id: string;
  name: string;
  detail: string;
}

const EXTRA_PROJECTS: WizProject[] = [
  { id: 'proj-acme-shared', name: 'acme-shared-services', detail: 'projects/acme-shared-services · GCP' },
  { id: 'proj-acme-ml', name: 'acme-ml-platform', detail: 'projects/acme-ml-platform · GCP' },
  { id: 'proj-acme-dr', name: 'acme-dr-site', detail: '738110245519 · AWS' },
];

export const WIZ_PROJECTS: readonly WizProject[] = [
  ...WIZ_SUBSCRIPTIONS.map((s: WizSubscription) => ({ id: s.id, name: s.name, detail: `${s.providerId} · ${s.cloud}` })),
  ...EXTRA_PROJECTS,
];

/** Server-side autocomplete stand-in: name or provider id substring, capped at 8. */
export function searchWizProjects(query: string): WizProject[] {
  const q = query.trim().toLowerCase();
  const hits = q === '' ? WIZ_PROJECTS : WIZ_PROJECTS.filter((p) => `${p.name} ${p.detail}`.toLowerCase().includes(q));
  return hits.slice(0, 8);
}

/* ------------------------------------------------------------------ smart templates */
export interface SmartTemplate {
  id: string;
  name: string;
  /** Lower-case needle matched against the Wiz title. */
  needle: string;
  /** Hebrew text the template writes into the finding (finding content, not UI chrome). */
  rewrite: string;
}

export const SMART_TEMPLATES: readonly SmartTemplate[] = [
  { id: 'tpl-secr-key', name: '[SECR] Private Key', needle: 'private key', rewrite: 'נמצא מפתח פרטי חשוף בקוד המקור. המפתח מאפשר גישה מאומתת למשאבי הארגון ללא סיסמה, ולכן יש לבטל אותו מיידית, להנפיק מפתח חדש ולהעביר את הסוד לניהול סודות מרכזי.' },
  { id: 'tpl-eapm-owner', name: '[EAPM] Owner role', needle: 'owner role', rewrite: 'לחשבון שירות מוקצה תפקיד Owner ברמת הפרויקט. ההרשאה רחבה בהרבה מהנדרש לתפעול השוטף; מומלץ להחליף אותה בתפקיד מותאם עם הרשאות מינימליות.' },
  { id: 'tpl-cspm-public', name: '[CSPM] Public storage', needle: 'allusers', rewrite: 'דלי האחסון פתוח לקריאה לכל משתמש באינטרנט. יש להפעיל חסימת גישה ציבורית ברמת הארגון ולבדוק ביומני הגישה אם נעשתה גישה חיצונית.' },
  { id: 'tpl-vuln-java', name: '[VULN] Log4j', needle: 'log4j', rewrite: 'בתמונת הקונטיינר קיימת חולשת Log4Shell והשירות חשוף לאינטרנט. יש לשדרג לגרסה מתוקנת, לבנות את התמונה מחדש ולהוסיף כלל WAF זמני.' },
  { id: 'tpl-hspm-ssh', name: '[HSPM] SSH hardening', needle: 'ssh', rewrite: 'תצורת SSH בשרת חלשה מהמומלץ: יש לבטל כניסת root, לדרוש מפתחות במקום סיסמאות ולהגביל את הגישה לרשת הניהול.' },
];

export interface PlannedTemplate {
  row: WizRow;
  template: SmartTemplate;
}

/** Which of the rows about to be imported a smart template would rewrite. */
export function planSmartTemplates(rows: readonly WizRow[]): PlannedTemplate[] {
  const out: PlannedTemplate[] = [];
  for (const row of rows) {
    const template = SMART_TEMPLATES.find((tpl) => row.title.toLowerCase().includes(tpl.needle));
    if (template) out.push({ row, template });
  }
  return out;
}

/* ------------------------------------------------------------------ memory carry-forward */
export interface MemoryApplyResult {
  matched: number;
  loose: number;
  unmatched: number;
}

const normTitle = (s: string): string => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Product-memory result of an import. Memory keys are title + resource: a known title on a known resource is a match, a
 * known title elsewhere is a loose match (needs a human), anything else is unmatched. The resource split is deterministic
 * (last digit of the resource number) so every run of the mock shows the same believable spread.
 */
export function applyMemory(rows: readonly WizRow[]): MemoryApplyResult {
  const known = new Set(FINDINGS.map((f) => normTitle(f.title)));
  const out: MemoryApplyResult = { matched: 0, loose: 0, unmatched: 0 };
  for (const r of rows) {
    if (!known.has(normTitle(r.title))) out.unmatched += 1;
    else {
      const digit = Number(r.resource.slice(-1)) || 0;
      if (digit % 3 === 0) out.matched += 1;
      else if (digit % 3 === 1) out.loose += 1;
      else out.unmatched += 1;
    }
  }
  return out;
}

/* ------------------------------------------------------------------ new-scan script */
export interface ScanStep {
  type: WizQueryTypeId;
  status: 'ok' | 'failed';
  count: number;
  error?: string;
}

export interface ScanScript {
  steps: ScanStep[];
  fetched: number;
  imported: number;
  excludedByRules: number;
  skippedRules: Array<{ ruleId: string; reason: string }>;
  rulesLoadFailed: boolean;
  draftVersion: string;
  /** Overall outcome: `failed` = nothing usable (auth), `partial` = some types failed, `done` = clean. */
  outcome: 'done' | 'partial' | 'failed';
}

/**
 * Script of a mock scan for a product and a set of query types. The last finished server scan of the product (if any)
 * decides which types fail; deselecting a failing type makes the next run clean (gap G6: per-scan type choice).
 */
export function scanScriptFor(productId: string, types: readonly WizQueryTypeId[]): ScanScript {
  const source = [...SCAN_RESULTS].reverse().find((s) => s.productId === productId && s.status !== 'running');
  const product = PRODUCT_BY_ID.get(productId);
  const draft = source?.draftVersion ?? product?.version ?? '1.0';
  const steps: ScanStep[] = types.map((type, i) => {
    const known = source?.queryTypes.find((q) => q.type === type);
    // A failed server scan (expired credentials) fails every type again until the cause is fixed.
    if (source?.status === 'failed') return { type, status: 'failed', count: 0, error: source.queryTypes[0]?.error ?? 'failed' };
    if (known?.status === 'failed') return { type, status: 'failed', count: 0, error: known.error ?? 'failed' };
    const count = known && known.status === 'ok' ? known.count : 3 + ((i * 7 + productId.length) % 17);
    return { type, status: 'ok', count };
  });
  const fetched = steps.reduce((n, s) => n + s.count, 0);
  const everyFailed = steps.length > 0 && steps.every((s) => s.status === 'failed');
  const ratio = source && source.fetched > 0 ? { ex: source.excludedByRules / source.fetched, im: source.imported / source.fetched } : { ex: 0.55, im: 0.22 };
  const failed = steps.some((s) => s.status === 'failed');
  const outcome = everyFailed ? 'failed' : failed ? 'partial' : 'done';
  return {
    steps,
    fetched,
    imported: outcome === 'failed' ? 0 : Math.round(fetched * ratio.im),
    excludedByRules: outcome === 'failed' ? 0 : Math.round(fetched * ratio.ex),
    skippedRules: outcome === 'partial' || outcome === 'done' ? (source?.status === 'partial' ? [...source.skippedRules] : []) : [],
    rulesLoadFailed: source?.rulesLoadFailed ?? false,
    draftVersion: draft,
    outcome,
  };
}

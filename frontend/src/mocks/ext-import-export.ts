/**
 * Fixture extension of the `import-export` owner group (Wiz result rows, smart templates, scan scripts).
 * Everything here is deterministic (seeded) and derived from the shared fixtures; nothing is random at runtime.
 *
 * 2026-12-01 corrections (audit B): rows carry what the import-time filters read (category, paths, namespace, principal and
 * remediation), the user rules and the built-in Google-default-service-account filter are applied for real, and the
 * per-type filter capabilities live in `./wiz` (`WIZ_FILTER_CAPS`).
 */
import { FILTER_RULES } from './governance';
import { FINDINGS } from './findings';
import { PRODUCT_BY_ID, WIZ_SUBSCRIPTIONS } from './products';
import { SCAN_RESULTS } from './scans';
import { WIZ_DYNAMIC_CATEGORY, WIZ_FILTER_CAPS, WIZ_QUERY_TYPES, WIZ_QUERY_TYPE_BY_ID, WIZ_UNSCOPED, bulkDefaultsFor, wizSeverityValue } from './wiz';
import type { Category, FilterRule, Severity, WizQueryTypeId, WizSubscription } from './types';

/* ------------------------------------------------------------------ Wiz result rows */
export const WIZ_STATUSES = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'REJECTED'] as const;
export type WizStatus = (typeof WIZ_STATUSES)[number];
/** CSPM (`configurationFindings`) filters by "Result" instead of status: the route sends `status` as `result`. */
export const WIZ_RESULTS = ['PASS', 'FAIL', 'ERROR', 'NOT_ASSESSED'] as const;
export type WizResult = (typeof WIZ_RESULTS)[number];
export type WizRemediation = 'DELETE_PRINCIPAL' | 'DETACH_POLICY' | 'REPLACE_POLICY';

/** One type-specific fact of a result row (the "detail line"); the screen translates the key. */
export type WizDetailKey = 'cvss' | 'exploit' | 'fix' | 'fixedVersion' | 'package' | 'region' | 'cloud' | 'result' | 'principal' | 'remediation' | 'portRange' | 'eolDate' | 'classifier' | 'path';
export interface WizDetail {
  key: WizDetailKey;
  /** `exploit` / `fix` carry 'yes' | 'no'; `remediation` and `result` carry their enum value. */
  value: string;
}

export interface WizRow {
  id: string;
  typeId: WizQueryTypeId;
  title: string;
  severity: Severity;
  /** Wiz status; CSPM rows use `result` instead. */
  status: WizStatus;
  result?: WizResult;
  /** Category the finding gets at import (`_QUERY_TYPE_TO_CAT`; `issues` resolves per finding). */
  category: Category;
  /** Cloud resource the finding is about. */
  resource: string;
  subscription: string;
  /** Secret instances and malware only: the file path (what `title+path` rules and the Path line read). */
  path?: string;
  /** Pods only: the namespace parsed from the resource (what `title+namespace` rules read). */
  namespace?: string;
  /** Excessive-access only: the principal and what Wiz recommends doing with it (the built-in filter reads both). */
  principal?: string;
  remediation?: WizRemediation;
  /** 8-hex short id and the full UUID (by-id mode accepts both). */
  shortId: string;
  uuid: string;
  /** Native Wiz rule / control id (by-id mode also accepts it). */
  ruleId: string;
  createdAt: string;
  details: WizDetail[];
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
  NEXP: ['vm-instance', 'load-balancer', 'gke-node'],
  SECR: ['repo-file', 'image-layer', 'config-file'],
  HSPM: ['vm-instance', 'node-pool'],
  KSPM: ['pod', 'namespace'],
  DSPM: ['dataset', 'bucket', 'db-snapshot'],
  EOLM: ['vm-instance', 'os-image'],
};

/** Categories an `issues` finding resolves to (`mapWiziCategory`), cycled deterministically. */
const ISSUE_CATEGORIES: readonly Category[] = ['CSPM', 'KSPM', 'DSPM', 'EAPM', 'HSPM', 'CSPM', 'NEXP', 'SECR', 'CSPM'];

const SEVERITY_WHEEL: Severity[] = ['critical', 'high', 'high', 'medium', 'low', 'high', 'critical', 'medium', 'info', 'high', 'medium', 'low'];
const NAMESPACES = ['default', 'kube-system', 'payments', 'checkout'];
const SECRET_PATHS = ['src/app/config.yaml', 'docs/examples/keys.md', 'infra/.env', 'node_modules/auth/test-key.pem'];
const MALWARE_PATHS = ['/tmp/.cache/miner', '/var/www/uploads/shell.php'];
const CLASSIFIERS = ['PCI', 'PII', 'Credentials', 'Health'];
const REGIONS = ['europe-west1', 'us-central1', 'me-west1'];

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
const pick = <T,>(list: readonly T[], rand: () => number): T => list[Math.floor(rand() * list.length)] as T;

/** Titles of one category; types that share a category get disjoint slices so tables do not repeat each other's titles. */
function titlePool(typeId: WizQueryTypeId, category: Category): string[] {
  const titles = [...new Set(FINDINGS.filter((f) => f.category === category).map((f) => f.title))];
  const siblings = WIZ_QUERY_TYPES.filter((t) => t.category === category && !WIZ_DYNAMIC_CATEGORY.has(t.id));
  const index = siblings.findIndex((t) => t.id === typeId);
  const sliced = WIZ_DYNAMIC_CATEGORY.has(typeId) || index < 0 ? titles : titles.filter((_, i) => i % siblings.length === index);
  return sliced.length > 0 ? sliced : titles.length > 0 ? titles : ['Wiz finding without a template'];
}

function detailsFor(typeId: WizQueryTypeId, category: Category, i: number, rand: () => number, row: Pick<WizRow, 'result' | 'path' | 'principal' | 'remediation'>): WizDetail[] {
  const region = pick(REGIONS, rand);
  switch (typeId) {
    case 'vulnerabilityFindings': {
      const fix = i % 3 !== 2;
      return [
        { key: 'cvss', value: (5 + rand() * 5).toFixed(1) },
        { key: 'exploit', value: i % 4 === 1 ? 'yes' : 'no' },
        { key: 'fix', value: fix ? 'yes' : 'no' },
        ...(fix ? [{ key: 'fixedVersion' as const, value: `2.${Math.floor(rand() * 9)}.${Math.floor(rand() * 9)}` }] : []),
        { key: 'package', value: pick(['openssl 3.0.2', 'log4j-core 2.14.1', 'nginx 1.21.0', 'glibc 2.31'], rand) },
      ];
    }
    case 'configurationFindings':
      return [{ key: 'result', value: row.result ?? 'FAIL' }, { key: 'region', value: region }, { key: 'cloud', value: 'GCP' }];
    case 'excessiveAccessFindings':
      return [{ key: 'principal', value: row.principal ?? '' }, { key: 'remediation', value: row.remediation ?? 'DETACH_POLICY' }];
    case 'networkExposures':
      return [{ key: 'portRange', value: pick(['22', '443', '3389', '1024-65535'], rand) }];
    case 'endOfLifeFindings':
      return [{ key: 'eolDate', value: pick(['2024-04-30', '2025-06-30', '2023-12-31'], rand) }, { key: 'package', value: pick(['ubuntu 18.04', 'debian 10', 'node 14'], rand) }];
    case 'dataFindingsV2':
      return [{ key: 'classifier', value: pick(CLASSIFIERS, rand) }];
    case 'secretInstances':
    case 'malwareFindings':
      return row.path ? [{ key: 'path', value: row.path }] : [];
    case 'softwareSupplyChainFindings':
      return [{ key: 'package', value: pick(['lodash 4.17.15', 'requests 2.19.0', 'spring-core 5.2.0'], rand) }];
    case 'inventoryFindings':
      return [{ key: 'region', value: region }];
    default:
      return category === 'CSPM' ? [{ key: 'region', value: region }, { key: 'cloud', value: 'GCP' }] : [{ key: 'cloud', value: 'GCP' }];
  }
}

function buildRows(typeId: WizQueryTypeId): WizRow[] {
  const type = WIZ_QUERY_TYPE_BY_ID.get(typeId);
  const baseCategory: Category = type?.category ?? 'CSPM';
  const rand = rng(typeId.length * 7919 + (typeId.codePointAt(0) ?? 1) * 104729);
  const subs = WIZ_SUBSCRIPTIONS.filter((s) => s.productId === 'payments-platform' || s.env === 'prod');
  const count = COUNTS[typeId];
  const rows: WizRow[] = [];
  // `issues` mixes categories: each category walks its own title pool so a table does not repeat one title.
  const seenInCategory = new Map<Category, number>();
  for (let i = 0; i < count; i += 1) {
    const category = WIZ_DYNAMIC_CATEGORY.has(typeId) ? (ISSUE_CATEGORIES[i % ISSUE_CATEGORIES.length] ?? baseCategory) : baseCategory;
    const pool = titlePool(typeId, category);
    const kinds = RESOURCE_KINDS[category] ?? ['resource'];
    const nth = seenInCategory.get(category) ?? 0;
    seenInCategory.set(category, nth + 1);
    const title = pool[nth % pool.length] ?? 'Wiz finding';
    const sub = pick(subs, rand) ?? WIZ_SUBSCRIPTIONS[0];
    const kind = pick(kinds, rand);
    const short = hex(rand, 8);
    const uuid = `${short}-${hex(rand, 4)}-4${hex(rand, 3)}-a${hex(rand, 3)}-${hex(rand, 12)}`;
    const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24);
    const caps = WIZ_FILTER_CAPS[typeId];
    const rawSeverity = SEVERITY_WHEEL[(i + Math.floor(rand() * 4)) % SEVERITY_WHEEL.length] ?? 'medium';
    // A type without an INFORMATIONAL value never returns `info` rows.
    const severity: Severity = rawSeverity === 'info' && wizSeverityValue(typeId, 'info') === 'LOW' ? 'low' : rawSeverity;
    const resource = `${kind}-${String(100 + Math.floor(rand() * 899))}`;
    const row: WizRow = {
      id: `${typeId}-${String(i + 1).padStart(3, '0')}`,
      typeId,
      title,
      severity,
      status: i % 9 === 4 ? 'IN_PROGRESS' : i % 13 === 7 ? 'RESOLVED' : 'OPEN',
      category,
      resource,
      subscription: sub?.name ?? 'acme-prod',
      shortId: short,
      uuid,
      ruleId: `wc-${category.toLowerCase()}-${slug.length % 7}${(slug.codePointAt(0) ?? 97) % 90}`,
      createdAt: `2026-11-${String(1 + Math.floor(rand() * 28)).padStart(2, '0')}`,
      details: [],
    };
    if (caps.statusKind === 'result') row.result = i % 6 === 5 ? 'PASS' : i % 11 === 8 ? 'ERROR' : 'FAIL';
    if (typeId === 'secretInstances') row.path = SECRET_PATHS[i % SECRET_PATHS.length];
    if (typeId === 'malwareFindings') row.path = MALWARE_PATHS[i % MALWARE_PATHS.length];
    if (kind === 'pod') row.namespace = NAMESPACES[i % NAMESPACES.length];
    if (typeId === 'excessiveAccessFindings') {
      // i % 4: 0 default SA + delete (built-in filtered), 1 default SA + detach (kept), 2 custom SA + delete (kept), 3 custom SA + replace (kept).
      const defaultSa = i % 4 <= 1;
      row.principal = defaultSa ? (i % 8 === 0 ? `${100000000000 + i * 7919}-compute@developer.gserviceaccount.com` : `acme-${i}@appspot.gserviceaccount.com`) : `svc-${slug.slice(0, 8) || 'etl'}-${i}@acme-prod.iam.gserviceaccount.com`;
      row.remediation = i % 4 === 0 || i % 4 === 2 ? 'DELETE_PRINCIPAL' : i % 4 === 1 ? 'DETACH_POLICY' : 'REPLACE_POLICY';
    }
    row.details = detailsFor(typeId, category, i, rand, row);
    rows.push(row);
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

/* ------------------------------------------------------------------ subscription scope */
export interface WizProject {
  id: string;
  name: string;
  detail: string;
}

/**
 * The subscription field of the page: the TYPED text plus, when it was chosen from the list, the project it belongs to.
 * The ids of a pick are sent to the server only while the text still equals the picked name (`pickedProject`); anything
 * else is free text that the server resolves itself.
 */
export interface WizScope {
  name: string;
  pick: WizProject | null;
}

export type ScopeState = 'none' | 'picked' | 'resolved' | 'unresolved';

/** The project whose ids may be sent (the pick, only while it equals the typed value), else null. */
export function pickedProject(scope: WizScope | null): WizProject | null {
  return scope && scope.pick && scope.pick.name === scope.name ? scope.pick : null;
}

/**
 * How the server would treat the field: `picked` (ids sent), `resolved` (free text the server found by name or id),
 * `unresolved` (the server found nothing: results are NOT filtered and the response carries a warning) or `none`.
 * `subscriptions` is the set of subscription names rows must belong to; null = no filter.
 */
export function resolveScope(scope: WizScope | null): { state: ScopeState; subscriptions: ReadonlySet<string> | null } {
  const text = scope?.name.trim() ?? '';
  if (text === '') return { state: 'none', subscriptions: null };
  const picked = pickedProject(scope);
  if (picked) return { state: 'picked', subscriptions: new Set([picked.name]) };
  const q = text.toLowerCase();
  const hits = WIZ_PROJECTS.filter((p) => p.name.toLowerCase().includes(q) || p.detail.toLowerCase().includes(q));
  return hits.length > 0 ? { state: 'resolved', subscriptions: new Set(hits.map((p) => p.name)) } : { state: 'unresolved', subscriptions: null };
}

/* ------------------------------------------------------------------ exclusion (user rules + built-in filter) */
export type RowExclusion = 'builtin' | 'rule';

/** Google's own default service accounts (`isGoogleDefaultSa` in template-fill.js): the compute and the App Engine default. */
export const isGoogleDefaultSa = (email: string): boolean => /-compute@developer\.gserviceaccount\.com$/i.test(email) || /@appspot\.gserviceaccount\.com$/i.test(email);

/**
 * The BUILT-IN import filter (static/js/src/builtin-exclude.js, not a rule, cannot be switched off): an
 * excessive-access finding whose remediation is DELETE_PRINCIPAL ("the account is unused") and whose principal is a Google
 * default service account is dropped. Default accounts with other remediations and unused CUSTOM accounts are kept.
 */
export function isBuiltInExcluded(row: WizRow): boolean {
  return row.typeId === 'excessiveAccessFindings' && row.remediation === 'DELETE_PRINCIPAL' && isGoogleDefaultSa(row.principal ?? '');
}

function matchValue(rule: Pick<FilterRule, 'operator'>, value: string | undefined, pattern: string): boolean {
  const v = (value ?? '').toLowerCase();
  const p = pattern.toLowerCase();
  if (rule.operator === 'startsWith') return v.startsWith(p);
  if (rule.operator === 'contains') return v.includes(p);
  if (rule.operator === 'regex') {
    try {
      return new RegExp(pattern, 'i').test(v);
    } catch {
      return false; // an invalid regex is skipped, like the server does
    }
  }
  return false;
}

/** exclude_rules.js `_matchesRule`: title / category, or title AND a second value (an empty value never matches). */
export function matchesUserRule(row: WizRow, rule: Pick<FilterRule, 'type' | 'operator' | 'pattern' | 'path' | 'resource' | 'namespace'>): boolean {
  switch (rule.type) {
    case 'title':
      return matchValue(rule, row.title, rule.pattern);
    case 'category':
      return matchValue(rule, row.category, rule.pattern);
    case 'path':
      // The legacy plain path rule: any path of the item matches the pattern.
      return Boolean(row.path) && matchValue(rule, row.path, rule.pattern);
    case 'title+path':
      return Boolean(rule.path) && matchValue(rule, row.title, rule.pattern) && Boolean(row.path) && matchValue(rule, row.path, rule.path ?? '');
    case 'title+resource':
      return Boolean(rule.resource) && matchValue(rule, row.title, rule.pattern) && matchValue(rule, row.resource, rule.resource ?? '');
    case 'title+namespace':
      return Boolean(rule.namespace) && matchValue(rule, row.title, rule.pattern) && Boolean(row.namespace) && matchValue(rule, row.namespace, rule.namespace ?? '');
    default:
      return false;
  }
}

export const activeUserRules = (): FilterRule[] => FILTER_RULES.filter((r) => r.active);

/** Why a raw row will not be imported (built-in filter first, then the active user rules), or null. */
export function exclusionOf(row: WizRow, rules: readonly FilterRule[] = activeUserRules()): RowExclusion | null {
  if (isBuiltInExcluded(row)) return 'builtin';
  return rules.some((r) => matchesUserRule(row, r)) ? 'rule' : null;
}

export interface ExclusionCounts {
  rule: number;
  builtin: number;
}

export function countExclusions(rows: readonly WizRow[]): ExclusionCounts {
  const rules = activeUserRules();
  const out: ExclusionCounts = { rule: 0, builtin: 0 };
  for (const r of rows) {
    const why = exclusionOf(r, rules);
    if (why) out[why] += 1;
  }
  return out;
}

/* ------------------------------------------------------------------ queries */
export interface WizQueryParams {
  typeId: WizQueryTypeId;
  /** Wiz severity strings (CRITICAL ...), empty = no filter. Ignored for types without a severity filter. */
  severities: readonly string[];
  /** Wiz status strings, or results for CSPM; empty = no filter. Ignored for types without a status filter. */
  statuses: readonly string[];
  scope: WizScope | null;
}

/** One Wiz query on the raw rows (no rule is applied here: the screens apply them, by-id does not). */
export function queryWizRows({ typeId, severities, statuses, scope }: WizQueryParams): WizRow[] {
  const caps = WIZ_FILTER_CAPS[typeId];
  const { subscriptions } = resolveScope(scope);
  return wizRowsFor(typeId).filter((r) => {
    if (caps.severities.length > 0 && severities.length > 0 && !severities.includes(wizSeverityValue(typeId, r.severity) ?? '')) return false;
    if (caps.statusKind === 'status' && statuses.length > 0 && !statuses.includes(r.status)) return false;
    if (caps.statusKind === 'result' && statuses.length > 0 && !statuses.includes(r.result ?? 'FAIL')) return false;
    // A type that cannot be scoped in Wiz (software supply chain) returns the whole tenant whatever the subscription says.
    if (subscriptions !== null && !WIZ_UNSCOPED.has(typeId) && !subscriptions.has(r.subscription)) return false;
    return true;
  });
}

/** One stage of the bulk run: the backend defaults of the type for the chosen subscription. */
export function bulkRowsFor(typeId: WizQueryTypeId, scope: WizScope | null): WizRow[] {
  const d = bulkDefaultsFor(typeId);
  return queryWizRows({ typeId, severities: d.severities, statuses: d.statuses, scope });
}

/** Rule of the bulk default filter (shown in the "defaults" note). */
export const BULK_DEFAULT_SEVERITIES: readonly Severity[] = ['critical', 'high'];

/** Rows of the bulk defaults of a type that active user rules exclude (the summary links to the rules). Computed, not a fixture number. */
export function excludedByRulesFor(typeId: WizQueryTypeId, scope: WizScope | null = null): number {
  return countExclusions(bulkRowsFor(typeId, scope)).rule;
}

/* ------------------------------------------------------------------ by id */
export type ByIdLookup = { kind: 'found'; rows: WizRow[]; strategy: 'id' | 'text' } | { kind: 'not-found' };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHORT_RE = /^[0-9a-f]{8}$/i;
const RULE_RE = /^[a-z][a-z0-9]*([-_][a-z0-9]+)+$/i;

/** A hint only: the server also searches free text (strategy 6), so a value that does not look like an ID is still sent. */
export const isWizIdFormat = (value: string): boolean => UUID_RE.test(value.trim()) || SHORT_RE.test(value.trim()) || RULE_RE.test(value.trim());

/**
 * By-id lookup over ALL 12 query types (`api_wizi_find_by_id`): UUID, short id or rule id first, then free text on
 * title, rule id and resource. NO exclusion rule, NO built-in filter and NO duplicate merge applies to what it returns.
 */
export function lookupWizId(value: string, scope: WizScope | null): ByIdLookup {
  const q = value.trim().toLowerCase();
  if (q === '') return { kind: 'not-found' };
  const { subscriptions } = resolveScope(scope);
  const pool = WIZ_QUERY_TYPES.filter((t) => t.findById)
    .flatMap((t) => wizRowsFor(t.id))
    .filter((r) => subscriptions === null || WIZ_UNSCOPED.has(r.typeId) || subscriptions.has(r.subscription));
  const exact = pool.filter((r) => r.uuid === q || r.shortId === q || r.ruleId === q);
  if (exact.length > 0) return { kind: 'found', rows: exact, strategy: 'id' };
  const text = pool.filter((r) => `${r.title} ${r.ruleId} ${r.resource}`.toLowerCase().includes(q));
  return text.length > 0 ? { kind: 'found', rows: text, strategy: 'text' } : { kind: 'not-found' };
}

/** A real short id, a UUID and a rule id of the fixtures (used as input examples). The rule id is one that matches several findings. */
export const WIZ_ID_EXAMPLES = ((): { short: string; uuid: string; rule: string } => {
  const rows = wizRowsFor('issues');
  const first = rows[0];
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.ruleId, (counts.get(r.ruleId) ?? 0) + 1);
  const busiest = [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  return { short: first?.shortId ?? '1a2b3c4d', uuid: first?.uuid ?? '1a2b3c4d-0000-4000-a000-000000000000', rule: busiest ?? first?.ruleId ?? 'wc-cspm-123' };
})();

/* ------------------------------------------------------------------ async project autocomplete */
const EXTRA_PROJECTS: WizProject[] = [
  { id: 'proj-acme-shared', name: 'acme-shared-services', detail: 'projects/acme-shared-services · GCP' },
  { id: 'proj-acme-ml', name: 'acme-ml-platform', detail: 'projects/acme-ml-platform · GCP' },
  { id: 'proj-acme-dr', name: 'acme-dr-site', detail: '738110245519 · AWS' },
];

export const WIZ_PROJECTS: readonly WizProject[] = [
  ...WIZ_SUBSCRIPTIONS.map((s: WizSubscription) => ({ id: s.id, name: s.name, detail: `${s.providerId} · ${s.cloud}` })),
  ...EXTRA_PROJECTS,
];

/** Stand-in for the subscription list the page loads once (`/api/wizi/subscriptions` has no search parameter): name or provider id substring, capped at 8. */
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

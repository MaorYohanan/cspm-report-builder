/**
 * Pure functions: RAW API responses (../types.ts) -> LIVE domain types (../domain.ts). No fetch, no React, no clock unless
 * `today` is passed in (so every adapter is unit-testable against the recorded real responses in ../__fixtures__).
 */
import { APP_TIME_ZONE } from '../../lib/tz';
import { versionKey } from '../../lib/versioning';
import { riskTier, scanDue } from '../../mocks/selectors';
import { SCAN_FREQUENCIES, type ScanFrequency } from '../../lib/productRules';
import { MEMORY_SOURCES, type MemorySource } from '../../lib/memoryKinds';
import type { ScanStatus } from '../../kit/data';
import type { AuditDetails } from '../../lib/auditVocabulary';
import { SEVERITIES, CATEGORIES, MAX_RULE_VALUES, RULE_OPERATORS, type Category, type LibraryKind, type RuleOperator, type RuleValue, type StoredRuleType } from '../../mocks/types';
import type { Severity } from '../../lib/syntheticFindings';
import type { ApiError } from '../errors';
import type {
  AuditEventLive,
  AuditPage,
  Capabilities,
  DuplicateDetection,
  DuplicatePair,
  ExceptionLive,
  ExceptionsResult,
  FilterRuleInput,
  FilterRuleLive,
  LastBackup,
  LibraryFileLive,
  LibraryListing,
  MemoryAllResult,
  MemoryEntryLive,
  OrgTemplateInput,
  OrgTemplateLive,
  PipelineViewRowLive,
  ProductDetail,
  ProductSummary,
  ScanProgress,
  Session,
  SessionRole,
  TemplateLive,
  UnmatchedMemory,
  UserLive,
  VersionDetailLive,
  VersionRecord,
  WizAccount,
  WizBulkSingleInput,
  WizBulkSingleResult,
  WizFindByIdInput,
  WizFindByIdResult,
  WizIgnoreInput,
  WizIgnoreResult,
  WizIssuesInput,
  WizIssuesResult,
  WizScopeInput,
  WizStatus,
} from '../domain';
import type {
  ApiMemorySource,
  ApiPipelineStatus,
  ApiRuleField,
  AuditEventRaw,
  AuditLogResponse,
  CreateTemplateRequest,
  DetectDuplicatesResponse,
  DuplicatePairRaw,
  ExceptionRowRaw,
  ExcludeRuleRaw,
  ExcludeRuleRequest,
  HealthResponse,
  MeResponse,
  MemoryResponse,
  OutputFileRaw,
  PipelineRowRaw,
  ProductListItemRaw,
  ProductRaw,
  ScanStatusRaw,
  StateFileRaw,
  TemplateRaw,
  UnmatchedMemoryRaw,
  UpdateTemplateRequest,
  UserRaw,
  VersionDetailRaw,
  VersionSummaryRaw,
  WizBulkSingleRequest,
  WizBulkSingleResponse,
  WizFindByIdRequest,
  WizFindByIdResponse,
  WizIgnoreRequest,
  WizIgnoreResponse,
  WizIssuesRequest,
  WizIssuesResponse,
  WizStatusRaw,
  WizSubscriptionPick,
  WizSubscriptionsResponse,
} from '../types';
import type { WizNode, WizQueryTypeId } from '../../lib/wiz/types';

/* ------------------------------------------------------------------ dates (fixed app time zone, decision 2026-12-01 #3) */
const DAY_FORMAT = new Intl.DateTimeFormat('en-CA', { timeZone: APP_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

/** `YYYY-MM-DD` of an instant in the app time zone (Asia/Jerusalem), or null. */
export function appDay(instant: string | null | undefined): string | null {
  if (!instant) return null;
  const t = Date.parse(instant);
  return Number.isNaN(t) ? null : DAY_FORMAT.format(t);
}

/** Today's date in the app time zone. Pass `now` in tests. */
export function todayInAppZone(now: Date | number = new Date()): string {
  return DAY_FORMAT.format(now);
}

const dayDiff = (fromDay: string, toDay: string): number => Math.round((Date.parse(toDay) - Date.parse(fromDay)) / 86_400_000);

/* ------------------------------------------------------------------ enums */
const STATUS_BY_API: Record<ApiPipelineStatus, ScanStatus> = { overdue: 'overdue', due_this_month: 'dueThisMonth', upcoming: 'ok', no_scans: 'noScans' };

/** Unknown future statuses degrade to `noScans` (the neutral chip) instead of crashing a screen. */
export const adaptPipelineStatus = (s: string): ScanStatus => STATUS_BY_API[s as ApiPipelineStatus] ?? 'noScans';

const asFrequency = (f: string): ScanFrequency => ((SCAN_FREQUENCIES as readonly string[]).includes(f) ? (f as ScanFrequency) : 'quarterly');
const asMemorySource = (s: string): MemorySource => ((MEMORY_SOURCES as readonly string[]).includes(s) ? (s as MemorySource) : 'excepted');

/* ------------------------------------------------------------------ session + health */
export function adaptMe(status: number, body: MeResponse | null): Session {
  if (status === 401) return { status: 'anonymous', oauthEnabled: body?.oauth_enabled ?? true, email: null, role: null };
  if (!body) return { status: 'error', oauthEnabled: false, email: null, role: null };
  if (!body.oauth_enabled) return { status: 'open', oauthEnabled: false, email: null, role: 'admin' };
  if (!body.authenticated || !body.email) return { status: 'anonymous', oauthEnabled: true, email: null, role: null };
  const role = body.role === 'admin' || body.role === 'editor' || body.role === 'viewer' ? body.role : 'viewer';
  return { status: 'signedIn', oauthEnabled: true, email: body.email, role, ...(typeof body.has_password === 'boolean' ? { hasPassword: body.has_password } : {}) };
}

export function adaptHealth(h: HealthResponse): Capabilities {
  const days = h.output_retention_days;
  return {
    aiEnabled: h.ai_enabled,
    wizEnabled: h.wizi_enabled,
    aiModels: h.ai_models ?? [],
    aiDefaultModel: h.ai_default_model ?? null,
    outputRetentionDays: typeof days === 'number' && Number.isFinite(days) && days >= 0 ? Math.trunc(days) : null,
  };
}

/* ------------------------------------------------------------------ products + pipeline */
/**
 * Registry row = pipeline row (identity, frequency, subscriptions, status) joined with the product list row (latest version
 * of ANY status, its risk, saved_at). A product missing from one of the two answers (a race between the two requests) keeps
 * the other half: no version info, or no status (`noScans`).
 */
export function adaptProductSummaries(list: readonly ProductListItemRaw[], pipeline: readonly PipelineRowRaw[], today: string = todayInAppZone()): ProductSummary[] {
  const byId = new Map(list.map((p) => [p.id, p]));
  const seen = new Set<string>();
  const out: ProductSummary[] = [];
  const build = (id: string, p: ProductListItemRaw | undefined, row: PipelineRowRaw | undefined): ProductSummary => {
    const latestVersion = p?.latestVersion ?? null;
    const lastPublishedVersion = row?.lastPublishedVersion ?? null;
    // Versions are numbered per environment, so "latest != last published" cannot tell any more: the server names the environments with an open draft.
    const draftExists = p?.draftEnvironments !== undefined ? p.draftEnvironments.length > 0 : latestVersion !== null && latestVersion !== lastPublishedVersion;
    const risk = latestVersion === null ? 0 : (p?.latestRiskScore ?? 0);
    const lastPublishedAt = appDay(row?.lastPublishedAt);
    const frequency = asFrequency(row?.scanFrequency ?? 'quarterly');
    // The API's own status wins (it is computed server-side from the last published snapshot); daysOverdue is derived here.
    const nextDue = appDay(row?.nextDueAt);
    return {
      id,
      name: p?.name ?? row?.name ?? id,
      owner: p?.owner ?? row?.owner ?? '',
      env: p?.env ?? row?.env ?? '',
      latestVersion,
      latestStatus: latestVersion === null ? null : draftExists ? 'draft' : 'published',
      risk,
      tier: riskTier(risk),
      lastChecked: p?.lastChecked ?? null,
      lastPublishedAt,
      lastPublishedVersion,
      draftExists,
      ...(p?.environments !== undefined ? { environments: [...p.environments] } : {}),
      ...(p?.draftEnvironments !== undefined ? { draftEnvironments: [...p.draftEnvironments] } : {}),
      scanFrequency: frequency,
      scanStatus: row ? adaptPipelineStatus(row.status) : scanDue(lastPublishedAt, frequency, today).status,
      nextDue,
      daysOverdue: nextDue ? dayDiff(nextDue, today) : null,
      subscriptionIds: row?.subscriptionIds ?? [],
    };
  };
  for (const row of pipeline) {
    seen.add(row.id);
    out.push(build(row.id, byId.get(row.id), row));
  }
  for (const p of list) if (!seen.has(p.id)) out.push(build(p.id, p, undefined));
  return out;
}

export function adaptProductDetail(p: ProductRaw): ProductDetail {
  return {
    id: p.id,
    name: p.name,
    owner: p.owner,
    ownerEmail: p.ownerEmail,
    env: p.env,
    scanFrequency: asFrequency(p.scanFrequency),
    subscriptionIds: [...p.subscriptionIds],
    createdAt: p.createdAt,
    latestVersion: p.latestVersion,
    latestRisk: p.latestRiskScore,
  };
}

/** Overview / bell / sidebar-badge rows. Risk = the last PUBLISHED version's (the API has no draft risk here). */
export function adaptPipelineRows(rows: readonly PipelineRowRaw[], today: string = todayInAppZone()): PipelineViewRowLive[] {
  return rows.map((r) => {
    const nextDue = appDay(r.nextDueAt);
    const risk = r.latestRiskScore ?? 0;
    return {
      productId: r.id,
      name: r.name,
      owner: r.owner,
      env: r.env,
      status: adaptPipelineStatus(r.status),
      lastPublishedAt: appDay(r.lastPublishedAt),
      lastPublishedVersion: r.lastPublishedVersion,
      daysOverdue: nextDue ? dayDiff(nextDue, today) : null,
      nextDue,
      frequency: asFrequency(r.scanFrequency),
      subscriptionIds: [...r.subscriptionIds],
      risk,
      tier: riskTier(risk),
      trend: [],
    };
  });
}

/* ------------------------------------------------------------------ versions */
export function adaptVersion(productId: string, v: VersionSummaryRaw): VersionRecord {
  const environment = v.environment ?? '';
  return {
    productId,
    // The KEY (the number alone when there is no environment): see lib/versioning.ts. `number` is what a screen displays.
    version: versionKey(environment, v.version),
    environment,
    number: v.version,
    status: v.status,
    risk: v.riskScore,
    tier: riskTier(v.riskScore),
    savedAt: v.savedAt,
    publishedAt: v.publishedAt,
    note: v.versionNotes ?? '',
    type: v.versionType,
    reportVersion: v.reportVersion,
  };
}

/** The list arrives newest `saved_at` first; screens that want save order (oldest first) get it with `.reverse()` done here. */
export const adaptVersions = (productId: string, rows: readonly VersionSummaryRaw[]): VersionRecord[] => rows.map((v) => adaptVersion(productId, v)).reverse();

/**
 * A stored version for the comparison: the findings reduced to `{id, title, severity}`. Findings without an `id` are KEPT here
 * (the diff skips them like legacy `computeDiff`); a non-string `title` / `severity` becomes "".
 */
export function adaptVersionDetail(productId: string, d: VersionDetailRaw): VersionDetailLive {
  const text = (v: unknown): string => (typeof v === 'string' ? v : '');
  return {
    productId,
    version: versionKey(d.environment ?? '', d.version),
    status: d.status,
    risk: d.riskScore,
    findings: (Array.isArray(d.findings) ? d.findings : []).map((f) => ({ id: text(f?.id), title: text(f?.title), severity: text(f?.severity).toLowerCase() })),
  };
}

/* ------------------------------------------------------------------ scans */
const adaptUnmatched = (u: UnmatchedMemoryRaw): UnmatchedMemory => ({
  subscription: u.subscription,
  title: u.title,
  source: asMemorySource(u.source),
  reason: u.reason ?? '',
  ruleKey: u.ruleKey ?? null,
  subscriptions: u.subscriptions ?? [u.subscription],
  entries: u.entries ?? [{ subscription: u.subscription, title: u.title }],
});

export function adaptScanStatus(s: ScanStatusRaw): ScanProgress {
  return {
    phase: s.status === 'fetching' ? 'running' : s.status === 'done' ? 'done' : 'failed',
    done: s.done,
    total: s.total,
    findingsCount: s.findings_count,
    error: s.error,
    excludedByRules: s.excluded_by_rules ?? 0,
    rulesLoadFailed: s.rules_load_failed ?? false,
    skippedRules: (s.skipped_rules ?? []).map(String),
    unmatchedMemory: (s.unmatched_memory ?? []).map(adaptUnmatched),
  };
}

/* ------------------------------------------------------------------ exceptions */
/** Placeholder rows (no published version) are split off; real rows get a client key and a publish DAY. */
export function adaptExceptions(rows: readonly ExceptionRowRaw[]): ExceptionsResult {
  const records: ExceptionLive[] = [];
  const withoutPublished: ExceptionsResult['withoutPublished'] = [];
  for (const r of rows) {
    if (r.findingTitle === null && r.findingId === null) {
      withoutPublished.push({ productId: r.productId, productName: r.productName });
      continue;
    }
    records.push({
      id: `${r.productId}::${r.findingId ?? r.findingTitle}`,
      kind: r.kind === 'acknowledge' ? 'acknowledge' : 'exclude',
      temporary: r.temporary === true,
      findingId: r.findingId ?? '',
      title: r.findingTitle ?? '',
      severity: r.severity ?? '',
      category: r.category ?? '',
      productId: r.productId,
      productName: r.productName,
      reason: r.exceptionReason ?? '',
      publishedAt: appDay(r.publishedAt) ?? '',
    });
  }
  return { records, withoutPublished };
}

/* ------------------------------------------------------------------ memory */
/** The map becomes a list in the server's key order; each entry keeps the server key as its id. */
export function adaptMemory(productId: string, m: MemoryResponse): MemoryEntryLive[] {
  return Object.entries(m.entries).map(([key, e]) => ({
    id: key,
    productId,
    subscription: e.subscription,
    title: e.title,
    ruleKey: e.rule_key,
    source: asMemorySource(e.source as ApiMemorySource),
    reason: e.reason ?? '',
  }));
}

/* ------------------------------------------------------------------ audit log */
export function adaptAuditEvent(e: AuditEventRaw): AuditEventLive {
  return {
    id: String(e.id),
    at: e.timestamp ?? '',
    actor: e.actor,
    // Unknown actions / entity types pass through untouched.
    action: e.action,
    entity: { type: e.entity_type, id: e.entity_id },
    ip: e.source_ip,
    userAgent: e.user_agent,
    productId: e.product_id,
    details: (e.details ?? null) as AuditDetails,
  };
}

export function adaptAuditPage(r: AuditLogResponse): AuditPage {
  return { items: r.items.map(adaptAuditEvent), page: r.page, pageSize: r.page_size, total: r.total, pageCount: Math.max(1, Math.ceil(r.total / r.page_size)) };
}

/* ------------------------------------------------------------------ templates */
export const adaptTemplates = (rows: readonly TemplateRaw[]): TemplateLive[] =>
  rows.map((t) => ({ id: t.id, name: t.name, category: t.category, severity: t.severity, title: t.title, description: t.description, impact: t.impact, recommendations: t.recommendations }));

/* ------------------------------------------------------------------ instants of the admin tables */
/**
 * `created_at` of rules, users and templates is `datetime.isoformat()` of a UTC value: under SQLite it has NO offset (naive), under Postgres a
 * `+00:00`. A bare `Date.parse` would read the naive form as LOCAL time, so a missing offset is completed with `Z` (the values are UTC).
 */
export function utcInstant(value: string | null | undefined): string | null {
  if (!value) return null;
  return /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value) ? value : `${value}Z`;
}

/* ------------------------------------------------------------------ exclude rules */
const RULE_TYPE_BY_FIELD: Readonly<Record<ApiRuleField, StoredRuleType>> = {
  title: 'title',
  category: 'category',
  path: 'path',
  title_resource: 'title+resource',
  title_path: 'title+path',
  title_namespace: 'title+namespace',
};
export const RULE_FIELD_BY_TYPE: Readonly<Record<StoredRuleType, ApiRuleField>> = {
  title: 'title',
  category: 'category',
  path: 'path',
  'title+resource': 'title_resource',
  'title+path': 'title_path',
  'title+namespace': 'title_namespace',
};
/** The key of the second pattern inside a pair rule's JSON (exclude_matching.PAIR_KEYS). */
export type PairKey = 'resource' | 'path' | 'namespace';
const PAIR_KEY_BY_TYPE: Readonly<Partial<Record<StoredRuleType, PairKey>>> = { 'title+resource': 'resource', 'title+path': 'path', 'title+namespace': 'namespace' };

/**
 * The JSON text a pair rule stores in `pattern`. ONE value on the rule's own method keeps the legacy shape `{"title": ..., "<second>": "text"}` (so existing rules, their
 * duplicate check and older clients are untouched); anything else is `{"title": ..., "<second>": [{"operator": ..., "value": ...}, ...]}` (the server: any value may match).
 */
export function serialisePair(key: PairKey, title: string, seconds: readonly RuleValue[], ruleOperator: RuleOperator): string {
  const values = seconds.map((s) => ({ operator: s.operator, value: s.value.trim() }));
  const [only] = values;
  if (values.length === 1 && only && only.operator === ruleOperator) return JSON.stringify({ title, [key]: only.value });
  return JSON.stringify({ title, [key]: values });
}

/** True when the second values need the list shape (see `serialisePair`): several values, or one that does not use the rule's method. */
export const isExtendedSeconds = (seconds: readonly RuleValue[], ruleOperator: RuleOperator): boolean => seconds.length !== 1 || seconds[0]?.operator !== ruleOperator;

/**
 * Inverse of `serialisePair`; null unless the JSON has EXACTLY the keys `title` and `key`, the title a non-blank string and the second part a non-blank string (legacy: it takes
 * `ruleOperator`) or a list of 1..20 `{operator, value}` objects with a known operator and a non-blank value (the server's own check).
 */
export function parsePair(key: PairKey, pattern: string, ruleOperator: RuleOperator): { title: string; seconds: RuleValue[] } | null {
  let parts: unknown;
  try {
    parts = JSON.parse(pattern);
  } catch {
    return null;
  }
  if (typeof parts !== 'object' || parts === null || Array.isArray(parts)) return null;
  const obj = parts as Record<string, unknown>;
  const keys = Object.keys(obj);
  if (keys.length !== 2 || !keys.includes('title') || !keys.includes(key)) return null;
  const title = obj.title;
  const second = obj[key];
  if (typeof title !== 'string' || !title.trim()) return null;
  if (typeof second === 'string') return second.trim() ? { title, seconds: [{ operator: ruleOperator, value: second }] } : null;
  if (!Array.isArray(second) || second.length < 1 || second.length > MAX_RULE_VALUES) return null;
  const seconds: RuleValue[] = [];
  for (const entry of second as unknown[]) {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) return null;
    const e = entry as Record<string, unknown>;
    const ek = Object.keys(e);
    if (ek.length !== 2 || !ek.includes('operator') || !ek.includes('value')) return null;
    if (typeof e.operator !== 'string' || !(RULE_OPERATORS as readonly string[]).includes(e.operator) || typeof e.value !== 'string' || !e.value.trim()) return null;
    seconds.push({ operator: e.operator as RuleOperator, value: e.value });
  }
  return { title, seconds };
}

export function adaptExcludeRule(r: ExcludeRuleRaw): FilterRuleLive {
  const type = RULE_TYPE_BY_FIELD[r.field as ApiRuleField];
  const operator = (RULE_OPERATORS as readonly string[]).includes(r.operator) ? (r.operator as RuleOperator) : null;
  const base = { id: String(r.id), active: r.active, createdAt: appDay(utcInstant(r.created_at)) ?? '' };
  // An unknown field / operator cannot come from the server's allowlist; it is kept visible (never dropped) and flagged like a broken pair rule.
  if (!type || !operator) return { ...base, type: type ?? 'title', operator: operator ?? 'contains', pattern: r.pattern, malformed: true };
  const key = PAIR_KEY_BY_TYPE[type];
  if (!key) return { ...base, type, operator, pattern: r.pattern };
  const pair = parsePair(key, r.pattern, operator);
  if (!pair) return { ...base, type, operator, pattern: r.pattern, [key]: '', malformed: true };
  // `path | resource | namespace` is always the first value's text; `seconds` only when the rule is not the legacy single value on its own method.
  return { ...base, type, operator, pattern: pair.title, [key]: pair.seconds[0]?.value ?? '', ...(isExtendedSeconds(pair.seconds, operator) ? { seconds: pair.seconds } : {}) };
}

export const adaptExcludeRules = (rows: readonly ExcludeRuleRaw[]): FilterRuleLive[] => rows.map(adaptExcludeRule);

/** The drawer's values -> the request body: trimmed, a pair rule serialised to its JSON text. */
export function ruleInputToRaw(input: FilterRuleInput): ExcludeRuleRequest {
  const key = PAIR_KEY_BY_TYPE[input.type];
  const pattern = input.pattern.trim();
  return {
    field: RULE_FIELD_BY_TYPE[input.type],
    operator: input.operator,
    pattern: key ? serialisePair(key, pattern, input.seconds, input.operator) : pattern,
    active: input.active,
  };
}

/* ------------------------------------------------------------------ users */
const asRole = (r: string): SessionRole => (r === 'admin' || r === 'editor' || r === 'viewer' ? r : 'viewer');

export const adaptUser = (u: UserRaw): UserLive => ({
  id: String(u.id),
  email: u.email,
  role: asRole(u.role),
  createdAt: utcInstant(u.created_at) ?? '',
  // The password flags exist only on a server with local password sign-in: never invent them.
  ...(typeof u.has_password === 'boolean' ? { hasPassword: u.has_password } : {}),
  ...(typeof u.must_change_password === 'boolean' ? { mustChangePassword: u.must_change_password } : {}),
  ...(typeof u.locked === 'boolean' ? { locked: u.locked } : {}),
});
export const adaptUsers = (rows: readonly UserRaw[]): UserLive[] => rows.map(adaptUser);

/* ------------------------------------------------------------------ organisation templates (admin) */
// Both enums are DB CHECK constraints (models.py), so an unknown value cannot be stored; the fallbacks only keep the types honest.
const asCategory = (c: string): Category => ((CATEGORIES as readonly string[]).includes(c) ? (c as Category) : 'CSPM');
const asSeverity = (s: string): Severity => ((SEVERITIES as readonly string[]).includes(s) ? (s as Severity) : 'info');

export const adaptOrgTemplate = (t: TemplateRaw): OrgTemplateLive => ({
  id: String(t.id),
  name: t.name,
  category: asCategory(t.category),
  severity: asSeverity(t.severity),
  title: t.title,
  description: t.description,
  impact: t.impact,
  recommendations: t.recommendations,
  active: t.active,
  createdAt: appDay(utcInstant(t.created_at)) ?? '',
});
export const adaptOrgTemplates = (rows: readonly TemplateRaw[]): OrgTemplateLive[] => rows.map(adaptOrgTemplate);

/** Create body: trimmed, the server upper-cases the category / lower-cases the severity (already the case the form uses). `active` is not sent (always true on create). */
export const templateInputToCreate = (i: OrgTemplateInput): CreateTemplateRequest => ({
  name: i.name.trim(),
  category: i.category,
  severity: i.severity,
  title: i.title.trim(),
  description: i.description.trim(),
  impact: i.impact.trim(),
  recommendations: i.recommendations.trim(),
});
/** Update body: the whole form including `active`. */
export const templateInputToPatch = (i: OrgTemplateInput): UpdateTemplateRequest => ({ ...templateInputToCreate(i), active: i.active });

/* ------------------------------------------------------------------ memory of all products */
/** What the cross-product memory read gathers: the product list, each product's memory that loaded and the error of each that did not. */
export interface MemoryAllInput {
  products: ReadonlyArray<Pick<ProductListItemRaw, 'id' | 'name'>>;
  loaded: Readonly<Record<string, MemoryResponse>>;
  failed: Readonly<Record<string, ApiError>>;
}

/**
 * Products in list order; entries grouped by product; a product whose read failed is listed in `failures` and contributes no entries.
 * The server key `subscription::title` is only unique INSIDE a product, so across products the entry id is `<productId>::<server key>`.
 */
export function adaptMemoryAll({ products, loaded, failed }: MemoryAllInput): MemoryAllResult {
  const entries: MemoryEntryLive[] = [];
  const failures: MemoryAllResult['failures'] = [];
  for (const p of products) {
    const memory = loaded[p.id];
    if (memory) entries.push(...adaptMemory(p.id, memory).map((e) => ({ ...e, id: `${p.id}::${e.id}` })));
    const error = failed[p.id];
    if (error) failures.push({ productId: p.id, productName: p.name, error });
  }
  return { products: products.map((p) => ({ id: p.id, name: p.name })), entries, failures };
}

/* ------------------------------------------------------------------ library */
const OUTPUT_KINDS: Readonly<Record<string, LibraryKind>> = { pdf: 'pdf', zip: 'zip', html: 'html', csv: 'csv', xlsx: 'xlsx', json: 'json' };

export const adaptStateFile = (s: StateFileRaw): LibraryFileLive => ({
  id: s.id,
  name: s.filename,
  kind: 'state',
  origin: 'saved-state',
  sizeBytes: s.size,
  ...(s.client ? { client: s.client } : {}),
  ...(s.reportDate ? { reportDate: s.reportDate } : {}),
  ...(s.corrupted ? { corrupted: true } : {}),
});

export const adaptOutputFile = (o: OutputFileRaw): LibraryFileLive => ({
  id: o.filename,
  name: o.filename,
  kind: OUTPUT_KINDS[o.type.toLowerCase()] ?? 'other',
  origin: 'generated',
  sizeBytes: o.size,
});

export const adaptLibrary = (states: readonly StateFileRaw[], outputs: readonly OutputFileRaw[], outputsTotal: number = outputs.length): LibraryListing => ({
  states: states.map(adaptStateFile),
  outputs: outputs.map(adaptOutputFile),
  outputsTotal,
});

/** The newest `system.backup` event of an audit page read with `action=system.backup` (newest first); null when there is none. */
export function adaptLastBackup(page: AuditLogResponse): LastBackup | null {
  const e = page.items.find((i) => i.action === 'system.backup');
  return e ? { at: e.timestamp ?? '', actor: e.actor, filename: e.entity_id } : null;
}

/* ------------------------------------------------------------------ duplicate findings */
/** The two fixed English sentences the route answers for "nothing to analyse" (products.py detect_duplicate_findings): matched by exact equality. */
const NO_SNAPSHOT_WARNING = 'No snapshot found';
const TOO_FEW_WARNING = 'Product has insufficient findings for duplicate detection';

const findingId = (f: Record<string, unknown>): string => (typeof f.id === 'string' ? f.id : '');
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function adaptDuplicatePair(p: DuplicatePairRaw): DuplicatePair | null {
  if (!isRecord(p?.findingA) || !isRecord(p?.findingB)) return null;
  const sim = typeof p.similarity === 'number' && Number.isFinite(p.similarity) ? p.similarity : 0;
  return { a: p.findingA, b: p.findingB, idA: findingId(p.findingA), idB: findingId(p.findingB), similarity: Math.min(1, Math.max(0, sim)) };
}

/** Raw detect-duplicates answer -> `DuplicateDetection`. A malformed pair is dropped; the legacy dialog needs both findings. */
export function adaptDuplicates(raw: DetectDuplicatesResponse): DuplicateDetection {
  if ('requiresConfirmation' in raw && raw.requiresConfirmation) {
    return { kind: 'confirm', categoriesOverLimit: (raw.categoriesOverLimit ?? []).map((c) => ({ category: String(c.category ?? ''), count: Number(c.count) || 0 })) };
  }
  const body = raw as Exclude<DetectDuplicatesResponse, { requiresConfirmation: true }>;
  const pairs = (Array.isArray(body.pairs) ? body.pairs : []).map(adaptDuplicatePair).filter((p): p is DuplicatePair => p !== null);
  const all = (Array.isArray(body.warnings) ? body.warnings : []).filter((w): w is string => typeof w === 'string');
  const reason = pairs.length === 0 && all.includes(NO_SNAPSHOT_WARNING) ? 'noSnapshot' : pairs.length === 0 && all.includes(TOO_FEW_WARNING) ? 'tooFewFindings' : null;
  return { kind: 'result', pairs, warnings: all.filter((w) => w !== NO_SNAPSHOT_WARNING && w !== TOO_FEW_WARNING), reason };
}

/* ------------------------------------------------------------------ Wiz import (Phase 6) */
/** `/status`: `enabled` is the only reliable field; `{enabled: false}` with an `error` = the connection failed, without = nothing configured. */
export function adaptWizStatus(raw: WizStatusRaw): WizStatus {
  if (raw.enabled === true) return { kind: 'connected', totalIssues: typeof raw.totalIssues === 'number' && Number.isFinite(raw.totalIssues) ? raw.totalIssues : null };
  return { kind: typeof raw.error === 'string' && raw.error !== '' ? 'unreachable' : 'not-configured', totalIssues: null };
}

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const wizNodes = (v: unknown): WizNode[] => (Array.isArray(v) ? v.filter(isRecord) : []);

/** The account list sorted by name (case-insensitive, then id) so a typeahead is stable; a row without an id or a name is dropped, never invented. */
export function adaptWizSubscriptions(raw: WizSubscriptionsResponse): WizAccount[] {
  const rows = Array.isArray(raw?.subscriptions) ? raw.subscriptions : [];
  const out: WizAccount[] = [];
  for (const r of rows) {
    if (!isRecord(r)) continue;
    const id = text(r.id);
    const name = text(r.name);
    if (!id || !name) continue;
    out.push({ id, name, cloudProvider: text(r.cloudProvider), externalId: text(r.externalId) });
  }
  return out.sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase()) || a.id.localeCompare(b.id));
}

/**
 * The subscription fields of a request. A blank text sends nothing (query / by-id then search every subscription). The ids of a pick are sent ONLY while the text
 * still equals the picked name (an edited text is free text the server resolves itself): legacy rule `pickedProject`.
 */
export function wizScopeFields(scope: WizScopeInput | null | undefined): { subscription?: string } & WizSubscriptionPick {
  const subscription = text(scope?.subscription);
  if (!subscription) return {};
  const pick = scope?.pick;
  if (!pick || !text(pick.id) || text(pick.name) !== subscription) return { subscription };
  return {
    subscription,
    subscriptionWizId: text(pick.id),
    ...(text(pick.externalId) ? { subscriptionExternalId: text(pick.externalId) } : {}),
    subscriptionName: text(pick.name),
  };
}

const list = (v: readonly string[] | undefined): string[] => (v ?? []).map((x) => x.trim()).filter(Boolean);

export function wizIssuesRequest(input: WizIssuesInput): WizIssuesRequest {
  const severity = list(input.severity);
  const status = list(input.status);
  return { queryType: input.queryType, ...(severity.length > 0 ? { severity } : {}), ...(status.length > 0 ? { status } : {}), ...wizScopeFields(input.scope) };
}

export function adaptWizIssues(raw: WizIssuesResponse, queryType: WizQueryTypeId): WizIssuesResult {
  const page = raw?.[queryType];
  const nodes = wizNodes(page?.nodes);
  return {
    queryType,
    nodes,
    totalCount: typeof page?.totalCount === 'number' ? page.totalCount : nodes.length,
    hasNextPage: page?.pageInfo?.hasNextPage === true,
    unresolvedScope: typeof raw?.warning === 'string' && raw.warning !== '',
  };
}

export function wizBulkSingleRequest(input: WizBulkSingleInput): WizBulkSingleRequest {
  const fields = wizScopeFields(input.scope);
  return { queryType: input.queryType, ...fields, subscription: fields.subscription ?? '' };
}

export function adaptWizBulkSingle(raw: WizBulkSingleResponse, queryType: WizQueryTypeId): WizBulkSingleResult {
  const nodes = wizNodes(raw?.result?.nodes);
  const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x !== '') : []);
  const resolved = { ids: strings(raw?.resolvedSubscription?.ids), externalIds: strings(raw?.resolvedSubscription?.externalIds), names: strings(raw?.resolvedSubscription?.names) };
  return {
    queryType,
    nodes,
    totalCount: typeof raw?.result?.totalCount === 'number' ? raw.result.totalCount : nodes.length,
    resolved,
    unresolvedScope: resolved.ids.length === 0 && resolved.externalIds.length === 0,
  };
}

export function wizFindByIdRequest(input: WizFindByIdInput): WizFindByIdRequest {
  return {
    id: input.id.trim(),
    ...wizScopeFields(input.scope),
    ...(input.pageSize !== undefined ? { pageSize: input.pageSize } : {}),
    ...(input.page !== undefined ? { page: input.page } : {}),
  };
}

export function adaptWizFindById(raw: WizFindByIdResponse): WizFindByIdResult {
  const nodes = wizNodes(raw?.nodes);
  if (nodes.length === 0) return { kind: 'not-found' };
  return {
    kind: 'found',
    queryType: raw.queryType,
    nodes,
    total: typeof raw.total === 'number' ? raw.total : nodes.length,
    page: typeof raw.page === 'number' ? raw.page : 0,
    pageSize: typeof raw.pageSize === 'number' ? raw.pageSize : nodes.length,
    hasMore: raw.hasMore === true,
  };
}

export function wizIgnoreRequest(input: WizIgnoreInput): WizIgnoreRequest {
  const reason = input.reason?.trim();
  return { issueId: input.issueId.trim(), queryType: input.queryType, ...(reason ? { reason } : {}) };
}

export function adaptWizIgnore(raw: WizIgnoreResponse): WizIgnoreResult {
  return 'notSupported' in raw && raw.notSupported ? { kind: 'not-supported' } : { kind: 'ignored', issueId: 'issueId' in raw ? raw.issueId : '' };
}

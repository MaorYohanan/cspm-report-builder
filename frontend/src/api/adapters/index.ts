/**
 * Pure functions: RAW API responses (../types.ts) -> LIVE domain types (../domain.ts). No fetch, no React, no clock unless
 * `today` is passed in (so every adapter is unit-testable against the recorded real responses in ../__fixtures__).
 */
import { APP_TIME_ZONE } from '../../lib/tz';
import { riskTier, scanDue } from '../../mocks/selectors';
import { SCAN_FREQUENCIES, type ScanFrequency } from '../../lib/productRules';
import { MEMORY_SOURCES, type MemorySource } from '../../lib/memoryKinds';
import type { ScanStatus } from '../../kit/data';
import type { AuditDetails } from '../../lib/auditVocabulary';
import type {
  AuditEventLive,
  AuditPage,
  Capabilities,
  ExceptionLive,
  ExceptionsResult,
  MemoryEntryLive,
  PipelineViewRowLive,
  ProductDetail,
  ProductSummary,
  ScanProgress,
  Session,
  TemplateLive,
  UnmatchedMemory,
  VersionDetailLive,
  VersionRecord,
} from '../domain';
import type {
  ApiMemorySource,
  ApiPipelineStatus,
  AuditEventRaw,
  AuditLogResponse,
  ExceptionRowRaw,
  HealthResponse,
  MeResponse,
  MemoryResponse,
  PipelineRowRaw,
  ProductListItemRaw,
  ProductRaw,
  ScanStatusRaw,
  TemplateRaw,
  UnmatchedMemoryRaw,
  VersionDetailRaw,
  VersionSummaryRaw,
} from '../types';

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
  return { status: 'signedIn', oauthEnabled: true, email: body.email, role };
}

export function adaptHealth(h: HealthResponse): Capabilities {
  return { aiEnabled: h.ai_enabled, wizEnabled: h.wizi_enabled, aiModels: h.ai_models ?? [], aiDefaultModel: h.ai_default_model ?? null };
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
    const draftExists = latestVersion !== null && latestVersion !== lastPublishedVersion;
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
  return {
    productId,
    version: v.version,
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
    version: d.version,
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

import { AUDIT_ENTITY_TYPES, AUDIT_PAGE, isKnownAuditAction, type AuditDetails, type AuditEntityType } from '../../../lib/auditVocabulary';
import type { AuditEventLive } from '../../../api/domain';
import { TODAY } from '../../../mocks';

/**
 * The filters of `GET /api/admin/audit-log` (backend/services/audit_service.py `list_events`): exact-match text values
 * (trimmed), one action at a time, `date_from` / `date_to` as inclusive UTC days. There is NO facets endpoint, so every
 * text filter is free text (the legacy screen had plain inputs too).
 */
export interface AuditFilters {
  actor: string;
  /** One exact action key (e.g. `version.publish`). */
  action: string;
  entityType: string;
  entityId: string;
  /** Exact product id. */
  productId: string;
  /** Exact source IP. */
  ip: string;
  /** Inclusive YYYY-MM-DD bounds (UTC days, like the server). */
  from: string | null;
  to: string | null;
}

export const NO_FILTERS: AuditFilters = { actor: '', action: '', entityType: '', entityId: '', productId: '', ip: '', from: null, to: null };

export const isFiltered = (f: AuditFilters): boolean =>
  f.actor.trim() !== '' || f.action.trim() !== '' || f.entityType.trim() !== '' || f.entityId.trim() !== '' || f.productId.trim() !== '' || f.ip.trim() !== '' || f.from !== null || f.to !== null;

/** Legacy rule (audit-log.js): the start date must not be after the end date. The server would answer 400 for a bad date format only. */
export const hasRangeError = (f: Pick<AuditFilters, 'from' | 'to'>): boolean => f.from !== null && f.to !== null && f.from > f.to;

/** UTC day (YYYY-MM-DD) of an instant: the server buckets `date_from` / `date_to` by UTC days. */
export const utcDayOf = (iso: string): string => new Date(iso).toISOString().slice(0, 10);

const eq = (value: string | null, wanted: string): boolean => wanted.trim() === '' || value === wanted.trim();

export function matchesFilters(e: AuditEventLive, f: AuditFilters): boolean {
  if (!eq(e.actor, f.actor) || !eq(e.action, f.action) || !eq(e.entity.type, f.entityType) || !eq(e.entity.id, f.entityId) || !eq(e.productId, f.productId) || !eq(e.ip, f.ip)) return false;
  const day = utcDayOf(e.at);
  if (f.from && day < f.from) return false;
  if (f.to && day > f.to) return false;
  return true;
}

export interface AuditPageResult {
  items: AuditEventLive[];
  page: number;
  pageSize: number;
  total: number;
}

const clamp = (value: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, Number.isFinite(value) ? Math.trunc(value) : lo));

/**
 * Mock of the audit endpoint: filtered, newest first (timestamp desc, id desc), paged. `pageSize` is clamped to 1..100 like
 * the server (`MAX_PAGE_SIZE`), `page` to >= 1.
 */
export function queryAudit(events: readonly AuditEventLive[], filters: AuditFilters, page: number, pageSize: number = AUDIT_PAGE.default): AuditPageResult {
  const size = clamp(pageSize, 1, AUDIT_PAGE.max);
  const wanted = clamp(page, 1, 1_000_000_000);
  const all = events.filter((e) => matchesFilters(e, filters)).sort((a, b) => (a.at === b.at ? b.id.localeCompare(a.id) : b.at.localeCompare(a.at)));
  return { items: all.slice((wanted - 1) * size, wanted * size), page: wanted, pageSize: size, total: all.length };
}

/**
 * The CSV of "the filtered set": the API has no export endpoint, so it is gathered page by page (100 rows per request, the
 * server maximum) until `total` rows are in. Returns the rows and how many requests it took.
 */
export function collectAllPages(events: readonly AuditEventLive[], filters: AuditFilters): { rows: AuditEventLive[]; requests: number } {
  const rows: AuditEventLive[] = [];
  let requests = 0;
  for (let page = 1; ; page += 1) {
    const res = queryAudit(events, filters, page, AUDIT_PAGE.max);
    requests += 1;
    rows.push(...res.items);
    if (rows.length >= res.total || res.items.length === 0) return { rows, requests };
  }
}

export type DatePreset = 'today' | '7d' | '30d';

function shiftDay(day: string, delta: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

/** The UTC day of now: the server buckets `date_from` / `date_to` by UTC days, so "today" is the UTC day (live mode). */
export const utcToday = (now: Date | number = new Date()): string => new Date(now).toISOString().slice(0, 10);

/** Range of a preset (UTC days). `today` defaults to the frozen mock day; live mode passes `utcToday()`. */
export function presetRange(preset: DatePreset, today: string = TODAY): { from: string; to: string } {
  return { from: preset === 'today' ? today : shiftDay(today, preset === '7d' ? -6 : -29), to: today };
}

export function activePreset(f: Pick<AuditFilters, 'from' | 'to'>, today: string = TODAY): DatePreset | null {
  for (const p of ['today', '7d', '30d'] as const) {
    const r = presetRange(p, today);
    if (f.from === r.from && f.to === r.to) return p;
  }
  return null;
}

/** YYYY-MM-DD of a local-midnight Date (what the DatePicker returns). */
export const dayOfDate = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const dateOfDay = (day: string | null): Date | null => (day ? new Date(`${day}T00:00:00`) : null);

/** Entity types the backend writes; any other value renders raw. */
export const isKnownEntityType = (type: string): type is AuditEntityType => (AUDIT_ENTITY_TYPES as readonly string[]).includes(type);

/* ------------------------------------------------------------------ details */
/** `details` as the row shows it: parsed JSON is pretty-printed, plain text is kept as text, null has nothing to show. */
export function detailsView(details: AuditDetails): { kind: 'json' | 'text' | 'none'; text: string } {
  if (details === null) return { kind: 'none', text: '' };
  if (typeof details === 'string') return { kind: 'text', text: details };
  return { kind: 'json', text: JSON.stringify(details, null, 2) };
}

/** The `finding.delete` caveat applies to this action only (legacy admin.html help text). */
export const hasFindingDeleteCaveat = (action: string): boolean => action === 'finding.delete';

/** An action key that this UI knows has a label; any other key renders raw (legacy behaviour). */
export { isKnownAuditAction };

/* ------------------------------------------------------------------ CSV export */
/** CSV cell: quoted when needed, and neutralised when a spreadsheet would read it as a formula. */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** The columns the API returns (no role, no outcome). */
export const CSV_HEADER = ['time', 'actor', 'action', 'entity_type', 'entity_id', 'product_id', 'source_ip', 'user_agent', 'details'] as const;

const detailsCell = (d: AuditDetails): string => (d === null ? '' : typeof d === 'string' ? d : JSON.stringify(d));

export function toCsv(events: readonly AuditEventLive[]): string {
  const rows = events.map((e) => [e.at, e.actor, e.action, e.entity.type, e.entity.id ?? '', e.productId ?? '', e.ip ?? '', e.userAgent ?? '', detailsCell(e.details)]);
  return [CSV_HEADER.join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\r\n');
}

export const csvFileName = (today: string = TODAY): string => `audit-log-${today}.csv`;

/** Triggers a real browser download (no-op where object URLs do not exist, e.g. jsdom). */
export function downloadText(name: string, text: string, mime = 'text/csv;charset=utf-8'): boolean {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return false;
  const url = URL.createObjectURL(new Blob([String.fromCharCode(0xfeff), text], { type: mime }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

/** Tone of the action chip by the entity prefix of `entity.verb`. */
export function actionTone(action: string): 'neutral' | 'info' | 'accent' | 'success' | 'warning' {
  const prefix = action.split('.')[0];
  if (prefix === 'finding' || prefix === 'exception') return 'info';
  if (prefix === 'version' || prefix === 'product') return 'success';
  if (prefix === 'user' || prefix === 'system' || prefix === 'exclude_rule') return 'warning';
  return 'neutral';
}

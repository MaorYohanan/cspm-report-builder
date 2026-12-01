import { MOCK_TZ } from '../../governance/_parts/common/format';
import { TODAY, type AuditEvent } from '../../../mocks';
import { auditDetails } from '../../../mocks/ext-governance-admin';

export interface AuditFilters {
  actor: string;
  /** Selected action ids (empty = all). */
  actions: readonly string[];
  entity: string;
  product: string;
  /** Exact source IP (trimmed); empty = any. */
  ip: string;
  /** Inclusive YYYY-MM-DD bounds in the organisation time zone. */
  from: string | null;
  to: string | null;
}

export const NO_FILTERS: AuditFilters = { actor: 'all', actions: [], entity: 'all', product: 'all', ip: '', from: null, to: null };

export const isFiltered = (f: AuditFilters): boolean => f.actor !== 'all' || f.actions.length > 0 || f.entity !== 'all' || f.product !== 'all' || f.ip.trim() !== '' || f.from !== null || f.to !== null;

/** YYYY-MM-DD of an instant in the organisation time zone (sv-SE formats as ISO). */
export const dayOf = (iso: string): string => new Intl.DateTimeFormat('sv-SE', { timeZone: MOCK_TZ }).format(new Date(iso));

export function filterEvents(events: readonly AuditEvent[], f: AuditFilters): AuditEvent[] {
  const ip = f.ip.trim();
  return events.filter((e) => {
    if (f.actor !== 'all' && e.actor !== f.actor) return false;
    if (f.actions.length > 0 && !f.actions.includes(e.action)) return false;
    if (f.entity !== 'all' && e.entity.type !== f.entity) return false;
    if (f.product !== 'all' && e.productId !== f.product) return false;
    if (ip && e.ip !== ip) return false;
    const day = dayOf(e.at);
    if (f.from && day < f.from) return false;
    if (f.to && day > f.to) return false;
    return true;
  });
}

export type DatePreset = 'today' | '7d' | '30d';

function shiftDay(day: string, delta: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

/** Range of a preset, anchored on the mock "today". */
export function presetRange(preset: DatePreset): { from: string; to: string } {
  return { from: preset === 'today' ? TODAY : shiftDay(TODAY, preset === '7d' ? -6 : -29), to: TODAY };
}

export function activePreset(f: Pick<AuditFilters, 'from' | 'to'>): DatePreset | null {
  for (const p of ['today', '7d', '30d'] as const) {
    const r = presetRange(p);
    if (f.from === r.from && f.to === r.to) return p;
  }
  return null;
}

/** YYYY-MM-DD of a local-midnight Date (what the DatePicker returns). */
export const dayOfDate = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const dateOfDay = (day: string | null): Date | null => (day ? new Date(`${day}T00:00:00`) : null);

/* ------------------------------------------------------------------ CSV export */
/** CSV cell: quoted when needed, and neutralised when a spreadsheet would read it as a formula. */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export const CSV_HEADER = ['time', 'actor', 'role', 'action', 'entity_type', 'entity_id', 'product_id', 'source_ip', 'outcome', 'details'] as const;

export function toCsv(events: readonly AuditEvent[]): string {
  const rows = events.map((e) => [e.at, e.actor, e.role, e.action, e.entity.type, e.entity.id, e.productId ?? '', e.ip, e.outcome, JSON.stringify(auditDetails(e))]);
  return [CSV_HEADER.join(','), ...rows.map((r) => r.map(csvCell).join(','))].join('\r\n');
}

export const csvFileName = (): string => `audit-log-${TODAY}.csv`;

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
  if (prefix === 'finding') return 'info';
  if (prefix === 'scan' || prefix === 'wiz') return 'accent';
  if (prefix === 'product' || prefix === 'export') return 'success';
  if (prefix === 'user' || prefix === 'template' || prefix === 'backup' || prefix === 'rule') return 'warning';
  return 'neutral';
}

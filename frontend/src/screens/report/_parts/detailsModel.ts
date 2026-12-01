import type { MessageKey } from '../../../i18n';
import { CLOUDS, REPORT, TODAY, type Env } from '../../../mocks';

/**
 * Cloud values the report accepts: the three clouds plus Multi-Cloud and Other (legacy `#report-cloud` was free text with the
 * placeholder AWS / GCP / Azure / Multi-Cloud, and old snapshots hold values such as `multi-cloud`). A value outside this list
 * is kept as typed (`cloudOptions` appends it), never replaced.
 */
export const REPORT_CLOUDS: readonly string[] = [...CLOUDS, 'Multi-Cloud', 'Other'];
export const cloudOptions = (current: string): string[] => (current && !REPORT_CLOUDS.includes(current) ? [...REPORT_CLOUDS, current] : [...REPORT_CLOUDS]);

export type OverallRisk = 'auto' | '1' | '2' | '3' | '4';

export interface DetailsValues {
  client: string;
  subscriptions: string[];
  cloud: string;
  envs: Env[];
  consultant: string;
  team: string;
  organization: string;
  reportDate: Date | null;
  scanFrom: Date | null;
  scanTo: Date | null;
  overallRisk: OverallRisk;
  version: string;
  footer: string;
  coverNote: string;
  coverImage: File | null;
}

export const FIELD_IDS = {
  client: 'rd-client',
  subscriptions: 'rd-subscriptions',
  envs: 'rd-envs',
  consultant: 'rd-consultant',
  team: 'rd-team',
  organization: 'rd-organization',
  reportDate: 'rd-report-date',
  scanFrom: 'rd-scan-from',
  scanTo: 'rd-scan-to',
  version: 'rd-version',
  footer: 'rd-footer',
  coverNote: 'rd-cover-note',
} as const;

export type FieldKey = keyof typeof FIELD_IDS;

export const parseIso = (iso: string): Date => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
};
export const today = (): Date => parseIso(TODAY);

/** Details of the current report as the fixtures describe them. Organisation and cover note are intentionally empty (the "2 fields missing" state). */
export function initialDetails(): DetailsValues {
  return {
    client: REPORT.client,
    subscriptions: [...new Set(REPORT.envStages.flatMap((s) => s.subscriptions))],
    cloud: REPORT.cloud,
    envs: REPORT.envStages.map((s) => s.env),
    consultant: REPORT.consultant,
    team: REPORT.team,
    organization: '',
    reportDate: parseIso(REPORT.reportDate),
    scanFrom: parseIso(REPORT.scanFrom),
    scanTo: parseIso(REPORT.scanTo),
    overallRisk: 'auto',
    version: REPORT.version,
    footer: REPORT.footer,
    coverNote: '',
    coverImage: null,
  };
}

export function blankDetails(): DetailsValues {
  return {
    client: '',
    subscriptions: [],
    cloud: 'GCP',
    envs: [],
    consultant: '',
    team: '',
    organization: '',
    reportDate: today(),
    scanFrom: null,
    scanTo: null,
    overallRisk: 'auto',
    version: '1.0',
    footer: '',
    coverNote: '',
    coverImage: null,
  };
}

/** Fields that "save as defaults" remembers (the ones that rarely change between reports). */
export const DEFAULT_FIELDS = ['cloud', 'consultant', 'team', 'organization', 'footer'] as const;
export type DefaultsBag = Pick<DetailsValues, (typeof DEFAULT_FIELDS)[number]>;

export const pickDefaults = (v: DetailsValues): DefaultsBag => ({ cloud: v.cloud, consultant: v.consultant, team: v.team, organization: v.organization, footer: v.footer });

export const INITIAL_DEFAULTS: DefaultsBag = { cloud: 'GCP', consultant: REPORT.consultant, team: REPORT.team, organization: 'חברת הדוגמה בע״מ', footer: REPORT.footer };

/* ------------------------------------------------------------------ completeness */
const filled = (s: string) => s.trim().length > 0;

export const COMPLETENESS: ReadonlyArray<{ key: FieldKey; label: MessageKey; ok: (v: DetailsValues) => boolean }> = [
  { key: 'client', label: 'scr.report-details.field.client', ok: (v) => filled(v.client) },
  { key: 'subscriptions', label: 'scr.report-details.field.subscriptions', ok: (v) => v.subscriptions.length > 0 },
  { key: 'envs', label: 'scr.report-details.field.envs', ok: (v) => v.envs.length > 0 },
  { key: 'consultant', label: 'scr.report-details.field.consultant', ok: (v) => filled(v.consultant) },
  { key: 'team', label: 'scr.report-details.field.team', ok: (v) => filled(v.team) },
  { key: 'organization', label: 'scr.report-details.field.organization', ok: (v) => filled(v.organization) },
  { key: 'reportDate', label: 'scr.report-details.field.reportDate', ok: (v) => v.reportDate !== null },
  { key: 'scanFrom', label: 'scr.report-details.field.scanFrom', ok: (v) => v.scanFrom !== null },
  { key: 'scanTo', label: 'scr.report-details.field.scanTo', ok: (v) => v.scanTo !== null },
  { key: 'version', label: 'scr.report-details.field.version', ok: (v) => filled(v.version) },
  { key: 'footer', label: 'scr.report-details.field.footer', ok: (v) => filled(v.footer) },
  { key: 'coverNote', label: 'scr.report-details.field.coverNote', ok: (v) => filled(v.coverNote) },
];

export function completeness(v: DetailsValues): { total: number; done: number; missing: Array<{ key: FieldKey; label: MessageKey }> } {
  const missing = COMPLETENESS.filter((c) => !c.ok(v)).map(({ key, label }) => ({ key, label }));
  return { total: COMPLETENESS.length, done: COMPLETENESS.length - missing.length, missing };
}

/* ------------------------------------------------------------------ validation */
export type DetailsErrors = Partial<Record<FieldKey, MessageKey>>;

/**
 * Legacy takes subscription ids and the report version as FREE text (one id per line; version "1.0" by default, but
 * values such as `1.0-draft` exist in saved states), so only the obvious is checked: an id has no whitespace or comma and
 * fits the product-memory limit (200), a filled version has no line break and is at most 40 characters.
 */
const SUBSCRIPTION_ID = /^[^\s,]{1,200}$/;
const VERSION = /^[^\r\n]{1,40}$/;

/** Validation of FILLED fields (empty required fields are reported by the completeness list, and by `required` after a touch). */
export function validateDetails(v: DetailsValues, touched: ReadonlySet<FieldKey>): DetailsErrors {
  const e: DetailsErrors = {};
  const req = (key: FieldKey, ok: boolean) => {
    if (touched.has(key) && !ok) e[key] = 'scr.report-details.err.required';
  };
  req('client', filled(v.client));
  req('subscriptions', v.subscriptions.length > 0);
  req('consultant', filled(v.consultant));
  req('team', filled(v.team));
  req('organization', filled(v.organization));
  req('version', filled(v.version));
  req('footer', filled(v.footer));
  req('reportDate', v.reportDate !== null);
  req('scanFrom', v.scanFrom !== null);
  req('scanTo', v.scanTo !== null);
  if (v.subscriptions.some((s) => !SUBSCRIPTION_ID.test(s))) e.subscriptions = 'scr.report-details.err.subscription';
  if (filled(v.version) && !VERSION.test(v.version.trim())) e.version = 'scr.report-details.err.version';
  if (v.scanFrom && v.scanTo && v.scanFrom > v.scanTo) e.scanTo = 'scr.report-details.err.range';
  if (v.footer.length > 120) e.footer = 'scr.report-details.err.footerLength';
  return e;
}

/* ------------------------------------------------------------------ persistence between routes */
const isoDay = (d: Date | null): string | null => (d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : null);

/** The form as JSON for the report store (the cover image file is not kept: a File cannot be stored). */
export function serializeDetails(v: DetailsValues): string {
  return JSON.stringify({ ...v, coverImage: null, reportDate: isoDay(v.reportDate), scanFrom: isoDay(v.scanFrom), scanTo: isoDay(v.scanTo) });
}

/** Back from `serializeDetails`; null when there is nothing stored or it does not parse. */
export function parseDetails(json: string | null): DetailsValues | null {
  if (!json) return null;
  try {
    const { language: _staleLanguage, ...raw } = JSON.parse(json) as Record<string, unknown>;
    void _staleLanguage;
    const day = (x: unknown): Date | null => (typeof x === 'string' ? parseIso(x) : null);
    return { ...initialDetails(), ...(raw as Partial<DetailsValues>), reportDate: day(raw.reportDate), scanFrom: day(raw.scanFrom), scanTo: day(raw.scanTo), coverImage: null };
  } catch {
    return null;
  }
}

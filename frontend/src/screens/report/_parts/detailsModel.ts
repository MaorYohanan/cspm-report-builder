import type { MessageKey } from '../../../i18n';
import { REPORT, TODAY, type Cloud, type Env } from '../../../mocks';

export type OverallRisk = 'auto' | '1' | '2' | '3' | '4';

export interface DetailsValues {
  client: string;
  subscriptions: string[];
  cloud: Cloud;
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
  language: 'he' | 'en';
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
    language: REPORT.language,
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
    language: 'he',
    coverImage: null,
  };
}

/** Fields that "save as defaults" remembers (the ones that rarely change between reports). */
export const DEFAULT_FIELDS = ['cloud', 'consultant', 'team', 'organization', 'footer', 'language'] as const;
export type DefaultsBag = Pick<DetailsValues, (typeof DEFAULT_FIELDS)[number]>;

export const pickDefaults = (v: DetailsValues): DefaultsBag => ({ cloud: v.cloud, consultant: v.consultant, team: v.team, organization: v.organization, footer: v.footer, language: v.language });

export const INITIAL_DEFAULTS: DefaultsBag = { cloud: 'GCP', consultant: REPORT.consultant, team: REPORT.team, organization: 'חברת הדוגמה בע״מ', footer: REPORT.footer, language: 'he' };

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

const SUBSCRIPTION_ID = /^[a-z0-9][a-z0-9._:/-]*$/i;
const VERSION = /^\d+(\.\d+){0,2}$/;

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
    const raw = JSON.parse(json) as Record<string, unknown>;
    const day = (x: unknown): Date | null => (typeof x === 'string' ? parseIso(x) : null);
    return { ...initialDetails(), ...(raw as Partial<DetailsValues>), reportDate: day(raw.reportDate), scanFrom: day(raw.scanFrom), scanTo: day(raw.scanTo), coverImage: null };
  } catch {
    return null;
  }
}

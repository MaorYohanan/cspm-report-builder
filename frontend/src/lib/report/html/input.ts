/**
 * `toReportInput`: the legacy snapshot in, EXACTLY the values the legacy builder read from the DOM out.
 *
 * The legacy `buildReportHtml` reads about fifteen form fields and three module singletons (`state.findings`, `state.findingsSortState`, the cover image). Those
 * values are not the snapshot's: `applySnapshot` (findings.js:1422) writes the snapshot into real form controls first, and the controls normalise what they
 * hold. This module reproduces that, control by control (each rule was proven against the real page by the oracle, see `__fixtures__/README.md`):
 *
 *   <input type=text>     `.value` drops every CR and LF (the value sanitisation algorithm)      client, cloud, consultant, team, org, footer, cover note, version, date
 *   <textarea>            `.value` normalises CRLF and a lone CR to LF                            subscription ids, executive summary, key topics
 *   <input type=hidden>   `.value` is the string as set                                           range
 *   <select>              a value that is not one of the options reads back as ''                 report risk (5 options), report language (he, en)
 *   env checkboxes        checked in DOM ORDER dev, test, prod, preprod; unknown names dropped; old snapshots stored the cloud provider in `env`
 *   date                  `setDateFromDDMMYYYY`: D-M-Y, D.M.Y or D/M/Y becomes DD/MM/YYYY, anything else is ''
 *   version               `meta.reportVersion || '1.0'` (the version PDF overrides it with the system version)
 *   cover                 a custom `meta.coverImage` (only a valid image data URL), else the default cover data URL, else none
 *   findings              the `loaded` object of `applySnapshot` (arrays from text, defaults, exception shape, `kind` only when acknowledged)
 *
 * The builder trims the values itself (verbatim), exactly like the legacy one did; nothing is trimmed here except what a control trims on its own (nothing).
 */
import { readEolRows, type EolRow } from '../../wiz/eolRows';
import { isValidDataUrl, splitLines } from './escape';

/** The four env checkboxes of the legacy form, in DOM order (index.html:271-274). The new UI's order differs: the legacy order is the printed one. */
export const ENV_STAGE_DOM_ORDER = ['dev', 'test', 'prod', 'preprod'] as const;
const RISK_OPTIONS = ['', 'נמוכה', 'בינונית', 'גבוהה', 'קריטית'];
const LANG_OPTIONS = ['he', 'en'];

export type ReportLang = 'he' | 'en';

/** The findings table sort state of the legacy page (`state.findingsSortState`): a hidden input of the category-mode report order (plan D11). */
export interface FindingsSortState {
  col: string | null;
  dir: string;
}

/** An exception as the legacy builder sees it after `applySnapshot`. */
export interface ReportException {
  active: boolean;
  /** A string in practice; `applySnapshot` keeps whatever truthy value it was given. */
  reason: unknown;
  source?: string;
  kind?: 'acknowledge';
}

/** A finding as `state.findings` holds it after `applySnapshot` (only the fields the report reads). `description` / `impact` may be arrays (the builder supports them). */
export interface ReportFinding {
  id: string;
  title: string;
  severity: string;
  category: string;
  description: unknown;
  impact: unknown;
  technical: string[];
  policies: string[];
  recs: string[];
  priority: string;
  owner: string;
  evidence: unknown[];
  exception: ReportException;
  /** The rows behind the combined End-of-Life finding (hidden `_eolRows`); only present when non-empty, so reports without them keep their bytes. */
  _eolRows?: EolRow[];
}

/** What the builder reads: the form values (control-normalised, NOT trimmed), the findings and the cover. */
export interface ReportInput {
  /** `report-lang` after the select: 'he' | 'en'. */
  lang: ReportLang;
  client: string;
  subscriptionIds: string;
  cloud: string;
  /** The checked env stages in DOM order; the builder joins them with ', '. */
  env: string[];
  range: string;
  consultant: string;
  /** The date field (`DD/MM/YYYY` or ''); `reportRisk` is read but never printed by the legacy builder (BUG NOTE in findings.js:3951). */
  reportDate: string;
  reportRisk: string;
  execSummary: string;
  keyTopics: string;
  teamName: string;
  orgName: string;
  footerText: string;
  coverNote: string;
  reportVersion: string;
  /** The cover `<img src>` value, or '' for no cover image. */
  coverImage: string;
  findings: ReportFinding[];
  /** `state.findingsSortState`: used only by the category-mode order; null = list order (plan D11). */
  sort: FindingsSortState | null;
}

/** The loose snapshot a caller may hold (`LegacySnapshot` of lib/report/legacy.ts is assignable). */
export interface ReportSnapshotLike {
  version?: unknown;
  status?: unknown;
  meta: { [key: string]: unknown };
  findings: ReadonlyArray<{ [key: string]: unknown }>;
}

export interface ToReportInputOptions {
  /** The default cover data URL (`/assets/cover.png` read as a data URL by the legacy page); null when it could not be loaded (the legacy page then had no cover). */
  coverDefault: string | null;
  /** The findings table sort state; null (default) = list order. */
  sort?: FindingsSortState | null;
  /** The version PDF writes the system version into the version field before building (products.js:750). */
  versionOverride?: string;
}

const str = (v: unknown): string => String(v);
/** `<input type=text>.value = v`. */
const textValue = (v: unknown): string => str(v).replace(/[\r\n]/g, '');
/** `<textarea>.value = v`. */
const textareaValue = (v: unknown): string => str(v).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
/** `<select>.value = v` (no matching option: nothing selected, the value reads ''). */
const selectValue = (v: unknown, options: readonly string[]): string => (options.includes(str(v)) ? str(v) : '');

/** `setDateFromDDMMYYYY` (findings.js:1117) followed by the text input's own sanitisation. */
export function dateFieldValue(value: unknown): string {
  if (!value || typeof value !== 'string') return '';
  // Accept DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY and normalize to DD/MM/YYYY
  const parts = value.split(/[.\-/]/);
  if (parts.length !== 3) return '';
  const [d, m, y] = parts as [string, string, string];
  if (!d || !m || !y) return '';
  return textValue(d.padStart(2, '0') + '/' + m.padStart(2, '0') + '/' + y);
}

/** The finding `applySnapshot` pushes into `state.findings` (findings.js:1481-1531), reduced to the fields the report reads. */
export function toReportFinding(f: { [key: string]: unknown }): ReportFinding {
  const exc = f.exception && typeof f.exception === 'object' ? (f.exception as { [key: string]: unknown }) : null;
  const loaded: ReportFinding = {
    id: (f.id || '') as string,
    title: (f.title || '') as string,
    severity: (f.severity || 'medium') as string,
    category: (f.category || 'CSPM') as string,
    description: f.description || '',
    impact: f.impact || '',
    technical: Array.isArray(f.technical)
      ? f.technical
      : splitLines(f.technical || ''),
    policies: Array.isArray(f.policies)
      ? f.policies
      : splitLines(f.policies || ''),
    recs: Array.isArray(f.recs)
      ? f.recs
      : splitLines(f.recs || ''),
    priority: (f.priority || '') as string,
    owner: (f.owner || '') as string,
    evidence: Array.isArray(f.evidence) ? f.evidence : (f.evidence ? [f.evidence] : []),
    exception: exc
      ? { active: !!exc.active, reason: exc.reason || '' }
      : { active: false, reason: '' },
  };
  // BL-12: the temp-action marker
  if (exc && typeof exc.source === 'string' && exc.source) {
    loaded.exception.source = exc.source;
  }
  // BL-23: preserve the dismissal kind ('acknowledge'); absent = legacy exclude
  if (exc && exc.active && exc.kind === 'acknowledge') {
    loaded.exception.kind = 'acknowledge';
  }
  // EOL appendix: the hidden row list travels with the finding (read only behind `PdfFixes.eolAppendix`)
  const eolRows = readEolRows(f._eolRows);
  if (eolRows.length) loaded._eolRows = eolRows;
  return loaded;
}

/** `snapshot.status === 'draft'`: the legacy `state.loadedVersionStatus` (set by `applySnapshot`) decides the DRAFT watermark of the preview and the report-HTML download. */
export const isDraftSnapshot = (snapshot: { status?: unknown } | null | undefined): boolean => snapshot?.status === 'draft';

export function toReportInput(snapshot: ReportSnapshotLike, opts: ToReportInputOptions): ReportInput {
  const m = snapshot.meta;
  // data migration: old snapshots have env = cloud provider name
  let cloud = str(m.cloud || '');
  let env = str(m.env || '');
  if (!cloud && env && /^(aws|gcp|azure|multi-cloud)$/i.test(env.trim())) {
    cloud = env;
    env = '';
  }
  const envValues = env ? env.split(',').map((s) => s.trim()) : [];
  const lang = selectValue(m.reportLang || 'he', LANG_OPTIONS) || 'he';
  return {
    lang: lang as ReportLang,
    client: textValue(m.client || ''),
    subscriptionIds: textareaValue(m.subscriptionIds || ''),
    cloud: textValue(cloud),
    env: ENV_STAGE_DOM_ORDER.filter((stage) => envValues.includes(stage)),
    range: str(m.range || ''),
    consultant: textValue(m.consultant || ''),
    reportDate: dateFieldValue(m.reportDate || ''),
    reportRisk: selectValue(m.reportRisk || '', RISK_OPTIONS),
    execSummary: textareaValue(m.execSummary || ''),
    keyTopics: textareaValue(m.keyTopics || ''),
    teamName: textValue(m.teamName || ''),
    orgName: textValue(m.orgName || ''),
    footerText: textValue(m.footerText || ''),
    coverNote: textValue(m.coverNote || ''),
    reportVersion: textValue(opts.versionOverride !== undefined ? opts.versionOverride : (m.reportVersion || '1.0')),
    // Security audit M11: a custom cover must be a real image data URL; anything else falls back to the default cover.
    coverImage: m.coverImage && isValidDataUrl(m.coverImage) ? str(m.coverImage) : (opts.coverDefault ?? ''),
    findings: snapshot.findings.map(toReportFinding),
    sort: opts.sort ?? null,
  };
}

/**
 * The LEGACY snapshot contract: the JSON the old app (`static/js/src/findings.js` `buildSnapshot` / `applySnapshot`) writes to
 * `localStorage.cspm_report_autosave`, to saved product versions (`snapshot_data`) and to JSON files. Pure types and constants:
 * no React, no DOM, nothing from `src/mocks/`. The new UI keeps this wire format byte-compatible so the legacy app at `/` can
 * keep reading what the new UI writes (and the other way round) until the cut-over.
 */
import { scopedKey } from '../userScope';

/** The only schema version we write and understand. An autosave with a HIGHER number is never overwritten (persistence.ts). */
export const SNAPSHOT_VERSION = 1;

/** localStorage keys. The first two are shared with the legacy app; the `cspm2_` ones are ours (a rollback loses only those). */
export const STORAGE_KEYS = {
  // The first five are PER USER (security audit FE-6): `<name>::<hash of the signed-in e-mail>` once the user is known, the plain name before / without
  // sign-in (see lib/userScope.ts). Getters, so every reader and writer resolves the key at call time.
  get autosave(): string { return scopedKey('cspm_report_autosave'); },
  get defaults(): string { return scopedKey('cspm_report_defaults'); },
  get ctx(): string { return scopedKey('cspm2_report_ctx'); },
  get backupPrev(): string { return scopedKey('cspm2_report_backup_prev'); },
  get corrupt(): string { return scopedKey('cspm2_report_autosave_corrupt'); },
  exportGolden5: 'export-golden5-enabled',
  exportSeveritySort: 'export-severity-sort-enabled',
  exportPdfLang: 'export-pdf-lang',
};

/** The five severities and nine categories the app knows (`mocks/types.ts` lists the same; a test asserts they agree). Other strings are carried, never rejected. */
export const FINDING_SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const;
export type FindingSeverity = (typeof FINDING_SEVERITIES)[number];
export const FINDING_CATEGORIES = ['CSPM', 'EAPM', 'VULN', 'NEXP', 'SECR', 'HSPM', 'KSPM', 'DSPM', 'EOLM'] as const;
export type FindingCategory = (typeof FINDING_CATEGORIES)[number];
export const isSeverity = (v: string): v is FindingSeverity => (FINDING_SEVERITIES as readonly string[]).includes(v);
export const isCategory = (v: string): v is FindingCategory => (FINDING_CATEGORIES as readonly string[]).includes(v);

/** `meta` keys of a snapshot, in the legacy order (findings.js `buildSnapshot`). Everything is a string except `coverImage` (data URL or null). */
export const META_TEXT_KEYS = [
  'client',
  'subscriptionIds',
  'cloud',
  'env',
  'range',
  'consultant',
  'reportDate',
  'reportRisk',
  'execSummary',
  'keyTopics',
  'teamName',
  'orgName',
  'footerText',
  'coverNote',
  'reportVersion',
  'reportLang',
] as const;
export type MetaTextKey = (typeof META_TEXT_KEYS)[number];

export interface LegacyMeta {
  client: string;
  subscriptionIds: string;
  cloud: string;
  /** Comma-joined stage names (`prod,dev`). Old snapshots stored the cloud provider here: `normalize` migrates that. */
  env: string;
  /** `DD/MM/YYYY - DD/MM/YYYY` (free text; the legacy pickers split it on ` - `). */
  range: string;
  consultant: string;
  /** `DD/MM/YYYY`. */
  reportDate: string;
  /** A tier word in Hebrew (low / medium / high / critical) or empty: a string the PDF prints as is. */
  reportRisk: string;
  execSummary: string;
  keyTopics: string;
  teamName: string;
  orgName: string;
  footerText: string;
  coverNote: string;
  coverImage: string | null;
  reportVersion: string;
  reportLang: string;
  [unknown: string]: unknown;
}

/** An active exception. `source: 'temp_excepted'` = a temporary action; `kind: 'acknowledge'` = hidden from the report and the score. */
export interface LegacyException {
  active: boolean;
  reason: string;
  source?: string;
  kind?: 'acknowledge';
  [unknown: string]: unknown;
}

/** One note of the local notes list: `{text, time}` (never saved into versions or files). */
export interface LegacyNote {
  text: string;
  time: string;
  [unknown: string]: unknown;
}

export interface LegacyFinding {
  id: string;
  title: string;
  /** `critical | high | medium | low | info` (any other string is carried through untouched). */
  severity: string;
  category: string;
  description: string;
  impact: string;
  /** One `Label: value` per line. */
  technical: string[];
  policies: string[];
  recs: string[];
  /** A treatment-priority tier string, custom free text, or empty. */
  priority: string;
  owner: string;
  /** Image data URLs. */
  evidence: string[];
  exception: LegacyException;
  notes: LegacyNote[];
  _wasTempActioned?: true;
  _tempActionReason?: string;
  _sourceSubscription?: string;
  _sourceSubscriptions?: string[];
  _pipelineScan?: true;
  _ruleKey?: string;
  _matchedLoosely?: true;
  _resources?: string[];
  /** Wiz import de-duplication key: transient, never written by `buildSnapshot('autosave' | 'version' | ...)`. */
  _wizSourceId?: string;
  [unknown: string]: unknown;
}

/** The Add-finding form as the user left it (so a refresh does not lose work). Textareas hold TEXT, not line arrays. */
export interface LegacyFormDraft {
  editingIndex: number | null;
  id: string;
  title: string;
  severity: string;
  category: string;
  description: string;
  impact: string;
  technical: string;
  policies: string;
  recs: string;
  owner: string;
  prioritySelect: string;
  priorityCustom: string;
  evidence: string[];
  [unknown: string]: unknown;
}

export interface LegacySnapshot {
  version: number;
  meta: LegacyMeta;
  findings: LegacyFinding[];
  formDraft?: LegacyFormDraft | null;
  /** Anything else the writer added (`status`, `savedAt`, ...): preserved verbatim. */
  [unknown: string]: unknown;
}

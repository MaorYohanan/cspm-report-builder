import type { Env, ScanStatus } from '../kit/data/badges';
import type { Tier } from '../kit/data/badgeClasses';
import type { Severity } from '../lib/syntheticFindings';
import type { L10n } from './l10n';
import type { AuditAction, AuditDetails, AuditEntityType } from '../lib/auditVocabulary';
import type { MemorySource } from '../lib/memoryKinds';
import { PRIORITY_VALUES } from '../lib/priority';
import type { ScanFrequency } from '../lib/productRules';
import type { VersionStatus } from '../lib/versioning';

import type { WizQueryTypeId } from '../lib/wiz/types';

export type { Env, ScanStatus, Tier, Severity };

/* ------------------------------------------------------------------ enums (each has a runtime list for validation tests) */
export const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const satisfies readonly Severity[];
/**
 * The 9 finding categories = `_VALID_CATEGORIES` in backend/routes/auth.py (line 28), legacy `categoryMap` in findings.js.
 * mocks.test.ts reads the backend file and asserts this list equals it.
 */
export const CATEGORIES = ['CSPM', 'EAPM', 'VULN', 'NEXP', 'SECR', 'HSPM', 'KSPM', 'DSPM', 'EOLM'] as const;
export type Category = (typeof CATEGORIES)[number];
/** A finding is `normal` (scores) or dismissed in one of three ways (score 0): temporary / acknowledged / excluded. */
export const FINDING_STATES = ['normal', 'temporary', 'acknowledged', 'excluded'] as const;
export type FindingState = (typeof FINDING_STATES)[number];
/**
 * STORED priority = a legacy Hebrew tier string, custom free text, or "" (see `src/lib/priority.ts`, the single priority
 * model). `P1..P4` / `FU` exist only as display codes (`priorityCode`).
 */
export const PRIORITIES: readonly string[] = PRIORITY_VALUES;
export type Priority = string;
export const ENVS = ['prod', 'preprod', 'dev', 'test'] as const satisfies readonly Env[];
export const CLOUDS = ['GCP', 'AWS', 'Azure'] as const;
export type Cloud = (typeof CLOUDS)[number];
export const ROLES = ['admin', 'editor', 'viewer'] as const;
export type Role = (typeof ROLES)[number];
export const SCAN_STATUSES = ['overdue', 'dueThisMonth', 'ok', 'noScans'] as const satisfies readonly ScanStatus[];

/* ------------------------------------------------------------------ findings */
export interface TechLine {
  label: string;
  value: string;
  /** Rendered as a named clickable link (never a bare URL in text). */
  href?: string;
}

export interface Evidence {
  id: string;
  kind: 'screenshot' | 'log' | 'config';
  name: string;
  caption: string;
  sizeKb: number;
}

export interface ExceptionInfo {
  kind: 'exclude' | 'acknowledge' | 'temporary';
  reason: string;
  by: string;
  date: string;
}

export interface Finding {
  /** Stable id such as EAPM-003; rendered as an LTR mono pill. */
  id: string;
  /** Wiz query type that produced it (see WIZ_QUERY_TYPES), or `manual`. */
  source: WizQueryTypeId | 'manual';
  severity: Severity;
  category: Category;
  /** English Wiz-style title (may be long). */
  title: string;
  state: FindingState;
  /** Matched an existing Product Memory entry only loosely (title similarity): needs human confirmation. */
  looseMatch: boolean;
  owner: string;
  priority: Priority;
  description: string;
  impact: string;
  recommendations: string[];
  technical: TechLine[];
  standards: string[];
  evidence: Evidence[];
  notes: string;
  exception?: ExceptionInfo;
  productId: string;
  env: Env;
  /** Number of affected resources. */
  resourceCount: number;
  createdAt: string;
  updatedAt: string;
}

/* ------------------------------------------------------------------ report */
export interface EnvStage {
  env: Env;
  /** Subscription / project ids in scope for this stage. */
  subscriptions: string[];
  scanFrom: string;
  scanTo: string;
}

export interface KeyTopic {
  id: string;
  title: string;
  body: string;
}

export interface ReportDetails {
  id: string;
  productId: string;
  client: string;
  cloud: Cloud;
  envStages: EnvStage[];
  consultant: string;
  team: string;
  /** ISO dates. */
  reportDate: string;
  scanFrom: string;
  scanTo: string;
  version: string;
  systemVersion: string;
  status: 'draft' | 'published';
  /** Footer text and language of the generated PDF. */
  footer: string;
  language: 'he' | 'en';
  savedAt: string;
  execSummary: string;
  keyTopics: KeyTopic[];
  /** Pre-publish checklist rows for the Review step. */
  checklist: Array<{ id: string; label: string; done: boolean; warning?: string }>;
}

/* ------------------------------------------------------------------ products, versions, scans */
export interface Product {
  id: string;
  name: string;
  description: string;
  owner: string;
  ownerEmail: string;
  /** Free text up to 100 chars (a plain string column); `prod | preprod | dev | test` are only suggestions. */
  env: string;
  cloud: Cloud;
  /** Latest version label (draft or published). */
  version: string;
  risk: number;
  tier: Tier;
  /**
   * ISO date of the last PUBLISHED version, or null when none is published. The pipeline status derives from this only:
   * a scan creates a draft and never moves it (backend `_last_published`).
   */
  lastPublishedAt: string | null;
  /** Version string of the last published version (null when none). */
  lastPublishedVersion: string | null;
  /** A draft is open (blocks new Major/Minor versions and scans: `draft_exists`). */
  draftExists: boolean;
  /** `monthly | quarterly | annual` (DB CHECK ck_products_scan_frequency; 1 / 3 / 12 calendar months). */
  scanFrequency: ScanFrequency;
  scanStatus: ScanStatus;
  subscriptionIds: string[];
  openFindings: number;
  /** Findings by severity of the latest version (registry distribution bars). */
  severity: Record<Severity, number>;
}

export interface ProductVersion {
  id: string;
  productId: string;
  version: string;
  status: VersionStatus;
  risk: number;
  tier: Tier;
  findingsCount: number;
  date: string;
  author: string;
  note: string;
}

export interface DiffFinding {
  id: string;
  title: string;
  severity: Severity;
}

export interface VersionDiff {
  productId: string;
  from: string;
  to: string;
  added: DiffFinding[];
  removed: DiffFinding[];
  changed: Array<DiffFinding & { change: string }>;
  riskBefore: number;
  riskAfter: number;
  /** AI-drafted narrative (Hebrew). */
  narrative: string;
}

export interface WizSubscription {
  id: string;
  name: string;
  cloud: Cloud;
  providerId: string;
  env: Env;
  productId: string | null;
}

export interface PipelineRow {
  productId: string;
  name: string;
  owner: string;
  /** Free text, like `Product.env`. */
  env: string;
  status: ScanStatus;
  /** ISO date of the last published version (null = none). */
  lastPublishedAt: string | null;
  /** Positive = days overdue, negative = days until due, null = no published version. */
  daysOverdue: number | null;
  nextDue: string | null;
  frequency: ScanFrequency;
  risk: number;
  tier: Tier;
  /** Risk of the last versions (oldest first), for sparklines. */
  trend: number[];
}

export interface ScanQueryResult {
  type: WizQueryTypeId;
  status: 'ok' | 'failed' | 'skipped';
  count: number;
  error?: string;
}

export interface ScanResult {
  id: string;
  productId: string;
  startedAt: string;
  finishedAt: string | null;
  /** `partial` = finished, but some query types failed or rules could not be loaded. */
  status: 'running' | 'done' | 'partial' | 'failed';
  fetched: number;
  imported: number;
  excludedByRules: number;
  skippedRules: Array<{ ruleId: string; reason: string }>;
  rulesLoadFailed: boolean;
  queryTypes: ScanQueryResult[];
  draftVersion: string | null;
  triggeredBy: string;
}

/* ------------------------------------------------------------------ governance */
export const EXCEPTION_KINDS = ['exclude', 'acknowledge', 'temporary'] as const;
export type ExceptionKind = (typeof EXCEPTION_KINDS)[number];

/**
 * One row of `GET /api/exceptions` (products.py `list_exceptions`): the active exceptions of each product's latest PUBLISHED version.
 * `kind` is exclude | acknowledge; `temporary` is an independent flag (source temp_excepted). No author, no report version and no
 * exception date: the only date is the day the version was published (decision 3b).
 */
export interface ExceptionRecord {
  id: string;
  kind: Exclude<ExceptionKind, 'temporary'>;
  temporary: boolean;
  findingId: string;
  title: string;
  severity: Severity;
  category: Category;
  productId: string;
  reason: string;
  /** `publishedAt`: publish day (YYYY-MM-DD) of the version the exception was read from. */
  publishedAt: string;
}

export const RULE_TYPES = ['title', 'category', 'title+path', 'title+resource', 'title+namespace'] as const;
export type RuleType = (typeof RULE_TYPES)[number];
export const RULE_OPERATORS = ['startsWith', 'contains', 'regex'] as const;
export type RuleOperator = (typeof RULE_OPERATORS)[number];
/** Second values in one pair rule (server: exclude_matching.MAX_PAIR_VALUES). */
export const MAX_RULE_VALUES = 20;
/** The whole JSON text of a pair rule (server: MAX_PAIR_PATTERN_LEN; a plain rule stays at 500, so does each single value). */
export const MAX_PAIR_PATTERN_LEN = 4000;

/** The legacy plain path rule (`field = path`): created before `title_path` existed. The backend still matches, edits and deletes it; the UI never creates one. */
export const LEGACY_RULE_TYPE = 'path' as const;
export type StoredRuleType = RuleType | typeof LEGACY_RULE_TYPE;

/** One second value of a pair rule (title + path / resource / namespace): its OWN method and its text. A finding matches the rule when ANY value matches. */
export interface RuleValue {
  operator: RuleOperator;
  value: string;
}

/** Only what `ExcludeRule` stores (models.py): field, operator, pattern, active, created_at. No scope, note, author or hit counter. */
export interface FilterRule {
  id: string;
  type: StoredRuleType;
  operator: RuleOperator;
  /** Title / category pattern (the path pattern for a legacy `path` rule). */
  pattern: string;
  path?: string;
  resource?: string;
  namespace?: string;
  /**
   * Pair rules only, and only when the rule is NOT the legacy single value on the rule's own method: every second value with its own method.
   * Absent = `[{ operator: rule.operator, value: path | resource | namespace }]` (use `secondValuesOf`). `path | resource | namespace` then holds the first value's text.
   */
  seconds?: RuleValue[];
  active: boolean;
  createdAt: string;
}

/**
 * One Product Memory entry as the API stores it (see `src/lib/memoryKinds.ts` for the source -> kind mapping).
 * `id` is a client-side key only (the API addresses an entry by subscription + title). There is NO status, last-seen,
 * created-by, created-at or loose-match here: none of them is stored (decision 3b).
 */
export interface MemoryEntry {
  id: string;
  productId: string;
  subscription: string;
  /** Stored title: lower-cased and stripped (`title.lower().strip()` on the server). */
  title: string;
  /** BL-24 stable rule key `<queryType>|<rule id>`; null for legacy rows and finding types without a stable id. */
  ruleKey: string | null;
  source: MemorySource;
  /** <= 1000 chars; may be empty. */
  reason: string;
}

/* ------------------------------------------------------------------ admin + library */
/** `GET /api/users` returns exactly id, email, role, created_at (no name, last sign-in, status or account kind). */
export interface UserRecord {
  id: string;
  email: string;
  role: Role;
  createdAt: string;
}

/**
 * `GET /api/admin/templates` returns id, name, category, severity, title, description, impact, recommendations (one per
 * line), active, created_at. No priority, owner, technical details, policies or created-by (decision 3b).
 */
export interface OrgTemplate {
  id: string;
  name: string;
  category: Category;
  severity: Severity;
  /** The finding title the template fills in. */
  title: string;
  description: string;
  impact: string;
  recommendations: string;
  active: boolean;
  createdAt: string;
}

/**
 * One audit-log entry shaped like `event_to_dict` (property names kept camel-case for the screens; the API names are in
 * the comments). The vocabulary is `src/lib/auditVocabulary.ts`. The API returns NO role and NO outcome.
 */
export interface AuditEvent {
  id: string;
  /** `timestamp`: UTC instant. */
  at: string;
  /** An e-mail, or `system` / `app-token` / `anonymous`. */
  actor: string;
  action: AuditAction;
  /** `entity_type` / `entity_id` (id is null for system.restore; a finding TITLE for finding.* and exception.*). */
  entity: { type: AuditEntityType; id: string | null };
  /** `source_ip`: null for system events. */
  ip: string | null;
  /** `user_agent`: inert text, null for system events. */
  userAgent: string | null;
  /** `product_id`. */
  productId: string | null;
  /** Parsed JSON, plain text, or null. */
  details: AuditDetails;
}

export interface BackupRecord {
  id: string;
  filename: string;
  createdAt: string;
  sizeBytes: number;
  kind: 'manual' | 'pre-restore' | 'pre-upgrade';
  createdBy: string;
  /** The -wal / -shm companions were copied too. */
  includesWal: boolean;
  verified: boolean;
}

export type LibraryKind = 'state' | 'pdf' | 'zip' | 'html' | 'csv' | 'xlsx' | 'json';

/**
 * Only what `GET /api/list-states` (id, filename, client, reportDate, size, corrupted) and `GET /api/list-outputs`
 * (filename, size, type) return. No product / version / owner / created date / age countdown / custom name (decision 3b).
 */
export interface LibraryFile {
  id: string;
  /** `filename`. */
  name: string;
  kind: LibraryKind;
  origin: 'saved-state' | 'generated';
  sizeBytes: number;
  /** Saved states only: `meta.client` and `meta.reportDate` of the file. */
  client?: string;
  reportDate?: string;
  /** Saved states only: the file could not be parsed (`corrupted`). */
  corrupted?: boolean;
}

/* ------------------------------------------------------------------ Wiz */
/** The registry types live in `lib/wiz/types.ts` (the pure Wiz library may not import `mocks/`); re-exported so existing imports keep working. */
export { WIZ_QUERY_TYPE_IDS, type WizQueryTypeId, type WizQueryType } from '../lib/wiz/types';

/* ------------------------------------------------------------------ shell */
export interface NotificationItem {
  id: string;
  /** Only overdue scans are derivable from the API (`/api/pipeline`, BL-27); every other bell kind was dropped (decision 3b). */
  kind: 'scan-overdue';
  tone: 'danger' | 'warning' | 'info' | 'success';
  title: L10n;
  body: L10n;
  at: string;
  read: boolean;
  /** Route inside the mock app. */
  href: string;
}

export interface ActivityItem {
  id: string;
  at: string;
  actor: string;
  kind: 'import' | 'publish' | 'scan' | 'exception' | 'export' | 'edit';
  text: L10n;
  href: string;
}

export interface ShortcutItem {
  id: string;
  scope: 'global' | 'findings' | 'dialogs';
  keys: string[];
  label: L10n;
}

export interface PaletteEntry {
  id: string;
  group: 'pages' | 'actions' | 'products' | 'findings';
  label: L10n;
  /** Route inside the mock app; absent for pure actions (the shortcuts help opens a dialog). */
  to?: string;
  /** Rendered as a code pill (a finding id, a product name). */
  code?: string;
  keywords: string[];
  shortcut?: string[];
}

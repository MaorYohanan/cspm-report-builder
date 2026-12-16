/**
 * LIVE domain types: what the screens get from `src/data/*` hooks in both data modes. Where the type matches a mock type
 * (src/mocks/types.ts) it is that type; where the API has no data for a mock field the field is LEFT OUT here (or optional and
 * filled by the mock implementation only), never invented. `GAPS` in `src/data/README.md` lists every difference.
 */
import type { ScanStatus, Tier } from '../kit/data';
import type { AuditDetails } from '../lib/auditVocabulary';
import type { ScanFrequency } from '../lib/productRules';
import type { VersionStatus } from '../lib/versioning';
import type { Severity } from '../lib/syntheticFindings';
import type { MemorySource } from '../lib/memoryKinds';
import type { Category, LibraryKind, RuleOperator, RuleValue, StoredRuleType } from '../mocks/types';
import type { WizNode, WizQueryTypeId, WizResolvedSubscription } from '../lib/wiz/types';
import type { ApiError } from './errors';

/* ------------------------------------------------------------------ session */
export type SessionRole = 'admin' | 'editor' | 'viewer';
/**
 * `loading`: /api/me not answered yet. `anonymous`: OAuth on and no session (a full-page navigation to /auth/login is under way).
 * `open`: OAuth off (local dev, APP_TOKEN only): no roles exist, every gate is a no-op, Sign out is hidden.
 * `signedIn`: OAuth on with a session.
 */
export type SessionStatus = 'loading' | 'anonymous' | 'open' | 'signedIn' | 'error';

export interface Session {
  status: SessionStatus;
  oauthEnabled: boolean;
  email: string | null;
  /** With OAuth off every route is open, which the UI treats as admin. `null` while loading / anonymous. */
  role: SessionRole | null;
  /** Signed in only, when the server says (`has_password`): the user has a local password. false = Google-only (no current password is asked to set one). */
  hasPassword?: boolean;
}

/* ------------------------------------------------------------------ capabilities (/api/health) */
export interface Capabilities {
  aiEnabled: boolean;
  wizEnabled: boolean;
  aiModels: string[];
  aiDefaultModel: string | null;
  /** Days the server keeps output files before the startup cleanup deletes them; 0 = never cleaned; null = the server does not say. */
  outputRetentionDays: number | null;
}

/* ------------------------------------------------------------------ products */
/** The editable part of a product (the product form). `env` is free text (max 100). */
export interface ProductInput {
  name: string;
  owner: string;
  ownerEmail: string;
  env: string;
  scanFrequency: ScanFrequency;
  subscriptionIds: string[];
}

/**
 * One product as the registry, the overview and the shell see it (joined from /api/products and /api/pipeline).
 * NOT in the API (so absent in live mode, optional here): cloud, description, open-findings count, severity mix, risk trend.
 * `ownerEmail` is only in the product detail (GET /api/products/<id>): the registry fetches it when the edit form opens.
 */
export interface ProductSummary {
  id: string;
  name: string;
  owner: string;
  /** Free text. */
  env: string;
  /** Latest version of any status (a draft counts); null = no snapshot yet. */
  latestVersion: string | null;
  /** `null` when there is no version. */
  latestStatus: VersionStatus | null;
  /** Risk of the LATEST version (draft included), 0 when there is none. */
  risk: number;
  tier: Tier;
  /** `saved_at` instant of the latest version. */
  lastChecked: string | null;
  /** Day (YYYY-MM-DD, app time zone) of the last PUBLISHED version: the only thing the pipeline status derives from. */
  lastPublishedAt: string | null;
  lastPublishedVersion: string | null;
  /** A draft is open (in ANY environment): blocks new Major/Minor versions and scans of THAT environment (`draft_exists`). */
  draftExists: boolean;
  /** Live: the named environments the product has versions in, and the environments ('' = none) with an open draft. */
  environments?: string[];
  draftEnvironments?: string[];
  scanFrequency: ScanFrequency;
  scanStatus: ScanStatus;
  /** Day (YYYY-MM-DD) the next published version is due; null when none is published. */
  nextDue: string | null;
  /** Positive = days overdue, negative = days until due, null = never published. */
  daysOverdue: number | null;
  subscriptionIds: string[];
  ownerEmail?: string;
  /** Mock mode only: the screens must render without them. */
  cloud?: string;
  openFindings?: number;
  severity?: Record<Severity, number>;
  trend?: number[];
}

/** GET /api/products/<id>: what the product settings and the edit form need on top of the summary. */
export interface ProductDetail extends ProductInput {
  id: string;
  createdAt: string | null;
  latestVersion: string | null;
  latestRisk: number | null;
}

/* ------------------------------------------------------------------ versions */
/**
 * One row of the version list. NOT in the API: findings count and author (a version list row carries neither), so they are absent.
 * `date` of the mock `ProductVersion` is `savedAt` / `publishedAt` here (instants, not days).
 */
export interface VersionRecord {
  productId: string;
  /** The version KEY (`lib/versioning.ts`): the number when `environment` is '', else `<environment>@<number>`. Opaque identity; display `number`. */
  version: string;
  /** 'prod' | 'preprod' | 'dev' | 'test', or '' (none). Versions are numbered per (product, environment). */
  environment: string;
  /** The plain number (`1.0`) to show. */
  number: string;
  status: VersionStatus;
  risk: number;
  tier: Tier;
  savedAt: string | null;
  publishedAt: string | null;
  note: string;
  /** What was requested when it was saved (`draft` for in-place draft saves). */
  type: 'major' | 'minor' | 'draft';
  reportVersion: string;
}

/* ------------------------------------------------------------------ pipeline + scans */
export interface PipelineViewRowLive {
  productId: string;
  name: string;
  owner: string;
  env: string;
  status: ScanStatus;
  lastPublishedAt: string | null;
  lastPublishedVersion: string | null;
  daysOverdue: number | null;
  nextDue: string | null;
  frequency: ScanFrequency;
  /** The product's own subscriptions: the only ones a scan may be started on (the scan dialog offers exactly these). */
  subscriptionIds: string[];
  /** Risk of the last PUBLISHED version (0 when none). */
  risk: number;
  tier: Tier;
  /** The API has no per-version history on the pipeline endpoint: always empty in live mode. */
  trend: number[];
}

export type ScanPhase = 'running' | 'done' | 'failed';

export interface ScanProgress {
  phase: ScanPhase;
  done: number;
  total: number;
  findingsCount: number;
  /** Raw server text (a Hebrew sentence or an exception message): developer tooling only. */
  error: string | null;
  excludedByRules: number;
  rulesLoadFailed: boolean;
  /** Ids of exclude rules that were invalid and skipped. */
  skippedRules: string[];
  unmatchedMemory: UnmatchedMemory[];
}

export interface UnmatchedMemory {
  subscription: string;
  title: string;
  source: MemorySource;
  reason: string;
  ruleKey: string | null;
  subscriptions: string[];
  entries: Array<{ subscription: string; title: string }>;
}

/* ------------------------------------------------------------------ exceptions */
export interface ExceptionLive {
  /** `<productId>::<findingId>` (a client key: the API has no exception id). */
  id: string;
  kind: 'exclude' | 'acknowledge';
  temporary: boolean;
  findingId: string;
  title: string;
  /** Raw: the API sends a free string; unknown values are kept. */
  severity: Severity | string;
  category: string;
  productId: string;
  productName: string;
  reason: string;
  /** Publish day (YYYY-MM-DD, app time zone) of the version the exception was read from. */
  publishedAt: string;
}

export interface ExceptionsResult {
  records: ExceptionLive[];
  /** Products with no published version: they have no exceptions to show (the legacy placeholder rows). */
  withoutPublished: Array<{ productId: string; productName: string }>;
}

/* ------------------------------------------------------------------ version detail (compare) */
/** A finding of a stored version reduced to what the legacy comparison reads: `id`, `title`, `severity` (lower-cased raw text). */
export interface FindingRef {
  id: string;
  title: string;
  severity: string;
}

/** GET .../versions/<ver> reduced for the comparison: the full snapshot stays with the report workspace. */
export interface VersionDetailLive {
  productId: string;
  version: string;
  status: VersionStatus;
  risk: number;
  findings: FindingRef[];
}

/* ------------------------------------------------------------------ memory */
export interface MemoryEntryLive {
  /** The server key `subscription::title` (lower-cased). */
  id: string;
  productId: string;
  subscription: string;
  title: string;
  ruleKey: string | null;
  source: MemorySource;
  reason: string;
}

/* ------------------------------------------------------------------ audit log */
/** `action` / `entity.type` are raw strings: an action this client does not know is shown as its raw key (legacy behaviour). */
export interface AuditEventLive {
  id: string;
  /** UTC instant. */
  at: string;
  actor: string;
  action: string;
  entity: { type: string; id: string | null };
  ip: string | null;
  userAgent: string | null;
  productId: string | null;
  details: AuditDetails;
}

export interface AuditPage {
  items: AuditEventLive[];
  page: number;
  pageSize: number;
  total: number;
  pageCount: number;
}

/* ------------------------------------------------------------------ templates */
export interface TemplateLive {
  id: number;
  name: string;
  category: string;
  severity: string;
  title: string;
  description: string;
  impact: string;
  /** Plain text, one recommendation per line. */
  recommendations: string;
}

/* ------------------------------------------------------------------ filter rules (Wiz import exclude rules) */
/**
 * One exclude rule. Same shape as the mock `FilterRule`. Pair rules (`title+path` | `title+resource` | `title+namespace`) are split here:
 * `pattern` = the TITLE part, and `path` / `resource` / `namespace` the second part (the API stores both as ONE JSON text).
 * `createdAt` is a DAY (YYYY-MM-DD, app time zone). `id` is the numeric API id as a string.
 * NOT in the API: scope, note, author, hit counter (decision 3b).
 */
export interface FilterRuleLive {
  id: string;
  type: StoredRuleType;
  operator: RuleOperator;
  pattern: string;
  path?: string;
  resource?: string;
  namespace?: string;
  /** See `FilterRule.seconds`: set only for a multi-value rule or one whose value uses another method than the rule. */
  seconds?: RuleValue[];
  active: boolean;
  createdAt: string;
  /** Live only: a pair rule whose stored JSON is not `{title, <second>}`. The server skips such a rule at scan time (it is counted in `skipped_rules`). */
  malformed?: boolean;
}

/** What the rule drawer submits (same fields as the screen's `RuleDraft`): `seconds` is only used by the pair types (>= 1 value, each with its own method). */
export interface FilterRuleInput {
  type: StoredRuleType;
  operator: RuleOperator;
  pattern: string;
  seconds: RuleValue[];
  active: boolean;
}

/* ------------------------------------------------------------------ users */
/** `GET /api/users` returns id, email, role, created_at and nothing else. `id` is the numeric API id as a string; `createdAt` an instant (UTC). */
export interface UserLive {
  id: string;
  email: string;
  role: SessionRole;
  createdAt: string;
  /** Local password state (`has_password` / `must_change_password` / `locked`). Left out when the server does not send it (an older server): no badge is claimed. */
  hasPassword?: boolean;
  mustChangePassword?: boolean;
  locked?: boolean;
}

/* ------------------------------------------------------------------ organisation templates (admin) */
/** Same shape as the mock `OrgTemplate`. `id` is the numeric API id as a string; `createdAt` a DAY (YYYY-MM-DD, app time zone). Plain-text fields. */
export interface OrgTemplateLive {
  id: string;
  name: string;
  category: Category;
  severity: Severity;
  title: string;
  description: string;
  impact: string;
  /** One recommendation per line. */
  recommendations: string;
  active: boolean;
  createdAt: string;
}

/** The editable part of an organisation template (the template drawer): what create / update send. */
export interface OrgTemplateInput {
  name: string;
  category: Category;
  severity: Severity;
  title: string;
  description: string;
  impact: string;
  recommendations: string;
  active: boolean;
}

/* ------------------------------------------------------------------ memory of all products (governance) */
export interface MemoryProductRef {
  id: string;
  name: string;
}

/** A product whose memory could not be read: the rest of the list is still shown. */
export interface MemoryProductFailure {
  productId: string;
  productName: string;
  error: ApiError;
}

export interface MemoryAllResult {
  /** Every product the list endpoint returned (also those with no entries or whose memory failed). */
  products: MemoryProductRef[];
  /** Entries of the products that loaded, grouped by product in list order. */
  entries: MemoryEntryLive[];
  failures: MemoryProductFailure[];
}

/* ------------------------------------------------------------------ library */
/**
 * A saved state or a generated output. Same shape as the mock `LibraryFile`, with ONE extension: `kind` may be `other` (an output with an
 * extension the screen has no label for). Only what `list-states` / `list-outputs` return: no date, owner, product or version.
 * `id`: the state id (12 hex) for a saved state, the FILE NAME for an output (that is what the delete / download routes take).
 */
export interface LibraryFileLive {
  id: string;
  name: string;
  kind: LibraryKind | 'other';
  origin: 'saved-state' | 'generated';
  sizeBytes: number;
  /** Saved states only (empty strings in the API when the file has no meta; then they are left out here). */
  client?: string;
  reportDate?: string;
  /** Saved states only: the file could not be parsed. */
  corrupted?: boolean;
}

export interface LibraryListing {
  states: LibraryFileLive[];
  outputs: LibraryFileLive[];
  /** Outputs on the server (the list may be shorter only if the page cap was hit). */
  outputsTotal: number;
}

/** The last `system.backup` audit event (the only way to know when a backup was taken). */
export interface LastBackup {
  at: string;
  actor: string;
  /** The file name the server gave (the audit entity id). */
  filename: string | null;
}

/* ------------------------------------------------------------------ duplicate findings (report workspace) */
/** One suspected duplicate pair. `a` / `b` are the stored findings (the legacy dialog's `findingA` / `findingB`); ids are "" for a finding without one. */
export interface DuplicatePair {
  a: Record<string, unknown>;
  b: Record<string, unknown>;
  idA: string;
  idB: string;
  /** 0..1 (clamped); 0 when the server sent none. */
  similarity: number;
}

/**
 * The outcome of one detect-duplicates call. `confirm`: a category holds more than 150 findings, the analysis is limited to the first 150 of each
 * (counts here; the server sentence is dropped); call again with `confirmed`. `result`: `reason` names the two "nothing to analyse" answers of the server
 * (no version saved / fewer than 2 findings), `warnings` keeps every other server sentence as is (partial failures, limits applied).
 */
export type DuplicateDetection =
  | { kind: 'confirm'; categoriesOverLimit: Array<{ category: string; count: number }> }
  | { kind: 'result'; pairs: DuplicatePair[]; warnings: string[]; reason: 'noSnapshot' | 'tooFewFindings' | null };

/* ------------------------------------------------------------------ Wiz import (Phase 6) */
/**
 * What `GET /api/wizi/status` means: `connected` (credentials set and Wiz answered), `not-configured` (no credentials: `{enabled: false}` without `error`) or
 * `unreachable` (`{enabled: false, error}`). `totalIssues` is Wiz's own count, only when connected. A 429 of the app limiter is an ApiError, not a status.
 */
export type WizConnectionKind = 'connected' | 'not-configured' | 'unreachable';
export interface WizStatus {
  kind: WizConnectionKind;
  totalIssues: number | null;
}

/** A Wiz cloud account (what the app calls a subscription). `externalId` is the cloud provider's own id (a GUID / account number). */
export interface WizAccount {
  id: string;
  name: string;
  cloudProvider: string;
  externalId: string;
}

/** The subscription field as the server needs it: the typed text, plus the picked account's ids while the text still equals the picked name. */
export interface WizScopeInput {
  subscription: string;
  pick?: Pick<WizAccount, 'id' | 'externalId' | 'name'> | null;
}

export interface WizIssuesInput {
  queryType: WizQueryTypeId;
  severity?: readonly string[];
  /** The Wiz `status` values; for configurationFindings these are the `result` values (the route renames them). */
  status?: readonly string[];
  /** `null` / blank = every subscription. */
  scope?: WizScopeInput | null;
}
export interface WizIssuesResult {
  queryType: WizQueryTypeId;
  nodes: WizNode[];
  totalCount: number;
  /** Always false in practice: the route fetches every page unless a cursor is sent (plan A7). */
  hasNextPage: boolean;
  /** The subscription text matched no cloud account: the results are NOT narrowed. */
  unresolvedScope: boolean;
}

export interface WizBulkSingleInput {
  queryType: WizQueryTypeId;
  scope: WizScopeInput;
}
export interface WizBulkSingleResult {
  queryType: WizQueryTypeId;
  nodes: WizNode[];
  totalCount: number;
  resolved: WizResolvedSubscription;
  /** The server found no cloud account for the text (empty `ids` and `externalIds`): the stage ran unscoped. */
  unresolvedScope: boolean;
}

export interface WizFindByIdInput {
  id: string;
  scope?: WizScopeInput | null;
  page?: number;
  pageSize?: number;
}
export type WizFindByIdResult =
  | { kind: 'found'; queryType: WizQueryTypeId; nodes: WizNode[]; total: number; page: number; pageSize: number; hasMore: boolean }
  | { kind: 'not-found' };

export interface WizIgnoreInput {
  issueId: string;
  queryType: WizQueryTypeId;
  reason?: string;
}
export type WizIgnoreResult = { kind: 'ignored'; issueId: string } | { kind: 'not-supported' };

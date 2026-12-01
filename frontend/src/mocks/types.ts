import type { Env, ScanStatus } from '../kit/data/badges';
import type { Tier } from '../kit/data/badgeClasses';
import type { Severity } from '../lib/syntheticFindings';
import type { L10n } from './l10n';

export type { Env, ScanStatus, Tier, Severity };

/* ------------------------------------------------------------------ enums (each has a runtime list for validation tests) */
export const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'] as const satisfies readonly Severity[];
export const CATEGORIES = ['CSPM', 'EAPM', 'VULN', 'SECR', 'HSPM', 'KSPM', 'DSPM', 'EOLM'] as const;
export type Category = (typeof CATEGORIES)[number];
/** A finding is `normal` (scores) or dismissed in one of three ways (score 0): temporary / acknowledged / excluded. */
export const FINDING_STATES = ['normal', 'temporary', 'acknowledged', 'excluded'] as const;
export type FindingState = (typeof FINDING_STATES)[number];
export const PRIORITIES = ['P1', 'P2', 'P3', 'P4'] as const;
export type Priority = (typeof PRIORITIES)[number];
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
  env: Env;
  cloud: Cloud;
  /** Latest version label (draft or published). */
  version: string;
  risk: number;
  tier: Tier;
  /** ISO date, or null when never scanned. */
  lastScan: string | null;
  /** Scan frequency in days. */
  scanFrequencyDays: number;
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
  status: 'draft' | 'published';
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
  env: Env;
  status: ScanStatus;
  lastScan: string | null;
  /** Positive = days overdue, negative = days until due, null = no scans. */
  daysOverdue: number | null;
  nextDue: string | null;
  frequencyDays: number;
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

export interface ExceptionRecord {
  id: string;
  kind: ExceptionKind;
  findingId: string;
  title: string;
  severity: Severity;
  productId: string;
  reason: string;
  by: string;
  date: string;
  /** Temporary exceptions: the report version they apply to. */
  reportVersion?: string;
}

export const RULE_TYPES = ['title', 'category', 'title+path', 'title+resource', 'title+namespace'] as const;
export type RuleType = (typeof RULE_TYPES)[number];
export const RULE_OPERATORS = ['startsWith', 'contains', 'regex'] as const;
export type RuleOperator = (typeof RULE_OPERATORS)[number];

export interface FilterRule {
  id: string;
  type: RuleType;
  operator: RuleOperator;
  /** Title / category pattern. */
  pattern: string;
  path?: string;
  resource?: string;
  namespace?: string;
  active: boolean;
  /** Product id, or null for a global rule. */
  scope: string | null;
  note: string;
  /** How many findings it excluded in the latest scan. */
  hits: number;
  createdBy: string;
  createdAt: string;
}

export const MEMORY_STATUSES = ['active', 'stale', 'tempConsumed'] as const;
export type MemoryStatus = (typeof MEMORY_STATUSES)[number];

export interface MemoryEntry {
  id: string;
  productId: string;
  subscription: string;
  /** Normalised key the matcher compares (title, optionally with resource). */
  ruleKey: string;
  source: 'delete' | 'exception' | 'temp_excepted' | 'manual';
  reason: string;
  status: MemoryStatus;
  looseMatch: boolean;
  lastSeen: string | null;
  createdAt: string;
  createdBy: string;
}

/* ------------------------------------------------------------------ admin + library */
export interface UserRecord {
  id: string;
  name: string;
  email: string;
  role: Role;
  active: boolean;
  auth: 'google' | 'local';
  lastLogin: string | null;
}

export interface OrgTemplate {
  id: string;
  name: string;
  category: Category;
  severity: Severity;
  active: boolean;
  titlePattern: string;
  body: string;
  updatedAt: string;
  updatedBy: string;
}

export interface AuditEvent {
  id: string;
  at: string;
  actor: string;
  role: Role;
  /** `entity.verb` such as finding.delete, product.publish, user.role_change. */
  action: string;
  entity: { type: string; id: string };
  ip: string;
  details: string;
  productId?: string;
  outcome: 'success' | 'denied' | 'error';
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

export interface LibraryFile {
  id: string;
  name: string;
  kind: LibraryKind;
  origin: 'saved-state' | 'generated';
  productId: string | null;
  version: string | null;
  sizeBytes: number;
  createdAt: string;
  owner: string;
  /** Generated outputs are deleted after 30 days; saved states never expire (null). */
  retentionDaysLeft: number | null;
}

/* ------------------------------------------------------------------ Wiz */
export const WIZ_QUERY_TYPE_IDS = [
  'issues',
  'configurationFindings',
  'vulnerabilityFindings',
  'hostConfigurationRuleAssessments',
  'dataFindingsV2',
  'secretInstances',
  'excessiveAccessFindings',
  'networkExposures',
  'inventoryFindings',
  'endOfLifeFindings',
  'softwareSupplyChainFindings',
  'malwareFindings',
] as const;
export type WizQueryTypeId = (typeof WIZ_QUERY_TYPE_IDS)[number];

export interface WizQueryType {
  id: WizQueryTypeId;
  label: L10n;
  /** Category prefix findings of this type get (EAPM for excessiveAccessFindings ...). */
  category: Category;
  /** Capability flags: one registry drives every selector (manual, bulk, pipeline, by-id, ignore-in-Wiz, path filter). */
  availableInManual: boolean;
  availableInBulk: boolean;
  pipeline: boolean;
  findById: boolean;
  ignoreInWiz: boolean;
  supportsPath: boolean;
}

/* ------------------------------------------------------------------ shell */
export interface NotificationItem {
  id: string;
  kind: 'scan-overdue' | 'scan-done' | 'import-done' | 'export-ready' | 'exception-expiring' | 'backup';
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
  /** Key caps in display order, e.g. ['Ctrl', 'K']. */
  keys: string[];
  label: L10n;
}

export interface PaletteEntry {
  id: string;
  group: 'pages' | 'products' | 'findings' | 'actions';
  label: L10n;
  /** Mock route to navigate to (actions without a route open dialogs). */
  to?: string;
  /** Finding / product code shown as an LTR mono pill. */
  code?: string;
  keywords: string[];
  shortcut?: string[];
}

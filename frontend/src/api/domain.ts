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
}

/* ------------------------------------------------------------------ capabilities (/api/health) */
export interface Capabilities {
  aiEnabled: boolean;
  wizEnabled: boolean;
  aiModels: string[];
  aiDefaultModel: string | null;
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
  /** A draft is open: blocks new Major/Minor versions and scans (`draft_exists`). */
  draftExists: boolean;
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
  version: string;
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

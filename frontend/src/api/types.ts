/**
 * RAW response / request types of the Flask API, one per endpoint, verified against the route code (file:line in each
 * comment) and against the recorded responses in `__fixtures__/` (scripts/record-api-fixtures.py).
 *
 * Rules: names are the API's own (camelCase in products/pipeline, snake_case in /api/me, scan status and the audit log);
 * `null` is spelled out; nothing here is shared with the mock domain types (src/mocks/types.ts): the adapters in
 * `./adapters` are the only place the two meet.
 */

import type { WizNode, WizQueryTypeId } from '../lib/wiz/types';

export type ApiRole = 'admin' | 'editor' | 'viewer';
export type ApiScanFrequency = 'monthly' | 'quarterly' | 'annual';

/* ------------------------------------------------------------------ session + health */
/**
 * GET /api/me (auth.py me()). Open path (no 401 gate in `enforce_auth`). `oauth_enabled` keeps its old name but means "sign-in is on"
 * (local password and/or Google).
 *  Sign-in off (tests only): 200 `{oauth_enabled:false, authenticated:true}` (no email, no role: every gate is a no-op).
 *  Signed in: 200 `{oauth_enabled:true, authenticated:true, email, role, auth:{password, google}, has_password}`.
 *  No session: 401 `{oauth_enabled:true, authenticated:false, auth:{...}}`.
 * `auth` and `has_password` are absent on an older server (and in the older recorded fixtures).
 */
export interface MeResponse {
  oauth_enabled: boolean;
  authenticated: boolean;
  email?: string;
  role?: ApiRole;
  /** The sign-in methods the server offers (password is always on when sign-in is on). */
  auth?: { password: boolean; google: boolean };
  /** The signed-in user has a local password (false = a Google-only account: changing the password needs no current one). */
  has_password?: boolean;
}

/** GET /api/health (app.py:435). `ai_models` / `ai_default_model` only when `ai_enabled`. */
export interface HealthResponse {
  status: 'ok';
  ai_enabled: boolean;
  wizi_enabled: boolean;
  /** BL-66: the CLEANUP_DAYS the server really applies to output files at startup; 0 = cleanup disabled (files are kept). Absent on an older server. */
  output_retention_days?: number;
  ai_models?: string[];
  ai_default_model?: string;
}

/* ------------------------------------------------------------------ products */
/** One row of GET /api/products (products.py:307). Partial: no email, subscriptions or frequency (see the detail / pipeline). */
export interface ProductListItemRaw {
  id: string;
  name: string;
  owner: string;
  env: string;
  /** Latest version string of ANY status (draft included); null when no snapshot exists. */
  latestVersion: string | null;
  /** 0 when there is no version. Risk of the latest version (a draft's risk counts). */
  latestRiskScore: number;
  /** `saved_at` of the latest snapshot (UTC, `YYYY-MM-DDTHH:MM:SSZ`). */
  lastChecked: string | null;
  /** The named environments the product has versions in (sorted). Absent in answers recorded before the column. */
  environments?: string[];
  /** The environments that hold an OPEN draft ('' = the no-environment line). Absent in answers recorded before the column. */
  draftEnvironments?: string[];
}

/** GET /api/products/<id> and the body of POST (201) / PUT (200) (products.py `_product_to_dict`:362). */
export interface ProductRaw {
  id: string;
  name: string;
  owner: string;
  ownerEmail: string;
  env: string;
  subscriptionIds: string[];
  scanFrequency: ApiScanFrequency;
  createdAt: string | null;
  latestVersion: string | null;
  latestRiskScore: number | null;
}

/**
 * Body of POST /api/products (editor) and PUT /api/products/<id> (editor, any subset). `_validate_product_fields`
 * (products.py:133): name <= 100 (the id slug is derived from it), owner <= 100 (may be empty), ownerEmail must contain "@"
 * (<= 254), env <= 100, subscriptionIds 1..50 items of <= 100 chars, scanFrequency monthly | quarterly | annual
 * (default quarterly on create). POST requires name, owner, ownerEmail, env, subscriptionIds to be PRESENT.
 */
export interface ProductInputRaw {
  name: string;
  owner: string;
  ownerEmail: string;
  env: string;
  subscriptionIds: string[];
  scanFrequency?: ApiScanFrequency;
}

/** DELETE /api/products/<id> (admin) -> 200 `{deleted:true, id}`. Writes a `product.delete` audit event. */
export interface DeleteProductResponse {
  deleted: true;
  id: string;
}

/* ------------------------------------------------------------------ versions */
export type ApiVersionStatus = 'draft' | 'published';
export type ApiVersionType = 'major' | 'minor' | 'draft';

/**
 * A version summary: rows of GET .../versions (newest `saved_at` first), and the body of POST (201), publish (200) and
 * DELETE (200) (products.py `_version_summary`:252). `riskScore` is an int; `versionType` is what was REQUESTED at save
 * time ("draft" for the update-in-place saves, so a published 1.1 can say `draft`: see the recorded fixture).
 */
export interface VersionSummaryRaw {
  version: string;
  /** 'prod' | 'preprod' | 'dev' | 'test', or '' (none). Versions are numbered per (product, environment). Absent in answers recorded before the column. */
  environment?: string;
  reportVersion: string;
  versionNotes: string | null;
  versionType: ApiVersionType;
  status: ApiVersionStatus;
  savedAt: string | null;
  publishedAt: string | null;
  riskScore: number;
}

/**
 * GET .../versions/<ver> (products.py `_snapshot_to_dict`:232): the stored report snapshot (`meta`, `formDraft`, ... as the
 * legacy app saved it) with `findings` re-attached, plus the summary fields. Scan bookkeeping (`_scan_*`,
 * `_unmatched_memory`) is stripped. The snapshot content itself is the legacy WorkFinding model (technical: string[],
 * recs: string[], exception {active, reason, kind?, source?}, priority = Hebrew tier text): typed as unknown on purpose; the
 * report-workspace phase owns that model.
 */
export interface VersionDetailRaw extends VersionSummaryRaw {
  findings: Array<Record<string, unknown>>;
  meta?: ReportMetaRaw;
  /** The in-progress finding form the legacy app saved with the snapshot (`buildSnapshot`, findings.js); absent in snapshots written by scans. */
  formDraft?: FormDraftRaw | null;
  [snapshotKey: string]: unknown;
}

/**
 * `snapshot.meta` as the legacy `buildSnapshot()` writes it (every value is the raw form value: a STRING, even for `env`, which is the checked
 * stages joined by ",", and `subscriptionIds`, the text of the field). Every key is optional: scans and old saved states write fewer.
 * `reportDate` is DD/MM/YYYY text. `coverImage` is a data URL, or null when the default cover is used.
 */
export interface ReportMetaRaw {
  client?: string;
  subscriptionIds?: string;
  cloud?: string;
  env?: string;
  range?: string;
  consultant?: string;
  reportDate?: string;
  reportRisk?: string;
  execSummary?: string;
  keyTopics?: string;
  teamName?: string;
  orgName?: string;
  footerText?: string;
  coverNote?: string;
  coverImage?: string | null;
  reportVersion?: string;
  reportLang?: string;
  [key: string]: unknown;
}

/** `snapshot.formDraft` (findings.js `buildSnapshot`): the finding form as it was when the snapshot was built. `editingIndex` is null for a new finding. */
export interface FormDraftRaw {
  editingIndex?: number | null;
  id?: string;
  title?: string;
  severity?: string;
  category?: string;
  description?: string;
  impact?: string;
  technical?: string;
  policies?: string;
  recs?: string;
  owner?: string;
  prioritySelect?: string;
  priorityCustom?: string;
  evidence?: unknown[];
  [key: string]: unknown;
}

/**
 * POST /api/products/<id>/versions (editor). ALWAYS creates (or, for `type: 'draft'`, overwrites) a DRAFT; publishing is
 * the second call. 409 `draft_exists`-style error (Hebrew sentence, no code) when a draft exists and type is major/minor;
 * 400 when type is draft and no draft exists. `notes` is required (may be ""), truncated at 1000 server-side (UI cap 500).
 */
export interface SaveVersionRequest {
  type: ApiVersionType;
  notes: string;
  snapshot: Record<string, unknown>;
  /** Which environment's numbering the version joins ('' / omitted = none). A draft update must name the draft's own environment. */
  environment?: string;
}

/**
 * POST /api/generate-diff-summary (viewer; ai.py:304). The Hebrew narrative of a version comparison: there is NO language
 * parameter (BL-62), so the text is Hebrew whatever the UI language. 501 when no Gemini key is configured, 400 on bad counts,
 * 502 when the model fails. `model` is optional (an unknown one falls back to the default). Hand-typed from the route code:
 * POST bodies are not recorded in `__fixtures__`.
 */
export interface DiffSummaryRequest {
  added_count: number;
  resolved_count: number;
  changed_count: number;
  risk_delta: number | null;
  baseline_risk_score: number | null;
  target_risk_score: number | null;
  baseline_version: string;
  target_version: string;
  /** At most 5 titles of ADDED findings (the server truncates each to 150 chars). */
  sample_titles: string[];
  model?: string;
}
export interface DiffSummaryResponse {
  summary: string;
  model: string;
}

/* ------------------------------------------------------------------ exceptions */
/**
 * One row of GET /api/exceptions (products.py:741): the ACTIVE exceptions of each product's latest PUBLISHED version.
 * A product with no published version yields a single placeholder row with every field null and NO `temporary` key.
 * `kind` is `exclude | acknowledge` (denormalised `exception_kind`, NULL -> "exclude"); `temporary` is a separate flag.
 * There is no author, no exception date and no report version: only the publish time of the version.
 */
export interface ExceptionRowRaw {
  productId: string;
  productName: string;
  findingTitle: string | null;
  findingId: string | null;
  severity: string | null;
  category: string | null;
  exceptionReason: string | null;
  kind: 'exclude' | 'acknowledge' | null;
  publishedAt: string | null;
  temporary?: boolean;
}

/* ------------------------------------------------------------------ pipeline + scans */
export type ApiPipelineStatus = 'overdue' | 'due_this_month' | 'upcoming' | 'no_scans';

/**
 * One row of GET /api/pipeline (pipeline.py:1349), sorted overdue first then by name. Everything derives from the last
 * PUBLISHED snapshot: a draft scan never changes it. `latestRiskScore` is the PUBLISHED version's risk (null when none).
 */
export interface PipelineRowRaw {
  id: string;
  name: string;
  owner: string;
  env: string;
  scanFrequency: ApiScanFrequency;
  subscriptionIds: string[];
  lastPublishedAt: string | null;
  lastPublishedVersion: string | null;
  latestRiskScore: number | null;
  nextDueAt: string | null;
  status: ApiPipelineStatus;
}

/** POST /api/pipeline/<id>/start-scan (editor) body: a non-empty subset of the product's own subscriptions (<= 200 chars each). */
export interface StartScanRequest {
  subscription_ids: string[];
  /** The environment this scan covers ('' / omitted = none); the draft is numbered inside (product, environment). */
  environment?: string;
}

/** 202 body. Errors: 501 Wiz not configured, 404, 400 (subscriptions), 409 `{error:"draft_exists", message}`. */
export interface StartScanResponse {
  snapshot_id: number;
  version: string;
  environment?: string;
  status: 'fetching';
}

/** An entry of a scan's `unmatched_memory` (memory_matching.py `compute_unmatched`): collapsed per finding. */
export interface UnmatchedMemoryRaw {
  subscription: string;
  title: string;
  source: ApiMemorySource;
  reason?: string;
  ruleKey?: string | null;
  /** Present when one finding was stored once per subscription. */
  subscriptions?: string[];
  entries?: Array<{ subscription: string; title: string }>;
}

/**
 * GET /api/pipeline/<id>/scan-status/<snapshot_id> (pipeline.py:1501). Same shape from the in-memory job and from the DB
 * fallback, except: `unmatched_memory` only when done; the DB fallback has `done: 0` while fetching. 404 `{error:"Job not found"}`.
 */
export interface ScanStatusRaw {
  status: 'fetching' | 'done' | 'error';
  done: number;
  total: number;
  findings_count: number;
  error: string | null;
  excluded_by_rules?: number;
  rules_load_failed?: boolean;
  skipped_rules?: Array<string | number>;
  unmatched_memory?: UnmatchedMemoryRaw[];
}

/* ------------------------------------------------------------------ product memory */
export type ApiMemorySource = 'excepted' | 'deleted' | 'temp_excepted' | 'acknowledged';

/** One value of GET .../memory `entries` (products.py `_memory_to_dict`:822). The map KEY is `subscription::title` (lower-cased). */
export interface MemoryEntryRaw {
  /** Always true (legacy client shape). */
  exception: boolean;
  reason: string;
  source: ApiMemorySource;
  subscription: string;
  title: string;
  /** BL-24 `<queryType>|<rule id>`; null for legacy rows. */
  rule_key: string | null;
}

export interface MemoryResponse {
  version: 1;
  entries: Record<string, MemoryEntryRaw>;
}

/** POST .../memory/entry (editor). 429 when the product already has 2000 entries. Idempotent re-sends are not audited. */
export interface UpsertMemoryRequest {
  subscription: string;
  title: string;
  reason?: string;
  source?: ApiMemorySource;
  rule_key?: string | null;
}
export interface UpsertMemoryResponse {
  ok: true;
  key: string;
}

/** DELETE .../memory/entry (editor), JSON body; `?reason=consumed|stale_dropped` is a system marker. */
export interface DeleteMemoryRequest {
  subscription: string;
  title: string;
  rule_key?: string | null;
  /** Also clears the pipeline fan-out siblings (same product + source + rule key, else same title). */
  clear_siblings?: boolean;
}

/* ------------------------------------------------------------------ audit log */
/**
 * One item of GET /api/admin/audit-log (admin; audit_service.py `event_to_dict`:213). NOTE: the route lives under
 * /api/admin/, not /admin/. `actor_role` is stored but NOT returned. `action` is a free string on the wire (new actions
 * can appear without a client release): the adapter passes unknown actions through raw.
 */
export interface AuditEventRaw {
  id: number;
  /** UTC instant, ISO with microseconds and a trailing Z. */
  timestamp: string | null;
  actor: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  product_id: string | null;
  /** Parsed JSON (object), or the raw text when it was not JSON, or null. */
  details: unknown;
  source_ip: string | null;
  user_agent: string | null;
}

export interface AuditLogResponse {
  items: AuditEventRaw[];
  page: number;
  page_size: number;
  total: number;
}

/**
 * Query of GET /api/admin/audit-log. Every text filter is an EXACT match (no substring, no facets endpoint); dates are
 * `YYYY-MM-DD` (date_to inclusive of the whole day); page_size is clamped to 1..100 (default 25), page >= 1. A bad date -> 400.
 */
export interface AuditLogQuery {
  actor?: string;
  action?: string;
  entity_type?: string;
  entity_id?: string;
  product_id?: string;
  source_ip?: string;
  date_from?: string;
  date_to?: string;
  page?: number;
  page_size?: number;
}

/* ------------------------------------------------------------------ templates */
/** GET /api/templates/active (viewer; auth.py:240). Plain text fields: `recommendations` is one per line. */
export interface TemplateRaw {
  id: number;
  name: string;
  category: string;
  severity: string;
  title: string;
  description: string;
  impact: string;
  recommendations: string;
  active: boolean;
  created_at: string | null;
}

/* ------------------------------------------------------------------ exclude rules (Wiz import filter) */
/** `field` values the server accepts (wiz.py `_VALID_FIELDS`; the pair keys come from exclude_matching.PAIR_KEYS). `path` is legacy (the UI never creates one). */
export type ApiRuleField = 'title' | 'category' | 'path' | 'title_resource' | 'title_path' | 'title_namespace';
export type ApiRuleOperator = 'startsWith' | 'contains' | 'regex';

/**
 * One exclude rule (wiz.py `_rule_to_dict`:938). A PAIR rule (`title_resource` | `title_path` | `title_namespace`) stores BOTH patterns as
 * ONE JSON text in `pattern`: `{"title": "...", "resource"|"path"|"namespace": "..."}` (both non-empty strings, exactly those two keys).
 * `created_at` is `datetime.isoformat()`: with SQLite it has NO offset (a naive UTC instant), with Postgres a `+00:00` offset.
 */
export interface ExcludeRuleRaw {
  id: number;
  field: string;
  operator: string;
  pattern: string;
  active: boolean;
  created_at: string | null;
}

/** GET /api/wizi/exclude-rules (viewer): ALL rules, ordered by id, no paging. */
export interface ExcludeRulesResponse {
  rules: ExcludeRuleRaw[];
}

/**
 * POST /api/wizi/exclude-rules (editor) -> 201 `{rule}`. All of field, operator and pattern are trimmed server-side; `active` defaults to true.
 * 400 `{error}` (English sentences, no code): "field must be one of [...]", "operator must be one of [...]", "pattern must be non-empty",
 * "pattern must be <=500 characters", "<field> pattern must be {...} with both non-empty" and, for operator `regex`, ONE Hebrew sentence
 * (invalid or unsafe regular expression: nested quantifiers, alternation under a quantifier, lookaround / backreference, too many quantifiers).
 * 409 `{error: "duplicate", rule}` when a rule (active or not) has the same field + operator + pattern, ignoring case.
 */
export interface ExcludeRuleRequest {
  field: ApiRuleField;
  operator: ApiRuleOperator;
  pattern: string;
  active?: boolean;
}

/** PUT /api/wizi/exclude-rules/<id> (editor): ANY subset; the merged rule is re-validated, so a toggle of an unsafe regex rule answers 400. 404 `{error: "Rule not found"}`. */
export type ExcludeRulePatch = Partial<ExcludeRuleRequest>;

/** 200 (PUT) / 201 (POST). */
export interface ExcludeRuleResponse {
  rule: ExcludeRuleRaw;
}

/** The 409 body: the rule that already exists. */
export interface DuplicateRuleBody {
  error: 'duplicate';
  rule: ExcludeRuleRaw;
}

/** DELETE /api/wizi/exclude-rules/<id> (editor) -> 200. */
export interface DeleteRuleResponse {
  deleted: number;
}

/* ------------------------------------------------------------------ users (admin) */
/** One row of GET /api/users (auth.py:128), oldest first. Only these four fields exist. `created_at` is naive UTC under SQLite (no offset). */
export interface UserRaw {
  id: number;
  email: string;
  role: ApiRole;
  created_at: string | null;
  /** Local password sign-in: the user has a password / it is a temporary one (set by an admin) / too many failed sign-ins lock it for a while. Absent on an older server. */
  has_password?: boolean;
  must_change_password?: boolean;
  locked?: boolean;
}

/** POST /api/users body: the e-mail is lower-cased and trimmed, must contain "@" (no length check; the column is 254). 409 `{error: "User already exists"}`, 400 "Invalid email" / "Role must be one of: ...". */
export interface CreateUserRequest {
  email: string;
  role: ApiRole;
}
/** 201 body of POST and 200 body of PATCH: NO `created_at`. */
export interface UserWriteResponse {
  id: number;
  email: string;
  role: ApiRole;
}
/** PATCH /api/users/<id>: ONLY `role`. 400 `self_role_change` when it is the signed-in user and the new role is not admin, 400 `last_admin` when it would leave no admin; 404 `{error: "Not found"}`. Every 400 / 409 carries a `code` (BL-63). */
export interface UpdateUserRequest {
  role: ApiRole;
}
/**
 * POST /api/users/<id>/password (admin): a TEMPORARY password (the user must choose their own at the next sign-in); it also unlocks the account.
 * 400 `{error, code, min_length}` with code `password_too_short` | `password_too_long` | `password_is_email` | `password_contains_email`; 404 `{error: "Not found"}`. Audited (`user.password_set`).
 */
export interface SetUserPasswordRequest {
  password: string;
}
export interface SetUserPasswordResponse {
  id: number;
  has_password: true;
  must_change_password: true;
  locked: false;
}
/**
 * POST /api/me/password (any signed-in role): change, or for a Google-only account add, the own password. `current_password` is ignored when the
 * user has no password yet. 400 codes: `password_current_wrong`, `password_too_short`, `password_too_long`, `password_is_email`, `password_contains_email`,
 * `password_same`, `no_user` (sign-in off); 423 `account_locked` after 5 wrong current passwords (15 minutes). Audited (`user.password_change`).
 */
export interface ChangeMyPasswordRequest {
  current_password: string;
  new_password: string;
}
export interface ChangeMyPasswordResponse {
  ok: true;
}
/**
 * POST /api/users/<id>/sign-out-everywhere (admin, no body) -> 200 `{id, ok: true}`: ends EVERY session of that user (their next request is 401, they sign in again).
 * 404 `{error: "Not found"}`; 403 for the APP_TOKEN bearer (a signed-in admin is required). Audited (`user.sessions_revoked`).
 */
export interface SignOutEverywhereResponse {
  id: number;
  ok: true;
}
/** POST /api/me/sign-out-everywhere (any signed-in user, no body) -> 200 `{ok: true}`: ends every OTHER session of the signed-in user; this one stays. 400 `no_user` when sign-in is off. Audited (`user.sessions_revoked`). */
export interface SignOutOthersResponse {
  ok: true;
}
/** DELETE /api/users/<id> -> 200. 400 `self_delete`, 400 `last_admin` (the only admin cannot be deleted). Writes a `user.delete` audit event (create: `user.create`). */
export interface DeleteUserResponse {
  ok: true;
}

/* ------------------------------------------------------------------ organisation templates (admin) */
/** `_VALID_CATEGORIES` (auth.py:28) and `_VALID_SEVERITIES` (:29): also DB CHECK constraints. The server upper-cases the category and lower-cases the severity. */
export type ApiTemplateCategory = 'CSPM' | 'KSPM' | 'DSPM' | 'VULN' | 'NEXP' | 'EAPM' | 'HSPM' | 'SECR' | 'EOLM';
export type ApiTemplateSeverity = 'critical' | 'high' | 'medium' | 'low' | 'info';

/**
 * POST /api/admin/templates (admin) -> 201 with a `TemplateRaw` (the same shape as GET /api/admin/templates rows).
 * name (required, unique by EXACT match after trim -> 409 "Template with this name already exists"), category, severity, title (required) are
 * validated; description / impact / recommendations are optional plain text (stored NULL when blank, returned as ""). Length: name 200, title 500 characters
 * (400 `too_long` with `field` and `limit`, BL-66). New templates are always active. Every 400 / 409 carries a `code` (BL-63).
 */
export interface CreateTemplateRequest {
  name: string;
  category: ApiTemplateCategory;
  severity: ApiTemplateSeverity;
  title: string;
  description?: string;
  impact?: string;
  recommendations?: string;
}
/** PATCH /api/admin/templates/<id>: any subset, including `active` (the toggle). 404 `{error: "Not found"}`; 400 "Name cannot be empty" / "Title cannot be empty" / category / severity sentences. */
export type UpdateTemplateRequest = Partial<CreateTemplateRequest> & { active?: boolean };
/** DELETE /api/admin/templates/<id> -> 200. Every template write is audited (`template.create` / `update` / `toggle` / `delete`). */
export interface DeleteTemplateResponse {
  success: true;
}

/* ------------------------------------------------------------------ backup + restore (admin) */
/**
 * POST /api/admin/restore (admin): multipart field `backup` (a `.zip`, case-sensitive extension). 200 `{status: "success"}`; with OAuth on, when the
 * signed-in admin was missing from the restored users table (`inserted`) or was not an admin there (`promoted`) the server kept them as an admin and
 * says so in `kept_admin` (BL-65). Failures carry a `code`: restore_no_file / restore_not_zip / restore_invalid (400), restore_failed / restore_partial (500).
 */
export interface RestoreResponse {
  status: 'success';
  kept_admin?: 'inserted' | 'promoted';
}

/* ------------------------------------------------------------------ library (saved states + generated outputs) */
/** One row of GET /api/list-states (files.py:83): the files `state_<12 hex>.json`; `client` / `reportDate` come from the file's `meta` (empty strings when absent or unreadable). */
export interface StateFileRaw {
  id: string;
  filename: string;
  client: string;
  reportDate: string;
  size: number;
  corrupted: boolean;
}

/** One file of GET /api/list-outputs (files.py:132): ONLY name, size and extension (no date, no owner). */
export interface OutputFileRaw {
  filename: string;
  size: number;
  /** File extension without the dot (`pdf`, `zip`, `html`, `csv`, `xlsx` ...), "" when there is none. */
  type: string;
}

/** GET /api/list-outputs?page=&page_size= (viewer): page_size 1..200 (default 100), sorted by file name. */
export interface OutputListResponse {
  files: OutputFileRaw[];
  total: number;
  page: number;
  page_size: number;
}

/** POST /api/upload-state (editor): multipart `file` (UTF-8 JSON) or a raw JSON body. 201; 400 "Invalid JSON". */
export interface UploadStateResponse {
  id: string;
  filename: string;
}

/** DELETE /api/delete-state/<id> and /api/delete-output/<filename> (editor) -> 200; 404 `{error: "State not found" | "File not found"}`. */
export interface DeleteFileResponse {
  deleted: true;
}

/* ------------------------------------------------------------------ report exports (reports.py; Phase 7) */
/*
 * Request shapes of the four export routes, as `backend/routes/reports.py` reads them. Every one is an `editor` route (a viewer gets 403) and counts toward
 * the limiter (30 mutating requests / 60 s / IP). Bodies are capped at 20 MB (413): `render-pdf` counts the html CHARACTERS, the others the body BYTES; the
 * global Flask cap (50 MB) answers an HTML page, which the client maps to `tooLarge` as well. The bodies are built by `lib/report/exportPayload.ts`
 * (whitelists: no form draft, notes, uid or cover image leaves the browser); these types are the wire contract only.
 */
/** The only `meta` keys `pdf_service` (header / footer) and the server file name read. Nothing else is sent to render-pdf. */
export interface RenderPdfMeta {
  client: string;
  cloud: string;
  env: string;
  reportDate: string;
  consultant: string;
  teamName: string;
  footerText: string;
}
/** POST /api/render-pdf `{html, meta}` -> the PDF attachment (also stored in `output/`). 400 not an object / missing html / half-given `productId`+`ver`; 413; 500 "PDF rendering failed". */
export interface RenderPdfRequest {
  html: string;
  meta: RenderPdfMeta;
}
/** Audit-only query of render-pdf for the PDF of a stored version: BOTH or NEITHER (400 otherwise); `productId` matches `[\w.-]+` (max 200), `ver` matches `[\d.]+` (max 20). */
export interface RenderPdfVersionRef {
  productId: string;
  ver: string;
}
/** A finding as an export sends it (sanitised legacy shape; the server reads `exception` to drop acknowledged ones and the XLSX columns). */
export type ExportFindingRaw = Record<string, unknown>;
/** POST /api/export-zip `{html, meta, findings}` -> `report.pdf` + `findings.json {version: 1, meta, findings}` (acknowledged dropped server-side too; built in memory). 400 bad JSON / missing html; 413; 500. */
export interface ExportZipRequest {
  html: string;
  meta: Record<string, unknown>;
  findings: ExportFindingRaw[];
}
/** POST /api/export/html: the report snapshot `{version, meta, findings}`; the interactive template embeds it (`report_data|tojson`). 400 not a JSON object; 413; 500 "Export failed". */
export interface ExportHtmlRequest {
  version: number;
  meta: Record<string, unknown>;
  findings: ExportFindingRaw[];
}
/** POST /api/export/xlsx `{meta, findings}` -> the 12-column sheet. 400 `{error: "No findings to export"}` when nothing is left after acknowledged ones are dropped; 413; 500. */
export interface ExportXlsxRequest {
  meta: Record<string, unknown>;
  findings: ExportFindingRaw[];
}

/** One finding as POST /api/generate-regression-trend reads it (`products.js` `_toTrendFinding`); `temp` = a temporary exception (left out of the baseline "excepted" count). */
export interface RegressionTrendFinding {
  title: string;
  severity: string;
  exception: { active: boolean; temp?: boolean };
}
/** A finding that was excepted in the baseline and is active again (`regression-utils.js` `detectZombies`; the server keeps title <= 200, severity <= 20, prevStatus <= 50). */
export interface RegressionZombieInput {
  title: string;
  severity: string;
  prevStatus: string;
}
/** POST /api/generate-regression-trend (editor). Each list holds at most 500 (400 otherwise); 501 AI off; 502 upstream or all models limited. `model` unknown or empty = the server default. */
export interface RegressionTrendRequest {
  prev_snapshot_data: { riskScore: number | null; findings: RegressionTrendFinding[] };
  curr_findings: RegressionTrendFinding[];
  zombies: RegressionZombieInput[];
  model?: string;
}
export interface RegressionTrendResponse {
  trend_text: string;
  model: string;
}

/* ------------------------------------------------------------------ AI helpers of the report workspace (ai.py, products.py) */
/*
 * Common to the four POSTs below (all `editor`): every answer is `{summary | suggestion | topics, model}`; every failure is `{error: "<sentence>"}`
 * with NO machine code:
 *   501  no GEMINI_API_KEY on the server (the same flag as `HealthResponse` ai on/off)
 *   400  empty / invalid input (the sentence says which), 502 the model failed (blocked, all models failed, ALL models rate limited: this is a
 *        502, not a 429), 502 "Internal error" for anything unexpected
 *   429  app.py's own limiter, 30 mutating requests / 60 s / IP (these POSTs count; body `{error: "Rate limit exceeded"}`)
 *   403  role below editor
 * `model` is optional: an unknown value falls back to the server default (the whitelist is gemini-2.5-flash | gemini-2.5-pro; the model actually used is echoed in the answer).
 * Hand-typed from the route code: POST bodies are not recorded in `__fixtures__`.
 */

/**
 * POST /api/suggest. 400 "No text provided" for blank text, "Text too long (max 5000 chars)". `field` is only a hint put in the prompt as
 * `[field: <field>]`: ANY string is accepted (the legacy findings form sends the field's Hebrew label, the exception dialogs send
 * `exception_reason`); it is optional.
 */
export interface SuggestRequest {
  text: string;
  field?: string;
  model?: string;
}
export interface SuggestResponse {
  suggestion: string;
  model: string;
}

/** POST /api/summarize-remediation. 400 "No text provided" when BOTH `text` and `title` are blank. The legacy caller retries 429 / 502 up to 3 times. */
export interface SummarizeRemediationRequest {
  /** The recommendations text. */
  text: string;
  title?: string;
  description?: string;
  model?: string;
}
export interface SummarizeRemediationResponse {
  summary: string;
  model: string;
}

/** One finding as POST /api/generate-exec-summary reads it (the server keeps only these fields; title cut to 200 characters). */
export interface ExecSummaryFindingInput {
  title: string;
  severity: string;
  category: string;
  /** Legacy sends `{active, kind}`; the server reads only `active`. */
  exception?: { active: boolean; kind?: string };
}
/** POST /api/generate-exec-summary. `findings` must be a non-empty list of at most 500 (400 otherwise). Acknowledged findings are dropped server-side (BL-23). `client` is the report's client name. */
export interface ExecSummaryRequest {
  findings: ExecSummaryFindingInput[];
  client?: string;
  model?: string;
}
export interface ExecSummaryResponse {
  summary: string;
  model: string;
}

/** POST /api/generate-key-topics. Non-empty `findings` (400); the server keeps the first 500 and `{title (<= 200), severity}`; `client` is cut to 100 characters. */
export interface KeyTopicsRequest {
  findings: Array<{ title: string; severity: string }>;
  client?: string;
  model?: string;
}
/** `topics` is ONE string (3-5 topics, one per line), written as is into the report's key-topics field. */
export interface KeyTopicsResponse {
  topics: string;
  model: string;
}

/**
 * GET /api/products/<id>/findings/detect-duplicates[?confirmed=true] (viewer; products.py). Reads the product's newest DRAFT, else its newest
 * PUBLISHED snapshot (so it sees what was SAVED, never unsaved edits). Three 200 shapes plus errors:
 *   - `{pairs: [], warnings: ["No snapshot found"]}` (no version at all) and `{pairs: [], warnings: ["Product has insufficient findings for duplicate detection"]}` (< 2 findings)
 *   - `{requiresConfirmation: true, categoriesOverLimit, message}` when a category holds more than 150 findings and `confirmed` is not "true"
 *     (`message` is a Hebrew sentence: not shown); repeat the call with `confirmed=true` to run the analysis on the first 150 of each category
 *   - `{pairs, warnings}` the analysis (pairs sorted by similarity, descending; `warnings` are sentences about partial failures / limits)
 * Errors `{error}`: 404 unknown product, 400 invalid id / model ValueError, 501 no Gemini key, 502 the model failed. A GET: not counted by the rate limiter.
 */
export interface DuplicatePairRaw {
  findingA: Record<string, unknown>;
  findingB: Record<string, unknown>;
  /** 0..1. */
  similarity: number | null;
}
export interface DuplicatesResponse {
  pairs: DuplicatePairRaw[];
  warnings: string[];
}
export interface DuplicatesConfirmationResponse {
  requiresConfirmation: true;
  categoriesOverLimit: Array<{ category: string; count: number }>;
  message: string;
}
export type DetectDuplicatesResponse = DuplicatesResponse | DuplicatesConfirmationResponse;

/* ------------------------------------------------------------------ Wiz (backend/routes/wiz.py, Phase 6) */
/**
 * GET /api/wizi/status (viewer). ALWAYS 200 and a LIVE Wiz GraphQL call (not a cheap probe): `{enabled: true, totalIssues}`, or `{enabled: false}`
 * when no WIZI_CLIENT_ID / WIZI_CLIENT_SECRET is set (no `error`), or `{enabled: false, error: "Connection failed"}` when the call threw.
 * `/api/health.wizi_enabled` says "credentials present" without calling Wiz.
 */
export interface WizStatusRaw {
  enabled: boolean;
  totalIssues?: number;
  error?: string;
}

/** One cloud account of GET /api/wizi/subscriptions (editor): `{subscriptions}`, ALL pages, no search. 501 not configured, 502 `{error: "Internal error"}`. */
export interface WizSubscriptionRaw {
  id: string;
  name: string;
  cloudProvider: string;
  externalId: string;
}
export interface WizSubscriptionsResponse {
  subscriptions: WizSubscriptionRaw[];
}

/** The subscription the caller already picked from the list: the server uses the ids as they are (otherwise it resolves the typed text itself). */
export interface WizSubscriptionPick {
  subscriptionWizId?: string;
  subscriptionExternalId?: string;
  subscriptionName?: string;
}

/**
 * POST /api/wizi/issues (editor). `first` is IGNORED when there is no `after` (the route then fetches ALL pages and answers `hasNextPage: false`):
 * the client never sends it. `severity` / `status` are Wiz enum lists; CSPM (`configurationFindings`) sends `status` as `result`; software supply chain
 * and network exposures ignore both; `issues` defaults `status` to OPEN + IN_PROGRESS; an unknown `queryType` falls back to `issues`.
 * `subscription` (text) turns the scope on: with `subscriptionWizId` the ids are used as given, else the server resolves the text.
 */
export interface WizIssuesRequest extends WizSubscriptionPick {
  queryType: WizQueryTypeId;
  severity?: string[];
  status?: string[];
  subscription?: string;
  project?: string;
  after?: string;
}
export interface WizNodePage {
  nodes: WizNode[];
  totalCount: number;
  pageInfo?: { hasNextPage: boolean; endCursor: string | null };
}
/**
 * `{queryType, [queryType]: {nodes, totalCount, pageInfo}, warning?}`: the root key equals `queryType` for all 12 types (`endOfLifeFindings` too).
 * `warning` (a sentence, never shown) = the subscription text matched no cloud account and the results are NOT filtered. Failures: 501, 502 `{error, details?}`;
 * a missing credential AFTER the 501 check (a config race) is a bare Flask 500.
 */
export type WizIssuesResponse = { queryType: WizQueryTypeId; warning?: string } & { [K in WizQueryTypeId]?: WizNodePage };

/**
 * POST /api/wizi/bulk-fetch-single (editor): ONE query type of the bulk run with the filter FIXED server side (`build_bulk_filter`: CRITICAL + HIGH, OPEN + IN_PROGRESS /
 * FAIL, no filter for EAPM status, NEXP, SSC). `subscription` is required (400), `queryType` must be one of the 12 (400). 501; 502 for a URL / connection / timeout error; any other failure 500.
 * (`/bulk-fetch`, the all-types variant, is unused by the legacy UI and must not be used.)
 */
export interface WizBulkSingleRequest extends WizSubscriptionPick {
  subscription: string;
  queryType: WizQueryTypeId;
}
export interface WizResolvedSubscriptionRaw {
  ids: string[];
  externalIds: string[];
  names: string[];
}
export interface WizBulkSingleResponse {
  result: { nodes: WizNode[]; totalCount: number };
  resolvedSubscription: WizResolvedSubscriptionRaw;
}

/**
 * POST /api/wizi/find-by-id (editor): tries the id against all 12 types, then rule ids, then free text. 400 without `id`, 404 `{error: "Finding not found", id}` when nothing matches.
 * `pageSize` max 500 (default 5), `page` 0-based. A direct id hit answers one node with `total: 1`.
 */
export interface WizFindByIdRequest extends WizSubscriptionPick {
  id: string;
  subscription?: string;
  pageSize?: number;
  page?: number;
}
export interface WizFindByIdResponse {
  queryType: WizQueryTypeId;
  nodes: WizNode[];
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
}

/**
 * POST /api/wizi/ignore-issue (editor): sets the Wiz status to REJECTED. `issueId` must be a UUID (400), `queryType` one of the 10 ignorable types + networkExposures (400 for
 * anything else, malware included). networkExposures answers 200 `{notSupported: true, queryType, message}` (the message is a Hebrew sentence: never shown); 502 for a Wiz error.
 */
export interface WizIgnoreRequest {
  issueId: string;
  queryType: WizQueryTypeId;
  reason?: string;
}
export type WizIgnoreResponse = { success: true; issueId: string } | { notSupported: true; queryType: WizQueryTypeId; message: string };

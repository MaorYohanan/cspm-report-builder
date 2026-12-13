/**
 * One typed function per endpoint, RAW responses only (adapters turn them into domain types). Paths are origin-relative.
 * Roles (backend `require_role`): viewer = every GET; editor = create/update product, save/publish version, scans, memory
 * writes; admin = delete product / version, audit log, users, templates, backup.
 */
import { apiDownload, apiFetch, apiGet, type DownloadedFile } from '../client';
import { ApiError } from '../errors';
import { parseVersionKey } from '../../lib/versioning';
import { classifyRestoreError, classifyRuleError, classifyTemplateError, classifyPasswordError, classifyUserError, refined } from '../serverErrors';
import type {
  AuditLogQuery,
  AuditLogResponse,
  CreateTemplateRequest,
  ChangeMyPasswordRequest,
  ChangeMyPasswordResponse,
  CreateUserRequest,
  DeleteFileResponse,
  DeleteMemoryRequest,
  DeleteProductResponse,
  DeleteRuleResponse,
  DeleteTemplateResponse,
  DeleteUserResponse,
  DetectDuplicatesResponse,
  DiffSummaryRequest,
  DiffSummaryResponse,
  ExceptionRowRaw,
  ExportHtmlRequest,
  ExportXlsxRequest,
  ExportZipRequest,
  ExecSummaryRequest,
  ExecSummaryResponse,
  ExcludeRulePatch,
  ExcludeRuleRequest,
  ExcludeRuleResponse,
  ExcludeRulesResponse,
  HealthResponse,
  KeyTopicsRequest,
  KeyTopicsResponse,
  MeResponse,
  MemoryResponse,
  OutputListResponse,
  PipelineRowRaw,
  ProductInputRaw,
  ProductListItemRaw,
  ProductRaw,
  RegressionTrendRequest,
  RegressionTrendResponse,
  RenderPdfRequest,
  RenderPdfVersionRef,
  RestoreResponse,
  SaveVersionRequest,
  ScanStatusRaw,
  StartScanRequest,
  StartScanResponse,
  StateFileRaw,
  SuggestRequest,
  SuggestResponse,
  SummarizeRemediationRequest,
  SummarizeRemediationResponse,
  TemplateRaw,
  UpdateTemplateRequest,
  SetUserPasswordRequest,
  SetUserPasswordResponse,
  SignOutEverywhereResponse,
  SignOutOthersResponse,
  UpdateUserRequest,
  UploadStateResponse,
  UpsertMemoryRequest,
  UpsertMemoryResponse,
  UserRaw,
  UserWriteResponse,
  VersionDetailRaw,
  VersionSummaryRaw,
  WizBulkSingleRequest,
  WizBulkSingleResponse,
  WizFindByIdRequest,
  WizFindByIdResponse,
  WizIgnoreRequest,
  WizIgnoreResponse,
  WizIssuesRequest,
  WizIssuesResponse,
  WizStatusRaw,
  WizSubscriptionsResponse,
} from '../types';

const seg = encodeURIComponent;

/* ------------------------------------------------------------------ session + health */
/** `quiet`: the session probe handles its own 401 (an unauthenticated visitor), see session.ts. */
export const fetchMe = (signal?: AbortSignal): Promise<MeResponse> => apiFetch<MeResponse>('/api/me', { quiet: true, ...(signal ? { signal } : {}) });
export const fetchHealth = (signal?: AbortSignal): Promise<HealthResponse> => apiGet<HealthResponse>('/api/health', undefined, signal);

/* ------------------------------------------------------------------ products */
export const listProducts = (signal?: AbortSignal): Promise<ProductListItemRaw[]> => apiGet<ProductListItemRaw[]>('/api/products', undefined, signal);
export const getProduct = (id: string, signal?: AbortSignal): Promise<ProductRaw> => apiGet<ProductRaw>(`/api/products/${seg(id)}`, undefined, signal);
export const createProduct = (input: ProductInputRaw): Promise<ProductRaw> => apiFetch<ProductRaw>('/api/products', { method: 'POST', body: input });
export const updateProduct = (id: string, input: Partial<ProductInputRaw>): Promise<ProductRaw> => apiFetch<ProductRaw>(`/api/products/${seg(id)}`, { method: 'PUT', body: input });
export const deleteProduct = (id: string): Promise<DeleteProductResponse> => apiFetch<DeleteProductResponse>(`/api/products/${seg(id)}`, { method: 'DELETE' });

/* ------------------------------------------------------------------ versions */
export const listVersions = (productId: string, signal?: AbortSignal): Promise<VersionSummaryRaw[]> => apiGet<VersionSummaryRaw[]>(`/api/products/${seg(productId)}/versions`, undefined, signal);
/** `version` is a version KEY (`lib/versioning.ts`): the number, or `<environment>@<number>` which becomes `/versions/<number>?env=<environment>`. */
const versionAddress = (productId: string, key: string): { path: string; query: { env: string } | undefined } => {
  const { environment, version } = parseVersionKey(key);
  return { path: `/api/products/${seg(productId)}/versions/${seg(version)}`, query: environment ? { env: environment } : undefined };
};
export const getVersion = (productId: string, version: string, signal?: AbortSignal): Promise<VersionDetailRaw> => {
  const a = versionAddress(productId, version);
  return apiGet<VersionDetailRaw>(a.path, a.query, signal);
};
/** Always a draft (or an in-place draft update). Follow with `publishVersion` to publish. */
export const saveVersion = (productId: string, body: SaveVersionRequest): Promise<VersionSummaryRaw> => apiFetch<VersionSummaryRaw>(`/api/products/${seg(productId)}/versions`, { method: 'POST', body });
export const publishVersion = (productId: string, version: string): Promise<VersionSummaryRaw> => {
  const a = versionAddress(productId, version);
  return apiFetch<VersionSummaryRaw>(`${a.path}/publish`, { method: 'POST', ...(a.query ? { query: a.query } : {}) });
};
/** Admin; drafts only (409 for a published version, 409 while a scan of the product runs). */
export const deleteVersion = (productId: string, version: string): Promise<VersionSummaryRaw> => {
  const a = versionAddress(productId, version);
  return apiFetch<VersionSummaryRaw>(a.path, { method: 'DELETE', ...(a.query ? { query: a.query } : {}) });
};

/** AI narrative of a version comparison (viewer; 501 without a Gemini key). `signal` lets a changed pair cancel the request. */
export const generateDiffSummary = (body: DiffSummaryRequest, signal?: AbortSignal): Promise<DiffSummaryResponse> =>
  apiFetch<DiffSummaryResponse>('/api/generate-diff-summary', { method: 'POST', body, ...(signal ? { signal } : {}) });

/* ------------------------------------------------------------------ report workspace: AI helpers + duplicate detection */
/** The `field` hint the exception-reason dialogs send to `suggestText` (any string is accepted by the server). */
export const SUGGEST_FIELD_EXCEPTION_REASON = 'exception_reason';

const aiPost = <T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> => apiFetch<T>(path, { method: 'POST', body, ...(signal ? { signal } : {}) });

/** AI rewording of a text (editor; 501 without a Gemini key, 400 blank / over 5000 characters, 502 model failure, 429 app limiter). Classify a failure with `aiIssue`. */
export const suggestText = (body: SuggestRequest, signal?: AbortSignal): Promise<SuggestResponse> => aiPost<SuggestResponse>('/api/suggest', body, signal);
/** AI summary of a finding's remediation steps (editor; 400 when both `text` and `title` are blank). */
export const summarizeRemediation = (body: SummarizeRemediationRequest, signal?: AbortSignal): Promise<SummarizeRemediationResponse> =>
  aiPost<SummarizeRemediationResponse>('/api/summarize-remediation', body, signal);
/** AI executive summary of the findings (editor; 400 for an empty list or more than 500 findings). */
export const generateExecSummary = (body: ExecSummaryRequest, signal?: AbortSignal): Promise<ExecSummaryResponse> =>
  aiPost<ExecSummaryResponse>('/api/generate-exec-summary', body, signal);
/** AI key topics (editor; `topics` is one string). 400 for an empty list. */
export const generateKeyTopics = (body: KeyTopicsRequest, signal?: AbortSignal): Promise<KeyTopicsResponse> =>
  aiPost<KeyTopicsResponse>('/api/generate-key-topics', body, signal);

/**
 * Duplicate findings of the SAVED newest draft (else newest published) snapshot (viewer). Answers `{pairs, warnings}` or, for a product with a category
 * over 150 findings and `confirmed` false, `{requiresConfirmation: true, categoriesOverLimit, message}`: ask the user, then call again with `confirmed`.
 * 404 unknown product, 501 no Gemini key, 502 model failure. Normalise with `adaptDuplicates`.
 */
export const detectDuplicates = (productId: string, confirmed = false, signal?: AbortSignal): Promise<DetectDuplicatesResponse> =>
  apiGet<DetectDuplicatesResponse>(`/api/products/${seg(productId)}/findings/detect-duplicates`, confirmed ? { confirmed: true } : undefined, signal);

/** AI paragraph about what changed since the baseline version (editor; Review and the version PDF's regression chapter). 400 a list over 500; 501 AI off; 502 upstream. */
export const generateRegressionTrend = (body: RegressionTrendRequest, signal?: AbortSignal): Promise<RegressionTrendResponse> =>
  aiPost<RegressionTrendResponse>('/api/generate-regression-trend', body, signal);

/* ------------------------------------------------------------------ report exports (reports.py; every route is `editor`, every POST counts toward the limiter) */
const exportPost = (path: string, body: unknown, fallbackName: string, query?: Record<string, string>, signal?: AbortSignal): Promise<DownloadedFile> =>
  apiDownload(path, { method: 'POST', body, ...(query ? { query } : {}), ...(signal ? { signal } : {}) }, fallbackName);

const VERSION_PRODUCT_RE = /^[\w.-]+$/;
const VERSION_VER_RE = /^[\d.]+$/;
const refused = (message: string): ApiError => new ApiError({ status: 400, kind: 'validation', message });

/**
 * Renders the report HTML as a PDF (`html` + the seven whitelisted meta keys). With `version` (the PDF of a stored version) the route also gets
 * `?productId=&ver=`, audit metadata only: both or neither, and a malformed one is refused here with the same 400 the server would answer.
 * The server stores a copy in `output/` under a random name; the download name it sends is a slug the client replaces with `buildFilename`.
 */
export const renderPdf = (body: RenderPdfRequest, version?: Partial<RenderPdfVersionRef>, signal?: AbortSignal): Promise<DownloadedFile> => {
  const productId = version?.productId ?? '';
  const ver = parseVersionKey(version?.ver ?? '').version; // audit metadata carries the number only (a key may carry an environment)
  if (productId || ver) {
    if (!productId || !ver) return Promise.reject(refused('Both productId and ver are required together'));
    if (productId.length > 200 || ver.length > 20 || !VERSION_PRODUCT_RE.test(productId) || !VERSION_VER_RE.test(ver)) return Promise.reject(refused('invalid productId or ver'));
  }
  return exportPost('/api/render-pdf', body, 'report.pdf', productId ? { productId, ver } : undefined, signal);
};
/** `report.pdf` + `findings.json` in one ZIP (built in memory by the server). */
export const exportZip = (body: ExportZipRequest, signal?: AbortSignal): Promise<DownloadedFile> => exportPost('/api/export-zip', body, 'report.zip', undefined, signal);
/** The interactive, searchable HTML report (a viewer template with the snapshot embedded). */
export const exportHtml = (body: ExportHtmlRequest, signal?: AbortSignal): Promise<DownloadedFile> => exportPost('/api/export/html', body, 'report.html', undefined, signal);
/** The findings as a formatted XLSX workbook (acknowledged findings are left out; 400 "No findings to export" when none remain). */
export const exportXlsx = (body: ExportXlsxRequest, signal?: AbortSignal): Promise<DownloadedFile> => exportPost('/api/export/xlsx', body, 'findings.xlsx', undefined, signal);
/** editor. Saves the report state on the server as a RAW JSON body (what the legacy button posts; the server names the file `state_<12 hex>.json`). 201; 400 "Invalid JSON". */
export const saveStateJson = (snapshot: unknown, signal?: AbortSignal): Promise<UploadStateResponse> =>
  apiFetch<UploadStateResponse>('/api/upload-state', { method: 'POST', body: snapshot, ...(signal ? { signal } : {}) });

/* ------------------------------------------------------------------ exceptions, pipeline, scans */
export const listExceptions = (signal?: AbortSignal): Promise<ExceptionRowRaw[]> => apiGet<ExceptionRowRaw[]>('/api/exceptions', undefined, signal);
export const getPipeline = (signal?: AbortSignal): Promise<PipelineRowRaw[]> => apiGet<PipelineRowRaw[]>('/api/pipeline', undefined, signal);
export const startScan = (productId: string, body: StartScanRequest): Promise<StartScanResponse> => apiFetch<StartScanResponse>(`/api/pipeline/${seg(productId)}/start-scan`, { method: 'POST', body });
export const getScanStatus = (productId: string, snapshotId: number, signal?: AbortSignal): Promise<ScanStatusRaw> => apiGet<ScanStatusRaw>(`/api/pipeline/${seg(productId)}/scan-status/${snapshotId}`, undefined, signal);

/* ------------------------------------------------------------------ product memory */
export const getMemory = (productId: string, signal?: AbortSignal): Promise<MemoryResponse> => apiGet<MemoryResponse>(`/api/products/${seg(productId)}/memory`, undefined, signal);
export const upsertMemoryEntry = (productId: string, body: UpsertMemoryRequest): Promise<UpsertMemoryResponse> => apiFetch<UpsertMemoryResponse>(`/api/products/${seg(productId)}/memory/entry`, { method: 'POST', body });
export const deleteMemoryEntry = (productId: string, body: DeleteMemoryRequest, marker?: 'consumed' | 'stale_dropped'): Promise<{ ok: true }> =>
  apiFetch<{ ok: true }>(`/api/products/${seg(productId)}/memory/entry`, { method: 'DELETE', body, ...(marker ? { query: { reason: marker } } : {}) });

/* ------------------------------------------------------------------ audit log, templates */
export const listAuditLog = (query: AuditLogQuery = {}, signal?: AbortSignal): Promise<AuditLogResponse> => apiGet<AuditLogResponse>('/api/admin/audit-log', { ...query }, signal);
export const listActiveTemplates = (signal?: AbortSignal): Promise<TemplateRaw[]> => apiGet<TemplateRaw[]>('/api/templates/active', undefined, signal);

/* ------------------------------------------------------------------ exclude rules (Wiz import filter; editor writes, viewer reads) */
const ruleUrl = (id: number | string): string => `/api/wizi/exclude-rules/${seg(String(id))}`;
export const listExcludeRules = (signal?: AbortSignal): Promise<ExcludeRulesResponse> => apiGet<ExcludeRulesResponse>('/api/wizi/exclude-rules', undefined, signal);
/** 400 -> `ApiError.code` rule_bad_field | rule_bad_operator | pattern_empty | pattern_too_long | pair_malformed | regex_unsafe (+ `field`); 409 -> code `duplicate` (the existing rule is in `error.body`). */
export const createExcludeRule = (body: ExcludeRuleRequest): Promise<ExcludeRuleResponse> =>
  refined(apiFetch<ExcludeRuleResponse>('/api/wizi/exclude-rules', { method: 'POST', body }), classifyRuleError);
/** PUT with ANY subset; the merged rule is re-validated (a toggle of an unsafe regex rule is a 400 `regex_unsafe`). */
export const updateExcludeRule = (id: number | string, body: ExcludeRulePatch): Promise<ExcludeRuleResponse> =>
  refined(apiFetch<ExcludeRuleResponse>(ruleUrl(id), { method: 'PUT', body }), classifyRuleError);
export const deleteExcludeRule = (id: number | string): Promise<DeleteRuleResponse> => apiFetch<DeleteRuleResponse>(ruleUrl(id), { method: 'DELETE' });

/* ------------------------------------------------------------------ users (admin) */
const userUrl = (id: number | string): string => `/api/users/${seg(String(id))}`;
export const listUsers = (signal?: AbortSignal): Promise<UserRaw[]> => apiGet<UserRaw[]>('/api/users', undefined, signal);
export const createUser = (body: CreateUserRequest): Promise<UserWriteResponse> => refined(apiFetch<UserWriteResponse>('/api/users', { method: 'POST', body }), classifyUserError);
export const updateUser = (id: number | string, body: UpdateUserRequest): Promise<UserWriteResponse> => refined(apiFetch<UserWriteResponse>(userUrl(id), { method: 'PATCH', body }), classifyUserError);
export const deleteUser = (id: number | string): Promise<DeleteUserResponse> => refined(apiFetch<DeleteUserResponse>(userUrl(id), { method: 'DELETE' }), classifyUserError);
/** Admin: a TEMPORARY password for a user (also unlocks the account). Failures carry the field `newPassword`. */
export const setUserPassword = (id: number | string, body: SetUserPasswordRequest): Promise<SetUserPasswordResponse> =>
  refined(apiFetch<SetUserPasswordResponse>(`${userUrl(id)}/password`, { method: 'POST', body }), classifyPasswordError);
/** Admin: end every session of a user (they sign in again). */
export const signOutUserEverywhere = (id: number | string): Promise<SignOutEverywhereResponse> => refined(apiFetch<SignOutEverywhereResponse>(`${userUrl(id)}/sign-out-everywhere`, { method: 'POST' }), classifyUserError);
/** Any signed-in user: end every OTHER session of the own account (this one stays signed in). */
export const signOutOtherDevices = (): Promise<SignOutOthersResponse> => apiFetch<SignOutOthersResponse>('/api/me/sign-out-everywhere', { method: 'POST' });
/** Any signed-in user: change (or, Google-only, add) the own password. Failures carry the field `currentPassword` | `newPassword`. */
export const changeMyPassword = (body: ChangeMyPasswordRequest): Promise<ChangeMyPasswordResponse> =>
  refined(apiFetch<ChangeMyPasswordResponse>('/api/me/password', { method: 'POST', body }), classifyPasswordError);

/* ------------------------------------------------------------------ organisation templates (admin; the active list is `listActiveTemplates`) */
const templateUrl = (id: number | string): string => `/api/admin/templates/${seg(String(id))}`;
export const listAdminTemplates = (signal?: AbortSignal): Promise<TemplateRaw[]> => apiGet<TemplateRaw[]>('/api/admin/templates', undefined, signal);
export const createTemplate = (body: CreateTemplateRequest): Promise<TemplateRaw> => refined(apiFetch<TemplateRaw>('/api/admin/templates', { method: 'POST', body }), classifyTemplateError);
export const updateTemplate = (id: number | string, body: UpdateTemplateRequest): Promise<TemplateRaw> => refined(apiFetch<TemplateRaw>(templateUrl(id), { method: 'PATCH', body }), classifyTemplateError);
export const deleteTemplate = (id: number | string): Promise<DeleteTemplateResponse> => apiFetch<DeleteTemplateResponse>(templateUrl(id), { method: 'DELETE' });

/* ------------------------------------------------------------------ backup + restore (admin) */
/** The backup ZIP as a Blob + the file name from `Content-Disposition`. The bytes are never decoded or logged. Writes a `system.backup` audit event. */
export const downloadBackup = (signal?: AbortSignal): Promise<DownloadedFile> => apiDownload('/api/admin/backup', signal ? { signal } : {}, 'cspm-backup.zip');

/** The server checks `.endswith(".zip")` case-sensitively; the upload is sent under the lower-cased extension so `BACKUP.ZIP` works too. */
export const restoreUploadName = (name: string): string => name.replace(/\.zip$/i, '.zip');

/**
 * ONE multipart request (field `backup`), no progress. Replaces ALL data (users, products, templates, rules, snapshots, findings, memory) and
 * answers 200 `{status: "success"}`. Failures carry `code` restore_invalid (400) | restore_failed | restore_partial (500); 413 is kind `tooLarge`.
 */
export const restoreBackup = (file: Blob & { name?: string }, signal?: AbortSignal): Promise<RestoreResponse> => {
  const form = new FormData();
  form.append('backup', file, restoreUploadName(file.name ?? 'backup.zip'));
  return refined(apiFetch<RestoreResponse>('/api/admin/restore', { method: 'POST', formData: form, ...(signal ? { signal } : {}) }), classifyRestoreError);
};

/* ------------------------------------------------------------------ library (saved states + generated outputs) */
export const listStates = (signal?: AbortSignal): Promise<StateFileRaw[]> => apiGet<StateFileRaw[]>('/api/list-states', undefined, signal);
export const listOutputs = (page = 1, pageSize = 200, signal?: AbortSignal): Promise<OutputListResponse> => apiGet<OutputListResponse>('/api/list-outputs', { page, page_size: pageSize }, signal);
/** editor; multipart `file` (UTF-8 JSON). 400 "Invalid JSON". */
export const uploadState = (file: Blob & { name?: string }): Promise<UploadStateResponse> => {
  const form = new FormData();
  form.append('file', file, file.name ?? 'state.json');
  return apiFetch<UploadStateResponse>('/api/upload-state', { method: 'POST', formData: form });
};
/** The stored JSON of a saved state (viewer; the library "Load" reads it client-side). */
export const fetchStateFile = (id: string, signal?: AbortSignal): Promise<unknown> => apiGet<unknown>(`/api/download-state/${seg(id)}`, undefined, signal);
export const downloadState = (id: string, signal?: AbortSignal): Promise<DownloadedFile> => apiDownload(`/api/download-state/${seg(id)}`, signal ? { signal } : {}, 'cspm_report_state.json');
export const downloadOutput = (filename: string, signal?: AbortSignal): Promise<DownloadedFile> => apiDownload(`/api/download-output/${seg(filename)}`, signal ? { signal } : {}, filename);
export const deleteState = (id: string): Promise<DeleteFileResponse> => apiFetch<DeleteFileResponse>(`/api/delete-state/${seg(id)}`, { method: 'DELETE' });
export const deleteOutput = (filename: string): Promise<DeleteFileResponse> => apiFetch<DeleteFileResponse>(`/api/delete-output/${seg(filename)}`, { method: 'DELETE' });

/* ------------------------------------------------------------------ Wiz import (backend/routes/wiz.py; every POST counts toward the 30 / 60 s limiter) */
const wizPost = <T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> => apiFetch<T>(path, { method: 'POST', body, ...(signal ? { signal } : {}) });

/** viewer. ALWAYS 200, and a live Wiz GraphQL call: `{enabled, totalIssues}` | `{enabled: false}` (not configured) | `{enabled: false, error}` (connection failed). Not a free probe. */
export const getWizStatus = (signal?: AbortSignal): Promise<WizStatusRaw> => apiGet<WizStatusRaw>('/api/wizi/status', undefined, signal);
/** editor. Every cloud account (all pages, no search). 501 Wiz not configured, 502 Wiz failed. A GET: not counted by the limiter. */
export const listWizSubscriptions = (signal?: AbortSignal): Promise<WizSubscriptionsResponse> => apiGet<WizSubscriptionsResponse>('/api/wizi/subscriptions', undefined, signal);
/** editor. A filtered query of ONE type; the route fetches ALL pages (`first` is ignored without a cursor, so it is never sent). 501, 502, 429 (limiter). */
export const wizIssues = (body: WizIssuesRequest, signal?: AbortSignal): Promise<WizIssuesResponse> => wizPost<WizIssuesResponse>('/api/wizi/issues', body, signal);
/** editor. One stage of the bulk run (server-fixed filter). 400 (no subscription / unknown type), 501, 502 (Wiz unreachable), 500 (anything else), 429. */
export const wizBulkFetchSingle = (body: WizBulkSingleRequest, signal?: AbortSignal): Promise<WizBulkSingleResponse> => wizPost<WizBulkSingleResponse>('/api/wizi/bulk-fetch-single', body, signal);
/** editor. A finding by Wiz id / rule id / short id / text. 404 `Finding not found` when nothing matches, 400 without an id. */
export const wizFindById = (body: WizFindByIdRequest, signal?: AbortSignal): Promise<WizFindByIdResponse> => wizPost<WizFindByIdResponse>('/api/wizi/find-by-id', body, signal);
/** editor. Sets the Wiz status to REJECTED. 400 (bad UUID / type, malware included), 200 `{notSupported}` for network exposures, 502 Wiz error. */
export const wizIgnoreIssue = (body: WizIgnoreRequest, signal?: AbortSignal): Promise<WizIgnoreResponse> => wizPost<WizIgnoreResponse>('/api/wizi/ignore-issue', body, signal);

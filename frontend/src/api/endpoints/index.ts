/**
 * One typed function per endpoint, RAW responses only (adapters turn them into domain types). Paths are origin-relative.
 * Roles (backend `require_role`): viewer = every GET; editor = create/update product, save/publish version, scans, memory
 * writes; admin = delete product / version, audit log, users, templates, backup.
 */
import { apiFetch, apiGet } from '../client';
import type {
  AuditLogQuery,
  AuditLogResponse,
  DeleteMemoryRequest,
  DeleteProductResponse,
  DiffSummaryRequest,
  DiffSummaryResponse,
  ExceptionRowRaw,
  HealthResponse,
  MeResponse,
  MemoryResponse,
  PipelineRowRaw,
  ProductInputRaw,
  ProductListItemRaw,
  ProductRaw,
  SaveVersionRequest,
  ScanStatusRaw,
  StartScanRequest,
  StartScanResponse,
  TemplateRaw,
  UpsertMemoryRequest,
  UpsertMemoryResponse,
  VersionDetailRaw,
  VersionSummaryRaw,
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
export const getVersion = (productId: string, version: string, signal?: AbortSignal): Promise<VersionDetailRaw> => apiGet<VersionDetailRaw>(`/api/products/${seg(productId)}/versions/${seg(version)}`, undefined, signal);
/** Always a draft (or an in-place draft update). Follow with `publishVersion` to publish. */
export const saveVersion = (productId: string, body: SaveVersionRequest): Promise<VersionSummaryRaw> => apiFetch<VersionSummaryRaw>(`/api/products/${seg(productId)}/versions`, { method: 'POST', body });
export const publishVersion = (productId: string, version: string): Promise<VersionSummaryRaw> => apiFetch<VersionSummaryRaw>(`/api/products/${seg(productId)}/versions/${seg(version)}/publish`, { method: 'POST' });
/** Admin; drafts only (409 for a published version, 409 while a scan of the product runs). */
export const deleteVersion = (productId: string, version: string): Promise<VersionSummaryRaw> => apiFetch<VersionSummaryRaw>(`/api/products/${seg(productId)}/versions/${seg(version)}`, { method: 'DELETE' });

/** AI narrative of a version comparison (viewer; 501 without a Gemini key). `signal` lets a changed pair cancel the request. */
export const generateDiffSummary = (body: DiffSummaryRequest, signal?: AbortSignal): Promise<DiffSummaryResponse> =>
  apiFetch<DiffSummaryResponse>('/api/generate-diff-summary', { method: 'POST', body, ...(signal ? { signal } : {}) });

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

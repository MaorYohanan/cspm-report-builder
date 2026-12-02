import { keepPreviousData } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { adaptAuditPage } from '../api/adapters';
import { pickByMode, useDataMode } from '../api/dataMode';
import type { AuditEventLive, AuditPage } from '../api/domain';
import { listAuditLog } from '../api/endpoints';
import { qk } from '../api/queryKeys';
import { useApiQuery } from '../api/queryClient';
import type { AuditLogQuery } from '../api/types';
import { AUDIT_PAGE } from '../lib/auditVocabulary';
import { AUDIT_EVENTS } from '../mocks';
import { useScreenState } from '../screens/_lib';
import { collectAllPages, queryAudit, type AuditFilters } from '../screens/admin/_parts/audit';
import { fromQuery, readyResult, type DataResult } from './result';

/**
 * AUDIT LOG domain (ADMIN only): `GET /api/admin/audit-log`, newest first, SERVER-side filtering and paging.
 * Filters are exact-match text values (trimmed; an empty one is not sent), `date_from` / `date_to` are inclusive UTC days,
 * `page_size` is 1..100. The filters, the page and the page size are all part of the query key; `keepPreviousData` keeps the
 * table on screen while the next page / filter loads (no flash of the skeleton).
 *
 * Export has no endpoint: `exportAll` pages through the same one (page_size 100), one request after the other.
 */

/** Rows above which the screen asks for a confirmation before gathering the export (20 requests of 100). */
export const AUDIT_EXPORT_CONFIRM_ROWS = 2000;
/** Hard cap of one export: the NEWEST rows up to the cap are exported and the result says `truncated` (500 requests would be rude). */
export const AUDIT_EXPORT_MAX_ROWS = 20_000;

export interface AuditExportOptions {
  /** Called after every page with the rows gathered so far and the rows that will be exported in all. */
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
  /** Test hook; defaults to `AUDIT_EXPORT_MAX_ROWS`. */
  maxRows?: number;
}

export interface AuditExportResult {
  rows: AuditEventLive[];
  /** Requests made. */
  requests: number;
  /** The filtered set had more rows than the cap: only the newest `maxRows` are in `rows`. */
  truncated: boolean;
  /** Size of the whole filtered set, as the server counted it on the last page. */
  total: number;
}

export interface AuditActions {
  /** Gathers the filtered set page by page. Rejects with an `ApiError` (or an AbortError when cancelled). */
  exportAll: (filters: AuditFilters, opts?: AuditExportOptions) => Promise<AuditExportResult>;
}

export type AuditLogData = DataResult<AuditPage> & {
  /** The rows on screen belong to the PREVIOUS query: the next one is loading (live paging / filtering). */
  isPlaceholder: boolean;
  actions: AuditActions;
};

const trimmed = (v: string): string | undefined => (v.trim() === '' ? undefined : v.trim());

/** The screen's filters -> the API's query. Empty values are left out so they are neither sent nor part of the key. */
export function toAuditQuery(filters: AuditFilters, page: number, pageSize: number): AuditLogQuery {
  const q: AuditLogQuery = { page, page_size: pageSize };
  const set = <K extends 'actor' | 'action' | 'entity_type' | 'entity_id' | 'product_id' | 'source_ip'>(key: K, value: string) => {
    const v = trimmed(value);
    if (v !== undefined) q[key] = v;
  };
  set('actor', filters.actor);
  set('action', filters.action);
  set('entity_type', filters.entityType);
  set('entity_id', filters.entityId);
  set('product_id', filters.productId);
  set('source_ip', filters.ip);
  if (filters.from) q.date_from = filters.from;
  if (filters.to) q.date_to = filters.to;
  return q;
}

/**
 * The paging loop of the export, over any page source (the endpoint, or a fake in a test). Sequential; stops at the last page,
 * at an empty page or at the cap. Rows are de-duplicated by id: the log is newest first and grows while we read, so a row can
 * slide from one page to the next between two requests.
 */
export async function gatherAuditPages(
  fetchPage: (page: number, pageSize: number) => Promise<AuditPage>,
  { onProgress, signal, maxRows = AUDIT_EXPORT_MAX_ROWS }: AuditExportOptions = {},
): Promise<AuditExportResult> {
  const pageSize = AUDIT_PAGE.max;
  const rows: AuditEventLive[] = [];
  const seen = new Set<string>();
  let requests = 0;
  let total: number;
  for (let page = 1; ; page += 1) {
    signal?.throwIfAborted();
    const res = await fetchPage(page, pageSize);
    requests += 1;
    total = res.total;
    for (const e of res.items) {
      if (!seen.has(e.id) && rows.length < maxRows) {
        seen.add(e.id);
        rows.push(e);
      }
    }
    onProgress?.(rows.length, Math.min(total, maxRows));
    if (res.items.length === 0 || page * pageSize >= total || rows.length >= maxRows) break;
  }
  return { rows, requests, truncated: total > maxRows, total };
}

/* ------------------------------------------------------------------ mock implementation (the fixtures) */
function useMockAuditLog(filters: AuditFilters, page: number, pageSize: number): AuditLogData {
  const { state } = useScreenState();
  const events = useMemo<readonly AuditEventLive[]>(() => (state === 'empty' ? [] : AUDIT_EVENTS), [state]);
  const result = useMemo<AuditPage>(() => {
    const r = queryAudit(events, filters, page, pageSize);
    return { ...r, pageCount: Math.max(1, Math.ceil(r.total / r.pageSize)) };
  }, [events, filters, page, pageSize]);
  const actions = useMemo<AuditActions>(
    () => ({
      exportAll: (f, opts = {}) => {
        const { rows, requests } = collectAllPages(events, f);
        opts.onProgress?.(rows.length, rows.length);
        return Promise.resolve({ rows, requests, truncated: false, total: rows.length });
      },
    }),
    [events],
  );
  return { ...readyResult(result), isPlaceholder: false, actions };
}

/* ------------------------------------------------------------------ live implementation (react-query) */
function useLiveAuditLog(enabled: boolean, filters: AuditFilters, page: number, pageSize: number): AuditLogData {
  const query = useMemo(() => toAuditQuery(filters, page, pageSize), [filters, page, pageSize]);
  const q = useApiQuery({
    queryKey: qk.audit(query),
    queryFn: ({ signal }) => listAuditLog(query, signal),
    enabled,
    placeholderData: keepPreviousData,
  });
  const raw = q.data;
  const data = useMemo(() => (raw ? adaptAuditPage(raw) : undefined), [raw]);
  const exportAll = useCallback(
    (f: AuditFilters, opts: AuditExportOptions = {}) =>
      gatherAuditPages(async (p, size) => adaptAuditPage(await listAuditLog(toAuditQuery(f, p, size), opts.signal)), opts),
    [],
  );
  const actions = useMemo<AuditActions>(() => ({ exportAll }), [exportAll]);
  return { ...fromQuery({ ...q, data }), isPlaceholder: q.isPlaceholderData, actions };
}

/** One page of the (filtered) audit log. `filters` must be a stable object (state), `page` is 1-based. */
export function useAuditLog(filters: AuditFilters, page: number, pageSize: number = AUDIT_PAGE.default): AuditLogData {
  const mode = useDataMode();
  const mock = useMockAuditLog(filters, page, pageSize);
  const live = useLiveAuditLog(mode === 'live', filters, page, pageSize);
  return pickByMode(mode, mock, live);
}

import { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { adaptVersionDetail, adaptVersions } from '../api/adapters';
import { pickByMode, useDataMode } from '../api/dataMode';
import type { VersionDetailLive, VersionRecord } from '../api/domain';
import { generateDiffSummary, deleteVersion, fetchHealth, getVersion, listVersions, publishVersion, saveVersion } from '../api/endpoints';
import { ApiError, type ApiErrorKind } from '../api/errors';
import { useApiClient, useApiMutation, useApiQuery } from '../api/queryClient';
import { invalidate, qk } from '../api/queryKeys';
import type { VersionDetailRaw } from '../api/types';
import { useAiSettings } from '../lib/aiSettings';
import { riskDelta, diffFindings, type VersionDiffCore } from '../lib/versionDiff';
import { versionKey, type VersionSaveKind } from '../lib/versioning';
import { fullDiff, unchangedCount } from '../mocks/ext-products';
import { useProductsStore, versionsFor } from '../screens/products/_parts/store';
import { combine, fromQuery, readyResult, type DataResult } from './result';

/**
 * VERSIONS domain: a product's version list (oldest first = save order, so the LAST is the latest), the four writes of the
 * Versions tab, a stored version for the comparison, and the AI narrative of a comparison. Both implementations are always called
 * (hook order never depends on the mode); the live one is `enabled` only in live mode. See ./README.md.
 */

/** One row of the timeline. `findingsCount` / `author` exist only in mock mode: the list endpoint carries neither. */
export type VersionRow = VersionRecord & { findingsCount?: number; author?: string };

/* ------------------------------------------------------------------ the working report (what "Save a version" stores) */
/**
 * The snapshot a version stores is the WORKING REPORT of the report workspace (`meta`, `findings` ... as the legacy app saved it, minus
 * what versions never carry: notes, the half-typed form, uids). `main.tsx` registers the live document through
 * `registerWorkingReportSource()` (`data/report/register.ts`); with no source (tests, an empty report) a live save is refused with a
 * clear message instead of writing fixture data or an empty version into the real database.
 */
export type SnapshotSource = () => Record<string, unknown> | null;

const useWorkingReportStore = create<{ source: SnapshotSource | null }>(() => ({ source: null }));

/** Registers (or clears, with `null`) the function that builds the working report's snapshot. */
export const setWorkingReportSource = (source: SnapshotSource | null): void => useWorkingReportStore.setState({ source });

/** Is a working report available to save? (live mode only; the mock saves from its own store) */
export const useHasWorkingReport = (): boolean => useWorkingReportStore((s) => s.source !== null);

/** Thrown by a live save when no working report is registered. */
export class NoWorkingReportError extends Error {
  constructor() {
    super('no working report');
    this.name = 'NoWorkingReportError';
  }
}
export const isNoWorkingReport = (e: unknown): e is NoWorkingReportError => e instanceof NoWorkingReportError;

/* ------------------------------------------------------------------ write errors -> what the user should be told */
export type VersionOp = 'save' | 'publish' | 'delete';
/**
 * What a failed version write means. The server sends sentences, not codes (only the scan start sends `draft_exists`), so the
 * 409s are told apart by the text exactly where the route code is known:
 *  save    409 Hebrew "publish or delete the open draft" (draft exists) | English "Version conflict" (a race)  ; 400 = "no draft to update"
 *  delete  409 English "Cannot delete a published version"             | Hebrew "scan running" (any other 409)
 *  publish 409 English "Version already published"
 */
export type VersionIssue = 'draftExists' | 'noDraft' | 'published' | 'scanRunning' | 'alreadyPublished' | 'conflict' | 'other';

export function classifyVersionError(op: VersionOp, e: unknown): VersionIssue {
  if (!(e instanceof ApiError)) return 'other';
  if (e.kind === 'conflict') {
    if (op === 'save') return e.code === 'draft_exists' || !/conflict/i.test(e.message) ? 'draftExists' : 'conflict';
    if (op === 'delete') return /published/i.test(e.message) ? 'published' : 'scanRunning';
    return 'alreadyPublished';
  }
  if (op === 'save' && e.kind === 'validation') return 'noDraft';
  return 'other';
}

const mockError = (status: number, kind: ApiErrorKind, message: string, code?: string) => new ApiError({ status, kind, message, ...(code ? { code } : {}) });

/* ------------------------------------------------------------------ the hook */
export interface VersionsActions {
  /**
   * Save = a DRAFT (`draft` updates the open one in place). Resolves with the version KEY (`lib/versioning.ts`: the number, or `<environment>@<number>`).
   * `environment` ('' / omitted = none) picks the numbering line the version joins; a draft update names the draft's own. Rejects `NoWorkingReportError`
   * (live, nothing to save) or an ApiError.
   */
  save: (kind: VersionSaveKind, notes: string, environment?: string) => Promise<{ version: string }>;
  /** A separate, confirmed call: a published version is immutable. */
  publish: (version: string) => Promise<void>;
  /** ADMIN, drafts only (the server answers 409 for a published version and while a scan of the product runs). */
  remove: (version: string) => Promise<void>;
  /** The stored version as the server sent it (the JSON download). */
  loadRaw: (version: string) => Promise<VersionDetailRaw>;
}

export type VersionsData = DataResult<VersionRow[]> & { actions: VersionsActions };

const mockInstant = (day: string): string => `${day}T12:00:00Z`;

function useMockVersions(productId: string | null): VersionsData {
  const all = useProductsStore((s) => s.versions);
  const save = useProductsStore((s) => s.saveVersion);
  const publish = useProductsStore((s) => s.publishVersion);
  const remove = useProductsStore((s) => s.deleteVersion);
  const rows = useMemo<VersionRow[]>(
    () =>
      (productId ? versionsFor(all, productId) : []).map((v) => ({
        productId: v.productId,
        version: v.version,
        environment: '',
        number: v.version,
        status: v.status,
        risk: v.risk,
        tier: v.tier,
        savedAt: mockInstant(v.date),
        publishedAt: v.status === 'published' ? mockInstant(v.date) : null,
        note: v.note,
        type: v.version.endsWith('.0') ? 'major' : 'minor',
        reportVersion: '1.0',
        findingsCount: v.findingsCount,
        author: v.author,
      })),
    [all, productId],
  );
  const actions = useMemo<VersionsActions>(
    () => ({
      save: (kind, notes) => {
        if (!productId) return Promise.reject(mockError(404, 'notFound', 'Product not found'));
        const res = save(productId, kind, notes);
        if (res.ok) return Promise.resolve({ version: res.version });
        return Promise.reject(res.reason === 'draft_exists' ? mockError(409, 'conflict', 'A draft is open', 'draft_exists') : mockError(400, 'validation', 'No draft to update'));
      },
      publish: (version) => {
        const target = useProductsStore.getState().versions.find((v) => v.productId === productId && v.version === version);
        if (!target) return Promise.reject(mockError(404, 'notFound', 'Version not found'));
        if (target.status === 'published') return Promise.reject(mockError(409, 'conflict', 'Version already published'));
        publish(target.id);
        return Promise.resolve();
      },
      remove: (version) => {
        const target = useProductsStore.getState().versions.find((v) => v.productId === productId && v.version === version);
        if (!target) return Promise.reject(mockError(404, 'notFound', 'Version not found'));
        const res = remove(target.id);
        if (res.ok) return Promise.resolve();
        return Promise.reject(res.reason === 'published' ? mockError(409, 'conflict', 'Cannot delete a published version') : res.reason === 'scanRunning' ? mockError(409, 'conflict', 'A scan of this product is running') : mockError(404, 'notFound', 'Version not found'));
      },
      loadRaw: (version) => Promise.resolve({ version, reportVersion: '1.0', versionNotes: null, versionType: 'minor', status: 'draft', savedAt: null, publishedAt: null, riskScore: 0, findings: [] }),
    }),
    [productId, save, publish, remove],
  );
  return { ...readyResult(rows), actions };
}

function useLiveVersions(productId: string | null, enabled: boolean): VersionsData {
  const qc = useApiClient();
  const on = enabled && !!productId;
  const query = useApiQuery({ queryKey: qk.versions.list(productId ?? ''), queryFn: ({ signal }) => listVersions(productId ?? '', signal), enabled: on });
  const raw = query.data;
  const rows = useMemo<VersionRow[] | undefined>(() => (raw && productId ? adaptVersions(productId, raw) : undefined), [raw, productId]);

  /** A write changed (or failed because of) the server's version state: the list, the detail cache and the product rows are stale. */
  const settle = () => (productId ? Promise.all([invalidate.versionChanged(qc, productId), qc.invalidateQueries({ queryKey: qk.versions.product(productId) })]) : Promise.resolve());

  const saveMutation = useApiMutation({
    mutationFn: ({ kind, notes, snapshot, environment }: { kind: VersionSaveKind; notes: string; snapshot: Record<string, unknown>; environment: string }) =>
      saveVersion(productId ?? '', { type: kind, notes, snapshot, ...(environment ? { environment } : {}) }),
    onSuccess: settle,
    // A 409 / 400 means the list changed under the form: re-read it so the card flips to the right mode.
    onError: (e) => (e.kind === 'conflict' || e.kind === 'validation' ? settle() : undefined),
  });
  const publishMutation = useApiMutation({ mutationFn: (version: string) => publishVersion(productId ?? '', version), onSuccess: settle, onError: (e) => (e.kind === 'conflict' ? settle() : undefined) });
  const removeMutation = useApiMutation({
    mutationFn: (version: string) => deleteVersion(productId ?? '', version),
    onSuccess: (_r, version) => {
      if (productId) qc.removeQueries({ queryKey: qk.versions.detail(productId, version) });
      return settle();
    },
    onError: (e) => (e.kind === 'conflict' ? settle() : undefined),
  });

  const { mutateAsync: save } = saveMutation;
  const { mutateAsync: publish } = publishMutation;
  const { mutateAsync: remove } = removeMutation;
  // Double-click safety: a second save / publish while the first is on the wire joins it (ONE request, the same answer).
  const savingNow = useRef<Promise<{ version: string }> | null>(null);
  const publishingNow = useRef<Map<string, Promise<void>>>(new Map());
  const actions = useMemo<VersionsActions>(
    () => ({
      save: (kind, notes, environment = '') => {
        if (savingNow.current) return savingNow.current;
        const run = (async () => {
          const snapshot = useWorkingReportStore.getState().source?.() ?? null;
          if (!snapshot) throw new NoWorkingReportError();
          const saved = await save({ kind, notes, snapshot, environment });
          return { version: versionKey(saved.environment ?? '', saved.version) };
        })().finally(() => {
          savingNow.current = null;
        });
        savingNow.current = run;
        return run;
      },
      publish: (version) => {
        const joined = publishingNow.current.get(version);
        if (joined) return joined;
        const run = (async () => void (await publish(version)))().finally(() => {
          publishingNow.current.delete(version);
        });
        publishingNow.current.set(version, run);
        return run;
      },
      remove: async (version) => void (await remove(version)),
      loadRaw: (version) => qc.fetchQuery({ queryKey: qk.versions.detail(productId ?? '', version), queryFn: ({ signal }) => getVersion(productId ?? '', version, signal), staleTime: 0 }),
    }),
    [save, publish, remove, qc, productId],
  );
  return { ...fromQuery({ ...query, data: rows }), actions };
}

/** The versions of one product, oldest first (the last one is the latest). `productId: null` = no product yet (empty, ready). */
export function useVersions(productId: string | null): VersionsData {
  const mode = useDataMode();
  const mock = useMockVersions(productId);
  const live = useLiveVersions(productId, mode === 'live');
  return pickByMode(mode, mock, live);
}

/* ------------------------------------------------------------------ one stored version, and the comparison of two */
export interface VersionDiffView extends VersionDiffCore {
  from: string;
  to: string;
  riskBefore: number;
  riskAfter: number;
  /** Mock mode only: the fixture's Hebrew narrative (live asks the server). */
  mockNarrative?: string;
}

function useMockDiff(productId: string, from: string, to: string, enabled: boolean): DataResult<VersionDiffView | undefined> {
  const data = useMemo<VersionDiffView | undefined>(() => {
    if (!enabled) return undefined;
    const d = fullDiff(productId, from, to);
    return { from, to, added: d.added, removed: d.removed, changed: d.changed, unchanged: unchangedCount(productId, from, d), riskBefore: d.riskBefore, riskAfter: d.riskAfter, mockNarrative: d.narrative.he };
  }, [enabled, productId, from, to]);
  return readyResult(data);
}

function useStoredVersion(productId: string, version: string, enabled: boolean) {
  return useApiQuery({ queryKey: qk.versions.detail(productId, version), queryFn: ({ signal }) => getVersion(productId, version, signal), enabled });
}

function useLiveDiff(productId: string, from: string, to: string, enabled: boolean): DataResult<VersionDiffView | undefined> {
  const on = enabled && !!productId && !!from && !!to;
  const a = useStoredVersion(productId, from, on);
  const b = useStoredVersion(productId, to, on);
  const rawBase = a.data;
  const rawTarget = b.data;
  const base = useMemo<VersionDetailLive | undefined>(() => (rawBase ? adaptVersionDetail(productId, rawBase) : undefined), [rawBase, productId]);
  const target = useMemo<VersionDetailLive | undefined>(() => (rawTarget ? adaptVersionDetail(productId, rawTarget) : undefined), [rawTarget, productId]);
  const data = useMemo<VersionDiffView | undefined>(() => (base && target ? { from, to, ...diffFindings(base.findings, target.findings), riskBefore: base.risk, riskAfter: target.risk } : undefined), [base, target, from, to]);
  return combine([fromQuery(a), fromQuery(b)], data);
}

/**
 * The comparison of two versions of a product. Mock: the fixture diff. Live: both stored versions are loaded (GET .../versions/<v>) and
 * the diff is computed HERE with the legacy rules (`lib/versionDiff.ts`: by finding id, severity-only changes).
 * Not `enabled` (no versions to pick yet) = loading forever is avoided: pass `enabled: false` and the result is `ready` with no data.
 */
export function useVersionDiff(productId: string, from: string, to: string, enabled = true): DataResult<VersionDiffView | undefined> {
  const mode = useDataMode();
  const mock = useMockDiff(productId, from, to, enabled && mode === 'mock');
  const live = useLiveDiff(productId, from, to, enabled && mode === 'live');
  if (mode === 'live' && !(enabled && productId && from && to)) return readyResult<VersionDiffView | undefined>(undefined);
  return pickByMode(mode, mock, live);
}

/* ------------------------------------------------------------------ the AI narrative of a comparison */
/** `off`: AI is switched off (settings or server): the card is not shown at all. `failed`: the request failed: hidden silently (legacy). */
export type NarrativeStatus = 'loading' | 'ready' | 'failed' | 'off';
export interface Narrative {
  status: NarrativeStatus;
  /** Hebrew whatever the UI language (the endpoint has no language parameter). */
  text: string;
}

/** Mock shimmer: ~1 s after every pair change, then the fixture text (or `forced` = `?narrative=failed|loading`). */
const MOCK_NARRATIVE_MS = 1100;

function useMockNarrative(pairKey: string, forced: string | null, text: string, aiEnabled: boolean): Narrative {
  const [doneKey, setDoneKey] = useState('');
  useEffect(() => {
    const id = window.setTimeout(() => setDoneKey(pairKey), MOCK_NARRATIVE_MS);
    return () => window.clearTimeout(id);
  }, [pairKey]);
  if (!aiEnabled) return { status: 'off', text: '' };
  if (forced === 'failed') return { status: 'failed', text: '' };
  if (forced === 'loading') return { status: 'loading', text: '' };
  return doneKey === pairKey ? { status: 'ready', text } : { status: 'loading', text: '' };
}

function useLiveNarrative(productId: string, from: string, to: string, diff: VersionDiffView | undefined, enabled: boolean, aiEnabled: boolean): Narrative {
  const model = useAiSettings((s) => s.model);
  // The server says whether Gemini is configured; until it answered the card shimmers instead of firing a request that would 501.
  const health = useApiQuery({ queryKey: qk.health, queryFn: ({ signal }) => fetchHealth(signal), enabled });
  const serverOff = health.data?.ai_enabled === false;
  const run = enabled && aiEnabled && !serverOff && !health.isPending && !!diff;
  const query = useApiQuery({
    queryKey: qk.diffSummary(productId, from, to),
    enabled: run,
    // A narrative is generated once per pair: no retries, no refetch (each call costs a model request and counts against the rate limit).
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    queryFn: ({ signal }) => {
      const d = diff!;
      return generateDiffSummary(
        {
          added_count: d.added.length,
          resolved_count: d.removed.length,
          changed_count: d.changed.length,
          risk_delta: riskDelta(d.riskBefore, d.riskAfter),
          baseline_risk_score: d.riskBefore,
          target_risk_score: d.riskAfter,
          baseline_version: from,
          target_version: to,
          sample_titles: d.added.map((f) => f.title).filter((s) => s.length > 0).slice(0, 5),
          model,
        },
        signal,
      );
    },
  });
  if (!aiEnabled || serverOff) return { status: 'off', text: '' };
  if (query.data?.summary) return { status: 'ready', text: query.data.summary };
  if (query.isError || (query.data && !query.data.summary)) return { status: 'failed', text: '' };
  return { status: 'loading', text: '' };
}

/** The narrative card of the comparison. Gated by `useAiSettings().aiEnabled`; a failure hides the card silently (legacy behaviour). */
export function useDiffNarrative({ productId, from, to, diff, forced }: { productId: string; from: string; to: string; diff: VersionDiffView | undefined; forced: string | null }): Narrative {
  const mode = useDataMode();
  const aiEnabled = useAiSettings((s) => s.aiEnabled);
  const mock = useMockNarrative(`${productId}|${from}|${to}`, forced, diff?.mockNarrative ?? '', aiEnabled);
  const live = useLiveNarrative(productId, from, to, diff, mode === 'live', aiEnabled);
  return pickByMode(mode, mock, live);
}

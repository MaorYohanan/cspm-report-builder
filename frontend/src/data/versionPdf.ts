import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDataMode } from '../api/dataMode';
import type { SessionRole } from '../api/domain';
import { getVersion, listVersions } from '../api/endpoints';
import { isApiError } from '../api/errors';
import { roleAtLeast, useSession } from '../api/session';
import type { RegressionTrendRequest, VersionDetailRaw } from '../api/types';
import type { MessageKey, Params } from '../i18n';
import { useAiSettings } from '../lib/aiSettings';
import { parseVersionKey, versionKey } from '../lib/versioning';
import { buildPdfBody, checkPdfCap, codePointLength, payloadBytes, type CapLevel } from '../lib/report/exportPayload';
import { buildFilename, type FileNameMeta } from '../lib/report/fileName';
import { buildRegressionTrendBody, buildVersionPdfHtml, planVersionPdf, versionZombies, type StoredVersionLike, type VersionRow as PlanVersionRow } from '../lib/report/html/regression';
import { readExportPrefs } from '../lib/report/defaults';
import { ALL_PDF_FIXES } from '../lib/report/html';
import { saveBlob } from '../lib/saveBlob';
import { loadDefaultCover } from './defaultCover';
import { exportErrorKey, isExportRetryable } from './exports';
import { useReportPorts } from './report/ports';

/**
 * VERSION PDF (Phase 7, package F): the "PDF" action of a stored version on the Product versions screen, LIVE.
 *
 *   getVersion(stored)  ->  [minor only] listVersions  ->  planVersionPdf  ->  [prior published below] getVersion(prior)  ->  [zombies > 0, AI on] regression trend
 *   ->  buildVersionPdfHtml (decision D4: from the STORED version, the working report is never read, replaced or written)  ->  cap check  ->  ONE POST
 *   /api/render-pdf?productId&ver  ->  saveBlob under the legacy file name.
 *
 * Mirrors the legacy `_exportVersionAsPdf` (products.js:733-897): a major version never lists the versions; a failure of the list, of the prior version or of the
 * AI trend NEVER blocks the PDF (the chapter is then skipped, or has the table only); a draft carries the draft watermark; no Golden 5; the file name is built from the
 * stored version's own meta. Not reproduced on purpose: the legacy flow replaced the editor with the version (D4), so there is no unsaved-changes question.
 *
 * Unlike `useExporter` this hook does NOT write `cspm_has_exported` and leaves the session's export list alone (the legacy version PDF touched neither). It owns a busy
 * lock PER VERSION (a double click is ignored), aborts every request on unmount and is editor-only (D5: `/api/render-pdf` answers 403 to a viewer).
 */

/** Something the PDF is missing although it was produced (shown as a note under the success message). */
export type VersionPdfNote = 'versionsListFailed' | 'priorFetchFailed' | 'trendFailed';

export type VersionPdfFailureReason =
  /** The same version is already running: the click was ignored, nothing was sent. */
  | 'busy'
  /** Role below editor: nothing was sent. */
  | 'forbidden'
  /** Not live mode (the mock screen has its own demo flow): nothing was done. */
  | 'unavailable'
  /** Over the 20 MB cap by the exact size: refused locally, nothing was sent. */
  | 'tooLarge'
  /** Cancelled (unmount): no message. */
  | 'aborted'
  /** A request failed: `errorKey` says how; `retryable` offers the retry action. */
  | 'failed';

export type VersionPdfOutcome =
  | {
      ok: true;
      ver: string;
      name: string;
      bytes: number;
      level: CapLevel;
      /** The DRAFT watermark was applied. */
      isDraft: boolean;
      /** The regression chapter (the zombie table, plus the AI paragraph when it came) is in the PDF. */
      chapter: boolean;
      /** The prior published version the chapter compares with. */
      priorVersion: string | null;
      /** The AI paragraph: 'ok' it is in the chapter, 'failed' it was asked for and did not come, 'none' it was not asked for. */
      trend: 'ok' | 'failed' | 'none';
      notes: VersionPdfNote[];
    }
  | { ok: false; ver: string; reason: VersionPdfFailureReason; errorKey: MessageKey | null; errorParams?: Params; status?: number; retryable: boolean };

/** Test seams (the defaults are the real browser): where the file goes, the role, the default cover, the model, the severity-sort preference. */
export interface VersionPdfDeps {
  save?: (blob: Blob, filename: string) => void;
  /** Overrides the session's role. */
  role?: SessionRole | null;
  /** The default cover data URL; default: the shared cached `loadDefaultCover()` (`/assets/cover.png`). `null` = none (the PDF then has no cover image, like the legacy page when the fetch failed). */
  loadCover?: () => Promise<string | null>;
  /** The AI model sent to the trend request; default: the selected one of the shell's AI menu. */
  model?: string;
  /** The `chk-severity-sort` checkbox; default: its persisted value (`export-severity-sort-enabled`). */
  severitySort?: boolean;
}

export interface VersionPdf {
  /** Versions running right now. */
  busy: ReadonlySet<string>;
  isBusy: (ver: string) => boolean;
  /** The role may make this PDF (editor or admin). */
  can: boolean;
  /** Runs the whole flow for one version; never rejects. */
  exportVersionPdf: (ver: string) => Promise<VersionPdfOutcome>;
}

const formatMegabytes = (bytes: number): string => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

const isAbort = (e: unknown): boolean => typeof e === 'object' && e !== null && (e as { name?: unknown }).name === 'AbortError';

/** The stored version as the builders want it: `meta` and `findings` always present (an old snapshot may lack either). */
function toStored(raw: VersionDetailRaw): StoredVersionLike {
  return { ...raw, meta: (raw.meta ?? {}) as { [key: string]: unknown }, findings: Array.isArray(raw.findings) ? raw.findings : [] };
}

/** ApiError of reading a stored version / the list -> i18n key. A 404 is "version not found" (the generic map has no copy for it). */
function readErrorKey(e: unknown): MessageKey | null {
  if (isApiError(e) && e.kind === 'notFound') return 'scr.report-live-p7.versionpdf.err.notFound';
  return exportErrorKey(e);
}

export function useVersionPdf(productId: string | null, deps: VersionPdfDeps = {}): VersionPdf {
  const live = useDataMode() === 'live';
  const { exports: port } = useReportPorts();
  const sessionRole = useSession().role;
  const role = deps.role !== undefined ? deps.role : sessionRole;

  // Everything the async runner reads goes through one ref, so `exportVersionPdf` keeps ONE identity.
  const env = useRef({ live, port, role, deps, productId });
  useEffect(() => {
    env.current = { live, port, role, deps, productId };
  });
  const busyRef = useRef<Set<string>>(new Set());
  const controllers = useRef<Set<AbortController>>(new Set());
  const alive = useRef(true);
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());

  useEffect(() => {
    alive.current = true;
    const pending = controllers.current;
    return () => {
      alive.current = false;
      for (const c of pending) c.abort();
      pending.clear();
    };
  }, []);

  const exportVersionPdf = useCallback(async (ver: string): Promise<VersionPdfOutcome> => {
    const { live: isLive, port: p, role: r, deps: d, productId: pid } = env.current;
    const refuse = (reason: VersionPdfFailureReason, errorKey: MessageKey | null, extra: { errorParams?: Params } = {}): VersionPdfOutcome => ({
      ok: false,
      ver,
      reason,
      errorKey,
      ...(extra.errorParams ? { errorParams: extra.errorParams } : {}),
      retryable: false,
    });
    if (!isLive || !pid) return refuse('unavailable', null);
    // A double click: the first run owns the version until it settles.
    if (busyRef.current.has(ver)) return refuse('busy', null);
    if (!roleAtLeast(r, 'editor')) return refuse('forbidden', 'scr.report-live-p7.err.forbidden');

    busyRef.current.add(ver);
    setBusy(new Set(busyRef.current));
    const ctl = new AbortController();
    controllers.current.add(ctl);
    const { signal } = ctl;
    const cancelled = () => signal.aborted || !alive.current;
    const notes: VersionPdfNote[] = [];
    try {
      // 1. The stored version (the one thing that must work).
      const stored = toStored(await getVersion(pid, ver, signal));

      // 2. A major version skips the whole comparison branch (no list call). A minor one lists the versions; a failure only costs the chapter.
      let versions: PlanVersionRow[] | null = null;
      if (planVersionPdf(stored, ver, null).minor) {
        try {
          // Versions are numbered per (product, environment): the prior version is looked for in THIS version's environment only.
          const env = parseVersionKey(ver).environment;
          versions = (await listVersions(pid, signal)).filter((r) => (r.environment ?? '') === env);
        } catch (e) {
          if (cancelled() || isAbort(e)) throw e;
          notes.push('versionsListFailed');
        }
      }

      // 3. The prior published version, then the zombies, then (only with zombies) the AI paragraph.
      const plan = planVersionPdf(stored, ver, versions);
      let prior: StoredVersionLike | null = null;
      let trendText = '';
      let trendAsked = false;
      if (plan.priorVersion) {
        try {
          prior = toStored(await getVersion(pid, versionKey(parseVersionKey(ver).environment, plan.priorVersion), signal));
        } catch (e) {
          if (cancelled() || isAbort(e)) throw e;
          notes.push('priorFetchFailed');
        }
      }
      if (prior) {
        let zombies: ReturnType<typeof versionZombies> = [];
        try {
          zombies = versionZombies(stored, prior);
        } catch {
          // Never blocks: a snapshot the legacy detector cannot read just has no chapter.
        }
        if (zombies.length > 0 && useAiSettings.getState().aiEnabled) {
          trendAsked = true;
          try {
            const model = d.model ?? useAiSettings.getState().model;
            // The foundation builder returns the legacy shape verbatim; `riskScore` is `unknown` there and a number (or null) on the wire.
            const request = buildRegressionTrendBody(stored, prior, zombies, model) as RegressionTrendRequest;
            trendText = (await p.regressionTrend(request, signal)).text || '';
          } catch (e) {
            if (cancelled() || isAbort(e)) throw e;
            // 500 / 501 / 429 / network / over 500 findings: the chapter keeps the table only.
            notes.push('trendFailed');
          }
        }
      }

      // 4. The HTML, from the STORED version only.
      let coverDefault: string | null = null;
      try {
        coverDefault = await (d.loadCover ?? loadDefaultCover)();
      } catch {
        coverDefault = null;
      }
      if (cancelled()) throw new DOMException('aborted', 'AbortError');
      const severitySort = d.severitySort ?? readSeveritySort();
      const built = buildVersionPdfHtml({ stored, ver, versions, prior, trendText, severitySort, coverDefault, fixes: ALL_PDF_FIXES });
      const body = buildPdfBody(built.html, { meta: stored.meta as never });

      // 5. The exact size against the caps (html characters 20 MB, whole body 50 MB): refused here with the real numbers instead of an HTML 413 page.
      const bodyBytes = payloadBytes(body);
      const cap = checkPdfCap(codePointLength(built.html), bodyBytes);
      if (cap.level === 'over') {
        const bodyLimit = cap.reason === 'bodyBytes';
        return refuse('tooLarge', 'scr.report-live-p7.err.tooLargeLocal', { errorParams: { size: formatMegabytes(bodyLimit ? cap.bodyBytes : cap.bytes), max: formatMegabytes(bodyLimit ? cap.bodyMax : cap.max) } });
      }

      // 6. ONE POST with the audit query, then the file under the legacy name.
      const sent = await p.renderPdf({ body, version: { productId: pid, ver } }, signal);
      if (cancelled()) return refuse('aborted', null);
      const name = buildFilename(stored.meta as FileNameMeta, 'pdf');
      (d.save ?? saveBlob)(sent.blob, name);
      return {
        ok: true,
        ver,
        name,
        bytes: sent.blob.size,
        level: cap.level,
        isDraft: built.isDraft,
        chapter: built.chapter,
        priorVersion: built.priorVersion,
        trend: !trendAsked ? 'none' : notes.includes('trendFailed') ? 'failed' : trendText ? 'ok' : 'none',
        notes,
      };
    } catch (e) {
      if (cancelled() || isAbort(e)) return refuse('aborted', null);
      const errorKey = readErrorKey(e);
      if (errorKey === null) return refuse('aborted', null);
      return { ok: false, ver, reason: 'failed', errorKey, ...(isApiError(e) ? { status: e.status } : {}), retryable: isExportRetryable(e) };
    } finally {
      controllers.current.delete(ctl);
      busyRef.current.delete(ver);
      if (alive.current) setBusy(new Set(busyRef.current));
    }
  }, []);

  return useMemo<VersionPdf>(() => ({ busy, isBusy: (ver) => busy.has(ver), can: roleAtLeast(role, 'editor'), exportVersionPdf }), [busy, role, exportVersionPdf]);
}

function readSeveritySort(): boolean {
  try {
    return readExportPrefs(window.localStorage).severitySort;
  } catch {
    return false;
  }
}

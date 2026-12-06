import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { useDataMode } from '../api/dataMode';
import { isApiError } from '../api/errors';
import type { SessionRole } from '../api/domain';
import { roleAtLeast, useSession } from '../api/session';
import type { MessageKey, Params } from '../i18n';
import { buildCsv, type CsvFinding } from '../lib/report/csv';
import {
  buildInteractiveHtmlBody,
  buildJsonConfig,
  buildPdfBody,
  buildXlsxBody,
  buildZipBody,
  checkCap,
  checkPdfCap,
  codePointLength,
  payloadBytes,
  type CapLevel,
} from '../lib/report/exportPayload';
import { buildFilename, type FileNameMeta } from '../lib/report/fileName';
import type { LegacySnapshot } from '../lib/report/legacy';
import { saveBlob } from '../lib/saveBlob';
import { useReportPorts } from './report/ports';

/**
 * EXPORTS domain (Phase 7, F0b): everything the Export step does after the report HTML exists, behind ONE hook so the screens only render.
 *
 *   build body (`lib/report/exportPayload.ts`, whitelists)  ->  exact byte size + 20 MB cap  ->  ONE POST through the export port  ->  `saveBlob` under the
 *   legacy file name (`buildFilename`)  ->  `cspm_has_exported = '1'` after a PDF / ZIP / report-HTML success only (decision D8)  ->  remember the export.
 *
 * It never builds HTML (the builder is `lib/report/html`): `html` is an argument. MOCK mode keeps today's demo: the mock port's timers, NO file is saved and the
 * flag is not written (the mock must never touch the browser's storage or start a download). A busy lock per kind (a double click is ignored), an
 * AbortController aborted on unmount, and a role gate (D5) are part of the hook.
 */

/** Every output the Export step can make. `interactiveHtml` = the server's searchable viewer; `reportHtml` = the report HTML as built in the browser (also the preview's source). */
export type ExportKind = 'pdf' | 'zip' | 'interactiveHtml' | 'xlsx' | 'csv' | 'json' | 'reportHtml' | 'serverSave';

/** D5: the server routes behind these need the `editor` role (a viewer gets 403). CSV, JSON, the preview and the report-HTML download are built in the browser. */
const EDITOR_KINDS: ReadonlySet<ExportKind> = new Set<ExportKind>(['pdf', 'zip', 'interactiveHtml', 'xlsx', 'serverSave']);
export const exportKindNeedsEditor = (kind: ExportKind): boolean => EDITOR_KINDS.has(kind);
/** Can a user with this role make this output? `null` (the session has not answered yet) counts as the closed role. */
export const canExportKind = (kind: ExportKind, role: SessionRole | null): boolean => !exportKindNeedsEditor(kind) || roleAtLeast(role, 'editor');

/** The localStorage key the LEGACY stepper reads (ui.js:277); written after a PDF, ZIP or report-HTML success so the old app at `/` stays truthful. Never cleared. */
export const HAS_EXPORTED_KEY = 'cspm_has_exported';
const FLAG_KINDS: ReadonlySet<ExportKind> = new Set<ExportKind>(['pdf', 'zip', 'reportHtml']);

/* ------------------------------------------------------------------ errors */
const NO_FINDINGS_RE = /no findings/i;

/**
 * ApiError -> i18n key (catalogue `screens-report-live-p7`), `null` for a cancellation (no message). The server's own text is never shown.
 *   400 -> "No findings to export" (XLSX with nothing left after acknowledged ones) or a generic bad request;  403 -> role;  413 -> too large (a JSON answer AND
 *   Flask's HTML page: `api/errors.ts` maps both to `tooLarge`);  429 -> limiter;  500 / 502 / any 5xx -> server;  501 -> not configured;  fetch failed -> network.
 */
export function exportErrorKey(e: unknown): MessageKey | null {
  if (!isApiError(e)) return typeof e === 'object' && e !== null && (e as { name?: unknown }).name === 'AbortError' ? null : 'scr.report-live-p7.err.unknown';
  switch (e.kind) {
    case 'validation':
      return NO_FINDINGS_RE.test(e.message) ? 'scr.report-live-p7.err.noFindings' : 'scr.report-live-p7.err.badRequest';
    case 'forbidden':
      return 'scr.report-live-p7.err.forbidden';
    case 'tooLarge':
      return 'scr.report-live-p7.err.tooLarge';
    case 'rateLimit':
      return 'scr.report-live-p7.err.rateLimit';
    case 'server':
      return 'scr.report-live-p7.err.server';
    case 'notConfigured':
      return 'scr.report-live-p7.err.notConfigured';
    case 'network':
      return 'scr.report-live-p7.err.network';
    default:
      return 'scr.report-live-p7.err.unknown';
  }
}

/** A failure worth a "try again" action: the server or the network hiccuped, or the limiter asked for a pause. The others need a change first (role, size, content). */
export const isExportRetryable = (e: unknown): boolean => isApiError(e) && e.retryable;

/* ------------------------------------------------------------------ what was exported in this session */
/** One finished export. `bytes` = the size of the file saved (the stored JSON for a server save). */
export interface ExportRecord {
  kind: ExportKind;
  /** Wall clock ms. */
  at: number;
  name: string;
  bytes: number;
}

const SESSION_MAX_ENTRIES = 50;
const useExportSession = create<{ last: ExportRecord | null; entries: ExportRecord[] }>(() => ({ last: null, entries: [] }));

/** D8: the last export of this browser session (the Export page's "last export" line). Session memory only: a reload starts empty (the files themselves are the record). */
export const useLastExport = (): ExportRecord | null => useExportSession((s) => s.last);
/** D9: what this session exported, newest first (the history card's live list; the server keeps no per-product list). */
export const useExportHistory = (): readonly ExportRecord[] => useExportSession((s) => s.entries);
/** Test helper / "new report": forget the session's exports. */
export function resetExportSession(): void {
  useExportSession.setState({ last: null, entries: [] });
}
const remember = (record: ExportRecord): void => useExportSession.setState((s) => ({ last: record, entries: [record, ...s.entries].slice(0, SESSION_MAX_ENTRIES) }));

/* ------------------------------------------------------------------ the hook */
export type ExportFailureReason =
  /** The same kind is already running: the click was ignored, nothing was sent. */
  | 'busy'
  /** Role below editor for a server format: nothing was sent. */
  | 'forbidden'
  /** Nothing to export (no findings, or only acknowledged ones for the XLSX): nothing was sent. */
  | 'empty'
  /** Over the 20 MB cap by the exact byte count: refused locally, nothing was sent. */
  | 'tooLarge'
  /** Cancelled (unmount): no message. */
  | 'aborted'
  /** The request failed: `errorKey` says how, `status` / `retryable` help the retry action. */
  | 'failed';

export type ExportOutcome =
  | { ok: true; kind: ExportKind; name: string; bytes: number; requestBytes: number | null; level: CapLevel; serverId?: string }
  | { ok: false; kind: ExportKind; reason: ExportFailureReason; errorKey: MessageKey | null; errorParams?: Params; status?: number; retryable: boolean; requestBytes: number | null };

export interface ExportFailure {
  reason: ExportFailureReason;
  errorKey: MessageKey | null;
  errorParams?: Params;
  status?: number;
  retryable: boolean;
}

/** Test seams (the defaults are the real browser): where the file goes, where the flag goes, the clock, the role. */
export interface ExporterDeps {
  save?: (blob: Blob, filename: string) => void;
  /** `null` = never write the flag. */
  storage?: Pick<Storage, 'setItem'> | null;
  now?: () => number;
  /** Overrides the session's role (tests, a "view as" preview). */
  role?: SessionRole | null;
}

interface PdfInput {
  html: string;
  snapshot: LegacySnapshot;
  /** The PDF of a stored version: audit query `?productId&ver`. */
  version?: { productId: string; ver: string };
  /** DESIGN / TEST hook (`?payload=near|over`): use this size instead of the measured one for the cap check. */
  measuredBytes?: number;
}
interface ZipInput {
  html: string;
  snapshot: LegacySnapshot;
  measuredBytes?: number;
}
interface SnapshotInput {
  snapshot: LegacySnapshot;
  measuredBytes?: number;
}
interface CsvInput {
  findings: ReadonlyArray<CsvFinding>;
  meta: FileNameMeta;
}
interface ReportHtmlInput {
  html: string;
  meta: FileNameMeta;
}

export interface Exporter {
  /** Kinds running right now (a button shows its spinner from this). */
  busy: ReadonlySet<ExportKind>;
  isBusy: (kind: ExportKind) => boolean;
  /** The last failure per kind (cleared by the next attempt of that kind or `clearError`). */
  errors: Readonly<Partial<Record<ExportKind, ExportFailure>>>;
  clearError: (kind: ExportKind) => void;
  /** The effective role may make this output (D5). Server formats need an editor; CSV, JSON, preview and report HTML do not. */
  can: (kind: ExportKind) => boolean;
  exportPdf: (input: PdfInput) => Promise<ExportOutcome>;
  exportZip: (input: ZipInput) => Promise<ExportOutcome>;
  exportInteractiveHtml: (input: SnapshotInput) => Promise<ExportOutcome>;
  exportXlsx: (input: SnapshotInput) => Promise<ExportOutcome>;
  /** Client only: CSV of every finding (acknowledged ones included, with the kind column). */
  exportCsv: (input: CsvInput) => Promise<ExportOutcome>;
  /** Client only: the JSON configuration (`buildSnapshot(doc, 'file')`), pretty-printed; allowed with no findings. */
  exportJson: (input: SnapshotInput) => Promise<ExportOutcome>;
  /** Client only: the report HTML as built in the browser, downloaded. */
  exportReportHtml: (input: ReportHtmlInput) => Promise<ExportOutcome>;
  /** The report state on the server (`state_<id>.json`); `serverId` is in the outcome. Not a download, no flag. */
  saveToServer: (input: SnapshotInput) => Promise<ExportOutcome>;
}

/** What one run needs. `body` (when set) is sent and measured; `send` returns the file. Built lazily so a refused click never pays for the body. */
interface Plan {
  kind: ExportKind;
  meta: FileNameMeta;
  ext: string;
  /** Nothing to export. */
  empty: boolean;
  body?: unknown;
  /** The PDF kind only: html characters (server rule: len(html) <= 20 MB; the body itself only has the global 50 MB cap). Every other kind is counted in body bytes. */
  htmlChars?: number;
  /** Design / test hook (`?payload=`): replaces the measured size of the cap check (html characters for the PDF, body bytes otherwise). */
  measuredBytes?: number | undefined;
  send: (signal: AbortSignal) => Promise<{ blob: Blob; serverId?: string; name?: string }>;
}

const MIME = { csv: 'text/csv;charset=utf-8;', json: 'application/json', html: 'text/html' } as const;
const metaOf = (s: LegacySnapshot): FileNameMeta => s.meta;

export function useExporter(deps: ExporterDeps = {}): Exporter {
  const live = useDataMode() === 'live';
  const { exports: port } = useReportPorts();
  const sessionRole = useSession().role;
  const role = deps.role !== undefined ? deps.role : sessionRole;

  // Everything the async runner reads goes through one ref, so `run` (and every method) keeps ONE identity.
  const env = useRef({ live, port, role, deps });
  useEffect(() => {
    env.current = { live, port, role, deps };
  });
  const busyRef = useRef<Set<ExportKind>>(new Set());
  const controllers = useRef<Set<AbortController>>(new Set());
  const alive = useRef(true);
  const [busy, setBusy] = useState<ReadonlySet<ExportKind>>(() => new Set());
  const [errors, setErrors] = useState<Partial<Record<ExportKind, ExportFailure>>>({});

  useEffect(() => {
    alive.current = true;
    const pending = controllers.current;
    return () => {
      alive.current = false;
      for (const c of pending) c.abort();
      pending.clear();
    };
  }, []);

  const setError = useCallback((kind: ExportKind, failure: ExportFailure | null) => {
    if (!alive.current) return;
    setErrors((prev) => {
      if (failure === null) {
        if (!(kind in prev)) return prev;
        const rest = { ...prev };
        delete rest[kind];
        return rest;
      }
      return { ...prev, [kind]: failure };
    });
  }, []);

  const run = useCallback(
    async (kind: ExportKind, makePlan: () => Plan): Promise<ExportOutcome> => {
      const { live: isLive, role: r, deps: d } = env.current;
      const refuse = (reason: ExportFailureReason, errorKey: MessageKey | null, extra: { errorParams?: Params; requestBytes?: number | null } = {}): ExportOutcome => {
        if (reason !== 'busy' && reason !== 'aborted') setError(kind, { reason, errorKey, ...(extra.errorParams ? { errorParams: extra.errorParams } : {}), retryable: false });
        return { ok: false, kind, reason, errorKey, ...(extra.errorParams ? { errorParams: extra.errorParams } : {}), retryable: false, requestBytes: extra.requestBytes ?? null };
      };
      // A double click: the first run owns the kind until it settles.
      if (busyRef.current.has(kind)) return refuse('busy', null);
      if (!canExportKind(kind, r)) return refuse('forbidden', 'scr.report-live-p7.err.forbidden');

      busyRef.current.add(kind);
      setBusy(new Set(busyRef.current));
      setError(kind, null);
      const ctl = new AbortController();
      controllers.current.add(ctl);
      let requestBytes: number | null = null;
      try {
        const plan = makePlan();
        if (plan.empty) return refuse('empty', 'scr.report-live-p7.err.noFindings');
        let level: CapLevel = 'ok';
        if (plan.body !== undefined) {
          const bodyBytes = payloadBytes(plan.body);
          const isPdf = plan.htmlChars !== undefined;
          requestBytes = isPdf ? bodyBytes : (plan.measuredBytes ?? bodyBytes);
          // PDF: html CHARACTERS against 20 MB and the whole body against Flask's 50 MB (reports.py:108, app.py:259); every other kind: body bytes against 20 MB.
          const pdfCap = isPdf ? checkPdfCap(plan.measuredBytes ?? plan.htmlChars ?? 0, bodyBytes) : null;
          const cap = pdfCap ?? checkCap(requestBytes);
          level = cap.level;
          if (cap.level === 'over') {
            const bodyLimit = pdfCap?.reason === 'bodyBytes';
            const size = pdfCap && bodyLimit ? pdfCap.bodyBytes : cap.bytes;
            const max = pdfCap && bodyLimit ? pdfCap.bodyMax : cap.max;
            return refuse('tooLarge', 'scr.report-live-p7.err.tooLargeLocal', { errorParams: { size: formatMegabytes(size), max: formatMegabytes(max) }, requestBytes });
          }
        }
        const sent = await plan.send(ctl.signal);
        if (ctl.signal.aborted || !alive.current) return refuse('aborted', null, { requestBytes });
        const name = sent.name ?? buildFilename(plan.meta, plan.ext);
        const bytes = sent.blob.size;
        if (isLive && sent.serverId === undefined) {
          (d.save ?? saveBlob)(sent.blob, name);
          if (FLAG_KINDS.has(kind)) {
            const storage = d.storage !== undefined ? d.storage : safeLocalStorage();
            try {
              storage?.setItem(HAS_EXPORTED_KEY, '1');
            } catch {
              /* blocked storage: the legacy stepper just does not light up */
            }
          }
        }
        remember({ kind, at: (d.now ?? Date.now)(), name, bytes });
        return { ok: true, kind, name, bytes, requestBytes, level, ...(sent.serverId !== undefined ? { serverId: sent.serverId } : {}) };
      } catch (e) {
        if (ctl.signal.aborted || !alive.current) return refuse('aborted', null, { requestBytes });
        const errorKey = exportErrorKey(e);
        if (errorKey === null) return refuse('aborted', null, { requestBytes });
        const status = isApiError(e) ? e.status : undefined;
        const retryable = isExportRetryable(e);
        setError(kind, { reason: 'failed', errorKey, ...(status !== undefined ? { status } : {}), retryable });
        return { ok: false, kind, reason: 'failed', errorKey, ...(status !== undefined ? { status } : {}), retryable, requestBytes };
      } finally {
        controllers.current.delete(ctl);
        busyRef.current.delete(kind);
        if (alive.current) setBusy(new Set(busyRef.current));
      }
    },
    [setError],
  );

  return useMemo<Exporter>(() => {
    const portNow = () => env.current.port;
    const settle = (signal: AbortSignal) => portNow().settle?.(signal) ?? Promise.resolve();
    const hasFindings = (s: LegacySnapshot) => s.findings.length > 0;
    return {
      busy,
      isBusy: (kind) => busy.has(kind),
      errors,
      clearError: (kind) => setError(kind, null),
      can: (kind) => canExportKind(kind, role),
      exportPdf: (input) =>
        run('pdf', () => {
          const body = buildPdfBody(input.html, input.snapshot);
          return {
            kind: 'pdf',
            meta: metaOf(input.snapshot),
            ext: 'pdf',
            empty: !hasFindings(input.snapshot) || input.html.length === 0,
            body,
            htmlChars: codePointLength(input.html),
            measuredBytes: input.measuredBytes,
            send: async (signal) => ({ blob: (await portNow().renderPdf({ body, version: input.version }, signal)).blob }),
          };
        }),
      exportZip: (input) =>
        run('zip', () => {
          const body = buildZipBody(input.html, input.snapshot);
          return {
            kind: 'zip',
            meta: metaOf(input.snapshot),
            ext: 'zip',
            empty: !hasFindings(input.snapshot) || input.html.length === 0,
            body,
            measuredBytes: input.measuredBytes,
            send: async (signal) => ({ blob: (await portNow().exportZip(body, signal)).blob }),
          };
        }),
      exportInteractiveHtml: (input) =>
        run('interactiveHtml', () => {
          const body = buildInteractiveHtmlBody(input.snapshot);
          return {
            kind: 'interactiveHtml',
            meta: metaOf(input.snapshot),
            ext: 'html',
            empty: !hasFindings(input.snapshot),
            body,
            measuredBytes: input.measuredBytes,
            send: async (signal) => ({ blob: (await portNow().exportHtml(body, signal)).blob }),
          };
        }),
      exportXlsx: (input) =>
        run('xlsx', () => {
          const body = buildXlsxBody(input.snapshot);
          return {
            kind: 'xlsx',
            meta: metaOf(input.snapshot),
            ext: 'xlsx',
            // The server answers 400 "No findings to export" when only acknowledged findings are left: refuse before sending.
            empty: body.findings.length === 0,
            body,
            measuredBytes: input.measuredBytes,
            send: async (signal) => ({ blob: (await portNow().exportXlsx(body, signal)).blob }),
          };
        }),
      exportCsv: (input) =>
        run('csv', () => ({
          kind: 'csv',
          meta: input.meta,
          ext: 'csv',
          empty: input.findings.length === 0,
          send: async (signal) => {
            await settle(signal);
            return { blob: new Blob([buildCsv(input.findings)], { type: MIME.csv }) };
          },
        })),
      exportJson: (input) =>
        run('json', () => ({
          kind: 'json',
          meta: metaOf(input.snapshot),
          ext: 'json',
          empty: false,
          send: async (signal) => {
            await settle(signal);
            return { blob: new Blob([JSON.stringify(buildJsonConfig(input.snapshot), null, 2)], { type: MIME.json }) };
          },
        })),
      exportReportHtml: (input) =>
        run('reportHtml', () => ({
          kind: 'reportHtml',
          meta: input.meta,
          ext: 'html',
          empty: input.html.length === 0,
          send: async (signal) => {
            await settle(signal);
            return { blob: new Blob([input.html], { type: MIME.html }) };
          },
        })),
      saveToServer: (input) =>
        run('serverSave', () => {
          const body = buildJsonConfig(input.snapshot);
          return {
            kind: 'serverSave',
            meta: metaOf(input.snapshot),
            ext: 'json',
            empty: false,
            send: async (signal) => {
              const saved = await portNow().saveState(body, signal);
              // `bytes` of the record = the stored JSON; the id and the server's file name are the proof of the save.
              return { blob: new Blob([JSON.stringify(body)], { type: MIME.json }), serverId: saved.id, name: saved.filename };
            },
          };
        }),
    };
  }, [busy, errors, role, run, setError]);
}

/** `24.3 MB` (binary megabytes, one decimal, locale-neutral: the number goes into a sentence in the user's language). */
const formatMegabytes = (bytes: number): string => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

function safeLocalStorage(): Pick<Storage, 'setItem'> | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

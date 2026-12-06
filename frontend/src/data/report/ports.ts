import { useMemo } from 'react';
import { adaptDuplicates } from '../../api/adapters';
import { pickByMode, useDataMode } from '../../api/dataMode';
import type { DuplicateDetection } from '../../api/domain';
import type { DownloadedFile } from '../../api/client';
import {
  deleteMemoryEntry,
  detectDuplicates,
  exportHtml,
  exportXlsx,
  exportZip,
  generateExecSummary,
  generateKeyTopics,
  generateRegressionTrend,
  getMemory,
  renderPdf,
  saveStateJson,
  suggestText,
  summarizeRemediation,
  upsertMemoryEntry,
} from '../../api/endpoints';
import { ApiError } from '../../api/errors';
import type { ApiMemorySource, ExecSummaryFindingInput, ExportHtmlRequest, ExportXlsxRequest, ExportZipRequest, RegressionTrendRequest, RenderPdfRequest, RenderPdfVersionRef } from '../../api/types';
import { memoryEntriesToList, type MemoryListEntry } from '../../lib/report/memoryMatch';
import { mockReportPorts } from '../../mocks/reportPorts';

/** Longest text `POST /api/suggest` accepts (backend/routes/ai.py). */
export const SUGGEST_MAX_CHARS = 5000;

/**
 * PORTS: everything the report workspace needs from the outside world, as small interfaces. The workspace and the report
 * store never call `fetch` or an endpoint function directly: they get a `ReportPorts` from `useReportPorts()` (mock in mock
 * mode, live in live mode), so a screen test can pass its own and mock mode can never reach the network.
 *
 * STABLE CONTRACT: packages D (memory), E (AI) and F (duplicates) complete the LIVE implementations behind these interfaces
 * (error mapping, throttling, retries, rollback sequencing live in their packages: `data/throttle.ts` is the shared tool);
 * they must NOT change a signature without telling the Foundation owner. Every method may reject with an `ApiError`
 * (`api/errors.ts`); the AI ones classify it with `aiIssue(e)` (`api/serverErrors.ts`).
 */

/* ------------------------------------------------------------------ memory (package D) */
export type MemorySource = ApiMemorySource;

export interface MemoryWrite {
  subscription: string;
  title: string;
  reason: string;
  source: MemorySource;
  /** Stable rule id (`<queryType>|<rule id>`): the next scan matches by it even if the title changes. */
  ruleKey?: string | undefined;
}

export type MemoryRemoveMarker = 'stale_dropped' | 'consumed';

export interface MemoryRemove {
  subscription: string;
  title: string;
  ruleKey?: string | undefined;
  /** Pipeline fan-out only: also clear the sibling entries of the same rule (legacy `clear_siblings`). */
  clearSiblings?: boolean | undefined;
  /**
   * The system marker of an automatic removal (`?reason=...`, the server audits it): `stale_dropped` = the stale-memory strip drops an entry that matched nothing at
   * scan time; `consumed` = the Wiz import used a temporary exception entry up (`exception.temporary_consumed`: a temp exception lives for ONE report).
   */
  marker?: MemoryRemoveMarker | undefined;
}

export interface MemoryPort {
  /** One POST per contributing subscription (the caller loops, throttled). Upserts. */
  write(productId: string, input: MemoryWrite, signal?: AbortSignal): Promise<void>;
  /** One DELETE per subscription. */
  remove(productId: string, input: MemoryRemove, signal?: AbortSignal): Promise<void>;
  /** The product's memory as the matcher's list (`lib/report/memoryMatch.ts`); also the snapshot a temporary action rolls back to. */
  list(productId: string, signal?: AbortSignal): Promise<MemoryListEntry[]>;
}

/* ------------------------------------------------------------------ AI (package E) */
export interface AiImproveInput {
  text: string;
  /** What the text is (the legacy form sends the field label; exception dialogs send `exception_reason`). A prompt hint only. */
  field: string;
  model?: string | undefined;
}
export interface AiRemediationInput {
  text: string;
  title?: string | undefined;
  description?: string | undefined;
  model?: string | undefined;
}

export interface AiPort {
  /** `POST /api/suggest`: the improved text. */
  improve(input: AiImproveInput, signal?: AbortSignal): Promise<string>;
  /** `POST /api/summarize-remediation`: a one-paragraph summary of the remediation steps (what the legacy enrichment unshifts into `recs`). */
  summarizeRemediation(input: AiRemediationInput, signal?: AbortSignal): Promise<string>;
  /** `POST /api/generate-exec-summary` (max 500 findings per call). */
  execSummary(input: { findings: ExecSummaryFindingInput[]; client?: string | undefined; model?: string | undefined }, signal?: AbortSignal): Promise<string>;
  /** `POST /api/generate-key-topics`: ONE string (the server does not return an array). */
  keyTopics(input: { findings: Array<{ title: string; severity: string }>; client?: string | undefined; model?: string | undefined }, signal?: AbortSignal): Promise<string>;
}

/* ------------------------------------------------------------------ duplicates (package F) */
export interface DuplicatesPort {
  /**
   * Analyses the product's newest DRAFT else newest PUBLISHED snapshot (NOT the working report: pairs go stale after edits, match by id).
   * `confirmed: true` answers the "category over 150 findings" confirmation.
   */
  detect(productId: string, opts?: { confirmed?: boolean; signal?: AbortSignal }): Promise<DuplicateDetection>;
}

/* ------------------------------------------------------------------ exports (Phase 7, F0b) */
/** What the server answers to `saveState`: the id (12 hex) and the stored file name `state_<id>.json`. The server names the file; the client cannot choose. */
export interface ExportSaveResult {
  id: string;
  filename: string;
}
/** The AI paragraph of the regression chapter / Review preview. */
export interface RegressionTrendResult {
  text: string;
  model: string;
}
export interface PdfRenderInput {
  body: RenderPdfRequest;
  /** The PDF of a STORED version: audit query `?productId&ver` (both or neither). */
  version?: RenderPdfVersionRef | undefined;
}

/**
 * The server-built exports. Bodies are built by `lib/report/exportPayload.ts` (whitelists); a port call is exactly one request (retry, busy locks,
 * the 20 MB cap check, saving the file and `cspm_has_exported` are the caller's job: `data/exports.ts`). Every method may reject with an `ApiError`
 * (`api/errors.ts`; classify with `exportErrorKey`). All of them need the `editor` role (a viewer gets 403) and count toward the limiter (30 / 60 s).
 */
export interface ExportPort {
  /** `POST /api/render-pdf`: the PDF bytes (the server also keeps a copy in `output/`). */
  renderPdf(input: PdfRenderInput, signal?: AbortSignal): Promise<DownloadedFile>;
  /** `POST /api/export-zip`: `report.pdf` + `findings.json`. */
  exportZip(body: ExportZipRequest, signal?: AbortSignal): Promise<DownloadedFile>;
  /** `POST /api/export/html`: the interactive HTML report. */
  exportHtml(body: ExportHtmlRequest, signal?: AbortSignal): Promise<DownloadedFile>;
  /** `POST /api/export/xlsx`: the findings workbook. */
  exportXlsx(body: ExportXlsxRequest, signal?: AbortSignal): Promise<DownloadedFile>;
  /** `POST /api/generate-regression-trend` (each list at most 500). */
  regressionTrend(input: RegressionTrendRequest, signal?: AbortSignal): Promise<RegressionTrendResult>;
  /** `POST /api/upload-state` with the snapshot as a raw JSON body. */
  saveState(snapshot: unknown, signal?: AbortSignal): Promise<ExportSaveResult>;
  /**
   * MOCK ONLY. A pause that stands in for the server round trip of a format built in the browser (CSV, JSON, report HTML), so the demo shows the same
   * "working" state as today. The live port has none: those formats are instant.
   */
  settle?(signal?: AbortSignal): Promise<void>;
}

export interface ReportPorts {
  memory: MemoryPort;
  ai: AiPort;
  duplicates: DuplicatesPort;
  exports: ExportPort;
}

/* ------------------------------------------------------------------ live implementations (thin: D / E / F complete them) */
export const liveMemoryPort: MemoryPort = {
  write: async (productId, input) => {
    await upsertMemoryEntry(productId, { subscription: input.subscription, title: input.title, reason: input.reason, source: input.source, ...(input.ruleKey ? { rule_key: input.ruleKey } : {}) });
  },
  remove: async (productId, input) => {
    await deleteMemoryEntry(productId, { subscription: input.subscription, title: input.title, ...(input.ruleKey ? { rule_key: input.ruleKey } : {}), ...(input.clearSiblings ? { clear_siblings: true } : {}) }, input.marker);
  },
  list: async (productId, signal) => memoryEntriesToList((await getMemory(productId, signal)).entries),
};

/** The input problems the server answers with a 400 (blank text, over 5000 characters, 0 or over 500 findings): refused first, the same ApiError shape. */
const invalid = (message: string): ApiError => new ApiError({ status: 400, kind: 'validation', message });
const withModel = (model: string | undefined): { model?: string } => (model?.trim() ? { model: model.trim() } : {});

/**
 * LIVE AI port (package E). Texts are trimmed, input the server would refuse never leaves the browser, the model is optional (the server
 * falls back to its default for an unknown one). Failures are plain `ApiError`s: classify with `aiIssue`, message with `aiErrorMessageKey`.
 * Retry / backoff / the calls-per-minute budget are the CALLERS' job (`data/aiEnrich.ts`): a port call is exactly one request.
 */
export const liveAiPort: AiPort = {
  improve: async (input, signal) => {
    const text = input.text.trim();
    if (!text) throw invalid('No text provided');
    if (text.length > SUGGEST_MAX_CHARS) throw invalid('Text too long');
    return (await suggestText({ text, field: input.field, ...withModel(input.model) }, signal)).suggestion;
  },
  summarizeRemediation: async (input, signal) => {
    const text = input.text.trim();
    const title = (input.title ?? '').trim();
    if (!text && !title) throw invalid('No text provided');
    const description = (input.description ?? '').trim();
    return (await summarizeRemediation({ text, ...(title ? { title } : {}), ...(description ? { description } : {}), ...withModel(input.model) }, signal)).summary;
  },
  execSummary: async (input, signal) => {
    if (input.findings.length === 0 || input.findings.length > 500) throw invalid('findings must contain between 1 and 500 findings');
    return (await generateExecSummary({ findings: input.findings, ...(input.client ? { client: input.client } : {}), ...withModel(input.model) }, signal)).summary;
  },
  keyTopics: async (input, signal) => {
    if (input.findings.length === 0) throw invalid('findings must not be empty');
    return (await generateKeyTopics({ findings: input.findings, ...(input.client ? { client: input.client } : {}), ...withModel(input.model) }, signal)).topics;
  },
};

export const liveDuplicatesPort: DuplicatesPort = {
  detect: async (productId, opts = {}) => adaptDuplicates(await detectDuplicates(productId, opts.confirmed === true, opts.signal)),
};

/** The server refuses more than 500 entries per list of the trend request (400); the port refuses first, with the same ApiError shape. */
export const REGRESSION_TREND_MAX_ITEMS = 500;

export const liveExportPort: ExportPort = {
  renderPdf: (input, signal) => renderPdf(input.body, input.version, signal),
  exportZip: (body, signal) => exportZip(body, signal),
  exportHtml: (body, signal) => exportHtml(body, signal),
  exportXlsx: (body, signal) => exportXlsx(body, signal),
  regressionTrend: async (input, signal) => {
    const { prev_snapshot_data: prev, curr_findings: curr, zombies } = input;
    if (prev.findings.length > REGRESSION_TREND_MAX_ITEMS || curr.length > REGRESSION_TREND_MAX_ITEMS || zombies.length > REGRESSION_TREND_MAX_ITEMS) throw invalid('a list holds more than 500 entries');
    const model = input.model?.trim();
    const res = await generateRegressionTrend({ prev_snapshot_data: prev, curr_findings: curr, zombies, ...(model ? { model } : {}) }, signal);
    return { text: res.trend_text, model: res.model };
  },
  saveState: (snapshot, signal) => saveStateJson(snapshot, signal),
};

export const liveReportPorts: ReportPorts = { memory: liveMemoryPort, ai: liveAiPort, duplicates: liveDuplicatesPort, exports: liveExportPort };

/** The ports of the current data mode (both objects are module constants: hook order and identity never depend on anything). */
export function useReportPorts(): ReportPorts {
  const mode = useDataMode();
  return useMemo(() => pickByMode(mode, mockReportPorts, liveReportPorts), [mode]);
}

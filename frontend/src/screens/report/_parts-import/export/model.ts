import { LIBRARY_FILES, SEVERITY_RANK, countByState, type Finding, type LibraryKind } from '../../../../mocks';
import type { ReportFacts } from '../../../_lib/useReportFacts';

export type PdfLang = 'he' | 'en';

/** An output the server stored. Only what `GET /api/list-outputs` returns (name, size, type): no date, no retention (decision 3b). */
export interface ExportEntry {
  id: string;
  name: string;
  kind: LibraryKind;
  sizeBytes: number;
}

/** The three options the PDF generator reads (`buildReportHtml({ severitySort })`, the Golden 5 injection, and the report language). */
export interface PdfOptions {
  golden5: boolean;
  severitySort: boolean;
  lang: PdfLang;
}

/**
 * Pages and size are a rough estimate from the report content (the real number needs a render). Acknowledged findings are
 * left out of the PDF; excluded (kind exclude / temporary) findings stay in as FULL cards with an exception banner.
 */
export function estimatePdf(opts: PdfOptions, report: readonly Finding[]): { pages: number; sizeBytes: number; findings: number } {
  const states = countByState(report);
  const findings = report.length - states.acknowledged;
  if (findings === 0) return { pages: 0, sizeBytes: 0, findings: 0 };
  const pages = 4 + Math.ceil(findings * 0.3) + (opts.golden5 ? 1 : 0);
  return { pages, sizeBytes: pages * 168_000, findings };
}

/** File-name stem of every output of the report: `<product>-<version>` (`cspm` stands in while no product is chosen). */
export const reportStem = (r: Pick<ReportFacts, 'productId' | 'version'>): string => `${r.productId || 'cspm'}-${r.version}`;

export const pdfName = (lang: PdfLang, r: Pick<ReportFacts, 'productId' | 'version' | 'status'>): string => `${reportStem(r)}${r.status === 'draft' ? '-draft' : ''}-report-${lang}.pdf`;

/**
 * The Golden 5 chapter exactly as the builder picks it (`buildGolden5Html` in export.js): the first five NON-excepted findings
 * by severity, stable order inside a severity. It takes no input, so the UI shows this list read-only (no pin / reorder /
 * exclude). Titles are cut at 80 characters in the PDF.
 */
export function golden5Preview(report: readonly Finding[]): Array<{ id: string; title: string; severity: Finding['severity'] }> {
  return report
    .map((f, i) => ({ f, i }))
    .filter(({ f }) => f.state === 'normal')
    .sort((a, b) => SEVERITY_RANK[a.f.severity] - SEVERITY_RANK[b.f.severity] || a.i - b.i)
    .slice(0, 5)
    .map(({ f }) => ({ id: f.id, title: f.title.length > 80 ? `${f.title.slice(0, 77)}...` : f.title, severity: f.severity }));
}

/**
 * Outputs of the current product in the history card. The server only stores the PDF in `output/` (ZIP, HTML, XLSX, CSV and
 * JSON are streamed to the browser and never kept), and the list endpoint has no date, so the seed is matched by file-name prefix.
 */
export function seedHistory(r: Pick<ReportFacts, 'live' | 'productId'>): ExportEntry[] {
  // The live app lists the server's outputs in Phase 7; until then the history starts empty (never the fixture files).
  if (r.live) return [];
  return LIBRARY_FILES.filter((f) => f.origin === 'generated' && f.kind === 'pdf' && f.name.startsWith(`${r.productId}-`)).map((f) => ({ id: f.id, name: f.name, kind: f.kind, sizeBytes: f.sizeBytes }));
}

export type PreviewPage = 'cover' | 'summary' | 'findings';
export const PREVIEW_PAGES: readonly PreviewPage[] = ['cover', 'summary', 'findings'];

/* ------------------------------------------------------------------ request size and server errors */
/** The body cap of the export routes (`MAX_CONTENT_LENGTH` of render-pdf, export-zip, export/html, export/xlsx): 20 MB, answered with 413. */
export const MAX_EXPORT_BYTES = 20 * 1024 * 1024;
/** From this share of the cap the page warns before the server refuses (evidence images are embedded as base64 and dominate the size). */
export const WARN_EXPORT_BYTES = Math.round(MAX_EXPORT_BYTES * 0.75);

/** Rough size of the request body the export sends: the report HTML with its embedded evidence images. */
export function estimatePayloadBytes(findings: number): number {
  return 400_000 + findings * 38_000;
}

export type PayloadLevel = 'ok' | 'near' | 'over';
export const payloadLevel = (bytes: number): PayloadLevel => (bytes > MAX_EXPORT_BYTES ? 'over' : bytes >= WARN_EXPORT_BYTES ? 'near' : 'ok');

/** HTTP statuses the export routes answer with (reports.py): 400 no findings / bad body, 403 not an editor, 413 body over 20 MB, 500 server failure. */
export const EXPORT_ERROR_STATUSES = [400, 403, 413, 500] as const;
export type ExportErrorStatus = (typeof EXPORT_ERROR_STATUSES)[number];

/** `?fail=403` (design and test hook) simulates that status for every server format; `?pdf=fail` is the old spelling of a 500. */
export function forcedStatus(params: URLSearchParams): ExportErrorStatus | null {
  if (params.get('pdf') === 'fail') return 500;
  const raw = Number(params.get('fail'));
  return (EXPORT_ERROR_STATUSES as readonly number[]).includes(raw) ? (raw as ExportErrorStatus) : null;
}

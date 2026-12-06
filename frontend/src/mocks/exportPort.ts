import { ApiError, kindOfStatus } from '../api/errors';
import type { ExportPort } from '../data/report/ports';

/**
 * MOCK implementation of the export port (Phase 7, F0b): no network, deterministic synthetic bytes, and the TIMERS the Export screen had before it was wired
 * (`Export.tsx` PDF_MS, `FormatsCard.tsx` DOWNLOAD_MS, `HistoryCard.tsx` server save), so the existing mock-mode tests keep their behaviour.
 *
 * Failure hook: the screens' `?pdf=fail` / `?fail=400|403|413|500` query parameters are read by the SCREEN (the router owns the URL); it hands the status to
 * `setMockExportFailure`, and every server-built format then rejects with that status after its timer, exactly like the old simulated failure. The
 * `?payload=near|over` hook is a size simulation for the screen's cap banner (`useExporter` takes a `measuredBytes` override for it).
 */
export const MOCK_PDF_MS = 1800;
export const MOCK_DOWNLOAD_MS = 1100;
export const MOCK_SAVE_MS = 800;
export const MOCK_TREND_MS = 900;

let forcedFailure: number | null = null;

/** The HTTP status every server-built mock export rejects with; `null` = succeed. Reset it when the screen unmounts or the URL hook changes. */
export function setMockExportFailure(status: number | null): void {
  forcedFailure = status;
}
export const getMockExportFailure = (): number | null => forcedFailure;

/** An abortable pause (an aborted wait rejects with an `AbortError` like `fetch`). */
const after = <T,>(ms: number, value: () => T, signal?: AbortSignal): Promise<T> =>
  new Promise((resolve, reject) => {
    const abort = () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
    if (signal?.aborted) return abort();
    const id = setTimeout(() => {
      try {
        resolve(value());
      } catch (e) {
        reject(e);
      }
    }, ms);
    signal?.addEventListener('abort', () => (clearTimeout(id), abort()), { once: true });
  });

const failureMessage = (status: number): string =>
  status === 400 ? 'No findings to export' : status === 403 ? 'Forbidden' : status === 413 ? 'Request body too large (max 20 MB)' : 'Export failed';

const file = (content: string, type: string, filename: string) => (): { blob: Blob; filename: string; contentType: string } => {
  if (forcedFailure !== null) throw new ApiError({ status: forcedFailure, kind: kindOfStatus(forcedFailure), message: failureMessage(forcedFailure) });
  return { blob: new Blob([content], { type }), filename, contentType: type };
};

export const mockExportPort: ExportPort = {
  renderPdf: (_input, signal) => after(MOCK_PDF_MS, file('%PDF-1.4\n% synthetic mock report\n', 'application/pdf', 'mock-report.pdf'), signal),
  exportZip: (_body, signal) => after(MOCK_DOWNLOAD_MS, file('PK synthetic mock bundle', 'application/zip', 'mock-report.zip'), signal),
  exportHtml: (_body, signal) => after(MOCK_DOWNLOAD_MS, file('<!doctype html><title>mock interactive report</title>', 'text/html', 'mock-report.html'), signal),
  exportXlsx: (_body, signal) =>
    after(MOCK_DOWNLOAD_MS, file('PK synthetic mock workbook', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'mock-findings.xlsx'), signal),
  regressionTrend: (_input, signal) => after(MOCK_TREND_MS, () => ({ text: 'Synthetic trend: the same findings as the baseline remain open.', model: 'mock' }), signal),
  saveState: (_snapshot, signal) =>
    after(
      MOCK_SAVE_MS,
      () => {
        // The server's id: 12 lowercase hex characters (`uuid4().hex[:12]`), the file `state_<id>.json`.
        const id = Date.now().toString(16).padStart(12, '0').slice(-12);
        return { id, filename: `state_${id}.json` };
      },
      signal,
    ),
  settle: (signal) => after(MOCK_DOWNLOAD_MS, () => undefined, signal),
};

import { buildReportHtml, injectGolden5, toReportInput, type PdfFixes, type ReportFinding, type ReportSnapshotLike } from '../../../../lib/report/html';
import { codePointLength } from '../../../../lib/report/exportPayload';

/**
 * Export step, LIVE: the report HTML as the legacy click handlers built it, from the working report's `render` snapshot. Pure (no React).
 *
 *   PDF and ZIP   `buildReportHtml({ severitySort })` (NO `isDraft`), then the Golden 5 chapter when the option is on (decision D14: ZIP exactly as PDF)
 *   preview and   `buildReportHtml({ isDraft, severitySort })`, NEVER Golden 5 (legacy: only the PDF and ZIP handlers inject it); `isDraft` only when the
 *   report HTML    loaded version is a draft (decision D7)
 *
 * The language is `meta.reportLang` of the snapshot (the same value the language option writes).
 */
export type HtmlKind = 'pdf' | 'preview';

export interface BuiltReport {
  html: string;
  /** Characters the way the server counts them (`len(html)` in `render-pdf`). */
  chars: number;
  /** The findings the builder saw (the Golden 5 list is picked from these). */
  findings: ReportFinding[];
}

export interface BuildOptions {
  kind: HtmlKind;
  golden5: boolean;
  severitySort: boolean;
  /** The loaded version is a draft (only the preview kind prints the watermark). */
  loadedDraft: boolean;
  /** The default cover data URL, or null (see `data/defaultCover.ts`). */
  coverDefault: string | null;
  /** The flag-gated output changes (`PdfFixes`); absent = the legacy output (the golden tests). The app passes `ALL_PDF_FIXES`. */
  fixes?: PdfFixes;
}

export function buildExportHtml(snapshot: ReportSnapshotLike, o: BuildOptions): BuiltReport {
  const input = toReportInput(snapshot, { coverDefault: o.coverDefault });
  let html = buildReportHtml(input, { isDraft: o.kind === 'preview' && o.loadedDraft, severitySort: o.severitySort, fixes: o.fixes });
  if (o.kind === 'pdf' && o.golden5) html = injectGolden5(html, input.findings);
  return { html, chars: codePointLength(html), findings: input.findings };
}

/**
 * Resolves after the browser had the chance to paint: the busy state is on screen BEFORE a big report (3,000 findings) is built, so the click never freezes
 * the first frame. `requestAnimationFrame` then a zero timeout (the canonical "after paint" trick); a plain timeout where there is no animation frame.
 */
export function yieldToPaint(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(resolve, 0));
    else setTimeout(resolve, 0);
  });
}

/** How long the new tab may keep reading the Blob URL before it is released. */
const BLOB_URL_LIFETIME_MS = 60_000;

/**
 * Opens report HTML in a new tab through a Blob URL (no `document.write`, decision D13). Returns false when the browser blocked the window (the caller
 * offers the download instead). No `noopener` feature: it makes `window.open` return null even when the tab opened; the opener link is cut by hand.
 */
export function openHtmlInNewTab(html: string): boolean {
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  const win = window.open(url, '_blank');
  if (!win) {
    URL.revokeObjectURL(url);
    return false;
  }
  try {
    win.opener = null;
  } catch {
    /* cross-origin access refused: nothing to cut */
  }
  setTimeout(() => URL.revokeObjectURL(url), BLOB_URL_LIFETIME_MS);
  return true;
}

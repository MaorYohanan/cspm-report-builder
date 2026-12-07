import { useCallback, useEffect, useRef, useState } from 'react';
import { useDataMode } from '../../../../api/dataMode';
import { useReportDoc, useReportDocStore } from '../../../../data/report';
import { loadDefaultCover } from '../../../../data/defaultCover';
import { buildPdfBody, buildZipBody, checkCap, checkPdfCap, payloadBytes, type CapCheck, type PdfCapCheck } from '../../../../lib/report/exportPayload';
import { ALL_PDF_FIXES } from '../../../../lib/report/html';
import type { LegacySnapshot } from '../../../../lib/report/legacy';
import type { SnapshotPurpose } from '../../../../lib/report/snapshot';
import { useRiskLabel } from '../../../_lib/useRiskAuto';
import { useReportFacts } from '../../../_lib/useReportFacts';
import { buildExportHtml, type BuiltReport, type HtmlKind } from './reportBuild';

/**
 * What the Export step needs from the working report, in ONE place (Phase 7, package D):
 *  - `snapshot(purpose)`: the legacy snapshot of the report the data layer builds its request bodies from (`render` for PDF / ZIP / HTML / XLSX / CSV,
 *    `file` for the JSON configuration). MOCK mode reads the seeded mock document, so the mock demo stays on its own data.
 *  - `getHtml(kind)`: the report HTML (see `reportBuild.ts`), memoised per report revision and option set. MOCK mode returns a stub (the mock port never
 *    reads it) so a mock page never builds a real report.
 *  - `measure`: the EXACT size of the request the PDF would send, from the built HTML and the real body (`checkPdfCap`), measured shortly after the page
 *    settles so it never blocks the first paint. It follows every edit and every option change.
 */
export interface ExportReportOptions {
  golden5: boolean;
  severitySort: boolean;
  /** No findings: nothing is built or measured. */
  enabled: boolean;
}

export interface ExportMeasure {
  /** `off` (mock mode or nothing to export), `measuring` (the figure of the previous state is stale), `ready`. */
  status: 'off' | 'measuring' | 'ready';
  cap: PdfCapCheck | null;
  /** The ZIP request (html + findings, the biggest of ZIP / interactive HTML / XLSX): bytes against the 20 MB the server accepts. */
  zip: CapCheck | null;
}

export interface ExportReport {
  live: boolean;
  /** The loaded product version is a draft (decision D7: the watermark of the preview). */
  loadedDraft: boolean;
  snapshot: (purpose: Extract<SnapshotPurpose, 'render' | 'file'>) => LegacySnapshot;
  getHtml: (kind: HtmlKind) => Promise<BuiltReport>;
  measure: ExportMeasure;
}

const MOCK_BUILT: BuiltReport = { html: '<!doctype html><title>mock report</title>', chars: 41, findings: [] };
/** Settling time before the size is measured: an option toggled twice or an edit burst measures once. */
const MEASURE_DELAY_MS = 120;
const CACHE_ENTRIES = 3;

export function useExportReport(options: ExportReportOptions): ExportReport {
  const live = useDataMode() === 'live';
  const store = useReportDocStore();
  // Subscribes (a report edit re-renders the page, the measure follows) and hydrates the document of the current mode.
  const rev = useReportDoc((s) => s.rev);
  const loadedStatus = useReportDoc((s) => s.ctx.loaded?.status ?? null);
  const facts = useReportFacts();
  const riskLabel = useRiskLabel();
  const loadedDraft = live ? loadedStatus === 'draft' : facts.status === 'draft';

  const latest = useRef({ live, options, riskLabel });
  useEffect(() => {
    latest.current = { live, options, riskLabel };
  });
  const cache = useRef(new Map<string, BuiltReport>());

  const snapshot = useCallback<ExportReport['snapshot']>((purpose) => store.getState().snapshot(purpose, { riskLabel: latest.current.riskLabel }), [store]);

  const getHtml = useCallback(
    async (kind: HtmlKind): Promise<BuiltReport> => {
      if (!latest.current.live) return MOCK_BUILT;
      // The cover is awaited FIRST: the document is read after it, so the HTML always matches the revision it is cached under.
      const coverDefault = await loadDefaultCover();
      const { options: o } = latest.current;
      const s = store.getState();
      const loadedDraftNow = s.ctx.loaded?.status === 'draft';
      const key = [kind, s.rev, o.golden5, o.severitySort, kind === 'preview' && loadedDraftNow, coverDefault !== null].join('|');
      const hit = cache.current.get(key);
      if (hit) return hit;
      const built = buildExportHtml(snapshot('render'), { kind, golden5: o.golden5, severitySort: o.severitySort, loadedDraft: loadedDraftNow, coverDefault, fixes: ALL_PDF_FIXES });
      cache.current.set(key, built);
      while (cache.current.size > CACHE_ENTRIES) {
        const oldest = cache.current.keys().next().value;
        if (oldest === undefined) break;
        cache.current.delete(oldest);
      }
      return built;
    },
    [store, snapshot],
  );

  // The exact request size. Keyed by what changes the HTML; the figure is only shown while its key is the current one.
  const measureKey = `${rev}|${options.golden5}|${options.severitySort}|${riskLabel}`;
  const [measured, setMeasured] = useState<{ key: string; cap: PdfCapCheck; zip: CapCheck } | null>(null);
  const measuring = live && options.enabled;
  useEffect(() => {
    if (!measuring) return;
    let cancelled = false;
    const id = setTimeout(() => {
      void (async () => {
        const built = await getHtml('pdf');
        if (cancelled) return;
        const snap = snapshot('render');
        setMeasured({ key: measureKey, cap: checkPdfCap(built.chars, payloadBytes(buildPdfBody(built.html, snap))), zip: checkCap(payloadBytes(buildZipBody(built.html, snap))) });
      })().catch(() => {
        /* the measurement is advisory: the click builds (and checks) the real request again */
      });
    }, MEASURE_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [measuring, measureKey, getHtml, snapshot]);

  const fresh = measuring && measured?.key === measureKey;
  const measure: ExportMeasure = !measuring ? { status: 'off', cap: null, zip: null } : fresh && measured ? { status: 'ready', cap: measured.cap, zip: measured.zip } : { status: 'measuring', cap: null, zip: null };

  return { live, loadedDraft, snapshot, getHtml, measure };
}

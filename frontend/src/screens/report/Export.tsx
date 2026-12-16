import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useExporter, useExportHistory } from '../../data/exports';
import { useHrefFor } from '../../app/hrefFor';
import { useI18n } from '../../i18n';
import { Badge, Banner, SeverityBadge, Skeleton } from '../../kit/data';
import { setMockExportFailure } from '../../mocks/exportPort';
import { Button, SegmentedControl, Switch } from '../../kit/forms';
import { Icon, LinkButton } from '../../kit/layout';
import { toast } from '../../kit/overlays';
import { ReportLayout, SAVE_VERSION_ID } from '../_layouts';
import { StateGate, useExportOptions, useReportFindings, useScreenState } from '../_lib';
import { useReportFacts } from '../_lib/useReportFacts';
import { FormatsCard } from './_parts-import/export/FormatsCard';
import { HistoryCard, ServerCard } from './_parts-import/export/HistoryCard';
import { ExportPages } from './_parts-import/export/ExportPages';
import { estimatePayloadBytes, estimatePdf, failureText, forcedStatus, golden5List, MAX_EXPORT_BYTES, payloadLevel, pdfName, seedHistory, type ExportEntry, type PdfLang, type PreviewPage } from './_parts-import/export/model';
import { PreviewDialog, ReportPreviewDialog } from './_parts-import/export/PaperPreview';
import { openHtmlInNewTab, yieldToPaint, type HtmlKind } from './_parts-import/export/reportBuild';
import { useExportReport } from './_parts-import/export/useExportReport';
import { VersionCard } from './_parts-import/export/VersionCard';
import { formatBytes } from './_parts-import/shared/format';
import { Glyph } from './_parts-import/shared/icons';
import { useRetry } from './_parts-import/shared/useRetry';

function ExportSkeleton() {
  const { t } = useI18n();
  return (
    <div role="status" aria-busy="true" aria-label={t('scr.state.loading')} className="flex flex-col gap-5" data-testid="state-loading">
      <Skeleton className="h-64 rounded-xl" />
      <Skeleton className="h-48 rounded-lg" />
      <Skeleton className="h-64 rounded-lg" />
    </div>
  );
}

/**
 * Step 4: export. Save-as-version comes first (BL-73), then the PDF card (the clear primary export) beside a paper-like preview;
 * secondary formats are quieter; then server save / import and the PDFs the server stored.
 *
 * The options (language, severity sort, Golden 5, regression chapter) live ONLY in the report store (`useExportOptions`),
 * the same copy Details and Review read. The PDF generator is called as it is today: Golden 5 is the builder's automatic
 * top five (read-only here), the regression chapter is not part of this PDF, and `isDraft` is not passed (no watermark).
 * Hooks: `?pdf=fail` (a 500) and `?fail=400|403|413|500` make the server formats fail, `?payload=near|over` simulates a
 * request near or above the 20 MB cap, for design and tests.
 */
export function Export() {
  const { t, n, lang } = useI18n();
  const { canWrite, isEmpty } = useScreenState();
  const reportFindings = useReportFindings(isEmpty);
  const facts = useReportFacts();
  const [options, setOptions] = useExportOptions();
  const retry = useRetry();
  const hrefFor = useHrefFor();
  const [search] = useSearchParams();
  const [history, setHistory] = useState<ExportEntry[]>(() => seedHistory(facts));
  const [page, setPage] = useState<PreviewPage>('cover');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewVariant, setPreviewVariant] = useState<HtmlKind>('pdf');
  const [preparing, setPreparing] = useState(false);
  const pdfRunning = useRef(false);

  const pdfLang: PdfLang = options.language;
  // The ROUGH estimate follows the findings of the report store (exclude one in Findings and the page count changes here);
  // state=empty is the "no findings" guard: nothing to export, every output except the JSON configuration is disabled.
  const est = estimatePdf({ golden5: options.golden5, severitySort: options.severitySort, lang: pdfLang }, reportFindings);
  const noFindings = est.findings === 0;

  // The data layer. The role gate follows the page's own (`canWrite`: the session in live mode, `?role=` in the demo).
  const exporter = useExporter({ role: canWrite ? 'editor' : 'viewer' });
  const report = useExportReport({ golden5: options.golden5, severitySort: options.severitySort, enabled: !noFindings });
  const live = report.live;
  const draft = report.loadedDraft;
  const sessionHistory = useExportHistory();

  // MOCK hooks, never read in live mode: `?pdf=fail` / `?fail=400|403|413|500` make the mock port fail; `?payload=near|over` fakes the request size
  // (over = a 413 from the mock server, near = the warning only).
  const payloadHook = search.get('payload');
  const mockPayload = payloadHook === 'over' ? MAX_EXPORT_BYTES + 2_000_000 : payloadHook === 'near' ? Math.round(MAX_EXPORT_BYTES * 0.8) : estimatePayloadBytes(est.findings);
  const mockLevel = payloadLevel(mockPayload);
  const mockFail = mockLevel === 'over' ? 413 : forcedStatus(search);
  useEffect(() => {
    if (live) return;
    setMockExportFailure(mockFail);
    return () => setMockExportFailure(null);
  }, [live, mockFail]);

  // The size warning: LIVE = the exact request (built HTML + real body, the 20 MB rule of the server); MOCK = the demo's number.
  const cap = report.measure.cap;
  const level = live ? (cap?.level ?? 'ok') : mockLevel;
  const sizeShown = live && cap ? (cap.reason === 'bodyBytes' ? cap.bodyBytes : cap.bytes) : mockPayload;
  const sizeMax = live && cap ? (cap.reason === 'bodyBytes' ? cap.bodyMax : cap.max) : MAX_EXPORT_BYTES;
  // LIVE sizes are binary megabytes with one decimal, the unit of the server's "20 MB" limit and of the "was not sent" copy (the decimal formatter would print
  // the 20 MiB limit as "21 MB"). MOCK keeps the demo's decimal figures.
  const sizeText = (bytes: number): string => (live ? `\u2066${n(bytes / (1024 * 1024), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} MB\u2069` : formatBytes(bytes, lang));

  // The golden list is the builder's own selector (`selectGolden5` through `golden5Cards`): what shows here is what the PDF prints.
  const golden = golden5List(reportFindings);

  const exportPdfRef = useRef<() => Promise<void>>(async () => undefined);
  const exportPdf = useCallback(async (): Promise<void> => {
    if (pdfRunning.current) return;
    pdfRunning.current = true;
    // The busy state first: a big report is built only after it was painted.
    setPreparing(true);
    try {
      if (live) await yieldToPaint();
      const built = await report.getHtml('pdf');
      const outcome = await exporter.exportPdf({ html: built.html, snapshot: report.snapshot('render') });
      if (outcome.ok) {
        const name = live ? outcome.name : pdfName(pdfLang, facts);
        if (!live) setHistory((h) => [{ id: `gen-pdf-${Date.now()}`, name, kind: 'pdf', sizeBytes: est.sizeBytes }, ...h]);
        toast.success(t('scr.report-export.pdf.doneToast', { file: name }));
      } else if (outcome.reason !== 'busy' && outcome.reason !== 'aborted') {
        toast.error(t('scr.report-export.pdf.errorToast'), {
          description: failureText(t, outcome, !live),
          ...(outcome.retryable ? { action: { label: t('scr.state.retry'), onClick: () => void exportPdfRef.current() } } : {}),
        });
      }
    } finally {
      pdfRunning.current = false;
      setPreparing(false);
    }
  }, [live, report, exporter, pdfLang, facts, est.sizeBytes, t]);
  useEffect(() => {
    exportPdfRef.current = exportPdf;
  });
  const exporting = preparing || exporter.isBusy('pdf');

  // What the history card lists: the PDFs this session made (live) or the demo's list (mock).
  const entries: ExportEntry[] = live ? sessionHistory.filter((r) => r.kind === 'pdf').map((r, i) => ({ id: `session-${r.at}-${i}`, name: r.name, kind: 'pdf', sizeBytes: r.bytes })) : history;

  const openPreview = (variant: HtmlKind) => {
    setPreviewVariant(variant);
    setPreviewOpen(true);
  };
  const openTab = (html: string) => {
    if (openHtmlInNewTab(html)) return;
    toast.warning(t('scr.report-live-p7.export.preview.blocked'), {
      description: t('scr.report-live-p7.export.preview.blockedHint'),
      action: { label: t('scr.report-live-p7.export.preview.blockedDownload'), onClick: () => void exporter.exportReportHtml({ html, meta: report.snapshot('render').meta }) },
    });
  };

  const previewProps = { pages: est.pages, page, onPageChange: setPage, draft, lang: pdfLang };
  const openPage = (p: PreviewPage) => {
    setPage(p);
    openPreview('pdf');
  };

  return (
    <ReportLayout
      current="export"
      description={t('scr.report-export.description')}
      actions={
        <LinkButton variant="ghost" to={hrefFor('library')} iconEnd={<Icon name="chevron" directional width={14} height={14} />}>
          {t('scr.report-export.hist.open')}
        </LinkButton>
      }
      railSections={[{ id: 'pages', title: t('scr.report-export.rail.pages'), content: <ExportPages pages={est.pages} sizeBytes={est.sizeBytes} page={page} onOpen={openPage} rough={live} /> }]}
    >
      <StateGate onRetry={retry} skeleton={<ExportSkeleton />} empty={false}>
        <div className="flex min-w-0 flex-col gap-5">
          <div id={SAVE_VERSION_ID} tabIndex={-1} className="scroll-mt-4 rounded-xl">
            <VersionCard canWrite={canWrite} findings={est.findings} />
          </div>
          <section aria-labelledby="pdf-card-h" className="rounded-xl border-2 border-accent bg-surface p-6 shadow-2">
            <header className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-lg bg-accent-tint text-accent">
                  <Glyph name="fileText" size={22} />
                </span>
                <div>
                  <h2 id="pdf-card-h" className="text-2xl font-bold text-heading">
                    {t('scr.report-export.pdf.title')}
                  </h2>
                  <p className="mt-0.5 text-sm text-muted" data-testid="pdf-estimate">
                    {noFindings ? t('scr.report-export.pdf.estimateNone') : live ? t('scr.report-live-p7.export.pdf.estimate', { pages: n(est.pages) }) : t('scr.report-export.pdf.estimate', { pages: n(est.pages), size: formatBytes(est.sizeBytes, lang) })}
                  </p>
                </div>
              </div>
              <Badge tone="accent">{t('scr.report-export.pdf.recommended')}</Badge>
            </header>

            <div className="mt-5 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-start gap-x-8 gap-y-4 border-t border-hairline pt-5">
              <Switch checked={options.golden5} onCheckedChange={(golden5) => setOptions({ golden5 })} label={t('scr.report-export.pdf.golden')} description={t('scr.report-export.pdf.goldenHint')} />
              <Switch checked={options.severitySort} onCheckedChange={(severitySort) => setOptions({ severitySort })} label={t('scr.report-export.pdf.sort')} description={t('scr.report-export.pdf.sortHint')} />
              <div className="flex flex-col gap-1.5">
                <span id="pdf-lang-l" className="text-sm font-medium text-heading">
                  {t('scr.report-export.pdf.language')}
                </span>
                <SegmentedControl
                  aria-label={t('scr.report-export.pdf.language')}
                  value={pdfLang}
                  onValueChange={(v) => setOptions({ language: v as PdfLang })}
                  options={[
                    { value: 'he', label: t('lang.he') },
                    { value: 'en', label: t('lang.en') },
                  ]}
                />
              </div>
            </div>

            {options.golden5 && !noFindings && (
              <div className="mt-4 rounded-md bg-sunken px-4 py-3" data-testid="golden5-preview">
                <p className="text-sm font-semibold text-heading">{t('scr.report-export.pdf.goldenListTitle')}</p>
                <p className="text-xs text-muted">{t('scr.report-export.pdf.goldenListHint')}</p>
                <ol className="mt-2 flex flex-col gap-1.5">
                  {golden.map((g) => (
                    <li key={g.finding.id} className="flex items-center gap-2 text-sm">
                      <SeverityBadge severity={g.finding.severity} />
                      <bdi dir="auto" className="min-w-0 truncate text-ink">
                        {g.title}
                      </bdi>
                    </li>
                  ))}
                </ol>
              </div>
            )}

            <div className="mt-4 flex items-start justify-between gap-6 rounded-md border border-hairline px-4 py-3" data-testid="regression-option">
              <Switch checked={live ? false : options.regressionChapter} disabled={live} onCheckedChange={(regressionChapter) => setOptions({ regressionChapter })} label={t('scr.report-export.pdf.regression')} description={t('scr.report-export.pdf.regressionHint')} />
              <p className="max-w-xs text-xs text-muted">{t('scr.report-export.pdf.regressionNotHere')}</p>
            </div>

            {pdfLang === 'en' && (
              <p className="mt-4 flex items-start gap-2 rounded-md bg-sunken px-3 py-2 text-sm text-muted" data-testid="en-note">
                <Icon name="info" width={16} height={16} className="mt-0.5 shrink-0" />
                {t('scr.report-export.pdf.enNote')}
              </p>
            )}

            {noFindings && (
              <Banner tone="warning" className="mt-5" title={t('scr.report-export.pdf.guardTitle')}>
                {t('scr.report-export.pdf.guardBody')}
              </Banner>
            )}
            {!noFindings && level !== 'ok' && (
              <Banner tone={level === 'over' ? 'danger' : 'warning'} className="mt-5" title={level === 'over' ? t('scr.report-export.size.overTitle') : t('scr.report-export.size.nearTitle')}>
                <span data-testid="payload-warning">
                  {t(live ? (level === 'over' ? 'scr.report-live-p7.export.size.overBody' : 'scr.report-live-p7.export.size.nearBody') : level === 'over' ? 'scr.report-export.size.overBody' : 'scr.report-export.size.nearBody', {
                    size: sizeText(sizeShown),
                    max: sizeText(sizeMax),
                  })}
                </span>
              </Banner>
            )}
            {live && !noFindings && (
              <p className="mt-3 text-xs text-muted" data-testid="payload-size">
                {cap ? t('scr.report-live-p7.export.pdf.sizeReady', { size: sizeText(sizeShown), max: sizeText(sizeMax) }) : t('scr.report-live-p7.export.pdf.sizeMeasuring')}
              </p>
            )}
            {!noFindings && draft && (
              <p className="mt-5 flex items-start gap-2 rounded-md bg-sunken px-3 py-2 text-sm text-muted" data-testid="draft-note">
                <Icon name="info" width={16} height={16} className="mt-0.5 shrink-0" />
                {t('scr.report-export.pdf.draftNote')}
              </p>
            )}
            {!noFindings && (
              <p className="mt-3 text-xs text-muted" data-testid="content-note">
                {t('scr.report-export.pdf.contentNote')}
              </p>
            )}

            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Button variant="primary" size="lg" loading={exporting} disabled={noFindings || !canWrite} iconStart={<Icon name="download" width={18} height={18} />} onClick={() => void exportPdf()}>
                {exporting ? t('scr.report-export.pdf.exporting') : t('scr.report-export.pdf.export')}
              </Button>
              <Button size="lg" disabled={noFindings} iconStart={<Glyph name="eye" size={18} />} onClick={() => openPreview('pdf')}>
                {t('scr.report-export.pdf.preview')}
              </Button>
              <span role="status" aria-live="polite" className="text-sm text-muted">
                {exporting ? t(live ? 'scr.report-live-p7.export.pdf.preparing' : 'scr.report-export.pdf.working') : ''}
              </span>
            </div>
            {!canWrite && (
              <p className="mt-3 text-sm text-muted" data-testid="export-viewer-note">
                {t('scr.report-export.pdf.viewerNote')}
              </p>
            )}
          </section>

          {live && !noFindings && canWrite && report.measure.zip && report.measure.zip.level !== 'ok' && report.measure.zip.level !== level && (
            <Banner tone={report.measure.zip.level === 'over' ? 'danger' : 'warning'} title={report.measure.zip.level === 'over' ? t('scr.report-export.size.overTitle') : t('scr.report-export.size.nearTitle')}>
              <span data-testid="zip-payload-warning">
                {t(report.measure.zip.level === 'over' ? 'scr.report-live-p7.export.size.zipOverBody' : 'scr.report-live-p7.export.size.zipNearBody', {
                  size: sizeText(report.measure.zip.bytes),
                  max: sizeText(report.measure.zip.max),
                })}
              </span>
            </Banner>
          )}
          <FormatsCard disabled={noFindings} empty={reportFindings.length === 0} canWrite={canWrite} exporter={exporter} report={report} onOpenPreview={() => openPreview('preview')} />
          <ServerCard canWrite={canWrite} />
          <HistoryCard entries={entries} />
        </div>
        {live ? (
          <ReportPreviewDialog open={previewOpen} onOpenChange={setPreviewOpen} variant={previewVariant} getHtml={report.getHtml} onOpenTab={openTab} />
        ) : (
          <PreviewDialog {...previewProps} open={previewOpen} onOpenChange={setPreviewOpen} />
        )}
      </StateGate>
    </ReportLayout>
  );
}

import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useI18n } from '../../i18n';
import { Badge, Banner, Skeleton } from '../../kit/data';
import { Button, SegmentedControl, Switch } from '../../kit/forms';
import { Icon, LinkButton } from '../../kit/layout';
import { toast } from '../../kit/overlays';
import { REPORT } from '../../mocks';
import { ReportLayout, SAVE_VERSION_ID } from '../_layouts';
import { StateGate, useReportFindings, useScreenState } from '../_lib';
import { FormatsCard } from './_parts-import/export/FormatsCard';
import { HistoryCard, ServerCard } from './_parts-import/export/HistoryCard';
import { ExportPages } from './_parts-import/export/ExportPages';
import { estimatePdf, pdfName, seedHistory, type ExportEntry, type PdfLang, type PreviewPage } from './_parts-import/export/model';
import { PreviewDialog } from './_parts-import/export/PaperPreview';
import { VersionCard } from './_parts-import/export/VersionCard';
import { formatBytes } from './_parts-import/shared/format';
import { Glyph } from './_parts-import/shared/icons';
import { useRetry } from './_parts-import/shared/useRetry';

const PDF_MS = 1800;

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
 * Step 4: export. One clear primary (the PDF card) beside a paper-like preview; secondary formats are quieter;
 * then save-as-version, server save / import / baseline and the history of recent outputs.
 * Hooks: `?pdf=fail` makes the PDF export fail once per click (error toast) for design and tests.
 */
export function Export() {
  const { t, n, lang } = useI18n();
  const { canWrite, isEmpty } = useScreenState();
  const reportFindings = useReportFindings(isEmpty);
  const retry = useRetry();
  const [search] = useSearchParams();
  const forceFail = search.get('pdf') === 'fail';
  const [golden5, setGolden5] = useState(true);
  const [sortBySeverity, setSortBySeverity] = useState(true);
  const [pdfLang, setPdfLang] = useState<PdfLang>(REPORT.language);
  const [exporting, setExporting] = useState(false);
  const [history, setHistory] = useState<ExportEntry[]>(() => seedHistory());
  const [page, setPage] = useState<PreviewPage>('cover');
  const [previewOpen, setPreviewOpen] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  // The estimate follows the findings of the report store (exclude one in Findings and the page count changes here);
  // state=empty is the "no findings" guard: nothing to export, every output is disabled.
  const est = estimatePdf({ golden5, sortBySeverity, lang: pdfLang }, reportFindings);
  const noFindings = est.findings === 0;
  const draft = REPORT.status === 'draft';
  const add = (entry: ExportEntry) => setHistory((h) => [entry, ...h]);

  const exportPdf = () => {
    setExporting(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setExporting(false);
      if (forceFail) {
        toast.error(t('scr.report-export.pdf.errorToast'), { description: t('scr.report-export.pdf.errorHint'), action: { label: t('scr.state.retry'), onClick: exportPdf } });
        return;
      }
      const name = pdfName(pdfLang);
      add({ id: `gen-pdf-${Date.now()}`, name, kind: 'pdf', at: new Date().toISOString(), sizeBytes: est.sizeBytes, daysLeft: 30 });
      toast.success(t('scr.report-export.pdf.doneToast', { file: name }));
    }, PDF_MS);
  };

  const previewProps = { pages: est.pages, page, onPageChange: setPage, draft, lang: pdfLang };
  const openPage = (p: PreviewPage) => {
    setPage(p);
    setPreviewOpen(true);
  };

  return (
    <ReportLayout
      current="export"
      description={t('scr.report-export.description')}
      actions={
        <LinkButton variant="ghost" to="/mock/library/files" iconEnd={<Icon name="chevron" directional width={14} height={14} />}>
          {t('scr.report-export.hist.open')}
        </LinkButton>
      }
      railSections={[{ id: 'pages', title: t('scr.report-export.rail.pages'), content: <ExportPages pages={est.pages} sizeBytes={est.sizeBytes} page={page} onOpen={openPage} /> }]}
    >
      <StateGate onRetry={retry} skeleton={<ExportSkeleton />} empty={false}>
        <div className="flex min-w-0 flex-col gap-5">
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
                      {noFindings ? t('scr.report-export.pdf.estimateNone') : t('scr.report-export.pdf.estimate', { pages: n(est.pages), size: formatBytes(est.sizeBytes, lang) })}
                    </p>
                  </div>
                </div>
                <Badge tone="accent">{t('scr.report-export.pdf.recommended')}</Badge>
              </header>

              <div className="mt-5 grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-start gap-x-8 gap-y-4 border-t border-hairline pt-5">
                <Switch checked={golden5} onCheckedChange={setGolden5} label={t('scr.report-export.pdf.golden')} description={t('scr.report-export.pdf.goldenHint')} />
                <Switch checked={sortBySeverity} onCheckedChange={setSortBySeverity} label={t('scr.report-export.pdf.sort')} description={t('scr.report-export.pdf.sortHint')} />
                <div className="flex flex-col gap-1.5">
                  <span id="pdf-lang-l" className="text-sm font-medium text-heading">
                    {t('scr.report-export.pdf.language')}
                  </span>
                  <SegmentedControl
                    aria-label={t('scr.report-export.pdf.language')}
                    value={pdfLang}
                    onValueChange={(v) => setPdfLang(v as PdfLang)}
                    options={[
                      { value: 'he', label: t('lang.he') },
                      { value: 'en', label: t('lang.en') },
                    ]}
                  />
                </div>
              </div>

              {noFindings && (
                <Banner tone="warning" className="mt-5" title={t('scr.report-export.pdf.guardTitle')}>
                  {t('scr.report-export.pdf.guardBody')}
                </Banner>
              )}
              {!noFindings && draft && (
                <p className="mt-5 flex items-start gap-2 rounded-md bg-sunken px-3 py-2 text-sm text-muted" data-testid="draft-note">
                  <Icon name="info" width={16} height={16} className="mt-0.5 shrink-0" />
                  {t('scr.report-export.pdf.draftNote')}
                </p>
              )}

              <div className="mt-5 flex flex-wrap items-center gap-3">
                <Button variant="primary" size="lg" loading={exporting} disabled={noFindings} iconStart={<Icon name="download" width={18} height={18} />} onClick={exportPdf}>
                  {exporting ? t('scr.report-export.pdf.exporting') : t('scr.report-export.pdf.export')}
                </Button>
                <Button size="lg" disabled={noFindings} iconStart={<Glyph name="eye" size={18} />} onClick={() => setPreviewOpen(true)}>
                  {t('scr.report-export.pdf.preview')}
                </Button>
                <span role="status" aria-live="polite" className="text-sm text-muted">
                  {exporting ? t('scr.report-export.pdf.working') : ''}
                </span>
              </div>
            </section>

            <FormatsCard disabled={noFindings} canWrite={canWrite} onGenerated={add} />
            <div id={SAVE_VERSION_ID} tabIndex={-1} className="scroll-mt-4 rounded-xl">
              <VersionCard canWrite={canWrite} findings={est.findings} />
            </div>
            <ServerCard canWrite={canWrite} onSaved={add} />
            <HistoryCard entries={history} />
        </div>
        <PreviewDialog {...previewProps} open={previewOpen} onOpenChange={setPreviewOpen} />
      </StateGate>
    </ReportLayout>
  );
}

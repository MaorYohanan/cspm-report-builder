import { useEffect, useRef, useState } from 'react';
import { translate, useI18n, type MessageKey } from '../../../../i18n';
import { DistributionBar, EnvChip, RiskTierBadge, SeverityBadge, type ChartDatum } from '../../../../kit/data';
import { Button } from '../../../../kit/forms';
import { Icon } from '../../../../kit/layout';
import { Dialog } from '../../../../kit/overlays';
import { cx } from '../../../../kit/shared/cx';
import { SEVERITIES, countBySeverity, riskScore, riskTier, sortBySeverity } from '../../../../mocks';
import { useReportFindings } from '../../../_lib';
import { useReportFacts } from '../../../_lib/useReportFacts';
import { PREVIEW_PAGES, type PdfLang, type PreviewPage } from './model';
import { yieldToPaint, type BuiltReport, type HtmlKind } from './reportBuild';


/** The sheet itself: a paper surface with the gold top rule. `compact` is the sidebar version, otherwise the large dialog one. */
function Paper({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cx('flex flex-col rounded-sm border border-hairline border-t-4 border-t-sidebar-indicator bg-surface p-6 shadow-2', className)}>{children}</div>;
}

function CoverPage({ draft, compact, lang }: { draft: boolean; compact?: boolean; lang: PdfLang }) {
  const { n, date } = useI18n();
  const t = (key: MessageKey) => translate(lang, key);
  const findings = useReportFindings();
  const report = useReportFacts();
  const score = riskScore(findings);
  const sev = countBySeverity(findings, 'scoring');
  const data: ChartDatum[] = SEVERITIES.map((s) => ({ key: s, label: translate(lang, `severity.${s}`), value: sev[s], tone: s }));
  return (
    <Paper className={compact ? 'aspect-[1/1.2] gap-4' : 'aspect-[1/1.3] gap-6 p-10'}>
      <p className="flex items-center justify-between text-xs font-semibold text-muted">
        <span>{t('scr.report-export.paper.kicker')}</span>
        {draft && <span className="rounded-sm border border-warning-border bg-warning-tint px-1.5 py-px text-warning">{t('scr.report-export.paper.draftMark')}</span>}
      </p>
      <h3 className={cx('font-bold text-heading', compact ? 'text-2xl leading-tight' : 'text-3xl leading-tight')} dir="auto">
        {report.client}
      </h3>
      <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
        {report.envStages.map((s) => (
          <EnvChip key={s.env} env={s.env} />
        ))}
        <bdi dir="ltr" className="font-mono">
          {report.cloud || '—'}
        </bdi>
      </p>
      <div className="mt-auto flex items-end gap-3 border-t border-hairline pt-4">
        <span className={cx('leading-none font-bold text-heading tabular-nums', compact ? 'text-4xl' : 'text-4xl')}>{n(score)}</span>
        <div className="flex flex-col items-start gap-1 pb-1">
          <span className="text-xs font-semibold text-muted">{t('scr.overview.risk.label')}</span>
          <RiskTierBadge tier={riskTier(score)} />
        </div>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
        <div>
          <dt className="text-xs text-muted">{t('scr.report-export.paper.version')}</dt>
          <dd className="font-semibold text-heading">
            <bdi dir="ltr">v{report.version}</bdi>
          </dd>
        </div>
        <div className="col-span-2">
          <dt className="text-xs text-muted">{t('scr.report-export.paper.period')}</dt>
          <dd className="font-semibold text-heading tabular-nums">
            {report.scanFrom ? date(report.scanFrom, { dateStyle: 'short' }) : '—'} – {report.scanTo ? date(report.scanTo, { dateStyle: 'short' }) : '—'}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{t('scr.report-export.paper.consultant')}</dt>
          <dd className="font-semibold text-heading" dir="auto">
            {report.consultant || '—'}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted">{t('scr.report-export.paper.date')}</dt>
          <dd className="font-semibold text-heading tabular-nums">{report.reportDate ? date(report.reportDate, { dateStyle: 'medium' }) : '—'}</dd>
        </div>
      </dl>
      <DistributionBar data={data} label={t('scr.overview.dist.title')} legend="inline" barHeight={8} />
    </Paper>
  );
}

function SummaryPage({ compact, lang }: { compact?: boolean; lang: PdfLang }) {
  const t = (key: MessageKey) => translate(lang, key);
  const report = useReportFacts();
  return (
    <Paper className={compact ? 'aspect-[1/1.2] gap-3' : 'aspect-[1/1.3] gap-5 p-10'}>
      <h3 className="text-lg font-bold text-heading">{t('scr.report-export.paper.summary')}</h3>
      <p className={cx('text-ink', compact ? 'line-clamp-[9] text-sm' : 'text-md leading-relaxed')} dir="auto">
        {report.execSummary}
      </p>
      <h4 className="mt-1 text-md font-semibold text-heading">{t('scr.report-export.paper.topics')}</h4>
      <ul className="list-disc ps-5 text-sm text-ink">
        {report.keyTopics.slice(0, compact ? 3 : 4).map((k) => (
          <li key={k.id} dir="auto">
            {k.title}
          </li>
        ))}
      </ul>
    </Paper>
  );
}

function FindingsPage({ compact, lang }: { compact?: boolean; lang: PdfLang }) {
  const t = (key: MessageKey) => translate(lang, key);
  const findings = useReportFindings();
  const top = sortBySeverity(findings.filter((f) => f.state === 'normal')).slice(0, compact ? 4 : 6);
  return (
    <Paper className={compact ? 'aspect-[1/1.2] gap-3' : 'aspect-[1/1.3] gap-4 p-10'}>
      <h3 className="text-lg font-bold text-heading">{t('scr.report-export.paper.findings')}</h3>
      <ul className="flex flex-col divide-y divide-hairline">
        {top.map((f) => (
          <li key={f.id} className="flex flex-col gap-1 py-2">
            <span className="flex items-center gap-2">
              <SeverityBadge severity={f.severity} />
              <span className="mono-pill">
                <bdi dir="ltr">{f.id}</bdi>
              </span>
            </span>
            <span className="line-clamp-2 text-sm text-ink" dir="ltr" lang="en">
              <bdi>{f.title}</bdi>
            </span>
          </li>
        ))}
      </ul>
    </Paper>
  );
}

export function PaperPage({ page, draft, compact, lang }: { page: PreviewPage; draft: boolean; compact?: boolean; lang: PdfLang }) {
  if (page === 'summary') return <SummaryPage compact={compact} lang={lang} />;
  if (page === 'findings') return <FindingsPage compact={compact} lang={lang} />;
  return <CoverPage draft={draft} compact={compact} lang={lang} />;
}

interface PreviewPanelProps {
  pages: number;
  page: PreviewPage;
  onPageChange: (p: PreviewPage) => void;
  draft: boolean;
  lang: PdfLang;
}

/** Full preview: the same pages large, with previous / next. */
export function PreviewDialog({ open, onOpenChange, page, onPageChange, draft, lang, pages }: PreviewPanelProps & { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { t, n } = useI18n();
  const index = PREVIEW_PAGES.indexOf(page);
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      title={t('scr.report-export.preview.dialogTitle')}
      description={t('scr.report-export.preview.dialogDesc', { pages: n(pages) })}
      footer={
        <>
          <Button variant="secondary" disabled={index <= 0} iconStart={<Icon name="chevron" directional width={16} height={16} className="rotate-180" />} onClick={() => onPageChange(PREVIEW_PAGES[index - 1] ?? page)}>
            {t('kit.data.pagination.prev')}
          </Button>
          <Button variant="secondary" disabled={index >= PREVIEW_PAGES.length - 1} iconEnd={<Icon name="chevron" directional width={16} height={16} />} onClick={() => onPageChange(PREVIEW_PAGES[index + 1] ?? page)}>
            {t('kit.data.pagination.next')}
          </Button>
          <span className="text-sm text-muted tabular-nums">{t('scr.report-export.preview.pageOf', { page: n(index + 1), pages: n(pages) })}</span>
        </>
      }
    >
      <div className="rounded-lg bg-sunken p-6" dir={lang === 'he' ? 'rtl' : 'ltr'}>
        <div className="mx-auto max-w-[420px]">
          <PaperPage page={page} draft={draft} lang={lang} />
        </div>
      </div>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ LIVE: the real report HTML */

/** Width of an A4 page at 96 dpi: the report HTML is laid out for it, so the frame is this wide and scaled down to fit the dialog. */
const PAGE_WIDTH = 794;
const FRAME_HEIGHT = 520;

/**
 * The real report HTML in an ISOLATED frame: `sandbox` with no tokens (no scripts, no same-origin), `srcDoc` (no network, no Blob URL to leak). The
 * frame is laid out at A4 width and scaled to the space it has, so a whole page is readable; the content scrolls inside it.
 */
export function ReportFrame({ html, title }: { html: string; title: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setScale(Math.min(1, el.clientWidth > 0 ? el.clientWidth / PAGE_WIDTH : 1));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return (
    <div ref={box} dir="ltr" className="relative w-full overflow-hidden rounded-md border border-hairline bg-surface" style={{ height: FRAME_HEIGHT }} data-testid="report-frame-box">
      <iframe
        title={title}
        sandbox=""
        srcDoc={html}
        data-testid="report-frame"
        className="absolute top-0 start-0 border-0 bg-surface"
        style={{ width: PAGE_WIDTH, height: FRAME_HEIGHT / scale, transform: `scale(${scale})`, transformOrigin: '0 0' }}
      />
    </div>
  );
}

interface ReportPreviewDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** `pdf`: what the PDF is built from. `preview`: the HTML preview (Draft mark of a loaded draft, never Golden 5). */
  variant: HtmlKind;
  getHtml: (kind: HtmlKind) => Promise<BuiltReport>;
  /** Opens the HTML in a new tab (the caller handles a blocked window). */
  onOpenTab: (html: string) => void;
}

/** LIVE preview dialog: builds the HTML after the dialog is on screen, shows it in the sandboxed frame, offers "Open in a new tab". Mounted fresh on every open. */
export function ReportPreviewDialog(props: ReportPreviewDialogProps) {
  return props.open ? <PreviewContent {...props} /> : null;
}

function PreviewContent({ onOpenChange, variant, getHtml, onOpenTab }: ReportPreviewDialogProps) {
  const { t } = useI18n();
  const [state, setState] = useState<{ status: 'building' | 'ready' | 'failed'; html: string }>({ status: 'building', html: '' });
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await yieldToPaint();
      try {
        const built = await getHtml(variant);
        if (!cancelled) setState({ status: 'ready', html: built.html });
      } catch {
        if (!cancelled) setState({ status: 'failed', html: '' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [variant, getHtml]);
  return (
    <Dialog
      open
      onOpenChange={onOpenChange}
      size="lg"
      title={t('scr.report-export.preview.dialogTitle')}
      description={t(variant === 'pdf' ? 'scr.report-live-p7.export.preview.descPdf' : 'scr.report-live-p7.export.preview.descHtml')}
      footer={
        <>
          <Button variant="secondary" disabled={state.status !== 'ready'} iconStart={<Icon name="external-link" width={16} height={16} />} onClick={() => onOpenTab(state.html)}>
            {t('scr.report-live-p7.export.preview.openTab')}
          </Button>
          <span className="text-sm text-muted">{t('scr.report-live-p7.export.preview.sandboxNote')}</span>
        </>
      }
    >
      {state.status === 'ready' ? (
        <ReportFrame html={state.html} title={t('scr.report-live-p7.export.preview.frameTitle')} />
      ) : (
        <p role="status" className="rounded-md bg-sunken px-4 py-10 text-center text-sm text-muted" data-testid="report-preview-status">
          {t(state.status === 'failed' ? 'scr.report-live-p7.export.preview.failed' : 'scr.report-live-p7.export.preview.building')}
        </p>
      )}
    </Dialog>
  );
}

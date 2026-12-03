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

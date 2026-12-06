import { useState, type ReactNode } from 'react';
import { useI18n } from '../../../i18n';
import { Banner, Card, IdPill, SeverityBadge, Skeleton, Table, type TableColumn } from '../../../kit/data';
import { Button, Select } from '../../../kit/forms';
import { Icon } from '../../../kit/layout';
import { REPORT, diffFor } from '../../../mocks';
import { LIcon } from './icons';
import { useReportFindings } from '../../_lib';
import { useReportFacts } from '../../_lib/useReportFacts';
import { baselineVersions, trendApplies, zombiesFor } from './reviewModel';
import { useBaselineRows } from './useBaselineRows';
import { READING } from './DetailTabs';
import { useTimers } from './reviewShared';

/* ------------------------------------------------------------------ baseline / regression (G4) */
type TrendPhase = 'ready' | 'loading' | 'fail';

export function BaselineCard({ canWrite, baseline, onBaselineChange, forceTrend }: { canWrite: boolean; baseline: string; onBaselineChange: (v: string) => void; forceTrend?: TrendPhase | null }) {
  const { t, n } = useI18n();
  const facts = useReportFacts();
  const reportFindings = useReportFindings();
  const versions = useBaselineRows();
  const baseVersion = versions.find((v) => v.version === baseline);
  const current = versions.find((v) => v.version === facts.version);
  // The comparison, the zombie list and the AI paragraph are fixture-backed until Phase 7: a live page shows a dash / none, never fixture data.
  const diff = !facts.live && baseline && baseline !== 'none' ? diffFor(REPORT.productId, baseline, facts.version) : undefined;
  const zombies = !facts.live && baseline && baseline !== 'none' ? zombiesFor(reportFindings) : [];
  const applies = baseline !== 'none' && trendApplies(baseline, facts.version);
  const [phase, setPhase] = useState<TrendPhase>(forceTrend ?? 'ready');
  const { later, clear } = useTimers();

  const regenerate = () => {
    clear();
    setPhase('loading');
    later(() => setPhase(forceTrend === 'fail' ? 'fail' : 'ready'), 1200);
  };

  const columns: TableColumn<ReturnType<typeof zombiesFor>[number]>[] = [
    { id: 'id', header: t('findings.col.id'), cell: (z) => <IdPill>{z.finding.id}</IdPill> },
    { id: 'title', header: t('findings.col.title'), cell: (z) => <bdi dir="auto" className="block max-w-[34ch] truncate">{z.finding.title}</bdi> },
    { id: 'sev', header: t('findings.col.severity'), cell: (z) => <SeverityBadge severity={z.finding.severity} /> },
    { id: 'last', header: t('scr.report-review.baseline.lastOpen'), cell: (z) => <span className="tabular-nums">v{z.lastOpenIn}</span> },
    { id: 'closed', header: t('scr.report-review.baseline.closedIn'), cell: (z) => <span className="tabular-nums">v{z.closedIn}</span> },
  ];

  const stat = (label: string, value: ReactNode) => (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-md border border-hairline bg-sunken px-3 py-2">
      <dt className="text-xs font-semibold text-muted">{label}</dt>
      <dd className="text-xl font-bold text-heading tabular-nums">{value}</dd>
    </div>
  );

  return (
    <Card headingLevel={2} title={t('scr.report-review.baseline.title')} subtitle={t('scr.report-review.baseline.subtitle')} bodyClassName="flex flex-col gap-5">
      <div className="flex flex-wrap items-end gap-4">
        <div className="flex min-w-48 flex-col gap-1.5">
          <label id="baseline-label" className="text-sm font-medium text-heading">
            {t('scr.report-review.baseline.pick')}
          </label>
          <Select
            aria-label={t('scr.report-review.baseline.pick')}
            value={baseline}
            disabled={!canWrite}
            onValueChange={onBaselineChange}
            options={[...baselineVersions(versions).map((v) => ({ value: v, label: `v${v}`, description: versions.find((x) => x.version === v)?.date })), { value: 'none', label: t('scr.report-review.baseline.none') }]}
          />
        </div>
        {baseVersion && current && (
          <p className="pb-2 text-md text-muted">
            {t('scr.report-review.baseline.riskMove', { from: n(baseVersion.risk), to: n(current.risk) })}
          </p>
        )}
      </div>

      {baseline === 'none' ? (
        <Banner tone="warning">{t('scr.report-review.baseline.noneWarn')}</Banner>
      ) : (
        <>
          <dl className="grid grid-cols-4 gap-3">
            {stat(t('scr.report-review.baseline.new'), diff ? n(diff.added.length) : '—')}
            {stat(t('scr.report-review.baseline.fixed'), diff ? n(diff.removed.length) : '—')}
            {stat(t('scr.report-review.baseline.changed'), diff ? n(diff.changed.length) : '—')}
            {stat(t('scr.report-review.baseline.zombies'), n(zombies.length))}
          </dl>

          <section aria-labelledby="zombies-title" className="flex flex-col gap-2">
            <h3 id="zombies-title" className="text-md font-semibold text-heading">
              {t('scr.report-review.baseline.zombiesTitle')}
            </h3>
            <p className="text-sm text-muted">{t('scr.report-review.baseline.zombiesHint')}</p>
            <div className="overflow-hidden rounded-md border border-hairline">
              <Table data={zombies} columns={columns} getRowId={(z) => z.finding.id} caption={t('scr.report-review.baseline.zombiesTitle')} emptyState={<p className="px-4 py-6 text-center text-md text-muted">{t('scr.report-review.baseline.zombiesNone')}</p>} />
            </div>
          </section>

          <section aria-labelledby="trend-title" className="flex flex-col gap-3 rounded-md border border-hairline bg-sunken px-4 py-3" data-testid="trend">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 id="trend-title" className="flex items-center gap-1.5 text-md font-semibold text-heading">
                <LIcon name="sparkle" size={15} className="text-accent" />
                {t('scr.report-review.baseline.trendTitle')}
              </h3>
              {canWrite && applies && (
                <Button size="sm" variant="secondary" onClick={regenerate} loading={phase === 'loading'}>
                  {t('scr.report-review.baseline.trendRegenerate')}
                </Button>
              )}
            </div>
            {!applies ? (
              <Banner tone="info">{t('scr.report-review.baseline.trendMajor', { baseline: `v${baseline}`, current: `v${facts.version}` })}</Banner>
            ) : phase === 'loading' ? (
              <div role="status" aria-busy="true" className="flex flex-col gap-2">
                <span className="sr-only">{t('scr.report-review.baseline.trendLoading')}</span>
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-4/5" />
              </div>
            ) : phase === 'fail' ? (
              <Banner tone="danger" title={t('scr.report-review.baseline.trendFail')} action={<Button size="sm" variant="secondary" onClick={regenerate}>{t('scr.state.retry')}</Button>}>
                {t('scr.report-review.baseline.trendFailBody')}
              </Banner>
            ) : (
              <p dir="auto" className={`${READING} whitespace-pre-line`}>
                {diff?.narrative ?? t('scr.report-review.baseline.trendNone')}
              </p>
            )}
            <p className="flex items-center gap-1.5 text-xs text-muted">
              <Icon name="info" width={13} height={13} />
              {t('scr.report-review.baseline.trendNote')}
            </p>
          </section>
        </>
      )}
    </Card>
  );
}

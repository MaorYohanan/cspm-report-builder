import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useDataMode } from '../../api/dataMode';
import { useHrefFor } from '../../app/hrefFor';
import { usePipeline } from '../../data';
import { liveReportDoc } from '../../data/report/instances';
import { useI18n } from '../../i18n';
import { Badge, Skeleton } from '../../kit/data';
import { Button } from '../../kit/forms';
import { Icon } from '../../kit/layout';
import { confirm, toast } from '../../kit/overlays';
import { countByScanStatus } from '../../mocks';
import { PageLayout } from '../_layouts';
import { StateGate, useScreenState } from '../_lib';
import { NewScanDialog } from '../products/_parts/NewScanDialog';
import { useTimelineHref } from '../products/_parts/helpers';
import { useRetry } from '../report/_parts-import/shared/useRetry';
import { ActivityFeed } from './_parts/ActivityFeed';
import { ChartsRow } from './_parts/ChartsRow';
import { ContinueCard } from './_parts/ContinueCard';
import { KpiStrip } from './_parts/KpiStrip';
import { Onboarding } from './_parts/Onboarding';
import { PipelineKpis } from './_parts/PipelineKpis';
import { ScansTable } from './_parts/ScansTable';
import type { PipelineViewRow } from './_parts/pipelineRows';
import type { ScanFilter } from './_parts/scanFilters';
import { useOverdueMonitor } from './_parts/useOverdueMonitor';

/** Skeleton shaped like the screen (hero, KPI strip, charts, table), so loading does not jump. */
function OverviewSkeleton() {
  const { t } = useI18n();
  return (
    <div role="status" aria-busy="true" aria-label={t('scr.state.loading')} className="flex flex-col gap-6" data-testid="state-loading">
      <Skeleton className="h-32 w-full rounded-xl" />
      <div className="grid grid-cols-[minmax(0,1.55fr)_repeat(4,minmax(0,1fr))] gap-4">
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-32 rounded-lg" />
        ))}
      </div>
      <div className="grid grid-cols-3 gap-4">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-60 rounded-lg" />
        ))}
      </div>
      <Skeleton className="h-72 w-full rounded-lg" />
    </div>
  );
}

/** Live skeleton: only what the live page shows (status KPIs and the scans table). */
function LiveOverviewSkeleton() {
  const { t } = useI18n();
  return (
    <div role="status" aria-busy="true" aria-label={t('scr.state.loading')} className="flex flex-col gap-6" data-testid="state-loading">
      <div className="grid grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-28 rounded-lg" />
        ))}
      </div>
      <Skeleton className="h-96 w-full rounded-lg" />
    </div>
  );
}

const NO_ROWS: PipelineViewRow[] = [];

/**
 * Overview: the landing page. Mock: draft in progress, KPIs, risk context, scans due (with the new-scan flow) and activity.
 * Live: the PIPELINE only (status KPIs + the scans table with the real new-scan flow): the report-in-progress hero, the severity
 * KPIs / charts and the activity feed have no API behind them (decisions 2026-12-01: no audit source for activity), so they are not
 * drawn from fixtures in the live app.
 */
export function Overview() {
  const { t, tp } = useI18n();
  const navigate = useNavigate();
  const live = useDataMode() === 'live';
  const hrefFor = useHrefFor();
  const timelineHref = useTimelineHref();
  const { canWrite, isEmpty: forcedEmpty } = useScreenState();
  const retry = useRetry();
  // Rows: status derives from the last PUBLISHED version (server side live, store side mock), so a scan (which only makes a draft)
  // leaves them as they are and a publish moves them.
  const pipeline = usePipeline();
  const rows = pipeline.data ?? NO_ROWS;
  const [filter, setFilter] = useState<ScanFilter>('all');
  const [scanRow, setScanRow] = useState<PipelineViewRow | null>(null);

  const counts = useMemo(() => ({ all: rows.length, ...countByScanStatus(rows) }), [rows]);

  const newReport = async () => {
    const ok = await confirm({ title: t('scr.overview.newReport.title'), message: t('scr.overview.newReport.message'), confirmLabel: t('scr.overview.newReport.confirm') });
    if (!ok) return;
    // Live: "new report" really starts one (backed up first); mock: only the walk to the Details step.
    if (live) liveReportDoc.getState().newReport({ withDefaults: true });
    void navigate(hrefFor('report-details'));
  };

  const overdue = counts.overdue;
  const ready = pipeline.status === 'ready';
  const noProducts = ready && rows.length === 0;
  // BL-27. Mock: this interval monitor. Live: the shell's `useLiveOverdueToast` (the pipeline query itself polls every 10 minutes).
  useOverdueMonitor(overdue, !forcedEmpty && !live);

  return (
    <PageLayout
      width="wide"
      description={t('scr.overview.description')}
      meta={
        forcedEmpty || noProducts || !ready ? undefined : overdue > 0 ? (
          <Badge tone="danger" icon="alert-triangle">
            {tp('scr.overview.overdueBadge', overdue)}
          </Badge>
        ) : (
          <Badge tone="success" icon="check-circle">
            {t('scr.overview.noneOverdue')}
          </Badge>
        )
      }
      topbar={
        canWrite
          ? {
              primaryAction: (
                <Button iconStart={<Icon name="plus" width={16} height={16} />} onClick={() => void newReport()}>
                  {t('scr.overview.newReport.cta')}
                </Button>
              ),
            }
          : {}
      }
    >
      <StateGate
        status={pipeline.status}
        error={pipeline.error}
        isEmpty={noProducts}
        onRetry={live ? pipeline.refetch : retry}
        skeleton={live ? <LiveOverviewSkeleton /> : <OverviewSkeleton />}
        emptySlot={<Onboarding canWrite={canWrite} />}
      >
        <div className="flex flex-col gap-6">
          {live ? (
            <>
              {/* The report in progress is the working report of this browser; the card draws nothing while it is blank. */}
              <ContinueCard canWrite={canWrite} onNewReport={() => void newReport()} />
              <PipelineKpis counts={counts} />
            </>
          ) : (
            <>
              <ContinueCard canWrite={canWrite} onNewReport={() => void newReport()} />
              <KpiStrip />
            </>
          )}
          <ScansTable
            rows={rows}
            counts={counts}
            filter={filter}
            onFilterChange={setFilter}
            canWrite={canWrite}
            onScan={(row) => {
              if (!canWrite) {
                toast.info(t('scr.overview.scans.viewerNote'));
                return;
              }
              setScanRow(row);
            }}
          />
          {!live && (
            <>
              <ChartsRow />
              <ActivityFeed />
            </>
          )}
        </div>
      </StateGate>
      {scanRow && (
        <NewScanDialog
          product={{ id: scanRow.productId, name: scanRow.name, subscriptionIds: scanRow.subscriptionIds }}
          open
          onClose={() => setScanRow(null)}
          onOpenDraft={(version) => {
            setScanRow(null);
            void navigate(timelineHref(scanRow.productId, version));
          }}
        />
      )}
    </PageLayout>
  );
}

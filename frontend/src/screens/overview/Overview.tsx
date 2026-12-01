import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useI18n } from '../../i18n';
import { Badge, Skeleton } from '../../kit/data';
import { Button } from '../../kit/forms';
import { Icon } from '../../kit/layout';
import { confirm, toast } from '../../kit/overlays';
import { PIPELINE, TODAY, countByScanStatus, type PipelineRow } from '../../mocks';
import { PageLayout } from '../_layouts';
import { StateGate, useScreenState } from '../_lib';
import { useRetry } from '../report/_parts-import/shared/useRetry';
import { ActivityFeed } from './_parts/ActivityFeed';
import { ChartsRow } from './_parts/ChartsRow';
import { ContinueCard } from './_parts/ContinueCard';
import { KpiStrip } from './_parts/KpiStrip';
import { NewScanModal, type ScanOutcome } from './_parts/NewScanModal';
import { Onboarding } from './_parts/Onboarding';
import { ScansTable } from './_parts/ScansTable';
import type { ScanFilter } from './_parts/scanFilters';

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

/** Overview: the landing page. Draft in progress, KPIs, risk context, scans due (with the new-scan flow) and activity. */
export function Overview() {
  const { t, tp } = useI18n();
  const navigate = useNavigate();
  const { canWrite, isEmpty } = useScreenState();
  const retry = useRetry();
  const [rows, setRows] = useState<PipelineRow[]>(() => [...PIPELINE]);
  const [filter, setFilter] = useState<ScanFilter>('all');
  const [scanRow, setScanRow] = useState<PipelineRow | null>(null);

  const counts = useMemo(() => ({ all: rows.length, ...countByScanStatus(rows) }), [rows]);

  const newReport = async () => {
    const ok = await confirm({ title: t('scr.overview.newReport.title'), message: t('scr.overview.newReport.message'), confirmLabel: t('scr.overview.newReport.confirm') });
    if (ok) void navigate('/mock/report/details');
  };

  /** A finished scan creates / updates the draft: the product is no longer overdue (clean or partial runs only). */
  const onScanFinished = (productId: string, outcome: ScanOutcome) => {
    if (outcome === 'failed') return;
    setRows((prev) => prev.map((r) => (r.productId === productId ? { ...r, status: 'ok', daysOverdue: -r.frequencyDays, lastScan: TODAY } : r)));
  };

  const overdue = counts.overdue;

  return (
    <PageLayout
      width="wide"
      description={t('scr.overview.description')}
      meta={
        isEmpty ? undefined : overdue > 0 ? (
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
      <StateGate onRetry={retry} skeleton={<OverviewSkeleton />} emptySlot={<Onboarding canWrite={canWrite} />}>
        <div className="flex flex-col gap-6">
          <ContinueCard canWrite={canWrite} onNewReport={() => void newReport()} />
          <KpiStrip />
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
          <ChartsRow />
          <ActivityFeed />
        </div>
      </StateGate>
      {scanRow && (
        <NewScanModal
          key={scanRow.productId}
          row={scanRow}
          onClose={() => setScanRow(null)}
          onFinished={onScanFinished}
        />
      )}
    </PageLayout>
  );
}


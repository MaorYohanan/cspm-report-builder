import { todayInAppZone } from '../../../api/adapters';
import { useDataMode } from '../../../api/dataMode';
import { useHrefFor } from '../../../app/hrefFor';
import { useI18n } from '../../../i18n';
import { Card, EmptyState, EnvChip, RiskTierBadge, Table, type TableColumn } from '../../../kit/data';
import { Button, ChipGroup } from '../../../kit/forms';
import { AppLink, Icon } from '../../../kit/layout';
import { TODAY, daysBetween } from '../../../mocks';
import { Glyph } from '../../report/_parts-import/shared/icons';
import { ScanStatusChip } from '../../products/_parts/common';
import type { PipelineViewRow } from './pipelineRows';
import { SCAN_FILTERS, sortByUrgency, type ScanFilter } from './scanFilters';

interface ScansTableProps {
  rows: readonly PipelineViewRow[];
  counts: Record<ScanFilter, number>;
  filter: ScanFilter;
  onFilterChange: (f: ScanFilter) => void;
  canWrite: boolean;
  onScan: (row: PipelineViewRow) => void;
  /** Row currently being scanned (its button shows the busy state). */
  busyId?: string | null;
}

export function ScansTable({ rows, counts, filter, onFilterChange, canWrite, onScan, busyId }: ScansTableProps) {
  const hrefFor = useHrefFor();
  const { t, tp, date } = useI18n();
  // "N days ago" counts from the real today (app time zone) live, from the frozen sample day in the mock.
  const today = useDataMode() === 'live' ? todayInAppZone() : TODAY;
  const shown = sortByUrgency(filter === 'all' ? rows : rows.filter((r) => r.status === filter));

  const statusDetail = (r: PipelineViewRow): string | null => {
    if (r.daysOverdue === null) return null;
    return r.daysOverdue > 0 ? tp('scr.overview.scans.lateBy', r.daysOverdue) : tp('scr.overview.scans.dueIn', Math.abs(r.daysOverdue));
  };

  const columns: TableColumn<PipelineViewRow>[] = [
    {
      id: 'product',
      header: t('scr.overview.scans.col.product'),
      cell: (r) => (
        <span className="flex flex-wrap items-baseline gap-x-2">
          <AppLink to={hrefFor('product-versions', { productId: r.productId })} className="font-semibold text-accent hover:underline">
            <bdi dir="ltr">{r.name}</bdi>
          </AppLink>
          {r.lastPublishedVersion && (
            <span className="font-mono text-xs text-muted">
              <bdi dir="ltr">v{r.lastPublishedVersion}</bdi>
            </span>
          )}
        </span>
      ),
    },
    {
      id: 'status',
      header: t('scr.overview.scans.col.status'),
      cell: (r) => (
        <div className="flex flex-col items-start gap-0.5">
          <ScanStatusChip status={r.status} />
          {statusDetail(r) && <span className="text-xs text-muted">{statusDetail(r)}</span>}
        </div>
      ),
    },
    {
      id: 'last',
      header: t('scr.pipeline.col.lastPublished'),
      cell: (r) =>
        r.lastPublishedAt ? (
          <div className="flex flex-col">
            <span className="tabular-nums">{date(r.lastPublishedAt, { dateStyle: 'medium' })}</span>
            <span className="text-xs text-muted">{tp('scr.overview.scans.ago', daysBetween(r.lastPublishedAt, today))}</span>
          </div>
        ) : (
          <span className="text-muted" aria-label={t('scr.overview.scans.never')}>
            —
          </span>
        ),
    },
    {
      id: 'next',
      header: t('scr.pipeline.col.nextDue'),
      cell: (r) => (r.nextDue ? <span className="tabular-nums">{date(r.nextDue, { dateStyle: 'medium' })}</span> : <span className="text-muted" aria-label={t('scr.overview.scans.never')}>—</span>),
    },
    {
      id: 'risk',
      header: t('scr.overview.scans.col.risk'),
      // The risk is the PUBLISHED version's: a product without one has none (not a green "0").
      cell: (r) => (r.lastPublishedVersion ? <RiskTierBadge tier={r.tier} score={r.risk} /> : <span className="text-muted" aria-label={t('scr.overview.scans.never')}>—</span>),
    },
    { id: 'owner', header: t('scr.overview.scans.col.owner'), cell: (r) => <span dir="auto">{r.owner}</span> },
    { id: 'env', header: t('scr.overview.scans.col.env'), cell: (r) => <EnvChip env={r.env} /> },
    { id: 'freq', header: t('scr.overview.scans.col.freq'), cell: (r) => <span className="text-muted">{t(`scr.products-registry.freq.${r.frequency}`)}</span> },
    {
      id: 'action',
      header: <span className="sr-only">{t('scr.overview.scans.col.action')}</span>,
      align: 'end',
      cell: (r) => (
        <Button
          size="sm"
          variant={r.status === 'overdue' ? 'primary' : 'secondary'}
          disabled={!canWrite}
          loading={busyId === r.productId}
          iconStart={<Glyph name="play" size={13} />}
          aria-label={t('scr.overview.scans.scanAria', { product: r.name })}
          onClick={() => onScan(r)}
        >
          {t('scr.overview.scans.scan')}
        </Button>
      ),
    },
  ];

  return (
    <Card
      title={t('scr.overview.scans.title')}
      subtitle={t('scr.overview.scans.subtitle')}
      flush
      actions={
        <AppLink to={hrefFor('products-registry')} className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">
          {t('scr.overview.scans.all')}
          <Icon name="chevron" directional width={14} height={14} />
        </AppLink>
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pb-3">
        <ChipGroup
          aria-label={t('scr.overview.scans.filterLabel')}
          selection="single"
          value={[filter]}
          onValueChange={(v) => onFilterChange((v[0] as ScanFilter | undefined) ?? 'all')}
          options={SCAN_FILTERS.map((f) => ({
            value: f,
            // Legacy vocabulary: Overdue / Due this month / Upcoming / Never scanned ("never" = no PUBLISHED version).
            label: f === 'all' ? t('scr.overview.scans.filter.all') : t(`scr.pipeline.status.${f}`),
            count: counts[f],
            tone: f === 'overdue' ? 'critical' : f === 'dueThisMonth' ? 'medium' : f === 'ok' ? 'low' : 'neutral',
          }))}
        />
        <span className="text-xs text-muted">{canWrite ? t('scr.pipeline.monitor.note') : t('scr.overview.scans.viewerNote')}</span>
      </div>
      <Table
        data={shown}
        columns={columns}
        getRowId={(r) => r.productId}
        caption={t('scr.overview.scans.title')}
        emptyState={<EmptyState compact icon="search-empty" title={t('scr.overview.scans.emptyTitle')} hint={t('scr.overview.scans.emptyHint')} actions={<Button size="sm" onClick={() => onFilterChange('all')}>{t('scr.overview.scans.clearFilter')}</Button>} />}
        className="border-t border-hairline"
      />
    </Card>
  );
}

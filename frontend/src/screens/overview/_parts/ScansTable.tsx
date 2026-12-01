import { useI18n } from '../../../i18n';
import { Card, EmptyState, EnvChip, RiskTierBadge, StatusBadge, Table, type TableColumn } from '../../../kit/data';
import { Button, ChipGroup } from '../../../kit/forms';
import { AppLink, Icon } from '../../../kit/layout';
import { TODAY, daysBetween, type PipelineRow } from '../../../mocks';
import { Glyph } from '../../report/_parts-import/shared/icons';
import { SCAN_FILTERS, sortByUrgency, type ScanFilter } from './scanFilters';

interface ScansTableProps {
  rows: readonly PipelineRow[];
  counts: Record<ScanFilter, number>;
  filter: ScanFilter;
  onFilterChange: (f: ScanFilter) => void;
  canWrite: boolean;
  onScan: (row: PipelineRow) => void;
  /** Row currently being scanned (its button shows the busy state). */
  busyId?: string | null;
}

export function ScansTable({ rows, counts, filter, onFilterChange, canWrite, onScan, busyId }: ScansTableProps) {
  const { t, tp, date } = useI18n();
  const shown = sortByUrgency(filter === 'all' ? rows : rows.filter((r) => r.status === filter));

  const statusDetail = (r: PipelineRow): string | null => {
    if (r.daysOverdue === null) return null;
    return r.daysOverdue > 0 ? tp('scr.overview.scans.lateBy', r.daysOverdue) : tp('scr.overview.scans.dueIn', Math.abs(r.daysOverdue));
  };

  const columns: TableColumn<PipelineRow>[] = [
    {
      id: 'product',
      header: t('scr.overview.scans.col.product'),
      cell: (r) => (
        <AppLink to={`/mock/products/versions?product=${r.productId}`} className="font-semibold text-accent hover:underline">
          <bdi dir="ltr">{r.name}</bdi>
        </AppLink>
      ),
    },
    {
      id: 'status',
      header: t('scr.overview.scans.col.status'),
      cell: (r) => (
        <div className="flex flex-col items-start gap-0.5">
          <StatusBadge status={r.status} />
          {statusDetail(r) && <span className="text-xs text-muted">{statusDetail(r)}</span>}
        </div>
      ),
    },
    {
      id: 'last',
      header: t('scr.overview.scans.col.last'),
      cell: (r) =>
        r.lastScan ? (
          <div className="flex flex-col">
            <span className="tabular-nums">{date(r.lastScan, { dateStyle: 'medium' })}</span>
            <span className="text-xs text-muted">{tp('scr.overview.scans.ago', daysBetween(r.lastScan, TODAY))}</span>
          </div>
        ) : (
          <span className="text-muted" aria-label={t('scr.overview.scans.never')}>
            —
          </span>
        ),
    },
    { id: 'risk', header: t('scr.overview.scans.col.risk'), cell: (r) => <RiskTierBadge tier={r.tier} score={r.risk} /> },
    { id: 'owner', header: t('scr.overview.scans.col.owner'), cell: (r) => <span dir="auto">{r.owner}</span> },
    { id: 'env', header: t('scr.overview.scans.col.env'), cell: (r) => <EnvChip env={r.env} /> },
    { id: 'freq', header: t('scr.overview.scans.col.freq'), cell: (r) => <span className="text-muted">{tp('scr.overview.scans.every', r.frequencyDays)}</span> },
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
        <AppLink to="/mock/products/registry" className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">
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
            label: f === 'all' ? t('scr.overview.scans.filter.all') : t(`scr.overview.scans.filter.${f}`),
            count: counts[f],
            tone: f === 'overdue' ? 'critical' : f === 'dueThisMonth' ? 'medium' : f === 'ok' ? 'low' : 'neutral',
          }))}
        />
        {!canWrite && <span className="text-xs text-muted">{t('scr.overview.scans.viewerNote')}</span>}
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

import { useI18n } from '../../../i18n';
import { StatCard } from '../../../kit/data';
import type { ScanStatus } from '../../../mocks';
import type { ScanFilter } from './scanFilters';

const ORDER: ReadonlyArray<{ status: ScanStatus; edge?: { tier: 1 | 2 | 3 | 4 } }> = [
  { status: 'overdue', edge: { tier: 4 } },
  { status: 'dueThisMonth', edge: { tier: 3 } },
  { status: 'ok', edge: { tier: 1 } },
  { status: 'noScans' },
];

/**
 * The live Overview's KPI strip: how many products are in each scan status (the server's own classification, from the last
 * PUBLISHED version of each product). The same numbers are the counts of the filter chips under it, the sidebar badge (overdue) and the bell.
 */
export function PipelineKpis({ counts }: { counts: Record<ScanFilter, number> }) {
  const { t, n } = useI18n();
  return (
    <section aria-label={t('scr.overview.live.kpi.label')} className="grid grid-cols-4 gap-4" data-testid="pipeline-kpis">
      {ORDER.map(({ status, edge }) => (
        <StatCard key={status} label={t(`scr.pipeline.status.${status}`)} value={n(counts[status])} {...(edge ? { edge } : {})} />
      ))}
    </section>
  );
}

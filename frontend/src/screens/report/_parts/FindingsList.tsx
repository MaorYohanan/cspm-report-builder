import { useMemo } from 'react';
import { priorityCode, priorityLabel, priorityRank } from '../../../lib/priority';
import { useI18n } from '../../../i18n';
import { DataTable, EmptyState, IdPill, SEV_BAR, SeverityBadge, SeveritySignal, StateBadge, type DataTableColumn } from '../../../kit/data';
import { Button } from '../../../kit/forms';
import { SEVERITIES, SEVERITY_RANK, type Severity } from '../../../mocks';
import { Avatar, TitleText } from './common';
import type { WorkFinding } from './model';

const sevKey = (s: Severity) => `severity.${s}` as const;

function FindingTitleCell({ f }: { f: WorkFinding }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col justify-center gap-1 compact:flex-row compact:items-center compact:gap-2">
      <TitleText className="text-[length:var(--fs-ui)] leading-snug font-medium compact:order-2 compact:flex-1">{f.title}</TitleText>
      <span className="flex min-w-0 items-center gap-1.5 compact:contents">
        <IdPill className="compact:order-1 compact:shrink-0">{f.id}</IdPill>
        <span className="flex items-center gap-1 compact:order-3">
          {f.state !== 'normal' && <StateBadge state={f.state} />}
          {f.looseMatch && <StateBadge state="looseMatch" />}
        </span>
      </span>
    </div>
  );
}

export interface FindingsListProps {
  rows: WorkFinding[];
  /** Per-severity size of the unfiltered report ("n of total" in group headers). */
  totals: Record<Severity, number>;
  grouped: boolean;
  selectedIds: ReadonlySet<string>;
  onSelectedIdsChange: (ids: ReadonlySet<string>) => void;
  activeId: string | null;
  onActiveIdChange: (id: string | null) => void;
  onOpen: (f: WorkFinding) => void;
  onClearFilters: () => void;
  filtered: boolean;
  /** Human-readable list of the active filters, shown in the filtered-empty state. */
  filterSummary?: string;
  /** Optional columns the View menu can hide. */
  hiddenColumns?: ReadonlySet<'owner' | 'priority'>;
  loading?: boolean;
  onSortingChange?: (sorting: Array<{ id: string; desc: boolean }>) => void;
  className?: string;
}

/** The findings grid: severity edge bar, severity signal, title with mono ID pill and state badges, owner, priority. */
export function FindingsList({ rows, totals, grouped, selectedIds, onSelectedIdsChange, activeId, onActiveIdChange, onOpen, onClearFilters, filtered, filterSummary, hiddenColumns, loading, onSortingChange, className }: FindingsListProps) {
  const { t, lang } = useI18n();

  const columns = useMemo<DataTableColumn<WorkFinding>[]>(
    () => [
      {
        id: 'severity',
        header: (
          <>
            <span className="sr-only">{t('findings.col.severity')}</span>
            <span aria-hidden="true" className="text-xs">
              {t('findings.col.severity')}
            </span>
          </>
        ),
        width: '52px',
        sortValue: (f) => String(SEVERITY_RANK[f.severity]),
        cell: (f) => (
          <span className="flex items-center gap-1.5" title={t(sevKey(f.severity))}>
            <SeveritySignal severity={f.severity} />
            <span className="sr-only">{t(sevKey(f.severity))}</span>
          </span>
        ),
      },
      { id: 'title', header: t('findings.col.title'), sortValue: (f) => f.title.toLowerCase(), cell: (f) => <FindingTitleCell f={f} /> },
      { id: 'owner', header: t('findings.col.owner'), width: '56px', align: 'center', sortValue: (f) => f.owner, cell: (f) => <Avatar name={f.owner} /> },
      { id: 'priority', header: t('scr.report-findings.col.priority'), width: '64px', align: 'center', sortValue: (f) => String(priorityRank(f.priority)), cell: (f) => <span className="font-mono text-sm font-semibold" title={priorityLabel(f.priority, lang)}>{priorityCode(f.priority) || '—'}</span> },
    ],
    [t, lang],
  );
  const visibleColumns = useMemo(() => columns.filter((c) => !hiddenColumns?.has(c.id as 'owner' | 'priority')), [columns, hiddenColumns]);

  return (
    <DataTable<WorkFinding>
      className={className}
      ariaLabel={t('scr.report-findings.list.label')}
      data={rows}
      columns={visibleColumns}
      getRowId={(f) => f.id}
      getRowLabel={(f) => `${f.id} ${f.title}`}
      selectable
      selectedIds={selectedIds}
      onSelectedIdsChange={onSelectedIdsChange}
      activeId={activeId}
      onActiveIdChange={onActiveIdChange}
      onRowActivate={onOpen}
      defaultSorting={[]}
      rowEdge={(f) => SEV_BAR[f.severity]}
      isRowDimmed={(f) => f.state !== 'normal'}
      {...(onSortingChange ? { onSortingChange } : {})}
      globalShortcuts
      loading={loading}
      {...(grouped
        ? {
            groupBy: {
              getKey: (f: WorkFinding) => f.severity,
              renderLabel: (key: string) => <SeverityBadge severity={key as Severity} signal />,
              order: SEVERITIES,
              totals,
            },
          }
        : {})}
      emptyState={
        <div data-testid="list-empty">
          <EmptyState
            icon="search-empty"
            title={filtered ? t('scr.report-findings.list.noMatch') : t('scr.report-findings.list.none')}
            hint={
              filtered ? (
                <>
                  {t('scr.report-findings.list.noMatchHint')}
                  {filterSummary && (
                    <span className="mt-2 block text-sm text-muted" dir="auto">
                      {t('scr.report-findings.list.noMatchWith', { filters: filterSummary })}
                    </span>
                  )}
                </>
              ) : undefined
            }
            actions={
              filtered ? (
                <Button variant="secondary" onClick={onClearFilters}>
                  {t('scr.report-findings.filter.clear')}
                </Button>
              ) : undefined
            }
          />
        </div>
      }
    />
  );
}

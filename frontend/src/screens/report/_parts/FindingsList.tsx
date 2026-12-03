import { useMemo } from 'react';
import { ColumnSettings } from './ColumnSettings';
import { COLUMN_IDS, moveColumn, type ColumnId } from './columnPrefs';
import { priorityCode, priorityLabel, priorityRank } from '../../../lib/priority';
import { useI18n } from '../../../i18n';
import { DataTable, EmptyState, IdPill, SEV_BAR, SeverityBadge, SeveritySignal, StateBadge, type DataTableColumn } from '../../../kit/data';
import { Button } from '../../../kit/forms';
import { SEVERITIES, SEVERITY_RANK, type Severity } from '../../../mocks';
import { Avatar, TitleText } from './common';
import type { WorkFinding } from './model';

const sevKey = (s: Severity) => `severity.${s}` as const;

function FindingTitleCell({ f }: { f: WorkFinding }) {
  const hasBadges = f.state !== 'normal' || f.looseMatch;
  return (
    <div className="flex min-w-0 flex-1 flex-col justify-center gap-1 compact:flex-row compact:items-center compact:gap-2">
      <TitleText wrap={!hasBadges} className="text-[length:var(--fs-ui)] leading-snug font-medium compact:flex-1">{f.title}</TitleText>
      {hasBadges && (
        <span className="flex items-center gap-1">
          {f.state !== 'normal' && <StateBadge state={f.state} />}
          {f.looseMatch && <StateBadge state="looseMatch" />}
        </span>
      )}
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
  /** Columns hidden by the user (the title column is never hidden). */
  hiddenColumns?: ReadonlySet<ColumnId>;
  /** Column order (default: severity, title, owner, priority). */
  columnOrder?: readonly ColumnId[];
  /** With both change handlers the header shows the settings icon and the headers can be dragged. */
  onColumnOrderChange?: (order: ColumnId[]) => void;
  onHiddenColumnsChange?: (hidden: Set<ColumnId>) => void;
  loading?: boolean;
  onSortingChange?: (sorting: Array<{ id: string; desc: boolean }>) => void;
  className?: string;
}

/** The findings grid: severity edge bar, severity signal, mono ID pill, title with state badges, owner, priority. */
export function FindingsList({ rows, totals, grouped, selectedIds, onSelectedIdsChange, activeId, onActiveIdChange, onOpen, onClearFilters, filtered, filterSummary, hiddenColumns, columnOrder, onColumnOrderChange, onHiddenColumnsChange, loading, onSortingChange, className }: FindingsListProps) {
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
      { id: 'id', header: t('findings.col.id'), width: '92px', sortValue: (f) => f.id, cell: (f) => <IdPill>{f.id}</IdPill> },
      { id: 'title', header: t('findings.col.title'), sortValue: (f) => f.title.toLowerCase(), cell: (f) => <FindingTitleCell f={f} /> },
      { id: 'owner', header: t('findings.col.owner'), width: '56px', align: 'center', sortValue: (f) => f.owner, cell: (f) => <Avatar name={f.owner} /> },
      { id: 'priority', header: t('scr.report-findings.col.priority'), width: '64px', align: 'center', sortValue: (f) => String(priorityRank(f.priority)), cell: (f) => <span className="font-mono text-sm font-semibold" title={priorityLabel(f.priority, lang)}>{priorityCode(f.priority) || '—'}</span> },
    ],
    [t, lang],
  );
  const order = columnOrder ?? COLUMN_IDS;
  const visibleColumns = useMemo(() => {
    const rank = (id: string) => order.indexOf(id as ColumnId);
    return columns.filter((c) => !hiddenColumns?.has(c.id as ColumnId)).sort((a, b) => rank(a.id) - rank(b.id));
  }, [columns, hiddenColumns, order]);
  const customisable = Boolean(onColumnOrderChange && onHiddenColumnsChange);
  const isDefault = (hiddenColumns?.size ?? 0) === 0 && order.every((id, i) => id === COLUMN_IDS[i]);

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
      {...(customisable
        ? {
            // Dropping a header on another header moves the dragged column there (hidden columns keep their place in the full order).
            onColumnReorder: (from: string, to: string) => onColumnOrderChange!(moveColumn(order, from as ColumnId, to as ColumnId)),
            headerAction: (
              <ColumnSettings
                order={order}
                hidden={hiddenColumns ?? new Set<ColumnId>()}
                onOrderChange={onColumnOrderChange!}
                onHiddenChange={onHiddenColumnsChange!}
                onReset={() => {
                  onColumnOrderChange!([...COLUMN_IDS]);
                  onHiddenColumnsChange!(new Set());
                }}
                isDefault={isDefault}
              />
            ),
          }
        : {})}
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

import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useI18n, type MessageKey } from '../../i18n';
import { Badge, Banner, EmptyState, Pagination } from '../../kit/data';
import { Button, ChipGroup, DatePicker, Field, IconButton, Input, Select } from '../../kit/forms';
import { Tooltip, toast } from '../../kit/overlays';
import { AUDIT_EVENTS, PRODUCT_BY_ID, type AuditEvent } from '../../mocks';
import { AUDIT_ACTORS, AUDIT_ENTITY_TYPES } from '../../mocks/ext-governance-admin';
import { PageLayout } from '../_layouts';
import { StateGate, useScreenState } from '../_lib';
import { GIcon } from '../governance/_parts/common/GIcon';
import { ManageTable, TableSkeleton, type MColumn } from '../governance/_parts/common/ManageTable';
import { MultiSelect } from '../governance/_parts/common/MultiSelect';
import { Mono, NoResults, PersonCell, ProductLink, ResultsBar } from '../governance/_parts/common/bits';
import { useFmt } from '../governance/_parts/common/format';
import { usePagedSorted, useRetry } from '../governance/_parts/common/hooks';
import { AdminGate } from './_parts/AdminGate';
import { AuditDetails } from './_parts/AuditDetails';
import {
  NO_FILTERS,
  actionTone,
  activePreset,
  csvFileName,
  dateOfDay,
  dayOfDate,
  downloadText,
  filterEvents,
  isFiltered,
  presetRange,
  toCsv,
  type AuditFilters,
  type DatePreset,
} from './_parts/audit';

const PAGE_SIZE = 25;
const SORTERS = { time: (e: AuditEvent) => e.at };
const ACTIONS = [...new Set(AUDIT_EVENTS.map((e) => e.action))].sort();
const PRODUCT_IDS = [...new Set(AUDIT_EVENTS.flatMap((e) => (e.productId ? [e.productId] : [])))];

export function AuditLog() {
  return (
    <AdminGate>
      <AuditKeyed />
    </AdminGate>
  );
}

function AuditKeyed() {
  const { state } = useScreenState();
  return <AuditScreen key={state} />;
}

/** Filters from the URL: `?product=` is the per-product shortcut used by links from the product pages (G8). */
function useInitialFilters(): AuditFilters {
  const [search] = useSearchParams();
  return useMemo<AuditFilters>(
    () => ({
      ...NO_FILTERS,
      actor: search.get('actor') && AUDIT_ACTORS.includes(search.get('actor') ?? '') ? (search.get('actor') as string) : 'all',
      product: PRODUCT_IDS.includes(search.get('product') ?? '') ? (search.get('product') as string) : 'all',
      ip: search.get('ip') ?? '',
      actions: (search.get('action') ?? '').split(',').filter((a) => ACTIONS.includes(a)),
    }),
    // initial value only: later edits live in component state
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
}

function AuditScreen() {
  const { t, n } = useI18n();
  const { state } = useScreenState();
  const fmt = useFmt();
  const retry = useRetry();
  const initial = useInitialFilters();

  const data = useMemo<readonly AuditEvent[]>(() => (state === 'empty' ? [] : AUDIT_EVENTS), [state]);
  const [filters, setFilters] = useState<AuditFilters>(initial);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const patch = (p: Partial<AuditFilters>) => setFilters((f) => ({ ...f, ...p }));

  const filtered = useMemo(() => filterEvents(data, filters), [data, filters]);
  const filterKey = JSON.stringify(filters);
  const paged = usePagedSorted(filtered, SORTERS, PAGE_SIZE, filterKey, { id: 'time', dir: 'desc' });
  const filtered_ = isFiltered(filters);
  const clear = () => setFilters(NO_FILTERS);
  const preset = activePreset(filters);

  const exportCsv = () => {
    if (filtered.length === 0) return;
    const ok = downloadText(csvFileName(), toCsv(filtered));
    toast.success(t('scr.admin-audit.export.done', { count: n(filtered.length) }), { description: ok ? csvFileName() : t('scr.admin-audit.export.mock') });
  };

  const toggleRow = (id: string) =>
    setExpanded((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const actionLabel = (a: string) => {
    const key = `scr.admin-audit.action.${a}` as MessageKey;
    const label = t(key);
    return label === undefined ? a : label;
  };

  const columns: MColumn<AuditEvent>[] = [
    { id: 'time', header: t('scr.admin-audit.col.time'), sortable: true, className: 'w-52 whitespace-nowrap', cell: (e) => <span className="text-md tabular-nums">{fmt.dateTime(e.at)}</span> },
    {
      id: 'actor',
      header: t('scr.admin-audit.col.actor'),
      className: 'w-52',
      cell: (e) => <PersonCell name={e.actor} sub={t(`scr.ga.role.${e.role}` as MessageKey)} />,
    },
    {
      id: 'action',
      header: t('scr.admin-audit.col.action'),
      className: 'w-[22%] min-w-52',
      cell: (e) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={actionTone(e.action)}>{actionLabel(e.action)}</Badge>
          {e.outcome === 'denied' && (
            <Badge tone="danger" icon="ban">
              {t('scr.admin-audit.outcome.denied')}
            </Badge>
          )}
          {e.outcome === 'error' && (
            <Badge tone="warning" icon="alert-triangle">
              {t('scr.admin-audit.outcome.error')}
            </Badge>
          )}
        </div>
      ),
    },
    {
      id: 'entity',
      header: t('scr.admin-audit.col.entity'),
      className: 'w-56',
      cell: (e) => (
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-xs text-muted">{t(`scr.admin-audit.entity.${e.entity.type}` as MessageKey)}</span>
          <span className="truncate" title={e.entity.id}>
            <Mono>{e.entity.id}</Mono>
          </span>
        </div>
      ),
    },
    { id: 'product', header: t('scr.admin-audit.col.product'), className: 'w-48', cell: (e) => (e.productId ? <ProductLink id={e.productId} /> : <span className="text-dimmed">–</span>) },
    {
      id: 'ip',
      header: t('scr.admin-audit.col.ip'),
      className: 'w-32',
      cell: (e) => (
        <Tooltip content={t('scr.admin-audit.filterByIp')}>
          <button type="button" onClick={() => patch({ ip: e.ip })} aria-label={t('scr.admin-audit.filterByIpLabel', { ip: e.ip })} className="kit-focus rounded-sm [--kit-radius:var(--radius-sm)] hover:underline">
            <Mono>{e.ip}</Mono>
          </button>
        </Tooltip>
      ),
    },
    {
      id: 'expand',
      header: t('scr.admin-audit.col.details'),
      srOnlyHeader: true,
      align: 'end',
      className: 'w-14',
      cell: (e) => {
        const open = expanded.has(e.id);
        return (
          <IconButton size="sm" aria-expanded={open} aria-controls={`audit-details-${e.id}`} aria-label={t(open ? 'scr.admin-audit.collapse' : 'scr.admin-audit.expand', { id: e.id })} onClick={() => toggleRow(e.id)}>
            <GIcon name={open ? 'chevron-up' : 'chevron-down'} size={16} />
          </IconButton>
        );
      },
    },
  ];

  const setPreset = (p: DatePreset | null) => patch(p ? presetRange(p) : { from: null, to: null });

  return (
    <PageLayout
      width="wide"
      description={t('scr.admin-audit.description')}
      meta={state === 'default' ? <span className="tabular-nums">{t('scr.admin-audit.meta', { count: n(data.length) })}</span> : undefined}
      actions={
        <Tooltip content={filtered.length === 0 ? t('scr.admin-audit.export.none') : t('scr.admin-audit.export.hint', { count: n(filtered.length) })}>
          <span className="inline-flex">
            <Button variant="primary" iconStart={<GIcon name="download" size={16} />} disabled={filtered.length === 0 || state === 'loading' || state === 'error'} onClick={exportCsv}>
              {t('scr.admin-audit.export', { count: n(filtered.length) })}
            </Button>
          </span>
        </Tooltip>
      }
    >
      <StateGate onRetry={retry} empty={false} skeleton={<TableSkeleton rows={9} cols={6} label={t('scr.state.loading')} />}>
        <div className="flex flex-col gap-4">
          <Banner tone="info">{t('scr.admin-audit.note')}</Banner>

          {data.length === 0 ? (
            <div data-testid="state-empty" className="rounded-lg border border-hairline bg-surface">
              <EmptyState icon="file" title={t('scr.admin-audit.empty.title')} hint={t('scr.admin-audit.empty.hint')} />
            </div>
          ) : (
            <>
              <section aria-label={t('scr.admin-audit.filters')} className="flex flex-col gap-4 rounded-lg border border-hairline bg-surface p-4 shadow-1">
                <div className="grid grid-cols-5 gap-4">
                  <Field label={t('scr.admin-audit.filter.actor')}>
                    <Select
                      value={filters.actor}
                      onValueChange={(v) => patch({ actor: v })}
                      options={[{ value: 'all', label: t('scr.admin-audit.filter.allActors') }, ...AUDIT_ACTORS.map((a) => ({ value: a, label: a }))]}
                    />
                  </Field>
                  <Field label={t('scr.admin-audit.filter.action')}>
                    <MultiSelect
                      label={t('scr.admin-audit.filter.action')}
                      placeholder={t('scr.admin-audit.filter.allActions')}
                      summary={(count) => t('scr.admin-audit.filter.actionsSelected', { count: n(count) })}
                      options={ACTIONS.map((a) => ({ value: a, label: actionLabel(a), group: t(`scr.admin-audit.group.${a.split('.')[0]}` as MessageKey) }))}
                      value={filters.actions}
                      onChange={(v) => patch({ actions: v })}
                    />
                  </Field>
                  <Field label={t('scr.admin-audit.filter.entity')}>
                    <Select
                      value={filters.entity}
                      onValueChange={(v) => patch({ entity: v })}
                      options={[{ value: 'all', label: t('scr.admin-audit.filter.allEntities') }, ...AUDIT_ENTITY_TYPES.map((x) => ({ value: x, label: t(`scr.admin-audit.entity.${x}` as MessageKey) }))]}
                    />
                  </Field>
                  <Field label={t('scr.admin-audit.filter.product')}>
                    <Select
                      value={filters.product}
                      onValueChange={(v) => patch({ product: v })}
                      options={[{ value: 'all', label: t('scr.admin-audit.filter.allProducts') }, ...PRODUCT_IDS.map((id) => ({ value: id, label: PRODUCT_BY_ID.get(id)?.name ?? id }))]}
                    />
                  </Field>
                  <Field label={t('scr.admin-audit.filter.ip')} hint={t('scr.admin-audit.filter.ipHint')}>
                    <Input dir="ltr" spellCheck={false} autoComplete="off" inputMode="decimal" className="font-mono text-start" placeholder="10.20.4.17" value={filters.ip} onChange={(e) => patch({ ip: e.target.value })} />
                  </Field>
                </div>
                <div className="flex flex-wrap items-end gap-4">
                  <Field label={t('scr.admin-audit.filter.period')} className="shrink-0">
                    <ChipGroup
                      aria-label={t('scr.admin-audit.filter.period')}
                      selection="single"
                      options={[
                        { value: 'today', label: t('scr.admin-audit.preset.today'), tone: 'accent' },
                        { value: '7d', label: t('scr.admin-audit.preset.7d'), tone: 'accent' },
                        { value: '30d', label: t('scr.admin-audit.preset.30d'), tone: 'accent' },
                      ]}
                      value={preset ? [preset] : []}
                      onValueChange={(v) => setPreset((v[0] as DatePreset | undefined) ?? null)}
                    />
                  </Field>
                  <Field label={t('scr.admin-audit.filter.from')} className="w-44">
                    <DatePicker value={dateOfDay(filters.from)} onChange={(d) => patch({ from: d ? dayOfDate(d) : null })} />
                  </Field>
                  <Field label={t('scr.admin-audit.filter.to')} className="w-44">
                    <DatePicker value={dateOfDay(filters.to)} onChange={(d) => patch({ to: d ? dayOfDate(d) : null })} />
                  </Field>
                  <div className="ms-auto self-center">
                    <ResultsBar count={filtered.length} total={data.length} onClear={filtered_ ? clear : undefined} />
                  </div>
                </div>
              </section>

              <ManageTable
                rows={paged.rows}
                columns={columns}
                getRowId={(e) => e.id}
                caption={t('scr.admin-audit.caption')}
                sort={paged.sort}
                onSort={paged.toggleSort}
                expanded={expanded}
                renderExpanded={(e) => <AuditDetails event={e} id={`audit-details-${e.id}`} />}
                empty={<NoResults onClear={clear} />}
                footer={<Pagination page={paged.page} pageCount={paged.pageCount} onPageChange={paged.setPage} total={paged.total} pageSize={PAGE_SIZE} />}
              />
            </>
          )}
        </div>
      </StateGate>
    </PageLayout>
  );
}

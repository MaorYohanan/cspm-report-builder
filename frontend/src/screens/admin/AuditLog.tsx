import { useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router';
import { useI18n } from '../../i18n';
import { Badge, Banner, EmptyState, Pagination } from '../../kit/data';
import { Button, ChipGroup, DatePicker, Field, IconButton, Input, Select } from '../../kit/forms';
import { Tooltip, toast } from '../../kit/overlays';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES, AUDIT_PAGE } from '../../lib/auditVocabulary';
import { AUDIT_EVENTS, type AuditEvent } from '../../mocks';
import { PageLayout } from '../_layouts';
import { StateGate, useScreenState } from '../_lib';
import { GIcon } from '../governance/_parts/common/GIcon';
import { ManageTable, TableSkeleton, type MColumn } from '../governance/_parts/common/ManageTable';
import { Mono, NoResults, PersonCell, ProductLink } from '../governance/_parts/common/bits';
import { useFmt } from '../governance/_parts/common/format';
import { useRetry } from '../governance/_parts/common/hooks';
import { AdminGate } from './_parts/AdminGate';
import { AuditDetails } from './_parts/AuditDetails';
import { useActionLabel, useEntityLabel } from './_parts/auditLabels';
import {
  NO_FILTERS,
  actionTone,
  activePreset,
  collectAllPages,
  csvFileName,
  dateOfDay,
  dayOfDate,
  downloadText,
  hasRangeError,
  isFiltered,
  presetRange,
  queryAudit,
  toCsv,
  type AuditFilters,
  type DatePreset,
} from './_parts/audit';

const PAGE_SIZES = [25, 50, AUDIT_PAGE.max] as const;
const INPUT_PROPS = { spellCheck: false, autoComplete: 'off', autoCapitalize: 'off' } as const;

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

/** Filters from the URL: `?product=` is the per-product shortcut used by links from the product pages (G8). Applied once at load. */
function useInitialFilters(): AuditFilters {
  const [search] = useSearchParams();
  return useMemo<AuditFilters>(
    () => ({
      ...NO_FILTERS,
      actor: search.get('actor') ?? '',
      action: search.get('action') ?? '',
      entityType: search.get('entity_type') ?? '',
      entityId: search.get('entity_id') ?? '',
      productId: search.get('product') ?? '',
      ip: search.get('ip') ?? '',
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
  const actionLabel = useActionLabel();
  const entityLabel = useEntityLabel();
  const initial = useInitialFilters();

  const data = useMemo<readonly AuditEvent[]>(() => (state === 'empty' ? [] : AUDIT_EVENTS), [state]);
  // Like the legacy form: edits are a draft; "Filter" applies them (one request), "Reset" clears them. No request per keystroke.
  const [draft, setDraft] = useState<AuditFilters>(initial);
  const [applied, setApplied] = useState<AuditFilters>(initial);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(AUDIT_PAGE.default);
  const [rangeError, setRangeError] = useState(false);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [exporting, setExporting] = useState(false);
  const patch = (p: Partial<AuditFilters>) => {
    setDraft((f) => ({ ...f, ...p }));
    setRangeError(false);
  };

  const result = useMemo(() => queryAudit(data, applied, page, pageSize), [data, applied, page, pageSize]);
  const pageCount = Math.max(1, Math.ceil(result.total / result.pageSize));
  const filtered = isFiltered(applied);
  const preset = activePreset(draft);

  const apply = (next: AuditFilters) => {
    if (hasRangeError(next)) {
      setRangeError(true);
      return;
    }
    setRangeError(false);
    setApplied(next);
    setPage(1);
    setExpanded(new Set());
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    apply(draft);
  };
  const reset = () => {
    setDraft(NO_FILTERS);
    setRangeError(false);
    setApplied(NO_FILTERS);
    setPage(1);
    setExpanded(new Set());
  };
  const filterByIp = (ip: string) => {
    const next = { ...draft, ip };
    setDraft(next);
    apply(next);
  };

  const exportCsv = () => {
    if (result.total === 0 || exporting) return;
    setExporting(true);
    // The API has no export endpoint: the "filtered set" is gathered page by page (100 rows per request).
    const { rows, requests } = collectAllPages(data, applied);
    const ok = downloadText(csvFileName(), toCsv(rows));
    setExporting(false);
    toast.success(t('scr.admin-audit.export.done', { count: n(rows.length), requests: n(requests) }), { description: ok ? csvFileName() : t('scr.admin-audit.export.mock') });
  };

  const toggleRow = (id: string) =>
    setExpanded((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const columns: MColumn<AuditEvent>[] = [
    {
      id: 'time',
      header: t('scr.admin-audit.col.time'),
      className: 'w-52 whitespace-nowrap',
      cell: (e) => (
        <span className="text-md tabular-nums" title={e.at}>
          {fmt.dateTime(e.at)}
        </span>
      ),
    },
    { id: 'actor', header: t('scr.admin-audit.col.actor'), className: 'w-52', cell: (e) => <PersonCell name={e.actor} /> },
    {
      id: 'action',
      header: t('scr.admin-audit.col.action'),
      className: 'w-[22%] min-w-52',
      cell: (e) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={actionTone(e.action)}>{actionLabel(e.action)}</Badge>
        </div>
      ),
    },
    {
      id: 'entity',
      header: t('scr.admin-audit.col.entity'),
      className: 'w-56',
      cell: (e) => (
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-xs text-muted">{entityLabel(e.entity.type)}</span>
          <span className="truncate" title={e.entity.id ?? undefined}>
            {e.entity.id ? <Mono>{e.entity.id}</Mono> : <span className="text-dimmed">–</span>}
          </span>
        </div>
      ),
    },
    { id: 'product', header: t('scr.admin-audit.col.product'), className: 'w-48', cell: (e) => (e.productId ? <ProductLink id={e.productId} /> : <span className="text-dimmed">–</span>) },
    {
      id: 'ip',
      header: t('scr.admin-audit.col.ip'),
      className: 'w-32',
      cell: (e) => {
        const ip = e.ip;
        if (!ip) return <span className="text-dimmed">–</span>;
        return (
          <Tooltip content={t('scr.admin-audit.filterByIp')}>
            <button type="button" onClick={() => filterByIp(ip)} aria-label={t('scr.admin-audit.filterByIpLabel', { ip })} className="kit-focus rounded-sm [--kit-radius:var(--radius-sm)] hover:underline">
              <Mono>{ip}</Mono>
            </button>
          </Tooltip>
        );
      },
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
  const total = result.total;

  return (
    <PageLayout
      width="wide"
      description={t('scr.admin-audit.description')}
      meta={state === 'default' ? <span className="tabular-nums">{t(filtered ? 'scr.admin-audit.meta.filtered' : 'scr.admin-audit.meta', { count: n(total) })}</span> : undefined}
      actions={
        <Tooltip content={total === 0 ? t('scr.admin-audit.export.none') : t('scr.admin-audit.export.hint', { count: n(total), pages: n(Math.ceil(total / AUDIT_PAGE.max)) })}>
          <span className="inline-flex">
            <Button variant="primary" iconStart={<GIcon name="download" size={16} />} loading={exporting} disabled={total === 0 || state === 'loading' || state === 'error'} onClick={exportCsv}>
              {t('scr.admin-audit.export', { count: n(total) })}
            </Button>
          </span>
        </Tooltip>
      }
    >
      <StateGate onRetry={retry} empty={false} skeleton={<TableSkeleton rows={9} cols={6} label={t('scr.state.loading')} />}>
        <div className="flex flex-col gap-4">
          <Banner tone="info">
            <p>{t('scr.admin-audit.note')}</p>
            <p className="mt-1.5">{t('scr.admin-audit.note.findings')}</p>
          </Banner>

          {data.length === 0 ? (
            <div data-testid="state-empty" className="rounded-lg border border-hairline bg-surface">
              <EmptyState icon="file" title={t('scr.admin-audit.empty.title')} hint={t('scr.admin-audit.empty.hint')} />
            </div>
          ) : (
            <>
              <form aria-label={t('scr.admin-audit.filters')} onSubmit={submit} noValidate className="flex flex-col gap-4 rounded-lg border border-hairline bg-surface p-4 shadow-1">
                <div className="grid grid-cols-4 gap-4">
                  <Field label={t('scr.admin-audit.filter.actor')} hint={t('scr.admin-audit.filter.exact')}>
                    <Input dir="ltr" {...INPUT_PROPS} className="text-start" placeholder="user@company.com" value={draft.actor} onChange={(e) => patch({ actor: e.target.value })} />
                  </Field>
                  <Field label={t('scr.admin-audit.filter.action')} hint={t('scr.admin-audit.filter.actionHint')}>
                    <Input dir="ltr" {...INPUT_PROPS} list="audit-action-keys" className="font-mono text-start" placeholder="version.publish" value={draft.action} onChange={(e) => patch({ action: e.target.value })} />
                  </Field>
                  <Field label={t('scr.admin-audit.filter.entity')} hint={t('scr.admin-audit.filter.exact')}>
                    <Input dir="ltr" {...INPUT_PROPS} list="audit-entity-types" className="font-mono text-start" placeholder="version" value={draft.entityType} onChange={(e) => patch({ entityType: e.target.value })} />
                  </Field>
                  <Field label={t('scr.admin-audit.filter.entityId')} hint={t('scr.admin-audit.filter.exact')}>
                    <Input dir="auto" {...INPUT_PROPS} className="text-start" value={draft.entityId} onChange={(e) => patch({ entityId: e.target.value })} />
                  </Field>
                  <Field label={t('scr.admin-audit.filter.product')} hint={t('scr.admin-audit.filter.productHint')}>
                    <Input dir="ltr" {...INPUT_PROPS} className="font-mono text-start" placeholder="payments-platform" value={draft.productId} onChange={(e) => patch({ productId: e.target.value })} />
                  </Field>
                  <Field label={t('scr.admin-audit.filter.ip')} hint={t('scr.admin-audit.filter.ipHint')}>
                    <Input dir="ltr" {...INPUT_PROPS} maxLength={64} className="font-mono text-start" placeholder="10.20.4.17" value={draft.ip} onChange={(e) => patch({ ip: e.target.value })} />
                  </Field>
                  <Field label={t('scr.admin-audit.filter.from')}>
                    <DatePicker value={dateOfDay(draft.from)} onChange={(d) => patch({ from: d ? dayOfDate(d) : null })} />
                  </Field>
                  <Field label={t('scr.admin-audit.filter.to')}>
                    <DatePicker value={dateOfDay(draft.to)} onChange={(d) => patch({ to: d ? dayOfDate(d) : null })} />
                  </Field>
                </div>
                <datalist id="audit-action-keys">
                  {AUDIT_ACTIONS.map((a) => (
                    <option key={a} value={a} label={actionLabel(a)} />
                  ))}
                </datalist>
                <datalist id="audit-entity-types">
                  {AUDIT_ENTITY_TYPES.map((x) => (
                    <option key={x} value={x} label={entityLabel(x)} />
                  ))}
                </datalist>
                <div className="flex flex-wrap items-end gap-4">
                  <Field label={t('scr.admin-audit.filter.period')} hint={t('scr.admin-audit.filter.periodHint')} className="shrink-0">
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
                  <div className="flex items-center gap-2">
                    <Button type="submit" variant="primary">
                      {t('scr.admin-audit.filter.apply')}
                    </Button>
                    <Button type="button" variant="secondary" onClick={reset}>
                      {t('scr.admin-audit.filter.reset')}
                    </Button>
                  </div>
                  <div className="ms-auto flex flex-wrap items-center gap-4 self-center">
                    <div className="w-32">
                      <Select
                        size="sm"
                        aria-label={t('scr.admin-audit.pageSize')}
                        value={String(pageSize)}
                        onValueChange={(v) => {
                          setPageSize(Number(v));
                          setPage(1);
                        }}
                        options={PAGE_SIZES.map((s) => ({ value: String(s), label: t('scr.admin-audit.pageSizeOption', { count: n(s) }) }))}
                      />
                    </div>
                    
                  </div>
                </div>
                {rangeError && (
                  <p role="alert" className="text-sm font-medium text-danger">
                    {t('scr.admin-audit.filter.rangeError')}
                  </p>
                )}
              </form>

              <ManageTable
                rows={result.items}
                columns={columns}
                getRowId={(e) => e.id}
                caption={t('scr.admin-audit.caption')}
                expanded={expanded}
                renderExpanded={(e) => <AuditDetails event={e} id={`audit-details-${e.id}`} />}
                empty={<NoResults onClear={reset} />}
                footer={<Pagination page={result.page} pageCount={pageCount} onPageChange={setPage} total={result.total} pageSize={result.pageSize} />}
              />
            </>
          )}
        </div>
      </StateGate>
    </PageLayout>
  );
}

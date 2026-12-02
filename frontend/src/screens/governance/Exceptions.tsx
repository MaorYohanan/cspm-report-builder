import { useMemo, useState } from 'react';
import { useHrefFor } from '../../app/hrefFor';
import type { ExceptionLive } from '../../api/domain';
import { messageKeyOf } from '../../api/errorMessages';
import { useExceptions } from '../../data';
import { useI18n } from '../../i18n';
import { Badge, CategoryBadge, IdPill, Pagination, SeverityBadge, StateBadge } from '../../kit/data';
import { Button, ChipGroup, SearchField, Select } from '../../kit/forms';
import { AppLink } from '../../kit/layout';
import { toast } from '../../kit/overlays';
import { SEVERITIES, type Severity } from '../../mocks';
import { PageLayout } from '../_layouts';
import { StateGate, useScreenState } from '../_lib';
import { KindHelp } from './_parts/KindHelp';
import { GIcon } from './_parts/common/GIcon';
import { ManageTable, TableSkeleton, type MColumn } from './_parts/common/ManageTable';
import { LtrTitle, NoResults, ProductLink, ResultsBar, Toolbar } from './_parts/common/bits';
import { useFmt } from './_parts/common/format';
import { usePagedSorted, useRetry } from './_parts/common/hooks';

const PAGE_SIZE = 15;
/** The filter chips: two kinds plus the independent `temporary` flag (a temporary exception is also an exclude or an acknowledge). */
const FILTER_KINDS = ['exclude', 'acknowledge', 'temporary'] as const;
type FilterKind = (typeof FILTER_KINDS)[number];
const KIND_BADGE = { exclude: 'excluded', acknowledge: 'acknowledged' } as const;
const SEV_RANK: Record<Severity, number> = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };
/** The API sends a free string: a severity this client does not know sorts last and renders raw. */
const isSeverity = (v: string): v is Severity => (SEVERITIES as readonly string[]).includes(v);
const SORTERS = {
  kind: (r: ExceptionLive) => (r.kind === 'exclude' ? 0 : 1) + (r.temporary ? 2 : 0),
  finding: (r: ExceptionLive) => r.title.toLowerCase(),
  severity: (r: ExceptionLive) => (isSeverity(r.severity) ? SEV_RANK[r.severity] : -1),
  category: (r: ExceptionLive) => r.category,
  product: (r: ExceptionLive) => r.productName,
  published: (r: ExceptionLive) => r.publishedAt,
};
const matchesKind = (r: ExceptionLive, k: FilterKind): boolean => (k === 'temporary' ? r.temporary : r.kind === k);

export function Exceptions() {
  const { state } = useScreenState();
  return <ExceptionsScreen key={state} />;
}

function ExceptionsScreen() {
  const { t, n } = useI18n();
  const fmt = useFmt();
  const retry = useRetry();
  const source = useExceptions();

  const data = useMemo<readonly ExceptionLive[]>(() => source.data?.records ?? [], [source.data]);
  const withoutPublished = source.data?.withoutPublished ?? [];
  const [query, setQuery] = useState('');
  const [severity, setSeverity] = useState('all');
  const [product, setProduct] = useState('all');
  const [kinds, setKinds] = useState<string[]>([]);
  const [refreshing, setRefreshing] = useState(false);

  const q = query.trim().toLowerCase();
  const kindCounts = useMemo(() => {
    const out: Record<FilterKind, number> = { exclude: 0, acknowledge: 0, temporary: 0 };
    for (const r of data) for (const k of FILTER_KINDS) if (matchesKind(r, k)) out[k] += 1;
    return out;
  }, [data]);
  const productOptions = useMemo(() => {
    const products = new Map(data.map((r) => [r.productId, r.productName]));
    return [{ value: 'all', label: t('scr.gov-exceptions.filter.allProducts') }, ...[...products].map(([id, name]) => ({ value: id, label: name }))];
  }, [data, t]);

  const filtered = useMemo(
    () =>
      data.filter(
        (r) =>
          (kinds.length === 0 || kinds.some((k) => matchesKind(r, k as FilterKind))) &&
          (severity === 'all' || r.severity === severity) &&
          (product === 'all' || r.productId === product) &&
          (!q || `${r.title} ${r.findingId} ${r.reason} ${r.productName}`.toLowerCase().includes(q)),
      ),
    [data, kinds, severity, product, q],
  );
  const filterKey = `${q}|${severity}|${product}|${kinds.join(',')}`;
  const paged = usePagedSorted(filtered, SORTERS, PAGE_SIZE, filterKey, { id: 'published', dir: 'desc' });
  const hasFilters = filterKey !== '|all|all|';
  const clear = () => {
    setQuery('');
    setSeverity('all');
    setProduct('all');
    setKinds([]);
  };

  const { refresh: refreshList } = source.actions;
  const refresh = () => {
    if (refreshing) return;
    setRefreshing(true);
    refreshList().then(
      () => {
        setRefreshing(false);
        toast.success(t('scr.gov-exceptions.refreshed'));
      },
      (e: unknown) => {
        setRefreshing(false);
        toast.error(t(messageKeyOf(e)));
      },
    );
  };

  const columns: MColumn<ExceptionLive>[] = [
    {
      id: 'kind',
      header: t('scr.gov-exceptions.col.kind'),
      sortable: true,
      className: 'w-40',
      cell: (r) => (
        <span className="flex flex-wrap items-center gap-1.5">
          <StateBadge state={KIND_BADGE[r.kind]} />
          {r.temporary && <StateBadge state="temporary" />}
        </span>
      ),
    },
    {
      id: 'finding',
      header: t('scr.gov-exceptions.col.finding'),
      sortable: true,
      className: 'w-[32%] max-w-0 min-w-56',
      cell: (r) => (
        <div className="flex min-w-0 flex-col gap-1">
          <span className="flex">
            <IdPill>{r.findingId}</IdPill>
          </span>
          <LtrTitle className="text-md text-heading">{r.title}</LtrTitle>
        </div>
      ),
    },
    { id: 'severity', header: t('scr.gov-exceptions.col.severity'), sortable: true, className: 'w-28', cell: (r) => (isSeverity(r.severity) ? <SeverityBadge severity={r.severity} /> : <Badge tone="neutral">{r.severity || '–'}</Badge>) },
    { id: 'category', header: t('scr.gov-exceptions.col.category'), sortable: true, className: 'w-24', cell: (r) => <CategoryBadge code={r.category} /> },
    { id: 'product', header: t('scr.gov-exceptions.col.product'), sortable: true, className: 'w-40', cell: (r) => <ProductLink id={r.productId} name={r.productName} /> },
    {
      id: 'reason',
      header: t('scr.gov-exceptions.col.reason'),
      className: 'w-[22%] max-w-0 min-w-48',
      cell: (r) => (
        <span className="line-clamp-2 text-md text-ink" title={r.reason}>
          <bdi dir="auto">{r.reason || '–'}</bdi>
        </span>
      ),
    },
    { id: 'published', header: t('scr.gov-exceptions.col.published'), sortable: true, className: 'w-36', cell: (r) => <span className="text-md tabular-nums">{fmt.date(r.publishedAt)}</span> },
  ];

  const description = (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span>{t('scr.gov-exceptions.description')}</span>
      <KindHelp />
    </span>
  );

  return (
    <PageLayout
      width="wide"
      description={description}
      actions={
        <>
          <span className="text-sm text-muted tabular-nums" aria-live="polite">
            {source.updatedAt ? t('scr.gov-exceptions.updatedAt', { time: fmt.time(source.updatedAt) }) : ''}
          </span>
          <Button variant="secondary" iconStart={<GIcon name="refresh" size={16} />} loading={refreshing} onClick={refresh}>
            {t('scr.gov-exceptions.refresh')}
          </Button>
        </>
      }
    >
      <StateGate
        status={source.status}
        error={source.error}
        onRetry={() => {
          retry();
          source.refetch();
        }}
        empty={false}
        skeleton={<TableSkeleton rows={9} cols={6} label={t('scr.state.loading')} />}
      >
        {data.length === 0 ? (
          <div className="flex flex-col gap-4">
            <div data-testid="state-empty" className="rounded-lg border border-hairline bg-surface">
              <NoExceptions />
            </div>
            <NoPublishedNote products={withoutPublished} />
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-3">
              <Toolbar>
                <div className="w-80 max-w-full">
                  <SearchField
                    aria-label={t('scr.gov-exceptions.filter.search')}
                    placeholder={t('scr.gov-exceptions.filter.searchPlaceholder')}
                    value={query}
                    onValueChange={setQuery}
                    focusHotkey="/"
                  />
                </div>
                <div className="w-44">
                  <Select
                    aria-label={t('scr.gov-exceptions.filter.severity')}
                    value={severity}
                    onValueChange={setSeverity}
                    options={[{ value: 'all', label: t('scr.gov-exceptions.filter.allSeverities') }, ...SEVERITIES.map((s) => ({ value: s, label: t(`severity.${s}`) }))]}
                  />
                </div>
                <div className="w-56">
                  <Select aria-label={t('scr.gov-exceptions.filter.product')} value={product} onValueChange={setProduct} options={productOptions} />
                </div>
              </Toolbar>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <ChipGroup
                  aria-label={t('scr.gov-exceptions.filter.kind')}
                  options={FILTER_KINDS.map((k) => ({
                    value: k,
                    label: t(`scr.gov-exceptions.kind.${k}`),
                    count: kindCounts[k],
                    tone: k === 'temporary' ? 'accent' : k === 'acknowledge' ? 'info' : 'neutral',
                  }))}
                  value={kinds}
                  onValueChange={setKinds}
                />
                <ResultsBar count={filtered.length} total={data.length} onClear={hasFilters ? clear : undefined} />
              </div>
            </div>
            <ManageTable
              rows={paged.rows}
              columns={columns}
              getRowId={(r) => r.id}
              caption={t('scr.gov-exceptions.caption')}
              sort={paged.sort}
              onSort={paged.toggleSort}
              empty={<NoResults onClear={clear} />}
              footer={
                paged.pageCount > 1 ? (
                  <Pagination page={paged.page} pageCount={paged.pageCount} onPageChange={paged.setPage} total={paged.total} pageSize={PAGE_SIZE} />
                ) : (
                  <p className="text-sm text-muted tabular-nums">{t('scr.gov-exceptions.footerCount', { count: n(paged.total) })}</p>
                )
              }
            />
            <NoPublishedNote products={withoutPublished} />
          </div>
        )}
      </StateGate>
    </PageLayout>
  );
}

/** The legacy placeholder rows: products with no published version have nothing to list (drafts are never read). */
function NoPublishedNote({ products }: { products: ReadonlyArray<{ productId: string; productName: string }> }) {
  const { t } = useI18n();
  if (products.length === 0) return null;
  return (
    <p className="text-sm text-muted" data-testid="no-published">
      {t('scr.gov-exceptions.noPublished', { names: products.map((p) => p.productName).join(', ') })}
    </p>
  );
}

function NoExceptions() {
  const { t } = useI18n();
  const hrefFor = useHrefFor();
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-14 text-center">
      <span aria-hidden="true" className="grid size-14 place-items-center rounded-pill bg-sunken text-muted">
        <GIcon name="shield-check" size={26} />
      </span>
      <p className="text-lg font-semibold text-heading">{t('scr.gov-exceptions.empty.title')}</p>
      <p className="max-w-md text-md text-muted">{t('scr.gov-exceptions.empty.hint')}</p>
      <AppLink to={hrefFor('report-findings')} className="kit-focus mt-1 inline-flex min-h-[var(--control-h)] items-center rounded-md border border-control bg-surface px-4 text-[length:var(--fs-ui)] font-medium text-ink [--kit-radius:var(--radius-md)] hover:bg-hover">
        {t('scr.gov-exceptions.empty.action')}
      </AppLink>
    </div>
  );
}

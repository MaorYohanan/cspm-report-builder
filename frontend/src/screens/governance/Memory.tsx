import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n, type MessageKey } from '../../i18n';
import { Banner, EmptyState, Pagination, StatCard, StateBadge } from '../../kit/data';
import { IconButton, SearchField, Select } from '../../kit/forms';
import { Tooltip, toast } from '../../kit/overlays';
import { MEMORY_ENTRIES, PRODUCT_BY_ID, type MemoryEntry } from '../../mocks';
import { PageLayout } from '../_layouts';
import { StateGate, useScreenState } from '../_lib';
import { MemoryBulkBar, MemoryStatusFilter, StaleCleanupBanner, confirmRemoveEntries, countMemory, effectiveSelection, matchesFilter, type MemoryFilterId } from '../_shared-memory';
import { MemoryDrawer, MemoryStatusBadge } from './_parts/MemoryDrawer';
import { GIcon } from './_parts/common/GIcon';
import { ManageTable, TableSkeleton, type MColumn } from './_parts/common/ManageTable';
import { Mono, NoResults, ProductLink, ResultsBar, Toolbar, ViewerNote } from './_parts/common/bits';
import { useFmt } from './_parts/common/format';
import { useOpenParam, usePagedSorted, useRetry } from './_parts/common/hooks';

const PAGE_SIZE = 20;
const STATUS_RANK = { stale: 0, active: 1, tempConsumed: 2 } as const;
const SOURCES = ['delete', 'exception', 'temp_excepted', 'manual'] as const;
const SORTERS = {
  entry: (e: MemoryEntry) => e.ruleKey,
  product: (e: MemoryEntry) => PRODUCT_BY_ID.get(e.productId)?.name ?? e.productId,
  status: (e: MemoryEntry) => STATUS_RANK[e.status],
  source: (e: MemoryEntry) => e.source,
  lastSeen: (e: MemoryEntry) => e.lastSeen ?? '',
  created: (e: MemoryEntry) => e.createdAt,
};

export function Memory() {
  const { state } = useScreenState();
  return <MemoryScreen key={state} />;
}

function MemoryScreen() {
  const i18n = useI18n();
  const { t, tp, n } = i18n;
  const { state, canWrite } = useScreenState();
  const fmt = useFmt();
  const retry = useRetry();
  const openParam = useOpenParam();

  const [entries, setEntries] = useState<readonly MemoryEntry[]>(() => (state === 'empty' ? [] : MEMORY_ENTRIES));
  const [query, setQuery] = useState('');
  const [product, setProduct] = useState('all');
  const [source, setSource] = useState('all');
  const [filter, setFilter] = useState<MemoryFilterId>('all');
  const [cleanupDismissed, setCleanupDismissed] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);
  const [focusBar, setFocusBar] = useState(0);
  useEffect(() => {
    if (focusBar > 0) barRef.current?.focus();
  }, [focusBar]);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [openId, setOpenId] = useState<string | null>(() => (openParam && MEMORY_ENTRIES.some((e) => e.id === openParam) ? openParam : null));

  const counts = useMemo(() => countMemory(entries), [entries]);
  const productOptions = useMemo(() => [{ value: 'all', label: t('scr.gov-memory.filter.allProducts') }, ...[...new Set(entries.map((e) => e.productId))].map((id) => ({ value: id, label: PRODUCT_BY_ID.get(id)?.name ?? id }))], [entries, t]);

  const q = query.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      entries.filter(
        (e) =>
          (product === 'all' || e.productId === product) &&
          (source === 'all' || e.source === source) &&
          matchesFilter(e, filter) &&
          (!q || `${e.ruleKey} ${e.reason} ${e.subscription}`.toLowerCase().includes(q)),
      ),
    [entries, product, source, filter, q],
  );
  const filterKey = `${q}|${product}|${source}|${filter}`;
  const hasFilters = filterKey !== '|all|all|all';
  const paged = usePagedSorted(filtered, SORTERS, PAGE_SIZE, filterKey, { id: 'status', dir: 'asc' });
  const clear = () => {
    setQuery('');
    setProduct('all');
    setSource('all');
    setFilter('all');
  };
  const opened = entries.find((e) => e.id === openId) ?? null;

  /** Confirm (danger when an active entry is included), then removal of EXACTLY `list`, with an undo in the toast. */
  const removeEntries = async (list: readonly MemoryEntry[]) => {
    if (list.length === 0) return;
    const ok = await confirmRemoveEntries(i18n, list, (e) => e.ruleKey);
    if (!ok) return;
    const ids = new Set(list.map((e) => e.id));
    setEntries((prev) => prev.filter((e) => !ids.has(e.id)));
    setSelected(new Set());
    if (!entries.some((e) => !ids.has(e.id) && matchesFilter(e, filter))) setFilter('all'); // the chip just emptied: go back to All
    setOpenId((cur) => (cur && ids.has(cur) ? null : cur));
    toast.success(tp('scr.memory-ui.toast.removed', list.length), {
      action: { label: t('scr.gov-memory.toast.undo'), onClick: () => setEntries((prev) => [...prev, ...list]) },
    });
  };

  const columns: MColumn<MemoryEntry>[] = [
    {
      id: 'entry',
      header: t('scr.gov-memory.col.entry'),
      sortable: true,
      className: 'w-[40%] max-w-0 min-w-64',
      cell: (e) => (
        <div className="flex min-w-0 flex-col gap-0.5">
          <button type="button" onClick={() => setOpenId(e.id)} className="kit-focus flex min-w-0 rounded-sm text-start [--kit-radius:var(--radius-sm)] hover:underline" aria-label={t('scr.gov-memory.openLabel', { key: e.ruleKey })}>
            <span dir="ltr" className="min-w-0 truncate text-md font-medium text-heading" title={e.ruleKey}>
              {e.ruleKey}
            </span>
          </button>
          <span className="line-clamp-1 text-xs text-muted" title={e.reason}>
            <bdi dir="auto">{e.reason}</bdi>
          </span>
        </div>
      ),
    },
    {
      id: 'product',
      header: t('scr.gov-memory.col.product'),
      sortable: true,
      className: 'w-44',
      cell: (e) => (
        <div className="flex flex-col gap-0.5">
          <ProductLink id={e.productId} dimmed={e.status === 'tempConsumed'} />
          <Mono className="text-xs text-muted">{e.subscription}</Mono>
        </div>
      ),
    },
    {
      id: 'status',
      header: t('scr.gov-memory.col.status'),
      sortable: true,
      className: 'w-44',
      cell: (e) => (
        <div className="flex flex-wrap items-center gap-1">
          <MemoryStatusBadge status={e.status} />
          {e.looseMatch && <StateBadge state="looseMatch" />}
        </div>
      ),
    },
    { id: 'source', header: t('scr.gov-memory.col.source'), sortable: true, className: 'w-32', cell: (e) => <span className="text-md">{t(`scr.gov-memory.source.${e.source}` as MessageKey)}</span> },
    { id: 'lastSeen', header: t('scr.gov-memory.col.lastSeen'), sortable: true, className: 'w-40', cell: (e) => <span className="text-md tabular-nums">{e.lastSeen ? fmt.date(e.lastSeen) : t('scr.gov-memory.never')}</span> },
    {
      id: 'open',
      header: t('scr.ga.details'),
      srOnlyHeader: true,
      align: 'end',
      className: 'w-16',
      cell: (e) => (
        <Tooltip content={t('scr.ga.details')}>
          <IconButton size="sm" aria-label={t('scr.gov-memory.openLabel', { key: e.ruleKey })} onClick={() => setOpenId(e.id)}>
            <GIcon name="chevron" size={16} className="flip-rtl" />
          </IconButton>
        </Tooltip>
      ),
    },
  ];

  const staleEntries = entries.filter((e) => e.status === 'stale');
  // The bulk action targets EXACTLY the selected entries that match the current filters (selection can span pages).
  const matchingPicked = effectiveSelection(filtered, selected);
  const pickedIds = new Set(matchingPicked.map((e) => e.id));
  const allPagePicked = paged.rows.length > 0 && paged.rows.every((e) => pickedIds.has(e.id));

  /** Clean-up suggestion: all products, only the stale filter, every stale entry selected, focus on the bulk bar; nothing is removed yet. */
  const reviewStale = () => {
    clear();
    setFilter('stale');
    setSelected(new Set(staleEntries.map((e) => e.id)));
    setFocusBar((k) => k + 1);
  };

  return (
    <PageLayout
      width="wide"
      description={t('scr.gov-memory.description')}
    >
      <StateGate onRetry={retry} empty={false} skeleton={<TableSkeleton rows={8} cols={6} label={t('scr.state.loading')} />}>
        <div className="flex flex-col gap-5">
          {!canWrite && state !== 'readonly' && <ViewerNote />}
          {entries.length === 0 ? (
            <div data-testid="state-empty" className="rounded-lg border border-hairline bg-surface">
              <EmptyState icon="inbox" title={t('scr.gov-memory.empty.title')} hint={t('scr.gov-memory.empty.hint')} />
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-4 xl:grid-cols-4" role="group" aria-label={t('scr.gov-memory.summary')}>
                <StatCard label={t('scr.gov-memory.card.total')} value={n(counts.all)} hint={t('scr.gov-memory.card.totalHint', { count: n(new Set(entries.map((e) => e.productId)).size) })} />
                <StatCard label={t('scr.gov-memory.status.active')} value={n(counts.active)} hint={t('scr.gov-memory.card.activeHint')} />
                <StatCard label={t('scr.gov-memory.status.stale')} value={n(counts.stale)} edge={counts.stale > 0 ? { severity: 'medium' } : undefined} hint={t('scr.gov-memory.card.staleHint')} />
                <StatCard label={t('scr.gov-memory.card.loose')} value={n(counts.loose)} edge={counts.loose > 0 ? { severity: 'high' } : undefined} hint={t('scr.gov-memory.card.looseHint')} />
              </div>

              <Banner tone="info" title={t('scr.gov-memory.how.title')}>
                {t('scr.gov-memory.how.body')}
              </Banner>

              {canWrite && !cleanupDismissed && counts.stale > 0 && <StaleCleanupBanner count={counts.stale} onReview={reviewStale} onDismiss={() => setCleanupDismissed(true)} />}

              <Toolbar>
                <div className="w-80 max-w-full">
                  <SearchField aria-label={t('scr.gov-memory.filter.search')} placeholder={t('scr.gov-memory.filter.searchPlaceholder')} value={query} onValueChange={setQuery} focusHotkey="/" />
                </div>
                <div className="w-52">
                  <Select aria-label={t('scr.gov-memory.filter.product')} value={product} onValueChange={setProduct} options={productOptions} />
                </div>
                <div className="w-44">
                  <Select
                    aria-label={t('scr.gov-memory.filter.source')}
                    value={source}
                    onValueChange={setSource}
                    options={[{ value: 'all', label: t('scr.gov-memory.filter.allSources') }, ...SOURCES.map((s) => ({ value: s, label: t(`scr.gov-memory.source.${s}` as MessageKey) }))]}
                  />
                </div>
              </Toolbar>
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <MemoryStatusFilter label={t('scr.gov-memory.filter.status')} value={filter} onChange={setFilter} counts={counts} />
                <ResultsBar count={filtered.length} total={entries.length} onClear={hasFilters ? clear : undefined} />
              </div>
              {canWrite && matchingPicked.length > 0 && (
                <MemoryBulkBar
                  ref={barRef}
                  count={matchingPicked.length}
                  onRemove={() => void removeEntries(matchingPicked)}
                  onClear={() => setSelected(new Set())}
                  matching={allPagePicked && matchingPicked.length < filtered.length ? { total: filtered.length, onSelectAll: () => setSelected(new Set(filtered.map((e) => e.id))) } : undefined}
                  allMatchingSelected={allPagePicked && matchingPicked.length === filtered.length && filtered.length > paged.rows.length}
                />
              )}

              <ManageTable
                rows={paged.rows}
                columns={columns}
                getRowId={(e) => e.id}
                caption={t('scr.gov-memory.caption')}
                selectable={canWrite}
                selected={pickedIds}
                onSelectedChange={setSelected}
                getRowLabel={(e) => t('scr.gov-memory.selectLabel', { key: e.ruleKey })}
                sort={paged.sort}
                onSort={paged.toggleSort}
                isDimmed={(e) => e.status === 'tempConsumed'}
                isActive={(e) => e.id === openId}
                empty={<NoResults onClear={clear} />}
                footer={paged.pageCount > 1 ? <Pagination page={paged.page} pageCount={paged.pageCount} onPageChange={paged.setPage} total={paged.total} pageSize={PAGE_SIZE} /> : undefined}
              />
            </>
          )}
        </div>
      </StateGate>
      <MemoryDrawer entry={opened} onClose={() => setOpenId(null)} canWrite={canWrite} onRemove={(e) => void removeEntries([e])} />
    </PageLayout>
  );
}

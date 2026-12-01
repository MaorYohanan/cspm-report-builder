import { useMemo, useRef, useState } from 'react';
import { useI18n } from '../../i18n';
import { Banner, EmptyState, Pagination, StatCard } from '../../kit/data';
import { IconButton, SearchField, Select } from '../../kit/forms';
import { Tooltip, toast } from '../../kit/overlays';
import { MEMORY_LIMITS, MEMORY_SOURCES, memoryKind } from '../../lib/memoryKinds';
import { MEMORY_ENTRIES, PRODUCT_BY_ID, type MemoryEntry } from '../../mocks';
import { memoryTitle } from '../../mocks/ext-products';
import { PageLayout } from '../_layouts';
import { StateGate, useScreenState } from '../_lib';
import { MemoryBulkBar, MemoryStatusFilter, confirmRemoveEntries, countMemory, effectiveSelection, matchesFilter, productsAtCap, removalSpan, sweptWith, type MemoryFilterId } from '../_shared-memory';
import { MemoryDrawer, MemoryKindBadge } from './_parts/MemoryDrawer';
import { GIcon } from './_parts/common/GIcon';
import { ManageTable, TableSkeleton, type MColumn } from './_parts/common/ManageTable';
import { Mono, NoResults, ProductLink, ResultsBar, Toolbar, ViewerNote } from './_parts/common/bits';
import { useOpenParam, usePagedSorted, useRetry } from './_parts/common/hooks';

const PAGE_SIZE = 20;
const SORTERS = {
  entry: (e: MemoryEntry) => e.title,
  product: (e: MemoryEntry) => PRODUCT_BY_ID.get(e.productId)?.name ?? e.productId,
  kind: (e: MemoryEntry) => memoryKind(e.source),
  source: (e: MemoryEntry) => e.source,
};

export function Memory() {
  const { state } = useScreenState();
  return <MemoryScreen key={state} />;
}

function MemoryScreen() {
  const i18n = useI18n();
  const { t, tp, n } = i18n;
  const { state, canWrite } = useScreenState();
  const retry = useRetry();
  const openParam = useOpenParam();

  const [entries, setEntries] = useState<readonly MemoryEntry[]>(() => (state === 'empty' ? [] : MEMORY_ENTRIES));
  const [query, setQuery] = useState('');
  const [product, setProduct] = useState('all');
  const [source, setSource] = useState('all');
  const [filter, setFilter] = useState<MemoryFilterId>('all');
  const barRef = useRef<HTMLDivElement>(null);
  // Entries that matched nothing at scan time are NOT stored (the scan result returns them), so this screen has no stale / unmatched view.
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [openId, setOpenId] = useState<string | null>(() => (openParam && MEMORY_ENTRIES.some((e) => e.id === openParam) ? openParam : null));

  const counts = useMemo(() => countMemory(entries), [entries]);
  const atCap = useMemo(() => productsAtCap(entries), [entries]);
  const productOptions = useMemo(() => [{ value: 'all', label: t('scr.gov-memory.filter.allProducts') }, ...[...new Set(entries.map((e) => e.productId))].map((id) => ({ value: id, label: PRODUCT_BY_ID.get(id)?.name ?? id }))], [entries, t]);

  const q = query.trim().toLowerCase();
  const filtered = useMemo(
    () =>
      entries.filter(
        (e) =>
          (product === 'all' || e.productId === product) &&
          (source === 'all' || e.source === source) &&
          matchesFilter(e, filter) &&
          (!q || `${memoryTitle(e)} ${e.ruleKey ?? ''} ${e.reason} ${e.subscription}`.toLowerCase().includes(q)),
      ),
    [entries, product, source, filter, q],
  );
  const filterKey = `${q}|${product}|${source}|${filter}`;
  const hasFilters = filterKey !== '|all|all|all';
  const paged = usePagedSorted(filtered, SORTERS, PAGE_SIZE, filterKey, { id: 'entry', dir: 'asc' });
  const clear = () => {
    setQuery('');
    setProduct('all');
    setSource('all');
    setFilter('all');
  };
  const opened = entries.find((e) => e.id === openId) ?? null;

  /**
   * Confirm (always danger: the finding comes back as active), then removal of `list` AND the entries of the same rule key and source
   * in the same subscription that the server clears with them ("up to N", never exactly N), with an undo in the toast.
   */
  const removeEntries = async (picked: readonly MemoryEntry[]) => {
    if (picked.length === 0) return;
    const ok = await confirmRemoveEntries(i18n, picked, memoryTitle, entries);
    if (!ok) return;
    const list = [...picked, ...sweptWith(entries, picked)];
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
          <button type="button" onClick={() => setOpenId(e.id)} className="kit-focus flex min-w-0 rounded-sm text-start [--kit-radius:var(--radius-sm)] hover:underline" aria-label={t('scr.gov-memory.openLabel', { key: memoryTitle(e) })}>
            <span dir="auto" className="min-w-0 truncate text-md font-medium text-heading" title={memoryTitle(e)}>
              {memoryTitle(e)}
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
          <ProductLink id={e.productId} />
          <Mono className="text-xs text-muted">{e.subscription}</Mono>
        </div>
      ),
    },
    { id: 'kind', header: t('scr.gov-memory.col.kind'), sortable: true, className: 'w-40', cell: (e) => <MemoryKindBadge source={e.source} /> },
    { id: 'source', header: t('scr.gov-memory.col.source'), sortable: true, className: 'w-44', cell: (e) => <span className="text-md">{t(`scr.gov-memory.source.${e.source}`)}</span> },
    {
      id: 'open',
      header: t('scr.ga.details'),
      srOnlyHeader: true,
      align: 'end',
      className: 'w-16',
      cell: (e) => (
        <Tooltip content={t('scr.ga.details')}>
          <IconButton size="sm" aria-label={t('scr.gov-memory.openLabel', { key: memoryTitle(e) })} onClick={() => setOpenId(e.id)}>
            <GIcon name="chevron" size={16} className="flip-rtl" />
          </IconButton>
        </Tooltip>
      ),
    },
  ];

  // The bulk action starts from the selected entries that match the current filters (selection can span pages); the removal itself may clear more.
  const matchingPicked = effectiveSelection(filtered, selected);
  const pickedIds = new Set(matchingPicked.map((e) => e.id));
  const allPagePicked = paged.rows.length > 0 && paged.rows.every((e) => pickedIds.has(e.id));

  return (
    <PageLayout
      width="wide"
      description={t('scr.gov-memory.description')}
    >
      <StateGate onRetry={retry} empty={false} skeleton={<TableSkeleton rows={8} cols={5} label={t('scr.state.loading')} />}>
        <div className="flex flex-col gap-5">
          {!canWrite && state !== 'readonly' && <ViewerNote />}
          {entries.length === 0 ? (
            <div data-testid="state-empty" className="rounded-lg border border-hairline bg-surface">
              <EmptyState icon="inbox" title={t('scr.gov-memory.empty.title')} hint={t('scr.gov-memory.empty.hint')} />
            </div>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-4 xl:grid-cols-5" role="group" aria-label={t('scr.gov-memory.summary')}>
                <StatCard label={t('scr.gov-memory.card.total')} value={n(counts.all)} hint={t('scr.gov-memory.card.totalHint', { count: n(new Set(entries.map((e) => e.productId)).size) })} />
                <StatCard label={t('scr.product-memory.kind.exclude')} value={n(counts.exclude)} hint={t('scr.gov-memory.card.excludeHint')} />
                <StatCard label={t('scr.product-memory.kind.acknowledge')} value={n(counts.acknowledge)} hint={t('scr.gov-memory.card.acknowledgeHint')} />
                <StatCard label={t('scr.product-memory.kind.dropped')} value={n(counts.dropped)} hint={t('scr.gov-memory.card.droppedHint')} />
                <StatCard label={t('scr.product-memory.kind.temporary')} value={n(counts.temporary)} hint={t('scr.gov-memory.card.temporaryHint')} />
              </div>

              <Banner tone="info" title={t('scr.gov-memory.how.title')}>
                <p>{t('scr.gov-memory.how.body')}</p>
                <p className="mt-1.5">{t('scr.gov-memory.how.cap', { max: n(MEMORY_LIMITS.maxEntriesPerProduct) })}</p>
                <p className="mt-1.5">{t('scr.gov-memory.how.unmatched')}</p>
              </Banner>

              {atCap.map((c) => (
                <Banner key={c.productId} tone="warning" title={t('scr.gov-memory.cap.title')}>
                  {t('scr.gov-memory.cap.body', { product: PRODUCT_BY_ID.get(c.productId)?.name ?? c.productId, count: n(c.count), max: n(MEMORY_LIMITS.maxEntriesPerProduct) })}
                </Banner>
              ))}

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
                    options={[{ value: 'all', label: t('scr.gov-memory.filter.allSources') }, ...MEMORY_SOURCES.map((s) => ({ value: s, label: t(`scr.gov-memory.source.${s}`) }))]}
                  />
                </div>
              </Toolbar>
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <MemoryStatusFilter label={t('scr.gov-memory.filter.kind')} value={filter} onChange={setFilter} counts={counts} />
                <ResultsBar count={filtered.length} total={entries.length} onClear={hasFilters ? clear : undefined} />
              </div>
              {canWrite && matchingPicked.length > 0 && (
                <MemoryBulkBar
                  ref={barRef}
                  count={matchingPicked.length}
                  removeMax={removalSpan(entries, matchingPicked).max}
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
                getRowLabel={(e) => t('scr.gov-memory.selectLabel', { key: memoryTitle(e) })}
                sort={paged.sort}
                onSort={paged.toggleSort}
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

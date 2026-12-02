import { useMemo, useRef, useState } from 'react';
import type { MemoryEntryLive } from '../../api/domain';
import { messageKeyOf } from '../../api/errorMessages';
import type { ApiError } from '../../api/errors';
import { useMemoryAll } from '../../data';
import { useI18n } from '../../i18n';
import { Banner, EmptyState, Pagination, StatCard } from '../../kit/data';
import { Button, IconButton, SearchField, Select } from '../../kit/forms';
import { Tooltip, toast } from '../../kit/overlays';
import { MEMORY_LIMITS, MEMORY_SOURCES, memoryKind } from '../../lib/memoryKinds';
import { memoryTitle } from '../../mocks/ext-products';
import { PageLayout } from '../_layouts';
import { StateGate, useScreenState } from '../_lib';
import { MemoryBulkBar, MemoryStatusFilter, confirmRemoveEntries, countMemory, effectiveSelection, matchesFilter, productsAtCap, removalSpan, type MemoryFilterId } from '../_shared-memory';
import { MemoryDrawer, MemoryKindBadge } from './_parts/MemoryDrawer';
import { GIcon } from './_parts/common/GIcon';
import { ManageTable, TableSkeleton, type MColumn } from './_parts/common/ManageTable';
import { Mono, NoResults, ProductLink, ResultsBar, Toolbar, ViewerNote } from './_parts/common/bits';
import { useOpenParam, usePagedSorted, useRetry } from './_parts/common/hooks';

const PAGE_SIZE = 20;
/** A stored entry with the name of its product (live: from the product list; the id when the name is unknown). */
type Row = MemoryEntryLive & { productName: string };
const SORTERS = {
  entry: (e: Row) => e.title,
  product: (e: Row) => e.productName,
  kind: (e: Row) => memoryKind(e.source),
  source: (e: Row) => e.source,
};

/** What a removal left undone: shown until the user continues or dismisses it. `retry` = the entries still to remove (the one that hit the stop included). */
interface Leftover {
  removed: number;
  retry: MemoryEntryLive[];
  failed: number;
  error: ApiError | null;
}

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
  const mem = useMemoryAll();

  // Every product with its name; an entry of a product the list does not name keeps its id as the name.
  const names = useMemo(() => new Map(mem.products.map((p) => [p.id, p.name])), [mem.products]);
  const nameOf = (id: string): string => names.get(id) ?? id;
  const entries = useMemo<readonly Row[]>(() => (mem.data ?? []).map((e) => ({ ...e, productName: names.get(e.productId) ?? e.productId })), [mem.data, names]);
  const [removing, setRemoving] = useState(false);
  const [leftover, setLeftover] = useState<Leftover | null>(null);
  const [query, setQuery] = useState('');
  const [product, setProduct] = useState('all');
  const [source, setSource] = useState('all');
  const [chosenFilter, setFilter] = useState<MemoryFilterId>('all');
  const barRef = useRef<HTMLDivElement>(null);
  // Entries that matched nothing at scan time are NOT stored (the scan result returns them), so this screen has no stale / unmatched view.
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  // `?open=<entry id>`: the drawer opens once an entry with that id is in the list (live: after the read).
  const [openId, setOpenId] = useState<string | null>(openParam);

  const counts = useMemo(() => countMemory(entries), [entries]);
  // The chip a removal just emptied (also by the server's sibling sweep) falls back to All.
  const filter: MemoryFilterId = chosenFilter !== 'all' && counts[chosenFilter] === 0 ? 'all' : chosenFilter;
  const atCap = useMemo(() => productsAtCap(entries), [entries]);
  const productOptions = useMemo(() => [{ value: 'all', label: t('scr.gov-memory.filter.allProducts') }, ...[...new Set(entries.map((e) => e.productId))].map((id) => ({ value: id, label: names.get(id) ?? id }))], [entries, names, t]);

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
   * Confirm (always danger: the finding comes back as active), then removal, ONE request per entry through the throttled queue. The server also
   * clears same-rule / same-source entries with each removal ("up to N", never exactly N), so the toast reports what really went. A stop (429 ...)
   * or a refused entry leaves a banner with what is undone and a way to continue; nothing is silently dropped.
   */
  const run = async (list: readonly MemoryEntryLive[]) => {
    if (list.length === 0 || removing) return;
    setRemoving(true);
    setLeftover(null);
    try {
      const out = await mem.actions.remove(list);
      const stoppedItems = out.error ? out.failed.filter((f) => f.error === out.error).map((f) => f.entry) : [];
      const refused = out.failed.filter((f) => f.error !== out.error);
      const retryList = [...stoppedItems, ...out.remaining];
      setSelected(new Set());
      if (out.removed > 0) toast.success(tp('scr.memory-ui.toast.removed', out.removed));
      if (out.error) toast.error(t(messageKeyOf(out.error)));
      if (retryList.length > 0 || refused.length > 0) setLeftover({ removed: out.removed, retry: retryList, failed: refused.length, error: out.error });
    } catch (e) {
      toast.error(t(messageKeyOf(e)));
    } finally {
      setRemoving(false);
    }
  };
  const removeEntries = async (picked: readonly MemoryEntryLive[]) => {
    if (picked.length === 0) return;
    const ok = await confirmRemoveEntries(i18n, picked, memoryTitle, entries);
    if (!ok) return;
    await run(picked);
  };

  const columns: MColumn<Row>[] = [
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
          <ProductLink id={e.productId} name={e.productName} />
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
      <StateGate
        status={mem.status}
        error={mem.error}
        onRetry={() => {
          retry();
          mem.refetch();
        }}
        empty={false}
        skeleton={<TableSkeleton rows={8} cols={5} label={t('scr.state.loading')} />}
      >
        <div className="flex flex-col gap-5">
          {!canWrite && state !== 'readonly' && <ViewerNote />}
          {mem.failedProducts.length > 0 && (
            <Banner
              tone="warning"
              title={tp('scr.gov-memory.live.failed.title', mem.failedProducts.length)}
              action={
                <Button size="sm" variant="secondary" loading={mem.isFetching} onClick={() => mem.refetch()}>
                  {t('scr.state.retry')}
                </Button>
              }
            >
              <p data-testid="memory-failed-products">{t('scr.gov-memory.live.failed.body', { names: mem.failedProducts.map((f) => f.productName).join(', ') })}</p>
            </Banner>
          )}
          {leftover && (
            <Banner
              tone="warning"
              title={t('scr.gov-memory.live.partial.title')}
              action={
                <span className="flex flex-wrap items-center gap-2">
                  {leftover.retry.length > 0 && canWrite && (
                    <Button size="sm" variant="secondary" loading={removing} onClick={() => void run(leftover.retry)}>
                      {t('scr.gov-memory.live.partial.continue', { count: n(leftover.retry.length) })}
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" disabled={removing} onClick={() => setLeftover(null)}>
                    {t('scr.gov-memory.live.partial.dismiss')}
                  </Button>
                </span>
              }
            >
              <div data-testid="memory-leftover" className="flex flex-col gap-1.5">
                <p>{t('scr.gov-memory.live.partial.body', { removed: n(leftover.removed), left: n(leftover.retry.length + leftover.failed) })}</p>
                {leftover.error && <p>{t(messageKeyOf(leftover.error))}</p>}
                {leftover.error?.kind === 'rateLimit' && <p>{t('scr.gov-memory.live.partial.rateHint')}</p>}
                {leftover.failed > 0 && <p>{tp('scr.gov-memory.live.partial.failed', leftover.failed)}</p>}
              </div>
            </Banner>
          )}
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
                  {t('scr.gov-memory.cap.body', { product: nameOf(c.productId), count: n(c.count), max: n(MEMORY_LIMITS.maxEntriesPerProduct) })}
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
                  busy={removing}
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
      <MemoryDrawer entry={opened} onClose={() => setOpenId(null)} canWrite={canWrite} onRemove={(e) => void removeEntries([e])} productName={opened ? nameOf(opened.productId) : undefined} />
    </PageLayout>
  );
}

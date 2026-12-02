import { useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useDataMode } from '../../api/dataMode';
import type { MemoryEntryLive } from '../../api/domain';
import { messageKeyOf } from '../../api/errorMessages';
import { useProductMemory } from '../../data';
import { useI18n } from '../../i18n';
import { Banner, Card, EmptyState, Skeleton } from '../../kit/data';
import { Button, SearchField, Select } from '../../kit/forms';
import { promptText, toast } from '../../kit/overlays';
import { MEMORY_LIMITS, MEMORY_SOURCES } from '../../lib/memoryKinds';
import type { MemoryEntry } from '../../mocks';
import { memoryTitle } from '../../mocks/ext-products';
import { ProductLayout } from '../_layouts';
import { StateGate, useProductParam, useScreenState } from '../_lib';
import { MemoryBulkBar, MemoryStatusFilter, countMemory, effectiveSelection, matchesFilter, type MemoryFilterId } from '../_shared-memory';
import { CarryForwardBanner } from './_parts/CarryForwardBanner';
import { MemoryDrawer, type MemoryActions } from './_parts/MemoryDrawer';
import { MemoryTable } from './_parts/MemoryTable';
import { SOURCE_KEY } from './_parts/helpers';
import { confirmRemoveFromProduct } from './_parts/memoryConfirm';
import { capLevel, removalReach } from './_parts/memoryModel';
import { useProductsStore } from './_parts/store';
import { UnmatchedMemoryPanel } from './_parts/UnmatchedMemoryPanel';

function MemorySkeleton() {
  const { t } = useI18n();
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-4" data-testid="state-loading">
      <span className="sr-only">{t('scr.state.loading')}</span>
      <Skeleton className="h-28 rounded-lg" />
      <div className="flex gap-3" aria-hidden="true">
        <Skeleton className="h-9 w-72" />
        <Skeleton className="h-9 w-36" />
        <Skeleton className="h-9 w-36" />
      </div>
      <div className="flex flex-col gap-2 rounded-lg border border-hairline bg-surface p-4" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-12" />
        ))}
      </div>
    </div>
  );
}

export function ProductMemory() {
  const i18n = useI18n();
  const { t, tp, n, date } = i18n;
  const navigate = useNavigate();
  const live = useDataMode() === 'live';
  const { canWrite } = useScreenState();
  const scans = useProductsStore((s) => s.scans);
  const unmatched = useProductsStore((s) => s.unmatched);
  const { summary, productId } = useProductParam();
  const pid = productId ?? '';
  const mem = useProductMemory(productId);

  const entries = useMemo(() => mem.data ?? [], [mem.data]);
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<'all' | MemoryEntry['source']>('all');
  // The kind filter (chips with counts): backed by the stored source, one control for it (no second kind select).
  const [chosenFilter, setFilter] = useState<MemoryFilterId>('all');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [openId, setOpenId] = useState<string | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  // The unmatched-at-scan list is not stored with the versions: the latest scan that reported one is its persisted replacement.
  // (Mock only here: the live panel reads the scan job and belongs to the Scans work.)
  const latestUnmatchedScan = useMemo(
    () => (live ? undefined : scans.filter((x) => x.productId === pid && x.status !== 'running' && (unmatched[x.id]?.length ?? 0) > 0).sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0]),
    [live, scans, unmatched, pid],
  );
  const cap = capLevel(entries.length);

  const counts = countMemory(entries);
  // The chip a removal just emptied falls back to All (also after the server's sibling sweep).
  const filter: MemoryFilterId = chosenFilter !== 'all' && counts[chosenFilter] === 0 ? 'all' : chosenFilter;

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((e) => {
      if (source !== 'all' && e.source !== source) return false;
      if (!matchesFilter(e, filter)) return false;
      if (q && !`${memoryTitle(e)} ${e.ruleKey ?? ''} ${e.reason} ${e.subscription}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [entries, query, source, filter]);

  const filtered = query.trim() !== '' || source !== 'all' || filter !== 'all';
  const clearFilters = () => {
    setQuery('');
    setSource('all');
    setFilter('all');
  };

  // The bulk action targets EXACTLY the selected entries that are also visible under the current filters.
  const picked = effectiveSelection(rows, selected);
  const pickedIds = new Set(picked.map((e) => e.id));
  const allPagePicked = rows.length > 0 && rows.every((e) => pickedIds.has(e.id));

  /** Removes the entries, one request each; the server also sweeps same-rule / same-source entries, so the count gone can exceed `list`. */
  const forget = async (list: readonly MemoryEntryLive[]): Promise<void> => {
    const out = await mem.actions.remove(list);
    if (out.removed > 0) toast.success(tp('scr.product-memory.toast.removedCount', out.removed));
    if (out.error) toast.error(out.removed > 0 ? `${t('scr.product-pages.live.memory.partial', { count: n(out.removed) })} ${t(messageKeyOf(out.error))}` : t(messageKeyOf(out.error)));
  };
  /** The server refuses even an edit of an existing entry once the product holds 2000 (the cap check runs first): say that, not "wait a minute". */
  const writeFailed = (e: unknown) => toast.error(entries.length >= MEMORY_LIMITS.maxEntriesPerProduct && messageKeyOf(e) === 'scr.api.err.rateLimit' ? t('scr.product-pages.live.memory.capReached', { max: n(MEMORY_LIMITS.maxEntriesPerProduct) }) : t(messageKeyOf(e)));

  const actions: MemoryActions = {
    canWrite,
    onEdit: async (e) => {
      const next = await promptText({ title: t('scr.product-memory.edit.title'), message: memoryTitle(e), label: t('scr.product-memory.edit.label'), defaultValue: e.reason, multiline: true, required: true, confirmLabel: t('common.save'), cancelLabel: t('common.cancel') });
      if (next === null) return;
      try {
        await mem.actions.updateReason(e, next.trim());
        toast.success(t('scr.product-memory.toast.edited'));
      } catch (err) {
        writeFailed(err);
      }
    },
    onRemove: async (e) => {
      const ok = await confirmRemoveFromProduct(i18n, [e], removalReach(entries, [e.id]), memoryTitle);
      if (!ok) return;
      await forget([e]);
    },
  };

  const bulkRemove = async () => {
    const target = picked;
    if (target.length === 0) return;
    const ids = target.map((e) => e.id);
    const ok = await confirmRemoveFromProduct(i18n, target, removalReach(entries, ids), memoryTitle);
    if (!ok) return;
    await forget(target);
  };

  const open = entries.find((e) => e.id === openId) ?? null;

  return (
    <ProductLayout width="wide">
      <StateGate
        status={mem.status}
        error={mem.error}
        isEmpty={entries.length === 0}
        skeleton={<MemorySkeleton />}
        onRetry={live ? mem.refetch : () => void navigate(0)}
        emptySlot={
          <div className="flex flex-col gap-5" data-testid="state-empty">
            <CarryForwardBanner />
            <Card>
              <EmptyState icon="library" title={t('scr.product-memory.empty.title')} hint={t('scr.product-memory.empty.hint')} />
            </Card>
          </div>
        }
      >
        <div className="flex flex-col gap-4">
          <CarryForwardBanner />

          {latestUnmatchedScan && <UnmatchedMemoryPanel key={latestUnmatchedScan.id} scanId={latestUnmatchedScan.id} canWrite={canWrite} scanDate={date(latestUnmatchedScan.startedAt)} />}

          {cap !== 'ok' && (
            <Banner tone={cap === 'full' ? 'danger' : 'warning'} title={cap === 'full' ? t('scr.product-memory.cap.fullTitle') : t('scr.product-memory.cap.nearTitle')}>
              {cap === 'full' ? t('scr.product-memory.cap.fullBody', { max: n(MEMORY_LIMITS.maxEntriesPerProduct) }) : t('scr.product-memory.cap.nearBody', { count: n(entries.length), max: n(MEMORY_LIMITS.maxEntriesPerProduct) })}
            </Banner>
          )}

          <div role="search" aria-label={t('scr.product-memory.toolbar')} className="flex flex-wrap items-center gap-3">
            <div className="w-96 max-w-full"><SearchField aria-label={t('scr.product-memory.search')} placeholder={t('scr.product-memory.search')} value={query} onValueChange={setQuery} /></div>
            <div className="w-44">
              <Select
                aria-label={t('scr.product-memory.filter.source')}
                value={source}
                onValueChange={(v) => setSource(v as typeof source)}
                options={[{ value: 'all', label: t('scr.product-memory.filter.sourceAll') }, ...MEMORY_SOURCES.map((s) => ({ value: s, label: t(SOURCE_KEY[s]) }))]}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <MemoryStatusFilter label={t('scr.product-memory.filter.kindChips')} value={filter} onChange={setFilter} counts={counts} />
            <p aria-live="polite" className="flex items-center gap-3 text-sm text-muted">
              <span>{t('scr.product-memory.count', { shown: n(rows.length), total: n(entries.length) })}</span>
              <span className="text-subtle">{t('scr.product-memory.cap.count', { count: n(entries.length), max: n(MEMORY_LIMITS.maxEntriesPerProduct) })}</span>
              {filtered && (
                <button type="button" onClick={clearFilters} className="kit-focus rounded-sm font-medium text-accent underline underline-offset-2 hover:text-accent-hover">
                  {t('scr.product-memory.filter.clear')}
                </button>
              )}
            </p>
          </div>

          {canWrite && picked.length > 0 && (
            <MemoryBulkBar
              ref={barRef}
              count={picked.length}
              onRemove={() => void bulkRemove()}
              onClear={() => setSelected(new Set())}
              matching={allPagePicked && picked.length < rows.length ? { total: rows.length, onSelectAll: () => setSelected(new Set(rows.map((e) => e.id))) } : undefined}
              allMatchingSelected={allPagePicked && picked.length === rows.length && rows.length > 1}
            />
          )}

          <Card flush bodyClassName="pt-0 overflow-hidden rounded-lg">
            {rows.length === 0 ? (
              <EmptyState icon="search-empty" title={t('scr.product-memory.noResults.title')} hint={t('scr.product-memory.noResults.hint')} actions={<Button variant="secondary" onClick={clearFilters}>{t('scr.product-memory.filter.clear')}</Button>} />
            ) : (
              <MemoryTable rows={rows} selected={pickedIds} onSelectedChange={setSelected} onOpen={(e) => setOpenId(e.id)} actions={actions} caption={t('scr.product-memory.tableLabel', { name: summary?.name ?? pid })} />
            )}
          </Card>
        </div>
      </StateGate>
      <MemoryDrawer entry={open} onClose={() => setOpenId(null)} actions={actions} />
    </ProductLayout>
  );
}

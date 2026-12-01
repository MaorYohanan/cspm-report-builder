import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useI18n } from '../../i18n';
import { Card, EmptyState, Skeleton } from '../../kit/data';
import { Button, SearchField, Select } from '../../kit/forms';
import { confirm, promptText, toast } from '../../kit/overlays';
import type { MemoryEntry } from '../../mocks';
import { memoryKind, memoryTitle, type MemoryKind } from '../../mocks/ext-products';
import { ProductLayout } from '../_layouts';
import { StateGate, useProductParam, useScreenState } from '../_lib';
import { MemoryBulkBar, MemoryStatusFilter, StaleCleanupBanner, confirmRemoveEntries, countMemory, effectiveSelection, matchesFilter, type MemoryFilterId } from '../_shared-memory';
import { CarryForwardBanner } from './_parts/CarryForwardBanner';
import { MemoryDrawer, type MemoryActions } from './_parts/MemoryDrawer';
import { MemoryTable } from './_parts/MemoryTable';
import { useProductsStore } from './_parts/store';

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
  const { t, tp, n } = i18n;
  const navigate = useNavigate();
  const { canWrite } = useScreenState();
  const { product } = useProductParam();
  const memory = useProductsStore((s) => s.memory);
  const updateMemory = useProductsStore((s) => s.updateMemory);
  const removeMemory = useProductsStore((s) => s.removeMemory);

  const entries = useMemo(() => memory.filter((m) => m.productId === product.id), [memory, product.id]);
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<'all' | MemoryKind>('all');
  const [source, setSource] = useState<'all' | MemoryEntry['source']>('all');
  const [filter, setFilter] = useState<MemoryFilterId>('all');
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [openId, setOpenId] = useState<string | null>(null);
  const [cleanupDismissed, setCleanupDismissed] = useState(false);
  const barRef = useRef<HTMLDivElement>(null);
  const [focusBar, setFocusBar] = useState(0);
  useEffect(() => {
    if (focusBar > 0) barRef.current?.focus();
  }, [focusBar]);

  const counts = countMemory(entries);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries.filter((e) => {
      if (kind !== 'all' && memoryKind(e.source) !== kind) return false;
      if (source !== 'all' && e.source !== source) return false;
      if (!matchesFilter(e, filter)) return false;
      if (q && !`${memoryTitle(e)} ${e.ruleKey} ${e.reason} ${e.subscription} ${e.createdBy}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [entries, query, kind, source, filter]);

  const filtered = query.trim() !== '' || kind !== 'all' || source !== 'all' || filter !== 'all';
  const clearFilters = () => {
    setQuery('');
    setKind('all');
    setSource('all');
    setFilter('all');
  };

  // The bulk action targets EXACTLY the selected entries that are also visible under the current filters.
  const picked = effectiveSelection(rows, selected);
  const pickedIds = new Set(picked.map((e) => e.id));
  const allPagePicked = rows.length > 0 && rows.every((e) => pickedIds.has(e.id));
  const staleEntries = entries.filter((e) => e.status === 'stale');

  /** Clean-up suggestion: show every stale entry, select them all and hand focus to the bulk bar; nothing is removed yet. */
  const reviewStale = () => {
    setQuery('');
    setKind('all');
    setSource('all');
    setFilter('stale');
    setSelected(new Set(staleEntries.map((e) => e.id)));
    setFocusBar((k) => k + 1);
  };

  const forget = (ids: readonly string[]) => {
    removeMemory(ids);
    if (!entries.some((e) => !ids.includes(e.id) && matchesFilter(e, filter))) setFilter('all'); // the chip just emptied: go back to All
    setSelected((s) => new Set([...s].filter((id) => !ids.includes(id))));
    setOpenId((id) => (id && ids.includes(id) ? null : id));
  };

  const actions: MemoryActions = {
    canWrite,
    onEdit: async (e) => {
      const next = await promptText({ title: t('scr.product-memory.edit.title'), message: memoryTitle(e), label: t('scr.product-memory.edit.label'), defaultValue: e.reason, multiline: true, required: true, confirmLabel: t('common.save'), cancelLabel: t('common.cancel') });
      if (next === null) return;
      updateMemory(e.id, { reason: next.trim() });
      toast.success(t('scr.product-memory.toast.edited'));
    },
    onReview: (e) => {
      updateMemory(e.id, { looseMatch: false });
      toast.success(t('scr.product-memory.toast.reviewed'));
    },
    onRemove: async (e) => {
      const ok = await confirm({
        title: t('scr.product-memory.remove.title'),
        message: [memoryTitle(e), t('scr.product-memory.remove.body')],
        danger: true,
        confirmLabel: t('scr.product-memory.remove.confirm'),
        cancelLabel: t('common.cancel'),
      });
      if (!ok) return;
      forget([e.id]);
      toast.success(t('scr.product-memory.toast.removed'));
    },
  };

  const bulkRemove = async () => {
    const target = picked;
    if (target.length === 0) return;
    const ok = await confirmRemoveEntries(i18n, target, memoryTitle);
    if (!ok) return;
    forget(target.map((e) => e.id));
    toast.success(tp('scr.memory-ui.toast.removed', target.length));
  };

  const open = entries.find((e) => e.id === openId) ?? null;

  return (
    <ProductLayout width="wide">
      <StateGate
        isEmpty={entries.length === 0}
        skeleton={<MemorySkeleton />}
        onRetry={() => void navigate(0)}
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

          {canWrite && !cleanupDismissed && counts.stale > 0 && <StaleCleanupBanner count={counts.stale} onReview={reviewStale} onDismiss={() => setCleanupDismissed(true)} />}

          <div role="search" aria-label={t('scr.product-memory.toolbar')} className="flex flex-wrap items-center gap-3">
            <div className="w-96 max-w-full"><SearchField aria-label={t('scr.product-memory.search')} placeholder={t('scr.product-memory.search')} value={query} onValueChange={setQuery} /></div>
            <div className="w-40">
              <Select
                aria-label={t('scr.product-memory.filter.kind')}
                value={kind}
                onValueChange={(v) => setKind(v as typeof kind)}
                options={[{ value: 'all', label: t('scr.product-memory.filter.kindAll') }, ...(['exclude', 'acknowledge', 'temporary'] as const).map((k) => ({ value: k, label: t(`scr.product-memory.kind.${k}`) }))]}
              />
            </div>
            <div className="w-44">
              <Select
                aria-label={t('scr.product-memory.filter.source')}
                value={source}
                onValueChange={(v) => setSource(v as typeof source)}
                options={[{ value: 'all', label: t('scr.product-memory.filter.sourceAll') }, ...(['delete', 'exception', 'temp_excepted', 'manual'] as const).map((s) => ({ value: s, label: t(`scr.product-memory.source.${s}`) }))]}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <MemoryStatusFilter label={t('scr.product-memory.filter.status')} value={filter} onChange={setFilter} counts={counts} />
            <p aria-live="polite" className="flex items-center gap-3 text-sm text-muted">
              <span>{t('scr.product-memory.count', { shown: n(rows.length), total: n(entries.length) })}</span>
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
              <MemoryTable rows={rows} selected={pickedIds} onSelectedChange={setSelected} onOpen={(e) => setOpenId(e.id)} actions={actions} caption={t('scr.product-memory.tableLabel', { name: product.name })} />
            )}
          </Card>
        </div>
      </StateGate>
      <MemoryDrawer entry={open} onClose={() => setOpenId(null)} actions={actions} />
    </ProductLayout>
  );
}

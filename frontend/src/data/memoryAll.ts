import { useMemo, useState } from 'react';
import { adaptMemoryAll } from '../api/adapters';
import { pickByMode, useDataMode } from '../api/dataMode';
import type { MemoryEntryLive, MemoryProductFailure, MemoryProductRef } from '../api/domain';
import { deleteMemoryEntry, getMemory, listProducts } from '../api/endpoints';
import type { ApiError } from '../api/errors';
import { useApiClient, useApiQuery } from '../api/queryClient';
import { invalidate, qk } from '../api/queryKeys';
import type { MemoryResponse, ProductListItemRaw } from '../api/types';
import { MEMORY_ENTRIES, PRODUCTS } from '../mocks';
import { useScreenState } from '../screens/_lib';
import { sweepIds } from '../screens/products/_parts/memoryModel';
import type { RemoveOutcome } from './memory';
import { fromQuery, readyResult, type DataResult } from './result';
import { mapLimited, runThrottled, type ThrottleOptions } from './throttle';

/**
 * MEMORY OF ALL PRODUCTS (Governance > Memory). The API has NO cross-product memory endpoint (and none is added), so the cheapest correct read is
 * `GET /api/products` followed by one `GET /api/products/<id>/memory` per product, at most `MEMORY_READ_CONCURRENCY` in flight. A product whose
 * read fails does NOT blank the screen: it is listed in `failedProducts` (the screen shows "N products could not be read" + retry) and the
 * others stay. Only when EVERY product fails (or the product list itself does) is the whole read an `error`.
 * Each product's list is also written to `qk.memory(productId)`, so the product's own memory page opens warm.
 *
 * `MemoryEntryLive.id` here is `<productId>::<subscription>::<title>`: the server key alone is only unique inside a product.
 * Removal is `DELETE .../memory/entry` per entry (the API has no bulk call; 30 writes / 60 s / IP), through the throttled queue: it stops at a
 * 429 (or 403 / network / 5xx) and reports what is left. The server also clears same-product / subscription / rule key / source siblings
 * with each removal, so the count that really went (`removed`) can exceed what was asked: the UI says "up to N".
 */
export const MEMORY_READ_CONCURRENCY = 4;

export interface MemoryAllRemoveOutcome extends RemoveOutcome {
  /** Entries never attempted because the run stopped (429 ...): offer "continue" with exactly these. */
  remaining: MemoryEntryLive[];
  /** Entries whose delete failed with an error that does not repeat (e.g. 404: gone already). */
  failed: Array<{ entry: MemoryEntryLive; error: ApiError }>;
}

export interface MemoryAllActions {
  remove: (entries: readonly MemoryEntryLive[], options?: ThrottleOptions) => Promise<MemoryAllRemoveOutcome>;
}

export type MemoryAllData = DataResult<MemoryEntryLive[]> & {
  /** Every product of the list (also those with no entries): the product filter and the names of the screen. */
  products: MemoryProductRef[];
  /** Products whose memory could not be read in the last read. Empty in mock mode. */
  failedProducts: MemoryProductFailure[];
  actions: MemoryAllActions;
};

/* ------------------------------------------------------------------ mock implementation */
function useMockMemoryAll(): MemoryAllData {
  const { state } = useScreenState();
  const [entries, setEntries] = useState<MemoryEntryLive[]>(() => (state === 'empty' ? [] : [...MEMORY_ENTRIES]));
  const products = useMemo<MemoryProductRef[]>(() => PRODUCTS.map((p) => ({ id: p.id, name: p.name })), []);
  const actions = useMemo<MemoryAllActions>(
    () => ({
      remove: (picked) => {
        const gone = new Set(sweepIds(entries, picked.map((e) => e.id)));
        setEntries((prev) => prev.filter((e) => !gone.has(e.id)));
        return Promise.resolve({ removed: gone.size, error: null, remaining: [], failed: [] });
      },
    }),
    [entries],
  );
  return { ...readyResult(entries), products, failedProducts: [], actions };
}

/* ------------------------------------------------------------------ live implementation */
/** Cache shape of `qk.memoryAll`: raw answers, so a removal can patch one product without a full re-read. */
interface MemoryAllRaw {
  products: ProductListItemRaw[];
  loaded: Record<string, MemoryResponse>;
  failed: Record<string, ApiError>;
}

function useLiveMemoryAll(enabled: boolean): MemoryAllData {
  const qc = useApiClient();
  const query = useApiQuery<MemoryAllRaw>({
    queryKey: qk.memoryAll,
    enabled,
    queryFn: async ({ signal }) => {
      const products = await listProducts(signal);
      const settled = await mapLimited(products, MEMORY_READ_CONCURRENCY, (p) => getMemory(p.id, signal), signal);
      const loaded: Record<string, MemoryResponse> = {};
      const failed: Record<string, ApiError> = {};
      products.forEach((p, i) => {
        const s = settled[i];
        if (s?.ok) loaded[p.id] = s.value;
        else if (s) failed[p.id] = s.error;
      });
      const errors = Object.values(failed);
      if (products.length > 0 && errors.length === products.length) throw errors[0];
      for (const [pid, memory] of Object.entries(loaded)) qc.setQueryData(qk.memory(pid), memory);
      return { products, loaded, failed };
    },
  });
  const raw = query.data;
  const adapted = useMemo(() => (raw ? adaptMemoryAll(raw) : undefined), [raw]);
  const rows = adapted?.entries;

  const actions = useMemo<MemoryAllActions>(
    () => ({
      remove: async (picked, options) => {
        const known = rows ?? [];
        const before = known.length;
        // Entries a removal already cleared as siblings (same product + subscription + rule key + source) are not requested again.
        const swept = new Set<string>();
        const todo = picked.filter((e, i) => picked.findIndex((o) => o.id === e.id) === i);
        const result = await runThrottled(
          todo,
          async (e) => {
            if (swept.has(e.id)) return false;
            await deleteMemoryEntry(e.productId, { subscription: e.subscription, title: e.title, ...(e.ruleKey ? { rule_key: e.ruleKey } : {}) });
            for (const k of known) if (k.id === e.id || (e.ruleKey && k.productId === e.productId && k.subscription === e.subscription && k.ruleKey === e.ruleKey && k.source === e.source)) swept.add(k.id);
            return true;
          },
          options,
        );
        // Re-read ONLY the products that were touched (GETs are not rate limited) and patch the cached aggregate; fall back to a full refresh.
        const touched = [...new Set(result.done.filter((d) => d.result).map((d) => d.item.productId))];
        let patched = true;
        const fresh = await mapLimited(touched, MEMORY_READ_CONCURRENCY, (pid) => getMemory(pid));
        const loadedNow: Record<string, MemoryResponse> = {};
        touched.forEach((pid, i) => {
          const s = fresh[i];
          if (s?.ok) loadedNow[pid] = s.value;
          else patched = false;
        });
        for (const [pid, memory] of Object.entries(loadedNow)) qc.setQueryData(qk.memory(pid), memory);
        qc.setQueryData<MemoryAllRaw>(qk.memoryAll, (prev) => (prev ? { ...prev, loaded: { ...prev.loaded, ...loadedNow } } : prev));
        if (!patched) await invalidate.memoryChanged(qc, touched[0] ?? '');
        const after = qc.getQueryData<MemoryAllRaw>(qk.memoryAll);
        const afterCount = after ? adaptMemoryAll(after).entries.length : Math.max(0, before - result.done.length);
        return {
          removed: Math.max(0, before - afterCount),
          error: result.stopped,
          remaining: result.remaining,
          failed: result.failed.map((f) => ({ entry: f.item, error: f.error })),
        };
      },
    }),
    [qc, rows],
  );

  const failedProducts = adapted?.failures ?? [];
  const products = adapted?.products ?? [];
  return { ...fromQuery({ ...query, data: rows }), products, failedProducts, actions };
}

/** Every product's memory entries in one list (see the file comment for the cost, the failure isolation and the ids). */
export function useMemoryAll(): MemoryAllData {
  const mode = useDataMode();
  const mock = useMockMemoryAll();
  const live = useLiveMemoryAll(mode === 'live');
  return pickByMode(mode, mock, live);
}

import { useMemo } from 'react';
import { adaptMemory } from '../api/adapters';
import { pickByMode, useDataMode } from '../api/dataMode';
import type { MemoryEntryLive } from '../api/domain';
import { deleteMemoryEntry, getMemory, upsertMemoryEntry } from '../api/endpoints';
import { isApiError, type ApiError } from '../api/errors';
import { useApiClient, useApiMutation, useApiQuery } from '../api/queryClient';
import { invalidate, qk } from '../api/queryKeys';
import type { MemoryResponse } from '../api/types';
import { sweepIds } from '../screens/products/_parts/memoryModel';
import { useProductsStore } from '../screens/products/_parts/store';
import { fromQuery, readyResult, type DataResult } from './result';

/**
 * PRODUCT MEMORY domain (one product): the entries of GET .../memory (the four backend kinds, nothing else), removal and the reason edit.
 * The cross-product governance screen is a different work package. Both implementations are always called; the live one is
 * `enabled` only in live mode. See ./README.md.
 */
export interface RemoveOutcome {
  /** Entries really gone afterwards: the server also clears same-rule / same-source siblings, so this can exceed what was asked. */
  removed: number;
  /** The write that stopped the run (a 429 from the rate limit, a 403 ...); `null` = every entry was handled. */
  error: ApiError | null;
}

export interface ProductMemoryActions {
  /**
   * Removes entries, ONE DELETE each (the API has no bulk call; 30 writes / 60 s per IP). Stops at the first failure and reports it,
   * so a rate limit never leaves the user guessing. Sends no `clear_siblings` (that flag is for scan fan-out only).
   */
  remove: (entries: readonly MemoryEntryLive[]) => Promise<RemoveOutcome>;
  /** Edits the reason (upsert with the entry's own source and rule key). Rejects with an ApiError (429 at the 2000-entry cap, 403 ...). */
  updateReason: (entry: MemoryEntryLive, reason: string) => Promise<void>;
}

export type ProductMemoryData = DataResult<MemoryEntryLive[]> & { actions: ProductMemoryActions };

function useMockMemory(productId: string | null): ProductMemoryData {
  const memory = useProductsStore((s) => s.memory);
  const removeMemory = useProductsStore((s) => s.removeMemory);
  const updateMemory = useProductsStore((s) => s.updateMemory);
  const rows = useMemo<MemoryEntryLive[]>(() => (productId ? memory.filter((m) => m.productId === productId) : []), [memory, productId]);
  const actions = useMemo<ProductMemoryActions>(
    () => ({
      remove: (entries) => Promise.resolve({ removed: removeMemory(entries.map((e) => e.id)), error: null }),
      updateReason: (entry, reason) => {
        updateMemory(entry.id, { reason });
        return Promise.resolve();
      },
    }),
    [removeMemory, updateMemory],
  );
  return { ...readyResult(rows), actions };
}

const countOf = (m: MemoryResponse | undefined): number => (m ? Object.keys(m.entries).length : 0);

function useLiveMemory(productId: string | null, enabled: boolean): ProductMemoryData {
  const qc = useApiClient();
  const pid = productId ?? '';
  const query = useApiQuery({ queryKey: qk.memory(pid), queryFn: ({ signal }) => getMemory(pid, signal), enabled: enabled && !!productId });
  const raw = query.data;
  const rows = useMemo(() => (raw && productId ? adaptMemory(productId, raw) : undefined), [raw, productId]);

  const removeOne = useApiMutation({ mutationFn: (e: MemoryEntryLive) => deleteMemoryEntry(pid, { subscription: e.subscription, title: e.title, ...(e.ruleKey ? { rule_key: e.ruleKey } : {}) }) });
  const update = useApiMutation({
    mutationFn: ({ entry, reason }: { entry: MemoryEntryLive; reason: string }) =>
      upsertMemoryEntry(pid, { subscription: entry.subscription, title: entry.title, reason, source: entry.source, ...(entry.ruleKey ? { rule_key: entry.ruleKey } : {}) }),
    onSuccess: () => invalidate.memoryChanged(qc, pid),
  });

  const { mutateAsync: deleteEntry } = removeOne;
  const { mutateAsync: upsert } = update;
  const actions = useMemo<ProductMemoryActions>(
    () => ({
      remove: async (entries) => {
        const before = countOf(qc.getQueryData<MemoryResponse>(qk.memory(pid)));
        const known = rows ?? [];
        const gone = new Set<string>();
        let error: ApiError | null = null;
        try {
          for (const entry of entries) {
            if (gone.has(entry.id)) continue; // an earlier removal already cleared it (same rule and source)
            await deleteEntry(entry);
            for (const id of sweepIds(known, [entry.id])) gone.add(id);
          }
        } catch (e) {
          error = isApiError(e) ? e : null;
          if (!error) throw e;
        } finally {
          // Whatever happened, the server's list is the truth now (also after a partial run).
          await invalidate.memoryChanged(qc, pid);
        }
        return { removed: Math.max(0, before - countOf(qc.getQueryData<MemoryResponse>(qk.memory(pid)))), error };
      },
      updateReason: async (entry, reason) => void (await upsert({ entry, reason })),
    }),
    [qc, pid, rows, deleteEntry, upsert],
  );
  return { ...fromQuery({ ...query, data: rows }), actions };
}

/** The Product Memory entries of one product (`null` = no product: empty and ready). */
export function useProductMemory(productId: string | null): ProductMemoryData {
  const mode = useDataMode();
  const mock = useMockMemory(productId);
  const live = useLiveMemory(productId, mode === 'live');
  return pickByMode(mode, mock, live);
}

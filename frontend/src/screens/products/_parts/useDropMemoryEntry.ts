import { useSearchParams } from 'react-router';
import type { MemoryEntry } from '../../../mocks';
import { useProductsStore } from './store';

/**
 * Drops one memory entry the way the legacy panel does (`DELETE .../memory/entry?reason=stale_dropped`, editor role).
 * Mock switch: `?memoryError=1` makes every removal fail so the per-entry error path can be seen.
 */
export function useDropMemoryEntry(): (entry: MemoryEntry) => Promise<void> {
  const removeMemory = useProductsStore((s) => s.removeMemory);
  const [search] = useSearchParams();
  const fails = search.get('memoryError') === '1';
  return async (entry) => {
    await Promise.resolve();
    if (fails) throw new Error('HTTP 500');
    removeMemory([entry.id]);
  };
}

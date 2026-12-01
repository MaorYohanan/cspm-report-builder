import { MEMORY_LIMITS } from '../../../lib/memoryKinds';
import type { MemoryEntry } from '../../../mocks';

/**
 * What removing entries really deletes (backend `DELETE /api/products/<id>/memory/entry`, products.py ~line 983): the exact entry,
 * plus every entry of the SAME product + subscription + rule key + source (entries of the same rule stored under an older title).
 * Entries without a rule key are matched by their exact title only, so they never sweep. The Memory tab sends no `clear_siblings`.
 * So "remove N" removes AT LEAST N and possibly more: the UI says "up to", never "exactly".
 */
export function sweepIds(memory: readonly MemoryEntry[], targetIds: readonly string[]): string[] {
  const targets = memory.filter((m) => targetIds.includes(m.id));
  const gone = new Set(targets.map((m) => m.id));
  for (const t of targets) {
    if (!t.ruleKey) continue;
    for (const m of memory) if (m.productId === t.productId && m.subscription === t.subscription && m.ruleKey === t.ruleKey && m.source === t.source) gone.add(m.id);
  }
  return [...gone];
}

/** How many entries a removal of these targets will delete at most (the targets plus the same-rule / same-source sweep). */
export const removalReach = (memory: readonly MemoryEntry[], targetIds: readonly string[]): number => sweepIds(memory, targetIds).length;

export type CapLevel = 'ok' | 'near' | 'full';

/** The per-product cap (`_MAX_MEMORY_ENTRIES`): beyond it a new entry is refused with HTTP 429. */
export function capLevel(count: number): CapLevel {
  if (count >= MEMORY_LIMITS.maxEntriesPerProduct) return 'full';
  return count >= MEMORY_LIMITS.maxEntriesPerProduct * 0.9 ? 'near' : 'ok';
}

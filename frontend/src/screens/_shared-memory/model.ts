import { MEMORY_KINDS, MEMORY_LIMITS, memoryKind, type MemoryKind } from '../../lib/memoryKinds';
import type { MemoryEntry } from '../../mocks';

/** Kind filter of the memory screens: one active choice, `all` = no restriction. Backed by the stored `source` (see `lib/memoryKinds.ts`). */
export const MEMORY_FILTERS = ['all', ...MEMORY_KINDS] as const;
export type MemoryFilterId = (typeof MEMORY_FILTERS)[number];

export function matchesFilter(e: Pick<MemoryEntry, 'source'>, filter: MemoryFilterId): boolean {
  return filter === 'all' || memoryKind(e.source) === filter;
}

export type MemoryCounts = Record<MemoryFilterId, number>;

/** Counts per filter chip over the given entries (independent of the other filters, so the chips stay stable). */
export function countMemory(entries: readonly Pick<MemoryEntry, 'source'>[]): MemoryCounts {
  const counts: MemoryCounts = { all: entries.length, exclude: 0, acknowledge: 0, dropped: 0, temporary: 0 };
  for (const e of entries) counts[memoryKind(e.source) satisfies MemoryKind] += 1;
  return counts;
}

export interface RemoveRisk {
  counts: MemoryCounts;
  /** Every removal makes the finding come back as active in the next report, so any non-empty list is the high-risk case. */
  hasActive: boolean;
}

export function removeRisk(list: readonly Pick<MemoryEntry, 'source'>[]): RemoveRisk {
  return { counts: countMemory(list), hasActive: list.length > 0 };
}

type SweepKey = Pick<MemoryEntry, 'id' | 'productId' | 'subscription' | 'ruleKey' | 'source'>;

/**
 * What a removal takes along (backend `delete_memory_entry`, products.py): when the removed entry has a rule key, every other entry
 * of the SAME product, subscription, rule key AND source goes too (an older title of the same rule). Entries of other sources for
 * the same rule are separate decisions and stay. Returns the extra entries (never the ones already in `list`).
 */
export function sweptWith<T extends SweepKey>(all: readonly T[], list: readonly T[]): T[] {
  const chosen = new Set(list.map((e) => e.id));
  const keys = new Set(list.filter((e) => e.ruleKey).map((e) => [e.productId, e.subscription, e.ruleKey, e.source].join('\u0001')));
  return all.filter((e) => !chosen.has(e.id) && e.ruleKey !== null && keys.has([e.productId, e.subscription, e.ruleKey, e.source].join('\u0001')));
}

export interface RemovalSpan {
  /** The entries the user picked. */
  selected: number;
  /** Further entries of the same rule and source that the server clears with them. */
  extra: number;
  /** "Up to" bound: selected + extra. The real number is never "exactly the selection" by contract. */
  max: number;
}

export function removalSpan<T extends SweepKey>(all: readonly T[], list: readonly T[]): RemovalSpan {
  const extra = sweptWith(all, list).length;
  return { selected: list.length, extra, max: list.length + extra };
}

/** Products that hold the maximum number of entries: a new exception for them is refused (HTTP 429, "Memory limit reached"). */
export function productsAtCap(entries: readonly Pick<MemoryEntry, 'productId'>[], cap: number = MEMORY_LIMITS.maxEntriesPerProduct): Array<{ productId: string; count: number }> {
  const counts = new Map<string, number>();
  for (const e of entries) counts.set(e.productId, (counts.get(e.productId) ?? 0) + 1);
  return [...counts].filter(([, count]) => count >= cap).map(([productId, count]) => ({ productId, count }));
}

/** The ids of the entries that are both selected and currently matched by the filters: the SELECTION the bulk action starts from (the removal may clear more, see removalSpan). */
export function effectiveSelection<T extends { id: string }>(matching: readonly T[], selected: ReadonlySet<string>): T[] {
  return matching.filter((e) => selected.has(e.id));
}

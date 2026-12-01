import type { MemoryEntry, MemoryStatus } from '../../mocks';

/** Status filter of the memory screens: one active choice, `all` = no status restriction. `loose` is a flag, not a status. */
export const MEMORY_FILTERS = ['all', 'active', 'stale', 'tempConsumed', 'loose'] as const;
export type MemoryFilterId = (typeof MEMORY_FILTERS)[number];

export function matchesFilter(e: Pick<MemoryEntry, 'status' | 'looseMatch'>, filter: MemoryFilterId): boolean {
  if (filter === 'all') return true;
  if (filter === 'loose') return e.looseMatch;
  return e.status === filter;
}

export interface MemoryCounts {
  all: number;
  active: number;
  stale: number;
  tempConsumed: number;
  loose: number;
}

/** Counts per filter chip over the given entries (independent of the other filters, so the chips stay stable). */
export function countMemory(entries: readonly Pick<MemoryEntry, 'status' | 'looseMatch'>[]): MemoryCounts {
  const count = (status: MemoryStatus) => entries.filter((e) => e.status === status).length;
  return { all: entries.length, active: count('active'), stale: count('stale'), tempConsumed: count('tempConsumed'), loose: entries.filter((e) => e.looseMatch).length };
}

export interface RemoveRisk {
  counts: MemoryCounts;
  /** Removing an ACTIVE entry makes its finding reappear as active in the next report: the high-risk case. */
  hasActive: boolean;
}

export function removeRisk(list: readonly Pick<MemoryEntry, 'status' | 'looseMatch'>[]): RemoveRisk {
  const counts = countMemory(list);
  return { counts, hasActive: counts.active > 0 };
}

/** The ids of the entries that are both selected and currently matched by the filters: the bulk action's exact target. */
export function effectiveSelection<T extends { id: string }>(matching: readonly T[], selected: ReadonlySet<string>): T[] {
  return matching.filter((e) => selected.has(e.id));
}

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';

/** Retry of the error state: the mock error is URL-driven (`?state=error`), so retrying drops the parameter. */
export function useRetry(): () => void {
  const [, setSearch] = useSearchParams();
  return useCallback(() => {
    setSearch(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('state');
        return next;
      },
      { replace: true },
    );
  }, [setSearch]);
}

/** Optional `?open=<value>` deep link (used by the screenshot harness and by cross-screen links to open a drawer). */
export function useOpenParam(): string | null {
  const [search] = useSearchParams();
  return search.get('open');
}

/** Runs `fn` after `ms` (a stand-in for the network); cleans up on unmount. */
export function useTimeouts() {
  const ids = useRef(new Set<number>());
  useEffect(() => {
    const live = ids.current;
    return () => {
      live.forEach((id) => window.clearTimeout(id));
      live.clear();
    };
  }, []);
  return useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      ids.current.delete(id);
      fn();
    }, ms);
    ids.current.add(id);
    return id;
  }, []);
}

export type SortDir = 'asc' | 'desc';
export interface SortState {
  id: string;
  dir: SortDir;
}

export interface Paged<T> {
  rows: T[];
  total: number;
  page: number;
  pageCount: number;
  setPage: (p: number) => void;
  sort: SortState | null;
  setSort: (s: SortState | null) => void;
  toggleSort: (id: string) => void;
}

/**
 * Sorting + paging over already-filtered rows. `sorters` maps a column id to its sort value; the page returns to 1
 * whenever `resetKey` changes (a new filter), and is clamped when rows disappear (delete on the last page).
 */
export function usePagedSorted<T>(rows: readonly T[], sorters: Record<string, (row: T) => string | number>, pageSize: number, resetKey: string, initialSort: SortState | null = null): Paged<T> {
  const [sort, setSort] = useState<SortState | null>(initialSort);
  const [page, setPageState] = useState(1);
  const [seenKey, setSeenKey] = useState(resetKey);
  if (seenKey !== resetKey) {
    setSeenKey(resetKey);
    setPageState(1);
  }
  const sorted = useMemo(() => {
    const get = sort ? sorters[sort.id] : undefined;
    if (!sort || !get) return [...rows];
    const factor = sort.dir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const x = get(a);
      const y = get(b);
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'he')) * factor;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- sorters are static per screen
  }, [rows, sort]);
  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const current = Math.min(page, pageCount);
  const paged = useMemo(() => sorted.slice((current - 1) * pageSize, current * pageSize), [sorted, current, pageSize]);
  const toggleSort = useCallback((id: string) => {
    setSort((s) => (!s || s.id !== id ? { id, dir: 'asc' } : s.dir === 'asc' ? { id, dir: 'desc' } : null));
  }, []);
  return { rows: paged, total: sorted.length, page: current, pageCount, setPage: setPageState, sort, setSort, toggleSort };
}

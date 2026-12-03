import { useSearchParams } from 'react-router';

/**
 * Mock-only switches that let the reachable-but-rare states of the Findings workspace be shown without a backend
 * (the same idea as `?state=` / `?role=` / `?ai=off`). They never exist in production.
 *   ?product=none   no product is selected: nothing can be remembered, duplicate detection is disabled
 *   ?snapshot=none  no saved version is loaded: duplicate detection (it reads the SAVED snapshot) is disabled
 *   ?memory=fail    the temporary-exception memory write fails and is rolled back
 *   ?dups=large|error|warn   duplicate detection asks for confirmation (large product) / fails / returns warnings
 */
export interface MockFlags {
  hasProduct: boolean;
  hasSnapshot: boolean;
  memoryFails: boolean;
  dups: 'normal' | 'large' | 'error' | 'warn';
}

/**
 * Live mode: the workspace is not connected to Product Memory, the saved snapshot or the duplicate detector yet (Phase 5 packages D / F),
 * so it must not claim any of them: no product, no snapshot. Replaced by real values when those packages land.
 */
export const LIVE_FLAGS: MockFlags = { hasProduct: false, hasSnapshot: false, memoryFails: false, dups: 'normal' };

export function readMockFlags(search: URLSearchParams): MockFlags {
  const d = search.get('dups');
  return {
    hasProduct: search.get('product') !== 'none',
    hasSnapshot: search.get('snapshot') !== 'none',
    memoryFails: search.get('memory') === 'fail',
    dups: d === 'large' || d === 'error' || d === 'warn' ? d : 'normal',
  };
}

export function useMockFlags(): MockFlags {
  const [search] = useSearchParams();
  return readMockFlags(search);
}

/** Why "Detect duplicates" is unavailable (legacy `updateDuplicatesButtonState`: product + loaded snapshot + at least 2 findings), or null. */
export function duplicatesBlockedReason(flags: Pick<MockFlags, 'hasProduct' | 'hasSnapshot'>, findingCount: number): 'noProduct' | 'noSnapshot' | 'tooFew' | null {
  if (!flags.hasProduct) return 'noProduct';
  if (!flags.hasSnapshot) return 'noSnapshot';
  if (findingCount < 2) return 'tooFew';
  return null;
}

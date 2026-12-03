/**
 * Duplicate-pair matching (pure). The server compares the SAVED snapshot of the product (newest draft, else newest published), not the
 * working report, so by the time the user decides, the report may have moved on: a finding was deleted, edited, or renumbered
 * (ids are reused: `CSPM-004` in the snapshot can be a different finding now). The legacy dialog matched by id only and would
 * delete whatever sat behind that id. Here a pair is LIVE only when BOTH ids exist in the working report AND both titles still
 * equal the saved ones; anything else is STALE and can only be skipped.
 */
export interface DuplicatePairLike {
  idA: string;
  idB: string;
  /** The saved findings (legacy dicts) as the server returned them. */
  a: Record<string, unknown>;
  b: Record<string, unknown>;
}

export interface TitledFinding {
  id: string;
  title: string;
}

export type PairMatch<T extends TitledFinding> = { status: 'live'; a: T; b: T } | { status: 'stale'; reason: 'missing' | 'changed' };

const norm = (s: unknown): string => (typeof s === 'string' ? s.trim() : '');

/** The saved title of one side of a pair ('' when the server sent none). */
export const savedTitle = (side: Record<string, unknown>): string => norm(side.title);

export function matchPair<T extends TitledFinding>(pair: DuplicatePairLike, byId: ReadonlyMap<string, T>): PairMatch<T> {
  if (!pair.idA || !pair.idB || pair.idA === pair.idB) return { status: 'stale', reason: 'missing' };
  const a = byId.get(pair.idA);
  const b = byId.get(pair.idB);
  if (!a || !b) return { status: 'stale', reason: 'missing' };
  if (norm(a.title) !== savedTitle(pair.a) || norm(b.title) !== savedTitle(pair.b)) return { status: 'stale', reason: 'changed' };
  return { status: 'live', a, b };
}

/** id -> finding for the working report (the first finding wins on a repeated id: `repairIds` normally prevents that). */
export function indexById<T extends TitledFinding>(findings: readonly T[]): Map<string, T> {
  const out = new Map<string, T>();
  for (const f of findings) if (!out.has(f.id)) out.set(f.id, f);
  return out;
}

/** How many pairs can still be acted on (both sides present, unchanged). This is the number readiness reports. */
export function countLivePairs<T extends TitledFinding>(pairs: readonly DuplicatePairLike[], findings: readonly T[]): number {
  const byId = indexById(findings);
  return pairs.reduce((n, p) => n + (matchPair(p, byId).status === 'live' ? 1 : 0), 0);
}

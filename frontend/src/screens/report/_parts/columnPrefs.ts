/**
 * Findings table columns: which ones show and in what order. Pure (no React), persisted by the workspace as two plain strings
 * (`cspm2_findings_hidden_cols`, `cspm2_findings_col_order`) so a stale or hand-edited value can never break the table.
 */
export const COLUMN_IDS = ['severity', 'id', 'title', 'owner', 'priority'] as const;
export type ColumnId = (typeof COLUMN_IDS)[number];

/** Columns that cannot be hidden: without the title a row is unreadable. */
export const LOCKED_COLUMNS: ReadonlySet<ColumnId> = new Set<ColumnId>(['title']);

const isColumnId = (v: string): v is ColumnId => (COLUMN_IDS as readonly string[]).includes(v);

/** Hidden ids from a comma list: unknown ids and locked columns are ignored. */
export function parseHiddenColumns(raw: string): Set<ColumnId> {
  return new Set(raw.split(',').filter((c): c is ColumnId => isColumnId(c) && !LOCKED_COLUMNS.has(c)));
}

/** Saved order -> a complete order: known ids once each, in saved order, then any column the saved value does not mention. */
export function parseColumnOrder(raw: string): ColumnId[] {
  const seen = new Set<ColumnId>();
  for (const c of raw.split(',')) if (isColumnId(c)) seen.add(c);
  // A column added after the order was saved (the ID column, split off the title) goes right before the title, where it used to live.
  if (seen.size > 0 && !seen.has('id') && seen.has('title')) {
    const before = [...seen];
    seen.clear();
    for (const c of before) {
      if (c === 'title') seen.add('id');
      seen.add(c);
    }
  }
  for (const c of COLUMN_IDS) seen.add(c);
  return [...seen];
}

/** Drop `from` onto `to`: `from` takes the place `to` has now (the others shift). Unknown ids or from === to change nothing. */
export function moveColumn(order: readonly ColumnId[], from: ColumnId, to: ColumnId): ColumnId[] {
  const a = order.indexOf(from);
  const b = order.indexOf(to);
  if (a < 0 || b < 0 || a === b) return [...order];
  const next = [...order];
  next.splice(a, 1);
  next.splice(b, 0, from);
  return next;
}

/** One step earlier (-1) or later (+1) in the order; the ends stay put. */
export function shiftColumn(order: readonly ColumnId[], id: ColumnId, dir: -1 | 1): ColumnId[] {
  const i = order.indexOf(id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= order.length) return [...order];
  const next = [...order];
  [next[i], next[j]] = [next[j]!, next[i]!];
  return next;
}

export const serializeColumns = (ids: Iterable<string>): string => [...ids].join(',');

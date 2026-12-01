import { SEVERITY_RANK } from '../../../mocks';
import type { WizRow } from '../../../mocks/ext-import-export';

export type RowSort = 'severity' | 'title' | 'resource' | 'newest';
export const ROW_SORTS: readonly RowSort[] = ['severity', 'title', 'resource', 'newest'];

export function sortRows(rows: readonly WizRow[], sort: RowSort): WizRow[] {
  const copy = [...rows];
  const bySeverity = (a: WizRow, b: WizRow) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
  switch (sort) {
    case 'title':
      return copy.sort((a, b) => a.title.localeCompare(b.title) || bySeverity(a, b));
    case 'resource':
      return copy.sort((a, b) => a.resource.localeCompare(b.resource) || bySeverity(a, b));
    case 'newest':
      return copy.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || bySeverity(a, b));
    default:
      return copy.sort((a, b) => bySeverity(a, b) || a.title.localeCompare(b.title));
  }
}

export const PAGE_SIZE = 8;

import type { WizRowView } from '../../../lib/wiz/types';
import { SEVERITY_RANK } from '../../../mocks';

export type RowSort = 'severity' | 'title' | 'resource' | 'newest';
export const ROW_SORTS: readonly RowSort[] = ['severity', 'title', 'resource', 'newest'];

/** The fields the sorts read: a derived row (`WizRowView`) has all of them (and so has the fixture row the bulk screen still sorts until package S2). */
type Sortable = Pick<WizRowView, 'severity' | 'title' | 'resource' | 'createdAt'>;

export function sortRows<T extends Sortable>(rows: readonly T[], sort: RowSort): T[] {
  const copy = [...rows];
  const bySeverity = (a: T, b: T) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity];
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

import type { MessageKey } from '../../../i18n';
import type { LibraryFileLive } from '../../../api/domain';

export const PAGE_SIZE = 8;

export const KIND_KEY: Record<LibraryFileLive['kind'], MessageKey> = {
  state: 'scr.library.type.state',
  json: 'scr.library.type.json',
  pdf: 'scr.library.type.pdf',
  zip: 'scr.library.type.zip',
  html: 'scr.library.type.html',
  csv: 'scr.library.type.csv',
  xlsx: 'scr.library.type.xlsx',
  other: 'scr.library.type.other',
};

export const KIND_ORDER: ReadonlyArray<LibraryFileLive['kind']> = ['state', 'json', 'pdf', 'zip', 'html', 'csv', 'xlsx', 'other'];

export interface PaneView {
  query: string;
  type: string;
  page: number;
  selected: ReadonlySet<string>;
}

export const EMPTY_VIEW: PaneView = { query: '', type: 'all', page: 1, selected: new Set() };

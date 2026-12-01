import type { MessageKey } from '../../../i18n';
import type { LibraryKind } from '../../../mocks';

export const PAGE_SIZE = 8;
/** Under this many days left the retention badge turns warning. */
export const WARN_DAYS = 7;

export const KIND_KEY: Record<LibraryKind, MessageKey> = {
  state: 'scr.library.type.state',
  json: 'scr.library.type.json',
  pdf: 'scr.library.type.pdf',
  zip: 'scr.library.type.zip',
  html: 'scr.library.type.html',
  csv: 'scr.library.type.csv',
  xlsx: 'scr.library.type.xlsx',
};

export interface PaneView {
  query: string;
  type: string;
  page: number;
  selected: ReadonlySet<string>;
}

export const EMPTY_VIEW: PaneView = { query: '', type: 'all', page: 1, selected: new Set() };

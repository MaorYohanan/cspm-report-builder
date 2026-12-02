import type { LibraryKind } from '../../../../mocks';
import { cx } from '../../../../kit/shared/cx';
import { Glyph, type GlyphName } from './icons';

const GLYPH: Record<LibraryKind | 'other', GlyphName> = { other: 'fileText', pdf: 'fileText', zip: 'archive', html: 'code', csv: 'table', xlsx: 'table', json: 'server', state: 'server' };

/** File-type icon in a quiet tile (decorative: the file name and the type label carry the meaning). */
export function KindIcon({ kind, className }: { kind: LibraryKind | 'other'; className?: string }) {
  return (
    <span aria-hidden="true" className={cx('grid size-9 shrink-0 place-items-center rounded-md bg-sunken text-muted', className)}>
      <Glyph name={GLYPH[kind]} size={18} />
    </span>
  );
}

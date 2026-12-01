import type { SVGProps } from 'react';
import { cx } from '../../../../kit/shared/cx';

/**
 * A few line glyphs the shared icon sets do not have (refresh, play, plug, archive ...). Local wrapper by design:
 * the kit icon sets are shared and owned elsewhere; the missing names are listed in the screens report.
 */
const PATHS = {
  refresh: 'M20 11a8 8 0 0 0-14.3-4.3L4 8.5M4 4v4.5h4.5M4 13a8 8 0 0 0 14.3 4.3L20 15.5M20 20v-4.5h-4.5',
  play: 'M7 4.5v15l12-7.5z',
  plug: 'M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4',
  unplug: 'M9 3v4M15 3v4M6 7h12v4a6 6 0 0 1-12 0zM12 17v4M3 3l18 18',
  archive: 'M3 5h18v4H3zM5 9v10h14V9M10 13h4',
  table: 'M3 5h18v14H3zM3 10h18M3 15h18M9 5v14M15 5v14',
  code: 'm8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14',
  fileText: 'M7 3h8l4 4v14H7zM15 3v4h4M10 12h6M10 16h6',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  eyeOff: 'M3 3l18 18M10.6 6.2A9.8 9.8 0 0 1 12 6c6.5 0 10 6 10 6a17 17 0 0 1-3 3.6M6.4 7.6A17 17 0 0 0 2 12s3.5 6 10 6a9.7 9.7 0 0 0 4.2-.9M9.9 9.9a3 3 0 0 0 4.2 4.2',
  rules: 'M4 6h10M4 12h16M4 18h10M17 4l3 2-3 2',
  external: 'M14 4h6v6M20 4l-9 9M18 14v5H5V6h5',
  save: 'M5 3h12l3 3v15H5zM8 3v6h8V3M8 21v-7h8v7',
  server: 'M4 5h16v5H4zM4 14h16v5H4zM8 7.5h.01M8 16.5h.01',
  copy: 'M9 9h11v11H9zM5 15V4h11',
  layers: 'M12 3 3 8l9 5 9-5zM3 13l9 5 9-5',
  clockAlert: 'M12 3a9 9 0 1 0 9 9M12 7v5l3 2M19 3v4M19 10h.01',
  chevronsDown: 'm7 5 5 5 5-5M7 13l5 5 5-5',
  chevronsUp: 'm7 11 5-5 5 5M7 19l5-5 5 5',
  user: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM4 20c0-4 4-6 8-6s8 2 8 6',
  hourglass: 'M5 22h14M5 2h14M17 22v-4.2a2 2 0 0 0-.6-1.4L12 12l-4.4 4.4A2 2 0 0 0 7 17.8V22M7 2v4.2a2 2 0 0 0 .6 1.4L12 12l4.4-4.4A2 2 0 0 0 17 6.2V2',
} as const;

export type GlyphName = keyof typeof PATHS;

interface GlyphProps extends Omit<SVGProps<SVGSVGElement>, 'name'> {
  name: GlyphName;
  size?: number;
}

export function Glyph({ name, size = 18, className, ...rest }: GlyphProps) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" className={cx('shrink-0', className)} {...rest}>
      <path d={PATHS[name]} />
    </svg>
  );
}

import type { SVGProps } from 'react';
import { cx } from '../shared/cx';

const PATHS = {
  x: 'M6 6l12 12M18 6 6 18',
  check: 'm5 12.5 4.5 4.5L19 7.5',
  minus: 'M6 12h12',
  plus: 'M12 5v14M5 12h14',
  chevronDown: 'm6 9 6 6 6-6',
  chevronUp: 'm6 15 6-6 6 6',
  /** Points toward the inline end (right in LTR); flipped automatically in RTL. */
  chevronEnd: 'm9 6 6 6-6 6',
  /** Points toward the inline start (left in LTR); flipped automatically in RTL. */
  chevronStart: 'm15 6-6 6 6 6',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  calendar: 'M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM4 10h16M8 3v4M16 3v4',
  upload: 'M12 16V5M7.5 9.5 12 5l4.5 4.5M5 19h14',
  image: 'M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM8.5 9.5h.01M4 16l4.5-4.5L13 16l3-3 4 4',
  file: 'M7 3h8l4 4v14H7zM15 3v4h4M10 13h6M10 17h6',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM18 16l.8 2.2L21 19l-2.2.8L18 22l-.8-2.2L15 19l2.2-.8z',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 8h.01',
  warning: 'M12 3 2 20h20zM12 10v5M12 17.5h.01',
  success: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12.5l3 3 5-6',
  error: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9 9l6 6M15 9l-6 6',
  arrowUp: 'M12 19V5M6 11l6-6 6 6',
  arrowDown: 'M12 5v14M6 13l6 6 6-6',
  enter: 'M19 6v6a2 2 0 0 1-2 2H5M9 10l-4 4 4 4',
  page: 'M7 3h8l4 4v14H7zM15 3v4h4',
  bolt: 'M13 3 5 14h6l-1 7 8-11h-6z',
  dots: 'M5 12h.01M12 12h.01M19 12h.01',
} as const;

export type KitIconName = keyof typeof PATHS;

const DIRECTIONAL: ReadonlySet<KitIconName> = new Set<KitIconName>(['chevronEnd', 'chevronStart', 'enter']);

interface KitIconProps extends Omit<SVGProps<SVGSVGElement>, 'name'> {
  name: KitIconName;
  size?: number;
}

/** Decorative line icon (aria-hidden). Directional glyphs mirror in RTL. */
export function KitIcon({ name, size = 18, className, ...rest }: KitIconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={cx('shrink-0', DIRECTIONAL.has(name) && 'flip-rtl', className)}
      {...rest}
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Indeterminate spinner (decorative; the owning control carries aria-busy / a status message). */
export function Spinner({ size = 16, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" aria-hidden="true" focusable="false" className={cx('shrink-0 animate-spin', className)}>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

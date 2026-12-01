import type { SVGProps } from 'react';
import { Icon, type IconName } from '../../../../kit/layout';

/**
 * Icons the shared kit set does not have (refresh, copy, trash, shield, mail ...). Same drawing rules as the kit Icon
 * (24 grid, 1.6 stroke, currentColor, decorative). Kit icons are passed through so a screen needs only one component.
 */
const EXTRA = {
  refresh: 'M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5',
  copy: 'M9 9h10v11H9zM5 15V4h10',
  trash: 'M4 7h16M10 7V4h4v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
  shield: 'M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6z',
  'shield-check': 'M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6zM9 12l2.2 2.2L15.5 10',
  mail: 'M3 6h18v12H3zM3 7l9 7 9-7',
  upload: 'M12 16V5M7 9l5-5 5 5M5 20h14',
  filter: 'M4 5h16l-6 7v6l-4 2v-8z',
  history: 'M4 12a8 8 0 1 0 2.6-5.9M4 4v5h5M12 8v4l3 2',
  database: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6',
  'user-plus': 'M10 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM3 20c0-4 3.5-6 7-6M18 8v6M15 11h6',
  star: 'm12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z',
  copy2: 'M8 8h12v12H8zM4 16V4h12',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  key: 'M14 10a5 5 0 1 0-3.6 4.8L12 17h2v2h2v2h3v-3l-5.2-5.2A5 5 0 0 0 14 10zM8.5 9.5h.01',
  google:
    'M12.48 10.92v3.28h7.84c-.24 1.84-.853 3.187-1.787 4.133-1.147 1.147-2.933 2.4-6.053 2.4-4.827 0-8.6-3.893-8.6-8.72s3.773-8.72 8.6-8.72c2.6 0 4.507 1.027 5.907 2.347l2.307-2.307C18.747 1.44 16.133 0 12.48 0 5.867 0 .307 5.387.307 12s5.56 12 12.173 12c3.573 0 6.267-1.173 8.373-3.36 2.16-2.16 2.84-5.213 2.84-7.667 0-.76-.053-1.467-.173-2.053H12.48z',
  'arrow-left': 'M19 12H5M11 6l-6 6 6 6',
  sparkle: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
  layers: 'M12 3 3 8l9 5 9-5zM3 13l9 5 9-5M3 17.5l9 5 9-5',
  tag: 'M3 12V4h8l10 10-8 8zM7.5 8h.01',
  drag: 'M9 6h.01M9 12h.01M9 18h.01M15 6h.01M15 12h.01M15 18h.01',
} as const;

export type GIconName = IconName | keyof typeof EXTRA;

interface GIconProps extends Omit<SVGProps<SVGSVGElement>, 'name'> {
  name: GIconName;
  size?: number;
}

export function GIcon({ name, size = 18, className = '', ...rest }: GIconProps) {
  if (!(name in EXTRA)) return <Icon name={name as IconName} width={size} height={size} className={className} {...rest} />;
  const isFill = name === 'google';
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill={isFill ? 'currentColor' : 'none'}
      stroke={isFill ? 'none' : 'currentColor'}
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      className={`shrink-0 ${className}`}
      {...rest}
    >
      <path d={EXTRA[name as keyof typeof EXTRA]} />
    </svg>
  );
}

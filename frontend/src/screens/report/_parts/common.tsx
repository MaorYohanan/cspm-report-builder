import type { ReactNode } from 'react';
import { cx } from '../../../kit/shared/cx';
import { initials } from './model';


/** Initials in a round chip (owner, note author). The full name is the accessible name. */
export function Avatar({ name, size = 'md', className }: { name: string; size?: 'sm' | 'md'; className?: string }) {
  return (
    <span title={name} role="img" aria-label={name} className={cx('inline-grid shrink-0 place-items-center rounded-pill bg-accent-tint font-semibold text-heading', size === 'sm' ? 'size-6 text-xs' : 'size-8 text-sm', className)}>
      <span aria-hidden="true">{initials(name)}</span>
    </span>
  );
}

/**
 * Finding title: user content (usually English) that hugs the inline-start edge in both directions and is cut at its END.
 * `dir="auto"` isolates the run, so an English title never reorders inside Hebrew chrome.
 */
export function TitleText({ children, className, wrap }: { children: ReactNode; className?: string; wrap?: boolean }) {
  return (
    <span className={cx('flex min-w-0 justify-start', className)}>
      {/* `wrap`: up to two lines (one in compact density) before the ellipsis, for lists where the title column is narrow. */}
      <bdi dir="auto" className={cx('min-w-0', wrap ? 'line-clamp-2 break-words compact:line-clamp-1 compact:truncate' : 'truncate')}>
        {children}
      </bdi>
    </span>
  );
}

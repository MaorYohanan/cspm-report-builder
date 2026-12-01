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
export function TitleText({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cx('flex min-w-0 justify-start', className)}>
      <bdi dir="auto" className="min-w-0 truncate">
        {children}
      </bdi>
    </span>
  );
}

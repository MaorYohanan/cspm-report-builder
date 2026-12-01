import type { ReactNode } from 'react';
import { cx } from '../shared/cx';

/** Keycap hint. Always LTR (key names such as Ctrl/Esc/K never mirror). Decorative unless the parent says otherwise. */
export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      dir="ltr"
      className={cx(
        'inline-flex min-w-5 items-center justify-center rounded-xs border border-hairline-strong bg-sunken px-1 font-mono text-xs leading-5 font-medium text-muted',
        className,
      )}
    >
      {children}
    </kbd>
  );
}

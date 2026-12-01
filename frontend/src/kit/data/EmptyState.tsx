import type { ReactNode } from 'react';
import { Icon, type IconName } from '../layout/Icon';
import { cx } from '../shared/cx';

export interface EmptyStateProps {
  icon?: IconName;
  title: ReactNode;
  hint?: ReactNode;
  actions?: ReactNode;
  /** Tighter layout for use inside tables and small panels. */
  compact?: boolean;
  className?: string;
}

export function EmptyState({ icon = 'inbox', title, hint, actions, compact, className }: EmptyStateProps) {
  return (
    <div className={cx('flex flex-col items-center justify-center text-center', compact ? 'gap-2 px-4 py-6' : 'gap-3 px-6 py-12', className)}>
      <span aria-hidden="true" className={cx('grid place-items-center rounded-pill bg-sunken text-muted', compact ? 'size-10' : 'size-14')}>
        <Icon name={icon} width={compact ? 20 : 26} height={compact ? 20 : 26} />
      </span>
      <p className={cx('font-semibold text-heading', compact ? 'text-md' : 'text-lg')}>{title}</p>
      {hint && <p className="max-w-md text-md text-muted">{hint}</p>}
      {actions && <div className="mt-1 flex flex-wrap items-center justify-center gap-2">{actions}</div>}
    </div>
  );
}

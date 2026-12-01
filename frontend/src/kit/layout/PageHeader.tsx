import type { ElementType, ReactNode } from 'react';
import { cx } from '../shared/cx';

export interface PageHeaderProps {
  title: ReactNode;
  subtitle?: ReactNode;
  /** Small row under the title: counts, badges, metadata. */
  meta?: ReactNode;
  /** Actions at the inline-end. */
  actions?: ReactNode;
  headingLevel?: 1 | 2 | 3;
  className?: string;
}

/** In-page header (the topbar owns the app-level title). */
export function PageHeader({ title, subtitle, meta, actions, headingLevel = 2, className }: PageHeaderProps) {
  const Heading = `h${headingLevel}` as ElementType;
  return (
    <div className={cx('flex flex-wrap items-end justify-between gap-x-6 gap-y-3', className)}>
      <div className="min-w-0">
        <Heading className="text-2xl leading-tight font-bold text-heading">{title}</Heading>
        {subtitle && <p className="mt-1 text-md text-muted">{subtitle}</p>}
        {meta && <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted">{meta}</div>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

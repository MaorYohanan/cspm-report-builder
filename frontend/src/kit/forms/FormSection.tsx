import { useId, type ReactNode } from 'react';
import { cx } from '../shared/cx';

/** Add to a child that should span every column of a FormSection grid. */
export const FORM_SPAN_FULL = '@md:col-span-full';

export interface FormSectionProps {
  title: ReactNode;
  description?: ReactNode;
  /** Slot at the inline end of the header (e.g. a badge or a link). */
  headerAction?: ReactNode;
  /** 1 = stacked; 2 = two columns once the section is at least 448px wide (container query, so it works inside a drawer). */
  columns?: 1 | 2;
  /** Heading level for the title. Default 3. */
  headingLevel?: 2 | 3 | 4;
  className?: string;
  children: ReactNode;
}

export function FormSection({ title, description, headerAction, columns = 2, headingLevel = 3, className, children }: FormSectionProps) {
  const id = useId();
  const Heading = `h${headingLevel}` as 'h2' | 'h3' | 'h4';
  return (
    <section aria-labelledby={`${id}-title`} className={cx('@container flex min-w-0 flex-col gap-4', className)}>
      <header className="flex items-start justify-between gap-3 border-b border-hairline pb-2">
        <div className="flex min-w-0 flex-col gap-0.5">
          <Heading id={`${id}-title`} className="text-lg font-semibold text-heading">
            {title}
          </Heading>
          {description && <p className="text-sm text-muted">{description}</p>}
        </div>
        {headerAction}
      </header>
      <div className={cx('grid grid-cols-1 gap-x-4 gap-y-[var(--gap-ui)]', columns === 2 && '@md:grid-cols-2')}>{children}</div>
    </section>
  );
}

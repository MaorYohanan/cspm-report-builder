import { useId, type ElementType, type ReactNode } from 'react';
import type { Severity } from '../../lib/syntheticFindings';
import { SEV_BAR, TIER_BAR, type Tier } from './badgeClasses';
import { cx } from '../shared/cx';

export interface CardProps {
  title?: ReactNode;
  subtitle?: ReactNode;
  /** Right-aligned (inline-end) actions slot in the header. */
  actions?: ReactNode;
  /** Optional coloured edge at the inline-start side: a risk tier or a severity. */
  edge?: { tier: Tier } | { severity: Severity };
  /** `sunken` = flat inset panel (no shadow), used inside cards or for secondary groups. */
  tone?: 'surface' | 'sunken';
  /** Remove body padding (tables, lists that bleed to the edge). */
  flush?: boolean;
  footer?: ReactNode;
  headingLevel?: 2 | 3 | 4;
  as?: ElementType;
  className?: string;
  bodyClassName?: string;
  children?: ReactNode;
}

function edgeClass(edge: CardProps['edge']): string | undefined {
  if (!edge) return undefined;
  return 'tier' in edge ? TIER_BAR[edge.tier] : SEV_BAR[edge.severity];
}

/** Surface container with an optional header (title, subtitle, actions), footer and coloured edge. */
export function Card({ title, subtitle, actions, edge, tone = 'surface', flush, footer, headingLevel = 3, as, className, bodyClassName, children }: CardProps) {
  const id = useId();
  const Root: ElementType = as ?? (title ? 'section' : 'div');
  const Heading = `h${headingLevel}` as ElementType;
  const edgeBar = edgeClass(edge);
  return (
    <Root
      aria-labelledby={title ? id : undefined}
      className={cx('relative flex min-w-0 flex-col rounded-lg border border-hairline', tone === 'surface' ? 'bg-surface shadow-1' : 'bg-sunken', className)}
    >
      {edgeBar && <span aria-hidden="true" className={cx('absolute inset-y-0 start-0 w-1 rounded-s-lg', edgeBar)} />}
      {(title || actions) && (
        <header className="flex items-start justify-between gap-3 px-5 pt-4">
          <div className="min-w-0">
            {title && (
              <Heading id={id} className="text-lg leading-tight font-semibold text-heading">
                {title}
              </Heading>
            )}
            {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
          </div>
          {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className={cx('min-h-0 min-w-0 flex-1', flush ? 'pt-3' : 'px-5 pt-3 pb-5', bodyClassName)}>{children}</div>
      {footer && <footer className="border-t border-hairline px-5 py-3">{footer}</footer>}
    </Root>
  );
}

/** Flat inset group. */
export function Panel(props: Omit<CardProps, 'tone'>) {
  return <Card {...props} tone="sunken" />;
}

export interface SectionProps {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  headingLevel?: 2 | 3 | 4;
  className?: string;
  children?: ReactNode;
}

/** Headed block without a surface: page sections. */
export function Section({ title, subtitle, actions, headingLevel = 2, className, children }: SectionProps) {
  const id = useId();
  const Heading = `h${headingLevel}` as ElementType;
  return (
    <section aria-labelledby={id} className={cx('flex min-w-0 flex-col gap-3', className)}>
      <header className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <Heading id={id} className="text-xl leading-tight font-semibold text-heading">
            {title}
          </Heading>
          {subtitle && <p className="mt-0.5 text-sm text-muted">{subtitle}</p>}
        </div>
        {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
      </header>
      {children}
    </section>
  );
}

import type { ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { cx } from '../shared/cx';

export interface StepHeaderProps {
  /** 1-based position of the step ("Step 2 of 4"). */
  index: number;
  total: number;
  /** Replaces the "Step n of m" text (side pages: "Step 2 of 4 · Findings"). */
  eyebrow?: ReactNode;
  /** The page's ONE `h1`. */
  title: ReactNode;
  /** One line: what this step is for. */
  goal?: ReactNode;
  /** Small chip after the eyebrow, e.g. the status of the previous step. */
  status?: ReactNode;
  /** The step's own actions, always at the inline-end of the same row. */
  actions?: ReactNode;
  /**
   * One-row variant (<= 64px) for the step whose toolbar is merged into this row (Findings): the goal moves onto the
   * title line instead of getting a line of its own.
   */
  dense?: boolean;
  className?: string;
}

/**
 * The shared header of the four report steps: eyebrow ("Step 2 of 4" + status chip), the step title (the page's single
 * h1), a one-line goal, and the step's actions at the inline-end. Same structure, same place, on every step.
 */
export function StepHeader({ index, total, eyebrow, title, goal, status, actions, dense = false, className }: StepHeaderProps) {
  const { t, n } = useI18n();
  return (
    <header data-testid="step-header" data-dense={dense ? 'true' : undefined} className={cx('@container flex items-center justify-between gap-x-6 gap-y-3', !dense && 'flex-wrap', className)}>
      <div className={cx('min-w-0', dense ? 'flex-[0_1_auto]' : 'flex-1')}>
        <div className="flex min-h-6 min-w-0 items-center gap-2 text-xs">
          <p className="shrink-0 font-semibold tracking-wide text-accent">{eyebrow ?? t('kit.layout.stepHeader.eyebrow', { n: n(index), total: n(total) })}</p>
          {status}
        </div>
        {dense ? (
          <div className="flex min-w-0 items-baseline gap-3">
            <h1 className="shrink-0 text-xl leading-tight font-bold whitespace-nowrap text-heading">{title}</h1>
            {goal && <p className="hidden min-w-0 truncate text-sm text-muted @min-[68rem]:block">{goal}</p>}
          </div>
        ) : (
          <>
            <h1 className="text-2xl leading-tight font-bold text-heading">{title}</h1>
            {goal && <p className="mt-0.5 text-md text-muted">{goal}</p>}
          </>
        )}
      </div>
      {actions && (
        <div data-testid="step-actions" className={cx('flex min-w-0 items-center justify-end gap-2', dense ? 'flex-1' : 'shrink-0 flex-wrap')}>
          {actions}
        </div>
      )}
    </header>
  );
}

import * as Progress from '@radix-ui/react-progress';
import { useI18n } from '../../i18n';
import { cx } from '../shared/cx';

/** Placeholder block for loading content. Decorative: pair it with a labelled live region (Spinner / aria-busy). */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cx('animate-pulse rounded-sm bg-sunken', className)} />;
}

export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div aria-hidden="true" className={cx('flex flex-col gap-2', className)}>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={cx('h-3', i === lines - 1 && lines > 1 ? 'w-2/3' : 'w-full')} />
      ))}
    </div>
  );
}

export interface SpinnerProps {
  /** Accessible name; defaults to the common "Loading" string. */
  label?: string;
  size?: number;
  className?: string;
}

export function Spinner({ label, size = 20, className }: SpinnerProps) {
  const { t } = useI18n();
  return (
    <span role="status" className={cx('inline-flex', className)}>
      <svg viewBox="0 0 24 24" width={size} height={size} fill="none" aria-hidden="true" focusable="false" className="animate-spin text-accent">
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.2" strokeWidth="3" />
        <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
      <span className="sr-only">{label ?? t('common.loading')}</span>
    </span>
  );
}

export interface ProgressBarProps {
  value: number;
  max?: number;
  /** Accessible name (required): what is progressing. */
  label: string;
  tone?: 'accent' | 'success' | 'warning' | 'danger';
  /** Show the percentage next to the bar. */
  showValue?: boolean;
  className?: string;
}

const FILL = { accent: 'bg-accent', success: 'bg-success', warning: 'bg-warning', danger: 'bg-danger' } as const;

/** Radix Progress with a width-based indicator (the stock transform fills from the wrong side in RTL). */
export function ProgressBar({ value, max = 100, label, tone = 'accent', showValue, className }: ProgressBarProps) {
  const { n } = useI18n();
  const pct = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className={cx('flex items-center gap-3', className)}>
      <Progress.Root value={value} max={max} aria-label={label} className="relative h-2 min-w-0 flex-1 overflow-hidden rounded-pill bg-sunken">
        <Progress.Indicator className={cx('h-full rounded-pill transition-[inline-size] duration-[var(--dur-base)]', FILL[tone])} style={{ inlineSize: `${pct}%` }} />
      </Progress.Root>
      {showValue && <span className="w-10 text-end text-sm text-muted tabular-nums">{n(pct / 100, { style: 'percent', maximumFractionDigits: 0 })}</span>}
    </div>
  );
}

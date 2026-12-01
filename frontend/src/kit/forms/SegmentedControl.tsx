import * as ToggleGroup from '@radix-ui/react-toggle-group';
import type { ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { cx } from '../shared/cx';

export interface SegmentOption {
  value: string;
  label: ReactNode;
  /** Optional count shown after the label. */
  count?: number;
  icon?: ReactNode;
  disabled?: boolean;
  /** Accessible name when `label` is not plain text. */
  'aria-label'?: string;
}

export interface SegmentedControlProps {
  options: readonly SegmentOption[];
  value: string;
  onValueChange: (value: string) => void;
  'aria-label': string;
  size?: 'md' | 'sm';
  fullWidth?: boolean;
  disabled?: boolean;
  className?: string;
}

/** Single-choice toggle strip (view switch, density, scope). Re-clicking the active segment does nothing. */
export function SegmentedControl({ options, value, onValueChange, size = 'md', fullWidth, disabled, className, ...rest }: SegmentedControlProps) {
  const { dir, n } = useI18n();
  return (
    <ToggleGroup.Root
      type="single"
      value={value}
      dir={dir}
      disabled={disabled}
      onValueChange={(v) => v && onValueChange(v)}
      aria-label={rest['aria-label']}
      className={cx('inline-flex overflow-hidden rounded-md border border-control bg-input', fullWidth && 'flex w-full', className)}
    >
      {options.map((o) => (
        <ToggleGroup.Item
          key={o.value}
          value={o.value}
          disabled={o.disabled}
          aria-label={o['aria-label']}
          className={cx(
            'kit-focus-inset inline-flex cursor-pointer items-center justify-center gap-1.5 px-3 font-medium whitespace-nowrap text-muted [--kit-radius:0px] transition-colors duration-[var(--dur-fast)]',
            'hover:bg-hover hover:text-ink data-[state=on]:bg-accent data-[state=on]:text-on-accent disabled:cursor-not-allowed disabled:text-subtle disabled:hover:bg-transparent',
            'border-s border-hairline first:border-s-0',
            size === 'md' ? 'min-h-[var(--control-h)] text-[length:var(--fs-ui)]' : 'min-h-[var(--control-h-sm)] text-sm',
            fullWidth && 'flex-1',
          )}
        >
          {o.icon}
          {o.label}
          {o.count !== undefined && <span className="text-xs tabular-nums opacity-90">{n(o.count)}</span>}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}

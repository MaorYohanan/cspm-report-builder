import * as RRadio from '@radix-ui/react-radio-group';
import { useId, type ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { cx } from '../shared/cx';

export interface RadioOption {
  value: string;
  label: ReactNode;
  description?: ReactNode;
  disabled?: boolean;
}

export interface RadioGroupProps {
  options: readonly RadioOption[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  name?: string;
  disabled?: boolean;
  required?: boolean;
  invalid?: boolean;
  orientation?: 'vertical' | 'horizontal';
  /** Group name for assistive tech. Provide this or `aria-labelledby`. */
  'aria-label'?: string;
  'aria-labelledby'?: string;
  className?: string;
}

export function RadioGroup({ options, orientation = 'vertical', className, invalid, ...rest }: RadioGroupProps) {
  const { dir } = useI18n();
  const base = useId();
  return (
    <RRadio.Root
      {...rest}
      dir={dir}
      orientation={orientation}
      aria-invalid={invalid || undefined}
      className={cx('flex gap-3', orientation === 'vertical' ? 'flex-col' : 'flex-row flex-wrap gap-x-6', className)}
    >
      {options.map((o) => {
        const id = `${base}-${o.value}`;
        return (
          <div key={o.value} className="flex items-start gap-2.5">
            <RRadio.Item
              id={id}
              value={o.value}
              disabled={o.disabled}
              aria-describedby={o.description ? `${id}-desc` : undefined}
              className="kit-focus mt-0.5 grid size-[18px] shrink-0 cursor-pointer place-items-center rounded-pill border border-control bg-input [--kit-radius:var(--radius-pill)] data-[state=checked]:border-accent disabled:cursor-not-allowed disabled:border-hairline disabled:bg-sunken"
            >
              <RRadio.Indicator className="size-2.5 rounded-pill bg-accent" />
            </RRadio.Item>
            <div className="flex min-w-0 flex-col">
              <label htmlFor={id} className={cx('text-[length:var(--fs-ui)]', o.disabled ? 'cursor-not-allowed text-subtle' : 'cursor-pointer text-ink')}>
                {o.label}
              </label>
              {o.description && (
                <span id={`${id}-desc`} className="text-xs text-muted">
                  {o.description}
                </span>
              )}
            </div>
          </div>
        );
      })}
    </RRadio.Root>
  );
}

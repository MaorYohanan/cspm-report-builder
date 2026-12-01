import * as RSwitch from '@radix-ui/react-switch';
import { forwardRef, useId, type ReactNode } from 'react';
import { cx } from '../shared/cx';

interface SwitchBase {
  checked?: boolean;
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  name?: string;
  id?: string;
  description?: ReactNode;
  className?: string;
  'aria-describedby'?: string;
}

export type SwitchProps = SwitchBase & ({ label: ReactNode; 'aria-label'?: string } | { label?: undefined; 'aria-label': string });

/** Track/thumb positions use logical inset (start), so the thumb slides the right way in RTL without extra classes. */
export const Switch = forwardRef<HTMLButtonElement, SwitchProps>(function Switch({ label, description, className, id, ...rest }, ref) {
  const autoId = useId();
  const sid = id ?? autoId;
  const descId = `${sid}-desc`;
  const control = (
    <RSwitch.Root
      ref={ref}
      id={sid}
      {...rest}
      aria-describedby={[rest['aria-describedby'], description ? descId : null].filter(Boolean).join(' ') || undefined}
      className="kit-focus relative mt-0.5 h-5 w-9 shrink-0 cursor-pointer rounded-pill border border-control bg-sunken [--kit-radius:var(--radius-pill)] transition-colors duration-[var(--dur-base)] data-[state=checked]:border-accent data-[state=checked]:bg-accent data-[disabled]:cursor-not-allowed data-[disabled]:opacity-60"
    >
      <RSwitch.Thumb className="absolute start-0.5 top-0.5 size-3.5 rounded-pill bg-ink transition-[inset-inline-start] duration-[var(--dur-base)] ease-[var(--ease-out)] data-[state=checked]:start-[calc(100%-18px)] data-[state=checked]:bg-on-accent" />
    </RSwitch.Root>
  );
  if (!label) return <span className={cx('inline-flex', className)}>{control}</span>;
  return (
    <div className={cx('flex items-start gap-3', className)}>
      {control}
      <div className="flex min-w-0 flex-col">
        <label htmlFor={sid} className={cx('text-[length:var(--fs-ui)] text-ink', rest.disabled ? 'cursor-not-allowed text-subtle' : 'cursor-pointer')}>
          {label}
        </label>
        {description && (
          <span id={descId} className="text-xs text-muted">
            {description}
          </span>
        )}
      </div>
    </div>
  );
});

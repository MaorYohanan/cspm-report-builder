import * as RCheckbox from '@radix-ui/react-checkbox';
import { forwardRef, useId, type ReactNode } from 'react';
import { cx } from '../shared/cx';
import { KitIcon } from './icons';

interface CheckboxBase {
  checked?: boolean | 'indeterminate';
  defaultChecked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  invalid?: boolean;
  required?: boolean;
  name?: string;
  value?: string;
  id?: string;
  /** Secondary text under the label. */
  description?: ReactNode;
  className?: string;
  'aria-describedby'?: string;
}

/** A visible label, or an aria-label when the checkbox stands alone (e.g. row selection). One of the two is required. */
export type CheckboxProps = CheckboxBase & ({ label: ReactNode; 'aria-label'?: string } | { label?: undefined; 'aria-label': string });

export const Checkbox = forwardRef<HTMLButtonElement, CheckboxProps>(function Checkbox(
  { label, description, invalid, className, id, onCheckedChange, ...rest },
  ref,
) {
  const autoId = useId();
  const cid = id ?? autoId;
  const descId = `${cid}-desc`;
  const box = (
    <RCheckbox.Root
      ref={ref}
      id={cid}
      {...rest}
      aria-invalid={invalid || undefined}
      aria-describedby={[rest['aria-describedby'], description ? descId : null].filter(Boolean).join(' ') || undefined}
      onCheckedChange={(c) => onCheckedChange?.(c === true)}
      data-invalid={invalid || undefined}
      className={cx(
        'kit-focus mt-0.5 grid size-[18px] shrink-0 cursor-pointer place-items-center rounded-xs border border-control bg-input text-on-accent [--kit-radius:var(--radius-xs)] transition-colors duration-[var(--dur-fast)]',
        'data-[state=checked]:border-accent data-[state=checked]:bg-accent data-[state=indeterminate]:border-accent data-[state=indeterminate]:bg-accent data-[invalid=true]:border-danger',
        'disabled:cursor-not-allowed disabled:border-hairline disabled:bg-sunken data-[disabled]:text-subtle',
        !label && 'mt-0',
      )}
    >
      <RCheckbox.Indicator>
        <KitIcon name={rest.checked === 'indeterminate' ? 'minus' : 'check'} size={14} strokeWidth={2.4} />
      </RCheckbox.Indicator>
    </RCheckbox.Root>
  );
  if (!label) return <span className={cx('inline-flex', className)}>{box}</span>;
  return (
    <div className={cx('flex items-start gap-2.5', className)}>
      {box}
      <div className="flex min-w-0 flex-col">
        <label htmlFor={cid} className={cx('text-[length:var(--fs-ui)] text-ink', rest.disabled ? 'cursor-not-allowed text-subtle' : 'cursor-pointer')}>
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

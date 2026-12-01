import * as RSelect from '@radix-ui/react-select';
import { forwardRef, type ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { cx } from '../shared/cx';
import { useFieldControl } from './fieldContext';
import { KitIcon } from './icons';
import { POPUP } from './styles';

export interface SelectOption {
  /** Must be a non-empty string (Radix reserves "" for "no selection"). */
  value: string;
  label: string;
  description?: string;
  /** Decorative leading content (dot, icon). */
  icon?: ReactNode;
  disabled?: boolean;
}

export interface SelectProps {
  options: readonly SelectOption[];
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  placeholder?: string;
  id?: string;
  name?: string;
  invalid?: boolean;
  required?: boolean;
  disabled?: boolean;
  'aria-label'?: string;
  'aria-describedby'?: string;
  size?: 'md' | 'sm';
  className?: string;
}

/**
 * Radix Select (not a native <select>): option rows carry a description and an icon/dot, the popup follows the
 * theme tokens in all three themes, and Radix handles RTL placement and type-ahead. A native select would be lighter
 * but cannot render severity dots or secondary text, which the Findings filters and the Add/Edit form need.
 */
export const Select = forwardRef<HTMLButtonElement, SelectProps>(function Select(
  { options, value, defaultValue, onValueChange, placeholder, size = 'md', className, name, ...rest },
  ref,
) {
  const { t, dir } = useI18n();
  const f = useFieldControl({ id: rest.id, invalid: rest.invalid, required: rest.required, disabled: rest.disabled, 'aria-describedby': rest['aria-describedby'] });
  return (
    <RSelect.Root value={value} defaultValue={defaultValue} onValueChange={onValueChange} dir={dir} name={name} required={f.required} disabled={f.disabled}>
      <RSelect.Trigger
        ref={ref}
        id={f.id}
        aria-label={rest['aria-label']}
        aria-invalid={f.invalid || undefined}
        aria-describedby={f.describedBy}
        data-invalid={f.invalid || undefined}
        className={cx(
          'kit-focus flex w-full min-w-0 cursor-pointer items-center justify-between gap-2 rounded-md border border-control bg-input px-3 text-start text-[length:var(--fs-ui)] text-ink [--kit-ring-offset:0px] [--kit-radius:var(--radius-md)]',
          'data-[invalid=true]:border-danger data-[placeholder]:text-subtle disabled:cursor-not-allowed disabled:bg-sunken disabled:text-subtle',
          size === 'md' ? 'min-h-[var(--control-h)]' : 'min-h-[var(--control-h-sm)] px-2.5 text-sm',
          className,
        )}
      >
        <span className="min-w-0 flex-1 truncate">
          <RSelect.Value placeholder={placeholder ?? t('kit.forms.select.placeholder')} />
        </span>
        <RSelect.Icon className="text-muted">
          <KitIcon name="chevronDown" size={16} />
        </RSelect.Icon>
      </RSelect.Trigger>
      <RSelect.Portal>
        <RSelect.Content
          position="popper"
          sideOffset={4}
          collisionPadding={8}
          className={cx(POPUP, 'kit-anim-pop z-dropdown max-h-[min(var(--radix-select-content-available-height),320px)] min-w-[var(--radix-select-trigger-width)] overflow-hidden p-1')}
        >
          <RSelect.Viewport>
            {options.map((o) => (
              <RSelect.Item
                key={o.value}
                value={o.value}
                disabled={o.disabled}
                textValue={o.label}
                {...(o.description ? { 'aria-labelledby': undefined, 'aria-label': `${o.label} ${o.description}` } : {})}
                className="pick-item kit-focus-inset flex cursor-default items-center gap-2 rounded-sm py-2 ps-2.5 pe-2.5 text-[length:var(--fs-ui)] outline-none select-none data-[disabled]:text-subtle"
              >
                {o.icon}
                <span className="flex min-w-0 flex-1 flex-col">
                  <RSelect.ItemText>{o.label}</RSelect.ItemText>{' '}
                  {o.description && (
                    <span className="text-xs text-muted">
                      {o.description}
                    </span>
                  )}
                </span>
                <RSelect.ItemIndicator className="text-accent">
                  <KitIcon name="check" size={16} />
                </RSelect.ItemIndicator>
              </RSelect.Item>
            ))}
          </RSelect.Viewport>
        </RSelect.Content>
      </RSelect.Portal>
    </RSelect.Root>
  );
});

import { forwardRef, useId, useState, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { useI18n } from '../../i18n';
import { cx } from '../shared/cx';
import { useFieldControl } from './fieldContext';
import { FIELD_BOX, FIELD_INNER } from './styles';

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean;
  /** Footer slot at the inline start (e.g. an "improve with AI" link or button). */
  actions?: ReactNode;
  /** Shows "n of max characters" in the footer; needs `maxLength`. Turns danger-coloured at the limit. */
  showCounter?: boolean;
  wrapperClassName?: string;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { invalid, actions, showCounter, wrapperClassName, className, rows = 3, ...rest },
  ref,
) {
  const { t, n } = useI18n();
  const f = useFieldControl({ id: rest.id, invalid, required: rest.required, disabled: rest.disabled, 'aria-describedby': rest['aria-describedby'] });
  const counterId = useId();
  const [typed, setTyped] = useState(String(rest.defaultValue ?? '').length);
  const length = rest.value !== undefined ? String(rest.value).length : typed;
  const max = rest.maxLength;
  const showCount = showCounter && max !== undefined;
  const describedBy = [f.describedBy, showCount ? counterId : null].filter(Boolean).join(' ') || undefined;
  const text = showCount ? t('kit.forms.textarea.counter', { count: n(length), max: n(max) }) : null;

  return (
    <div className={cx('flex min-w-0 flex-col gap-1.5', wrapperClassName)}>
      <div data-invalid={f.invalid || undefined} className={cx(FIELD_BOX, 'items-stretch px-3 py-2')}>
        <textarea
          ref={ref}
          rows={rows}
          {...rest}
          onChange={(e) => {
            setTyped(e.target.value.length);
            rest.onChange?.(e);
          }}
          id={f.id}
          required={f.required || undefined}
          disabled={f.disabled || undefined}
          aria-invalid={f.invalid || undefined}
          aria-describedby={describedBy}
          className={cx(FIELD_INNER, 'resize-y', className)}
        />
      </div>
      {(actions || showCount) && (
        <div className="flex items-center justify-between gap-3 text-sm">
          <div className="flex min-w-0 items-center gap-2">{actions}</div>
          {showCount && (
            <span id={counterId} className={cx('ms-auto text-xs tabular-nums', length >= (max ?? Infinity) ? 'font-medium text-danger' : 'text-muted')}>
              {text}
            </span>
          )}
        </div>
      )}
    </div>
  );
});

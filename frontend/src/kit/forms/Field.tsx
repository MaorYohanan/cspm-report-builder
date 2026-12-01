import { useId, type ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { cx } from '../shared/cx';
import { FieldContext } from './fieldContext';

export interface FieldProps {
  label: ReactNode;
  /** Helper text under the control. */
  hint?: ReactNode;
  /** Error text; marks the control aria-invalid and is announced politely. */
  error?: ReactNode;
  required?: boolean;
  /** Shows a quiet "optional" tag when the field is not required. */
  showOptional?: boolean;
  disabled?: boolean;
  /** Slot at the inline end of the label row (e.g. an "improve with AI" link or a counter). */
  labelAction?: ReactNode;
  /** Visually hide the label (it stays for assistive tech). */
  hideLabel?: boolean;
  id?: string;
  className?: string;
  children: ReactNode;
}

export function Field({ label, hint, error, required, showOptional, disabled, labelAction, hideLabel, id, className, children }: FieldProps) {
  const { t } = useI18n();
  const autoId = useId();
  const fieldId = id ?? autoId;
  const hintId = `${fieldId}-hint`;
  const errorId = `${fieldId}-error`;
  const hasError = error !== undefined && error !== null && error !== false && error !== '';
  const describedBy = [hint ? hintId : null, hasError ? errorId : null].filter(Boolean).join(' ') || undefined;

  return (
    <FieldContext.Provider value={{ id: fieldId, describedBy, invalid: hasError, required: !!required, disabled: !!disabled }}>
      <div className={cx('flex min-w-0 flex-col gap-1.5', className)}>
        <div className={cx('flex items-baseline justify-between gap-3', hideLabel && 'sr-only')}>
          <label htmlFor={fieldId} className="text-sm font-medium text-heading">
            {label}
            {required && (
              <span aria-hidden="true" className="ms-1 text-danger">
                *
              </span>
            )}
            {!required && showOptional && <span className="ms-1.5 text-xs font-normal text-muted">{t('kit.forms.optional')}</span>}
          </label>
          {labelAction && <div className="text-sm">{labelAction}</div>}
        </div>
        {children}
        {hint && (
          <p id={hintId} className="text-xs text-muted">
            {hint}
          </p>
        )}
        <div aria-live="polite" className="empty:hidden">
          {hasError && (
            <p id={errorId} className="flex items-start gap-1.5 text-xs font-medium text-danger">
              {error}
            </p>
          )}
        </div>
      </div>
    </FieldContext.Provider>
  );
}

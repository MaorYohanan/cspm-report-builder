import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { cx } from '../shared/cx';
import { useFieldControl } from './fieldContext';
import { FIELD_ADORNMENT, FIELD_BOX, FIELD_BOX_SIZES, FIELD_INNER } from './styles';

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  invalid?: boolean;
  /** Visual size; heights follow the density tokens. */
  inputSize?: keyof typeof FIELD_BOX_SIZES;
  /** Content before the text (icon, prefix). Decorative unless it is a control. */
  startAdornment?: ReactNode;
  /** Content after the text (suffix, clear button, keycap hint). */
  endAdornment?: ReactNode;
  /** Class for the bordered wrapper. */
  wrapperClassName?: string;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { invalid, inputSize = 'md', startAdornment, endAdornment, wrapperClassName, className, ...rest },
  ref,
) {
  const f = useFieldControl({ id: rest.id, invalid, required: rest.required, disabled: rest.disabled, 'aria-describedby': rest['aria-describedby'] });
  return (
    <div data-invalid={f.invalid || undefined} className={cx(FIELD_BOX, FIELD_BOX_SIZES[inputSize], wrapperClassName)}>
      {startAdornment && <span className={FIELD_ADORNMENT}>{startAdornment}</span>}
      <input
        ref={ref}
        type="text"
        {...rest}
        id={f.id}
        required={f.required || undefined}
        disabled={f.disabled || undefined}
        aria-invalid={f.invalid || undefined}
        aria-describedby={f.describedBy}
        className={cx(FIELD_INNER, className)}
      />
      {endAdornment && <span className={FIELD_ADORNMENT}>{endAdornment}</span>}
    </div>
  );
});

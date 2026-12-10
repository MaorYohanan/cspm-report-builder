import { forwardRef } from 'react';
import { Input, type InputProps } from '../../kit/forms';

export interface PasswordInputProps extends Omit<InputProps, 'type' | 'autoComplete'> {
  /** `new-password` for a password being chosen, `current-password` for the one the user already has. */
  autoComplete: 'new-password' | 'current-password';
  /** Shows the characters (the dialog's "Show passwords" switch). */
  reveal?: boolean;
}

/** A password box: always left-to-right (a password is never Hebrew text in a RTL flow), no spell check, the right autocomplete hint. */
export const PasswordInput = forwardRef<HTMLInputElement, PasswordInputProps>(function PasswordInput({ reveal = false, className, ...rest }, ref) {
  return <Input ref={ref} {...rest} type={reveal ? 'text' : 'password'} dir="ltr" spellCheck={false} autoCapitalize="off" autoCorrect="off" className={['text-start', className].filter(Boolean).join(' ')} />;
});

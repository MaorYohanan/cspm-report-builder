import { forwardRef, type ButtonHTMLAttributes, type MouseEvent, type ReactNode } from 'react';
import { cx } from '../shared/cx';
import { Spinner } from './icons';
import './styles';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-on-accent border border-accent hover:bg-accent-hover hover:border-accent-hover',
  secondary: 'bg-surface text-ink border border-control hover:bg-hover',
  ghost: 'bg-transparent text-ink border border-transparent hover:bg-hover',
  danger: 'bg-danger text-on-accent border border-danger hover:bg-danger-hover hover:border-danger-hover',
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: 'min-h-[var(--control-h-sm)] gap-1.5 px-3 text-sm',
  md: 'min-h-[var(--control-h)] gap-2 px-4 text-[length:var(--fs-ui)]',
  lg: 'min-h-11 gap-2 px-5 text-lg',
};

const ICON_ONLY_SIZES: Record<ButtonSize, string> = {
  sm: 'size-[var(--control-h-sm)]',
  md: 'size-[var(--control-h)]',
  lg: 'size-11',
};

const BASE =
  'kit-focus inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md font-medium whitespace-nowrap select-none ' +
  '[--kit-radius:var(--radius-md)] transition-colors duration-[var(--dur-fast)] ' +
  'disabled:cursor-not-allowed disabled:border-hairline disabled:bg-sunken disabled:text-subtle disabled:opacity-100 disabled:hover:bg-sunken disabled:hover:opacity-100 ' +
  'aria-disabled:cursor-progress aria-disabled:opacity-80';

interface BaseProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows a spinner, sets aria-busy and ignores clicks (the button stays focusable). */
  loading?: boolean;
}

export interface ButtonProps extends BaseProps {
  iconStart?: ReactNode;
  iconEnd?: ReactNode;
  fullWidth?: boolean;
  children: ReactNode;
}

function guardClick(loading: boolean | undefined, onClick: BaseProps['onClick']) {
  return (e: MouseEvent<HTMLButtonElement>) => {
    if (loading) {
      e.preventDefault();
      return;
    }
    onClick?.(e);
  };
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', loading, iconStart, iconEnd, fullWidth, className, children, onClick, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-busy={loading || undefined}
      aria-disabled={loading || undefined}
      onClick={guardClick(loading, onClick)}
      className={cx(BASE, BUTTON_VARIANTS[variant], BUTTON_SIZES[size], fullWidth && 'w-full', className)}
      {...rest}
    >
      {loading ? <Spinner size={size === 'sm' ? 14 : 16} /> : iconStart}
      {children}
      {!loading && iconEnd}
    </button>
  );
});

export interface IconButtonProps extends BaseProps {
  /** Required: icon-only buttons have no visible text. */
  'aria-label': string;
  /** The icon (decorative). */
  children: ReactNode;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { variant = 'ghost', size = 'md', loading, className, children, onClick, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-busy={loading || undefined}
      aria-disabled={loading || undefined}
      onClick={guardClick(loading, onClick)}
      className={cx(BASE, BUTTON_VARIANTS[variant], ICON_ONLY_SIZES[size], className)}
      {...rest}
    >
      {loading ? <Spinner size={size === 'sm' ? 14 : 16} /> : children}
    </button>
  );
});

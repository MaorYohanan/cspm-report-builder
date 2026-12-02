import type { AnchorHTMLAttributes, ReactNode } from 'react';
import { Link, useInRouterContext, useLocation } from 'react-router';
import { cx } from '../shared/cx';
import { keepParams } from './keepParams';

interface AppLinkProps extends Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> {
  to: string;
  /** Carry the reviewer's view parameters (`?state`, `?role`, ...) to the target. Default true; pass false to drop them. */
  keep?: boolean;
}

function RouterAppLink({ to, keep = true, ...rest }: AppLinkProps) {
  const { search, pathname } = useLocation();
  return <Link to={keep ? keepParams(to, search, pathname) : to} {...rest} />;
}

/** Router link when a router is mounted, plain anchor otherwise (galleries and isolated tests). Keeps `?state`/`?role` across pages. */
export function AppLink({ to, keep = true, ...rest }: AppLinkProps) {
  const inRouter = useInRouterContext();
  return inRouter ? <RouterAppLink to={to} keep={keep} {...rest} /> : <a href={to} {...rest} />;
}

type LinkButtonVariant = 'primary' | 'secondary' | 'ghost';

/* Mirrors kit/forms/Button (a unit test keeps the class lists in sync): navigation is a LINK, so it must be an anchor
   that looks like a button, never a <button onClick={navigate}>. */
const VARIANTS: Record<LinkButtonVariant, string> = {
  primary: 'bg-accent text-on-accent border border-accent hover:bg-accent-hover hover:border-accent-hover',
  secondary: 'bg-surface text-ink border border-control hover:bg-hover',
  ghost: 'bg-transparent text-ink border border-transparent hover:bg-hover',
};
const SIZES = {
  sm: 'min-h-[var(--control-h-sm)] gap-1.5 px-3 text-sm',
  md: 'min-h-[var(--control-h)] gap-2 px-4 text-[length:var(--fs-ui)]',
  lg: 'min-h-11 gap-2 px-5 text-lg',
} as const;
const BASE =
  'kit-focus inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md font-medium whitespace-nowrap select-none no-underline ' +
  '[--kit-radius:var(--radius-md)] transition-colors duration-[var(--dur-fast)]';

export interface LinkButtonProps extends AppLinkProps {
  variant?: LinkButtonVariant;
  size?: keyof typeof SIZES;
  iconStart?: ReactNode;
  iconEnd?: ReactNode;
}

/** A link with the Button look (same classes as kit Button). */
export function LinkButton({ variant = 'secondary', size = 'md', iconStart, iconEnd, className, children, ...rest }: LinkButtonProps) {
  return (
    <AppLink className={cx(BASE, VARIANTS[variant], SIZES[size], className)} {...rest}>
      {iconStart}
      {children}
      {iconEnd}
    </AppLink>
  );
}

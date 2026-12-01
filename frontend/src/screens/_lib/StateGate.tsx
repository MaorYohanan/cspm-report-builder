import type { ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { Banner, EmptyState, LoadingSpinner, Skeleton, SkeletonText, type EmptyStateProps } from '../../kit/data';
import { Button } from '../../kit/forms';
import type { IconName } from '../../kit/layout';
import { useScreenState } from './useScreenState';

export interface StateGateProps {
  /** Rendered for `default` and `readonly`. */
  children: ReactNode;
  /** Overrides the texts / icon / actions of the generic empty state. Pass `false` to render children even when empty. */
  empty?: Partial<EmptyStateProps> | false;
  /** Fully custom empty content (replaces EmptyState). */
  emptySlot?: ReactNode;
  /** Custom skeleton; defaults to a generic card skeleton with a labelled spinner. */
  skeleton?: ReactNode;
  /** Retry button of the error banner; hidden when omitted. */
  onRetry?: () => void;
  /** Extra condition that makes the screen empty even in `default` state (e.g. a filter with no results). */
  isEmpty?: boolean;
  icon?: IconName;
  className?: string;
}

function GenericSkeleton() {
  const { t } = useI18n();
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-4" data-testid="state-loading">
      <LoadingSpinner label={t('scr.state.loading')} />
      <div className="grid grid-cols-3 gap-4" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="rounded-lg border border-hairline bg-surface p-4">
            <Skeleton className="mb-3 h-4 w-1/3" />
            <SkeletonText lines={3} />
          </div>
        ))}
      </div>
      <div className="rounded-lg border border-hairline bg-surface p-4" aria-hidden="true">
        <Skeleton className="mb-3 h-4 w-1/4" />
        <SkeletonText lines={6} />
      </div>
    </div>
  );
}

/**
 * Generic state handling every screen shares: loading -> skeleton, error -> banner with retry, empty -> EmptyState,
 * readonly/default -> children (a read-only notice is shown above in `readonly`). Screens may pass a tailored
 * `skeleton` / `empty` but must still route through the gate so `?state=` works everywhere.
 */
export function StateGate({ children, empty, emptySlot, skeleton, onRetry, isEmpty = false, icon, className }: StateGateProps) {
  const { t } = useI18n();
  const { state, readonly } = useScreenState();

  if (state === 'loading') return <div className={className}>{skeleton ?? <GenericSkeleton />}</div>;

  if (state === 'error') {
    return (
      <div className={className} data-testid="state-error">
        <Banner tone="danger" title={t('scr.state.errorTitle')} action={onRetry ? <Button size="sm" variant="secondary" onClick={onRetry}>{t('scr.state.retry')}</Button> : undefined}>
          {t('scr.state.errorBody')}
        </Banner>
      </div>
    );
  }

  if ((state === 'empty' || isEmpty) && empty !== false) {
    if (emptySlot !== undefined) return <div className={className}>{emptySlot}</div>;
    const props = (empty ?? {}) as Partial<EmptyStateProps>;
    return (
      <div className={className} data-testid="state-empty">
        <EmptyState icon={icon ?? props.icon ?? 'inbox'} title={props.title ?? t('scr.state.emptyTitle')} hint={props.hint ?? t('scr.state.emptyHint')} actions={props.actions} compact={props.compact} />
      </div>
    );
  }

  return (
    <div className={className}>
      {readonly && state === 'readonly' && (
        <Banner tone="info" className="mb-4">
          {t('scr.state.readonlyBanner')}
        </Banner>
      )}
      {children}
    </div>
  );
}

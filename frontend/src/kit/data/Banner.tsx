import type { ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { Icon, type IconName } from '../layout/Icon';
import { cx } from '../shared/cx';

export type BannerTone = 'info' | 'success' | 'warning' | 'danger';

const TONE: Record<BannerTone, { box: string; icon: string; name: IconName }> = {
  info: { box: 'bg-info-tint border-info-border', icon: 'text-info', name: 'info' },
  success: { box: 'bg-success-tint border-success-border', icon: 'text-success', name: 'check-circle' },
  warning: { box: 'bg-warning-tint border-warning-border', icon: 'text-warning', name: 'alert-triangle' },
  danger: { box: 'bg-danger-tint border-danger-border', icon: 'text-danger', name: 'x-circle' },
};

export interface BannerProps {
  tone?: BannerTone;
  title?: ReactNode;
  action?: ReactNode;
  onDismiss?: () => void;
  /** Accessible name of the dismiss button (defaults to the common "Close" string). */
  dismissLabel?: string;
  className?: string;
  children?: ReactNode;
}

/** Inline message. danger/warning announce assertively (role=alert), info/success politely (role=status). */
export function Banner({ tone = 'info', title, action, onDismiss, dismissLabel, className, children }: BannerProps) {
  const { t } = useI18n();
  const meta = TONE[tone];
  return (
    <div role={tone === 'danger' || tone === 'warning' ? 'alert' : 'status'} className={cx('flex items-start gap-3 rounded-md border px-4 py-3 text-ink', meta.box, className)}>
      <Icon name={meta.name} className={cx('mt-0.5', meta.icon)} />
      <div className="min-w-0 flex-1 text-md">
        {title && <p className="font-semibold text-heading">{title}</p>}
        {children && <div className={title ? 'mt-0.5' : undefined}>{children}</div>}
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label={dismissLabel ?? t('common.close')}
          className="-m-1 grid size-7 shrink-0 place-items-center rounded-sm text-muted hover:bg-hover hover:text-heading"
        >
          <Icon name="x" width={16} height={16} />
        </button>
      )}
    </div>
  );
}

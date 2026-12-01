import * as RToast from '@radix-ui/react-toast';
import { useSyncExternalStore } from 'react';
import { useI18n, type MessageKey } from '../../i18n';
import { IconButton } from '../forms/Button';
import { cx } from '../shared/cx';
import { KitIcon, type KitIconName } from '../forms/icons';
import { useHostSlot } from './hostSlot';
import { removeToast, subscribeToasts, toastSnapshot, type ToastKind } from './toastStore';
import './overlays.css';

/** setTimeout treats anything above 2^31-1 ms as 0, so Infinity (keep until closed) is clamped. */
const MAX_TIMER = 2_000_000_000;

const TONE: Record<ToastKind, { bar: string; icon: string; name: KitIconName; label: MessageKey }> = {
  info: { bar: 'border-s-info', icon: 'text-info', name: 'info', label: 'kit.overlays.toast.info' },
  success: { bar: 'border-s-success', icon: 'text-success', name: 'success', label: 'kit.overlays.toast.success' },
  warning: { bar: 'border-s-warning', icon: 'text-warning', name: 'warning', label: 'kit.overlays.toast.warning' },
  error: { bar: 'border-s-danger', icon: 'text-danger', name: 'error', label: 'kit.overlays.toast.error' },
};

/**
 * Mount once near the app root. Renders the stack from `toast.*()` calls: bottom, inline-end corner, max five,
 * polite live region, timers pause while hovered or focused, swipe down to dismiss.
 */
export function ToastHost() {
  const { t } = useI18n();
  const active = useHostSlot('toasts');
  const items = useSyncExternalStore(subscribeToasts, toastSnapshot, toastSnapshot);
  if (!active) return null;
  return (
    <RToast.Provider swipeDirection="down" label={t('kit.overlays.toast.region')}>
      {items.map((item) => {
        const tone = TONE[item.kind];
        return (
          <RToast.Root
            key={item.id}
            type="background"
            duration={Math.min(item.duration, MAX_TIMER)}
            onOpenChange={(open) => !open && removeToast(item.id)}
            className={cx(
              'kit-toast flex items-start gap-3 rounded-lg border border-s-4 border-hairline bg-raised p-3 text-ink shadow-3 select-none',
              tone.bar,
            )}
          >
            <KitIcon name={tone.name} size={20} className={cx('mt-0.5', tone.icon)} />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <RToast.Title className="text-[length:var(--fs-ui)] font-medium text-heading">
                <span className="sr-only">{t(tone.label)}: </span>
                {item.message}
              </RToast.Title>
              {item.description && <RToast.Description className="text-sm text-muted">{item.description}</RToast.Description>}
              {item.action && (
                <RToast.Action altText={item.action.label} asChild>
                  <button
                    type="button"
                    onClick={item.action.onClick}
                    className="kit-focus mt-1 self-start rounded-sm text-sm font-semibold text-accent underline underline-offset-2 hover:text-accent-hover"
                  >
                    {item.action.label}
                  </button>
                </RToast.Action>
              )}
            </div>
            <RToast.Close asChild>
              <IconButton size="sm" aria-label={t('kit.overlays.toast.close')} className="-me-1 -mt-1">
                <KitIcon name="x" size={16} />
              </IconButton>
            </RToast.Close>
          </RToast.Root>
        );
      })}
      <RToast.Viewport className="fixed start-4 end-4 bottom-4 z-toast m-0 flex list-none flex-col gap-2 p-0 outline-none sm:start-auto sm:w-[420px]" />
    </RToast.Provider>
  );
}

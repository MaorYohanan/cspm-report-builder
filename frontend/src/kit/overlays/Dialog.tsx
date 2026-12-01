import * as RDialog from '@radix-ui/react-dialog';
import type { KeyboardEvent, ReactNode, RefObject } from 'react';
import { useI18n } from '../../i18n';
import { IconButton } from '../forms/Button';
import { cx } from '../shared/cx';
import { KitIcon } from '../forms/icons';
import { useReturnFocus } from './useReturnFocus';
import './overlays.css';

export type DialogSize = 'sm' | 'md' | 'lg';

const SIZES: Record<DialogSize, string> = {
  sm: 'w-[400px]',
  md: 'w-[520px]',
  lg: 'w-[720px]',
};

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  size?: DialogSize;
  /** 'alertdialog' for confirmations that interrupt the user. */
  role?: 'dialog' | 'alertdialog';
  /** Decorative icon before the title (e.g. a warning mark for destructive confirmations). */
  icon?: ReactNode;
  /** Action row. Put the primary action first: the row is start-aligned in both directions. */
  footer?: ReactNode;
  children?: ReactNode;
  /** false = Escape, outside click and the X button do nothing (the caller must close explicitly). Default true. */
  dismissible?: boolean;
  /** Element to focus on open instead of the first tabbable (e.g. the Cancel button of a danger confirm). */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Element to focus after closing (for dialogs opened imperatively, where there is no Trigger). */
  restoreFocusTo?: HTMLElement | null;
  onKeyDown?: (e: KeyboardEvent<HTMLDivElement>) => void;
  className?: string;
}

export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  size = 'md',
  role = 'dialog',
  icon,
  footer,
  children,
  dismissible = true,
  initialFocusRef,
  restoreFocusTo,
  onKeyDown,
  className,
}: DialogProps) {
  const { t } = useI18n();
  const returnFocus = useReturnFocus(open, restoreFocusTo);
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="kit-anim-overlay fixed inset-0 z-overlay bg-scrim" />
        <RDialog.Content
          role={role}
          aria-modal="true"
          {...(description ? {} : { 'aria-describedby': undefined })}
          onKeyDown={onKeyDown}
          onOpenAutoFocus={
            initialFocusRef
              ? (e) => {
                  e.preventDefault();
                  initialFocusRef.current?.focus();
                }
              : undefined
          }
          onCloseAutoFocus={returnFocus}
          onEscapeKeyDown={dismissible ? undefined : (e) => e.preventDefault()}
          onInteractOutside={dismissible ? undefined : (e) => e.preventDefault()}
          className={cx(
            'kit-anim-pop kit-no-ring fixed inset-0 z-modal m-auto flex h-fit max-h-[calc(100dvh_-_48px)] max-w-[calc(100vw_-_32px)] flex-col rounded-xl border border-hairline bg-raised text-ink shadow-3',
            SIZES[size],
            className,
          )}
        >
          <div className="flex items-start gap-3 px-6 pt-5 pb-3">
            {icon}
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <RDialog.Title className="text-xl font-semibold text-heading">{title}</RDialog.Title>
              {description && <RDialog.Description className="text-sm text-muted">{description}</RDialog.Description>}
            </div>
            {dismissible && (
              <RDialog.Close asChild>
                <IconButton size="sm" aria-label={t('kit.overlays.close')} className="-mt-1 -me-2">
                  <KitIcon name="x" size={18} />
                </IconButton>
              </RDialog.Close>
            )}
          </div>
          {children && <div className="min-h-0 flex-1 overflow-y-auto px-6 py-2 text-[length:var(--fs-ui)]">{children}</div>}
          {footer && <div className="flex flex-wrap items-center justify-start gap-2 px-6 pt-4 pb-5">{footer}</div>}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

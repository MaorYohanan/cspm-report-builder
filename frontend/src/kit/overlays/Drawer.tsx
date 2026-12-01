import * as RDialog from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { IconButton } from '../forms/Button';
import { cx } from '../shared/cx';
import { KitIcon } from '../forms/icons';
import { useReturnFocus } from './useReturnFocus';
import './overlays.css';

export type DrawerSize = 'md' | 'lg';

const WIDTHS: Record<DrawerSize, string> = {
  md: 'w-[min(100vw,560px)]',
  lg: 'w-[min(100vw,640px)]',
};

export interface DrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  /** Sticky header content next to the title (badges, ID pill). */
  headerExtra?: ReactNode;
  /** Sticky footer (actions, shortcut hints). Put the primary action first. */
  footer?: ReactNode;
  /** 560px or 640px wide (never wider than the viewport). */
  size?: DrawerSize;
  /** Which edge it slides from. Default 'start' (the right edge in RTL). */
  side?: 'start' | 'end';
  /** false = Escape and outside click do nothing; the caller decides (e.g. after an unsaved-changes confirm). */
  dismissible?: boolean;
  children: ReactNode;
  className?: string;
}

/**
 * Slide-over panel for Add/Edit flows: modal (focus trap, Escape, aria-modal, focus returns to the opener), sticky
 * header and footer, scrolling body. To guard unsaved changes, keep it controlled and refuse `onOpenChange(false)`.
 */
export function Drawer({ open, onOpenChange, title, description, headerExtra, footer, size = 'md', side = 'start', dismissible = true, children, className }: DrawerProps) {
  const { t } = useI18n();
  const returnFocus = useReturnFocus(open);
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="kit-anim-overlay fixed inset-0 z-overlay bg-scrim" />
        <RDialog.Content
          data-side={side}
          aria-modal="true"
          onCloseAutoFocus={returnFocus}
          {...(description ? {} : { 'aria-describedby': undefined })}
          onEscapeKeyDown={dismissible ? undefined : (e) => e.preventDefault()}
          onInteractOutside={dismissible ? undefined : (e) => e.preventDefault()}
          className={cx(
            'kit-drawer kit-no-ring fixed inset-y-0 z-modal flex max-w-full flex-col border-hairline bg-surface text-ink shadow-3',
            side === 'start' ? 'start-0 border-e' : 'end-0 border-s',
            WIDTHS[size],
            className,
          )}
        >
          <header className="flex shrink-0 items-start gap-3 border-b border-hairline bg-surface px-6 py-4">
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <RDialog.Title className="text-xl font-semibold text-heading">{title}</RDialog.Title>
                {headerExtra}
              </div>
              {description && <RDialog.Description className="text-sm text-muted">{description}</RDialog.Description>}
            </div>
            <RDialog.Close asChild>
              <IconButton size="sm" aria-label={t('kit.overlays.close')} className="-me-2">
                <KitIcon name="x" size={18} />
              </IconButton>
            </RDialog.Close>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
          {footer && <footer className="flex shrink-0 flex-wrap items-center gap-3 border-t border-hairline bg-surface px-6 py-4">{footer}</footer>}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

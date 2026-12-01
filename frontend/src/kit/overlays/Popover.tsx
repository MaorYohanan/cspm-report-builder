import * as RPopover from '@radix-ui/react-popover';
import type { ReactElement, ReactNode } from 'react';
import { useI18n } from '../../i18n';
import { IconButton } from '../forms/Button';
import { cx } from '../shared/cx';
import { KitIcon } from '../forms/icons';
import { POPUP } from '../forms/styles';
import './overlays.css';

export interface PopoverProps {
  /** A single focusable element that toggles the popover. */
  trigger: ReactElement;
  /** Accessible name of the popover (it is a dialog). */
  label: string;
  /** Optional visible heading. */
  title?: ReactNode;
  children: ReactNode;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  side?: 'top' | 'bottom';
  align?: 'start' | 'center' | 'end';
  /** Show an X button in the corner. */
  showClose?: boolean;
  className?: string;
}

/** Non-modal anchored panel (e.g. the "More filters" popover). Escape or outside click closes; focus returns to the trigger. */
export function Popover({ trigger, label, title, children, open, onOpenChange, side = 'bottom', align = 'start', showClose, className }: PopoverProps) {
  const { t } = useI18n();
  return (
    <RPopover.Root open={open} onOpenChange={onOpenChange}>
      <RPopover.Trigger asChild>{trigger}</RPopover.Trigger>
      <RPopover.Portal>
        <RPopover.Content
          aria-label={label}
          side={side}
          align={align}
          sideOffset={6}
          collisionPadding={8}
          className={cx(POPUP, 'kit-anim-pop kit-no-ring z-dropdown max-w-[min(92vw,420px)] min-w-64 p-4', className)}
        >
          {(title || showClose) && (
            <div className="mb-3 flex items-center justify-between gap-3">
              {title && <h3 className="text-md font-semibold text-heading">{title}</h3>}
              {showClose && (
                <RPopover.Close asChild>
                  <IconButton size="sm" aria-label={t('kit.overlays.close')} className="ms-auto -me-1.5">
                    <KitIcon name="x" size={16} />
                  </IconButton>
                </RPopover.Close>
              )}
            </div>
          )}
          {children}
        </RPopover.Content>
      </RPopover.Portal>
    </RPopover.Root>
  );
}

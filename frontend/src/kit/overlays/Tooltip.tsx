import * as RTooltip from '@radix-ui/react-tooltip';
import type { ReactElement, ReactNode } from 'react';
import './overlays.css';

/** Mount once near the app root (shared open delay: moving between tooltips is instant after the first). */
export function TooltipProvider({ children, delayDuration = 400, skipDelayDuration = 300 }: { children: ReactNode; delayDuration?: number; skipDelayDuration?: number }) {
  return (
    <RTooltip.Provider delayDuration={delayDuration} skipDelayDuration={skipDelayDuration}>
      {children}
    </RTooltip.Provider>
  );
}

export interface TooltipProps {
  /** Short plain text. Tooltips never hold interactive content and never carry information found nowhere else. */
  content: ReactNode;
  /** The element that triggers it; must accept a ref (button, link, input...). */
  children: ReactElement;
  side?: 'top' | 'bottom';
  /** Overrides the provider delay (ms). */
  delay?: number;
  disabled?: boolean;
}

/** Shows on hover (after the delay) and on keyboard focus; Escape dismisses; the trigger gets aria-describedby. */
export function Tooltip({ content, children, side = 'top', delay, disabled }: TooltipProps) {
  if (disabled || content === null || content === undefined || content === '') return children;
  return (
    <RTooltip.Root delayDuration={delay}>
      <RTooltip.Trigger asChild>{children}</RTooltip.Trigger>
      <RTooltip.Portal>
        <RTooltip.Content
          side={side}
          sideOffset={6}
          collisionPadding={8}
          className="kit-anim-pop z-toast max-w-72 rounded-md bg-ink px-2.5 py-1.5 text-xs font-medium text-base shadow-2"
        >
          {content}
        </RTooltip.Content>
      </RTooltip.Portal>
    </RTooltip.Root>
  );
}

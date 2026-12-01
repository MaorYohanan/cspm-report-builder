import { useLayoutEffect, useRef } from 'react';

/**
 * Controlled overlays are usually opened by a plain button, not a Radix Trigger, so Radix has nothing to return focus to.
 * This remembers the element focused when `open` turned true (layout effect: runs before Radix moves focus into the
 * overlay) and returns an onCloseAutoFocus handler that puts focus back there.
 */
export function useReturnFocus(open: boolean, explicit?: HTMLElement | null): (e: Event) => void {
  const opener = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const a = document.activeElement;
    opener.current = a instanceof HTMLElement && a !== document.body ? a : null;
  }, [open]);
  return (e) => {
    const target = explicit ?? opener.current;
    if (target?.isConnected) {
      e.preventDefault();
      target.focus();
    }
  };
}

import { useEffect, useRef } from 'react';

/**
 * Calls `tick` every `ms` while `active` is true (progress simulations). The callback is kept in a ref so the interval
 * is not restarted on every render; it is cleared on unmount and when `active` turns false.
 */
export function useTicker(active: boolean, ms: number, tick: () => void): void {
  const ref = useRef(tick);
  useEffect(() => {
    ref.current = tick;
  });
  useEffect(() => {
    if (!active) return undefined;
    const id = window.setInterval(() => ref.current(), ms);
    return () => window.clearInterval(id);
  }, [active, ms]);
}

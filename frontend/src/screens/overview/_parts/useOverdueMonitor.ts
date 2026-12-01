import { useEffect, useRef } from 'react';
import { useI18n } from '../../../i18n';
import { toast } from '../../../kit/overlays';

/** Legacy BL-27: the pipeline is polled every 10 minutes. */
export const OVERDUE_POLL_MS = 10 * 60 * 1000;

/**
 * BL-27 overdue monitoring. The count at mount is the baseline; every 10 minutes the current count is compared with the last
 * known one and a warning toast appears ONLY when it went up (a product just became overdue); the baseline always follows the
 * current count, so a decrease or an unchanged count is silent. (The mock reads the products store instead of /api/pipeline.)
 */
export function useOverdueMonitor(overdueCount: number, enabled: boolean): void {
  const { tp } = useI18n();
  const current = useRef(overdueCount);
  const known = useRef(overdueCount);
  const plural = useRef(tp);
  // Keep the latest values for the interval callback (refs are written in an effect, never during render).
  useEffect(() => {
    current.current = overdueCount;
    plural.current = tp;
  });
  useEffect(() => {
    if (!enabled) return undefined;
    const id = window.setInterval(() => {
      const now = current.current;
      if (now > known.current) toast.warning(plural.current('scr.pipeline.monitor.toast', now - known.current));
      known.current = now;
    }, OVERDUE_POLL_MS);
    return () => window.clearInterval(id);
  }, [enabled]);
}

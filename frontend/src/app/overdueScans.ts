import { useEffect, useMemo } from 'react';
import { useDataMode } from '../api/dataMode';
import { todayInAppZone } from '../api/adapters';
import { usePipeline } from '../data';
import { useI18n } from '../i18n';
import { toast } from '../kit/overlays';
import { countByScanStatus, type NotificationItem } from '../mocks';
import { overdueNotificationsFrom } from '../mocks/shell';
import type { PipelineViewRow } from '../screens/overview/_parts/pipelineRows';
import { useHrefFor } from './hrefFor';

/**
 * The ONE source of "overdue scans" for the shell (bell, sidebar badge): the pipeline domain hook (`src/data/pipeline.ts`).
 * Mock mode derives it from the products store, live mode from GET /api/pipeline (polled every 10 minutes). A product is overdue
 * when its due date has passed, computed from its last PUBLISHED version (a scan only makes a draft and never changes it;
 * a publish does).
 */
export function useOverdueRows(): PipelineViewRow[] {
  return usePipeline().data ?? EMPTY;
}
const EMPTY: PipelineViewRow[] = [];

/** The number on the sidebar badge (hidden at 0) and the bell. */
export function useOverdueCount(): number {
  const rows = useOverdueRows();
  return useMemo(() => countByScanStatus(rows).overdue, [rows]);
}

/**
 * One bell item per overdue scan, most overdue first. Live: the item is dated at the day the scan fell due (the only instant the API
 * has), so "n days ago" is real; the mock keeps its fixed sample time.
 */
export function useOverdueNotifications(): NotificationItem[] {
  const rows = useOverdueRows();
  const live = useDataMode() === 'live';
  const hrefFor = useHrefFor();
  return useMemo(() => {
    if (!live) return overdueNotificationsFrom(rows);
    const dueOf = new Map(rows.map((r) => [r.productId, r.nextDue]));
    return overdueNotificationsFrom(rows, { today: todayInAppZone(), hrefOf: (productId) => hrefFor('product-scans', { productId }) }).map((n) => {
      const due = dueOf.get(n.id.replace('n-overdue-', ''));
      return due ? { ...n, at: `${due}T00:00:00Z` } : n;
    });
  }, [rows, live, hrefFor]);
}

/** Overdue count the monitor last saw. Module level on purpose: the shell remounts per page, the baseline must survive navigation. */
let knownOverdue: number | null = null;
/** Forget the baseline (tests, sign-out). */
export const resetOverdueBaseline = (): void => {
  knownOverdue = null;
};

/**
 * BL-27 in LIVE mode: `usePipeline` refetches GET /api/pipeline every 10 minutes (and on window focus / after a publish), and this
 * toasts ONLY when the overdue count went UP since the last answer seen (the first answer is the baseline; a decrease or an unchanged
 * count is silent). The badge and the bell need no extra code: they read the same query. Mounted once in the shell (NotificationsMenu).
 * The mock mode keeps the Overview's interval monitor (`useOverdueMonitor`).
 */
export function useLiveOverdueToast(): void {
  const live = useDataMode() === 'live';
  const { tp } = useI18n();
  const { status, data } = usePipeline();
  const count = live && status === 'ready' && data ? countByScanStatus(data).overdue : null;
  useEffect(() => {
    if (count === null) return;
    if (knownOverdue !== null && count > knownOverdue) toast.warning(tp('scr.pipeline.monitor.toast', count - knownOverdue));
    knownOverdue = count;
  }, [count, tp]);
}

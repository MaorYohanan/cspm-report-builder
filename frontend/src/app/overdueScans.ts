import { useMemo } from 'react';
import { useDataMode } from '../api/dataMode';
import { todayInAppZone } from '../api/adapters';
import { usePipeline } from '../data';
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

/** One bell item per overdue scan, most overdue first. */
export function useOverdueNotifications(): NotificationItem[] {
  const rows = useOverdueRows();
  const live = useDataMode() === 'live';
  const hrefFor = useHrefFor();
  return useMemo(
    () => overdueNotificationsFrom(rows, live ? { today: todayInAppZone(), hrefOf: (productId) => hrefFor('product-scans', { productId }) } : {}),
    [rows, live, hrefFor],
  );
}

import { useMemo } from 'react';
import { countByScanStatus, type NotificationItem } from '../mocks';
import { overdueNotificationsFrom } from '../mocks/shell';
import { pipelineRowsFrom, type PipelineViewRow } from '../screens/overview/_parts/pipelineRows';
import { useProductsStore } from '../screens/products/_parts/store';

/**
 * The ONE source of "overdue scans" for the shell (bell, sidebar badge): the products store, through the same `pipelineRowsFrom`
 * the Overview uses. A product is overdue when its due date has passed, computed from its last PUBLISHED version (a scan only
 * makes a draft and never changes it; a publish does). Static fixtures are never read, so a publish on the Versions tab moves the
 * badge, the bell and the Overview together.
 */
export function useOverdueRows(): PipelineViewRow[] {
  const products = useProductsStore((s) => s.products);
  const versions = useProductsStore((s) => s.versions);
  return useMemo(() => pipelineRowsFrom(products, versions), [products, versions]);
}

/** The number on the sidebar badge (hidden at 0) and the bell. */
export function useOverdueCount(): number {
  const rows = useOverdueRows();
  return useMemo(() => countByScanStatus(rows).overdue, [rows]);
}

/** One bell item per overdue scan, most overdue first. */
export function useOverdueNotifications(): NotificationItem[] {
  const rows = useOverdueRows();
  return useMemo(() => overdueNotificationsFrom(rows), [rows]);
}

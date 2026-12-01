import type { PipelineRow, ScanStatus } from '../../../mocks';

export type ScanFilter = 'all' | ScanStatus;
export const SCAN_FILTERS: readonly ScanFilter[] = ['all', 'overdue', 'dueThisMonth', 'ok', 'noScans'];
const URGENCY: Record<ScanStatus, number> = { overdue: 0, dueThisMonth: 1, noScans: 2, ok: 3 };

/** Overdue first (most days late first), then due soon, no scans, ok. */
export function sortByUrgency(rows: readonly PipelineRow[]): PipelineRow[] {
  return [...rows].sort((a, b) => URGENCY[a.status] - URGENCY[b.status] || (b.daysOverdue ?? -9999) - (a.daysOverdue ?? -9999) || a.name.localeCompare(b.name));
}

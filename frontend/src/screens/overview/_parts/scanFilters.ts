import type { ScanStatus } from '../../../mocks';
import type { PipelineViewRow } from './pipelineRows';

export type ScanFilter = 'all' | ScanStatus;
export const SCAN_FILTERS: readonly ScanFilter[] = ['all', 'overdue', 'dueThisMonth', 'ok', 'noScans'];

/** The server's order (`_STATUS_ORDER` in pipeline.py): overdue, due this month, upcoming (ok), never scanned. */
const URGENCY: Record<ScanStatus, number> = { overdue: 0, dueThisMonth: 1, ok: 2, noScans: 3 };

/** Status first (the server order), then by name, exactly like `GET /api/pipeline`. */
export function sortByUrgency(rows: readonly PipelineViewRow[]): PipelineViewRow[] {
  return [...rows].sort((a, b) => URGENCY[a.status] - URGENCY[b.status] || a.name.localeCompare(b.name));
}

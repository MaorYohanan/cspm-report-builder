import type { MessageKey, Params } from '../../../i18n';
import type { WizRowView } from '../../../lib/wiz/types';

const KNOWN_STATUSES: readonly string[] = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'REJECTED'];
export const KNOWN_RESULTS: readonly string[] = ['PASS', 'FAIL', 'ERROR', 'NOT_ASSESSED'];

/** The Wiz status of a row (CSPM: its result). A raw node can carry a value the catalogue has no word for (or none: network exposures): shown as it is, or as a dash. */
export function statusText(t: (key: MessageKey, params?: Params) => string, row: Pick<WizRowView, 'status' | 'result'>): string {
  if (row.result) return KNOWN_RESULTS.includes(row.result) ? t(`scr.report-wiz-import.result.${row.result}` as MessageKey) : row.result;
  if (KNOWN_STATUSES.includes(row.status)) return t(`scr.report-wiz-import.status.${row.status}` as MessageKey);
  return row.status || '—';
}

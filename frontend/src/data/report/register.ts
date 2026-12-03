import { buildSnapshot } from '../../lib/report/snapshot';
import { setWorkingReportSource } from '../versions';
import { liveReportDoc } from './instances';
import { hasWorkingContent, type ReportDocStore, type ReportDocValues } from './store';

/**
 * Registers the LIVE report document as the working-report source of the Versions tab (`data/versions.ts`
 * `setWorkingReportSource`). Called once at app start (`main.tsx`), never at import time, so tests that expect "no working
 * report" keep working. An EMPTY report yields `null`: a live save then refuses with `NoWorkingReportError` instead of writing an
 * empty version to the database. Returns the unregister function.
 */
export function registerWorkingReportSource(store: ReportDocStore = liveReportDoc, riskLabelOf?: (s: ReportDocValues) => string | undefined): () => void {
  setWorkingReportSource(() => {
    store.getState().hydrate();
    const s = store.getState();
    if (!hasWorkingContent(s)) return null;
    const riskLabel = riskLabelOf?.(s);
    return buildSnapshot(s, 'version', riskLabel !== undefined ? { riskLabel } : {}) as unknown as Record<string, unknown>;
  });
  return () => setWorkingReportSource(null);
}

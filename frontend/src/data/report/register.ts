import { create, useStore } from 'zustand';
import { useDataMode } from '../../api/dataMode';
import { buildSnapshot } from '../../lib/report/snapshot';
import { setWorkingReportSource, useHasWorkingReport } from '../versions';
import { liveReportDoc } from './instances';
import { hasWorkingContent, type ReportDocStore, type ReportDocValues } from './store';

/**
 * Registers the LIVE report document as the working-report source of the Versions tab (`data/versions.ts`
 * `setWorkingReportSource`). Called once at app start (`main.tsx`), never at import time, so tests that expect "no working
 * report" keep working. An EMPTY report yields `null`: a live save then refuses with `NoWorkingReportError` instead of writing an
 * empty version to the database. Returns the unregister function.
 *
 * What a version contains is decided by `buildSnapshot(doc, 'version')` only: no notes, no form draft, no `uid`, no unknown
 * top-level keys; the `_` fields stay (`_ruleKey`, `_sourceSubscription(s)` ... : the next import's memory carry-forward needs them).
 */
const useDocSource = create<{ docBacked: boolean }>(() => ({ docBacked: false }));

export function registerWorkingReportSource(store: ReportDocStore = liveReportDoc, riskLabelOf?: (s: ReportDocValues) => string | undefined): () => void {
  setWorkingReportSource(() => {
    store.getState().hydrate();
    const s = store.getState();
    if (!hasWorkingContent(s)) return null;
    const riskLabel = riskLabelOf?.(s);
    return buildSnapshot(s, 'version', riskLabel !== undefined ? { riskLabel } : {}) as unknown as Record<string, unknown>;
  });
  useDocSource.setState({ docBacked: true });
  return () => {
    setWorkingReportSource(null);
    useDocSource.setState({ docBacked: false });
  };
}

/**
 * Is there a report to save right now? Live mode with the document registered as the source: the document must hold findings (the
 * save card then says "nothing to save yet" instead of failing after the click). Any other source (a test stub, a future one) is
 * trusted as registered.
 */
export function useWorkingReportAvailable(store: ReportDocStore = liveReportDoc): boolean {
  const registered = useHasWorkingReport();
  const docBacked = useDocSource((s) => s.docBacked);
  const mode = useDataMode();
  const live = mode === 'live' && docBacked;
  if (live) store.getState().hydrate();
  const hasFindings = useStore(store, (s) => s.findings.length > 0);
  return registered && (!live || hasFindings);
}

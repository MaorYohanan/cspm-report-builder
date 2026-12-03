import { useEffect, useMemo } from 'react';
import { useDataMode } from '../../api/dataMode';
import { liveReportDoc } from '../../data/report/instances';
import { riskLabelOf } from '../../lib/report/risk';
import { riskScore, riskTier } from '../../mocks';
import { useReportFindings } from './reportStore';
import { useLiveDoc } from './useReportFacts';
import { useScreenState } from './useScreenState';

/** The Hebrew label (`meta.reportRisk` text) of the tier the working report's score has right now (decision D3). */
export function useRiskLabel(): string {
  const findings = useReportFindings();
  return useMemo(() => riskLabelOf(riskTier(riskScore(findings))), [findings]);
}

/** Pure: does the stored label need to follow the score? */
export const riskLabelIsStale = (riskAuto: boolean, stored: string, computed: string): boolean => riskAuto && stored !== computed;

/**
 * While the user chose "automatic" (`ctx.riskAuto`), `meta.reportRisk` follows the score, so the autosave (which the legacy app
 * reads) and every snapshot carry the label that is true now. Mounted once by the report layout; live mode only, editors only
 * (a viewer's browser does not write the report).
 */
export function useRiskAutoSync(): void {
  const live = useDataMode() === 'live';
  const { canWrite } = useScreenState();
  const label = useRiskLabel();
  const riskAuto = useLiveDoc((s) => s.ctx.riskAuto);
  const stored = useLiveDoc((s) => s.meta.reportRisk);
  useEffect(() => {
    if (live && canWrite && riskLabelIsStale(riskAuto, stored, label)) liveReportDoc.getState().setMeta({ reportRisk: label });
  }, [live, canWrite, riskAuto, stored, label]);
}

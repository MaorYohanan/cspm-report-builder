import { useMemo } from 'react';
import { useDataMode } from '../../../api/dataMode';
import { useVersions } from '../../../data/versions';
import { REPORT, versionsOf } from '../../../mocks';
import { useReportFacts } from '../../_lib/useReportFacts';
import type { BaselineRow } from './reviewModel';

/**
 * The stored versions of the report's product, for the baseline picker. MOCK: the fixture product's versions. LIVE: the versions
 * of the report target (`ctx.productId`) from the API; no product, or none stored, is an empty list (the card then says so).
 */
export function useBaselineRows(): BaselineRow[] {
  const mode = useDataMode();
  const facts = useReportFacts();
  const live = useVersions(mode === 'live' && facts.productId ? facts.productId : null).data;
  return useMemo<BaselineRow[]>(() => {
    if (mode === 'live') return (live ?? []).map((v) => ({ version: v.version, status: v.status, risk: v.risk }));
    return versionsOf(REPORT.productId).map((v) => ({ version: v.version, status: v.status, risk: v.risk, date: v.date }));
  }, [mode, live]);
}

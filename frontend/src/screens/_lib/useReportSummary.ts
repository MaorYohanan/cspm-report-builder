import { useMemo } from 'react';
import { REPORT, countBySeverity, riskScore, riskTier, type Severity, type Tier } from '../../mocks';
import { PREVIOUS_PUBLISHED } from '../../mocks/ext-report-flow';
import { useReportFindings, useReportStore } from './reportStore';
import { useScreenState } from './useScreenState';

export interface ReportSummary {
  total: number;
  /** Findings that count towards the score (state normal). */
  scoring: number;
  /** Findings out of the count (excluded, acknowledged, temporary). */
  dismissed: number;
  score: number;
  tier: Tier;
  severity: Record<Severity, number>;
  /** Score minus the newest published version's score; null when the product has no published version. */
  delta: number | null;
  previousVersion: string | null;
  client: string;
  version: string;
  status: 'draft' | 'published';
}

/** The numbers of the report card, derived from the report store with the shared selectors of `src/mocks`. */
export function useReportSummary(): ReportSummary {
  const { isEmpty } = useScreenState();
  const findings = useReportFindings(isEmpty);
  const client = useReportStore((s) => s.client);
  const version = useReportStore((s) => s.version);
  return useMemo(() => {
    const score = riskScore(findings);
    const scoring = findings.filter((f) => f.state === 'normal').length;
    return {
      total: findings.length,
      scoring,
      dismissed: findings.length - scoring,
      score,
      tier: riskTier(score),
      severity: countBySeverity(findings, 'scoring'),
      delta: PREVIOUS_PUBLISHED && findings.length > 0 ? score - PREVIOUS_PUBLISHED.risk : null,
      previousVersion: PREVIOUS_PUBLISHED?.version ?? null,
      client: client.trim() ? client : REPORT.client,
      version: version.trim() ? version : REPORT.version,
      status: REPORT.status,
    };
  }, [findings, client, version]);
}

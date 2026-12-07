import { useMemo } from 'react';
import { useStore } from 'zustand';
import { useDataMode } from '../../api/dataMode';
import { liveReportDoc } from '../../data/report/instances';
import { useVersions } from '../../data/versions';
import { parseVersionKey, versionText } from '../../lib/versioning';
import { REPORT, countBySeverity, riskScore, riskTier, type Severity, type Tier } from '../../mocks';
import { PREVIOUS_PUBLISHED } from '../../mocks/ext-report-flow';
import { useReportFindings, useReportStore } from './reportStore';
import { useReportFacts } from './useReportFacts';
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
  /** Live: the product the report targets (empty = none chosen) and whether a client name was typed. */
  productId: string;
  client: string;
  version: string;
  status: 'draft' | 'published';
}

/**
 * The numbers of the report card, derived from the report (mock: the mock flow store and the fixtures; live: the working-report
 * document, and the newest published version of the target product for the delta) with the shared selectors of `src/mocks`.
 */
export function useReportSummary(): ReportSummary {
  const mode = useDataMode();
  const { isEmpty } = useScreenState();
  const findings = useReportFindings(isEmpty);
  const facts = useReportFacts();
  const mockClient = useReportStore((st) => st.client);
  const mockVersion = useReportStore((st) => st.version);
  const versions = useVersions(mode === 'live' && facts.productId ? facts.productId : null);
  // The delta compares with the newest published version of the environment the report was loaded from (versions are numbered per environment); a
  // report that was not loaded from a version compares with the newest published one of any environment.
  const loadedEnv = useStore(liveReportDoc, (s) => (s.ctx.loaded ? parseVersionKey(s.ctx.loaded.version).environment : null));
  const published = useMemo(() => {
    const rows = versions.data ?? [];
    for (let i = rows.length - 1; i >= 0; i -= 1) if (rows[i]?.status === 'published' && (loadedEnv === null || rows[i]?.environment === loadedEnv)) return rows[i];
    return undefined;
  }, [versions.data, loadedEnv]);
  return useMemo(() => {
    const score = riskScore(findings);
    const scoring = findings.filter((f) => f.state === 'normal').length;
    const live = mode === 'live';
    const previous = live ? (published ? { risk: published.risk, version: published.version } : null) : PREVIOUS_PUBLISHED;
    return {
      total: findings.length,
      scoring,
      dismissed: findings.length - scoring,
      score,
      tier: riskTier(score),
      severity: countBySeverity(findings, 'scoring'),
      delta: previous && findings.length > 0 ? score - previous.risk : null,
      previousVersion: previous ? versionText(previous.version) : null,
      productId: facts.productId,
      client: live ? facts.client : mockClient.trim() ? mockClient : REPORT.client,
      version: live ? facts.version : mockVersion.trim() ? mockVersion : REPORT.version,
      status: facts.status,
    };
  }, [mode, findings, facts, published, mockClient, mockVersion]);
}

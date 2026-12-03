import { useMemo } from 'react';
import { pickByMode, useDataMode } from '../../api/dataMode';
import { useHrefFor } from '../../app/hrefFor';
import { readinessInputs } from '../../data/report/hooks';
import { REPORT } from '../../mocks';
import { CRITICAL_WITHOUT_OWNER, STALE_MEMORY_COUNT, TEMP_REVIEWED } from '../../mocks/ext-report-flow';
import type { ReportStepId } from '../_layouts/reportSteps';
import { computeReadiness, type Readiness, type ReadinessInput } from './readiness';
import { useReportFindings, useReportStore } from './reportStore';
import { useLiveDoc } from './useReportFacts';
import { useScreenState } from './useScreenState';

/**
 * The readiness of the report right now, through the pure `computeReadiness`. MOCK: the mock flow store + the fixture facts.
 * LIVE: the working-report document (`readinessInputs`) plus its sidecar: the Review flags (summary approved, baseline chosen,
 * temporary exceptions checked), the stale-memory entries of the last import and the duplicate pairs of the last check
 * (`null` = never checked: the list says "not checked", it never claims "none").
 * `?state=empty` is the "no findings" state of every report step in mock mode.
 * `current` marks the step of the page being shown (undefined on Overview: nothing is current).
 */
export function useReportReadiness(current?: ReportStepId): Readiness {
  const mode = useDataMode();
  const { isEmpty } = useScreenState();
  const hrefFor = useHrefFor();
  const findings = useReportFindings(isEmpty);
  const detailsMissing = useReportStore((s) => s.detailsMissing);
  const unmatched = useReportStore((s) => s.unmatched);
  const duplicates = useReportStore((s) => s.duplicates);
  const summaryText = useReportStore((s) => s.summaryText);
  const summaryApproved = useReportStore((s) => s.summaryApproved);
  const topics = useReportStore((s) => s.topics);
  const baselineChosen = useReportStore((s) => s.baselineChosen);
  const liveMeta = useLiveDoc((s) => s.meta);
  const liveFindings = useLiveDoc((s) => s.findings);
  const ctx = useLiveDoc((s) => s.ctx);
  const doc = useMemo(() => readinessInputs({ meta: liveMeta, findings: liveFindings }), [liveMeta, liveFindings]);

  const mock = useMemo<ReadinessInput>(
    () => ({
      findings,
      detailsMissing,
      unmatched: isEmpty ? 0 : unmatched,
      duplicates: isEmpty ? 0 : duplicates,
      summaryPresent: (summaryText ?? REPORT.execSummary).trim() !== '',
      summaryApproved,
      topicsCount: (topics ?? REPORT.keyTopics).length,
      baselineChosen,
      criticalWithoutOwner: CRITICAL_WITHOUT_OWNER,
      staleMemory: STALE_MEMORY_COUNT,
      tempReviewed: TEMP_REVIEWED,
    }),
    [findings, detailsMissing, unmatched, duplicates, summaryText, summaryApproved, topics, baselineChosen, isEmpty],
  );
  const live = useMemo<ReadinessInput>(
    () => ({
      findings,
      detailsMissing: doc.detailsMissing,
      unmatched: doc.unmatched,
      duplicates: ctx.duplicatePairs ?? 0,
      duplicatesChecked: ctx.duplicatePairs !== null,
      summaryPresent: doc.summaryPresent,
      summaryApproved: ctx.summaryApproved,
      topicsCount: doc.topicsCount,
      baselineChosen: ctx.baselineChosen,
      criticalWithoutOwner: doc.criticalWithoutOwner,
      staleMemory: ctx.unmatchedMemory?.entries.length ?? 0,
      // Nothing to check when no exception is temporary; otherwise the user confirms it in Review.
      tempReviewed: ctx.tempReviewed || !findings.some((f) => f.state === 'temporary'),
    }),
    [findings, doc, ctx],
  );
  const input = pickByMode(mode, mock, live);
  return useMemo(() => computeReadiness(input, current, hrefFor), [input, current, hrefFor]);
}

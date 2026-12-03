import { useMemo } from 'react';
import { useHrefFor } from '../../app/hrefFor';
import { REPORT } from '../../mocks';
import { CRITICAL_WITHOUT_OWNER, STALE_MEMORY_COUNT, TEMP_REVIEWED } from '../../mocks/ext-report-flow';
import type { ReportStepId } from '../_layouts/reportSteps';
import { computeReadiness, type Readiness } from './readiness';
import { useReportFindings, useReportStore } from './reportStore';
import { useScreenState } from './useScreenState';

/**
 * The readiness of the report right now: the report store + the fixture facts, through the pure `computeReadiness`.
 * `?state=empty` is the "no findings" state of every report step, so it reads as an empty report here too.
 * `current` marks the step of the page being shown (undefined on Overview: nothing is current).
 */
export function useReportReadiness(current?: ReportStepId): Readiness {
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
  return useMemo(
    () =>
      computeReadiness(
        {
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
        },
        current,
        hrefFor,
      ),
    [findings, detailsMissing, unmatched, duplicates, summaryText, summaryApproved, topics, baselineChosen, isEmpty, current, hrefFor],
  );
}

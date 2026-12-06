import { useEffect, useState, type ReactNode } from 'react';
import { useSearchParams } from 'react-router';
import { useI18n } from '../../i18n';
import { Skeleton } from '../../kit/data';
import { Checkbox } from '../../kit/forms';
import { ReportLayout } from '../_layouts';
import { REVIEW_ANCHORS, StateGate, useReportFindings, useReportStore, useScreenState } from '../_lib';
import { useReportActions, useReportDoc } from '../../data/report/hooks';
import { useReportFacts } from '../_lib/useReportFacts';
import { useBaselineRows } from './_parts/useBaselineRows';
import { BaselineCard } from './_parts/ReviewBaseline';
import { GoldenCard } from './_parts/ReviewGolden';
import { OptionsCard } from './_parts/ReviewOptions';
import { RiskCard } from './_parts/ReviewRisk';
import { SummaryCard } from './_parts/ReviewSummary';
import { TopicsCard } from './_parts/ReviewTopics';
import { ReviewOutline } from './_parts/ReviewRail';
import { baselineVersions } from './_parts/reviewModel';
import { usePrintRows } from './_parts/reviewShared';

function ReviewSkeleton() {
  const { t } = useI18n();
  return (
    <div role="status" aria-busy="true" data-testid="state-loading" className="flex flex-col gap-6">
      <span className="sr-only">{t('scr.state.loading')}</span>
      {[0, 1, 2].map((i) => (
        <div key={i} aria-hidden="true" className="flex flex-col gap-3 rounded-lg border border-hairline bg-surface p-5">
          <Skeleton className="h-5 w-48" />
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-full" />
          <Skeleton className="h-3 w-3/4" />
        </div>
      ))}
    </div>
  );
}

/** A card the readiness list can jump to: scrolls into view and takes focus. */
function Anchor({ id, children }: { id: string; children: ReactNode }) {
  return (
    <div id={id} tabIndex={-1} className="kit-focus scroll-mt-6 rounded-lg [--kit-radius:var(--radius-lg)]">
      {children}
    </div>
  );
}

/**
 * Step 3: everything to settle before publishing. The editors (executive summary, key topics, Golden 5, options,
 * baseline and regression, the "why is it 55" breakdown) fill the content column; the checklist now lives in the report
 * card beside them (one readiness list for the whole report), which also shows the chapters of the PDF.
 */
export function Review() {
  const { t } = useI18n();
  const [search] = useSearchParams();
  const { canWrite, isEmpty } = useScreenState();
  const findings = useReportFindings(isEmpty);
  const printRows = usePrintRows(isEmpty);
  const live = useReportFacts().live;
  const rows = useBaselineRows();
  const actions = useReportActions();
  // The Review flags live in the flow store (mock) or in the working report's sidecar (live): summary approved, baseline chosen.
  const mockApproved = useReportStore((s) => s.summaryApproved);
  const setMockApproved = useReportStore((s) => s.setSummaryApproved);
  const setMockBaselineChosen = useReportStore((s) => s.setBaselineChosen);
  const docApproved = useReportDoc((s) => s.ctx.summaryApproved);
  const docBaselineChosen = useReportDoc((s) => s.ctx.baselineChosen);
  const docTempReviewed = useReportDoc((s) => s.ctx.tempReviewed);
  const hasTemporary = findings.some((f) => f.state === 'temporary');
  const approved = live ? docApproved : mockApproved;
  const setApproved = (v: boolean) => (live ? actions.setCtx({ summaryApproved: v }) : setMockApproved(v));
  // MOCK: a confirmed baseline is the latest fixture version. LIVE: the sidecar only stores THAT it was confirmed, not which version, so the page starts
  // with 'none' (the card then uses the legacy default: the highest published version BELOW the loaded one) and passes `confirmed` to hide the suggestion.
  // Seeding it with the latest published version (the old behaviour) compared the report with itself after a reload.
  const [baseline, setBaselineState] = useState(() => (!live && useReportStore.getState().baselineChosen ? (baselineVersions(rows).at(-1) ?? 'none') : 'none'));
  // LIVE: the picker writes the flag straight into the report's sidecar at the moment the user touches it (never from an effect: the versions list
  // usually arrives AFTER the first render, and the initial 'none' must not reset a baseline confirmed earlier; picking "No comparison" while the state is
  // already 'none' must still clear the flag, which an effect keyed on the state would miss). MOCK: the flow store follows the state.
  const setBaseline = (v: string) => {
    setBaselineState(v);
    if (live) actions.setCtx({ baselineChosen: v !== 'none' });
  };
  useEffect(() => {
    if (!live) setMockBaselineChosen(baseline !== 'none');
  }, [live, baseline, setMockBaselineChosen]);
  const trend = search.get('trend');

  return (
    <ReportLayout current="review" description={t('scr.report-review.description')} railSections={[{ id: 'chapters', title: t('scr.report-review.outline.title'), content: <ReviewOutline /> }]}>
      <StateGate skeleton={<ReviewSkeleton />} onRetry={() => window.location.reload()}>
        <div className="@container flex min-w-0 flex-col gap-6">
          <Anchor id={REVIEW_ANCHORS.summary}>
            <SummaryCard canWrite={canWrite} approved={approved} onApprovedChange={setApproved} />
          </Anchor>
          <Anchor id={REVIEW_ANCHORS.topics}>
            <TopicsCard canWrite={canWrite} />
          </Anchor>
          <GoldenCard />
          <OptionsCard />
          {live && hasTemporary && (
            <div data-testid="temp-reviewed" className="rounded-lg border border-hairline bg-surface p-5">
              <Checkbox checked={docTempReviewed} disabled={!canWrite} onCheckedChange={(v) => actions.setCtx({ tempReviewed: v === true })} label={t('scr.report-live-a.review.tempChecked')} />
              <p className="mt-1 ps-7 text-sm text-muted">{t('scr.report-live-a.review.tempCheckedHint')}</p>
            </div>
          )}
          <Anchor id={REVIEW_ANCHORS.baseline}>
            <BaselineCard canWrite={canWrite} baseline={baseline} confirmed={live && docBaselineChosen} onBaselineChange={setBaseline} forceTrend={trend === 'fail' ? 'fail' : trend === 'loading' ? 'loading' : null} />
          </Anchor>
          <RiskCard findings={findings} printRows={printRows} />
        </div>
      </StateGate>
    </ReportLayout>
  );
}

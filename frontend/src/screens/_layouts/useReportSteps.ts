import { useHrefFor } from '../../app/hrefFor';
import { useI18n } from '../../i18n';
import type { ReportStep } from '../../kit/layout';
import { useReportReadiness } from '../_lib/useReportReadiness';
import { useReportStore } from '../_lib/reportStore';
import { ORDER, type ReportStepId } from './reportSteps';

/**
 * THE step model of a report: labels, states, the short note ("2 warnings", "4 pending") and the tooltip text. It is a
 * view of the readiness model (`useReportReadiness`), so the slim strip, the breadcrumb step menu, the Back/Next bar,
 * the shortcuts, the report card and the Overview "continue" card can never disagree. `current` is the step of the page
 * being shown (undefined on Overview: nothing is current).
 */
export function useReportSteps(current: ReportStepId | undefined): ReportStep[] {
  const { t, tp, n } = useI18n();
  const hrefFor = useHrefFor();
  const readiness = useReportReadiness(current);
  const total = useReportStore((s) => s.findings.length);
  const unmatched = useReportStore((s) => s.unmatched);
  const labels: Record<ReportStepId, string> = { details: t('steps.details'), findings: t('steps.findings'), review: t('steps.review'), export: t('steps.export') };
  return ORDER.map<ReportStep>((id) => {
    const r = readiness.steps[id];
    const isCurrent = id === current;
    const todoLabel = r.status === 'todo' ? t('scr.nav.step.todo') : undefined;
    const attention = r.status === 'attention';
    const note = attention
      ? r.blockers > 0
        ? tp('scr.nav.step.blockers', r.blockers)
        : id === 'details'
          ? tp('scr.report-details.complete.missing', r.count)
          : id === 'findings'
            ? tp('scr.nav.step.pending', r.count)
            : tp('kit.layout.stepper.warnings', r.count)
      : todoLabel;
    const title = attention && id === 'findings' ? t('scr.report.step.findings', { total: n(total), loose: n(unmatched) }) : undefined;
    return {
      id,
      label: labels[id],
      state: r.status,
      to: hrefFor(`report-${id}`),
      ...(todoLabel ? { stateLabel: todoLabel } : {}),
      ...(isCurrent ? { isCurrent: true } : {}),
      ...(attention && r.count > 0 ? { warnings: r.count } : {}),
      ...(note ? { detail: note } : {}),
      ...(title ? { title } : {}),
    };
  });
}

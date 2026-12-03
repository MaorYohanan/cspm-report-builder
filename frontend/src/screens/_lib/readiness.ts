import type { MessageKey } from '../../i18n';
import type { Finding } from '../../mocks';
import { FIELD_IDS, type FieldKey } from '../report/_parts/detailsModel';
import { mockHref, type HrefFn } from '../../app/hrefFor';
import { ORDER, type ReportStepId } from '../_layouts/reportSteps';
import type { MissingField } from './reportStore';

/**
 * THE readiness model of a report (pure; the hook `useReportReadiness` feeds it from the store). One list of items,
 * each owned by the step where it is fixed, with a severity and a jump target. Everything that talks about readiness
 * reads this and nothing else: the strip markers, the step menu, the Back / Next hint, the Overview card, the rail,
 * and Export's pre-publish blockers.
 *
 *  - blocker: stops publishing as a product version (Export disables Publish).
 *  - warning: should be looked at; never blocks.
 *  - info:    neutral fact (how many findings are out of the count).
 *  - ok:      a check that passed.
 */
export type ReadinessSeverity = 'blocker' | 'warning' | 'ok' | 'info';

/** `current` is the page being shown with nothing to fix; `todo` = not started (Export until it has something to say). */
export type StepStatus = 'done' | 'current' | 'attention' | 'todo';

export interface ReadinessTarget {
  /** Route of the step that fixes it. */
  to: string;
  /** Element id on that page (Details field, Review card). */
  hash?: string;
  cta: MessageKey;
}

export interface ReadinessItem {
  id: string;
  /** The step where it is fixed (the step whose marker counts it). */
  step: ReportStepId;
  severity: ReadinessSeverity;
  label: MessageKey;
  params?: Record<string, string | number>;
  /** How many things it stands for ("4 loose matches" = 4): the number on the step marker. Blockers / warnings only. */
  weight: number;
  target?: ReadinessTarget;
}

export interface StepReadiness {
  id: ReportStepId;
  status: StepStatus;
  /** Sum of the weights of the step's blockers and warnings (the number on the marker). */
  count: number;
  blockers: number;
  warnings: number;
  items: ReadinessItem[];
}

export interface Readiness {
  steps: Record<ReportStepId, StepReadiness>;
  /** The rail's list: blockers, warnings, info, then the passed checks; steps in order within a severity. */
  items: ReadinessItem[];
  /** Counts of ITEMS (not weights). */
  blockers: number;
  warnings: number;
  ok: number;
  /** No blocker: the report can be saved as a product version. */
  canPublish: boolean;
}

export interface ReadinessInput {
  findings: readonly Pick<Finding, 'id' | 'severity' | 'state'>[];
  detailsMissing: readonly MissingField[];
  unmatched: number;
  duplicates: number;
  /** Live report: false = the duplicate check was never run for this report (the list says so instead of claiming "none"). Default true. */
  duplicatesChecked?: boolean;
  summaryPresent: boolean;
  summaryApproved: boolean;
  topicsCount: number;
  baselineChosen: boolean;
  criticalWithoutOwner: number;
  staleMemory: number;
  tempReviewed: boolean;
}

/** Jump targets resolve through `href` (mock paths by default; the hook passes the shell-aware resolver so live pages link to live routes). */
const linkWith = (href: HrefFn) => (step: ReportStepId, cta: MessageKey, hash?: string): ReadinessTarget => ({ to: href(`report-${step}`), cta, ...(hash ? { hash } : {}) });
const FIX: MessageKey = 'scr.report-review.check.fix';
const OPEN: MessageKey = 'scr.report-review.check.open';

/** Element ids the jump targets point at (Review cards; Details fields use FIELD_IDS). */
export const REVIEW_ANCHORS = { summary: 'review-summary', topics: 'review-topics', baseline: 'review-baseline' } as const;

const SEVERITY_ORDER: Record<ReadinessSeverity, number> = { blocker: 0, warning: 1, info: 2, ok: 3 };

export function computeReadiness(input: ReadinessInput, current?: ReportStepId, href: HrefFn = mockHref): Readiness {
  const link = linkWith(href);
  const items: ReadinessItem[] = [];
  const add = (item: Omit<ReadinessItem, 'weight'> & { weight?: number }) => items.push({ weight: 1, ...item });

  // ---- Details
  const missing = input.detailsMissing.length;
  const first = input.detailsMissing[0];
  if (missing > 0) add({ id: 'details-missing', step: 'details', severity: 'warning', label: 'scr.report-review.check.detailsMissing', params: { count: missing }, weight: missing, target: link('details', FIX, first ? FIELD_IDS[first.key as FieldKey] : undefined) });
  else add({ id: 'details-ok', step: 'details', severity: 'ok', label: 'scr.report-review.check.detailsOk' });

  // ---- Findings
  const states = { excluded: 0, acknowledged: 0, temporary: 0 };
  for (const f of input.findings) if (f.state !== 'normal') states[f.state] += 1;
  if (input.findings.length === 0) add({ id: 'no-findings', step: 'findings', severity: 'blocker', label: 'scr.report-export.ver.blockEmpty', target: link('findings', OPEN) });
  if (input.criticalWithoutOwner > 0) add({ id: 'owners', step: 'findings', severity: 'warning', label: 'scr.report-review.check.ownersMissing', params: { count: input.criticalWithoutOwner }, weight: input.criticalWithoutOwner, target: link('findings', FIX) });
  else add({ id: 'owners', step: 'findings', severity: 'ok', label: 'scr.report-review.check.ownersOk' });
  if (input.unmatched > 0) add({ id: 'loose', step: 'findings', severity: 'warning', label: 'scr.report-review.check.loose', params: { count: input.unmatched }, weight: input.unmatched, target: link('findings', OPEN) });
  else add({ id: 'loose', step: 'findings', severity: 'ok', label: 'scr.report-review.check.looseOk' });
  if (input.duplicatesChecked === false) add({ id: 'duplicates', step: 'findings', severity: 'info', label: 'scr.report-live-a.check.duplicatesNotChecked', target: link('findings', OPEN) });
  else if (input.duplicates > 0) add({ id: 'duplicates', step: 'findings', severity: 'warning', label: 'scr.report-review.check.duplicates', params: { count: input.duplicates }, weight: input.duplicates, target: link('findings', OPEN) });
  else add({ id: 'duplicates', step: 'findings', severity: 'ok', label: 'scr.report-review.check.duplicatesOk' });
  add({ id: 'dismissed', step: 'findings', severity: 'info', label: 'scr.report-review.check.dismissed', params: { excluded: states.excluded, acknowledged: states.acknowledged, temporary: states.temporary }, target: link('findings', OPEN) });

  // ---- Review
  if (!input.summaryPresent) add({ id: 'summary-missing', step: 'review', severity: 'blocker', label: 'scr.report-export.ver.blockSummary', target: link('review', FIX, REVIEW_ANCHORS.summary) });
  else if (!input.summaryApproved) add({ id: 'drafts', step: 'review', severity: 'warning', label: 'scr.report-review.check.drafts', target: link('review', OPEN, REVIEW_ANCHORS.summary) });
  else add({ id: 'drafts', step: 'review', severity: 'ok', label: 'scr.report-review.check.draftsOk' });
  if (input.topicsCount === 0) add({ id: 'topics', step: 'review', severity: 'warning', label: 'scr.nav.ready.topics', target: link('review', FIX, REVIEW_ANCHORS.topics) });
  else add({ id: 'topics', step: 'review', severity: 'ok', label: 'scr.nav.ready.topicsOk' });
  if (input.staleMemory > 0) add({ id: 'memory', step: 'review', severity: 'warning', label: 'scr.report-review.check.memory', params: { count: input.staleMemory }, target: { to: href('gov-memory'), cta: 'scr.report-review.check.openMemory' } });
  else add({ id: 'memory', step: 'review', severity: 'ok', label: 'scr.report-review.check.memoryOk' });
  if (input.tempReviewed) add({ id: 'temp', step: 'review', severity: 'ok', label: 'scr.report-review.check.tempOk' });
  else add({ id: 'temp', step: 'review', severity: 'warning', label: 'scr.report-review.check.temp', target: link('review', OPEN) });
  if (input.baselineChosen) add({ id: 'baseline', step: 'review', severity: 'ok', label: 'scr.report-review.check.baselineOk' });
  else add({ id: 'baseline', step: 'review', severity: 'warning', label: 'scr.report-review.check.baseline', target: link('review', FIX, REVIEW_ANCHORS.baseline) });

  const steps = Object.fromEntries(
    ORDER.map((id) => {
      const own = items.filter((i) => i.step === id);
      const blockers = own.filter((i) => i.severity === 'blocker').length;
      const warnings = own.filter((i) => i.severity === 'warning').length;
      const count = own.filter((i) => i.severity === 'blocker' || i.severity === 'warning').reduce((n, i) => n + i.weight, 0);
      const status: StepStatus = count > 0 ? 'attention' : id === 'export' ? 'todo' : 'done';
      return [id, { id, status: id === current && status !== 'attention' ? 'current' : status, count, blockers, warnings, items: own } satisfies StepReadiness];
    }),
  ) as Record<ReportStepId, StepReadiness>;

  const sorted = [...items].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || ORDER.indexOf(a.step) - ORDER.indexOf(b.step));
  const blockers = items.filter((i) => i.severity === 'blocker').length;
  return { steps, items: sorted, blockers, warnings: items.filter((i) => i.severity === 'warning').length, ok: items.filter((i) => i.severity === 'ok').length, canPublish: blockers === 0 };
}

/** `to` plus the optional hash, ready for a link. */
export const targetHref = (t: ReadinessTarget): string => (t.hash ? `${t.to}#${t.hash}` : t.to);

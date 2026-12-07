import { describe, expect, it } from 'vitest';
import { FINDINGS } from '../../mocks';
import { CRITICAL_WITHOUT_OWNER, INITIAL_DUPLICATES, INITIAL_UNMATCHED, STALE_MEMORY_COUNT, TEMP_REVIEWED } from '../../mocks/ext-report-flow';
import { completeness, initialDetails } from '../report/_parts/detailsModel';
import { REVIEW_ANCHORS, computeReadiness, targetHref, type ReadinessInput } from './readiness';

/** The report as the fixtures describe it: two empty Details fields, summary not yet approved. */
const PRISTINE: ReadinessInput = {
  findings: FINDINGS,
  detailsMissing: completeness(initialDetails()).missing.map(({ key, label }) => ({ key, label })),
  unmatched: INITIAL_UNMATCHED,
  duplicates: INITIAL_DUPLICATES,
  summaryPresent: true,
  summaryApproved: false,
  topicsCount: 4,
  baselineChosen: true,
  criticalWithoutOwner: CRITICAL_WITHOUT_OWNER,
  staleMemory: STALE_MEMORY_COUNT,
  tempReviewed: TEMP_REVIEWED,
};

describe('computeReadiness (pure)', () => {
  it('pristine report: each step owns its items, counts are weights, Export is not started and nothing blocks', () => {
    const r = computeReadiness(PRISTINE);
    expect(r.steps.details).toMatchObject({ status: 'attention', count: 1, blockers: 0 });
    expect(r.steps.findings).toMatchObject({ status: 'attention', count: INITIAL_UNMATCHED + INITIAL_DUPLICATES });
    expect(r.steps.review.status).toBe('attention');
    expect(r.steps.export).toMatchObject({ status: 'todo', count: 0 });
    expect(r.canPublish).toBe(true);
    expect(r.blockers).toBe(0);
    // every item belongs to exactly one step and the step lists add up to the whole list
    expect(Object.values(r.steps).flatMap((s) => s.items)).toHaveLength(r.items.length);
  });

  it('the Details item jumps to the first empty field, the Review items to their card', () => {
    const r = computeReadiness(PRISTINE);
    const details = r.items.find((i) => i.id === 'details-missing');
    expect(details?.target && targetHref(details.target)).toBe('/mock/report/details#rd-organization');
    expect(r.items.find((i) => i.id === 'drafts')?.target).toMatchObject({ to: '/mock/report/review', hash: REVIEW_ANCHORS.summary });
  });

  it('the list is sorted: blockers, warnings, info, then passed checks (steps in order within a severity)', () => {
    const r = computeReadiness({ ...PRISTINE, findings: [] });
    const order = r.items.map((i) => i.severity);
    const rank = { blocker: 0, warning: 1, info: 2, ok: 3 } as const;
    expect(order).toEqual([...order].sort((a, b) => rank[a] - rank[b]));
    expect(r.items[0]).toMatchObject({ id: 'no-findings', severity: 'blocker' });
  });

  it('an empty report and a missing summary are blockers: they turn Findings / Review red and stop publishing', () => {
    const empty = computeReadiness({ ...PRISTINE, findings: [] });
    expect(empty.canPublish).toBe(false);
    expect(empty.steps.findings.blockers).toBe(1);
    const noSummary = computeReadiness({ ...PRISTINE, summaryPresent: false });
    expect(noSummary.items.find((i) => i.severity === 'blocker')?.id).toBe('summary-missing');
    expect(noSummary.items.some((i) => i.id === 'drafts')).toBe(false);
    expect(noSummary.steps.export.status).toBe('todo'); // blockers belong to the step that fixes them
  });

  it('approving the summary turns the draft warning into a passed check; closing the gaps makes the steps done', () => {
    const approved = computeReadiness({ ...PRISTINE, summaryApproved: true });
    expect(approved.items.find((i) => i.id === 'drafts')?.severity).toBe('ok');
    const clean = computeReadiness({ ...PRISTINE, summaryApproved: true, detailsMissing: [], unmatched: 0, duplicates: 0, staleMemory: 0 });
    expect(clean.steps.details.status).toBe('done');
    expect(clean.steps.findings.status).toBe('done');
    expect(clean.steps.review.status).toBe('done');
    expect(clean.warnings).toBe(0);
  });

  it('the current step reads "current" unless it needs attention (then it keeps the attention marker)', () => {
    expect(computeReadiness({ ...PRISTINE, detailsMissing: [] }, 'details').steps.details.status).toBe('current');
    expect(computeReadiness(PRISTINE, 'details').steps.details.status).toBe('attention');
    expect(computeReadiness(PRISTINE, 'export').steps.export.status).toBe('current');
  });

  it('dismissed findings are an info line with the three counts, never a warning', () => {
    const r = computeReadiness(PRISTINE);
    const info = r.items.find((i) => i.id === 'dismissed');
    expect(info?.severity).toBe('info');
    expect(info?.params).toEqual({ excluded: 10, acknowledged: 11, temporary: 8 });
  });
});

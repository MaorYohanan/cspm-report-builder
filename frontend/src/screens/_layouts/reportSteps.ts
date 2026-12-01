export type ReportStepId = 'details' | 'findings' | 'review' | 'export';
export const REPORT_STEP_PATHS: Record<ReportStepId, string> = {
  details: '/mock/report/details',
  findings: '/mock/report/findings',
  review: '/mock/report/review',
  export: '/mock/report/export',
};
export const ORDER: readonly ReportStepId[] = ['details', 'findings', 'review', 'export'];

/** DOM id of the Export step's "save as a product version" card: the last step's primary action scrolls to it. */
export const SAVE_VERSION_ID = 'save-version';

/**
 * Whether the card rail of each step starts open (documented defaults; the user's choice is remembered per step).
 * Findings starts collapsed because its list + detail needs the width.
 */
export const RAIL_DEFAULT_OPEN: Record<ReportStepId, boolean> = { details: true, findings: false, review: true, export: true };

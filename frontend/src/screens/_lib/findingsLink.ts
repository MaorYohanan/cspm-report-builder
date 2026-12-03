import { mockHref, type HrefFn } from '../../app/hrefFor';

/**
 * Target of "show me these findings" links (Overview KPI cards). The Findings screen does not read `?severity=` yet, so
 * for now every such link goes to plain Findings. When Findings reads the parameter, flip the flag: no other change.
 */
export const FINDINGS_READS_SEVERITY = false;

export function findingsHref(severity?: string, href: HrefFn = mockHref): string {
  return href('report-findings', FINDINGS_READS_SEVERITY && severity ? { severity } : {});
}

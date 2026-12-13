/**
 * Small legacy helpers the report builder calls, ported VERBATIM from static/js/src/findings.js (the module itself cannot be imported: it
 * touches the DOM at load). Line numbers are those of the legacy file.
 *
 *   isAcknowledgedFinding   :364      parseReportDate :776   formatDate :792   getDaysForPriority :800   calcDueDate :812
 *   makeFindingAnchorId     :822      categoryMap     :839   severityMap = static/js/src/state.js:10
 *
 * `calcDueDate` is local-time dependent (`new Date(y, m, d)` + `setDate`): calendar arithmetic in any zone without a midnight DST jump.
 * The oracle was captured in Asia/Jerusalem; the golden test pins that zone.
 */

// BL-23: an exception is either 'exclude' (default/absent kind = legacy exception, stays in the
// report with a banner) or 'acknowledge' (hidden entirely from the report and the risk score).
export function isAcknowledgedFinding(f: { exception?: { active?: unknown; kind?: unknown } | null } | null | undefined): boolean {
  return !!(f && f.exception && f.exception.active && f.exception.kind === 'acknowledge');
}

// DD/MM/YYYY (also - and . separators) to a Date; null when it is not a real date between 1900 and 2100
export function parseReportDate(str: unknown): Date | null {
  if (!str || typeof str !== 'string') return null;
  const parts = str.split(/[.\-/]/).map(Number);
  if (parts.length !== 3) return null;
  const [day, month, year] = parts as [number, number, number];
  if (!day || !month || !year || isNaN(day) || isNaN(month) || isNaN(year)) return null;
  if (day < 1 || day > 31 || month < 1 || month > 12 || year < 1900 || year > 2100) return null;
  const d = new Date(year, month - 1, day);
  // basic sanity check
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) {
    return null;
  }
  return d;
}

// back to DD/MM/YYYY
export function formatDate(d: Date): string {
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
}

// days to add by treatment priority
export function getDaysForPriority(priority: unknown): number | null {
  switch (priority) {
    case 'מיידי (0–7 ימים)':       return 7;
    case 'גבוהה (עד 30 ימים)':     return 30;
    case 'בינונית (30–60 ימים)':   return 60;
    case 'נמוכה (60–120 ימים)':    return 120;
    case 'למעקב':                  return 180;
    default:                        return null; // custom / not set
  }
}

// target closing date = report date + priority days ('' when there is no date or no known priority)
export function calcDueDate(reportDateStr: unknown, priority: unknown): string {
  const base = parseReportDate(reportDateStr);
  const days = getDaysForPriority(priority);
  if (!base || !days) return '';
  const d = new Date(base.getTime());
  d.setDate(d.getDate() + days);
  return formatDate(d);
}

// an HTML-safe anchor id for a finding
export function makeFindingAnchorId(id: unknown): string {
  const safe = ((id || '') as { toString(): string })
    .toString()
    .trim()
    .replace(/\s+/g, '-')      // spaces -> dash
    .replace(/[^\w-]+/g, ''); // drop characters that are not valid in an anchor
  return 'finding-' + (safe || 'no-id');
}

export const categoryMap: Record<string, string> = {
  'CSPM': 'Cloud Configuration',
  'KSPM': 'Kubernetes',
  'DSPM': 'Data Security',
  'VULN': 'Vulnerability',
  'NEXP': 'Network Exposure',
  'EAPM': 'Excessive Access',
  'HSPM': 'Host Configuration',
  'SECR': 'Secrets',
  'EOLM': 'End of Life'
};

export type SeverityEntry = { text: string; class: string };
export const severityMap: { [severity: string]: SeverityEntry; medium: SeverityEntry } = {
  critical: { text: 'קריטי', class: 'sev-critical' },
  high:     { text: 'גבוה',  class: 'sev-high' },
  medium:   { text: 'בינוני', class: 'sev-medium' },
  low:      { text: 'נמוך',  class: 'sev-low' },
  info:     { text: 'מידע',  class: 'sev-info' }
};

/** The only severities the builder renders by name (security audit M11); anything else is treated as `medium` for styling and shown escaped. */
export const SEVERITY_KEYS: ReadonlySet<string> = new Set(['critical', 'high', 'medium', 'low', 'info']);

/** The severityMap entry of a finding: unknown (or inherited-property) severities fall back to `medium`, as the legacy lookup did for unknown strings. */
export function severityEntry(key: unknown): SeverityEntry {
  return typeof key === 'string' && SEVERITY_KEYS.has(key) ? severityMap[key]! : severityMap.medium;
}

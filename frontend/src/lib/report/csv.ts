/**
 * The CSV export of the findings: a port of the legacy click handler `btn-export-csv` (`static/js/src/export.js:22-82`).
 * Pure (no DOM, no Blob): `buildCsv` returns the TEXT, with the byte-order mark Excel needs for Hebrew; the data layer wraps it in a Blob.
 *
 * What the legacy file holds, kept byte for byte:
 *  - 13 Hebrew columns (`CSV_HEADERS`); a cell is quoted (and `"` doubled) when it contains `,` `"` LF or CR; `null` / `undefined` is an empty cell;
 *  - list fields (technical details, policies, recommendations) are joined with `; ` (a plain string is kept as it is);
 *  - rows are sorted by severity weight, critical first (unknown or blank severity last), stable inside a severity;
 *  - EVERY finding is included, acknowledged ones too: the last column says `acknowledge` / `exclude` (BL-23: CSV is an internal file, unlike the PDF);
 *  - `BOM + lines joined with CRLF`, no trailing newline.
 *
 * ONE deliberate difference from the legacy file (security audit FE-5, 2026-12-13): spreadsheet formula injection. A DATA cell that starts with `=`, `+`, `-`,
 * `@`, TAB or CR is prefixed with a single quote (`'`) so Excel / Sheets show it as text instead of evaluating it (OWASP "CSV Injection"). Header cells and
 * every other cell are byte-identical to the legacy output.
 */

export const CSV_HEADERS = ['כותרת', 'חומרה', 'קטגוריה', 'תיאור', 'השפעה', 'פרטים טכניים', 'מדיניות', 'המלצות', 'עדיפות', 'בעלים', 'מוחרג', 'סיבת חריג', 'סוג החרגה'] as const;

/** What the export reads of a finding (a `DocFinding` and a `LegacyFinding` both fit). Every field may be missing: the legacy code tolerated that. */
export interface CsvFinding {
  title?: unknown;
  severity?: unknown;
  category?: unknown;
  description?: unknown;
  impact?: unknown;
  technical?: unknown;
  policies?: unknown;
  recs?: unknown;
  priority?: unknown;
  owner?: unknown;
  exception?: { active?: unknown; reason?: unknown; kind?: unknown } | null | undefined;
}

const SEVERITY_WEIGHT: Readonly<Record<string, number>> = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };

/** Weight of a severity; -1 (below `info`) when it is unknown or blank (export.js:44-48). */
function weightOf(severity: unknown): number {
  const w = SEVERITY_WEIGHT[String(severity || '').toLowerCase()];
  return w !== undefined ? w : -1;
}

/** export.js:30-35. */
export function csvEscape(val: unknown): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

const FORMULA_START = /^[=+\-@\t\r]/;

/** Security audit FE-5: a cell a spreadsheet would read as a formula gets a leading single quote. */
export function neutraliseFormula(s: string): string {
  return FORMULA_START.test(s) ? `'${s}` : s;
}

/** A list field as the legacy row writes it: an array is joined with `; `, anything else is its own text (or empty). */
const listCell = (v: unknown): unknown => (Array.isArray(v) ? (v as unknown[]).join('; ') : v || '');

/** One data row (export.js:52-69). */
export function csvRow(f: CsvFinding): string[] {
  const ex = f.exception;
  const active = !!(ex && ex.active);
  return [
    String(f.title || ''),
    String(f.severity || ''),
    String(f.category || ''),
    String(f.description || ''),
    String(f.impact || ''),
    String(listCell(f.technical)),
    String(listCell(f.policies)),
    String(listCell(f.recs)),
    String(f.priority || ''),
    String(f.owner || ''),
    active ? 'כן' : 'לא',
    ex && ex.reason ? String(ex.reason) : '',
    // BL-23: 'exclude' | 'acknowledge' | '' (not an exception)
    active ? (ex?.kind === 'acknowledge' ? 'acknowledge' : 'exclude') : '',
  ];
}

export const CSV_BOM = String.fromCharCode(0xfeff);

/** The whole file text: BOM, header line, one line per finding (severity order), CRLF between lines. Does not mutate the input. */
export function buildCsv(findings: ReadonlyArray<CsvFinding>): string {
  const lines: string[] = [CSV_HEADERS.map(csvEscape).join(',')];
  const sorted = findings.slice().sort((a, b) => weightOf(b.severity) - weightOf(a.severity));
  for (const f of sorted) lines.push(csvRow(f).map((cell) => csvEscape(neutraliseFormula(cell))).join(','));
  return CSV_BOM + lines.join('\r\n');
}

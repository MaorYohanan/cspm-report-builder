/**
 * `dd/mm/yyyy` helpers of the report meta (the legacy `reportDate` and the `range` string `dd/mm/yyyy - dd/mm/yyyy`).
 * Pure. The meta keeps the TEXT; these functions only read it for a form and write it back when a field is edited, so a value
 * that does not parse (an old free-text range) is never rewritten by a read.
 */

/** A real calendar date in `d/m/yyyy` form (`/`, `.` or `-` separators); null for anything else (also 31/02). */
export function parseDDMMYYYY(text: string): Date | null {
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text.trim());
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  const d = new Date(year, month - 1, day);
  return d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day ? d : null;
}

export function formatDDMMYYYY(d: Date): string {
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

/** `yyyy-mm-dd` of a `dd/mm/yyyy` text (the shape of the `mocks` dates and of `<input type=date>`); null when it does not parse. */
export function ddmmyyyyToIso(text: string): string | null {
  const d = parseDDMMYYYY(text);
  return d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : null;
}

export interface RangeParts {
  /** The two texts as stored (trimmed; either may be empty or unparsable). */
  from: string;
  to: string;
}

/** Splits a stored range like the legacy `syncPickersFromRange`: at the first ` - `; a text without it is the start only. */
export function splitRange(range: string): RangeParts {
  const at = range.indexOf(' - ');
  if (at >= 0) return { from: range.slice(0, at).trim(), to: range.slice(at + 3).trim() };
  return { from: range.trim(), to: '' };
}

/** Joins the two parts the way the legacy `syncRangeFromPickers` does (both: `from - to`; one: that one; none: empty). A lone end keeps its place (` - to`). */
export function joinRange(from: string, to: string): string {
  if (from && to) return `${from} - ${to}`;
  if (from) return from;
  if (to) return ` - ${to}`;
  return '';
}

/** Does the stored range read as two dates (or an empty / half-filled pair of dates)? False means "legacy free text": show it, never rewrite it. */
export function rangeIsParsable(range: string): boolean {
  if (!range.trim()) return true;
  const { from, to } = splitRange(range);
  return (from === '' || parseDDMMYYYY(from) !== null) && (to === '' || parseDDMMYYYY(to) !== null);
}

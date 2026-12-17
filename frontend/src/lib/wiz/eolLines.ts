/**
 * BL-74: the one combined "End of Life" finding lists a line per component. With very many components the list is cut to the first
 * `EOL_LINES_CAP` and ends with a "- ועוד N רכיבים" line; the Wiz `Reference:` link (when there is one) carries the full list. The whole
 * list stays on the finding as `_eolLines` (only when it was cut), so a later merge can recount. Python twin: backend/routes/pipeline.py.
 */
export const EOL_LINES_CAP = 20;
export const EOL_FULL_LINES_KEY = '_eolLines';

/** The "and N more" line written by `capEolLines`. */
export const isEolMoreLine = (line: string): boolean => /^- ועוד \d+ רכיבים/.test(line);

/** A component line of the combined finding (`- <technology>...`), not the "and N more" line. */
export const isEolComponentLine = (line: string): boolean => line.startsWith('- ') && !isEolMoreLine(line);

/** `lines` as shown on the finding: all of them up to the cap, else the first `EOL_LINES_CAP` and the "and N more" line. */
export function capEolLines(lines: readonly string[], hasReference: boolean): string[] {
  if (lines.length <= EOL_LINES_CAP) return lines.slice();
  const more = lines.length - EOL_LINES_CAP;
  return [...lines.slice(0, EOL_LINES_CAP), `- ועוד ${more} רכיבים` + (hasReference ? ' (הרשימה המלאה בקישור Reference)' : '') + '.'];
}

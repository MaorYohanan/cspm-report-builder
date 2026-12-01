import type { TechLine } from '../../../mocks';

/**
 * Technical details round trip (parity gap A15).
 *
 * Legacy stores `technical` as plain text LINES: `Entity: sa-deploy`, `Namespace: payments`, free lines without any label,
 * and the `Reference: <url>` line(s) last (static/js/src/report-technical.js `isReferenceLine`). The new UI edits them as
 * label / value rows, so the conversion must be lossless in BOTH directions:
 *  - a line without a label (no `Label:` prefix) is a row with an empty label (never rejected);
 *  - duplicate labels are kept as separate rows, in order;
 *  - the value keeps every colon after the first (`Path: C:\temp`, a URL);
 *  - `Reference: <url>` / `Reference: [name](url)` become a Reference row with an href (a named, clickable link).
 */
const LABEL_LINE = /^\s*([^\s:][^:\n]{0,60}?)\s*:\s+(.*)$/s;
const MARKDOWN_LINK = /^\[([^\]\n]*)\]\((https?:\/\/[^\s)]+)\)$/i;
const URL_ONLY = /^https?:\/\/\S+$/i;

export const REFERENCE_LABEL = 'Reference';
export const isReferenceLabel = (label: string): boolean => label.trim().toLowerCase() === 'reference';

/** One legacy text line -> a row (label '' when the line has no label). */
export function parseTechnicalLine(line: string): TechLine {
  const raw = String(line);
  const m = LABEL_LINE.exec(raw);
  // A label needs ": " (colon + space), so "https://x" never reads as the label "https".
  if (!m) return { label: '', value: raw.trim() };
  const label = (m[1] ?? '').trim();
  const value = (m[2] ?? '').trim();
  if (isReferenceLabel(label)) {
    const md = MARKDOWN_LINK.exec(value);
    if (md) return { label: REFERENCE_LABEL, value: (md[1] || md[2]) ?? value, href: md[2] as string };
    if (URL_ONLY.test(value)) return { label: REFERENCE_LABEL, value, href: value };
    return { label: REFERENCE_LABEL, value };
  }
  return { label, value };
}

export const parseTechnicalLines = (lines: readonly string[]): TechLine[] => lines.filter((l) => String(l).trim() !== '').map(parseTechnicalLine);

/** One row -> the legacy text line. A Reference row with a link is written `Reference: [name](url)` (or the bare URL when the name is the URL). */
export function technicalLineText(l: TechLine): string {
  if (!l.label.trim()) return l.value.trim();
  if (isReferenceLabel(l.label) && l.href) return l.value.trim() && l.value.trim() !== l.href ? `${l.label}: [${l.value.trim()}](${l.href})` : `${l.label}: ${l.href}`;
  return `${l.label.trim()}: ${l.value.trim()}`;
}

/** Rows -> legacy lines; the Reference line(s) are always LAST (legacy invariant), other lines keep their order. */
export function serializeTechnical(rows: readonly TechLine[]): string[] {
  const filled = rows.filter((r) => r.label.trim() || r.value.trim());
  const others = filled.filter((r) => !isReferenceLabel(r.label));
  const refs = filled.filter((r) => isReferenceLabel(r.label));
  return [...others, ...refs].map(technicalLineText);
}

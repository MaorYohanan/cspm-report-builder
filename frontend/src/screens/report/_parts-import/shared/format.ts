import type { Lang } from '../../../../lib/prefs';

/** File size for the table cells: 1.4 MB, 96 KB. The unit stays LTR text (it is rendered inside <bdi>). */
export function formatBytes(bytes: number, lang: Lang): string {
  const nf = (v: number, digits: number) => new Intl.NumberFormat(lang === 'he' ? 'he-IL' : 'en-GB', { maximumFractionDigits: digits }).format(v);
  // U+2066 / U+2069 isolate the LTR unit inside RTL sentences so "3.4 MB" never reorders.
  const iso = (text: string) => `⁦${text}⁩`;
  if (bytes >= 1_000_000) return iso(`${nf(bytes / 1_000_000, 1)} MB`);
  if (bytes >= 1_000) return iso(`${nf(Math.round(bytes / 1_000), 0)} KB`);
  return iso(`${nf(bytes, 0)} B`);
}

const DAY_MS = 86_400_000;

/** Whole days between an ISO instant and the frozen "now" of the fixtures. */
export function daysSince(iso: string, nowIso: string): number {
  return Math.floor((Date.parse(nowIso) - Date.parse(iso)) / DAY_MS);
}

/** Stable object id helper for generated entries. */
let seq = 0;
export const nextLocalId = (prefix: string): string => `${prefix}-${++seq}`;

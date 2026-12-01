/** Page numbers with ellipses: always first, last, current and its siblings. */
export function pageList(page: number, pageCount: number, siblings = 1): Array<number | 'gap-start' | 'gap-end'> {
  const first = 1;
  const last = pageCount;
  const from = Math.max(first + 1, page - siblings);
  const to = Math.min(last - 1, page + siblings);
  const out: Array<number | 'gap-start' | 'gap-end'> = [first];
  if (from > first + 1) out.push('gap-start');
  for (let p = from; p <= to; p++) out.push(p);
  if (to < last - 1) out.push('gap-end');
  if (last > first) out.push(last);
  return out;
}

export interface Delta {
  /** Signed change; the arrow follows the sign. */
  value: number;
  /**
   * What counts as good. Colour follows meaning, not direction: for findings counts and risk, `lower-is-better`
   * (a decrease is green); for coverage-like metrics, `higher-is-better`.
   */
  polarity: 'lower-is-better' | 'higher-is-better';
  /** Comparison caption, e.g. "vs previous report". */
  label?: string;
}

export function deltaVerdict(delta: Delta): 'good' | 'bad' | 'flat' {
  if (delta.value === 0) return 'flat';
  const improved = delta.polarity === 'lower-is-better' ? delta.value < 0 : delta.value > 0;
  return improved ? 'good' : 'bad';
}

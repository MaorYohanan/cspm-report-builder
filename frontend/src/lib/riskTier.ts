/**
 * THE risk-score tier bands (one constant for chips, pipeline badges, product cards, tooltips, charts and the kit gauge).
 *
 * Source of truth: the legacy pipeline badge and risk-trend dots, `static/js/src/pipeline.js` `_getRiskTierClass`
 * and `static/js/src/products.js` (around line 1239):
 *   score <= 15 -> green (tier 1), <= 35 -> orange (tier 2), <= 60 -> red (tier 3), otherwise crimson (tier 4).
 * The score itself is the open-ended weighted sum of `backend/utils.py` `compute_risk_score`
 * (Critical x4 + High x3 + Medium x2 + Low x1, active exceptions score 0).
 *
 * The legacy info tooltip (`products.js` `_riskTooltipHtml`: "0-10 / 11-30 / 31+", three levels) is stale and
 * contradicts the badges themselves; it is NOT a second source (audit D9).
 */
export type RiskTierId = 1 | 2 | 3 | 4;

/** INCLUSIVE upper bound of tiers 1..3 (tier 4 is everything above the last bound). Use this for copy ("0-15"). */
export const RISK_TIER_MAX = [15, 35, 60] as const;

/** The same bands as EXCLUSIVE upper bounds, the shape the kit's `tierForScore` / `TierGauge` take. */
export const RISK_TIER_THRESHOLDS: readonly [number, number, number] = [RISK_TIER_MAX[0] + 1, RISK_TIER_MAX[1] + 1, RISK_TIER_MAX[2] + 1];

export function riskTierOf(score: number, thresholds: readonly [number, number, number] = RISK_TIER_THRESHOLDS): RiskTierId {
  if (score < thresholds[0]) return 1;
  if (score < thresholds[1]) return 2;
  if (score < thresholds[2]) return 3;
  return 4;
}

/** Printable ranges of each tier, for legends and tooltips: [1, 0, 15], [2, 16, 35], [3, 36, 60], [4, 61, null]. */
export const RISK_TIER_RANGES: ReadonlyArray<readonly [tier: RiskTierId, from: number, to: number | null]> = [
  [1, 0, RISK_TIER_MAX[0]],
  [2, RISK_TIER_MAX[0] + 1, RISK_TIER_MAX[1]],
  [3, RISK_TIER_MAX[1] + 1, RISK_TIER_MAX[2]],
  [4, RISK_TIER_MAX[2] + 1, null],
];

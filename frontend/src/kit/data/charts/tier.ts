import { RISK_TIER_THRESHOLDS } from '../../../lib/riskTier';
import type { Tier } from '../badgeClasses';

/** Upper bounds (exclusive) of tiers 1..3; tier 4 is everything from the last bound up to `max`. */
export type TierThresholds = readonly [number, number, number];

/**
 * Default bands = THE single risk-tier constant (`src/lib/riskTier.ts`, legacy pipeline badge: <=15 / <=35 / <=60 / above),
 * expressed as exclusive upper bounds (15 -> tier 1, 16 -> tier 2, 61 -> tier 4).
 */
export const DEFAULT_TIER_THRESHOLDS: TierThresholds = RISK_TIER_THRESHOLDS;

export function tierForScore(score: number, thresholds: TierThresholds = DEFAULT_TIER_THRESHOLDS): Tier {
  if (score < thresholds[0]) return 1;
  if (score < thresholds[1]) return 2;
  if (score < thresholds[2]) return 3;
  return 4;
}

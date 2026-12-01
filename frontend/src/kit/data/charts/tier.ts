import type { Tier } from '../badgeClasses';

/** Upper bounds (exclusive) of tiers 1..3; tier 4 is everything from the last bound up to `max`. */
export type TierThresholds = readonly [number, number, number];

/**
 * Default bands for the 0-100 score used by the design data (9 -> tier 1, 22 -> 2, 47 -> 3, 71 -> 4).
 * ASSUMPTION: the legacy backend risk score is an open-ended weighted sum (4/3/2/1 points), so real thresholds must be
 * supplied by the caller once the API contract defines them.
 */
export const DEFAULT_TIER_THRESHOLDS: TierThresholds = [20, 40, 70];

export function tierForScore(score: number, thresholds: TierThresholds = DEFAULT_TIER_THRESHOLDS): Tier {
  if (score < thresholds[0]) return 1;
  if (score < thresholds[1]) return 2;
  if (score < thresholds[2]) return 3;
  return 4;
}

import type { Severity } from '../../../lib/syntheticFindings';
import { SEV_BAR, SEV_FILL, TIER_BAR, TIER_FILL, TIER_STROKE, type Tier } from '../badgeClasses';

/** Colour role of a chart series: a severity, a risk tier, the single accent hue, or neutral grey. */
export type ChartTone = Severity | `tier-${Tier}` | 'accent' | 'neutral';

export interface ChartDatum {
  key: string;
  label: string;
  value: number;
  tone: ChartTone;
}

const SEV_STROKE: Record<Severity, string> = {
  critical: 'stroke-sev-critical-solid',
  high: 'stroke-sev-high-solid',
  medium: 'stroke-sev-medium-solid',
  low: 'stroke-sev-low-solid',
  info: 'stroke-sev-info-solid',
};

const isSeverity = (t: ChartTone): t is Severity => ['critical', 'high', 'medium', 'low', 'info'].includes(t);
const tierOf = (t: ChartTone): Tier | null => (t.startsWith('tier-') ? (Number(t.slice(5)) as Tier) : null);

export function toneBg(tone: ChartTone): string {
  if (isSeverity(tone)) return SEV_BAR[tone];
  const tier = tierOf(tone);
  if (tier) return TIER_BAR[tier];
  return tone === 'accent' ? 'bg-accent' : 'bg-subtle';
}

export function toneFill(tone: ChartTone): string {
  if (isSeverity(tone)) return SEV_FILL[tone];
  const tier = tierOf(tone);
  if (tier) return TIER_FILL[tier];
  return tone === 'accent' ? 'fill-accent' : 'fill-subtle';
}

export function toneStroke(tone: ChartTone): string {
  if (isSeverity(tone)) return SEV_STROKE[tone];
  const tier = tierOf(tone);
  if (tier) return TIER_STROKE[tier];
  return tone === 'accent' ? 'stroke-accent' : 'stroke-subtle';
}

/** Order of points along the x axis. `reading` = oldest at the inline-start edge (right in RTL, left in LTR). */
export type TimeDirection = 'reading' | 'ltr' | 'rtl';

/** True when the first (oldest) point sits on the physical left. */
export function oldestOnLeft(direction: TimeDirection, dir: 'rtl' | 'ltr'): boolean {
  if (direction === 'ltr') return true;
  if (direction === 'rtl') return false;
  return dir === 'ltr';
}

/** "Nice" tick values covering [min, max] with about `count` intervals. */
export function niceTicks(min: number, max: number, count = 3): number[] {
  if (max === min) return [min - 1, min, min + 1];
  const raw = (max - min) / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10) * mag;
  const start = Math.floor(min / step) * step;
  const end = Math.ceil(max / step) * step;
  const out: number[] = [];
  for (let v = start; v <= end + step / 2; v += step) out.push(Math.round(v * 1000) / 1000);
  return out;
}

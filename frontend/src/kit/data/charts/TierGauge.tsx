import { useRef } from 'react';
import { useI18n } from '../../../i18n';
import { TIER_FILL, TIER_KEY } from '../badgeClasses';
import { cx } from '../../shared/cx';
import { useMeasuredWidth } from '../hooks';
import { ChartTable } from './ChartTable';
import { DEFAULT_TIER_THRESHOLDS, tierForScore, type TierThresholds } from './tier';

export interface TierGaugeProps {
  score: number;
  /** Accessible name, e.g. "Risk score". The tier is appended to the hidden data table. */
  label: string;
  max?: number;
  thresholds?: TierThresholds;
  className?: string;
}

const BAR_H = 10;

/** Score on a 4-band scale (plain SVG). Bands read in reading order: tier 1 at the inline-start edge. */
export function TierGauge({ score, label, max = 100, thresholds = DEFAULT_TIER_THRESHOLDS, className }: TierGaugeProps) {
  const { n, t, dir } = useI18n();
  const wrapRef = useRef<HTMLDivElement>(null);
  const width = useMeasuredWidth(wrapRef, 240);
  const inner = width - 8;
  const clamped = Math.max(0, Math.min(max, score));
  const tier = tierForScore(score, thresholds);
  const bounds = [0, ...thresholds, max];
  // position along the reading axis -> physical x
  const px = (v: number) => 4 + (dir === 'rtl' ? 1 - v / max : v / max) * inner;
  const markerX = px(clamped);
  const bands = ([1, 2, 3, 4] as const).map((tr) => {
    const a = px(bounds[tr - 1] ?? 0);
    const b = px(bounds[tr] ?? max);
    return { tier: tr, x: Math.min(a, b), w: Math.abs(b - a) };
  });
  return (
    <div ref={wrapRef} className={cx('w-full', className)}>
      <svg role="img" aria-label={`${label}: ${n(score)} / ${n(max)}`} viewBox={`0 0 ${width} 46`} width={width} height={46} className="ltr block max-w-full">
        {bands.map((b) => (
          <rect key={b.tier} x={b.x + 1} y={18} width={Math.max(0, b.w - 2)} height={BAR_H} rx={3} className={TIER_FILL[b.tier]} />
        ))}
        <path d={`M${markerX - 6} 6 L${markerX + 6} 6 L${markerX} 15 Z`} className="fill-heading stroke-surface" strokeWidth={1} />
        <rect x={markerX - 1.5} y={15} width={3} height={BAR_H + 6} rx={1.5} className="fill-heading stroke-surface" strokeWidth={1} />
        {bands.map((b) => (
          <text key={b.tier} x={b.x + b.w / 2} y={44} textAnchor="middle" className="fill-muted text-xs">
            {t(TIER_KEY[b.tier])}
          </text>
        ))}
      </svg>
      <ChartTable caption={label} rows={[[t('kit.data.chart.score'), n(score)], [t('kit.data.chart.tier'), t(TIER_KEY[tier])]]} />
    </div>
  );
}

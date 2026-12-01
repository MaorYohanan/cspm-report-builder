import { useRef } from 'react';
import { useI18n } from '../../../i18n';
import { TIER_KEY, tierForScore, DEFAULT_TIER_THRESHOLDS, type Tier } from '../../../kit/data';
import { ChartTable } from '../../../kit/data/charts/ChartTable';
import { useMeasuredWidth } from '../../../kit/data/hooks';
import { niceTicks, oldestOnLeft, toneFill } from '../../../kit/data/charts/chartTones';
import { cx } from '../../../kit/shared/cx';

export interface TierPoint {
  label: string;
  value: number;
  tier: Tier;
}

const H = 190;
const PAD_T = 28;
const PAD_B = 30;
const AXIS = 34;

/**
 * Risk trend over published versions. Local wrapper (the kit LineTrend only colours the last point): every point takes
 * the colour of its risk tier, tier boundaries are drawn as dashed guides. Time direction: oldest at the inline-start
 * edge (right in Hebrew, left in English), newest at the end, always documented next to the chart.
 */
export function TierTrendChart({ points, label, className }: { points: TierPoint[]; label: string; className?: string }) {
  const { n, dir, t } = useI18n();
  const wrapRef = useRef<HTMLDivElement>(null);
  const W = useMeasuredWidth(wrapRef, 420);
  const leftFirst = oldestOnLeft('reading', dir);
  const axisLeft = dir === 'ltr';
  const values = points.map((p) => p.value);
  const guides = DEFAULT_TIER_THRESHOLDS.filter((g) => g > Math.min(...values) - 10 && g < Math.max(...values) + 10);
  const ticks = niceTicks(Math.min(...values, ...guides) * 0.85, Math.max(...values, ...guides) * 1.1, 3);
  const yMin = ticks[0] ?? 0;
  const yMax = ticks[ticks.length - 1] ?? 100;
  const innerH = H - PAD_T - PAD_B;
  const y = (v: number) => PAD_T + innerH - ((v - yMin) / (yMax - yMin || 1)) * innerH;
  const x0 = (axisLeft ? AXIS : 14) + 14;
  const x1 = W - (axisLeft ? 14 : AXIS) - 14;
  const x = (i: number) => {
    const k = points.length === 1 ? 0.5 : i / (points.length - 1);
    return x0 + (leftFirst ? k : 1 - k) * (x1 - x0);
  };
  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`).join(' ');
  const last = points.length - 1;
  return (
    <div ref={wrapRef} className={cx('w-full', className)}>
      <svg role="img" aria-label={label} viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="ltr block max-w-full">
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={axisLeft ? AXIS : 8} x2={W - (axisLeft ? 8 : AXIS)} y1={y(tick)} y2={y(tick)} className="stroke-hairline" strokeWidth={1} />
            <text x={axisLeft ? AXIS - 6 : W - AXIS + 6} y={y(tick) + 4} textAnchor={axisLeft ? 'end' : 'start'} className="fill-muted text-xs">
              {n(tick)}
            </text>
          </g>
        ))}
        {guides.map((g) => (
          <line key={g} x1={axisLeft ? AXIS : 8} x2={W - (axisLeft ? 8 : AXIS)} y1={y(g)} y2={y(g)} className="stroke-hairline-strong" strokeWidth={1} strokeDasharray="4 4" />
        ))}
        {points.length > 1 && <path d={path} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className="stroke-subtle" />}
        {points.map((p, i) => (
          <g key={`${p.label}-${i}`}>
            <circle cx={x(i)} cy={y(p.value)} r={i === last ? 7 : 5.5} strokeWidth={2.5} className={cx(toneFill(`tier-${p.tier}`), 'stroke-surface')} />
            <text x={x(i)} y={y(p.value) - 13} textAnchor="middle" className={cx('text-xs font-semibold', i === last ? 'fill-heading' : 'fill-ink')}>
              {n(p.value)}
            </text>
            <text x={x(i)} y={H - 9} textAnchor="middle" className="fill-muted text-xs">
              {p.label}
            </text>
          </g>
        ))}
      </svg>
      <ChartTable
        caption={label}
        headers={[t('kit.data.chart.label'), t('kit.data.chart.score')]}
        rows={points.map((p) => [p.label, `${n(p.value)} (${t(TIER_KEY[tierForScore(p.value)])})`])}
      />
    </div>
  );
}

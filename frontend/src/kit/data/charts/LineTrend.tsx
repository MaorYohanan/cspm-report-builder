import { useRef } from 'react';
import { useI18n } from '../../../i18n';
import { cx } from '../../shared/cx';
import { useMeasuredWidth } from '../hooks';
import { ChartTable } from './ChartTable';
import { niceTicks, oldestOnLeft, toneFill, type ChartTone, type TimeDirection } from './chartTones';

export interface TrendPoint {
  /** x label, e.g. a version ("v2.1"). */
  label: string;
  value: number;
}

export interface LineTrendProps {
  /** Always chronological: index 0 is the OLDEST point. */
  points: TrendPoint[];
  /** Accessible name of the chart. */
  label: string;
  /**
   * Where the oldest point is drawn.
   * - `reading` (default): at the inline-start edge, following reading direction, so in RTL the oldest version is on
   *   the right and the newest on the left (and the reverse in LTR);
   * - `ltr`: oldest always on the physical left; `rtl`: oldest always on the physical right.
   */
  timeDirection?: TimeDirection;
  /** Colour of the last point (e.g. `tier-3` for the current risk tier). */
  lastTone?: ChartTone;
  pointLabels?: boolean;
  /** Fixed y domain; defaults to the data range with a little padding. */
  yDomain?: [number, number];
  height?: number;
  className?: string;
}

const PAD_Y_TOP = 26;
const PAD_Y_BOTTOM = 28;
const AXIS_W = 34;

/** Line chart over versions (plain SVG). The last point is highlighted with `lastTone`. */
export function LineTrend({ points, label, timeDirection = 'reading', lastTone = 'accent', pointLabels = true, yDomain, height = 200, className }: LineTrendProps) {
  const { n, dir } = useI18n();
  const wrapRef = useRef<HTMLDivElement>(null);
  const width = useMeasuredWidth(wrapRef, 440);
  const leftFirst = oldestOnLeft(timeDirection, dir);
  // The value axis sits at the inline-start edge, like any other reading-order UI.
  const axisOnLeft = dir === 'ltr';

  const values = points.map((p) => p.value);
  const lo = yDomain ? yDomain[0] : Math.min(...values);
  const hi = yDomain ? yDomain[1] : Math.max(...values);
  const ticks = yDomain ? niceTicks(lo, hi, 3) : niceTicks(lo - (hi - lo) * 0.15, hi + (hi - lo) * 0.15 || 1, 3);
  const yMin = ticks[0] ?? lo;
  const yMax = ticks[ticks.length - 1] ?? hi;
  const innerH = height - PAD_Y_TOP - PAD_Y_BOTTOM;
  const y = (v: number) => PAD_Y_TOP + innerH - ((v - yMin) / (yMax - yMin || 1)) * innerH;

  const x0 = (axisOnLeft ? AXIS_W : 12) + 14;
  const x1 = width - (axisOnLeft ? 12 : AXIS_W) - 14;
  const count = points.length;
  const x = (i: number) => {
    const t = count === 1 ? 0.5 : i / (count - 1);
    return x0 + (leftFirst ? t : 1 - t) * (x1 - x0);
  };

  const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)} ${y(p.value).toFixed(1)}`).join(' ');
  const last = count - 1;

  return (
    <div ref={wrapRef} className={cx('w-full', className)}>
      <svg role="img" aria-label={label} viewBox={`0 0 ${width} ${height}`} width={width} height={height} className="ltr block max-w-full">
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={axisOnLeft ? AXIS_W : 8} x2={width - (axisOnLeft ? 8 : AXIS_W)} y1={y(tick)} y2={y(tick)} className="stroke-hairline" strokeWidth={1} />
            <text x={axisOnLeft ? AXIS_W - 6 : width - AXIS_W + 6} y={y(tick) + 4} textAnchor={axisOnLeft ? 'end' : 'start'} className="fill-muted text-xs">
              {n(tick)}
            </text>
          </g>
        ))}
        {count > 1 && <path d={path} fill="none" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" className="stroke-accent" />}
        {points.map((p, i) => {
          const isLast = i === last;
          return (
            <g key={`${p.label}-${i}`}>
              <circle cx={x(i)} cy={y(p.value)} r={isLast ? 6 : 4.5} strokeWidth={2} className={isLast ? cx(toneFill(lastTone), 'stroke-surface') : 'fill-surface stroke-accent'} />
              {pointLabels && (
                <text x={x(i)} y={y(p.value) - 12} textAnchor="middle" className={cx('text-xs font-semibold', isLast ? 'fill-heading' : 'fill-ink')}>
                  {n(p.value)}
                </text>
              )}
              <text x={x(i)} y={height - 8} textAnchor="middle" className="fill-muted text-xs">
                {p.label}
              </text>
            </g>
          );
        })}
      </svg>
      <ChartTable caption={label} rows={points.map((p) => [p.label, n(p.value)])} />
    </div>
  );
}

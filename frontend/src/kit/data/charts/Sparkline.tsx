import { useI18n } from '../../../i18n';
import { cx } from '../../shared/cx';
import { ChartTable } from './ChartTable';
import { oldestOnLeft, toneFill, toneStroke, type ChartTone, type TimeDirection } from './chartTones';

export interface SparklineProps {
  /** Chronological values: index 0 is the oldest. */
  values: number[];
  /** Accessible name, e.g. "Risk score trend". */
  label: string;
  tone?: ChartTone;
  /** Same semantics as LineTrend.timeDirection (default: oldest at the inline-start edge). */
  timeDirection?: TimeDirection;
  width?: number;
  height?: number;
  className?: string;
}

/** Tiny trend line with an end-point dot. No axes; the values are exposed through a hidden table. */
export function Sparkline({ values, label, tone = 'accent', timeDirection = 'reading', width = 88, height = 28, className }: SparklineProps) {
  const { n, dir } = useI18n();
  const leftFirst = oldestOnLeft(timeDirection, dir);
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const pad = 4;
  const count = values.length;
  const px = (i: number) => {
    const t = count === 1 ? 0.5 : i / (count - 1);
    return pad + (leftFirst ? t : 1 - t) * (width - pad * 2);
  };
  const py = (v: number) => pad + (hi === lo ? (height - pad * 2) / 2 : (1 - (v - lo) / (hi - lo)) * (height - pad * 2));
  const path = values.map((v, i) => `${i === 0 ? 'M' : 'L'}${px(i).toFixed(1)} ${py(v).toFixed(1)}`).join(' ');
  const lastIdx = count - 1;
  return (
    <span className={cx('inline-flex', className)}>
      <svg role="img" aria-label={label} viewBox={`0 0 ${width} ${height}`} width={width} height={height} className="ltr block">
        {count > 1 && <path d={path} fill="none" strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" className={toneStroke(tone)} />}
        <circle cx={px(lastIdx)} cy={py(values[lastIdx] ?? 0)} r={3} className={toneFill(tone)} />
      </svg>
      <ChartTable caption={label} rows={values.map((v, i) => [String(i + 1), n(v)])} />
    </span>
  );
}

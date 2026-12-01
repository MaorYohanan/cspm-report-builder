import { useI18n } from '../../../i18n';
import { cx } from '../../shared/cx';
import { ChartTable } from './ChartTable';
import { toneBg, toneFill, type ChartDatum } from './chartTones';

export interface DistributionBarProps {
  data: ChartDatum[];
  /** Accessible name of the chart, e.g. "Findings by severity". */
  label: string;
  /** `list` = one legend row per item (cards); `inline` = compact count-over-label row (rails). */
  legend?: 'list' | 'inline' | 'none';
  barHeight?: number;
  className?: string;
}

/**
 * Stacked bar (plain SVG) + legend with counts and percentages. Segments run in reading order: the first item
 * sits at the inline-start edge. The svg is role="img"; a visually hidden table carries the data.
 */
export function DistributionBar({ data, label, legend = 'list', barHeight = 12, className }: DistributionBarProps) {
  const { n, dir } = useI18n();
  const visible = data.filter((d) => d.value > 0);
  const total = visible.reduce((s, d) => s + d.value, 0);
  const pct = (v: number) => (total ? v / total : 0);
  const fmtPct = (v: number) => n(pct(v), { style: 'percent', maximumFractionDigits: 0 });

  const rects = visible.map((d, i) => {
    const w = pct(d.value) * 100;
    const before = visible.slice(0, i).reduce((s, p) => s + pct(p.value) * 100, 0);
    return { d, x: dir === 'rtl' ? 100 - before - w : before, w };
  });

  return (
    <div className={cx('flex flex-col gap-3', className)}>
      <div className="overflow-hidden rounded-pill bg-sunken" style={{ blockSize: barHeight }}>
        <svg role="img" aria-label={label} viewBox={`0 0 100 ${barHeight}`} preserveAspectRatio="none" width="100%" height={barHeight} className="block">
          {rects.map(({ d, x, w }) => (
            <rect key={d.key} x={x} y={0} width={w} height={barHeight} className={cx(toneFill(d.tone), 'stroke-surface')} strokeWidth={2} vectorEffect="non-scaling-stroke" />
          ))}
        </svg>
      </div>
      <ChartTable caption={label} rows={data.map((d) => [d.label, `${n(d.value)} (${fmtPct(d.value)})`])} />
      {legend === 'list' && (
        <ul aria-hidden="true" className="flex flex-col gap-1.5">
          {data.map((d) => (
            <li key={d.key} className="grid grid-cols-[minmax(0,1fr)_3rem_3rem] items-center gap-3 text-md">
              <span className="flex min-w-0 items-center gap-2 text-ink">
                <span className={cx('size-2.5 shrink-0 rounded-pill', toneBg(d.tone))} />
                <span className="truncate">{d.label}</span>
              </span>
              <span className="text-end font-semibold text-heading tabular-nums">{n(d.value)}</span>
              <span className="text-end text-sm text-muted tabular-nums">{fmtPct(d.value)}</span>
            </li>
          ))}
        </ul>
      )}
      {legend === 'inline' && (
        <ul aria-hidden="true" className="flex items-start justify-between gap-2">
          {data.map((d) => (
            <li key={d.key} className="flex min-w-0 flex-col items-center gap-0.5">
              <span className="text-lg leading-none font-bold text-heading tabular-nums">{n(d.value)}</span>
              <span className="flex items-center gap-1 text-xs text-muted">
                <span className={cx('size-2 shrink-0 rounded-pill', toneBg(d.tone))} />
                {d.label}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

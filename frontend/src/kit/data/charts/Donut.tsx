import { useI18n } from '../../../i18n';
import { cx } from '../../shared/cx';
import { ChartTable } from './ChartTable';
import { toneBg, toneStroke, type ChartDatum } from './chartTones';

export interface DonutProps {
  data: ChartDatum[];
  /** Accessible name of the chart. */
  label: string;
  /** Small caption under the total in the centre (e.g. "findings"). */
  centerLabel?: string;
  size?: number;
  thickness?: number;
  /** `side` = legend list at the inline-end of the ring; `none` hides it (the hidden data table remains). */
  legend?: 'side' | 'none';
  className?: string;
}

/** Ring chart (plain SVG circles with dash segments), clockwise from the top. Centre shows the total. */
export function Donut({ data, label, centerLabel, size = 148, thickness = 18, legend = 'side', className }: DonutProps) {
  const { n } = useI18n();
  const total = data.reduce((s, d) => s + d.value, 0);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  const gap = data.filter((d) => d.value > 0).length > 1 ? 2 : 0;
  const shown = data.filter((d) => d.value > 0);
  const segs = shown.map((d, i) => {
    const len = (d.value / total) * c;
    const offset = shown.slice(0, i).reduce((s, p) => s + (p.value / total) * c, 0);
    return { d, dash: Math.max(0, len - gap), offset };
  });
  const mid = size / 2;

  return (
    <div className={cx('flex items-center gap-6', className)}>
      <svg role="img" aria-label={label} viewBox={`0 0 ${size} ${size}`} width={size} height={size} className="ltr shrink-0">
        <circle cx={mid} cy={mid} r={r} fill="none" strokeWidth={thickness} className="stroke-sunken" />
        <g transform={`rotate(-90 ${mid} ${mid})`}>
          {segs.map(({ d, dash, offset: off }) => (
            <circle key={d.key} cx={mid} cy={mid} r={r} fill="none" strokeWidth={thickness} strokeDasharray={`${dash} ${c - dash}`} strokeDashoffset={-off} className={toneStroke(d.tone)} />
          ))}
        </g>
        <text x={mid} y={centerLabel ? mid + 2 : mid + 10} textAnchor="middle" className="fill-heading text-3xl font-bold" style={{ fontVariantNumeric: 'tabular-nums' }}>
          {n(total)}
        </text>
        {centerLabel && (
          <text x={mid} y={mid + 22} textAnchor="middle" className="fill-muted text-xs">
            {centerLabel}
          </text>
        )}
      </svg>
      <ChartTable caption={label} rows={data.map((d) => [d.label, n(d.value)])} />
      {legend === 'side' && (
        <ul aria-hidden="true" className="flex min-w-0 flex-col gap-1.5">
          {data.map((d) => (
            <li key={d.key} className="flex items-center gap-2 text-md">
              <span className={cx('size-2.5 shrink-0 rounded-pill', toneBg(d.tone))} />
              <span className="min-w-0 truncate text-ink">{d.label}</span>
              <span className="ms-auto ps-3 font-semibold text-heading tabular-nums">{n(d.value)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

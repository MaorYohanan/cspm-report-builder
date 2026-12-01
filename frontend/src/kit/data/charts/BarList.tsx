import type { ReactNode } from 'react';
import { useI18n } from '../../../i18n';
import { cx } from '../../shared/cx';
import { toneBg, type ChartTone } from './chartTones';

export interface BarListItem {
  key: string;
  /** Row label: plain text or a node (e.g. a category code pill followed by its name). */
  label: ReactNode;
  value: number;
}

export interface BarListProps {
  items: BarListItem[];
  /** Accessible name of the list. */
  label: string;
  /** Single hue by design: every bar uses the same tone. */
  tone?: ChartTone;
  /** Scale maximum; defaults to the largest value. */
  max?: number;
  className?: string;
}

/** Horizontal single-hue bars with counts. Semantic list: label, bar (decorative), value. */
export function BarList({ items, label, tone = 'accent', max, className }: BarListProps) {
  const { n } = useI18n();
  const top = max ?? Math.max(1, ...items.map((i) => i.value));
  return (
    <ul aria-label={label} className={cx('flex flex-col gap-3', className)}>
      {items.map((item) => (
        <li key={item.key} className="grid grid-cols-[minmax(0,6fr)_minmax(0,4fr)_2rem] items-center gap-3 text-md">
          <span className="flex min-w-0 items-center gap-2 text-ink">{item.label}</span>
          <span aria-hidden="true" className="h-2 overflow-hidden rounded-pill bg-sunken">
            <span className={cx('block h-full rounded-pill', toneBg(tone))} style={{ inlineSize: `${Math.max(2, (item.value / top) * 100)}%` }} />
          </span>
          <span className="text-end font-semibold text-heading tabular-nums">{n(item.value)}</span>
        </li>
      ))}
    </ul>
  );
}

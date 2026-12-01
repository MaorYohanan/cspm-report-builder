import type { ReactNode } from 'react';
import { useI18n } from '../../i18n';
import type { Severity } from '../../lib/syntheticFindings';
import { Icon } from '../layout/Icon';
import { SEV_BAR, TIER_BAR, type Tier } from './badgeClasses';
import { Sparkline } from './charts/Sparkline';
import type { ChartTone } from './charts/chartTones';
import { cx } from '../shared/cx';
import { deltaVerdict, type Delta } from './delta';

const VERDICT_CLASS = { good: 'text-success', bad: 'text-danger', flat: 'text-muted' } as const;

export function DeltaText({ delta, className }: { delta: Delta; className?: string }) {
  const { t, n } = useI18n();
  const verdict = deltaVerdict(delta);
  const icon = delta.value === 0 ? 'minus' : delta.value > 0 ? 'trend-up' : 'trend-down';
  const verdictKey = verdict === 'good' ? 'kit.data.delta.good' : verdict === 'bad' ? 'kit.data.delta.bad' : 'kit.data.delta.flat';
  return (
    <span className={cx('inline-flex items-center gap-1 text-xs', className)}>
      <span className={cx('inline-flex items-center gap-1 font-bold', VERDICT_CLASS[verdict])}>
        <Icon name={icon} width={14} height={14} />
        <bdi dir="ltr" className="tabular-nums">
          {n(delta.value, { signDisplay: 'exceptZero' })}
        </bdi>
        <span className="sr-only">({t(verdictKey)})</span>
      </span>
      {delta.label && <span className="text-muted">{delta.label}</span>}
    </span>
  );
}

export interface StatCardProps {
  label: ReactNode;
  value: ReactNode;
  delta?: Delta;
  /** Chronological values for a small trend line (index 0 oldest). */
  sparkline?: { values: number[]; label: string; tone?: ChartTone };
  /** Coloured edge: a severity or a risk tier. */
  edge?: { severity: Severity } | { tier: Tier };
  hint?: ReactNode;
  className?: string;
}

/** KPI card: label, large tabular value, semantic delta, optional sparkline and tier/severity edge. */
export function StatCard({ label, value, delta, sparkline, edge, hint, className }: StatCardProps) {
  const edgeBar = edge ? ('tier' in edge ? TIER_BAR[edge.tier] : SEV_BAR[edge.severity]) : undefined;
  return (
    <div className={cx('relative flex min-w-0 flex-col gap-1 overflow-hidden rounded-lg border border-hairline bg-surface px-5 py-4 shadow-1', className)}>
      {edgeBar && <span aria-hidden="true" className={cx('absolute inset-y-0 start-0 w-1', edgeBar)} />}
      <div className="text-sm font-semibold text-muted">{label}</div>
      <div className="flex items-end justify-between gap-3">
        <div className="text-3xl leading-none font-bold text-heading tabular-nums">{value}</div>
        {sparkline && <Sparkline values={sparkline.values} label={sparkline.label} tone={sparkline.tone ?? 'accent'} />}
      </div>
      {delta && <DeltaText delta={delta} />}
      {hint && <div className="text-xs text-muted">{hint}</div>}
    </div>
  );
}

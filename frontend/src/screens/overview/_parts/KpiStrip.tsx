import { useHrefFor } from '../../../app/hrefFor';
import { useI18n } from '../../../i18n';
import { DeltaText, RiskTierBadge, StatCard, TIER_BAR, TierGauge } from '../../../kit/data';
import { Button } from '../../../kit/forms';
import { AppLink } from '../../../kit/layout';
import { findingsHref } from '../../_lib';
import { Popover } from '../../../kit/overlays';
import { cx } from '../../../kit/shared/cx';
import { FINDINGS, RISK_TIER_THRESHOLDS, RISK_WEIGHTS, riskBreakdown, riskScore, riskTier, type Severity } from '../../../mocks';
import { SeverityBadge } from '../../../kit/data';
import { SCORING_COUNTS, previousScan, severityDeltas, severityHistory } from './kpiMath';

const KPI_SEVERITIES: readonly Severity[] = ['critical', 'high', 'medium', 'low'];

/** G7: why this score. Weights, dismissed findings (score 0) and the tier thresholds, all derived from the selectors. */
function BreakdownPopover() {
  const { t, n } = useI18n();
  const b = riskBreakdown(FINDINGS);
  const tier = riskTier(riskScore(FINDINGS));
  const [t1, t2, t3] = RISK_TIER_THRESHOLDS;
  const bands: Array<{ tier: 1 | 2 | 3 | 4; range: string }> = [
    { tier: 1, range: `0-${t1 - 1}` },
    { tier: 2, range: `${t1}-${t2 - 1}` },
    { tier: 3, range: `${t2}-${t3 - 1}` },
    { tier: 4, range: `${t3}+` },
  ];
  return (
    <Popover
      label={t('scr.overview.risk.why')}
      title={t('scr.overview.risk.whyTitle')}
      showClose
      align="start"
      className="w-[360px]"
      trigger={
        <Button variant="ghost" size="sm" className="-ms-2 text-accent">
          {t('scr.overview.risk.why')}
        </Button>
      }
    >
      <table className="w-full text-sm">
        <caption className="sr-only">{t('scr.overview.risk.whyTitle')}</caption>
        <thead>
          <tr className="text-xs text-muted">
            <th scope="col" className="pb-1 text-start font-semibold">{t('scr.overview.risk.col.severity')}</th>
            <th scope="col" className="pb-1 text-end font-semibold">{t('scr.overview.risk.col.count')}</th>
            <th scope="col" className="pb-1 text-end font-semibold">{t('scr.overview.risk.col.weight')}</th>
            <th scope="col" className="pb-1 text-end font-semibold">{t('scr.overview.risk.col.points')}</th>
          </tr>
        </thead>
        <tbody>
          {b.rows.map((r) => (
            <tr key={r.severity} className="border-t border-hairline">
              <td className="py-1.5"><SeverityBadge severity={r.severity} /></td>
              <td className="py-1.5 text-end tabular-nums">{n(r.count)}</td>
              <td className="py-1.5 text-end tabular-nums text-muted">×{n(r.weight)}</td>
              <td className="py-1.5 text-end font-semibold text-heading tabular-nums">{n(r.points)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-hairline-strong">
            <th scope="row" colSpan={3} className="py-2 text-start font-semibold text-heading">{t('scr.overview.risk.total')}</th>
            <td className="py-2 text-end text-lg font-bold text-heading tabular-nums">{n(b.total)}</td>
          </tr>
        </tfoot>
      </table>
      <p className="mt-2 rounded-md bg-sunken px-3 py-2 text-sm text-muted">{t('scr.overview.risk.dismissed', { count: n(b.dismissed) })}</p>
      <p className="mt-3 text-xs font-semibold text-muted">{t('scr.overview.risk.tiers')}</p>
      <ul className="mt-1.5 flex flex-wrap gap-1.5">
        {bands.map((band) => (
          <li key={band.tier} className={cx('rounded-md', band.tier === tier && 'ring-2 ring-accent ring-offset-2 ring-offset-raised')}>
            <RiskTierBadge tier={band.tier} />
            <bdi dir="ltr" className="ms-1.5 font-mono text-xs text-muted">{band.range}</bdi>
          </li>
        ))}
      </ul>
    </Popover>
  );
}

/** Risk score card (wide) + one clickable card per severity, each with a delta against the previous scan and a sparkline. */
export function KpiStrip() {
  const { t, n } = useI18n();
  const hrefFor = useHrefFor();
  const score = riskScore(FINDINGS);
  const tier = riskTier(score);
  const prev = previousScan();
  const deltas = severityDeltas();
  const vs = t('scr.overview.kpi.vs', { version: prev.version });
  return (
    <section aria-label={t('scr.overview.kpi.label')} className="grid grid-cols-[minmax(0,5fr)_minmax(0,7fr)] gap-4">
      <div className="relative flex min-w-0 flex-col justify-between gap-3 overflow-hidden rounded-lg border border-hairline bg-surface px-5 py-4 shadow-1">
        <span aria-hidden="true" className={cx('absolute inset-y-0 start-0 w-1', TIER_BAR[tier])} />
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-muted">{t('scr.overview.risk.label')}</h3>
          <BreakdownPopover />
        </div>
        <div className="flex items-center gap-4">
          <span className="text-4xl leading-none font-bold text-heading tabular-nums">{n(score)}</span>
          <div className="flex min-w-0 flex-col items-start gap-1">
            <RiskTierBadge tier={tier} />
            <DeltaText delta={{ value: score - prev.risk, polarity: 'lower-is-better', label: vs }} />
          </div>
        </div>
        <TierGauge score={score} label={t('scr.overview.risk.label')} />
      </div>
      <div className="grid grid-cols-2 gap-4">
        {KPI_SEVERITIES.map((sev) => {
          const history = severityHistory(sev);
          const points = SCORING_COUNTS[sev] * RISK_WEIGHTS[sev];
          return (
            <AppLink
              key={sev}
              to={findingsHref(sev, hrefFor)}
              className="group block rounded-lg outline-offset-2 transition-shadow hover:shadow-2"
            >
              <StatCard
                className="h-full justify-center group-hover:border-hairline-strong"
                label={t(`severity.${sev}`)}
                value={n(SCORING_COUNTS[sev])}
                edge={{ severity: sev }}
                delta={{ value: deltas[sev], polarity: 'lower-is-better', label: vs }}
                hint={t('scr.overview.kpi.points', { points: n(points), weight: n(RISK_WEIGHTS[sev]) })}
                sparkline={{ values: history, label: t('scr.overview.kpi.trend', { severity: t(`severity.${sev}`) }), tone: sev }}
              />
              <span className="sr-only">{t('scr.overview.kpi.open', { severity: t(`severity.${sev}`), count: n(SCORING_COUNTS[sev]) })}</span>
            </AppLink>
          );
        })}
      </div>
    </section>
  );
}

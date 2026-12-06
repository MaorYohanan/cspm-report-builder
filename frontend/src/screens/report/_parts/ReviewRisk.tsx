import { useI18n } from '../../../i18n';
import { Card, RiskTierBadge, SEV_BAR, SeverityBadge, TierGauge } from '../../../kit/data';
import { RISK_TIER_THRESHOLDS, riskBreakdown, riskTier, type Finding } from '../../../mocks';
import { useExportOptions } from '../../_lib';
import { printedRisk, type PrintRow } from './reviewShared';

/* ------------------------------------------------------------------ risk score: why is it 55 */
/**
 * `findings` drive the score and tier shown here (Review's own 4/3/2/1 scale). `printRows` are the findings the PDF builder reads: they give the
 * read-only "printed in the PDF" line (the builder's `calcRiskScore`: another scale, never unified, decision D10).
 */
export function RiskCard({ findings, printRows }: { findings: readonly Finding[]; printRows: readonly PrintRow[] }) {
  const { t, n } = useI18n();
  const [options] = useExportOptions();
  const printed = printedRisk(printRows, options.language);
  const { rows, total, dismissed } = riskBreakdown(findings);
  const tier = riskTier(total);
  const [a, b, c] = RISK_TIER_THRESHOLDS;
  const bands: Array<{ tier: 1 | 2 | 3 | 4; range: string }> = [
    { tier: 1, range: `0–${n(a - 1)}` },
    { tier: 2, range: `${n(a)}–${n(b - 1)}` },
    { tier: 3, range: `${n(b)}–${n(c - 1)}` },
    { tier: 4, range: `${n(c)}+` },
  ];
  return (
    <Card headingLevel={2} title={t('scr.report-review.risk.title', { score: n(total) })} subtitle={t('scr.report-review.risk.subtitle')} bodyClassName="flex flex-col gap-5">
      <div className="flex items-end justify-between gap-3">
        <span className="text-4xl leading-none font-bold text-heading tabular-nums">{n(total)}</span>
        <RiskTierBadge tier={tier} />
      </div>
      <TierGauge score={total} max={100} label={t('scr.report-review.risk.gauge')} />
      <table className="w-full text-md">
        <caption className="sr-only">{t('scr.report-review.risk.table')}</caption>
        <thead>
          <tr className="text-xs text-muted">
            <th scope="col" className="pb-1.5 text-start font-semibold">{t('findings.col.severity')}</th>
            <th scope="col" className="pb-1.5 text-start font-semibold">{t('scr.report-review.risk.formula')}</th>
            <th scope="col" className="w-1/3 pb-1.5 text-start font-semibold"><span className="sr-only">{t('scr.report-review.risk.share')}</span></th>
            <th scope="col" className="pb-1.5 text-end font-semibold">{t('scr.report-review.risk.points')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.severity} className="border-t border-hairline">
              <td className="py-2 pe-2">
                <SeverityBadge severity={r.severity} />
              </td>
              <td className="py-2 pe-2 text-muted tabular-nums">
                <bdi dir="ltr">
                  {n(r.count)} × {n(r.weight)}
                </bdi>
              </td>
              <td className="py-2 pe-3" aria-hidden="true">
                <span className="block h-2 overflow-hidden rounded-pill bg-sunken">
                  <span className={`block h-full rounded-pill ${SEV_BAR[r.severity]}`} style={{ inlineSize: `${total ? Math.max(r.points ? 4 : 0, (r.points / total) * 100) : 0}%` }} />
                </span>
              </td>
              <td className="py-2 text-end font-semibold text-heading tabular-nums">{n(r.points)}</td>
            </tr>
          ))}
          <tr className="border-t border-hairline">
            <td colSpan={3} className="py-2 pe-2 text-muted">
              {t('scr.report-review.risk.exceptions', { count: n(dismissed) })}
            </td>
            <td className="py-2 text-end font-semibold text-heading tabular-nums">{n(0)}</td>
          </tr>
          <tr className="border-t-2 border-hairline-strong">
            <th scope="row" colSpan={3} className="py-2 text-start font-semibold text-heading">
              {t('scr.report-review.risk.total')}
            </th>
            <td className="py-2 text-end text-lg font-bold text-heading tabular-nums">{n(total)}</td>
          </tr>
        </tbody>
      </table>
      <div className="flex flex-col gap-2">
        <p className="text-xs font-semibold text-muted">{t('scr.report-review.risk.bands')}</p>
        <ul className="grid grid-cols-4 gap-1.5">
          {bands.map((band) => (
            <li key={band.tier} className={`flex flex-col items-center gap-1 rounded-md border px-1 py-1.5 text-center ${band.tier === tier ? 'border-heading bg-sunken' : 'border-hairline'}`} aria-current={band.tier === tier ? 'true' : undefined}>
              <RiskTierBadge tier={band.tier} />
              <span className="text-xs text-muted tabular-nums">
                <bdi dir="ltr">{band.range}</bdi>
              </span>
            </li>
          ))}
        </ul>
      </div>
      <p className="text-sm text-muted">{t('scr.report-review.risk.explain')}</p>
      <div className="flex flex-col gap-1 rounded-md border border-hairline bg-sunken px-3 py-2" data-testid="risk-printed">
        <p className="text-md font-semibold text-heading" data-percent={printed.percent}>
          {printRows.length === 0 ? t('scr.report-live-p7.review.risk.printedNone') : t('scr.report-live-p7.review.risk.printed', { percent: n(printed.percent), label: printed.text })}
        </p>
        <p className="text-xs text-muted">{t('scr.report-live-p7.review.risk.printedHelp')}</p>
      </div>
    </Card>
  );
}

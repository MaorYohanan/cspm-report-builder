import { useI18n } from '../../../i18n';
import { SeverityBadge, TIER_BAR, TIER_KEY, type Tier } from '../../../kit/data';
import { IconButton } from '../../../kit/forms';
import { Icon } from '../../../kit/layout';
import { Popover } from '../../../kit/overlays';
import { cx } from '../../../kit/shared/cx';
import { RISK_TIER_RANGES } from '../../../lib/riskTier';
import { RISK_WEIGHTS, type Severity } from '../../../mocks';

const WEIGHTED: readonly Severity[] = ['critical', 'high', 'medium', 'low'];

/**
 * Legacy G7 (`_riskTooltipHtml`): how a version's risk score is computed. The formula is the backend's `compute_risk_score`
 * (Critical 4 + High 3 + Medium 2 + Low 1; informational and excepted findings score 0) and the bands are the single tier
 * constant of `src/lib/riskTier.ts` (chips, pipeline and charts use the same one).
 */
export function RiskScoreInfo({ name }: { name?: string }) {
  const { t, n } = useI18n();
  return (
    <Popover
      label={t('scr.risk-info.label')}
      title={t('scr.risk-info.title')}
      showClose
      align="start"
      className="w-[340px]"
      trigger={
        <IconButton size="sm" variant="ghost" aria-label={name ? t('scr.risk-info.labelNamed', { name }) : t('scr.risk-info.label')}>
          <Icon name="info" width={15} height={15} />
        </IconButton>
      }
    >
      <div className="flex flex-col gap-3 text-sm text-ink">
        <p>{t('scr.risk-info.formula')}</p>
        <ul className="flex flex-wrap gap-x-4 gap-y-1">
          {WEIGHTED.map((s) => (
            <li key={s} className="flex items-center gap-1.5">
              <SeverityBadge severity={s} />
              <span className="tabular-nums">×{n(RISK_WEIGHTS[s])}</span>
            </li>
          ))}
        </ul>
        <p className="text-muted">{t('scr.risk-info.excluded')}</p>
        <ul className="flex flex-col gap-1" aria-label={t('scr.risk-info.bands')}>
          {RISK_TIER_RANGES.map(([tier, from, to]) => (
            <li key={tier} className="flex items-center gap-2">
              <span aria-hidden="true" className={cx('size-2.5 shrink-0 rounded-pill', TIER_BAR[tier as Tier])} />
              <span className="min-w-16 font-medium text-heading">{t(TIER_KEY[tier as Tier])}</span>
              <span className="tabular-nums text-muted" dir="ltr">
                {to === null ? `${from}+` : `${from}-${to}`}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Popover>
  );
}

import { useI18n } from '../../../i18n';
import { BarList, Card, CategoryBadge, DistributionBar, LineTrend, type ChartDatum } from '../../../kit/data';
import { CATEGORY_LABELS, CURRENT_PRODUCT_ID, FINDINGS, SEVERITIES, countByCategory, countBySeverity, countByState, loc, riskScore, riskTier, versionsOf } from '../../../mocks';

/** Severity distribution, findings by category (single hue) and the risk trend over versions. */
export function ChartsRow() {
  const { t, lang, n } = useI18n();
  const states = countByState(FINDINGS);
  const dismissed = states.temporary + states.acknowledged + states.excluded;
  const sev = countBySeverity(FINDINGS, 'scoring');
  const severityData: ChartDatum[] = SEVERITIES.map((s) => ({ key: s, label: t(`severity.${s}`), value: sev[s], tone: s }));
  const categories = countByCategory(FINDINGS, 'scoring').slice(0, 6);
  const versions = versionsOf(CURRENT_PRODUCT_ID);
  const points = versions.map((v) => ({ label: `v${v.version}`, value: v.risk }));
  const score = riskScore(FINDINGS);
  return (
    <div className="grid grid-cols-3 gap-4">
      <Card title={t('scr.overview.dist.title')} subtitle={t('scr.overview.dist.subtitle')}>
        <DistributionBar data={severityData} label={t('scr.overview.dist.title')} />
        <div className="mt-4 rounded-md bg-sunken px-3 py-2.5 text-sm">
          <p className="font-semibold text-heading">{t('scr.overview.dist.dismissed', { count: n(dismissed) })}</p>
          <p className="mt-0.5 text-muted">{t('scr.overview.dist.dismissedSplit', { excluded: n(states.excluded), acknowledged: n(states.acknowledged), temporary: n(states.temporary) })}</p>
        </div>
      </Card>
      <Card title={t('scr.overview.cat.title')} subtitle={t('scr.overview.cat.subtitle')}>
        <BarList
          label={t('scr.overview.cat.title')}
          items={categories.map((c) => ({
            key: c.category,
            value: c.count,
            label: (
              <>
                <CategoryBadge code={c.category} />
                <span className="truncate">{loc(CATEGORY_LABELS[c.category], lang)}</span>
              </>
            ),
          }))}
        />
      </Card>
      <Card title={t('scr.overview.trend.title')} subtitle={t('scr.overview.trend.subtitle')} footer={<p className="text-xs text-muted">{t('scr.overview.trend.direction')}</p>}>
        <LineTrend points={points} label={t('scr.overview.trend.title')} lastTone={`tier-${riskTier(score)}`} height={176} />
      </Card>
    </div>
  );
}

import { useHrefFor } from '../../../app/hrefFor';
import { useI18n, type MessageKey } from '../../../i18n';
import { Card } from '../../../kit/data';
import { Icon, LinkButton, type IconName } from '../../../kit/layout';

const STEPS: Array<{ n: number; icon: IconName; title: MessageKey; body: MessageKey }> = [
  { n: 1, icon: 'products', title: 'scr.overview.onboarding.s1.title', body: 'scr.overview.onboarding.s1.body' },
  { n: 2, icon: 'download', title: 'scr.overview.onboarding.s2.title', body: 'scr.overview.onboarding.s2.body' },
  { n: 3, icon: 'report', title: 'scr.overview.onboarding.s3.title', body: 'scr.overview.onboarding.s3.body' },
];

/** Empty state of the Overview (no products yet): three numbered steps and the one primary action. */
export function Onboarding({ canWrite }: { canWrite: boolean }) {
  const { t } = useI18n();
  const hrefFor = useHrefFor();
  return (
    <Card className="mx-auto w-full max-w-3xl" bodyClassName="flex flex-col gap-6 px-8 pt-8 pb-8">
      <div className="flex flex-col items-center gap-2 text-center">
        <span aria-hidden="true" className="grid size-14 place-items-center rounded-pill bg-accent-tint text-accent">
          <Icon name="overview" width={26} height={26} />
        </span>
        <h2 className="text-2xl font-bold text-heading">{t('scr.overview.onboarding.title')}</h2>
        <p className="max-w-md text-md text-muted">{t('scr.overview.onboarding.hint')}</p>
      </div>
      <ol className="grid grid-cols-3 gap-4">
        {STEPS.map((s) => (
          <li key={s.n} className="flex flex-col gap-2 rounded-lg border border-hairline bg-sunken p-4">
            <span className="flex items-center gap-2 text-sm font-semibold text-muted">
              <span className="grid size-6 place-items-center rounded-pill bg-heading text-xs text-surface tabular-nums">{s.n}</span>
              <Icon name={s.icon} width={16} height={16} />
            </span>
            <p className="text-md font-semibold text-heading">{t(s.title)}</p>
            <p className="text-sm text-muted">{t(s.body)}</p>
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center justify-center gap-3">
        {canWrite ? (
          <>
            <LinkButton variant="primary" size="lg" to={hrefFor('products-registry')} iconStart={<Icon name="plus" width={18} height={18} />}>
              {t('scr.overview.onboarding.cta')}
            </LinkButton>
            <LinkButton size="lg" to={hrefFor('report-wiz-import')}>
              {t('scr.overview.onboarding.import')}
            </LinkButton>
          </>
        ) : (
          <p className="text-md text-muted">{t('scr.overview.onboarding.viewer')}</p>
        )}
      </div>
    </Card>
  );
}

import { useLocation } from 'react-router';
import { useHrefFor } from '../../app/hrefFor';
import { useI18n } from '../../i18n';
import { Card, EmptyState } from '../../kit/data';
import { Icon, LinkButton } from '../../kit/layout';
import { MOCK_NAV, areaTarget } from './nav';
import { PageLayout } from './PageLayout';
import { useScreenState } from '../_lib/useScreenState';

/**
 * "Page not found" inside the app shell (sidebar, topbar and palette still work). Registry-independent: the router
 * mounts it as the catch-all, so any unknown address, old bookmark or typo lands here with a way home.
 */
export function NotFound() {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const { isAdmin } = useScreenState();
  const hrefFor = useHrefFor();
  const areas = MOCK_NAV.filter((a) => a.id !== 'overview' && (!a.adminOnly || isAdmin));
  return (
    <PageLayout header={false} width="narrow" topbar={{ title: t('scr.nav.notFound.title') }}>
      <Card className="mt-6">
        <EmptyState
          icon="search-empty"
          title={t('scr.nav.notFound.title')}
          hint={t('scr.nav.notFound.body')}
          actions={
            <LinkButton variant="primary" to={hrefFor('overview')} iconStart={<Icon name="overview" width={16} height={16} />}>
              {t('scr.nav.notFound.home')}
            </LinkButton>
          }
        />
        <div className="flex flex-col items-center gap-5 border-t border-hairline px-6 py-6">
          <p className="flex flex-wrap items-center justify-center gap-2 text-sm text-muted">
            {t('scr.nav.notFound.requested')}
            <bdi dir="ltr" className="mono-pill">
              {pathname}
            </bdi>
          </p>
          <nav aria-label={t('scr.nav.notFound.areas')} className="flex flex-col items-center gap-2">
            <p className="text-sm font-semibold text-muted">{t('scr.nav.notFound.areas')}</p>
            <ul className="m-0 flex list-none flex-wrap items-center justify-center gap-2 p-0">
              {areas.map((a) => (
                <li key={a.id}>
                  <LinkButton to={areaTarget(a.id, hrefFor)} size="sm" iconStart={<Icon name={a.icon} width={16} height={16} />}>
                    {t(a.key)}
                  </LinkButton>
                </li>
              ))}
            </ul>
          </nav>
          <p className="text-xs text-muted">{t('scr.nav.notFound.hint')}</p>
        </div>
      </Card>
    </PageLayout>
  );
}

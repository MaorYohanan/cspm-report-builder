import { Link } from 'react-router';
import { useI18n } from '../i18n';
import { Badge, Card } from '../kit/data';
import { loc } from '../mocks';
import { SCREEN_AREAS, screensOfArea, type OwnerArea } from '../screens/registry';
import { screenStatus, statusSummary } from '../screens/screenStatus';

const OWNER_KEY = { 'report-core': 'scr.owner.report-core', 'import-export': 'scr.owner.import-export', products: 'scr.owner.products', 'governance-admin': 'scr.owner.governance-admin' } as const satisfies Record<OwnerArea, string>;

/** `/_screens`: every registry screen by area with a link, route, owner group and a stub / built status chip. */
export function ScreensIndex() {
  const { t, n, lang } = useI18n();
  const { built, total } = statusSummary();
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 p-8">
      <header>
        <h2 className="text-2xl font-bold text-heading">{t('scr.index.title')}</h2>
        <p className="mt-1 text-md text-muted">{t('scr.index.description')}</p>
        <p className="mt-2 flex flex-wrap items-center gap-3 text-sm text-muted">
          <Badge tone={built === total ? 'success' : 'neutral'}>{t('scr.index.summary', { built: n(built), total: n(total) })}</Badge>
          <span dir="ltr">{t('scr.index.params')}</span>
        </p>
      </header>
      {SCREEN_AREAS.map((area) => {
        const screens = screensOfArea(area);
        if (screens.length === 0) return null;
        return (
          <Card key={area} title={t(`scr.area.${area}`)} actions={<span className="text-sm text-muted">{t('scr.index.areaCount', { count: n(screens.length) })}</span>} flush>
            <ul className="m-0 list-none divide-y divide-hairline p-0">
                {screens.map((s) => {
                  const status = screenStatus(s);
                  return (
                    <li key={s.id} className="flex items-center gap-4 px-5 py-3" data-screen-id={s.id}>
                      <Link to={s.path} className="min-w-0 flex-1 text-md font-semibold text-accent underline-offset-2 hover:underline">
                        {loc(s.title, lang)}
                      </Link>
                      <span className="mono-pill hidden md:inline-block">{s.path}</span>
                      <span className="w-40 shrink-0 truncate text-sm text-muted">{t(OWNER_KEY[s.owner])}</span>
                      <Badge tone={status === 'built' ? 'success' : 'neutral'} icon={status === 'built' ? 'check-circle' : 'file'}>
                        {t(status === 'built' ? 'scr.index.status.built' : 'scr.index.status.stub')}
                      </Badge>
                    </li>
                  );
                })}
            </ul>
          </Card>
        );
      })}
    </div>
  );
}

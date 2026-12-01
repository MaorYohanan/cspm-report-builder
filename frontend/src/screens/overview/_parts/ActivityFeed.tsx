import { useI18n } from '../../../i18n';
import { Card } from '../../../kit/data';
import { AppLink, Icon, type IconName } from '../../../kit/layout';
import { ACTIVITY, loc, type ActivityItem } from '../../../mocks';
import { Glyph, type GlyphName } from '../../report/_parts-import/shared/icons';
import { APP_TIME_ZONE } from '../../../lib/tz';

const KIND_ICON: Record<ActivityItem['kind'], { glyph: GlyphName } | { icon: IconName }> = {
  import: { icon: 'download' },
  publish: { icon: 'check-circle' },
  scan: { glyph: 'refresh' },
  exception: { icon: 'hourglass' },
  export: { glyph: 'archive' },
  edit: { icon: 'edit' },
};

/** Recent activity (two columns so the card is not a tall thin list). Every row links to where it happened. */
export function ActivityFeed() {
  const { t, lang, date } = useI18n();
  return (
    <Card title={t('scr.overview.activity.title')} subtitle={t('scr.overview.activity.subtitle')}>
      <ol aria-label={t('scr.overview.activity.title')} className="grid grid-cols-2 gap-x-8">
        {ACTIVITY.map((a) => {
          const spec = KIND_ICON[a.kind];
          return (
            <li key={a.id} className="border-b border-hairline last:border-b-0 nth-[7]:border-b-0">
              <AppLink to={a.href} className="group flex items-start gap-3 rounded-md py-3 outline-offset-0 hover:bg-hover">
                <span aria-hidden="true" className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-pill bg-sunken text-muted group-hover:text-heading">
                  {'glyph' in spec ? <Glyph name={spec.glyph} size={16} /> : <Icon name={spec.icon} width={16} height={16} />}
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="text-md text-ink" dir="auto">
                    {loc(a.text, lang)}
                  </span>
                  <span className="text-xs text-muted">
                    <span dir="auto">{a.actor}</span>
                    <span aria-hidden="true"> · </span>
                    <time dateTime={a.at}>{date(a.at, { dateStyle: 'medium', timeStyle: 'short', timeZone: APP_TIME_ZONE })}</time>
                  </span>
                </span>
              </AppLink>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

import { useI18n } from '../../../i18n';
import { StateBadge } from '../../../kit/data';
import { Button } from '../../../kit/forms';
import { Popover } from '../../../kit/overlays';
import { GIcon } from './common/GIcon';

const KINDS = [
  { badge: 'excluded', key: 'scr.gov-exceptions.kind.exclude.help' },
  { badge: 'acknowledged', key: 'scr.gov-exceptions.kind.acknowledge.help' },
  { badge: 'temporary', key: 'scr.gov-exceptions.kind.temporary.help' },
] as const;

/** Help popover next to the page description: what the three exception kinds mean. */
export function KindHelp() {
  const { t } = useI18n();
  return (
    <Popover
      label={t('scr.gov-exceptions.help.label')}
      title={t('scr.gov-exceptions.help.title')}
      showClose
      align="start"
      className="w-[min(92vw,400px)]"
      trigger={
        <Button variant="ghost" size="sm" iconStart={<GIcon name="info" size={16} />} className="-ms-2 text-accent">
          {t('scr.gov-exceptions.help.trigger')}
        </Button>
      }
    >
      <ul className="flex flex-col gap-3">
        {KINDS.map((k) => (
          <li key={k.badge} className="flex flex-col items-start gap-1">
            <StateBadge state={k.badge} />
            <p className="text-sm text-ink">{t(k.key)}</p>
          </li>
        ))}
      </ul>
    </Popover>
  );
}

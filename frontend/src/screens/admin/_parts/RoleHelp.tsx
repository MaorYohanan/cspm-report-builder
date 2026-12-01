import { useI18n, type MessageKey } from '../../../i18n';
import { Badge } from '../../../kit/data';
import { Button } from '../../../kit/forms';
import { Popover } from '../../../kit/overlays';
import { ROLE_INFO, loc } from '../../../mocks';
import { GIcon } from '../../governance/_parts/common/GIcon';

/** What each role may do (popover next to the add form and in the page header). */
export function RoleHelp() {
  const { t, lang } = useI18n();
  return (
    <Popover
      label={t('scr.admin-users.roles.label')}
      title={t('scr.admin-users.roles.title')}
      showClose
      className="w-[min(92vw,440px)]"
      trigger={
        <Button variant="ghost" size="sm" iconStart={<GIcon name="info" size={16} />} className="-ms-2 text-accent">
          {t('scr.admin-users.roles.trigger')}
        </Button>
      }
    >
      <ul className="flex flex-col gap-3.5">
        {ROLE_INFO.map((r) => (
          <li key={r.id} className="flex flex-col items-start gap-1">
            <Badge tone={r.id === 'admin' ? 'accent' : 'neutral'}>{loc(r.label, lang)}</Badge>
            <p className="text-sm text-ink">{loc(r.description, lang)}</p>
            <p className="text-xs text-muted">{t(`scr.admin-users.roles.${r.id}.detail` as MessageKey)}</p>
          </li>
        ))}
      </ul>
    </Popover>
  );
}

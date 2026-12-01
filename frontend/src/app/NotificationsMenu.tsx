import { useNavigate } from 'react-router';
import { useI18n } from '../i18n';
import { Icon, NotificationsBell } from '../kit/layout';
import { Button } from '../kit/forms';
import { Popover } from '../kit/overlays';
import { NOTIFICATIONS, NOW, loc, type NotificationItem } from '../mocks';
import { useShellStore } from './shellStore';

const TONE_ICON = { danger: 'alert-triangle', warning: 'alert-triangle', info: 'info', success: 'check-circle' } as const;
const TONE_CLASS = { danger: 'text-danger', warning: 'text-warning', info: 'text-info', success: 'text-success' } as const;

function Row({ item, unread, onOpen }: { item: NotificationItem; unread: boolean; onOpen: () => void }) {
  const { t, lang, rel } = useI18n();
  const hours = Math.round((Date.parse(NOW) - Date.parse(item.at)) / 3_600_000);
  const when = hours < 24 ? rel(-Math.max(hours, 1), 'hour') : rel(-Math.round(hours / 24), 'day');
  return (
    <li>
      <button type="button" onClick={onOpen} className="flex w-full items-start gap-3 rounded-md px-3 py-2.5 text-start hover:bg-hover">
        <Icon name={TONE_ICON[item.tone]} width={18} height={18} className={`mt-0.5 shrink-0 ${TONE_CLASS[item.tone]}`} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2 text-md font-semibold text-heading">
            <span className="truncate">{loc(item.title, lang)}</span>
            {unread && (
              <span className="inline-block size-2 shrink-0 rounded-pill bg-accent">
                <span className="sr-only">{t('app.notifications.unread')}</span>
              </span>
            )}
          </span>
          <span className="block text-sm text-muted">{loc(item.body, lang)}</span>
          <span className="mt-0.5 block text-xs text-subtle">{when}</span>
        </span>
      </button>
    </li>
  );
}

/** Bell with an unread badge that opens a Popover listing the fixture notifications. */
export function NotificationsMenu() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const read = useShellStore((s) => s.readNotificationIds);
  const markAll = useShellStore((s) => s.markAllNotificationsRead);
  const unread = NOTIFICATIONS.filter((n) => !read.has(n.id)).length;
  return (
    <Popover
      trigger={<NotificationsBell count={unread} />}
      label={t('app.notifications.title')}
      title={t('app.notifications.title')}
      align="end"
      className="w-[380px]"
    >
      <div className="flex flex-col gap-2">
        {NOTIFICATIONS.length === 0 ? (
          <p className="py-6 text-center text-md text-muted">{t('app.notifications.empty')}</p>
        ) : (
          <ul className="m-0 flex max-h-[360px] list-none flex-col overflow-y-auto p-0">
            {NOTIFICATIONS.map((n) => (
              <Row key={n.id} item={n} unread={!read.has(n.id)} onOpen={() => void navigate(n.href)} />
            ))}
          </ul>
        )}
        {unread > 0 && (
          <Button variant="ghost" size="sm" onClick={markAll}>
            {t('app.notifications.markAllRead')}
          </Button>
        )}
      </div>
    </Popover>
  );
}

import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useDataMode } from '../api/dataMode';
import { useI18n } from '../i18n';
import { Icon, NotificationsBell } from '../kit/layout';
import { Button } from '../kit/forms';
import { Popover } from '../kit/overlays';
import { NOW, loc, type NotificationItem } from '../mocks';
import { useLiveOverdueToast, useOverdueNotifications } from './overdueScans';
import { ScanJobsHost } from './ScanJobsHost';
import { notificationKey, useShellStore } from './shellStore';

const TONE_ICON = { danger: 'alert-triangle', warning: 'alert-triangle', info: 'info', success: 'check-circle' } as const;
const TONE_CLASS = { danger: 'text-danger', warning: 'text-warning', info: 'text-info', success: 'text-success' } as const;

function Row({ item, unread, onOpen, onToggle }: { item: NotificationItem; unread: boolean; onOpen: () => void; onToggle: () => void }) {
  const { t, lang, rel } = useI18n();
  // Mock: the fixed sample clock. Live: the real one (the item is dated at the day the scan fell due).
  const [mountedAt] = useState(() => Date.now());
  const now = useDataMode() === 'live' ? mountedAt : Date.parse(NOW);
  const hours = Math.round((now - Date.parse(item.at)) / 3_600_000);
  const when = hours < 24 ? rel(-Math.max(hours, 1), 'hour') : rel(-Math.round(hours / 24), 'day');
  const title = loc(item.title, lang);
  return (
    <li className="flex items-start gap-1 rounded-md hover:bg-hover" data-unread={unread ? 'true' : 'false'}>
      {/* The circle in front of the alert: filled = not read yet, empty = read. Clicking it flips the state without opening the alert. */}
      <button
        type="button"
        onClick={onToggle}
        role="switch"
        aria-checked={!unread}
        aria-label={`${t(unread ? 'app.notifications.markRead' : 'app.notifications.markUnread')}: ${title}`}
        title={t(unread ? 'app.notifications.markRead' : 'app.notifications.markUnread')}
        className="kit-focus mt-2.5 ms-2 grid size-6 shrink-0 place-items-center rounded-pill"
      >
        <span className={`block size-3 rounded-pill border-2 border-accent ${unread ? 'bg-accent' : 'bg-transparent'}`} />
      </button>
      <button type="button" onClick={onOpen} className="kit-focus flex min-w-0 flex-1 items-start gap-3 rounded-md py-2.5 pe-3 text-start">
        <Icon name={TONE_ICON[item.tone]} width={18} height={18} className={`mt-0.5 shrink-0 ${TONE_CLASS[item.tone]}`} />
        <span className="min-w-0 flex-1">
          <span className={`flex items-center gap-2 text-md text-heading ${unread ? 'font-semibold' : 'font-normal'}`}>
            <span className="truncate">{title}</span>
          </span>
          <span className="block text-sm text-muted">{loc(item.body, lang)}</span>
          <span className="mt-0.5 block text-xs text-subtle">{when}</span>
        </span>
      </button>
    </li>
  );
}

/** Bell with an unread badge that opens a Popover listing the overdue scans (the only notification the API can derive: BL-27). */
export function NotificationsMenu() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const read = useShellStore((s) => s.readNotificationIds);
  const markAll = useShellStore((s) => s.markAllNotificationsRead);
  const markRead = useShellStore((s) => s.markNotificationRead);
  const markUnread = useShellStore((s) => s.markNotificationUnread);
  // The same source as the sidebar badge and the Overview: the products store (overdue = due date passed since the last PUBLISHED version).
  const items = useOverdueNotifications();
  // Shell-wide monitors, mounted here because the bell is on every page: the BL-27 overdue toast and the background scan jobs.
  useLiveOverdueToast();
  const unread = items.filter((n) => !read.has(notificationKey(n))).length;
  return (
    <>
      <ScanJobsHost />
      <Popover
        trigger={<NotificationsBell count={unread} />}
        label={t('app.notifications.title')}
        title={t('app.notifications.title')}
        align="end"
        className="w-[380px]"
      >
        <div className="flex flex-col gap-2">
          <p className="px-1 text-xs text-muted">{t('app.notifications.scope')}</p>
          {items.length === 0 ? (
            <p className="py-6 text-center text-md text-muted">{t('app.notifications.empty')}</p>
          ) : (
            <ul className="m-0 flex max-h-[360px] list-none flex-col overflow-y-auto p-0">
              {items.map((n) => {
                const key = notificationKey(n);
                const isUnread = !read.has(key);
                return (
                  <Row
                    key={n.id}
                    item={n}
                    unread={isUnread}
                    onOpen={() => {
                      markRead(key); // opening an alert reads it
                      void navigate(n.href);
                    }}
                    onToggle={() => (isUnread ? markRead(key) : markUnread(key))}
                  />
                );
              })}
            </ul>
          )}
          {unread > 0 && (
            <Button variant="ghost" size="sm" onClick={() => markAll(items.map(notificationKey))}>
              {t('app.notifications.markAllRead')}
            </Button>
          )}
        </div>
      </Popover>
    </>
  );
}

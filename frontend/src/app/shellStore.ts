import { create } from 'zustand';
import { NOTIFICATIONS } from '../mocks';

/** Read state of the notification bell survives a reload (per browser). A JSON array of notification keys. */
export const NOTIF_READ_KEY = 'cspm2_notif_read';

function loadRead(): ReadonlySet<string> {
  try {
    const raw = localStorage.getItem(NOTIF_READ_KEY);
    if (raw !== null) {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) return new Set(parsed.filter((x): x is string => typeof x === 'string'));
    }
  } catch {
    /* unreadable or blocked storage: start from the fixtures */
  }
  return new Set(NOTIFICATIONS.filter((n) => n.read).map(notificationKey));
}

function saveRead(ids: ReadonlySet<string>): void {
  try {
    localStorage.setItem(NOTIF_READ_KEY, JSON.stringify([...ids]));
  } catch {
    /* quota / blocked: the state still holds for this page */
  }
}

/** UI state shared by the app chrome: command palette, shortcuts help, read state of the notifications. */
interface ShellState {
  paletteOpen: boolean;
  shortcutsOpen: boolean;
  /** Keys of the notifications that were read (see `notificationKey`). */
  readNotificationIds: ReadonlySet<string>;
  setPaletteOpen: (open: boolean) => void;
  setShortcutsOpen: (open: boolean) => void;
  /** Marks the given notifications (default: the fixture ones) as read. */
  markAllNotificationsRead: (ids?: readonly string[]) => void;
  /** Marks ONE notification as read (opening it does this). */
  markNotificationRead: (id: string) => void;
  /** Turns ONE notification back to unread (the circle in front of it). */
  markNotificationUnread: (id: string) => void;
}

export const useShellStore = create<ShellState>((set) => ({
  paletteOpen: false,
  shortcutsOpen: false,
  readNotificationIds: loadRead(),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
  markAllNotificationsRead: (ids = NOTIFICATIONS.map(notificationKey)) =>
    set((s) => {
      const next = new Set([...s.readNotificationIds, ...ids]);
      saveRead(next);
      return { readNotificationIds: next };
    }),
  markNotificationRead: (id) =>
    set((s) => {
      if (s.readNotificationIds.has(id)) return s;
      const next = new Set([...s.readNotificationIds, id]);
      saveRead(next);
      return { readNotificationIds: next };
    }),
  markNotificationUnread: (id) =>
    set((s) => {
      if (!s.readNotificationIds.has(id)) return s;
      const next = new Set([...s.readNotificationIds].filter((x) => x !== id));
      saveRead(next);
      return { readNotificationIds: next };
    }),
}));

/**
 * The key a notification is remembered by: its id AND its date, so a scan that falls overdue AGAIN after a new report (same product,
 * new due date) is unread again instead of inheriting the old "read".
 */
export function notificationKey(n: { id: string; at: string }): string {
  return `${n.id}|${n.at}`;
}

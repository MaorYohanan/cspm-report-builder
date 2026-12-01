import { create } from 'zustand';
import { NOTIFICATIONS } from '../mocks';

/** UI state shared by the app chrome: command palette, shortcuts help, read state of the notifications (mock). */
interface ShellState {
  paletteOpen: boolean;
  shortcutsOpen: boolean;
  readNotificationIds: ReadonlySet<string>;
  setPaletteOpen: (open: boolean) => void;
  setShortcutsOpen: (open: boolean) => void;
  /** Marks the given notifications (default: the fixture ones) as read. */
  markAllNotificationsRead: (ids?: readonly string[]) => void;
}

export const useShellStore = create<ShellState>((set) => ({
  paletteOpen: false,
  shortcutsOpen: false,
  readNotificationIds: new Set(NOTIFICATIONS.filter((n) => n.read).map((n) => n.id)),
  setPaletteOpen: (paletteOpen) => set({ paletteOpen }),
  setShortcutsOpen: (shortcutsOpen) => set({ shortcutsOpen }),
  markAllNotificationsRead: (ids = NOTIFICATIONS.map((n) => n.id)) => set((s) => ({ readNotificationIds: new Set([...s.readNotificationIds, ...ids]) })),
}));

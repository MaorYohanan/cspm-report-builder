import { useMemo, type ReactNode } from 'react';
import { useI18n } from '../i18n';
import { SaveStatus } from '../kit/layout';
import { REPORT } from '../mocks';
import { NotificationsMenu } from './NotificationsMenu';
import { useShellStore } from './shellStore';

export interface ShellChrome {
  onOpenPalette: () => void;
  onShowShortcuts: () => void;
  topbarSlots: { saveStatus: ReactNode; notifications: ReactNode };
}

/**
 * Everything the app shell needs from the chrome layer: palette and shortcuts openers plus the topbar slots
 * (sample save status, notifications bell with a popover). Used by the route-bound AppShell and by PageLayout.
 */
export function useShellChrome(): ShellChrome {
  const setPaletteOpen = useShellStore((s) => s.setPaletteOpen);
  const setShortcutsOpen = useShellStore((s) => s.setShortcutsOpen);
  const { date } = useI18n();
  // The mock world lives in Israel time, so the sample save time is the same on every machine.
  const savedAt = date(REPORT.savedAt, { timeStyle: 'short', timeZone: 'Asia/Jerusalem' });
  return useMemo(
    () => ({
      onOpenPalette: () => setPaletteOpen(true),
      onShowShortcuts: () => setShortcutsOpen(true),
      topbarSlots: { saveStatus: <SaveStatus state="saved" savedAt={savedAt} />, notifications: <NotificationsMenu /> },
    }),
    [setPaletteOpen, setShortcutsOpen, savedAt],
  );
}

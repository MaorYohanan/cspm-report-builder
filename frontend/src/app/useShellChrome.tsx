import { useMemo, type ReactNode } from 'react';
import { useI18n } from '../i18n';
import { REPORT } from '../mocks';
import { AiMenu } from './AiMenu';
import { ReportSaveStatus } from './ReportSaveStatus';
import { NotificationsMenu } from './NotificationsMenu';
import { useShellStore } from './shellStore';
import { APP_TIME_ZONE } from '../lib/tz';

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
  const savedAt = date(REPORT.savedAt, { timeStyle: 'short', timeZone: APP_TIME_ZONE });
  return useMemo(
    () => ({
      onOpenPalette: () => setPaletteOpen(true),
      onShowShortcuts: () => setShortcutsOpen(true),
      topbarSlots: {
        saveStatus: <ReportSaveStatus sampleTime={savedAt} />,
        // The slot next to the search: the AI model picker / "AI unavailable" state, then the bell.
        notifications: (
          <>
            <AiMenu />
            <NotificationsMenu />
          </>
        ),
      },
    }),
    [setPaletteOpen, setShortcutsOpen, savedAt],
  );
}

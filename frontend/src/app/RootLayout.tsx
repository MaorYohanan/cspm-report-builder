import { useState } from 'react';
import { Outlet } from 'react-router';
import { useHotkeys } from '../kit/forms';
import { DialogHost, ToastHost, TooltipProvider } from '../kit/overlays';
import { AppPalette } from './AppPalette';
import { ShortcutsDialog } from './ShortcutsDialog';
import { migrateLegacySidebar } from './sidebarPref';
import { useGoToShortcuts } from './useGoToShortcuts';
import { useReportStepShortcuts } from './useReportStepShortcuts';
import { useShellStore } from './shellStore';

/**
 * Root route: mounts the global hosts exactly once (tooltips, dialogs, toasts), the command palette and the shortcuts
 * help, and the `?`, G-then-O/R/P and Alt+1..4 (report step) hotkeys. Every route (app shell pages, /_kit galleries, /mock screens, login) renders inside it.
 */
export function RootLayout() {
  const setShortcutsOpen = useShellStore((s) => s.setShortcutsOpen);
  // Before any child reads the sidebar state: carry the legacy collapsed preference over once (read-only on the legacy key).
  useState(() => migrateLegacySidebar());
  useHotkeys('?', () => setShortcutsOpen(true));
  useGoToShortcuts();
  useReportStepShortcuts();
  return (
    <TooltipProvider>
      <Outlet />
      <AppPalette />
      <ShortcutsDialog />
      <DialogHost />
      <ToastHost />
    </TooltipProvider>
  );
}

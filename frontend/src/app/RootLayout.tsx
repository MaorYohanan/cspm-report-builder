import { QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { Outlet } from 'react-router';
import { DataModeProvider, useRouteDataMode } from '../api/dataMode';
import { createQueryClient } from '../api/queryClient';
import { useForbiddenRefetch } from '../api/session';
import { useHotkeys } from '../kit/forms';
import { DialogHost, ToastHost, TooltipProvider } from '../kit/overlays';
import { AppPalette } from './AppPalette';
import { ShortcutsDialog } from './ShortcutsDialog';
import { migrateLegacySidebar } from './sidebarPref';
import { useGoToShortcuts } from './useGoToShortcuts';
import { useReportStepShortcuts } from './useReportStepShortcuts';
import { useShellStore } from './shellStore';

/** Hosts and global hotkeys. A child of the providers below, so they can read the query client and the data mode. */
function GlobalHosts() {
  const setShortcutsOpen = useShellStore((s) => s.setShortcutsOpen);
  useHotkeys('?', () => setShortcutsOpen(true));
  useGoToShortcuts();
  useReportStepShortcuts();
  // A 403 from any request re-reads /api/me: roles are re-checked server-side on every request.
  useForbiddenRefetch();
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

/**
 * Root route: provides the react-query client (sane defaults: see api/queryClient.ts) and the data mode of the current route
 * (`handle: dataModeHandle(...)` in router.tsx), then mounts the global hosts exactly once (tooltips, dialogs, toasts), the
 * command palette and the shortcuts help, and the `?`, G-then-O/R/P and Alt+1..4 (report step) hotkeys. Every route (app shell
 * pages, /_kit galleries, /mock screens, live screens, login) renders inside it.
 */
export function RootLayout() {
  const [queryClient] = useState(createQueryClient);
  const mode = useRouteDataMode();
  // Before any child reads the sidebar state: carry the legacy collapsed preference over once (read-only on the legacy key).
  useState(() => migrateLegacySidebar());
  return (
    <QueryClientProvider client={queryClient}>
      <DataModeProvider mode={mode}>
        <GlobalHosts />
      </DataModeProvider>
    </QueryClientProvider>
  );
}

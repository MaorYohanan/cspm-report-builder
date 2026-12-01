import { render, type RenderResult } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router';
import { initPrefs, usePrefs, type Lang } from '../../../../lib/prefs';
import { installDomPolyfills } from '../../../../kit/forms/testUtils';
import { DialogHost, ToastHost, TooltipProvider } from '../../../../kit/overlays';
import { resetDialogs } from '../../../../kit/overlays/dialogStore';
import { toast } from '../../../../kit/overlays';

export interface ScreenRender extends RenderResult {
  user: ReturnType<typeof userEvent.setup>;
}

/**
 * Renders a screen the way the app does: a router at `route` (with `?state=` / `?role=`), the global hosts (dialogs,
 * toasts, tooltips) and the active language applied to <html lang dir>.
 */
export function renderScreen(ui: ReactElement, { route = '/', lang = 'he', advanceTimers }: { route?: string; lang?: Lang; advanceTimers?: (ms: number) => unknown } = {}): ScreenRender {
  installDomPolyfills();
  resetDialogs();
  toast.dismiss();
  usePrefs.setState({ theme: 'studio', density: 'comfortable', lang });
  initPrefs();
  const user = advanceTimers ? userEvent.setup({ advanceTimers: (ms) => void advanceTimers(ms) }) : userEvent.setup();
  return {
    ...render(
      <MemoryRouter initialEntries={[route]}>
        <TooltipProvider>
          {ui}
          <DialogHost />
          <ToastHost />
        </TooltipProvider>
      </MemoryRouter>,
    ),
    user,
  };
}

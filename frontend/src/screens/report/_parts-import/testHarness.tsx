import { act, configure, render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeAll, beforeEach } from 'vitest';
import { translate, type MessageKey, type Params } from '../../../i18n';
import { initPrefs, usePrefs, type Lang } from '../../../lib/prefs';
import { routes } from '../../../router';
import { resetReportStore } from '../../_lib';

/** jsdom lacks the pointer-capture / ResizeObserver APIs Radix needs. Call once per test file. */
export function installDom(): void {
  beforeAll(() => {
    // The first lazy route import of a file is slow under a parallel full run.
    configure({ asyncUtilTimeout: 8000 });
    Element.prototype.hasPointerCapture ??= () => false;
    Element.prototype.setPointerCapture ??= () => undefined;
    Element.prototype.releasePointerCapture ??= () => undefined;
    Element.prototype.scrollIntoView ??= () => undefined;
    globalThis.ResizeObserver ??= class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  });
  beforeEach(() => {
    localStorage.clear();
    resetReportStore();
    act(() => usePrefs.setState({ theme: 'studio', density: 'comfortable', lang: 'he' }));
    initPrefs();
  });
}

export const translator =
  (lang: Lang) =>
  (key: MessageKey, params?: Params): string =>
    translate(lang, key, params);

/** Renders the real router (all global hosts mounted) at `path` in the given language. */
export function mountScreen(path: string, lang: Lang = 'he', advanceTimers?: (ms: number) => unknown) {
  act(() => usePrefs.setState({ lang }));
  initPrefs();
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const user = advanceTimers ? userEvent.setup({ advanceTimers: (ms) => void advanceTimers(ms) }) : userEvent.setup();
  const view = render(<RouterProvider router={router} />);
  return { router, user, view, T: translator(lang) };
}

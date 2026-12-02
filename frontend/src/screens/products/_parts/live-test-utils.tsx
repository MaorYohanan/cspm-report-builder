/* eslint-disable react-refresh/only-export-components -- a test helper module: it exports setup functions, not components. */
import { act, configure, render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach } from 'vitest';
import { setWorkingReportSource } from '../../../data';
import { translate, type MessageKey, type Params } from '../../../i18n';
import { resetDialogs } from '../../../kit/overlays/dialogStore';
import { toast } from '../../../kit/overlays';
import { initPrefs, usePrefs } from '../../../lib/prefs';
import { routes } from '../../../router';
import { installFetchMock, type FetchMock, type MockRoute } from '../../../test/fetchMock';
import { liveRoutes } from '../../../test/fixtures';
import { useProductsStore } from './store';

/**
 * Shared setup of the LIVE product-page tests (versions / compare / memory / settings): every answer is a RECORDED real response of
 * the Flask API (or a hand-typed variant, commented where it is one), replayed through the local fetch mock. Call
 * `installLiveEnv()` once at the top level of a test file, then `setupLive(path, extraRoutes)` in each test.
 */
export const T = (key: MessageKey, params?: Params) => translate('en', key, params);

let api: FetchMock | undefined;

export function installLiveEnv(): void {
  beforeAll(() => {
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
    act(() => {
      usePrefs.setState({ theme: 'studio', density: 'comfortable', lang: 'en' });
      useProductsStore.getState().reset();
      setWorkingReportSource(null);
    });
    initPrefs();
  });
  afterEach(() => {
    api?.restore();
    resetDialogs();
    toast.dismiss();
    setWorkingReportSource(null);
  });
}

export function setupLive(path: string, extra: readonly MockRoute[] = []) {
  api = installFetchMock(liveRoutes({ extra }));
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const user = userEvent.setup();
  const view = render(<RouterProvider router={router} />);
  return { api, router, user, view };
}

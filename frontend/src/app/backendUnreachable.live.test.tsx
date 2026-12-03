import { act, configure, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { translate, type MessageKey } from '../i18n';
import { resetDialogs } from '../kit/overlays/dialogStore';
import { toast } from '../kit/overlays';
import { initPrefs, usePrefs } from '../lib/prefs';
import { routes } from '../router';
import { installFetchMock, type FetchMock } from '../test/fetchMock';
import { liveRoutes } from '../test/fixtures';
import { useProductsStore } from '../screens/products/_parts/store';

/*
 * Reported by the user (2026-12-02): with no backend behind the dev proxy every page showed "502" and the profile menu looked like a
 * viewer. A failed session request must be said out loud and must never present a made-up role.
 */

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

const T = (key: MessageKey) => translate('en', key);
let api: FetchMock;

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('products-view-mode', 'grid'); // the table is the default view; this test looks for the cards
  act(() => {
    usePrefs.setState({ theme: 'studio', density: 'comfortable', lang: 'en' });
    useProductsStore.getState().reset();
  });
  initPrefs();
});

afterEach(() => {
  api?.restore();
  resetDialogs();
  toast.dismiss();
});

describe('live mode with the backend unreachable', () => {
  it('shows the "server not reachable" banner with Retry and no role label (no fake viewer)', async () => {
    // A dead proxy answers 502 to everything, including the session request.
    api = installFetchMock([{ url: /^\/api\//, status: 502, body: '' }, ...liveRoutes()]);
    render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/products'] })} />);
    const banner = await screen.findByTestId('backend-unreachable');
    expect(banner).toHaveTextContent(T('scr.session.offline.title'));
    expect(within(banner).getByRole('button', { name: T('scr.session.offline.retry') })).toBeInTheDocument();
    expect(screen.getByText(T('scr.session.offline.name'))).toBeInTheDocument();
    // The role is unknown, so neither the guest label nor a role name is claimed.
    expect(screen.queryByText(/^Viewer$/)).toBeNull();
    expect(screen.queryByText(/^Administrator$/)).toBeNull();
  });

  it('no banner when the session answers (OAuth off = open = admin)', async () => {
    api = installFetchMock(liveRoutes());
    render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/products'] })} />);
    await screen.findByRole('list', { name: translate('en', 'scr.products-registry.gridLabel') });
    await waitFor(() => expect(screen.queryByTestId('backend-unreachable')).toBeNull());
  });
});

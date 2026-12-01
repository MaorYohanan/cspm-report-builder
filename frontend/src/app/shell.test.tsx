import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { initPrefs, usePrefs } from '../lib/prefs';
import { NOTIFICATIONS, PALETTE_ENTRIES, SHORTCUTS } from '../mocks';
import { routes } from '../router';
import { SCREENS } from '../screens/registry';
import { useShellStore } from './shellStore';

beforeAll(() => {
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
    usePrefs.setState({ theme: 'studio', density: 'comfortable', lang: 'he' });
    useShellStore.setState({ paletteOpen: false, shortcutsOpen: false, readNotificationIds: new Set(NOTIFICATIONS.filter((n) => n.read).map((n) => n.id)) });
  });
  initPrefs();
});

function setup(path: string) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(<RouterProvider router={router} />);
  return router;
}

describe('global shell wiring', () => {
  it('shows the search trigger in the topbar and opens the palette from it and from Ctrl+K', async () => {
    const user = userEvent.setup();
    setup('/mock/report/findings');
    // Lazy screens load on first visit: give a loaded CI machine more than the 1 s default.
    const trigger = await screen.findByRole('button', { name: /חיפוש או פקודה/ }, { timeout: 8000 });
    expect(trigger).toBeVisible();
    await user.click(trigger);
    const palette = await screen.findByRole('dialog', { name: 'לוח פקודות' });
    expect(within(palette).getByPlaceholderText('חיפוש עמודים, ממצאים ופעולות…')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'לוח פקודות' })).toBeNull());
    await user.keyboard('{Control>}k{/Control}');
    expect(await screen.findByRole('dialog', { name: 'לוח פקודות' })).toBeInTheDocument();
  });

  it('palette items come from the fixtures and navigate on select', async () => {
    const user = userEvent.setup();
    const router = setup('/mock/overview/dashboard');
    await user.click(await screen.findByRole('button', { name: /חיפוש או פקודה/ }));
    const palette = await screen.findByRole('dialog', { name: 'לוח פקודות' });
    const options = within(palette).getAllByRole('option');
    // every registry page (the auth pages are not palette targets) + the fixture actions, products and findings
    expect(options.length).toBe(PALETTE_ENTRIES.filter((e) => e.group !== 'pages').length + SCREENS.filter((s) => s.area !== 'auth').length + 4); // + the four "Go to step" items
    // finding entries render the finding id as a code pill
    expect(within(palette).getByText('EAPM-003')).toBeInTheDocument();
    await user.click(within(palette).getByRole('option', { name: /^ספרייה/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/mock/library/files'));
  });

  it('palette labels follow the language (English)', async () => {
    act(() => usePrefs.setState({ lang: 'en' }));
    initPrefs();
    const user = userEvent.setup();
    setup('/mock/overview/dashboard');
    await user.click(await screen.findByRole('button', { name: /search or run a command/i }));
    const palette = await screen.findByRole('dialog');
    expect(within(palette).getByRole('option', { name: /^Library/ })).toBeInTheDocument();
  });

  it('shows the notification bell with the unread count and a popover listing the fixtures', async () => {
    const user = userEvent.setup();
    setup('/mock/overview/dashboard');
    const unread = NOTIFICATIONS.filter((n) => !n.read).length;
    const bell = await screen.findByRole('button', { name: new RegExp(`התראות: ${unread} חדשות`) });
    await user.click(bell);
    const pop = await screen.findByRole('dialog', { name: 'התראות' });
    expect(within(pop).getAllByRole('listitem')).toHaveLength(NOTIFICATIONS.length);
    await user.click(within(pop).getByRole('button', { name: 'סימון הכול כנקרא' }));
    expect(await screen.findByRole('button', { name: 'התראות' })).toBeInTheDocument();
  });

  it('opens the shortcuts help from the profile menu with the fixture list', async () => {
    const user = userEvent.setup();
    setup('/mock/overview/dashboard');
    await user.click(await screen.findByRole('button', { name: /דנה כהן/ }));
    await user.click(await screen.findByRole('menuitem', { name: /קיצורי מקלדת/ }));
    const dialog = await screen.findByRole('dialog', { name: 'קיצורי מקלדת' });
    expect(within(dialog).getAllByRole('listitem')).toHaveLength(SHORTCUTS.length + 4); // + Alt+1..4
  });

  it('opens the shortcuts help with the ? key', async () => {
    const user = userEvent.setup();
    setup('/mock/overview/dashboard');
    await screen.findByRole('button', { name: /חיפוש או פקודה/ });
    await user.keyboard('?');
    expect(await screen.findByRole('dialog', { name: 'קיצורי מקלדת' })).toBeInTheDocument();
  });

  it('marks the active sidebar item from the route (report area on the findings screen) and links to /mock', async () => {
    setup('/mock/report/findings');
    const nav = await screen.findByRole('navigation', { name: 'ניווט ראשי' });
    expect(within(nav).getByRole('link', { name: /דוח נוכחי/ })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: /סקירה/ })).not.toHaveAttribute('aria-current');
    expect(within(nav).getByRole('link', { name: /מוצרים/ })).toHaveAttribute('href', '/mock/products/registry');
  });

  it('renders the 4-step report stepper on report screens and none on products', async () => {
    setup('/mock/report/review');
    const stepper = await screen.findByRole('navigation', { name: 'שלבי הדוח' }, { timeout: 8000 });
    expect(within(stepper).getAllByRole('listitem')).toHaveLength(4);
    expect(within(stepper).getByRole('link', { name: /סקירה/ })).toHaveAttribute('aria-current', 'step');
  });

  it('login and access-denied render without the app shell', async () => {
    setup('/mock/auth/login');
    // Login is a built screen now (no longer a stub body): it must expose one h1 and no shell chrome.
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(screen.queryByTestId('stub-body')).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'ניווט ראשי' })).toBeNull();
    expect(screen.queryByRole('button', { name: /חיפוש או פקודה/ })).toBeNull();
  });

  it('the screens index lists every screen and every screen is built (no stub chips left)', async () => {
    setup('/_screens');
    expect(await screen.findByRole('heading', { name: 'אינדקס מסכים', level: 2 }, { timeout: 8000 })).toBeInTheDocument();
    await waitFor(() => expect(document.querySelectorAll('[data-screen-id]').length).toBe(23));
    // 'שלד' is the stub chip label; Phase 2 finished, so none may remain.
    expect(screen.queryAllByText('שלד').length).toBe(0);
  });
});

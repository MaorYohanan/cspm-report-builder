import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AI_DEFAULT_MODEL, AI_MODEL_STORAGE_KEY, AI_MODELS, useAiSettings } from '../lib/aiSettings';
import { initPrefs, usePrefs } from '../lib/prefs';
import { NOTIFICATIONS, PALETTE_ENTRIES, SHORTCUTS, TODAY, countByScanStatus } from '../mocks';
import { overdueNotificationsFrom } from '../mocks/shell';
import { notificationKey } from './shellStore';
import { routes } from '../router';
import { pipelineRowsFrom } from '../screens/overview/_parts/pipelineRows';
import { useProductsStore } from '../screens/products/_parts/store';
import { SCREENS } from '../screens/registry';
import { SIDEBAR_KEY, migrateLegacySidebar } from './sidebarPref';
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
    useShellStore.setState({ paletteOpen: false, shortcutsOpen: false, readNotificationIds: new Set(NOTIFICATIONS.filter((n) => n.read).map(notificationKey)) });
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

  it('each alert has a circle (filled = unread, empty = read) that flips it; opening an alert reads it; the state is remembered', async () => {
    localStorage.removeItem('cspm2_notif_read');
    useShellStore.setState({ readNotificationIds: new Set() }); // everything unread
    const user = userEvent.setup();
    setup('/mock/overview/dashboard');
    const total = NOTIFICATIONS.length;
    await user.click(await screen.findByRole('button', { name: new RegExp(`התראות: ${total} חדשות`) }));
    const pop = await screen.findByRole('dialog', { name: 'התראות' });
    const rows = () => within(pop).getAllByRole('listitem');
    expect(rows().every((r) => r.getAttribute('data-unread') === 'true')).toBe(true);
    // the circle of the first alert marks it read (and does not open it)
    await user.click(within(rows()[0]!).getByRole('switch', { name: /סימון כנקרא/ }));
    expect(rows()[0]!.getAttribute('data-unread')).toBe('false');
    expect(await screen.findByRole('button', { name: new RegExp(`התראות: ${total - 1} חדשות`) })).toBeInTheDocument();
    // ... and flips it back to unread
    await user.click(within(rows()[0]!).getByRole('switch', { name: /סימון כלא נקרא/ }));
    expect(rows()[0]!.getAttribute('data-unread')).toBe('true');
    // clicking the alert itself reads it
    await user.click(within(rows()[1]!).getAllByRole('button')[1]!);
    expect(JSON.parse(localStorage.getItem('cspm2_notif_read') ?? '[]')).toHaveLength(1);
    // "mark all as read" reads the rest; the choice is stored for the next visit
    const again = await screen.findByRole('dialog', { name: 'התראות' });
    const markAll = within(again).queryByRole('button', { name: 'סימון הכול כנקרא' });
    if (markAll) await user.click(markAll);
    expect(JSON.parse(localStorage.getItem('cspm2_notif_read') ?? '[]')).toHaveLength(total);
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

describe('AI settings in the shell (parity E12)', () => {
  beforeEach(() => {
    act(() => useAiSettings.setState({ aiEnabled: true, model: AI_DEFAULT_MODEL }));
  });

  it('offers the model picker from the topbar, bound to useAiSettings and persisted under the legacy key cspm.aiModel', async () => {
    act(() => usePrefs.setState({ lang: 'en' }));
    initPrefs();
    const user = userEvent.setup();
    setup('/mock/overview/dashboard');
    const trigger = await screen.findByTestId('ai-trigger');
    expect(trigger).toHaveTextContent(`AI: ${AI_DEFAULT_MODEL}`);
    await user.click(trigger);
    const pop = await screen.findByRole('dialog', { name: 'AI model' });
    const radios = within(pop).getAllByRole('radio');
    expect(radios.map((r) => r.getAttribute('value'))).toEqual([...AI_MODELS]);
    expect(radios[0]).toBeChecked();
    await user.click(radios[1] as HTMLElement);
    expect(useAiSettings.getState().model).toBe(AI_MODELS[1]);
    expect(localStorage.getItem(AI_MODEL_STORAGE_KEY)).toBe(AI_MODELS[1]);
    expect(screen.getByTestId('ai-trigger')).toHaveTextContent(`AI: ${AI_MODELS[1]}`);
  });

  it('shows a visible "AI unavailable" state (and no model list) when the server has AI off (?ai=off)', async () => {
    act(() => {
      usePrefs.setState({ lang: 'en' });
      useAiSettings.setState({ aiEnabled: false });
    });
    initPrefs();
    const user = userEvent.setup();
    setup('/mock/overview/dashboard');
    const trigger = await screen.findByTestId('ai-trigger');
    expect(trigger).toHaveTextContent('AI unavailable');
    await user.click(trigger);
    const pop = await screen.findByRole('dialog', { name: 'AI model' });
    expect(within(pop).queryAllByRole('radio')).toHaveLength(0);
    expect(within(pop).getByRole('status')).toHaveTextContent(/turned off on this server/);
  });
});

describe('overdue scans: bell and sidebar badge read the products store', () => {
  const overdueOf = () => countByScanStatus(pipelineRowsFrom(useProductsStore.getState().products, useProductsStore.getState().versions)).overdue;

  beforeEach(() => {
    act(() => useProductsStore.getState().reset());
  });

  it('the nav badge equals the store-derived overdue count and drops when a product is published (not the static fixtures)', async () => {
    act(() => usePrefs.setState({ lang: 'en' }));
    initPrefs();
    setup('/mock/overview/dashboard');
    const nav = await screen.findByRole('navigation', { name: 'Main navigation' });
    const before = overdueOf();
    expect(before).toBeGreaterThan(0);
    expect(within(nav).getByText(`${before} overdue scans`)).toBeInTheDocument();
    // publish a version of an overdue product: its last PUBLISHED date becomes today, so it is no longer overdue
    const overdueRow = pipelineRowsFrom(useProductsStore.getState().products, useProductsStore.getState().versions).find((r) => r.status === 'overdue');
    act(() => useProductsStore.setState((s) => ({ products: s.products.map((p) => (p.id === overdueRow?.productId ? { ...p, lastPublishedAt: TODAY } : p)) })));
    expect(overdueOf()).toBe(before - 1);
    if (before - 1 > 0) expect(await within(nav).findByText(`${before - 1} overdue scans`)).toBeInTheDocument();
    else expect(within(nav).queryByText(/overdue scans/)).toBeNull();
  });

  it('the bell lists exactly the overdue scans of the store and says it shows nothing else', async () => {
    act(() => usePrefs.setState({ lang: 'en' }));
    initPrefs();
    const user = userEvent.setup();
    setup('/mock/overview/dashboard');
    const items = overdueNotificationsFrom(pipelineRowsFrom(useProductsStore.getState().products, useProductsStore.getState().versions));
    expect(items.length).toBe(NOTIFICATIONS.length);
    await user.click(await screen.findByRole('button', { name: /Notifications/ }));
    const pop = await screen.findByRole('dialog', { name: 'Notifications' });
    expect(within(pop).getByText('The bell shows only scans that are overdue.')).toBeInTheDocument();
    expect(within(pop).getAllByRole('listitem')).toHaveLength(items.length);
    expect(within(pop).getAllByText(/^Scan overdue:/)).toHaveLength(items.length);
  });
});

describe('shortcuts help', () => {
  it('lists Ctrl+V and the arrow-key tab navigation, and warns that Alt+digit can collide with browser tab switching', async () => {
    act(() => usePrefs.setState({ lang: 'en' }));
    initPrefs();
    const user = userEvent.setup();
    setup('/mock/overview/dashboard');
    await screen.findByRole('button', { name: /search or run a command/i });
    await user.keyboard('?');
    const dialog = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
    expect(within(dialog).getByText('Paste an evidence image from the clipboard')).toBeInTheDocument();
    expect(within(dialog).getByText('Move between the finding detail tabs')).toBeInTheDocument();
    expect(within(dialog).getByText(/Alt\+1 to Alt\+4 can collide with the browser's tab switching on Linux/)).toBeInTheDocument();
  });
});

describe('legacy sidebar preference (cspm_sidebar_collapsed)', () => {
  const fake = (init: Record<string, string>) => {
    const data = { ...init };
    return { data, getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v) };
  };

  it('is carried over once when the new key was never written, and only read on the legacy key', () => {
    const s = fake({ cspm_sidebar_collapsed: 'true' });
    expect(migrateLegacySidebar(s)).toBe('collapsed');
    expect(s.data[SIDEBAR_KEY]).toBe('collapsed');
    expect(s.data.cspm_sidebar_collapsed).toBe('true'); // the legacy UI runs side by side: never changed
    expect(migrateLegacySidebar(s)).toBeNull(); // idempotent
  });

  it('never overrides an own value and ignores an expanded or missing legacy value', () => {
    expect(migrateLegacySidebar(fake({ cspm_sidebar_collapsed: 'true', [SIDEBAR_KEY]: 'open' }))).toBeNull();
    const expanded = fake({ cspm_sidebar_collapsed: 'false' });
    expect(migrateLegacySidebar(expanded)).toBeNull();
    expect(expanded.data[SIDEBAR_KEY]).toBeUndefined();
    expect(migrateLegacySidebar(fake({}))).toBeNull();
    expect(migrateLegacySidebar(null)).toBeNull();
  });
});

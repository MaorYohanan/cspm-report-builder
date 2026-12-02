import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, MemoryRouter, RouterProvider } from 'react-router';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { initPrefs, usePrefs } from '../../lib/prefs';
import { RootLayout } from '../../app/RootLayout';
import { AppShell as RouteShell } from '../../components/AppShell';
import { Placeholder } from '../../pages/Placeholder';
import { AppShellLayout } from './AppShell';
import type { SidebarItem } from './Sidebar';

// jsdom lacks a few DOM APIs Radix menus rely on.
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

/**
 * The kit shell wiring is tested on its own placeholder routes: the app's real routes ('/', '/products', ...) render screens
 * with their own page layout (live data) and are covered by the screen and navigation tests.
 */
const shellRoutes = [
  {
    element: <RootLayout />,
    children: [
      {
        element: <RouteShell />,
        children: [
          { path: '/', element: <Placeholder k="overview.placeholder" /> },
          ...['products', 'governance', 'library', 'admin'].map((path) => ({ path, element: <Placeholder k="overview.placeholder" /> })),
        ],
      },
    ],
  },
];

function setup(path = '/') {
  const router = createMemoryRouter(shellRoutes, { initialEntries: [path] });
  render(<RouterProvider router={router} />);
}

async function openProfileMenu() {
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: /משתמש|User/ }));
  return user;
}

describe('AppShell (route-bound)', () => {
  beforeEach(() => {
    localStorage.clear();
    act(() => {
      usePrefs.setState({ theme: 'light', density: 'comfortable', lang: 'he' });
    });
    initPrefs();
  });

  it('renders the six navigation items in Hebrew inside an RTL document', async () => {
    setup();
    const nav = await screen.findByRole('navigation', { name: 'ניווט ראשי' });
    expect(nav.querySelectorAll('a')).toHaveLength(6);
    expect(screen.getByRole('link', { name: 'דוח נוכחי' })).toBeInTheDocument();
    expect(document.documentElement.dir).toBe('rtl');
    expect(document.documentElement.dataset.theme).toBe('light');
  });

  it('marks the current route with aria-current and moves it on navigation', async () => {
    setup('/products');
    const nav = await screen.findByRole('navigation', { name: 'ניווט ראשי' });
    expect(within(nav).getByRole('link', { name: 'מוצרים' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'סקירה' })).not.toHaveAttribute('aria-current');
    await userEvent.click(within(nav).getByRole('link', { name: 'ספרייה' }));
    expect(within(nav).getByRole('link', { name: 'ספרייה' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('heading', { level: 1, name: 'ספרייה' })).toBeInTheDocument();
  });

  it('collapses to an icon rail and remembers it', async () => {
    setup();
    const user = userEvent.setup();
    const toggle = await screen.findByRole('button', { name: 'כיווץ סרגל הצד' });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await user.click(toggle);
    const expand = screen.getByRole('button', { name: 'הרחבת סרגל הצד' });
    expect(expand).toHaveAttribute('aria-expanded', 'false');
    expect(localStorage.getItem('cspm2_sidebar')).toBe('collapsed');
    // links stay reachable by name while collapsed
    expect(screen.getByRole('link', { name: 'דוח נוכחי' })).toBeInTheDocument();
  });

  it('profile menu changes language, theme and density in the real prefs store', async () => {
    setup();
    let user = await openProfileMenu();
    await user.click(await screen.findByRole('menuitemradio', { name: 'English' }));
    expect(await screen.findByRole('link', { name: 'Current report' })).toBeInTheDocument();
    expect(document.documentElement.lang).toBe('en');
    expect(document.documentElement.dir).toBe('ltr');
    expect(localStorage.getItem('cspm2_lang')).toBe('en');

    user = await openProfileMenu();
    await user.click(await screen.findByRole('menuitemradio', { name: 'Dark' }));
    expect(document.documentElement.dataset.theme).toBe('dark');

    user = await openProfileMenu();
    await user.click(await screen.findByRole('menuitemradio', { name: 'Compact' }));
    expect(document.documentElement.dataset.density).toBe('compact');
  });
});

const ITEMS: SidebarItem[] = [
  { id: 'a', to: '/', label: 'Overview', icon: 'overview', end: true, badge: { value: 2, tone: 'danger', label: '2 overdue scans' } },
  { id: 'b', to: '/report', label: 'Report', icon: 'report' },
  { id: 'admin', to: '/admin', label: 'Admin', icon: 'admin', adminOnly: true, pinned: true },
];

function layout(isAdmin: boolean, onOpenPalette?: () => void) {
  render(
    <MemoryRouter>
      <AppShellLayout
        navItems={ITEMS}
        isAdmin={isAdmin}
        collapsed={false}
        onCollapsedChange={() => undefined}
        profile={{ name: 'Dana Cohen' }}
        topbar={{ title: 'Title' }}
        {...(onOpenPalette ? { onOpenPalette } : {})}
      />
    </MemoryRouter>,
  );
}

describe('AppShellLayout', () => {
  beforeEach(() => {
    act(() => {
      usePrefs.setState({ lang: 'en' });
    });
  });

  it('hides admin-only items for non-admins and shows them for admins', () => {
    layout(false);
    expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument();
    expect(within(screen.getByRole('navigation')).getAllByRole('link')).toHaveLength(2);
  });

  it('shows admin items pinned for admins', () => {
    layout(true);
    expect(screen.getByRole('link', { name: 'Admin' })).toBeInTheDocument();
  });

  it('speaks the badge meaning, not just the number', () => {
    layout(true);
    expect(screen.getByRole('link', { name: /Overview.*2 overdue scans/ })).toBeInTheDocument();
  });

  it('opens the palette from the search trigger and with Ctrl+K', async () => {
    const open = vi.fn();
    layout(true, open);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Search or run a command/ }));
    expect(open).toHaveBeenCalledTimes(1);
    await user.keyboard('{Control>}k{/Control}');
    expect(open).toHaveBeenCalledTimes(2);
  });
  describe('scrolling (page never scrolls away to a blank area)', () => {
    it('makes the content scroller the containing block and stops scroll chaining to the page', () => {
      layout(true);
      const main = screen.getByRole('main');
      // `relative`: a visually hidden (position:absolute) input inside the content can no longer stretch the document.
      expect(main).toHaveClass('relative', 'overflow-auto', 'overscroll-contain');
    });

    it('forwards the wheel from the sidebar and the topbar to the content area', () => {
      layout(true);
      const main = screen.getByRole('main');
      main.scrollBy = vi.fn();
      fireEvent.wheel(screen.getByRole('navigation'), { deltaY: 120 });
      expect(main.scrollBy).toHaveBeenLastCalledWith({ top: 120 });
      fireEvent.wheel(screen.getByRole('banner'), { deltaY: -60 });
      expect(main.scrollBy).toHaveBeenLastCalledWith({ top: -60 });
    });

    it('does not forward when the wheel happens in the content, is a zoom gesture, or is mostly horizontal', () => {
      layout(true);
      const main = screen.getByRole('main');
      main.scrollBy = vi.fn();
      fireEvent.wheel(main, { deltaY: 120 });
      fireEvent.wheel(screen.getByRole('navigation'), { deltaY: 120, ctrlKey: true });
      fireEvent.wheel(screen.getByRole('navigation'), { deltaY: 10, deltaX: 90 });
      expect(main.scrollBy).not.toHaveBeenCalled();
    });
  });
});

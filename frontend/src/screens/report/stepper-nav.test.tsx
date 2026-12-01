import { act, cleanup, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useShellStore } from '../../app/shellStore';
import { installDomPolyfills } from '../../kit/forms/testUtils';
import { keepParamsRouter } from '../../kit/layout';
import { initPrefs, usePrefs, type Lang } from '../../lib/prefs';
import { routes } from '../../router';
import { resetReportStore } from '../_lib';

/*
 * The report-step navigation: slim step strip, sticky Back / Next bar, step menu in the breadcrumb, Alt+1..4, one
 * content-width rule. See .plan/ui-upgrade/navigation-map.md ("Current report"). Layout geometry (container edges at 1440
 * and 1600, heights) is measured in a real browser by .plan/ui-upgrade/phase2/revision1/stepper/shoot.mjs; here the
 * contract is structural: landmarks, links, aria, labels, params, keys.
 */

beforeAll(() => {
  // Lazy route modules compile on first use under a parallel full run (every report step imports the report card).
  configure({ asyncUtilTimeout: 20_000 });
  installDomPolyfills();
});
beforeEach(() => {
  act(() => useShellStore.setState({ paletteOpen: false, shortcutsOpen: false }));
});
afterEach(() => cleanup());

type Router = ReturnType<typeof keepParamsRouter<ReturnType<typeof createMemoryRouter>>>;
function setup(url: string, lang: Lang = 'en') {
  localStorage.clear();
  sessionStorage.clear();
  resetReportStore();
  act(() => {
    usePrefs.setState({ theme: 'light', density: 'comfortable', lang });
    useShellStore.setState({ paletteOpen: false, shortcutsOpen: false });
  });
  initPrefs();
  const router: Router = keepParamsRouter(createMemoryRouter(routes, { initialEntries: [url] }));
  const user = userEvent.setup();
  render(<RouterProvider router={router} />);
  return { router, user };
}
const ready = async () => {
  await screen.findByRole('heading', { level: 1, hidden: true }, { timeout: 20_000 });
};
const at = (r: Router) => r.state.location.pathname + r.state.location.search;
const strip = (name = 'Report steps') => screen.getByRole('navigation', { name });
const bar = (name = 'Step navigation') => screen.getByRole('navigation', { name });
const PATHS = ['/mock/report/details', '/mock/report/findings', '/mock/report/review', '/mock/report/export'];

describe('slim step strip', () => {
  it('four full-height links in order, aria-current on the page, a status marker each, and the "n/4 ready" summary', async () => {
    setup('/mock/report/export');
    await ready();
    const links = within(strip()).getAllByRole('link');
    expect(links.map((l) => l.getAttribute('href'))).toEqual(PATHS);
    expect(links.filter((l) => l.getAttribute('aria-current') === 'step')).toHaveLength(1);
    expect(links[3]).toHaveAttribute('aria-current', 'step');
    // done check / needs attention with its count / not started: spoken and drawn, never colour-only
    const markers = links.map((l) => l.querySelector('[data-marker]')?.getAttribute('data-marker'));
    expect(markers).toEqual(['attention', 'attention', 'attention', 'current']);
    expect(links[0]).toHaveTextContent('2 fields missing');
    expect(links[1]).toHaveTextContent('7 pending');
    expect(links[2]).toHaveTextContent('One warning');
    expect(links[1]!.querySelector('[data-marker] bdi')).toHaveTextContent('7');
    expect(within(strip()).getByTestId('stepper-summary')).toHaveTextContent('0/4 ready');
    // the whole strip is ONE slim row
    expect(strip().className).toContain('h-11');
  });

  it('a not-started step is still a link and says so', async () => {
    setup('/mock/report/details');
    await ready();
    const exportLink = within(strip()).getByRole('link', { name: /Export.*Not started/ });
    expect(exportLink).toHaveAttribute('href', '/mock/report/export');
    expect(exportLink.querySelector('[data-marker]')).toHaveAttribute('data-marker', 'todo');
  });

  it('the Wiz import side page marks Findings as the parent step', async () => {
    setup('/mock/report/wiz-import');
    await ready();
    const current = within(strip()).getAllByRole('link').filter((l) => l.getAttribute('aria-current') === 'step');
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveTextContent('Findings');
  });

  it('arrow keys move focus between the tabs (LTR: Right = next), Home / End jump', async () => {
    const { user } = setup('/mock/report/details', 'en');
    await ready();
    const links = within(strip()).getAllByRole('link');
    links[0]!.focus();
    await user.keyboard('{ArrowRight}');
    expect(links[1]).toHaveFocus();
    await user.keyboard('{ArrowRight}{ArrowRight}{ArrowRight}');
    expect(links[3]).toHaveFocus(); // stops at the end
    await user.keyboard('{ArrowLeft}');
    expect(links[2]).toHaveFocus();
    await user.keyboard('{Home}');
    expect(links[0]).toHaveFocus();
    await user.keyboard('{End}');
    expect(links[3]).toHaveFocus();
  });

  it('arrow keys are mirrored in RTL (Left = next step)', async () => {
    const { user } = setup('/mock/report/details', 'he');
    await ready();
    const links = within(strip('שלבי הדוח')).getAllByRole('link');
    links[0]!.focus();
    await user.keyboard('{ArrowLeft}');
    expect(links[1]).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(links[0]).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    expect(links[0]).toHaveFocus(); // stops at the start
  });
});

describe('Alt+1..4', () => {
  it.each([
    ['1', '/mock/report/details'],
    ['2', '/mock/report/findings'],
    ['3', '/mock/report/review'],
    ['4', '/mock/report/export'],
  ])('Alt+%s goes to %s from anywhere and keeps ?role', async (digit, path) => {
    const { user, router } = setup('/mock/overview/dashboard?role=editor');
    await ready();
    await user.keyboard(`{Alt>}${digit}{/Alt}`);
    await waitFor(() => expect(router.state.location.pathname).toBe(path));
    expect(router.state.location.search).toContain('role=editor');
  });

  it('is ignored while typing in a field and does nothing without Alt', async () => {
    const { user, router } = setup('/mock/report/details');
    await ready();
    const field = (await screen.findAllByRole('textbox'))[0]!;
    await user.click(field);
    await user.keyboard('{Alt>}3{/Alt}');
    expect(router.state.location.pathname).toBe('/mock/report/details');
    (document.activeElement as HTMLElement).blur();
    await user.keyboard('3');
    expect(router.state.location.pathname).toBe('/mock/report/details');
  });

  it('is not active on the sign-in pages', async () => {
    const { user, router } = setup('/mock/auth/login');
    await ready();
    await user.keyboard('{Alt>}2{/Alt}');
    expect(router.state.location.pathname).toBe('/mock/auth/login');
  });

  it('is listed in the shortcuts help and as "Go to step" items in the command palette', async () => {
    const { user } = setup('/mock/overview/dashboard');
    await ready();
    await user.keyboard('?');
    const help = await screen.findByRole('dialog', { name: 'Keyboard shortcuts' });
    for (const [i, step] of ['Details', 'Findings', 'Review', 'Export'].entries()) {
      const row = within(help).getByText(`Go to step ${i + 1}: ${step}`).closest('li')!;
      expect(within(row).getByText('Alt')).toBeInTheDocument();
      expect(within(row).getByText(String(i + 1))).toBeInTheDocument();
    }
    await user.keyboard('{Escape}');
    await user.keyboard('{Control>}k{/Control}');
    const palette = await screen.findByRole('dialog', { name: /search or run a command|command/i });
    expect(within(palette).getByRole('option', { name: /Go to step 3: Review/ })).toBeInTheDocument();
    expect(within(palette).getAllByRole('option', { name: /Go to step \d/ })).toHaveLength(4);
  });
});

describe('sticky Back / Next bar', () => {
  const label = (el: HTMLElement) => el.textContent?.replace(/\s+/g, ' ').trim();

  it('Details: no Back, Next goes to Findings and says what waits there', async () => {
    setup('/mock/report/details');
    await ready();
    const links = within(bar()).getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(label(links[0]!)).toBe('Next: Findings (7 pending)');
    expect(links[0]).toHaveAttribute('href', '/mock/report/findings');
  });

  it('Findings: Back to Details, Next to Review with its warnings', async () => {
    setup('/mock/report/findings');
    await ready();
    const links = within(bar()).getAllByRole('link');
    expect(links.map(label)).toEqual(['Back: Details', 'Next: Review (One warning)']);
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/mock/report/details', '/mock/report/review']);
  });

  it('Review: Back to Findings, Next to Export (not started)', async () => {
    setup('/mock/report/review');
    await ready();
    const links = within(bar()).getAllByRole('link');
    expect(links.map(label)).toEqual(['Back: Findings', 'Next: Export (Not started)']);
  });

  it('Export (last step): Back stays, the primary action saves as a product version and scrolls to that card', async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const { user, router } = setup('/mock/report/export');
    await ready();
    expect(within(bar()).getAllByRole('link').map(label)).toEqual(['Back: Review']);
    const save = within(bar()).getByRole('button', { name: 'Save as product version' });
    await user.click(save);
    expect(scroll).toHaveBeenCalled();
    expect(document.getElementById('save-version')).toHaveFocus();
    expect(router.state.location.pathname).toBe('/mock/report/export'); // no new behaviour: it only brings the card into view
  });

  it('Wiz import: only "Back to findings", no Next', async () => {
    setup('/mock/report/wiz-import');
    await ready();
    const links = within(bar()).getAllByRole('link');
    expect(links.map(label)).toEqual(['Back to findings']);
    expect(links[0]).toHaveAttribute('href', '/mock/report/findings');
    expect(within(bar()).queryByRole('button')).toBeNull();
  });

  it('the pages no longer repeat Back / Continue / Back to findings in their headers', async () => {
    setup('/mock/report/review');
    await ready();
    expect(screen.queryAllByRole('link', { name: /Back to findings|Continue to Export/ })).toHaveLength(0);
  });

  it('keeps ?role and ?state on every bar link and the bar works for viewers and read-only', async () => {
    setup('/mock/report/findings?role=viewer&state=readonly');
    await ready();
    const links = within(bar()).getAllByRole('link');
    expect(links).toHaveLength(2);
    for (const l of links) expect(l.getAttribute('href')).toMatch(/role=viewer/);
    for (const l of links) expect(l.getAttribute('href')).toMatch(/state=readonly/);
  });

  it('Back / Next navigate', async () => {
    const { user, router } = setup('/mock/report/findings?role=editor');
    await ready();
    await user.click(within(bar()).getByRole('link', { name: /^Next: Review/ }));
    await waitFor(() => expect(at(router)).toBe('/mock/report/review?role=editor'));
    await user.click(await screen.findByRole('link', { name: /^Back: Findings/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/mock/report/findings'));
  });

  it('Hebrew labels, destination hint included', async () => {
    setup('/mock/report/findings', 'he');
    await ready();
    const links = within(bar('ניווט בין השלבים')).getAllByRole('link');
    expect(links.map(label)).toEqual(['חזרה: פרטים', 'הבא: סקירה (אזהרה אחת)']);
  });

  it('the bar is the LAST thing of the page column (in flow: content can never hide under it) and main keeps scroll padding', async () => {
    setup('/mock/report/review');
    await ready();
    const bottom = screen.getByTestId('page-bottom');
    expect(bottom.parentElement!.lastElementChild).toBe(bottom);
    expect(bottom.className).toMatch(/sticky/);
    expect(bottom.className).toMatch(/bottom-0/);
    expect(document.getElementById('main')!.className).toMatch(/scroll-pb-/);
    expect(document.querySelectorAll('[data-testid="page-bottom"]')).toHaveLength(1);
  });
});

describe('Findings: one bottom bar that also hosts the keyboard hints', () => {
  it('the old hint strip in the detail pane is gone, the keycaps live in the step bar', async () => {
    setup('/mock/report/findings');
    await ready();
    expect(document.querySelectorAll('[data-testid="page-bottom"]')).toHaveLength(1);
    expect(document.querySelector('footer')).toBeNull();
    const hints = within(bar()).getByTestId('findings-hints');
    for (const k of ['J', 'K', 'E', 'D', 'X', '/']) expect(within(hints).getByText(k)).toBeInTheDocument();
    expect(within(hints).getByText('move between findings')).toBeInTheDocument();
    expect(screen.queryByTestId('detail-pane')?.querySelector('[aria-label="Keyboard shortcuts on the findings screen"]') ?? null).toBeNull();
  });

  it('collapses to a "?" button (kept in the DOM, shown by a container query) that opens the shortcuts help', async () => {
    const { user } = setup('/mock/report/findings');
    await ready();
    const help = within(bar()).getByRole('button', { name: 'Show keyboard shortcuts' });
    expect(help.className).toMatch(/@min-\[\d+rem\]:hidden/);
    expect(within(bar()).getByTestId('findings-hints').className).toMatch(/@min-\[\d+rem\]:flex/);
    await user.click(help);
    expect(await screen.findByRole('dialog', { name: 'Keyboard shortcuts' })).toBeInTheDocument();
  });

  it('the other steps have no keycaps in the bar', async () => {
    setup('/mock/report/review');
    await ready();
    expect(screen.queryByTestId('findings-hints')).toBeNull();
  });
});

describe('breadcrumb step menu', () => {
  const crumbs = () => screen.getByRole('navigation', { name: 'Breadcrumb' });

  it('the last segment of a step page is a menu button listing the four steps with status; the current one is checked', async () => {
    const { user } = setup('/mock/report/findings');
    await ready();
    const trigger = within(crumbs()).getByRole('button', { name: 'Findings' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(within(crumbs()).getByRole('link', { name: 'Current report' })).toBeInTheDocument();
    await user.click(trigger);
    const menu = await screen.findByRole('menu', { name: 'Findings' });
    const items = within(menu).getAllByRole('menuitemradio');
    expect(items.map((i) => i.textContent)).toEqual(['Details 2 fields missing', 'Findings 7 pending', 'Review One warning', 'Export Not started']);
    expect(items.map((i) => i.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false', 'false']);
  });

  it('choosing a step navigates, keeps ?role / ?state, and closes the menu', async () => {
    const { user, router } = setup('/mock/report/findings?role=editor&state=default');
    await ready();
    await user.click(within(crumbs()).getByRole('button', { name: 'Findings' }));
    await user.click(await screen.findByRole('menuitemradio', { name: /^Review/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/mock/report/review'));
    expect(router.state.location.search).toContain('role=editor');
    expect(router.state.location.search).toContain('state=default');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
  });

  it('is keyboard operable: Enter opens, arrows move, Escape closes and focus returns to the button', async () => {
    const { user } = setup('/mock/report/review');
    await ready();
    const trigger = within(crumbs()).getByRole('button', { name: 'Review' });
    trigger.focus();
    await user.keyboard('{Enter}');
    const menu = await screen.findByRole('menu');
    expect(menu).toBeInTheDocument();
    await user.keyboard('{ArrowDown}');
    expect(within(menu).getAllByRole('menuitemradio').some((i) => i === document.activeElement)).toBe(true);
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull());
    expect(trigger).toHaveFocus();
  });

  it('works in Hebrew', async () => {
    const { user } = setup('/mock/report/export', 'he');
    await ready();
    const trigger = within(screen.getByRole('navigation', { name: 'מיקום באתר' })).getByRole('button', { name: 'ייצוא' });
    await user.click(trigger);
    const items = await screen.findAllByRole('menuitemradio');
    expect(items).toHaveLength(4);
    expect(items[3]).toHaveAttribute('aria-checked', 'true');
  });

  it('side pages and other areas keep their plain breadcrumb (links, no menu button)', async () => {
    setup('/mock/report/wiz-import');
    await ready();
    expect(within(crumbs()).queryByRole('button')).toBeNull();
    expect(within(crumbs()).getAllByRole('link').map((l) => l.textContent)).toEqual(['Current report', 'Findings']);
    cleanup();
    setup('/mock/admin/templates');
    await ready();
    expect(within(crumbs()).queryByRole('button')).toBeNull();
  });
});

describe('one content-width rule for the report steps', () => {
  const edges = () => {
    const strip = screen.getByTestId('page-strip').firstElementChild!.className;
    const bottom = screen.getByTestId('page-bottom').firstElementChild!.className;
    const content = [...document.querySelectorAll<HTMLElement>('#main div')].find((d) => /\bmx-auto\b/.test(d.className) && /\bpy-6\b|py-0/.test(d.className))?.className ?? '';
    return { strip, bottom, content };
  };

  it.each(['/mock/report/details', '/mock/report/findings', '/mock/report/review', '/mock/report/export', '/mock/report/wiz-import'])('%s uses the shared wide container: strip, content and bar have the same cap and padding', async (path) => {
    setup(path);
    await ready();
    const e = edges();
    expect(e.strip).toBe('mx-auto w-full max-w-[1440px] px-8');
    expect(e.bottom).toBe(e.strip);
    expect(e.content).toContain('max-w-[1440px]');
    expect(e.content).toContain('px-8');
  });
});

describe('Overview "continue your report" card uses the same step model', () => {
  it('shows the same labels and notes as the strip', async () => {
    setup('/mock/overview/dashboard');
    await ready();
    const card = (await screen.findByRole('heading', { name: /payments-platform/ })).closest('section') as HTMLElement;
    const steps = within(card).getByRole('list', { name: 'Report steps' });
    const items = within(steps).getAllByRole('listitem');
    expect(items.map((i) => i.textContent)).toEqual(['Details2 fields missing', 'Findings7 pending', 'ReviewOne warning', 'ExportNot started']);
    expect(within(steps).getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual(PATHS);
  });
});

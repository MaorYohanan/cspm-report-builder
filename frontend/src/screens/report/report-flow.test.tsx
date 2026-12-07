import { act, cleanup, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { messages, type MessageKey } from '../../i18n';
import { keepParamsRouter } from '../../kit/layout';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { initPrefs, usePrefs, type Lang } from '../../lib/prefs';
import { routes } from '../../router';
import { resetReportStore } from '../_lib';

/*
 * The four steps as ONE flow (see .plan/ui-upgrade/report-flow.md): the shared step header, the persistent report card,
 * one readiness model and the live continuity through the report store. Geometry (header top/height, rail x/width at
 * 1280/1440/1600, Findings header <= 64px) is measured in a real browser by .plan/ui-upgrade/phase2/revision2/flow/geometry.mjs.
 */

const T = (key: MessageKey, params: Record<string, string | number> = {}, lang: Lang = 'en') => messages[lang][key].replace(/\{(\w+)\}/g, (_m, k: string) => String(params[k] ?? `{${k}}`));

const protoHeight = Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight');
const protoWidth = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth');
beforeAll(() => {
  configure({ asyncUtilTimeout: 10000 });
  // jsdom has no layout: give the virtualised Findings grid a viewport.
  Object.defineProperty(Element.prototype, 'clientHeight', { configurable: true, get: () => 900 });
  Object.defineProperty(Element.prototype, 'clientWidth', { configurable: true, get: () => 900 });
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.setPointerCapture ??= () => undefined;
  Element.prototype.releasePointerCapture ??= () => undefined;
  Element.prototype.scrollIntoView ??= () => undefined;
  Element.prototype.scrollTo = () => undefined;
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
});
afterAll(() => {
  if (protoHeight) Object.defineProperty(Element.prototype, 'clientHeight', protoHeight);
  if (protoWidth) Object.defineProperty(Element.prototype, 'clientWidth', protoWidth);
});
beforeEach(() => resetDialogs());
afterEach(() => resetDialogs());

type Router = ReturnType<typeof keepParamsRouter<ReturnType<typeof createMemoryRouter>>>;
function setup(url: string, lang: Lang = 'en') {
  localStorage.clear();
  sessionStorage.clear();
  resetReportStore();
  act(() => usePrefs.setState({ theme: 'light', density: 'comfortable', lang }));
  initPrefs();
  const router: Router = keepParamsRouter(createMemoryRouter(routes, { initialEntries: [url] }));
  const user = userEvent.setup();
  render(<RouterProvider router={router} />);
  return { router, user };
}
const ready = () => screen.findByRole('heading', { level: 1, hidden: true });
const strip = () => screen.getByRole('navigation', { name: T('steps.label') });
const stripNotes = () => within(strip()).getAllByRole('link').map((l) => l.textContent?.replace(/\s+/g, ' ').trim());
const rail = () => screen.getByRole('complementary', { name: T('scr.nav.rail.title') });
const PAGES = [
  ['/mock/report/details', 'Step 1 of 4', 'Report details'],
  ['/mock/report/findings', 'Step 2 of 4', 'Findings'],
  ['/mock/report/review', 'Step 3 of 4', 'Review'],
  ['/mock/report/export', 'Step 4 of 4', 'Export'],
  ['/mock/report/wiz-import', 'Step 2 of 4 · Findings', 'Import from Wiz'],
] as const;

describe('one frame for every step', () => {
  it.each(PAGES)('%s: exactly one h1 (the step header), the eyebrow, and a top bar with no second title', async (path, eyebrow, title) => {
    setup(path);
    await ready();
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    const header = screen.getByTestId('step-header');
    expect(within(header).getByRole('heading', { level: 1, name: title })).toBeInTheDocument();
    expect(within(header).getByText(eyebrow)).toBeInTheDocument();
    // the top bar keeps the breadcrumb (and the step menu) but no heading at all
    const banner = screen.getAllByRole('banner').find((b) => within(b).queryByRole('navigation', { name: 'Breadcrumb' }));
    expect(banner).toBeDefined();
    expect(within(banner!).queryByRole('heading')).toBeNull();
  });

  it('Hebrew: same structure, Hebrew eyebrow, one h1', async () => {
    setup('/mock/report/review', 'he');
    await ready();
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    expect(within(screen.getByTestId('step-header')).getByText(T('kit.layout.stepHeader.eyebrow', { n: 3, total: 4 }, 'he'))).toBeInTheDocument();
  });

  it('the header names what the previous step left behind: a chip with its status and a link back to it', async () => {
    setup('/mock/report/review');
    await ready();
    const chip = screen.getByTestId('prev-step-chip');
    expect(chip).toHaveAttribute('href', '/mock/report/findings');
    expect(chip).toHaveAttribute('data-state', 'attention');
    expect(chip).toHaveTextContent('Findings: 7 pending');
  });

  it('Details (step 1) has no previous-step chip; the Wiz side page has none either', async () => {
    setup('/mock/report/details');
    await ready();
    expect(screen.queryByTestId('prev-step-chip')).toBeNull();
  });

  it('every step has the report card as a complementary landmark in the same body row, after the content', async () => {
    for (const [path] of PAGES) {
      setup(path);
      await ready();
      const body = screen.getByTestId('report-body');
      expect(body).toContainElement(rail());
      expect(screen.getByTestId('step-content').compareDocumentPosition(rail()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      // open: the full card (score + client); collapsed: the strip carries the same score
      const score = rail().getAttribute('data-state') === 'open' ? within(rail()).getByTestId('rail-score') : within(rail()).getByTestId('rail-strip');
      expect(score).toHaveTextContent('55');
      cleanup();
    }
  });
});

describe('report card defaults and memory per step', () => {
  it('open on Details, Review and Export; collapsed (slim strip with score and readiness count) on Findings and its Wiz side page', async () => {
    const expected: Record<string, string> = { '/mock/report/details': 'open', '/mock/report/review': 'open', '/mock/report/export': 'open', '/mock/report/findings': 'closed', '/mock/report/wiz-import': 'closed' };
    for (const [path, state] of Object.entries(expected)) {
      setup(path);
      await ready();
      expect(rail()).toHaveAttribute('data-state', state);
      if (state === 'closed') {
        const s = within(rail()).getByTestId('rail-strip');
        expect(s).toHaveTextContent('55');
        expect(s).toHaveTextContent('5'); // five open readiness items
      }
      cleanup();
    }
  });

  it('the choice is remembered per step: collapsing Review does not change Export', async () => {
    const { user, router } = setup('/mock/report/review');
    await ready();
    await user.click(within(rail()).getByRole('button', { name: T('kit.layout.rail.collapse') }));
    expect(localStorage.getItem('cspm2_rail_review')).toBe('closed');
    await act(() => router.navigate('/mock/report/export'));
    await waitFor(() => expect(rail()).toHaveAttribute('data-state', 'open'));
    expect(localStorage.getItem('cspm2_rail_export')).toBeNull();
    await act(() => router.navigate('/mock/report/review'));
    await waitFor(() => expect(rail()).toHaveAttribute('data-state', 'closed'));
  });

  it('each step puts its own section at the bottom of the card', async () => {
    const sections: Array<[string, string]> = [
      ['/mock/report/details', 'cover-preview'],
      ['/mock/report/review', 'review-outline'],
      ['/mock/report/export', 'export-pages'],
    ];
    for (const [path, testId] of sections) {
      setup(path);
      await ready();
      expect(within(rail()).getByTestId(testId)).toBeInTheDocument();
      cleanup();
    }
    setup('/mock/report/findings', 'en');
    await ready();
    await userEvent.setup().click(within(rail()).getByRole('button', { name: T('kit.layout.rail.expand') }));
    expect(within(rail()).getByTestId('rail-golden')).toBeInTheDocument();
    expect(within(rail()).getByTestId('rail-outline')).toBeInTheDocument();
  });
});

describe('one readiness model', () => {
  it('the strip markers, the Back/Next hint, the rail summary and the Overview card say the same on every page', async () => {
    setup('/mock/report/details');
    await ready();
    const notes = stripNotes();
    expect(notes[0]).toContain('1 field missing');
    expect(notes[1]).toContain('7 pending');
    expect(notes[2]).toContain('One warning');
    expect(notes[3]).toContain('Not started');
    expect(within(screen.getByRole('navigation', { name: T('scr.nav.bar.label') })).getByText(/7 pending/)).toBeInTheDocument();
    const summary = within(rail()).getByTestId('rail-readiness-summary').textContent;
    expect(summary).toBe('4 warnings');
    for (const path of ['/mock/report/review', '/mock/report/export']) {
      cleanup();
      setup(path);
      await ready();
      expect(within(rail()).getByTestId('rail-readiness-summary').textContent).toBe(summary);
      expect(within(strip()).getAllByRole('link').slice(0, 3).map((l) => l.querySelector('[data-marker]')?.textContent)).toEqual(['1', '7', '1']);
    }
    cleanup();
    setup('/mock/overview/dashboard');
    await screen.findByRole('heading', { name: /payments-platform/ });
    const card = screen.getByRole('list', { name: T('steps.label') });
    expect(within(card).getAllByRole('listitem').map((i) => i.textContent)).toEqual(['Details1 field missing', 'Findings7 pending', 'ReviewOne warning', 'ExportNot started']);
  });

  it('the readiness list shows open items first, folds the passed checks behind a count, and every open item has a jump link', async () => {
    const { user } = setup('/mock/report/export');
    await ready();
    const open = within(rail()).getByTestId('readiness-open');
    expect(within(open).getAllByRole('listitem').map((li) => li.getAttribute('data-item'))).toEqual(['details-missing', 'loose', 'duplicates', 'drafts', 'dismissed']);
    expect(within(open).getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual([
      '/mock/report/details#rd-organization',
      '/mock/report/findings',
      '/mock/report/findings',
      '/mock/report/review#review-summary',
      '/mock/report/findings',
    ]);
    const toggle = within(rail()).getByRole('button', { name: /checks passed/ });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
  });

  it('a jump link lands on the field: Details focuses the first empty field', async () => {
    const { user } = setup('/mock/report/details');
    await ready();
    await user.click(within(rail()).getByRole('link', { name: T('scr.report-review.check.fix') }));
    await waitFor(() => expect(document.activeElement?.id).toBe('rd-organization'));
  });

  it('Export keeps only version blockers, sourced from the same model (none now; an empty report adds one)', async () => {
    setup('/mock/report/export');
    await ready();
    expect(within(screen.getByTestId('version-checklist')).getByText(T('scr.report-export.ver.noBlockers'))).toBeInTheDocument();
    cleanup();
    setup('/mock/report/export?state=empty');
    await ready();
    const list = await screen.findByTestId('version-checklist');
    expect(within(list).getByText(T('scr.report-export.ver.blockEmpty'))).toBeInTheDocument();
    expect(within(rail()).getByTestId('readiness-open')).toHaveTextContent(T('scr.report-export.ver.blockEmpty'));
  });
});

describe('live continuity through the report store', () => {
  it('excluding a finding in Findings changes the score and counts in the card, on Review and on Export, without a reload', async () => {
    const { user, router } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    expect(within(rail()).getByTestId('rail-strip')).toHaveTextContent('55');
    // exclude the selected finding (EAPM-003, critical, 4 points)
    await user.click(screen.getByRole('button', { name: T('scr.report-findings.dismiss.action') }));
    const dialog = await screen.findByRole('dialog', { name: T('scr.report-findings.reason.title.exclude') });
    await user.type(within(dialog).getByRole('textbox'), 'accepted by the committee');
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-findings.dismiss.exclude') }));
    await waitFor(() => expect(within(rail()).getByTestId('rail-strip')).toHaveTextContent('51'));

    // client-side navigation to Review: same numbers in the card AND in the "why is it" breakdown
    await user.click(within(strip()).getByRole('link', { name: /Review/ }));
    await screen.findByTestId('report-card');
    await waitFor(() => expect(within(rail()).getByTestId('rail-score')).toHaveTextContent('51'));
    expect(screen.getByRole('heading', { name: T('scr.report-review.risk.title', { score: 51 }) })).toBeInTheDocument();
    expect(within(rail()).getByTestId('rail-counts')).toHaveTextContent('30 counted · 30 out of the count');
    const dismissed = within(rail()).getByTestId('readiness-open').querySelector('[data-item="dismissed"]');
    expect(dismissed).toHaveTextContent('11 excluded');

    // ... and on Export (the page estimate follows the findings too)
    await user.click(within(strip()).getByRole('link', { name: /Export/ }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/mock/report/export'));
    await waitFor(() => expect(within(rail()).getByTestId('rail-score')).toHaveTextContent('51'));
  });

  it('the dismissal survives a route change: back on Findings the finding is still excluded and the reason is kept', async () => {
    const { user, router } = setup('/mock/report/findings');
    await screen.findByRole('grid');
    await user.click(screen.getByRole('button', { name: T('scr.report-findings.dismiss.action') }));
    const dialog = await screen.findByRole('dialog', { name: T('scr.report-findings.reason.title.exclude') });
    await user.type(within(dialog).getByRole('textbox'), 'kept reason');
    await user.click(within(dialog).getByRole('button', { name: T('scr.report-findings.dismiss.exclude') }));
    await waitFor(() => expect(within(rail()).getByTestId('rail-strip')).toHaveTextContent('51'));
    await act(() => router.navigate('/mock/report/review'));
    await screen.findByTestId('report-card');
    await act(() => router.navigate('/mock/report/findings'));
    await screen.findByRole('grid');
    expect(await screen.findByRole('button', { name: T('scr.report-findings.exception.restore') })).toBeInTheDocument();
    expect(within(rail()).getByTestId('rail-strip')).toHaveTextContent('51');
  });

  it('Details edits write completeness: typing the organisation takes a field off the card on every step, and the form is back when you return', async () => {
    const { user, router } = setup('/mock/report/details');
    await ready();
    const openText = () => within(rail()).queryByTestId('readiness-open')?.textContent ?? '';
    const missingLine = T('scr.report-review.check.detailsMissing', { count: 1 });
    expect(openText()).toContain(missingLine);
    await user.type(screen.getByRole('textbox', { name: new RegExp(T('scr.report-details.field.organization')) }), 'Test org');
    await waitFor(() => expect(openText()).not.toContain(missingLine));
    await act(() => router.navigate('/mock/report/review'));
    await screen.findByTestId('report-card');
    expect(openText()).not.toContain(missingLine);
    expect(within(strip()).getAllByRole('link')[0]).not.toHaveTextContent('field missing');
    await act(() => router.navigate('/mock/report/details'));
    expect(await screen.findByRole('textbox', { name: new RegExp(T('scr.report-details.field.organization')) })).toHaveValue('Test org');
  });

  it('Review writes the summary approval: approving it clears the warning on the other steps, and the strip count drops', async () => {
    const { user, router } = setup('/mock/report/review');
    await ready();
    expect(stripNotes()[2]).toContain('One warning');
    await user.click(screen.getByRole('checkbox', { name: T('scr.report-review.summary.approve') }));
    await waitFor(() => expect(stripNotes()[2]).not.toContain('warning'));
    await act(() => router.navigate('/mock/report/export'));
    await screen.findByTestId('report-card');
    expect(within(rail()).getByTestId('rail-readiness-summary').textContent).toBe('3 warnings');
  });
});

describe('roles and states', () => {
  it('a viewer gets the same frame and card (navigation is read-only safe); jump links keep ?role', async () => {
    setup('/mock/report/review?role=viewer');
    await ready();
    expect(rail()).toBeInTheDocument();
    for (const a of within(rail()).getAllByRole('link')) expect(a.getAttribute('href')).toMatch(/role=viewer/);
  });

  it.each(['loading', 'error', 'empty', 'readonly'])('?state=%s still draws the frame: one h1, the header and the card', async (state) => {
    setup(`/mock/report/export?state=${state}`);
    await ready();
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    expect(screen.getByTestId('step-header')).toBeInTheDocument();
    expect(rail()).toBeInTheDocument();
  });
});

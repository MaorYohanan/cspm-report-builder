import { act, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { liveReportDoc, mockReportDoc } from '../../data/report';
import { messages } from '../../i18n';
import { initPrefs, usePrefs } from '../../lib/prefs';
import { STORAGE_KEYS } from '../../lib/report/legacy';
import { FINDINGS, REPORT } from '../../mocks';
import { routes } from '../../router';
import { resetReportStore } from '../_lib';
import { installFetchMock, type FetchMock } from '../../test/fetchMock';
import { liveRoutes } from '../../test/fixtures';

/**
 * The report workspace in LIVE mode (Foundation, package F0): it reads the working-report document (restored from the legacy autosave),
 * never the fixtures. The chrome around it (rail card, title badge) still carries mock strings until package A binds it to the
 * document; this file pins what must already be true: the findings workspace body is blank on a fresh browser, shows exactly what
 * the autosave holds, and never contains a fixture finding.
 */
const protoHeight = Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight');
const protoWidth = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth');
beforeAll(() => {
  configure({ asyncUtilTimeout: 15_000 });
  // jsdom has no layout: give the virtualised grid a viewport.
  Object.defineProperty(Element.prototype, 'clientHeight', { configurable: true, get: () => 900 });
  Object.defineProperty(Element.prototype, 'clientWidth', { configurable: true, get: () => 900 });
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

afterAll(() => {
  if (protoHeight) Object.defineProperty(Element.prototype, 'clientHeight', protoHeight);
  if (protoWidth) Object.defineProperty(Element.prototype, 'clientWidth', protoWidth);
});

let api: FetchMock;
beforeEach(() => {
  resetReportStore();
  localStorage.clear();
  sessionStorage.clear();
  liveReportDoc.getState().reset();
  mockReportDoc.getState().reset();
  act(() => usePrefs.setState({ theme: 'light', density: 'comfortable', lang: 'en' }));
  initPrefs();
  api = installFetchMock(liveRoutes());
});
afterEach(() => {
  api.restore();
  liveReportDoc.getState().reset();
});

const setup = (url: string) => {
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  render(<RouterProvider router={router} />);
  return router;
};

/** Every string of the 60 fixture findings that could leak into a live page. */
const fixtureStrings = [...new Set(FINDINGS.flatMap((f) => [f.id, f.title, f.owner]).filter((s) => s.length > 3))];
const leaks = (text: string) => fixtureStrings.filter((s) => text.includes(s));

const autosave = (findings: unknown[]) => JSON.stringify({ version: 1, meta: { client: 'Example Client Ltd', reportDate: '01/12/2026', reportVersion: '1.0', reportLang: 'en' }, findings });
const synthetic = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `LIVE-00${i + 1}`, title: `Synthetic live finding ${i + 1}`, severity: i === 0 ? 'critical' : 'medium', category: 'CSPM', description: `Synthetic description ${i + 1}`, owner: `Synthetic Owner ${i + 1}`, recs: ['Synthetic step'] }));

describe('live /report/findings', () => {
  it('first render on a fresh browser is the blank state: no findings, no fixture string anywhere on the page', async () => {
    setup('/report/findings');
    expect(await screen.findByTestId('state-empty')).toBeInTheDocument();
    expect(screen.queryByTestId('master-pane')).toBeNull();
    expect(screen.queryByTestId('findings-card')).toBeNull();
    expect(leaks(document.body.textContent ?? '')).toEqual([]);
    // the live document was hydrated, empty, and nothing was written for a page that was only looked at
    expect(liveReportDoc.getState()).toMatchObject({ hydrated: true, origin: 'blank', findings: [] });
    expect(localStorage.getItem(STORAGE_KEYS.autosave)).toBeNull();
    // the MOCK document is untouched by a live render
    expect(mockReportDoc.getState().hydrated).toBe(false);
  });

  it('the very first paint is already blank (no frame with fixtures before an effect clears them)', () => {
    const seen: string[] = [];
    const router = createMemoryRouter(routes, { initialEntries: ['/report/findings'] });
    const { container } = render(<RouterProvider router={router} />);
    seen.push(container.textContent ?? '');
    expect(leaks(seen.join(' '))).toEqual([]);
  });

  it('shows what the legacy autosave holds, silently restored, and nothing else', async () => {
    localStorage.setItem(STORAGE_KEYS.autosave, autosave(synthetic(2)));
    setup('/report/findings');
    const pane = await screen.findByTestId('master-pane');
    await waitFor(() => expect(within(pane).getByText('Synthetic live finding 1')).toBeInTheDocument());
    expect(within(pane).getByText('Synthetic live finding 2')).toBeInTheDocument();
    expect(leaks(document.body.textContent ?? '')).toEqual([]);
    expect(liveReportDoc.getState()).toMatchObject({ origin: 'restored', rev: 0 });
    expect(screen.queryByTestId('state-empty')).toBeNull();
  });

  it('a duplicate id in the stored autosave is repaired before the first paint (no two rows with one id)', async () => {
    localStorage.setItem(STORAGE_KEYS.autosave, autosave([{ id: 'CSPM-001', title: 'First twin' }, { id: 'CSPM-001', title: 'Second twin' }]));
    setup('/report/findings');
    await screen.findByTestId('master-pane');
    expect(liveReportDoc.getState().findings.map((f) => f.id)).toEqual(['CSPM-001', 'CSPM-002']);
  });

  it('claims no connection it does not have yet: AI actions disabled, Detect duplicates blocked (no product), no fixture client name', async () => {
    localStorage.setItem(STORAGE_KEYS.autosave, autosave(synthetic(3)));
    const user = userEvent.setup();
    setup('/report/findings');
    await screen.findByTestId('master-pane');
    await user.click(await screen.findByRole('button', { name: messages.en['scr.report-findings.filter.menu'] }));
    const ai = await screen.findByRole('menuitem', { name: new RegExp(messages.en['scr.report-findings.menu.enrichAll']) });
    expect(ai).toHaveAttribute('aria-disabled', 'true');
    const dups = screen.getByRole('menuitem', { name: new RegExp(messages.en['scr.report-findings.menu.duplicates']) });
    expect(dups).toHaveAttribute('aria-disabled', 'true');
    expect(within(dups).getByText(messages.en['scr.report-findings.menu.duplicatesBlocked.noProduct'])).toBeInTheDocument();
    expect(screen.queryByText(REPORT.client)).toBeNull();
  });

  it('the Add / edit route renders its drawer on the live document (blank form, no fixture)', async () => {
    setup('/report/findings/edit?mode=add');
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(leaks(document.body.textContent ?? '')).toEqual([]);
  });
});

describe('mock mode is unchanged', () => {
  it('/mock/report/findings still renders the 60 fixture findings and never touches the live document', async () => {
    setup('/mock/report/findings');
    const pane = await screen.findByTestId('master-pane');
    expect(within(pane).getAllByRole('row').length).toBeGreaterThan(5);
    expect(liveReportDoc.getState().hydrated).toBe(false);
    expect(localStorage.getItem(STORAGE_KEYS.autosave)).toBeNull();
  });
});

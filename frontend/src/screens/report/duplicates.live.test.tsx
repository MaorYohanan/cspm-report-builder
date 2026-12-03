import { act, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { liveReportDoc, mockReportDoc } from '../../data/report';
import { messages, type MessageKey } from '../../i18n';
import { initPrefs, usePrefs } from '../../lib/prefs';
import { STORAGE_KEYS } from '../../lib/report/legacy';
import { routes } from '../../router';
import { resetReportStore } from '../_lib';
import { installFetchMock, type FetchMock, type MockRoute } from '../../test/fetchMock';
import { liveRoutes, meAs, replay } from '../../test/fixtures';

/**
 * Duplicate detection in the LIVE Findings workspace (package F): the menu item's prerequisites (product, saved version, 2 findings), the
 * recorded detect-duplicates answers through the real port, merging (the dropped finding leaves the report and is written to product
 * memory as `deleted` / "merged with X") and the viewer rule.
 */
const protoHeight = Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight');
const protoWidth = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth');
beforeAll(() => {
  configure({ asyncUtilTimeout: 15_000 });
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

let api: FetchMock | undefined;
beforeEach(() => {
  resetReportStore();
  localStorage.clear();
  sessionStorage.clear();
  liveReportDoc.getState().reset();
  mockReportDoc.getState().reset();
  act(() => usePrefs.setState({ theme: 'light', density: 'comfortable', lang: 'en' }));
  initPrefs();
});
afterEach(() => {
  api?.restore();
  liveReportDoc.getState().reset();
});

const E = (key: MessageKey) => messages.en[key];

const finding = (id: string, title: string, extra: Record<string, unknown> = {}) => ({ id, title, severity: 'medium', category: 'CSPM', description: `Synthetic text of ${title}`, owner: 'Synthetic Owner', recs: ['Synthetic step'], ...extra });
/** The four findings of the recorded pairs (dupes.pairs): the saved snapshot's titles, so the pairs match the working report. */
const autosave = () =>
  JSON.stringify({
    version: 1,
    meta: { client: 'Example Client Ltd', reportDate: '01/12/2026', reportVersion: '1.0', reportLang: 'en' },
    findings: [
      finding('CSPM-001', 'Example finding 010'),
      finding('CSPM-002', 'Example finding 020', { _sourceSubscriptions: ['sub-a', 'sub-b'], _ruleKey: 'configurationfindings|rule-9' }),
      finding('CSPM-003', 'Example finding 011'),
      finding('CSPM-004', 'Example finding 021'),
    ],
  });

const setup = (me: Parameters<typeof liveRoutes>[0] = {}, extraRoutes: MockRoute[] = []) => {
  api = installFetchMock([...extraRoutes, ...liveRoutes(me)]);
  localStorage.setItem(STORAGE_KEYS.autosave, autosave());
  render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/report/findings'] })} />);
};
const openMenu = async (user: ReturnType<typeof userEvent.setup>) => user.click(await screen.findByRole('button', { name: E('scr.report-findings.filter.menu') }));
const dupsItem = () => screen.findByRole('menuitem', { name: new RegExp(E('scr.report-findings.menu.duplicates')) });
const enabled = async () => waitFor(async () => expect(await dupsItem()).not.toHaveAttribute('aria-disabled', 'true'));

describe('live /report/findings: duplicate detection', () => {
  it('is blocked with its reason for each missing prerequisite and available once product + saved version + 2 findings exist', async () => {
    const user = userEvent.setup();
    setup({}, [{ url: /\/api\/products\/product-nover\/versions$/, body: [] }]);
    await screen.findByTestId('master-pane');

    await openMenu(user);
    expect(await within(await dupsItem()).findByText(E('scr.report-findings.menu.duplicatesBlocked.noProduct'))).toBeInTheDocument();
    await user.keyboard('{Escape}');

    act(() => liveReportDoc.getState().setCtx({ productId: 'product-nover' }));
    await openMenu(user);
    await waitFor(async () => expect(within(await dupsItem()).queryByText(E('scr.report-findings.menu.duplicatesBlocked.noSnapshot'))).toBeInTheDocument());
    await user.keyboard('{Escape}');

    act(() => liveReportDoc.getState().setCtx({ productId: 'product-s' }));
    await openMenu(user);
    await enabled();
    expect(within(await dupsItem()).getByText(E('scr.report-live-f.dup.hint.idle'))).toBeInTheDocument();
  });

  it('detects over the API, shows the pair, and Keep A removes B from the report and writes the merge to product memory', async () => {
    const user = userEvent.setup();
    setup({}, [replay('dupes.pairs', { url: /detect-duplicates$/ }), replay('memory.post.ok', { url: /\/memory\/entry$/, method: 'POST' })]);
    await screen.findByTestId('master-pane');
    act(() => liveReportDoc.getState().setCtx({ productId: 'product-s' }));
    await openMenu(user);
    await enabled();
    await user.click(await dupsItem());

    const dialog = await screen.findByRole('dialog', { name: E('scr.report-findings.dup.dialogTitle') });
    expect(await within(dialog).findByTestId('dup-saved-only')).toBeInTheDocument();
    expect(api!.callsTo('GET', '/api/products/product-s/findings/detect-duplicates')).toHaveLength(1);
    await waitFor(() => expect(liveReportDoc.getState().ctx.duplicatePairs).toBe(2));

    await user.click(within(dialog).getByRole('button', { name: E('scr.report-findings.dup.keepA') }));
    // CSPM-002 (the dropped one) leaves the working report's list; CSPM-001 stays
    const pane = screen.getByTestId('master-pane');
    await waitFor(() => expect(within(pane).queryByText('Example finding 020')).toBeNull());
    expect(within(pane).getByText('Example finding 010')).toBeInTheDocument();
    await waitFor(() => expect(api!.callsTo('POST', '/api/products/product-s/memory/entry')).toHaveLength(2));
    for (const call of api!.callsTo('POST', '/api/products/product-s/memory/entry')) {
      expect(call.body).toMatchObject({ title: 'Example finding 020', reason: 'מוזג עם CSPM-001', source: 'deleted', rule_key: 'configurationfindings|rule-9' });
    }
    await waitFor(() => expect(liveReportDoc.getState().ctx.duplicatePairs).toBe(1));
  });

  it('a viewer gets no way to start a merge: the list actions menu (duplicates, delete, AI) is not offered', async () => {
    setup({ me: 'me.oauth-editor' }, [meAs('viewer'), replay('dupes.pairs', { url: /detect-duplicates$/ })]);
    await screen.findByTestId('master-pane');
    act(() => liveReportDoc.getState().setCtx({ productId: 'product-s' }));
    // wait until the session (viewer) has been read, so "absent" is not just "not loaded yet"
    await waitFor(() => expect(api!.callsTo('GET', '/api/me').length).toBeGreaterThan(0));
    await act(() => new Promise((r) => setTimeout(r, 100)));
    expect(screen.queryByRole('button', { name: E('scr.report-findings.filter.menu') })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: new RegExp(E('scr.report-findings.menu.duplicates')) })).toBeNull();
    expect(api!.callsTo('GET', '/api/products/product-s/findings/detect-duplicates')).toHaveLength(0);
  });
});

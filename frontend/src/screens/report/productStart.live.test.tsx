import { act, configure, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { liveReportDoc, mockReportDoc } from '../../data/report';
import { messages } from '../../i18n';
import { initPrefs, usePrefs } from '../../lib/prefs';
import { EMPTY_CTX } from '../../lib/report/doc';
import { STORAGE_KEYS } from '../../lib/report/legacy';
import { writeCtx } from '../../lib/report/persistence';
import { routes } from '../../router';
import { installFetchMock, type FetchMock } from '../../test/fetchMock';
import { liveRoutes } from '../../test/fixtures';
import { resetReportStore } from '../_lib';

/**
 * User request 2026-12-07, item g: a report started from a product ("new check" -> /report/details?forProduct=<id>) is that product's report and
 * its EMPTY details are filled from the product (client = the product name) and the saved defaults. Fixture product: `product-b`
 * (name "Product B", subscription `sub-003`, env "AWS" = not one of the four stages).
 */
const E = messages.en;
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
  vi.restoreAllMocks();
  liveReportDoc.getState().reset();
});

const setup = (url: string) => {
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  render(<RouterProvider router={router} />);
  return router;
};
const meta = (over: Record<string, unknown> = {}) => ({ client: '', subscriptionIds: '', cloud: '', env: '', range: '', consultant: '', reportDate: '', reportRisk: '', execSummary: '', keyTopics: '', teamName: '', orgName: '', footerText: '', coverNote: '', coverImage: null, reportVersion: '1.0', reportLang: 'en', ...over });
const seed = (m: Record<string, unknown>, findings: unknown[], ctx?: Partial<typeof EMPTY_CTX>) => {
  const raw = JSON.stringify({ version: 1, meta: m, findings });
  localStorage.setItem(STORAGE_KEYS.autosave, raw);
  if (ctx) writeCtx(localStorage, { ...EMPTY_CTX, ...ctx }, raw);
};
const finding = { id: 'LIVE-001', title: 'Synthetic finding', severity: 'medium', category: 'CSPM', description: 'd', owner: 'o', recs: ['Step'] };
const state = () => liveReportDoc.getState();

describe('details filled from a product', () => {
  it('a fresh report becomes the product report: client = product name, ids, saved defaults, today; the banner and the URL clean-up', async () => {
    localStorage.setItem(STORAGE_KEYS.defaults, JSON.stringify({ 'report-consultant': 'Saved Consultant', 'report-team-name': 'Saved Team', 'report-org-name': 'Saved Org', 'report-cloud': 'Azure', 'report-client': 'Saved Client', 'report-exec-summary': 'Saved summary' }));
    const router = setup('/report/details?forProduct=product-b');
    await waitFor(() => expect(state().ctx.productId).toBe('product-b'));
    expect(state().meta.client).toBe('Product B');
    expect(state().meta.subscriptionIds).toBe('sub-003');
    expect(state().meta.consultant).toBe('Saved Consultant');
    expect(state().meta.teamName).toBe('Saved Team');
    expect(state().meta.orgName).toBe('Saved Org');
    expect(state().meta.cloud).toBe('Azure');
    expect(state().meta.reportDate).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    expect(state().meta.env).toBe(''); // "AWS" is not one of the four stages
    // the saved profile's own client ('Saved Client', put there by the blank report) did NOT win over the product name (asserted above)
    expect(await screen.findByText(E['scr.report-details.fromProduct.title'].replace('{product}', 'Product B'))).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.search).toBe(''));
  });

  it('the answer of the new-check dialog (subs + env) wins: the chosen subscriptions and the stage are written, the params are cleaned from the URL', async () => {
    const router = setup('/report/details?forProduct=product-b&subs=sub-001,sub-002&env=dev');
    await waitFor(() => expect(state().ctx.productId).toBe('product-b'));
    expect(state().meta.subscriptionIds).toBe('sub-001\nsub-002');
    expect(state().meta.env).toBe('dev');
    await waitFor(() => expect(router.state.location.search).toBe(''));
  });

  it('env=none is an explicit "no environment": the stage is cleared', async () => {
    seed(meta({ env: 'prod' }), [], { productId: null });
    setup('/report/details?forProduct=product-b&env=none');
    await waitFor(() => expect(state().ctx.productId).toBe('product-b'));
    expect(state().meta.env).toBe('');
  });

  it('what the user already typed is kept; only empty fields are filled', async () => {
    seed(meta({ client: 'Typed Client', consultant: 'Typed Consultant' }), [], { productId: null });
    setup('/report/details?forProduct=product-b');
    await waitFor(() => expect(state().ctx.productId).toBe('product-b'));
    expect(state().meta.client).toBe('Typed Client');
    expect(state().meta.consultant).toBe('Typed Consultant');
    expect(state().meta.subscriptionIds).toBe('sub-003');
  });

  it('an empty report of ANOTHER product is switched: the previous product client and ids are replaced', async () => {
    seed(meta({ client: 'Product A', subscriptionIds: 'sub-a', env: 'prod' }), [], { productId: 'product-a' });
    setup('/report/details?forProduct=product-b');
    await waitFor(() => expect(state().ctx.productId).toBe('product-b'));
    expect(state().meta.client).toBe('Product B');
    expect(state().meta.subscriptionIds).toBe('sub-003');
    expect(state().meta.env).toBe('');
  });

  it('a report that already holds findings of another product is left alone', async () => {
    seed(meta({ client: 'Product A', subscriptionIds: 'sub-a' }), [finding], { productId: 'product-a' });
    setup('/report/details?forProduct=product-b');
    await screen.findByTestId('details-form');
    await waitFor(() => expect(api.callsTo('GET', '/api/products/product-b').length).toBeGreaterThan(0));
    expect(state().ctx.productId).toBe('product-a');
    expect(state().meta.client).toBe('Product A');
    expect(screen.queryByText(E['scr.report-details.fromProduct.title'].replace('{product}', 'Product B'))).toBeNull();
  });

  it('without the link nothing is filled (a brand-new report keeps today\'s order and an empty form)', async () => {
    setup('/report/details');
    await screen.findByTestId('details-form');
    expect(state().meta.client).toBe('');
    expect(state().ctx.productId).toBeNull();
  });
});

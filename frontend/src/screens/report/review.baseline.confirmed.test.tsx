import { act, configure, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { liveReportDoc, mockReportDoc } from '../../data/report';
import { messages } from '../../i18n';
import { initPrefs, usePrefs } from '../../lib/prefs';
import { STORAGE_KEYS } from '../../lib/report/legacy';
import { routes } from '../../router';
import { installFetchMock, type FetchMock, type MockRoute } from '../../test/fetchMock';
import { liveRoutes } from '../../test/fixtures';
import { resetReportStore } from '../_lib';

/**
 * Found by the real-browser check of Phase 7 (`scripts/check-phase7-live.mjs`, S2): after a RELOAD the Review page seeded its baseline with the LATEST published
 * version when the sidecar said "baseline confirmed". For a report loaded from the latest version that is the report itself (a comparison with itself, picker
 * showing v1.1 although v1.0 was confirmed). The flag does not say which version, so the page now starts from the legacy default (the highest published below the
 * loaded version) and hides the suggestion, whatever order the versions list and the first render arrive in.
 */
const E = messages.en;
const T = (key: keyof typeof E, params: Record<string, string | number> = {}) => E[key].replace(/\{(\w+)\}/g, (_m, k: string) => String(params[k] ?? `{${k}}`));

const PID = 'product-test';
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

let api: FetchMock;
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  liveReportDoc.getState().reset();
  mockReportDoc.getState().reset();
  resetReportStore();
  act(() => usePrefs.setState({ theme: 'light', density: 'comfortable', lang: 'en' }));
  initPrefs();
});
afterEach(() => {
  api?.restore();
  liveReportDoc.getState().reset();
});

const row = (version: string) => ({ version, status: 'published', riskScore: 20, reportVersion: '1.0', savedAt: '2026-01-01T10:00:00Z', publishedAt: '2026-01-02T10:00:00Z', versionNotes: '', versionType: 'minor' });
const f = (id: string, title: string, severity: string, exception = { active: false, reason: '' }) => ({ id, title, severity, category: 'CSPM', description: 'Synthetic', impact: 'Synthetic', exception });
const meta = { client: 'Example Client Ltd', subscriptionIds: 'sub-a', cloud: 'AWS', env: 'prod', range: '01/11/2026 - 28/11/2026', consultant: 'Consultant A', reportDate: '02/12/2026', reportRisk: '', execSummary: 'Summary.', keyTopics: 'Topic', teamName: 'Team A', orgName: 'Org A', footerText: 'Footer A', coverNote: '', coverImage: null, reportVersion: '1.1', reportLang: 'en' };
const routesFor = (): MockRoute[] => [
  { url: `/api/products/${PID}/versions`, body: [row('1.1'), row('1.0')] },
  { url: `/api/products/${PID}/versions/1.0`, body: { ...row('1.0'), findings: [f('A-1', 'Open Port', 'high', { active: true, reason: 'accepted' }), f('A-2', 'Gone', 'low')] } },
  { url: `/api/products/${PID}/versions/1.1`, body: { ...row('1.1'), findings: [f('A-3', 'Open Port', 'high')] } },
  ...liveRoutes(),
];

function openReloaded(confirmed: boolean) {
  api = installFetchMock(routesFor());
  localStorage.setItem(STORAGE_KEYS.autosave, JSON.stringify({ version: 1, meta, findings: [f('A-3', 'Open Port', 'high'), f('A-4', 'Fresh', 'medium')] }));
  const doc = liveReportDoc.getState();
  doc.hydrate();
  doc.setCtx({ productId: PID, loaded: { version: '1.1', status: 'published' }, baselineChosen: confirmed });
  const router = createMemoryRouter(routes, { initialEntries: ['/report/review'] });
  return render(<RouterProvider router={router} />);
}

describe('Review baseline after a reload (live)', () => {
  it('a confirmed baseline compares with the legacy default (v1.0), not with the latest published version (the loaded v1.1 itself)', async () => {
    openReloaded(true);
    await screen.findByTestId('baseline-stats');
    const fetched = api.calls.filter((c) => c.method === 'GET' && /\/versions\/1\.\d$/.test(c.path)).map((c) => c.path);
    expect(fetched).toEqual([`/api/products/${PID}/versions/1.0`]);
    expect(screen.getByRole('combobox', { name: T('scr.report-review.baseline.pick') })).toHaveTextContent('v1.0');
    // confirmed: no suggestion banner, and the flag is still set (the late versions list did not reset it)
    expect(screen.queryByText(T('scr.report-live-p7.baseline.useSuggestedHint'))).toBeNull();
    await waitFor(() => expect(liveReportDoc.getState().ctx.baselineChosen).toBe(true));
  });

  it('an unconfirmed report still gets the suggestion, and the flag stays false until the user confirms it', async () => {
    openReloaded(false);
    expect(await screen.findByRole('button', { name: T('scr.report-live-p7.baseline.useSuggested', { version: 'v1.0' }) })).toBeInTheDocument();
    expect(liveReportDoc.getState().ctx.baselineChosen).toBe(false);
  });

  it('"No comparison" clears the confirmed flag even though the page state was already "none" (live)', async () => {
    const user = userEvent.setup();
    openReloaded(true);
    await screen.findByTestId('baseline-stats');
    await user.click(screen.getByRole('combobox', { name: T('scr.report-review.baseline.pick') }));
    await user.click(await screen.findByRole('option', { name: T('scr.report-review.baseline.none') }));
    await waitFor(() => expect(liveReportDoc.getState().ctx.baselineChosen).toBe(false));
    expect(await screen.findByText(T('scr.report-live-p7.baseline.noneNote'))).toBeInTheDocument();
  });
});

import { act, configure, render, renderHook, screen, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { liveReportDoc, mockReportDoc } from '../../data/report';
import { messages } from '../../i18n';
import { initPrefs, usePrefs } from '../../lib/prefs';
import { STORAGE_KEYS } from '../../lib/report/legacy';
import { calcRiskScore, golden5Cards, selectGolden5 } from '../../lib/report/html';
import { routes } from '../../router';
import { installFetchMock, type FetchMock } from '../../test/fetchMock';
import { liveRoutes } from '../../test/fixtures';
import { hookWrapper } from '../../test/hookWrapper';
import { resetReportStore, useExportOptions } from '../_lib';
import { printedRisk } from './_parts/reviewShared';

/**
 * Phase 7 package C on the LIVE Review step: the Golden 5 list is the report builder's own selector, the options are the real persisted ones and the
 * regression chapter is an explanation (not a switch), and the risk card adds the figure the PDF prints next to Review's own score.
 */
const E = messages.en;
const T = (key: keyof typeof E, params: Record<string, string | number> = {}) => E[key].replace(/\{(\w+)\}/g, (_m, k: string) => String(params[k] ?? `{${k}}`));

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
const start = () => {
  resetReportStore();
  act(() => usePrefs.setState({ theme: 'light', density: 'comfortable', lang: 'en' }));
  initPrefs();
};
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  liveReportDoc.getState().reset();
  mockReportDoc.getState().reset();
  start();
  api = installFetchMock(liveRoutes());
});
afterEach(() => {
  api.restore();
  liveReportDoc.getState().reset();
});

const meta = (over: Record<string, unknown> = {}) => ({ client: 'Example Client Ltd', subscriptionIds: 'sub-a', cloud: 'AWS', env: 'prod', range: '01/11/2026 - 28/11/2026', consultant: 'Consultant A', reportDate: '02/12/2026', reportRisk: '', execSummary: 'Summary.', keyTopics: 'Topic', teamName: 'Team A', orgName: 'Org A', footerText: 'Footer A', coverNote: '', coverImage: null, reportVersion: '1.0', reportLang: 'en', ...over });
const finding = (i: number, over: Record<string, unknown> = {}) => ({ id: `LIVE-${String(i).padStart(3, '0')}`, title: `Synthetic finding ${i}`, severity: 'medium', category: 'CSPM', description: `Description ${i}`, impact: `Impact ${i}`, owner: `Owner ${i}`, recs: ['Step'], ...over });
const seed = (m: Record<string, unknown>, findings: unknown[]) => localStorage.setItem(STORAGE_KEYS.autosave, JSON.stringify({ version: 1, meta: m, findings }));
const setup = () => {
  const router = createMemoryRouter(routes, { initialEntries: ['/report/review'] });
  return render(<RouterProvider router={router} />);
};

/** 9 findings: every severity, a tie, an excluded critical, a temporary-like active exception and an acknowledged critical (all out of the Golden 5). */
const corpus = () => [
  finding(1, { severity: 'low', title: 'Low one' }),
  finding(2, { severity: 'critical', title: 'Excluded critical', exception: { active: true, reason: 'accepted' } }),
  finding(3, { severity: 'high', title: 'High first' }),
  finding(4, { severity: 'info', title: 'Info one' }),
  finding(5, { severity: 'critical', title: 'Critical first' }),
  finding(6, { severity: 'high', title: 'High second' }),
  finding(7, { severity: 'critical', title: 'Acknowledged critical', exception: { active: true, reason: 'known', kind: 'acknowledge' } }),
  finding(8, { severity: 'medium', title: 'Medium one' }),
  finding(9, { severity: 'critical', title: 'Critical second' }),
  finding(10, { severity: 'medium', title: 'Medium two' }),
];

describe('Golden 5 (live)', () => {
  it('the list is exactly what selectGolden5 picks from the working report, in rank order', async () => {
    seed(meta(), corpus());
    setup();
    const list = await screen.findByTestId('golden-list');
    const shown = within(list).getAllByRole('listitem').map((li) => li.getAttribute('data-finding-id'));
    const expected = selectGolden5(liveReportDoc.getState().findings).map((f) => f.id);
    expect(expected).toEqual(['LIVE-005', 'LIVE-009', 'LIVE-003', 'LIVE-006', 'LIVE-008']);
    expect(shown).toEqual(expected);
    expect(within(list).queryByText('Excluded critical')).toBeNull();
    expect(within(list).queryByText('Acknowledged critical')).toBeNull();
  });

  it('the preview prints the titles as the PDF cuts them (80 characters plus an ellipsis)', async () => {
    const long = `Long finding title ${'x'.repeat(90)}`;
    seed(meta(), [finding(1, { severity: 'critical', title: long })]);
    setup();
    const preview = await screen.findByTestId('golden-preview');
    const cut = golden5Cards(liveReportDoc.getState().findings)[0]?.title ?? '';
    expect(cut).toHaveLength(81);
    expect(cut.endsWith('…')).toBe(true);
    expect(within(preview).getByText(cut)).toBeInTheDocument();
  });

  it('no qualifying finding: the empty line, no items', async () => {
    seed(meta(), [finding(1, { exception: { active: true, reason: 'accepted' } })]);
    setup();
    const list = await screen.findByTestId('golden-list');
    expect(within(list).getByText(E['scr.report-review.golden.none'])).toBeInTheDocument();
    expect(list.querySelectorAll('[data-finding-id]')).toHaveLength(0);
  });
});

describe('report options (live)', () => {
  it('shows the persisted legacy options read only, and the regression chapter is an explanation, not a switch', async () => {
    localStorage.setItem(STORAGE_KEYS.exportGolden5, 'false');
    localStorage.setItem(STORAGE_KEYS.exportSeveritySort, 'true');
    start(); // re-read the preferences
    seed(meta({ reportLang: 'he' }), corpus());
    setup();
    const summary = await screen.findByTestId('options-summary');
    expect(within(summary).queryByRole('switch')).toBeNull();
    expect(summary.querySelector('[data-option="golden5"]')).toHaveTextContent(E['scr.report-review.options.off']);
    expect(summary.querySelector('[data-option="sort"]')).toHaveTextContent(E['scr.report-review.options.on']);
    expect(summary.querySelector('[data-option="language"]')).toHaveTextContent(E['scr.report-details.lang.he']);
    expect(summary.querySelector('[data-option="regression"]')).toHaveTextContent(E['scr.report-live-p7.review.options.regressionValue']);
    expect(screen.getByTestId('regression-note')).toHaveTextContent(E['scr.report-live-p7.review.options.regressionNote']);
    expect(await screen.findByTestId('golden-off')).toBeInTheDocument();
  });

  it('a change made through useExportOptions is persisted in the legacy keys and shows here', async () => {
    seed(meta(), corpus());
    setup();
    const summary = await screen.findByTestId('options-summary');
    expect(summary.querySelector('[data-option="sort"]')).toHaveTextContent(E['scr.report-review.options.off']);
    const { result } = renderHook(() => useExportOptions(), { wrapper: hookWrapper('live').wrapper });
    act(() => result.current[1]({ severitySort: true, golden5: false, language: 'he' }));
    expect(localStorage.getItem(STORAGE_KEYS.exportSeveritySort)).toBe('true');
    expect(localStorage.getItem(STORAGE_KEYS.exportGolden5)).toBe('false');
    expect(localStorage.getItem(STORAGE_KEYS.exportPdfLang)).toBe('he');
    expect(summary.querySelector('[data-option="sort"]')).toHaveTextContent(E['scr.report-review.options.on']);
    expect(summary.querySelector('[data-option="golden5"]')).toHaveTextContent(E['scr.report-review.options.off']);
    expect(await screen.findByTestId('golden-off')).toBeInTheDocument();
  });
});

describe('risk: Review score plus the figure the PDF prints (live)', () => {
  it('keeps Review score and tier (4/3/2/1) and adds the printed percent from calcRiskScore on the same findings', async () => {
    seed(meta(), corpus());
    setup();
    // Review: critical 4 x2 (5, 9) + high 3 x2 + medium 2 x2 + low 1 + info 0 = 8 + 6 + 4 + 1 = 19; the excluded and acknowledged criticals score 0.
    await screen.findByRole('heading', { name: T('scr.report-review.risk.title', { score: 19 }) });
    const printed = calcRiskScore(liveReportDoc.getState().findings);
    // PDF: 10 x2 + 7 x2 + 4 x2 + 1 = 43 over 8 scored findings x 10 = 54 %
    expect(printed.score).toBe(43);
    expect(printed.percent).toBe(54);
    const box = await screen.findByTestId('risk-printed');
    expect(box).toHaveTextContent(T('scr.report-live-p7.review.risk.printed', { percent: 54, label: 'High' }));
    expect(box).toHaveTextContent(E['scr.report-live-p7.review.risk.printedHelp']);
    expect(box.querySelector('[data-percent]')).toHaveAttribute('data-percent', String(printed.percent));
  });

  it('the label follows the report language (what the PDF prints)', () => {
    const rows = [{ severity: 'critical', exception: null }];
    expect(printedRisk(rows, 'en')).toMatchObject({ percent: 100, text: 'Critical' });
    expect(printedRisk(rows, 'he')).toMatchObject({ percent: 100, text: 'קריטי' });
    expect(printedRisk([], 'en')).toMatchObject({ percent: 0, text: '—' });
  });

  it('no findings: says there is no printed score', async () => {
    seed(meta(), []);
    setup();
    expect(await screen.findByTestId('risk-printed')).toHaveTextContent(E['scr.report-live-p7.review.risk.printedNone']);
  });
});

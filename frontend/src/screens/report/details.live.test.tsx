import { act, configure, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { liveReportDoc, mockReportDoc } from '../../data/report';
import { messages } from '../../i18n';
import { initPrefs, usePrefs } from '../../lib/prefs';
import { STORAGE_KEYS } from '../../lib/report/legacy';
import { writeCtx } from '../../lib/report/persistence';
import { EMPTY_CTX } from '../../lib/report/doc';
import { FINDINGS, REPORT } from '../../mocks';
import { routes } from '../../router';
import { resetReportStore } from '../_lib';
import { installFetchMock, type FetchMock } from '../../test/fetchMock';
import { liveRoutes, meAs } from '../../test/fixtures';

/**
 * Phase 5 package A: the live Details step, the save status, the restore / error / conflict notices, the defaults profile, "new
 * report" and what the rail card, topbar, sidebar, Review and Export print. A fresh browser must show NO fixture string anywhere.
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

/** Every string of the mock report and findings that could leak into a live page. */
const fixtureStrings = [
  ...new Set([REPORT.client, REPORT.consultant, REPORT.team, REPORT.footer, REPORT.productId, `v${REPORT.systemVersion}`, REPORT.execSummary.slice(0, 40), ...REPORT.keyTopics.map((k) => k.title), ...FINDINGS.flatMap((f) => [f.id, f.title, f.owner])].filter((s) => s.length > 3)),
];
const leaks = (text: string) => fixtureStrings.filter((s) => text.includes(s));

const meta = (over: Record<string, unknown> = {}) => ({ client: 'Example Client Ltd', subscriptionIds: 'sub-a\nsub-b', cloud: 'AWS', env: 'prod', range: '01/11/2026 - 28/11/2026', consultant: 'Consultant A', reportDate: '02/12/2026', reportRisk: '', execSummary: 'Synthetic summary.', keyTopics: 'Topic one\nTopic two', teamName: 'Team A', orgName: 'Org A', footerText: 'Footer A', coverNote: '', coverImage: null, reportVersion: '1.0', reportLang: 'en', ...over });
const finding = (i: number, over: Record<string, unknown> = {}) => ({ id: `LIVE-00${i}`, title: `Synthetic finding ${i}`, severity: 'medium', category: 'CSPM', description: `Description ${i}`, owner: `Owner ${i}`, recs: ['Step'], ...over });
const seed = (m: Record<string, unknown>, findings: unknown[], ctx?: Partial<typeof EMPTY_CTX>) => {
  const raw = JSON.stringify({ version: 1, meta: m, findings });
  localStorage.setItem(STORAGE_KEYS.autosave, raw);
  if (ctx) writeCtx(localStorage, { ...EMPTY_CTX, ...ctx }, raw);
  return raw;
};
const stored = () => JSON.parse(localStorage.getItem(STORAGE_KEYS.autosave) ?? 'null') as { meta: Record<string, string>; findings: Array<Record<string, unknown>> } | null;
const clientInput = () => screen.findByRole('textbox', { name: /Client name/ });
/** The session answer (editor) arrives after the first paint: the form is read only until it does. */
const editableClient = async () => {
  const input = await clientInput();
  await waitFor(() => expect(input).not.toHaveAttribute('readonly'));
  return input;
};
const readBlob = (b: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsText(b);
  });

describe('live pages never print a fixture string', () => {
  it.each([
    ['/report/details', 'details-form'],
    ['/report/review', 'report-card'],
    ['/report/export', 'report-card'],
  ])('%s on a fresh browser: blank report, blank rail, blank topbar and sidebar', async (url, anchor) => {
    setup(url);
    await screen.findByTestId(anchor);
    await screen.findByTestId('report-card');
    expect(leaks(document.body.textContent ?? '')).toEqual([]);
    expect(screen.getByTestId('rail-client')).toHaveTextContent(E['scr.report-live-a.rail.noClient']);
    expect(screen.getByTestId('rail-product')).toHaveTextContent(/^v1\.0$/);
    expect(screen.getByTestId('rail-score')).toHaveTextContent('0');
    // no findings: the sidebar badge is not drawn, the topbar shows the draft badge of the (blank) report
    expect(screen.queryByText(/^\d+ findings in the report$/)).toBeNull();
    expect(screen.getByText(E['scr.report.draftBadge'].replace('{version}', '1.0'))).toBeInTheDocument();
    // looking at a page writes nothing
    expect(localStorage.getItem(STORAGE_KEYS.autosave)).toBeNull();
    expect(mockReportDoc.getState().hydrated).toBe(false);
  });

  it('the first paint of Details is already blank', () => {
    const router = createMemoryRouter(routes, { initialEntries: ['/report/details'] });
    const { container } = render(<RouterProvider router={router} />);
    expect(leaks(container.textContent ?? '')).toEqual([]);
  });

  it('Overview shows no "draft in progress" card for a blank report, and a real one for a report with content', async () => {
    setup('/');
    await screen.findByRole('table', { name: E['scr.overview.scans.title'] });
    expect(screen.queryByText(E['scr.overview.continue.eyebrow'])).toBeNull();
  });

  it('Overview shows the working report (client, findings, risk) when there is one', async () => {
    seed(meta(), [finding(1, { severity: 'critical', owner: '' }), finding(2)]);
    setup('/');
    expect(await screen.findByText(E['scr.overview.continue.eyebrow'])).toBeInTheDocument();
    const hero = screen.getByText(E['scr.overview.continue.eyebrow']).closest('section') as HTMLElement;
    expect(within(hero).getByText('Example Client Ltd')).toBeInTheDocument();
    expect(hero).toHaveTextContent(/2 findings/);
    expect(leaks(document.body.textContent ?? '')).toEqual([]);
  });
});

describe('Details is the working report', () => {
  it('shows what the autosave holds, restores silently and says so in a banner', async () => {
    const stamp = new Date(2026, 11, 2, 10, 31).getTime();
    seed(meta(), [finding(1), finding(2), finding(3)], { savedAt: stamp });
    setup('/report/details');
    expect(await clientInput()).toHaveValue('Example Client Ltd');
    expect(screen.getByRole('textbox', { name: /Consultant/ })).toHaveValue('Consultant A');
    const banner = await screen.findByTestId('restore-banner');
    expect(banner).toHaveTextContent(/Restored from your last session at .*\(3 findings\)/);
    expect(within(banner.closest('[role="status"]') as HTMLElement).getByRole('button', { name: E['scr.report-live-a.notice.startNew'] })).toBeInTheDocument();
    expect(liveReportDoc.getState().rev).toBe(0);
  });

  it('an edit writes the legacy autosave; a saved range that is not two dates is shown, kept and untouched', async () => {
    const user = userEvent.setup();
    seed(meta({ range: 'Q3 2026 (approx.)', reportRisk: 'High', cloud: 'multi-cloud' }), [finding(1)]);
    setup('/report/details');
    const input = await editableClient();
    expect(screen.getByTestId('range-legacy-note')).toHaveTextContent('Q3 2026 (approx.)');
    await user.clear(input);
    await user.type(input, 'New Client');
    await waitFor(() => expect(stored()?.meta.client).toBe('New Client'));
    const m = stored()?.meta ?? {};
    expect(m.range).toBe('Q3 2026 (approx.)');
    expect(m.reportRisk).toBe('High');
    expect(m.cloud).toBe('multi-cloud');
    expect(m.consultant).toBe('Consultant A');
    // the rail card (which is on the same page) reads the same document
    expect(screen.getByTestId('rail-client')).toHaveTextContent('New Client');
    // the topbar says the report is saved
    await waitFor(() => expect(screen.getByTestId('save-now')).toHaveTextContent(/Saved/));
  });

  it('subscriptions, version, cloud free text and the report target persist in the legacy shape and the sidecar', async () => {
    const user = userEvent.setup();
    seed(meta({ cloud: '', env: '' }), [finding(1)]);
    setup('/report/details');
    await editableClient();
    const version = screen.getByRole('textbox', { name: /Report version/ });
    await user.clear(version);
    await user.type(version, '2.0-draft');
    // cloud: choose Other and type free text
    await user.click(screen.getByRole('combobox', { name: new RegExp(E['scr.report-details.field.cloud']) }));
    await user.click(await screen.findByRole('option', { name: E['scr.report-live-a.cloud.other'] }));
    await user.type(await screen.findByRole('textbox', { name: E['scr.report-live-a.cloud.otherLabel'] }), 'Oracle Cloud');
    // report target: pick a product
    await user.click(screen.getByRole('combobox', { name: new RegExp(E['scr.report-live-a.target.label']) }));
    await user.click(await screen.findByRole('option', { name: /Product B/ }));
    await waitFor(() => expect(stored()?.meta).toMatchObject({ reportVersion: '2.0-draft', cloud: 'Oracle Cloud' }));
    expect(liveReportDoc.getState().ctx.productId).toBe('product-b');
    await waitFor(() => expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.ctx) ?? '{}').ctx.productId).toBe('product-b'));
    // the rail names the product
    expect(screen.getByTestId('rail-product')).toHaveTextContent('product-b v2.0-draft');
  });

  it('a viewer sees the form read only and has no defaults / new-report buttons', async () => {
    api.restore();
    api = installFetchMock(liveRoutes({ extra: [meAs('viewer')] }));
    seed(meta(), [finding(1)]);
    setup('/report/details');
    const input = await clientInput();
    await waitFor(() => expect(input).toHaveAttribute('readonly'));
    expect(screen.queryByRole('button', { name: E['scr.report-details.new.button'] })).toBeNull();
    expect(screen.queryByRole('button', { name: E['scr.report-details.defaults.label'] })).toBeNull();
  });
});

describe('defaults profile (legacy key cspm_report_defaults)', () => {
  it('saves all twelve fields byte-compatibly, loads them into a new report and clears them', async () => {
    const user = userEvent.setup();
    seed(meta({ coverNote: 'Cover', env: 'prod,test' }), [finding(1)]);
    setup('/report/details');
    await editableClient();
    await user.click(await screen.findByRole('button', { name: E['scr.report-details.defaults.label'] }));
    await user.click(await screen.findByRole('menuitem', { name: E['scr.report-details.defaults.save'] }));
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.defaults) ?? 'null') as Record<string, string>;
    expect(saved).toEqual({
      'report-client': 'Example Client Ltd',
      'report-subscription-ids': 'sub-a\nsub-b',
      'report-cloud': 'AWS',
      'report-consultant': 'Consultant A',
      'report-team-name': 'Team A',
      'report-org-name': 'Org A',
      'report-footer-text': 'Footer A',
      'report-cover-note': 'Cover',
      'report-lang': 'en',
      'report-exec-summary': 'Synthetic summary.',
      'report-key-topics': 'Topic one\nTopic two',
      'report-env-stage': 'prod,test',
    });
    // New report: confirm, findings are gone, the profile is applied, the previous report is kept as a backup
    const before = localStorage.getItem(STORAGE_KEYS.autosave);
    await user.click(screen.getByRole('button', { name: E['scr.report-details.new.button'] }));
    expect(await screen.findByText(/findings, including notes/)).toHaveTextContent(/^1 findings/);
    await user.click(await screen.findByRole('button', { name: E['scr.report-details.new.confirm'] }));
    await waitFor(() => expect(stored()?.findings).toEqual([]));
    expect(stored()?.meta).toMatchObject({ client: 'Example Client Ltd', consultant: 'Consultant A', env: 'prod,test', range: '' });
    expect(localStorage.getItem(STORAGE_KEYS.backupPrev)).toBe(before);
    // clear
    await user.click(screen.getByRole('button', { name: E['scr.report-details.defaults.label'] }));
    await user.click(await screen.findByRole('menuitem', { name: E['scr.report-details.defaults.clear'] }));
    expect(localStorage.getItem(STORAGE_KEYS.defaults)).toBeNull();
  });

  it('an empty browser with a saved profile starts the report with it (auto-load)', async () => {
    localStorage.setItem(STORAGE_KEYS.defaults, JSON.stringify({ 'report-client': 'Profile Client', 'report-consultant': 'Profile Consultant', 'report-cloud': 'GCP', 'report-lang': 'he' }));
    setup('/report/details');
    expect(await clientInput()).toHaveValue('Profile Client');
    expect(screen.getByRole('textbox', { name: /Consultant/ })).toHaveValue('Profile Consultant');
  });

  it('a corrupt profile is ignored, not fatal', async () => {
    localStorage.setItem(STORAGE_KEYS.defaults, '{not json');
    setup('/report/details');
    expect(await clientInput()).toHaveValue('');
  });
});

describe('restore banner: start new report', () => {
  it('"Start new report" asks first, then empties the report and keeps the old one as a backup', async () => {
    const user = userEvent.setup();
    const raw = seed(meta(), [finding(1), finding(2)]);
    setup('/report/details');
    const banner = (await screen.findByTestId('restore-banner')).closest('[role="status"]') as HTMLElement;
    await user.click(within(banner).getByRole('button', { name: E['scr.report-live-a.notice.startNew'] }));
    await user.click(await screen.findByRole('button', { name: E['scr.report-details.new.confirm'] }));
    await waitFor(() => expect(stored()?.findings).toEqual([]));
    expect(localStorage.getItem(STORAGE_KEYS.backupPrev)).toBe(raw);
    expect(screen.queryByTestId('restore-banner')).toBeNull();
  });
});

describe('save status and the failure states', () => {
  it('a full browser storage: the report stays in memory, the topbar says "Save failed", the banner offers retry and a JSON download', async () => {
    const user = userEvent.setup();
    seed(meta(), [finding(1)]);
    setup('/report/details');
    const input = await editableClient();
    const real = Storage.prototype.setItem;
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === STORAGE_KEYS.autosave) throw new DOMException('full', 'QuotaExceededError');
      return real.call(this, key, value);
    });
    await user.type(input, ' Typed');
    expect(await screen.findByText(E['kit.layout.save.error'])).toBeInTheDocument();
    const banner = await screen.findByText(E['scr.report-live-a.notice.failTitle']);
    expect(within(banner.closest('[role="alert"]') as HTMLElement).getByText(E['scr.report-live-a.notice.failQuota'])).toBeInTheDocument();
    expect(liveReportDoc.getState().persist).toMatchObject({ status: 'error', failure: 'quota' });
    // nothing was lost: what the user typed is still on the page and in the document
    expect(input).toHaveValue('Example Client Ltd Typed');
    // download JSON: the blob carries the current report
    const urls: Blob[] = [];
    URL.createObjectURL = vi.fn((b: Blob) => (urls.push(b), 'blob:report'));
    URL.revokeObjectURL = vi.fn();
    await user.click(within(banner.closest('[role="alert"]') as HTMLElement).getByRole('button', { name: E['scr.report-live-a.notice.download'] }));
    expect(urls).toHaveLength(1);
    const json = JSON.parse(await readBlob(urls[0] as Blob)) as { meta: Record<string, string> };
    expect(json.meta.client).toBe('Example Client Ltd Typed');
    // storage works again: Retry saves and the banner goes away
    vi.restoreAllMocks();
    await user.click(within(banner.closest('[role="alert"]') as HTMLElement).getByRole('button', { name: E['scr.report-live-a.notice.retry'] }));
    await waitFor(() => expect(screen.queryByText(E['scr.report-live-a.notice.failTitle'])).toBeNull());
    expect(stored()?.meta.client).toBe('Example Client Ltd Typed');
  });

  it('click-to-save writes at once, from the keyboard too', async () => {
    const user = userEvent.setup();
    seed(meta(), [finding(1)]);
    setup('/report/details');
    const input = await editableClient();
    await user.type(input, '!');
    const button = screen.getByTestId('save-now');
    button.focus();
    await user.keyboard('{Enter}');
    expect(stored()?.meta.client).toBe('Example Client Ltd!');
  });

  it('a stored report from a newer app version is never overwritten: saving is paused and the way out is a download', async () => {
    const user = userEvent.setup();
    const raw = JSON.stringify({ version: 2, meta: meta(), findings: [] });
    localStorage.setItem(STORAGE_KEYS.autosave, raw);
    setup('/report/details');
    const input = await editableClient();
    expect(await screen.findByText(E['scr.report-live-a.notice.futureTitle'])).toBeInTheDocument();
    expect(screen.getByTestId('save-paused')).toBeInTheDocument();
    await user.type(input, 'abc');
    await act(async () => void liveReportDoc.getState().flush());
    expect(localStorage.getItem(STORAGE_KEYS.autosave)).toBe(raw);
  });

  it('unreadable stored data is set aside, a blank report starts and the notice offers the unreadable text', async () => {
    localStorage.setItem(STORAGE_KEYS.autosave, '{"version":1,"meta":');
    setup('/report/details');
    expect(await screen.findByText(E['scr.report-live-a.notice.corruptTitle'])).toBeInTheDocument();
    expect(screen.getByRole('button', { name: E['scr.report-live-a.notice.corruptDownload'] })).toBeInTheDocument();
    expect(localStorage.getItem(STORAGE_KEYS.corrupt)).toBe('{"version":1,"meta":');
  });

  it('another tab / the old app saved while this page has unsaved edits: autosave pauses and the user chooses', async () => {
    const user = userEvent.setup();
    seed(meta(), [finding(1)]);
    setup('/report/details');
    const input = await editableClient();
    await user.type(input, ' mine');
    const theirs = JSON.stringify({ version: 1, meta: meta({ client: 'Their Client' }), findings: [finding(9)] });
    localStorage.setItem(STORAGE_KEYS.autosave, theirs);
    act(() => void window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEYS.autosave })));
    const title = await screen.findByText(E['scr.report-live-a.notice.conflictTitle']);
    const banner = title.closest('[role="alert"]') as HTMLElement;
    expect(screen.getByTestId('save-paused')).toBeInTheDocument();
    // paused: nothing overwrites theirs
    await act(async () => void liveReportDoc.getState().flush());
    expect(localStorage.getItem(STORAGE_KEYS.autosave)).toBe(theirs);
    await user.click(within(banner).getByRole('button', { name: E['scr.report-live-a.notice.keepMine'] }));
    await waitFor(() => expect(stored()?.meta.client).toBe('Example Client Ltd mine'));
    expect(screen.queryByText(E['scr.report-live-a.notice.conflictTitle'])).toBeNull();
  });

  it('"use theirs" adopts what the other writer stored', async () => {
    const user = userEvent.setup();
    seed(meta(), [finding(1)]);
    setup('/report/details');
    await user.type(await editableClient(), ' mine');
    localStorage.setItem(STORAGE_KEYS.autosave, JSON.stringify({ version: 1, meta: meta({ client: 'Their Client' }), findings: [] }));
    act(() => void window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEYS.autosave })));
    const banner = (await screen.findByText(E['scr.report-live-a.notice.conflictTitle'])).closest('[role="alert"]') as HTMLElement;
    await user.click(within(banner).getByRole('button', { name: E['scr.report-live-a.notice.useTheirs'] }));
    await waitFor(() => expect(screen.getByRole('textbox', { name: /Client name/ })).toHaveValue('Their Client'));
  });
});

describe('readiness reads the working report', () => {
  it('real values: critical findings without an owner, unreviewed summary, duplicates not checked, stale memory, sidebar badge', async () => {
    seed(meta({ execSummary: 'A summary.', keyTopics: '' }), [finding(1, { severity: 'critical', owner: '' }), finding(2, { severity: 'critical', owner: '' }), finding(3)], {
      unmatchedMemory: { entries: [{ title: 'old' }, { title: 'older' }], scope: null },
    });
    setup('/report/review');
    const card = await screen.findByTestId('report-card');
    const list = within(card).getByTestId('readiness-open');
    expect(list).toHaveTextContent('Critical findings without an owner: 2');
    expect(list).toHaveTextContent(E['scr.report-live-a.check.duplicatesNotChecked']);
    expect(list).toHaveTextContent('Memory entries with no match in the last scan: 2');
    expect(list).toHaveTextContent(E['scr.report-review.check.drafts']);
    expect(list).toHaveTextContent(E['scr.nav.ready.topics']);
    // risk: two critical (4+4) + one medium (2) = 10
    expect(screen.getByTestId('rail-score')).toHaveTextContent('10');
    expect((await screen.findAllByText('3 findings in the report')).length).toBeGreaterThan(0);
    // approving the summary in Review is remembered in the sidecar and clears the warning
    const user = userEvent.setup();
    await user.click(await screen.findByRole('checkbox', { name: E['scr.report-review.summary.approve'] }));
    await waitFor(() => expect(within(card).getByTestId('readiness-open')).not.toHaveTextContent(E['scr.report-review.check.drafts']));
    await waitFor(() => expect(JSON.parse(localStorage.getItem(STORAGE_KEYS.ctx) ?? '{}').ctx.summaryApproved).toBe(true));
  });

  it('Review edits the same executive summary and key topics the PDF and the readiness read', async () => {
    const user = userEvent.setup();
    seed(meta({ execSummary: '', keyTopics: '' }), [finding(1)]);
    setup('/report/review');
    const summary = await screen.findByRole('textbox', { name: E['scr.report-review.summary.title'] });
    await user.type(summary, 'Typed summary');
    await user.type(screen.getByRole('textbox', { name: E['scr.report-review.topics.title'] }), 'Topic A');
    await waitFor(() => expect(stored()?.meta).toMatchObject({ execSummary: 'Typed summary', keyTopics: 'Topic A' }));
    expect(screen.getByTestId('readiness-open')).not.toHaveTextContent(E['scr.report-export.ver.blockSummary']);
  });

  it('Export prints the real report: file name from the version, no fixture history, no fixture text in the preview', async () => {
    const user = userEvent.setup();
    seed(meta({ reportVersion: '3.2' }), [finding(1)], { productId: 'product-b' });
    setup('/report/export');
    await screen.findByTestId('report-card');
    await user.click(await screen.findByRole('button', { name: E['scr.report-export.pdf.preview'] }));
    await screen.findByRole('dialog');
    // Phase 7 D: the preview is the REAL report HTML in a sandboxed frame (it used to be the schematic paper)
    const html = (await screen.findByTestId('report-frame')).getAttribute('srcdoc') ?? '';
    expect(html).toContain('Example Client Ltd');
    expect(html).toContain('3.2');
    expect(leaks(html)).toEqual([]);
    expect(leaks(document.body.textContent ?? '')).toEqual([]);
  });
});

describe('mock mode is unchanged', () => {
  it('/mock/report/details still shows the fixture report and never touches the live document or storage', async () => {
    setup('/mock/report/details');
    expect(await screen.findByRole('textbox', { name: /Client name/ })).toHaveValue(REPORT.client);
    expect(liveReportDoc.getState().hydrated).toBe(false);
    expect(localStorage.getItem(STORAGE_KEYS.autosave)).toBeNull();
    expect(screen.queryByTestId('report-notices')).toBeNull();
  });
});

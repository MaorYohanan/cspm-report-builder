import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetApiClientState } from '../../api/client';
import { resetDefaultCoverCache } from '../../data/defaultCover';
import { HAS_EXPORTED_KEY, resetExportSession } from '../../data/exports';
import { liveReportDoc, mockReportDoc } from '../../data/report';
import { messages, translate, type MessageKey, type Params } from '../../i18n';
import { toast } from '../../kit/overlays';
import { resetDialogs } from '../../kit/overlays/dialogStore';
import { initPrefs, usePrefs } from '../../lib/prefs';
import { saveBlob } from '../../lib/saveBlob';
import { routes } from '../../router';
import { installFetchMock, type FetchMock, type MockRoute } from '../../test/fetchMock';
import { liveRoutes, meAs } from '../../test/fixtures';
import { resetReportStore } from '../_lib';

/*
 * Phase 7 package D: the Export step on the REAL working report and the REAL routes (fetch mock). The report is SYNTHETIC; it carries the browser-only
 * fields that must never leave (notes, the half-typed form, a Wiz key). No PDF is rendered here: the bodies are proven, the render is checked in a browser.
 */
vi.mock('../../lib/saveBlob', () => ({ saveBlob: vi.fn() }));

const T = (key: MessageKey, params?: Params) => translate('en', key, params);
const E = messages.en;
const CANARY = 'LEAK-CANARY';
const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const PNG_URL = `data:image/png;base64,${btoa(String.fromCharCode(...PNG))}`;
const FILE = new Uint8Array([1, 2, 3, 4]);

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
const saved = vi.mocked(saveBlob);

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetReportStore();
  resetExportSession();
  resetDefaultCoverCache();
  resetApiClientState();
  liveReportDoc.getState().reset();
  mockReportDoc.getState().reset();
  saved.mockClear();
  act(() => usePrefs.setState({ theme: 'light', density: 'comfortable', lang: 'en' }));
  initPrefs();
});
afterEach(() => {
  api?.restore();
  resetDialogs();
  toast.dismiss();
  vi.restoreAllMocks();
  liveReportDoc.getState().reset();
});

const finding = (id: string, over: Record<string, unknown> = {}) => ({
  id,
  title: `Finding ${id}`,
  severity: 'medium',
  category: 'CSPM',
  description: `Description ${id}`,
  impact: `Impact ${id}`,
  recs: ['Fix it'],
  owner: 'Owner A',
  priority: 'P2',
  ...over,
});

const FINDINGS = [
  finding('F-1', { title: 'Open storage bucket costs $& more', severity: 'critical', notes: [{ text: CANARY, time: 't' }], _wizSourceId: CANARY, _ruleKey: 'rule-a' }),
  finding('F-2', { title: 'Weak password policy', severity: 'high' }),
  finding('F-3', { title: 'Acknowledged finding', severity: 'low', exception: { active: true, reason: 'noted', kind: 'acknowledge' } }),
  finding('F-4', { title: 'Excluded finding', severity: 'high', exception: { active: true, reason: 'accepted' } }),
];

interface SeedOptions {
  findings?: unknown[];
  meta?: Record<string, unknown>;
  loaded?: { version: string; status: 'draft' | 'published' } | null;
}
function seedReport({ findings = FINDINGS, meta = {}, loaded = null }: SeedOptions = {}) {
  const store = liveReportDoc.getState();
  store.loadSnapshot(
    {
      version: 1,
      meta: { client: 'Client A', cloud: 'GCP', env: 'prod,dev', reportDate: '3/12/2026', consultant: 'Consultant A', teamName: 'Team A', footerText: 'Footer A', execSummary: 'Synthetic summary', reportVersion: '1.0', reportLang: 'en', ...meta },
      findings,
      formDraft: { editingIndex: null, id: 'F-9', title: CANARY, severity: 'high', category: 'CSPM', description: '', impact: '', technical: '', policies: '', recs: '', prioritySelect: '', priorityCustom: '', evidence: [] },
    },
    'file',
  );
  if (loaded) store.setCtx({ productId: 'product-b', loaded });
}

const COVER: MockRoute = { url: '/assets/cover.png', body: PNG, headers: { 'Content-Type': 'image/png' } };
const fileRoute = (url: string, mime: string, extra: Partial<MockRoute> = {}): MockRoute => ({ method: 'POST', url, body: FILE, headers: { 'Content-Type': mime, 'Content-Disposition': 'attachment; filename="server-slug.bin"' }, ...extra });
const PDF = (extra?: Partial<MockRoute>) => fileRoute('/api/render-pdf', 'application/pdf', extra);
const ZIP = (extra?: Partial<MockRoute>) => fileRoute('/api/export-zip', 'application/zip', extra);
const HTMLX = (extra?: Partial<MockRoute>) => fileRoute('/api/export/html', 'text/html', extra);
const XLSX = (extra?: Partial<MockRoute>) => fileRoute('/api/export/xlsx', 'application/octet-stream', extra);

function setup(extra: readonly MockRoute[] = [], url = '/report/export') {
  api = installFetchMock(liveRoutes({ extra: [...extra, COVER] }));
  const router = createMemoryRouter(routes, { initialEntries: [url] });
  const user = userEvent.setup();
  const view = render(<RouterProvider router={router} />);
  return { router, user, view };
}

const pdfButton = () => screen.findByRole('button', { name: T('scr.report-export.pdf.export') });
const tile = (name: MessageKey) => screen.getByRole('button', { name: T('scr.report-export.fmt.downloadAria', { name: T(name) }) });
/** The session answer (editor) arrives after the first paint: the write controls are closed until it does. */
const readyEditor = async () => {
  const b = await pdfButton();
  await waitFor(() => expect(b).toBeEnabled());
  return b;
};
const posts = (path: string) => api.callsTo('POST', path);
const lastHtml = () => (posts('/api/render-pdf').at(-1)?.body as { html: string }).html;
const flag = () => localStorage.getItem(HAS_EXPORTED_KEY);
const readBlob = (b: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsText(b);
  });

describe('export (live): PDF', () => {
  it('builds the report HTML from the working report, POSTs {html, meta}, saves under the legacy name, writes cspm_has_exported, lists it in the session history', async () => {
    seedReport();
    const { user } = setup([PDF()]);
    await user.click(await readyEditor());
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    const [call] = posts('/api/render-pdf');
    const body = call?.body as { html: string; meta: Record<string, string> };
    expect(Object.keys(body).sort()).toEqual(['html', 'meta']);
    expect(body.meta).toEqual({ client: 'Client A', cloud: 'GCP', env: 'dev,prod', reportDate: '03/12/2026', consultant: 'Consultant A', teamName: 'Team A', footerText: 'Footer A' });
    // the HTML is the builder's: the client, the findings (acknowledged one left out), the draft watermark never (no isDraft)
    expect(body.html).toContain('Client A');
    expect(body.html).toContain('Weak password policy');
    expect(body.html).toContain('Open storage bucket costs $&amp; more');
    expect(body.html).not.toContain('Acknowledged finding');
    expect(body.html).not.toContain(CANARY);
    const [blob, name] = saved.mock.calls[0] as [Blob, string];
    expect(name).toBe('cspm_report_Client_A_GCP_dev-prod_03-12-2026.pdf');
    expect(blob.size).toBe(FILE.length);
    expect(flag()).toBe('1');
    expect(await screen.findByText(T('scr.report-export.pdf.doneToast', { file: name }))).toBeInTheDocument();
    const history = screen.getByRole('list', { name: T('scr.report-export.hist.title') });
    expect(within(history).getAllByRole('listitem')[0]).toHaveTextContent(name);
  });

  it('the default cover (/assets/cover.png) goes into the HTML; without it the report is built with no cover (silent)', async () => {
    seedReport();
    const first = setup([PDF()]);
    await first.user.click(await readyEditor());
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(lastHtml()).toContain(PNG_URL);
    first.view.unmount();
    api.restore();
    saved.mockClear();
    resetDefaultCoverCache();
    // the same report, the cover file answers 404
    api = installFetchMock(liveRoutes({ extra: [PDF(), { url: '/assets/cover.png', status: 404, body: 'nope' }] }));
    const router = createMemoryRouter(routes, { initialEntries: ['/report/export'] });
    render(<RouterProvider router={router} />);
    const user = userEvent.setup();
    await user.click(await readyEditor());
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(lastHtml()).not.toContain(PNG_URL);
    expect(lastHtml()).toContain('Client A');
  });

  it('Golden 5 on / off changes the posted HTML; the option is the legacy localStorage key', async () => {
    seedReport();
    const { user } = setup([PDF()]);
    await user.click(await readyEditor());
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(lastHtml()).toContain('id="golden5"');
    // the chapter holds the active findings only: the excluded (active exception) one is not in it
    const chapter = lastHtml().slice(lastHtml().indexOf('id="golden5"'), lastHtml().indexOf('id="findings-summary"'));
    expect(chapter).toContain('Open storage bucket costs');
    expect(chapter).toContain('Weak password policy');
    expect(chapter).not.toContain('Excluded finding');

    await user.click(screen.getByRole('switch', { name: new RegExp(T('scr.report-export.pdf.golden')) }));
    expect(localStorage.getItem('export-golden5-enabled')).toBe('false');
    await user.click(screen.getByRole('button', { name: T('scr.report-export.pdf.export') }));
    await waitFor(() => expect(posts('/api/render-pdf')).toHaveLength(2));
    expect(lastHtml()).not.toContain('id="golden5"');
  });

  it('the golden list on the card is the builder\'s own pick (active findings only, severity order)', async () => {
    seedReport();
    setup([PDF()]);
    const list = await screen.findByTestId('golden5-preview');
    const items = within(list).getAllByRole('listitem').map((li) => li.textContent);
    expect(items).toHaveLength(2);
    expect(items[0]).toContain('Open storage bucket costs');
    expect(items[1]).toContain('Weak password policy');
  });

  it('severity sort and the report language reach the builder', async () => {
    seedReport();
    const { user } = setup([PDF()]);
    await readyEditor();
    const plain = (await (async () => {
      await user.click(screen.getByRole('button', { name: T('scr.report-export.pdf.export') }));
      await waitFor(() => expect(posts('/api/render-pdf')).toHaveLength(1));
      return lastHtml();
    })());
    await user.click(screen.getByRole('switch', { name: new RegExp(T('scr.report-export.pdf.sort')) }));
    await user.click(screen.getByRole('radio', { name: T('lang.he') }));
    await user.click(screen.getByRole('button', { name: T('scr.report-export.pdf.export') }));
    await waitFor(() => expect(posts('/api/render-pdf')).toHaveLength(2));
    expect(lastHtml()).not.toBe(plain);
    expect(lastHtml()).toContain('lang="he"');
    expect(plain).toContain('lang="en"');
  });

  it('shows the busy state, ignores a double click and sends exactly one request', async () => {
    seedReport();
    const { user } = setup([PDF({ delayMs: 250 })]);
    const button = await readyEditor();
    await user.dblClick(button);
    expect(await screen.findByRole('button', { name: T('scr.report-export.pdf.exporting') })).toHaveAttribute('aria-busy', 'true');
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(posts('/api/render-pdf')).toHaveLength(1);
  });

  it('the mock hooks (?pdf=fail, ?payload=over) do nothing in the live app', async () => {
    seedReport();
    const { user } = setup([PDF()], '/report/export?pdf=fail&payload=over&fail=403');
    await user.click(await readyEditor());
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId('payload-warning')).toBeNull();
  });

  it('measures the exact request size and says so (no estimate)', async () => {
    seedReport();
    setup([PDF()]);
    const line = await screen.findByTestId('payload-size');
    await waitFor(() => expect(line).toHaveTextContent(/Size of the report content sent to the server: .* MB|KB/));
    expect(screen.getByTestId('pdf-estimate')).toHaveTextContent(/Rough estimate/);
  });

  it('PDF export of a loaded draft carries no watermark (no isDraft, decision D7)', async () => {
    seedReport({ loaded: { version: '1.1', status: 'draft' } });
    const { user } = setup([PDF()]);
    await user.click(await readyEditor());
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(lastHtml()).not.toMatch(/draft-watermark|DRAFT/);
  });
});

describe('export (live): errors, each with its copy, and retry where it can help', () => {
  const cases: ReadonlyArray<readonly [string, Partial<MockRoute>, MessageKey, boolean]> = [
    ['400', { status: 400, body: { error: 'Missing html' } }, 'scr.report-live-p7.err.badRequest', false],
    ['403', { status: 403, body: { error: 'Forbidden' } }, 'scr.report-live-p7.err.forbidden', false],
    ['413 json', { status: 413, body: { error: 'too big' } }, 'scr.report-live-p7.err.tooLarge', false],
    ['413 html page', { status: 413, body: '<html><title>413 Request Entity Too Large</title></html>', headers: { 'Content-Type': 'text/html' } }, 'scr.report-live-p7.err.tooLarge', false],
    ['429', { status: 429, body: { error: 'rate limit' } }, 'scr.report-live-p7.err.rateLimit', true],
    ['500', { status: 500, body: { error: 'boom' } }, 'scr.report-live-p7.err.server', true],
    ['network', { networkError: true }, 'scr.report-live-p7.err.network', true],
  ];
  it.each(cases)('%s', async (_name, failure, key, retryable) => {
    seedReport();
    const { user } = setup([PDF({ ...failure, times: 1 }), PDF()]);
    await user.click(await readyEditor());
    expect(await screen.findByText(T('scr.report-export.pdf.errorToast'))).toBeInTheDocument();
    expect(screen.getByText(T(key))).toBeInTheDocument();
    expect(saved).not.toHaveBeenCalled();
    expect(flag()).toBeNull();
    const retry = screen.queryByRole('button', { name: T('scr.state.retry') });
    if (!retryable) {
      expect(retry).toBeNull();
      return;
    }
    await user.click(retry as HTMLElement);
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(posts('/api/render-pdf')).toHaveLength(2);
    expect(flag()).toBe('1');
  });
});

describe('export (live): other formats', () => {
  it('ZIP: {html, meta, findings}; the same HTML as the PDF with Golden 5 (D14); acknowledged, notes, uid, Wiz key, form draft and cover image stay out', async () => {
    seedReport({ meta: { coverImage: PNG_URL } });
    const { user } = setup([ZIP()]);
    await readyEditor();
    await user.click(tile('scr.report-export.fmt.zip'));
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    const [call] = posts('/api/export-zip');
    const body = call?.body as { html: string; meta: Record<string, unknown>; findings: Array<Record<string, unknown>> };
    expect(Object.keys(body).sort()).toEqual(['findings', 'html', 'meta']);
    expect(body.html).toContain('id="golden5"');
    expect(body.meta).not.toHaveProperty('coverImage');
    expect(body.meta.client).toBe('Client A');
    expect(body.findings.map((f) => f.id)).toEqual(['F-1', 'F-2', 'F-4']);
    const text = JSON.stringify(body);
    expect(text).not.toContain(CANARY);
    for (const f of body.findings) expect(f).not.toHaveProperty('uid');
    const [, name] = saved.mock.calls[0] as [Blob, string];
    expect(name).toBe('cspm_report_Client_A_GCP_dev-prod_03-12-2026.zip');
    expect(flag()).toBe('1');
  });

  it('interactive HTML and XLSX: {version, meta, findings} / {meta, findings}, nothing browser-only, no flag', async () => {
    seedReport({ meta: { coverImage: PNG_URL } });
    const { user } = setup([HTMLX(), XLSX()]);
    await readyEditor();
    await user.click(tile('scr.report-export.fmt.html'));
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    await user.click(tile('scr.report-export.fmt.xlsx'));
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(2));
    const htmlBody = posts('/api/export/html')[0]?.body as { version: number; meta: Record<string, unknown>; findings: Array<Record<string, unknown>> };
    const xlsxBody = posts('/api/export/xlsx')[0]?.body as { meta: Record<string, unknown>; findings: Array<Record<string, unknown>> };
    expect(Object.keys(htmlBody).sort()).toEqual(['findings', 'meta', 'version']);
    expect(Object.keys(xlsxBody).sort()).toEqual(['findings', 'meta']);
    for (const b of [htmlBody, xlsxBody]) {
      expect(b.meta).not.toHaveProperty('coverImage');
      expect(b.findings.map((f) => f.id)).toEqual(['F-1', 'F-2', 'F-4']);
      expect(JSON.stringify(b)).not.toContain(CANARY);
    }
    expect(saved.mock.calls.map((c) => c[1])).toEqual(['cspm_report_Client_A_GCP_dev-prod_03-12-2026.html', 'cspm_report_Client_A_GCP_dev-prod_03-12-2026.xlsx']);
    expect(flag()).toBeNull();
  });

  it('a report with only acknowledged findings has nothing to export: the guard shows, the tile is disabled, nothing is sent', async () => {
    seedReport({ findings: [FINDINGS[2]] });
    setup([XLSX()]);
    await screen.findByText(T('scr.report-export.pdf.guardTitle'));
    // the page itself says "no findings" (the report has only an acknowledged one): the tile is disabled
    expect(tile('scr.report-export.fmt.xlsx')).toBeDisabled();
    expect(posts('/api/export/xlsx')).toHaveLength(0);
  });

  it('with only acknowledged findings the CSV stays available (the legacy page only checked that the list was not empty) and keeps them', async () => {
    seedReport({ findings: [FINDINGS[2]] });
    const { user } = setup();
    await screen.findByText(T('scr.report-export.pdf.guardTitle'));
    expect(tile('scr.report-export.fmt.zip')).toBeDisabled();
    expect(tile('scr.report-export.fmt.csv')).toBeEnabled();
    await user.click(tile('scr.report-export.fmt.csv'));
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(await readBlob((saved.mock.calls[0] as [Blob, string])[0])).toContain('Acknowledged finding');
  });

  it('the tiles name the file the download really gets (legacy name from client / cloud / env / date), and the regression switch is not a live control here', async () => {
    seedReport();
    setup();
    await screen.findByRole('heading', { name: T('scr.report-export.pdf.title') });
    await waitFor(() => expect(document.querySelector('[data-format="zip"] p.font-mono')?.textContent).toBe('cspm_report_Client_A_GCP_dev-prod_03-12-2026.zip'));
    expect(screen.getByText('cspm_report_Client_A_GCP_dev-prod_03-12-2026.xlsx')).toBeInTheDocument();
    expect(within(screen.getByTestId('regression-option')).getByRole('switch')).toBeDisabled();
  });

  it('CSV and the JSON configuration are built in the browser: no request at all; CSV keeps acknowledged findings, the JSON has no form draft or notes', async () => {
    seedReport();
    const { user } = setup();
    await screen.findByRole('heading', { name: T('scr.report-export.pdf.title') });
    const before = api.calls.length;
    await user.click(tile('scr.report-export.fmt.csv'));
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    await user.click(tile('scr.report-export.fmt.json'));
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(2));
    expect(api.calls.slice(before).filter((c) => c.method !== 'GET')).toHaveLength(0);
    expect(api.calls.slice(before).filter((c) => /export|render/.test(c.path))).toHaveLength(0);
    const [csvBlob, csvName] = saved.mock.calls[0] as [Blob, string];
    const [jsonBlob, jsonName] = saved.mock.calls[1] as [Blob, string];
    expect(csvName).toBe('cspm_report_Client_A_GCP_dev-prod_03-12-2026.csv');
    expect(jsonName).toBe('cspm_report_Client_A_GCP_dev-prod_03-12-2026.json');
    expect(await readBlob(csvBlob)).toContain('Acknowledged finding');
    const json = JSON.parse(await readBlob(jsonBlob)) as { meta: { client: string }; findings: Array<{ id: string }>; formDraft?: unknown };
    expect(json.meta.client).toBe('Client A');
    expect(json.findings.map((f) => f.id)).toEqual(['F-1', 'F-2', 'F-3', 'F-4']);
    expect(json).not.toHaveProperty('formDraft');
    expect(JSON.stringify(json)).not.toContain(CANARY);
    expect(flag()).toBeNull();
  });

  it('the report-HTML download is the preview HTML (no Golden 5; the Draft mark only for a loaded draft) and writes the flag', async () => {
    seedReport({ loaded: { version: '1.1', status: 'draft' } });
    const { user } = setup();
    await readyEditor();
    await user.click(tile('scr.report-export.fmt.preview'));
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    const [blob, name] = saved.mock.calls[0] as [Blob, string];
    const html = await readBlob(blob);
    expect(name).toBe('cspm_report_Client_A_GCP_dev-prod_03-12-2026.html');
    expect(html).toContain('Client A');
    expect(html).not.toContain('id="golden5"');
    expect(html).toMatch(/draft|DRAFT|טיוטה/);
    expect(flag()).toBe('1');
    expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('a failing server format (500) shows its copy with retry', async () => {
    seedReport();
    const { user } = setup([XLSX({ status: 500, body: { error: 'x' }, times: 1 }), XLSX()]);
    await readyEditor();
    await user.click(tile('scr.report-export.fmt.xlsx'));
    expect(await screen.findByText(T('scr.report-export.fmt.errorToast', { name: T('scr.report-export.fmt.xlsx') }))).toBeInTheDocument();
    expect(screen.getByText(T('scr.report-live-p7.err.server'))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: T('scr.state.retry') }));
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
  });
});

describe('export (live): the preview', () => {
  it('shows the REAL report HTML in an isolated frame: sandbox without allow-scripts or allow-same-origin', async () => {
    seedReport();
    const { user } = setup();
    await readyEditor();
    await user.click(screen.getByRole('button', { name: T('scr.report-export.pdf.preview') }));
    const frame = (await screen.findByTestId('report-frame')) as HTMLIFrameElement;
    expect(frame.getAttribute('sandbox')).toBe('');
    expect(frame.getAttribute('sandbox')).not.toMatch(/allow-scripts|allow-same-origin/);
    const doc = frame.getAttribute('srcdoc') ?? '';
    expect(doc).toContain('Client A');
    expect(doc).toContain('id="golden5"');
    expect(frame.hasAttribute('src')).toBe(false);
    expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });

  it('the tile preview is the HTML preview: Draft mark of a loaded draft, never Golden 5; the dialog has no second download', async () => {
    seedReport({ loaded: { version: '1.1', status: 'draft' } });
    const { user } = setup();
    await readyEditor();
    await user.click(within(screen.getByText(T('scr.report-export.fmt.preview')).closest('li') as HTMLElement).getByRole('button', { name: T('scr.report-export.fmt.open') }));
    const frame = (await screen.findByTestId('report-frame')) as HTMLIFrameElement;
    const doc = frame.getAttribute('srcdoc') ?? '';
    expect(doc).not.toContain('id="golden5"');
    expect(doc).toMatch(/draft|DRAFT|טיוטה/);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByRole('button', { name: /download/i })).toBeNull();
    expect(within(dialog).getByRole('button', { name: T('scr.report-live-p7.export.preview.openTab') })).toBeEnabled();
  });

  it('"Open in a new tab" uses a Blob URL (no document.write)', async () => {
    seedReport();
    const create = vi.fn(() => 'blob:report-1');
    const revoke = vi.fn();
    Object.assign(URL, { createObjectURL: create, revokeObjectURL: revoke });
    const opened = { opener: 'x' as unknown };
    const open = vi.spyOn(window, 'open').mockReturnValue(opened as unknown as Window);
    const { user } = setup();
    await readyEditor();
    await user.click(screen.getByRole('button', { name: T('scr.report-export.pdf.preview') }));
    await screen.findByTestId('report-frame');
    await user.click(screen.getByRole('button', { name: T('scr.report-live-p7.export.preview.openTab') }));
    expect(create).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith('blob:report-1', '_blank');
    expect(opened.opener).toBeNull();
    const blob = (create.mock.calls[0] as unknown as [Blob])[0];
    expect(blob.type).toBe('text/html');
  });

  it('a blocked pop-up says so and offers the download instead', async () => {
    seedReport();
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:report-2'), revokeObjectURL: vi.fn() });
    vi.spyOn(window, 'open').mockReturnValue(null);
    const { user } = setup();
    await readyEditor();
    await user.click(screen.getByRole('button', { name: T('scr.report-export.pdf.preview') }));
    await screen.findByTestId('report-frame');
    await user.click(screen.getByRole('button', { name: T('scr.report-live-p7.export.preview.openTab') }));
    expect(await screen.findByText(T('scr.report-live-p7.export.preview.blocked'))).toBeInTheDocument();
    expect(screen.getByText(T('scr.report-live-p7.export.preview.blockedHint'))).toBeInTheDocument();
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: T('kit.overlays.close') }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await user.click(screen.getByRole('button', { name: T('scr.report-live-p7.export.preview.blockedDownload') }));
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect((saved.mock.calls[0] as [Blob, string])[1]).toMatch(/\.html$/);
  });
});

describe('export (live): viewer role', () => {
  it('PDF, ZIP, interactive HTML and XLSX are disabled with a note; CSV, JSON, preview and report HTML stay available and work', async () => {
    seedReport();
    const { user } = setup([meAs('viewer')]);
    const button = await pdfButton();
    await waitFor(() => expect(screen.getByTestId('export-viewer-note')).toBeInTheDocument());
    expect(button).toBeDisabled();
    expect(tile('scr.report-export.fmt.zip')).toBeDisabled();
    expect(tile('scr.report-export.fmt.html')).toBeDisabled();
    expect(tile('scr.report-export.fmt.xlsx')).toBeDisabled();
    expect(tile('scr.report-export.fmt.csv')).toBeEnabled();
    expect(tile('scr.report-export.fmt.json')).toBeEnabled();
    expect(tile('scr.report-export.fmt.preview')).toBeEnabled();
    expect(screen.getByRole('button', { name: T('scr.report-export.pdf.preview') })).toBeEnabled();
    expect(screen.getByTestId('fmt-viewer-note')).toBeInTheDocument();
    // loading a saved configuration is client-side (the replace guard still asks first), so a viewer may do it
    expect(screen.getByRole('button', { name: T('scr.report-export.fmt.loadJson') })).toBeEnabled();
    await user.click(tile('scr.report-export.fmt.csv'));
    await waitFor(() => expect(saved).toHaveBeenCalledTimes(1));
    expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });
});

describe('export (live): the 20 MB cap, measured on the real request', () => {
  const evidence = (chars: number) => `data:image/png;base64,${'A'.repeat(chars)}`;
  const huge = (chars: number) => [finding('F-1', { title: 'Big evidence', severity: 'high', evidence: [evidence(chars)] })];

  it('near the cap: warns (still sends)', async () => {
    seedReport({ findings: huge(16_500_000) });
    const { user } = setup([PDF(), { url: '/assets/cover.png', status: 404, body: 'x' }]);
    const note = await screen.findByTestId('payload-warning');
    expect(note).toHaveTextContent(/at most/);
    // the limit is the server's 20 MB (binary), printed as such in the warning and in the size line (the decimal formatter said "21 MB")
    expect(note.textContent).toMatch(/20\.0 MB/);
    expect(note.textContent).not.toMatch(/21(\.\d)? MB/);
    expect((await screen.findByTestId('payload-size')).textContent).toMatch(/limit \u2066?20\.0 MB/);
    await user.click(await readyEditor());
    await waitFor(() => expect(posts('/api/render-pdf')).toHaveLength(1));
  }, 120_000);

  it('ZIP / interactive HTML / XLSX are measured too: evidence goes out twice there, so a report the PDF accepts can still be near the cap', async () => {
    seedReport({ findings: huge(8_500_000) });
    setup([PDF(), { url: '/assets/cover.png', status: 404, body: 'x' }]);
    const note = await screen.findByTestId('zip-payload-warning');
    expect(note).toHaveTextContent(/ZIP, interactive HTML and Excel/);
    expect(note.textContent).toMatch(/20\.0 MB/);
    expect(screen.queryByTestId('payload-warning')).toBeNull();
  }, 120_000);

  it('over the cap: warns, and a click is refused locally with the size in the copy; nothing is sent', async () => {
    seedReport({ findings: huge(21_500_000) });
    const { user } = setup([PDF(), { url: '/assets/cover.png', status: 404, body: 'x' }]);
    expect(await screen.findByText(T('scr.report-export.size.overTitle'))).toBeInTheDocument();
    expect(screen.getByTestId('payload-warning')).toHaveTextContent(/nothing is sent/);
    await user.click(await readyEditor());
    expect(await screen.findByText(T('scr.report-export.pdf.errorToast'))).toBeInTheDocument();
    expect(screen.getByText(/was not sent/)).toBeInTheDocument();
    expect(posts('/api/render-pdf')).toHaveLength(0);
    expect(saved).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: T('scr.state.retry') })).toBeNull();
  }, 120_000);
});

describe('export (live): loading a JSON configuration', () => {
  const configFile = (name = 'config.json') =>
    new File([JSON.stringify({ version: 1, meta: { client: 'Loaded Client', reportVersion: '2.0' }, findings: [finding('L-1', { title: 'Loaded finding' })] })], name, { type: 'application/json' });
  const input = () => {
    const el = document.querySelector<HTMLInputElement>('input[type="file"][accept*="json"]');
    if (!el) throw new Error('file input');
    return el;
  };

  it('asks before it replaces a report that has content; cancelling changes nothing', async () => {
    seedReport();
    const { user } = setup();
    await readyEditor();
    await user.click(screen.getByRole('button', { name: T('scr.report-export.fmt.loadJson') }));
    fireEvent.change(input(), { target: { files: [configFile()] } });
    const dialog = await screen.findByRole('alertdialog');
    expect(within(dialog).getByText(E['scr.report-load.guard.title'])).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: T('common.cancel') }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(liveReportDoc.getState().meta.client).toBe('Client A');
  });

  it('confirming replaces the working report with the file', async () => {
    seedReport();
    const { user } = setup();
    await readyEditor();
    fireEvent.change(input(), { target: { files: [configFile()] } });
    const dialog = await screen.findByRole('alertdialog');
    await user.click(within(dialog).getByRole('button', { name: E['scr.report-load.guard.confirm'] }));
    await waitFor(() => expect(liveReportDoc.getState().meta.client).toBe('Loaded Client'));
    expect(liveReportDoc.getState().findings.map((f) => f.id)).toEqual(['L-1']);
  });

  it('a file that is not a report is refused without asking anything', async () => {
    seedReport();
    setup();
    await readyEditor();
    fireEvent.change(input(), { target: { files: [new File(['{"nope":1}'], 'x.json', { type: 'application/json' })] } });
    expect(await screen.findByText(E['scr.report-load.fail.notReport'])).toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(liveReportDoc.getState().meta.client).toBe('Client A');
  });
});

describe('export (live): empty report', () => {
  it('nothing to export: the guard shows, every output except the JSON is disabled, no request is made', async () => {
    liveReportDoc.getState().hydrate();
    setup([PDF()]);
    expect(await screen.findByText(T('scr.report-export.pdf.guardTitle'))).toBeInTheDocument();
    expect(await pdfButton()).toBeDisabled();
    expect(tile('scr.report-export.fmt.csv')).toBeDisabled();
    expect(tile('scr.report-export.fmt.json')).toBeEnabled();
    expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });
});

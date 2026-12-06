import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { liveReportDoc } from '../../data/report';
import { docHash } from '../../lib/report/snapshot';
import type { VersionDetailRaw } from '../../api/types';
import { fixtureBody, meAs } from '../../test/fixtures';
import type { MockRoute } from '../../test/fetchMock';
import { installLiveEnv, setupLive, T } from './_parts/live-test-utils';

/*
 * The "Export PDF" action of a stored version on the Versions tab, LIVE (decision D4): no replace question, the stored version is rendered as it is, the working
 * report is untouched, the toast walks preparing -> done / failed (+ retry). The flow itself (calls, degrade rules, cap, busy, abort) is tested in
 * data/versionPdf.test.tsx; the mock screen's confirm flow stays in products.test.tsx.
 */
installLiveEnv();

const PATH = '/products/product-b/versions';
const detail = (): VersionDetailRaw => fixtureBody<VersionDetailRaw>('versions.detail');
const BYTES = new Uint8Array([37, 80, 68, 70]);
const render = (extra: Partial<MockRoute> = {}): MockRoute => ({ method: 'POST', url: '/api/render-pdf', body: BYTES, headers: { 'Content-Type': 'application/pdf' }, ...extra });
/** The recorded 1.1 is minor: its prior published version 1.0 is read too (hand-typed: the same recorded snapshot under the version 1.0). */
const routes = (...extra: MockRoute[]): MockRoute[] => [
  meAs('editor'),
  ...extra,
  { url: '/assets/cover.png', status: 404, body: 'no cover in this test' },
  { url: '/api/products/product-b/versions/1.1', body: detail() },
  { url: '/api/products/product-b/versions/1.0', body: { ...detail(), version: '1.0' } },
  { method: 'POST', url: '/api/generate-regression-trend', body: { trend_text: 'text', model: 'm' } },
];

const menuOf = (v: string) => screen.findByRole('button', { name: T('scr.product-versions.row.moreNamed', { name: `v${v}` }) });
const pdfItem = () => screen.findByRole('menuitem', { name: new RegExp(T('scr.product-versions.row.pdf')) });

let downloads: string[];
beforeEach(() => {
  liveReportDoc.getState().reset();
  downloads = [];
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() }));
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push(this.download);
  });
});
afterEach(() => {
  liveReportDoc.getState().reset();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Export PDF of a stored version (live)', () => {
  it('an editor: no confirm, GET the version, POST /api/render-pdf?productId&ver, the file is saved, a success toast, the working report is untouched', async () => {
    const { api, user } = setupLive(PATH, routes(render()));
    await user.click(await menuOf('1.1'));
    // the page is up (the shell has hydrated the working report): from here on nothing may change it
    const before = { state: liveReportDoc.getState(), hash: docHash(liveReportDoc.getState(), 'autosave'), rev: liveReportDoc.getState().rev };
    await user.click(await pdfItem());
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(await screen.findByText(T('scr.report-live-p7.versionpdf.done', { version: '1.1' }))).toBeInTheDocument();
    await waitFor(() => expect(api.callsTo('POST', '/api/render-pdf')).toHaveLength(1));
    const [call] = api.callsTo('POST', '/api/render-pdf');
    expect(call?.query.get('productId')).toBe('product-b');
    expect(call?.query.get('ver')).toBe('1.1');
    expect((call?.body as { html: string }).html).toContain('<html');
    expect(downloads).toHaveLength(1);
    expect(downloads[0]).toMatch(/^cspm_report.*\.pdf$/);
    expect(api.callsTo('GET', '/api/products/product-b/versions/1.1')).toHaveLength(1);
    // D4: the report open in the editor is the very same object, nothing was loaded into it
    expect(liveReportDoc.getState()).toBe(before.state);
    expect(docHash(liveReportDoc.getState(), 'autosave')).toBe(before.hash);
    expect(liveReportDoc.getState().rev).toBe(before.rev);
    expect(api.unmatched).toEqual([]);
  });

  it('the row itself says the PDF is being prepared (a status line) until the file is saved', async () => {
    const { user } = setupLive(PATH, routes(render({ delayMs: 700 })));
    await user.click(await menuOf('1.1'));
    await user.click(await pdfItem());
    expect(await screen.findByTestId('version-pdf-busy-1.1')).toHaveTextContent(T('scr.report-live-p7.versionpdf.preparing', { version: '1.1' }));
    expect(await screen.findByText(T('scr.report-live-p7.versionpdf.done', { version: '1.1' }))).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByTestId('version-pdf-busy-1.1')).toBeNull());
  });

  it('a double click on the menu item sends ONE render request', async () => {
    const { api, user } = setupLive(PATH, routes(render({ delayMs: 700 })));
    await user.click(await menuOf('1.1'));
    await user.click(await pdfItem());
    await user.click(await menuOf('1.1'));
    await user.click(await pdfItem());
    expect(await screen.findByText(T('scr.report-live-p7.versionpdf.done', { version: '1.1' }))).toBeInTheDocument();
    expect(api.callsTo('POST', '/api/render-pdf')).toHaveLength(1);
    expect(downloads).toHaveLength(1);
  });

  it('a viewer sees the action disabled with its note, and nothing is requested', async () => {
    const { api, user } = setupLive(PATH, [meAs('viewer')]);
    await user.click(await menuOf('1.1'));
    const item = await pdfItem();
    expect(item).toHaveAttribute('aria-disabled', 'true');
    expect(within(item).getByText(T('scr.product-versions.row.pdfViewer'))).toBeInTheDocument();
    await user.click(item);
    expect(api.callsTo('POST', '/api/render-pdf')).toHaveLength(0);
    expect(downloads).toHaveLength(0);
  });

  it('a server failure: an error toast with the mapped copy (never the server text) and "try again", which runs the whole flow again', async () => {
    const { api, user } = setupLive(PATH, routes({ method: 'POST', url: '/api/render-pdf', status: 500, body: { error: 'Internal: secret' }, times: 1 }, render()));
    await user.click(await menuOf('1.1'));
    await user.click(await pdfItem());
    expect(await screen.findByText(T('scr.report-live-p7.versionpdf.failed', { version: '1.1' }))).toBeInTheDocument();
    expect(screen.getByText(T('scr.report-live-p7.err.server'))).toBeInTheDocument();
    expect(screen.queryByText(/secret/)).toBeNull();
    expect(downloads).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: T('scr.report-live-p7.versionpdf.retry') }));
    expect(await screen.findByText(T('scr.report-live-p7.versionpdf.done', { version: '1.1' }))).toBeInTheDocument();
    expect(api.callsTo('POST', '/api/render-pdf')).toHaveLength(2);
    expect(downloads).toHaveLength(1);
  });

  it('a 403 has no retry: the role copy only', async () => {
    const { user } = setupLive(PATH, routes({ method: 'POST', url: '/api/render-pdf', status: 403, body: { error: 'Forbidden' } }));
    await user.click(await menuOf('1.1'));
    await user.click(await pdfItem());
    expect(await screen.findByText(T('scr.report-live-p7.err.forbidden'))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: T('scr.report-live-p7.versionpdf.retry') })).toBeNull();
  });

  it('the AI trend failing never fails the export', async () => {
    const { user } = setupLive(PATH, routes({ method: 'POST', url: '/api/generate-regression-trend', status: 500, body: { error: 'x' } }, render()));
    await user.click(await menuOf('1.1'));
    await user.click(await pdfItem());
    expect(await screen.findByText(T('scr.report-live-p7.versionpdf.done', { version: '1.1' }))).toBeInTheDocument();
    expect(screen.queryByText(T('scr.report-live-p7.versionpdf.failed', { version: '1.1' }))).toBeNull();
  });
});

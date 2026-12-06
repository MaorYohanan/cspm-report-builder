import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFetchMock, type FetchMock } from '../../test/fetchMock';
import { configureApiClient, resetApiClientState } from '../client';
import { isApiError, type ApiError } from '../errors';
import type { ExportHtmlRequest, ExportXlsxRequest, ExportZipRequest, RegressionTrendRequest, RenderPdfRequest } from '../types';
import { exportHtml, exportXlsx, exportZip, generateRegressionTrend, renderPdf, saveStateJson } from './index';

/*
 * Contract tests of the Phase 7 export endpoints. Shapes follow backend/routes/reports.py (render-pdf, export-zip, export/html, export/xlsx),
 * backend/routes/ai.py (generate-regression-trend) and backend/routes/files.py (upload-state). Bodies are SYNTHETIC.
 */
let api: FetchMock;
let onForbidden: ReturnType<typeof vi.fn<() => void>>;
afterEach(() => api?.restore());
beforeEach(() => {
  resetApiClientState();
  onForbidden = vi.fn<() => void>();
  return configureApiClient({ navigateToLogin: vi.fn(), onForbidden });
});

const errorOf = async (p: Promise<unknown>): Promise<ApiError> => {
  try {
    await p;
  } catch (e) {
    if (isApiError(e)) return e;
    throw e;
  }
  throw new Error('expected an ApiError');
};
const init = (): RequestInit => (vi.mocked(fetch).mock.calls[0]?.[1] ?? {}) as RequestInit;

const pdfBody: RenderPdfRequest = {
  html: '<html><body>synthetic</body></html>',
  meta: { client: 'Client A', cloud: 'GCP', env: 'prod', reportDate: '01/12/2026', consultant: 'Consultant A', teamName: 'Team A', footerText: 'Footer A' },
};
const zipBody: ExportZipRequest = { html: '<html/>', meta: { client: 'Client A' }, findings: [{ id: 'F-1', title: 'T', severity: 'high' }] };
const htmlBody: ExportHtmlRequest = { version: 1, meta: { client: 'Client A' }, findings: [{ id: 'F-1' }] };
const xlsxBody: ExportXlsxRequest = { meta: { client: 'Client A' }, findings: [{ id: 'F-1' }] };

const FILES = [
  ['renderPdf', '/api/render-pdf', () => renderPdf(pdfBody), pdfBody, 'application/pdf', 'report.pdf'],
  ['exportZip', '/api/export-zip', () => exportZip(zipBody), zipBody, 'application/zip', 'report.zip'],
  ['exportHtml', '/api/export/html', () => exportHtml(htmlBody), htmlBody, 'text/html', 'report.html'],
  ['exportXlsx', '/api/export/xlsx', () => exportXlsx(xlsxBody), xlsxBody, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'findings.xlsx'],
] as const;

describe.each(FILES)('%s', (_name, path, call, body, mime, fallback) => {
  it(`POST ${path} with the JSON body and returns the file`, async () => {
    api = installFetchMock([{ method: 'POST', url: path, body: new Uint8Array([1, 2, 3, 4]), headers: { 'Content-Type': mime, 'Content-Disposition': 'attachment; filename="server-slug.bin"' } }]);
    const file = await call();
    expect(api.callsTo('POST', path)).toHaveLength(1);
    expect(api.callsTo('POST', path)[0]?.body).toEqual(body);
    expect(api.callsTo('POST', path)[0]?.query.toString()).toBe('');
    expect(init().headers).toMatchObject({ 'Content-Type': 'application/json' });
    expect(init().method).toBe('POST');
    expect(file.blob.size).toBe(4);
    expect(file.contentType).toBe(mime);
    expect(file.filename).toBe('server-slug.bin');
  });

  it('falls back to a default name without Content-Disposition', async () => {
    api = installFetchMock([{ method: 'POST', url: path, body: new Uint8Array([1]), headers: { 'Content-Type': mime } }]);
    expect((await call()).filename).toBe(fallback);
  });

  it.each([
    [400, { error: 'Missing or empty html field' }, 'validation'],
    [403, { error: 'Forbidden' }, 'forbidden'],
    [413, { error: 'Request body too large (max 20 MB)' }, 'tooLarge'],
    [429, { error: 'rate limit exceeded' }, 'rateLimit'],
    [500, { error: 'Export failed' }, 'server'],
    [501, { error: 'not configured' }, 'notConfigured'],
  ] as const)('a %i answer is a typed ApiError of kind %s', async (status, answer, kind) => {
    api = installFetchMock([{ method: 'POST', url: path, status, body: answer }]);
    const e = await errorOf(call());
    expect(e.status).toBe(status);
    expect(e.kind).toBe(kind);
    expect(onForbidden).toHaveBeenCalledTimes(status === 403 ? 1 : 0);
  });

  it("Flask's own HTML 413 page (global 50 MB cap) is kind tooLarge, not unknown", async () => {
    api = installFetchMock([{ method: 'POST', url: path, status: 413, body: '<!doctype html><title>413 Request Entity Too Large</title><h1>Request Entity Too Large</h1>' }]);
    const e = await errorOf(call());
    expect(e.kind).toBe('tooLarge');
    expect(e.status).toBe(413);
  });

  it('a failed fetch is kind network', async () => {
    api = installFetchMock([{ method: 'POST', url: path, networkError: true }]);
    expect((await errorOf(call())).kind).toBe('network');
  });
});

describe('renderPdf: the optional version query (productId + ver, both or neither)', () => {
  it('sends both as the query string', async () => {
    api = installFetchMock([{ method: 'POST', url: '/api/render-pdf', body: new Uint8Array([1]) }]);
    await renderPdf(pdfBody, { productId: 'product-a', ver: '1.2' });
    const [call] = api.callsTo('POST', '/api/render-pdf');
    expect(call?.query.get('productId')).toBe('product-a');
    expect(call?.query.get('ver')).toBe('1.2');
    expect(call?.body).toEqual(pdfBody);
  });

  it('neither -> no query at all', async () => {
    api = installFetchMock([{ method: 'POST', url: '/api/render-pdf', body: new Uint8Array([1]) }]);
    await renderPdf(pdfBody);
    await renderPdf(pdfBody, {});
    await renderPdf(pdfBody, { productId: '', ver: '' });
    for (const c of api.callsTo('POST', '/api/render-pdf')) expect(c.url).toBe('/api/render-pdf');
  });

  it.each([{ productId: 'product-a' }, { ver: '1.2' }, { productId: 'product-a', ver: '' }, { productId: '', ver: '1.2' }])('half given (%j) is refused locally with the server 400, nothing is sent', async (half) => {
    api = installFetchMock([{ method: 'POST', url: '/api/render-pdf', body: new Uint8Array([1]) }]);
    const e = await errorOf(renderPdf(pdfBody, half));
    expect(e.kind).toBe('validation');
    expect(e.status).toBe(400);
    expect(e.message).toBe('Both productId and ver are required together');
    expect(api.calls).toHaveLength(0);
  });

  it.each([
    ['bad chars in productId', { productId: 'a b', ver: '1.2' }],
    ['slash in productId', { productId: '../x', ver: '1.2' }],
    ['letters in ver', { productId: 'p', ver: '1.2-beta' }],
    ['productId over 200', { productId: 'p'.repeat(201), ver: '1.2' }],
    ['ver over 20', { productId: 'p', ver: '1'.repeat(21) }],
  ])('%s is refused locally', async (_name, bad) => {
    api = installFetchMock([]);
    expect((await errorOf(renderPdf(pdfBody, bad))).status).toBe(400);
    expect(api.calls).toHaveLength(0);
  });

  it('accepts the patterns the server accepts: [\\w.-]+ and [\\d.]+', async () => {
    api = installFetchMock([{ method: 'POST', url: '/api/render-pdf', body: new Uint8Array([1]) }]);
    await renderPdf(pdfBody, { productId: 'My_product-1.x', ver: '10.0.12' });
    expect(api.callsTo('POST', '/api/render-pdf')[0]?.query.get('productId')).toBe('My_product-1.x');
  });
});

describe('cancelling', () => {
  it('passes the AbortSignal to fetch; a cancelled request is not an ApiError', async () => {
    api = installFetchMock([{ method: 'POST', url: '/api/export-zip', body: new Uint8Array([1]) }]);
    const ctrl = new AbortController();
    await exportZip(zipBody, ctrl.signal);
    expect(init().signal).toBe(ctrl.signal);

    ctrl.abort();
    vi.mocked(fetch).mockRejectedValueOnce(new DOMException('aborted', 'AbortError'));
    const e = await exportZip(zipBody, ctrl.signal).catch((x: unknown) => x);
    expect(isApiError(e)).toBe(false);
    expect((e as { name?: string }).name).toBe('AbortError');
  });
});

describe('generateRegressionTrend (ai.py)', () => {
  const req: RegressionTrendRequest = {
    prev_snapshot_data: { riskScore: 42, findings: [{ title: 'F1', severity: 'high', exception: { active: true, temp: false } }] },
    curr_findings: [{ title: 'F1', severity: 'high', exception: { active: false, temp: false } }],
    zombies: [{ title: 'F1', severity: 'high', prevStatus: 'excepted' }],
    model: 'gemini-2.5-flash',
  };

  it('POST /api/generate-regression-trend with the body as given; returns {trend_text, model}', async () => {
    api = installFetchMock([{ method: 'POST', url: '/api/generate-regression-trend', body: { trend_text: 'Synthetic trend.', model: 'gemini-2.5-flash' } }]);
    expect(await generateRegressionTrend(req)).toEqual({ trend_text: 'Synthetic trend.', model: 'gemini-2.5-flash' });
    expect(api.callsTo('POST', '/api/generate-regression-trend')[0]?.body).toEqual(req);
  });

  it.each([
    [400, 'validation'],
    [429, 'rateLimit'],
    [501, 'notConfigured'],
    [502, 'server'],
  ] as const)('%i -> %s', async (status, kind) => {
    api = installFetchMock([{ method: 'POST', url: '/api/generate-regression-trend', status, body: { error: 'x' } }]);
    expect((await errorOf(generateRegressionTrend(req))).kind).toBe(kind);
  });
});

describe('saveStateJson (files.py upload-state, a raw JSON body)', () => {
  it('POSTs the snapshot as JSON (not multipart) and returns {id, filename}', async () => {
    api = installFetchMock([{ method: 'POST', url: '/api/upload-state', status: 201, body: { id: 'abcdef012345', filename: 'state_abcdef012345.json' } }]);
    const snapshot = { version: 1, meta: { client: 'Client A' }, findings: [] };
    expect(await saveStateJson(snapshot)).toEqual({ id: 'abcdef012345', filename: 'state_abcdef012345.json' });
    expect(api.callsTo('POST', '/api/upload-state')[0]?.body).toEqual(snapshot);
    expect(init().headers).toMatchObject({ 'Content-Type': 'application/json' });
    expect(typeof init().body).toBe('string');
  });

  it('403 for a viewer, 400 for invalid JSON', async () => {
    api = installFetchMock([{ method: 'POST', url: '/api/upload-state', status: 403, body: { error: 'Forbidden' } }]);
    expect((await errorOf(saveStateJson({}))).kind).toBe('forbidden');
    api.prepend({ method: 'POST', url: '/api/upload-state', status: 400, body: { error: 'Invalid JSON' } });
    expect((await errorOf(saveStateJson({}))).kind).toBe('validation');
  });
});

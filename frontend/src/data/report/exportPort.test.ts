import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient, resetApiClientState } from '../../api/client';
import { isApiError } from '../../api/errors';
import type { ExportHtmlRequest, ExportXlsxRequest, ExportZipRequest, RegressionTrendRequest, RenderPdfRequest } from '../../api/types';
import { buildInteractiveHtmlBody, buildPdfBody, buildXlsxBody, buildZipBody } from '../../lib/report/exportPayload';
import type { LegacySnapshot } from '../../lib/report/legacy';
import { MOCK_DOWNLOAD_MS, MOCK_PDF_MS, MOCK_SAVE_MS, MOCK_TREND_MS, mockExportPort, setMockExportFailure } from '../../mocks/exportPort';
import { mockReportPorts } from '../../mocks/reportPorts';
import { installFetchMock, type FetchMock } from '../../test/fetchMock';
import { REGRESSION_TREND_MAX_ITEMS, liveExportPort, liveReportPorts } from './ports';

let api: FetchMock | undefined;
beforeEach(() => {
  resetApiClientState();
  return configureApiClient({ navigateToLogin: vi.fn(), onForbidden: vi.fn() });
});
afterEach(() => {
  api?.restore();
  api = undefined;
  setMockExportFailure(null);
  vi.useRealTimers();
});

const pdfReq: RenderPdfRequest = { html: '<html/>', meta: { client: 'A', cloud: 'GCP', env: 'prod', reportDate: '01/12/2026', consultant: 'C', teamName: 'T', footerText: 'F' } };
const zipReq: ExportZipRequest = { html: '<html/>', meta: {}, findings: [{ id: 'F-1' }] };
const htmlReq: ExportHtmlRequest = { version: 1, meta: {}, findings: [{ id: 'F-1' }] };
const xlsxReq: ExportXlsxRequest = { meta: {}, findings: [{ id: 'F-1' }] };
const bin = (type: string) => ({ body: new Uint8Array([1, 2, 3]), headers: { 'Content-Type': type } });

describe('the port is on both sides of the data mode', () => {
  it('ReportPorts carries `exports` in the live and the mock set, with the same methods (the mock adds only `settle`)', () => {
    const live = Object.keys(liveReportPorts.exports).sort();
    const mock = Object.keys(mockReportPorts.exports).filter((k) => k !== 'settle').sort();
    expect(live).toEqual(['exportHtml', 'exportXlsx', 'exportZip', 'regressionTrend', 'renderPdf', 'saveState']);
    expect(mock).toEqual(live);
    expect(liveExportPort.settle).toBeUndefined();
  });

  it('the whitelisting builders produce exactly the wire types of the endpoints (compile-time check, runtime sanity)', () => {
    const snap: LegacySnapshot = { version: 1, meta: { client: 'A' } as LegacySnapshot['meta'], findings: [] };
    const pdf: RenderPdfRequest = buildPdfBody('<html/>', snap);
    const zip: ExportZipRequest = buildZipBody('<html/>', snap);
    const html: ExportHtmlRequest = buildInteractiveHtmlBody(snap);
    const xlsx: ExportXlsxRequest = buildXlsxBody(snap);
    expect([pdf, zip, html, xlsx]).toHaveLength(4);
  });
});

describe('live port: one request per call, shapes as the endpoints', () => {
  it('renderPdf: body + the version query', async () => {
    api = installFetchMock([{ method: 'POST', url: '/api/render-pdf', ...bin('application/pdf') }]);
    await liveExportPort.renderPdf({ body: pdfReq });
    await liveExportPort.renderPdf({ body: pdfReq, version: { productId: 'product-a', ver: '2.1' } });
    const calls = api.callsTo('POST', '/api/render-pdf');
    expect(calls.map((c) => c.url)).toEqual(['/api/render-pdf', '/api/render-pdf?productId=product-a&ver=2.1']);
    expect(calls[0]?.body).toEqual(pdfReq);
  });

  it('exportZip / exportHtml / exportXlsx post their bodies and return the file', async () => {
    api = installFetchMock([
      { method: 'POST', url: '/api/export-zip', ...bin('application/zip') },
      { method: 'POST', url: '/api/export/html', ...bin('text/html') },
      { method: 'POST', url: '/api/export/xlsx', ...bin('application/octet-stream') },
    ]);
    expect((await liveExportPort.exportZip(zipReq)).blob.size).toBe(3);
    expect((await liveExportPort.exportHtml(htmlReq)).blob.size).toBe(3);
    expect((await liveExportPort.exportXlsx(xlsxReq)).blob.size).toBe(3);
    expect(api.callsTo('POST', '/api/export-zip')[0]?.body).toEqual(zipReq);
    expect(api.callsTo('POST', '/api/export/html')[0]?.body).toEqual(htmlReq);
    expect(api.callsTo('POST', '/api/export/xlsx')[0]?.body).toEqual(xlsxReq);
  });

  it('saveState posts the snapshot as a raw JSON body and returns {id, filename}', async () => {
    api = installFetchMock([{ method: 'POST', url: '/api/upload-state', status: 201, body: { id: '0123456789ab', filename: 'state_0123456789ab.json' } }]);
    expect(await liveExportPort.saveState({ version: 1, meta: {}, findings: [] })).toEqual({ id: '0123456789ab', filename: 'state_0123456789ab.json' });
    expect(api.callsTo('POST', '/api/upload-state')[0]?.body).toEqual({ version: 1, meta: {}, findings: [] });
  });

  const finding = (n: number) => ({ title: `F${n}`, severity: 'high', exception: { active: false, temp: false } });
  const many = (n: number) => Array.from({ length: n }, (_, i) => finding(i));
  const trend = (over: Partial<RegressionTrendRequest> = {}): RegressionTrendRequest => ({
    prev_snapshot_data: { riskScore: 10, findings: many(2) },
    curr_findings: many(2),
    zombies: [{ title: 'F1', severity: 'high', prevStatus: 'excepted' }],
    ...over,
  });

  it('regressionTrend: maps trend_text to text, trims the model, omits a blank one', async () => {
    api = installFetchMock([{ method: 'POST', url: '/api/generate-regression-trend', body: { trend_text: 'Trend.', model: 'm1' } }]);
    expect(await liveExportPort.regressionTrend(trend({ model: ' gemini-2.5-pro ' }))).toEqual({ text: 'Trend.', model: 'm1' });
    await liveExportPort.regressionTrend(trend({ model: '   ' }));
    const [a, b] = api.callsTo('POST', '/api/generate-regression-trend');
    expect((a?.body as RegressionTrendRequest).model).toBe('gemini-2.5-pro');
    expect(b?.body).not.toHaveProperty('model');
  });

  it('regressionTrend: a list over 500 is refused before any request (the server would answer 400); 500 is accepted', async () => {
    api = installFetchMock([{ method: 'POST', url: '/api/generate-regression-trend', body: { trend_text: 'ok', model: 'm' } }]);
    expect(REGRESSION_TREND_MAX_ITEMS).toBe(500);
    const zombies = many(501).map((f) => ({ title: f.title, severity: f.severity, prevStatus: 'x' }));
    for (const over of [{ curr_findings: many(501) }, { zombies }, { prev_snapshot_data: { riskScore: null, findings: many(501) } }]) {
      const e = await liveExportPort.regressionTrend(trend(over)).catch((x: unknown) => x);
      expect(isApiError(e) && e.status).toBe(400);
    }
    expect(api.calls).toHaveLength(0);
    await liveExportPort.regressionTrend(trend({ curr_findings: many(500) }));
    expect(api.calls).toHaveLength(1);
  });
});

describe('mock port: the timers of the pre-wired screen, synthetic bytes, no network', () => {
  it('renderPdf resolves after PDF_MS (1800 ms), not before', async () => {
    api = installFetchMock([]);
    vi.useFakeTimers();
    let done = false;
    void mockExportPort.renderPdf({ body: pdfReq }).then(() => (done = true));
    await vi.advanceTimersByTimeAsync(MOCK_PDF_MS - 1);
    expect(done).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toBe(true);
    expect(MOCK_PDF_MS).toBe(1800);
    expect(api.calls).toEqual([]);
  });

  it('zip / html / xlsx / settle take DOWNLOAD_MS (1100 ms); saveState 800 ms; trend 900 ms', async () => {
    vi.useFakeTimers();
    expect([MOCK_DOWNLOAD_MS, MOCK_SAVE_MS, MOCK_TREND_MS]).toEqual([1100, 800, 900]);
    const settled: string[] = [];
    void mockExportPort.exportZip(zipReq).then(() => settled.push('zip'));
    void mockExportPort.exportHtml(htmlReq).then(() => settled.push('html'));
    void mockExportPort.exportXlsx(xlsxReq).then(() => settled.push('xlsx'));
    void mockExportPort.settle?.().then(() => settled.push('settle'));
    void mockExportPort.saveState({}).then(() => settled.push('save'));
    await vi.advanceTimersByTimeAsync(799);
    expect(settled).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(settled).toEqual(['save']);
    await vi.advanceTimersByTimeAsync(300);
    expect(settled.sort()).toEqual(['html', 'save', 'settle', 'xlsx', 'zip']);
  });

  it('saveState answers a server-shaped id (12 lowercase hex) and file name', async () => {
    vi.useFakeTimers();
    const p = mockExportPort.saveState({});
    await vi.advanceTimersByTimeAsync(MOCK_SAVE_MS);
    const r = await p;
    expect(r.id).toMatch(/^[0-9a-f]{12}$/);
    expect(r.filename).toBe(`state_${r.id}.json`);
  });

  it('the failure hook rejects with the status after the timer: 400 / 403 / 413 / 500 -> validation / forbidden / tooLarge / server', async () => {
    vi.useFakeTimers();
    for (const [status, kind] of [[400, 'validation'], [403, 'forbidden'], [413, 'tooLarge'], [500, 'server']] as const) {
      setMockExportFailure(status);
      const p = mockExportPort.renderPdf({ body: pdfReq }).catch((e: unknown) => e);
      await vi.advanceTimersByTimeAsync(MOCK_PDF_MS);
      const e = await p;
      expect(isApiError(e) && [e.status, e.kind]).toEqual([status, kind]);
    }
    setMockExportFailure(null);
    const ok = mockExportPort.exportXlsx(xlsxReq);
    await vi.advanceTimersByTimeAsync(MOCK_DOWNLOAD_MS);
    expect((await ok).blob.size).toBeGreaterThan(0);
  });

  it('an aborted wait rejects with an AbortError and leaves no timer behind', async () => {
    vi.useFakeTimers();
    const ctl = new AbortController();
    const p = mockExportPort.renderPdf({ body: pdfReq }, ctl.signal).catch((e: unknown) => e);
    ctl.abort();
    expect(((await p) as { name?: string }).name).toBe('AbortError');
    expect(vi.getTimerCount()).toBe(0);
    const already = await mockExportPort.exportZip(zipReq, ctl.signal).catch((e: unknown) => e);
    expect((already as { name?: string }).name).toBe('AbortError');
  });
});

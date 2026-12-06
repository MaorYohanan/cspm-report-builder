import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient, resetApiClientState } from '../api/client';
import { ApiError } from '../api/errors';
import { fromLegacy } from '../lib/report/convert';
import { buildPdfMeta, EXPORT_MAX_BYTES, EXPORT_WARN_BYTES, payloadBytes } from '../lib/report/exportPayload';
import type { LegacySnapshot } from '../lib/report/legacy';
import { normalizeSnapshot } from '../lib/report/normalize';
import { buildSnapshot } from '../lib/report/snapshot';
import { MOCK_DOWNLOAD_MS, MOCK_PDF_MS, setMockExportFailure } from '../mocks/exportPort';
import { installFetchMock, type FetchMock, type MockRoute } from '../test/fetchMock';
import { meAs } from '../test/fixtures';
import { hookWrapper } from '../test/hookWrapper';
import {
  canExportKind,
  exportErrorKey,
  exportKindNeedsEditor,
  HAS_EXPORTED_KEY,
  isExportRetryable,
  resetExportSession,
  useExporter,
  useExportHistory,
  useLastExport,
  type ExporterDeps,
} from './exports';

/*
 * `useExporter` against a fetch mock: exact bodies, file names, the saved blob, the legacy flag, the busy lock, every error code, retry, abort on unmount and the
 * viewer gate. The report is SYNTHETIC; it carries the browser-only fields that must never reach a body (see lib/report/exportPayload.test.ts).
 */
const CANARY = 'LEAK-CANARY';
const raw = {
  version: 1,
  meta: {
    client: 'Client A',
    cloud: 'GCP',
    env: 'prod,dev',
    reportDate: '3/12/2026',
    consultant: 'Consultant A',
    teamName: 'Team A',
    footerText: 'Footer A',
    execSummary: 'Summary text',
    coverImage: 'data:image/png;base64,AAAA',
    reportVersion: '1.0',
    reportLang: 'he',
  },
  findings: [
    { id: 'F-1', title: 'Open bucket, "public"', severity: 'high', category: 'CSPM', description: 'd', impact: 'i', technical: ['Type: bucket'], policies: [], recs: ['fix'], priority: 'P1', owner: 'T', evidence: [], exception: { active: false, reason: '' }, notes: [{ text: CANARY, time: 't' }], _ruleKey: 'r1', _wizSourceId: CANARY },
    { id: 'F-2', title: 'Acknowledged', severity: 'low', category: 'CSPM', description: '', impact: '', technical: [], policies: [], recs: [], priority: '', owner: '', evidence: [], exception: { active: true, reason: 'noted', kind: 'acknowledge' }, notes: [] },
  ],
  formDraft: { editingIndex: null, id: 'F-9', title: CANARY, severity: 'high', category: 'CSPM', description: '', impact: '', technical: '', policies: '', recs: '', owner: '', prioritySelect: '', priorityCustom: '', evidence: [] },
};
let uidN = 0;
function docFor(snapshotRaw: unknown = raw) {
  const r = normalizeSnapshot(snapshotRaw, { origin: 'autosave' });
  if (!r.ok) throw new Error(r.reason);
  return fromLegacy(r.snapshot, { uid: () => `u${(uidN += 1)}` });
}
const renderSnapshot = (r: unknown = raw): LegacySnapshot => buildSnapshot(docFor(r), 'render');
const onlyAcknowledged = { ...raw, findings: [raw.findings[1]] };
const empty = { ...raw, findings: [] };
const HTML = '<html><body><h1>Synthetic report</h1></body></html>';

const FILE_BYTES = new Uint8Array([1, 2, 3, 4, 5]);
const route = (method: string, url: string, mime: string, extra: Partial<MockRoute> = {}): MockRoute => ({ method, url, body: FILE_BYTES, headers: { 'Content-Type': mime, 'Content-Disposition': 'attachment; filename="server-slug.bin"' }, ...extra });
const PDF = (extra?: Partial<MockRoute>) => route('POST', '/api/render-pdf', 'application/pdf', extra);
const ZIP = (extra?: Partial<MockRoute>) => route('POST', '/api/export-zip', 'application/zip', extra);
const HTMLX = (extra?: Partial<MockRoute>) => route('POST', '/api/export/html', 'text/html', extra);
const XLSX = (extra?: Partial<MockRoute>) => route('POST', '/api/export/xlsx', 'application/octet-stream', extra);

let api: FetchMock;
let save: ReturnType<typeof vi.fn<(blob: Blob, name: string) => void>>;
let onForbidden: ReturnType<typeof vi.fn<() => void>>;
beforeEach(() => {
  localStorage.clear();
  resetExportSession();
  setMockExportFailure(null);
  resetApiClientState();
  save = vi.fn();
  onForbidden = vi.fn<() => void>();
  return configureApiClient({ navigateToLogin: vi.fn(), onForbidden });
});
afterEach(() => {
  api?.restore();
  vi.useRealTimers();
});

function setup(routes: readonly MockRoute[] = [], deps: ExporterDeps = {}, mode: 'live' | 'mock' = 'live', url = '/') {
  api = installFetchMock([...routes, meAs('editor')]);
  const { wrapper } = hookWrapper(mode, url);
  return renderHook(() => ({ x: useExporter({ save, role: 'editor', ...deps }), last: useLastExport(), history: useExportHistory() }), { wrapper });
}
const flag = () => localStorage.getItem(HAS_EXPORTED_KEY);

describe('PDF', () => {
  it('POST /api/render-pdf with {html, meta} where meta is EXACTLY the seven whitelisted keys; saves under the legacy name; writes the flag; remembers it', async () => {
    const { result } = setup([PDF()]);
    const snapshot = renderSnapshot();
    let outcome!: Awaited<ReturnType<typeof result.current.x.exportPdf>>;
    await act(async () => {
      outcome = await result.current.x.exportPdf({ html: HTML, snapshot });
    });
    const [call] = api.callsTo('POST', '/api/render-pdf');
    expect(call?.body).toEqual({ html: HTML, meta: { client: 'Client A', cloud: 'GCP', env: 'dev,prod', reportDate: '03/12/2026', consultant: 'Consultant A', teamName: 'Team A', footerText: 'Footer A' } });
    expect(Object.keys((call?.body as { meta: object }).meta).sort()).toEqual(['client', 'cloud', 'consultant', 'env', 'footerText', 'reportDate', 'teamName']);
    expect(call?.query.toString()).toBe('');
    expect(save).toHaveBeenCalledTimes(1);
    const [blob, name] = save.mock.calls[0] as [Blob, string];
    expect(name).toBe('cspm_report_Client_A_GCP_dev-prod_03-12-2026.pdf');
    expect(blob.size).toBe(FILE_BYTES.length);
    expect(flag()).toBe('1');
    expect(outcome).toMatchObject({ ok: true, kind: 'pdf', name, bytes: 5, level: 'ok' });
    expect(result.current.last).toMatchObject({ kind: 'pdf', name, bytes: 5 });
    expect(typeof result.current.last?.at).toBe('number');
    expect(result.current.history.map((h) => h.name)).toEqual([name]);
  });

  it('the PDF of a stored version carries ?productId&ver', async () => {
    const { result } = setup([PDF()]);
    await act(async () => {
      await result.current.x.exportPdf({ html: HTML, snapshot: renderSnapshot(), version: { productId: 'product-a', ver: '1.2' } });
    });
    const [call] = api.callsTo('POST', '/api/render-pdf');
    expect(call?.query.get('productId')).toBe('product-a');
    expect(call?.query.get('ver')).toBe('1.2');
  });

  it('nothing but html and the seven meta keys leaves the browser: no form draft, notes, wiz key, uid, cover image, summary', async () => {
    const { result } = setup([PDF()]);
    await act(async () => {
      await result.current.x.exportPdf({ html: HTML, snapshot: renderSnapshot() });
    });
    const json = JSON.stringify(api.callsTo('POST', '/api/render-pdf')[0]?.body);
    for (const leak of [CANARY, 'formDraft', 'notes', '_wizSourceId', 'uid', 'coverImage', 'data:image', 'execSummary', 'Summary text', 'findings']) expect(json).not.toContain(leak);
  });

  it('a report with no findings is refused before anything is sent (the legacy guard)', async () => {
    const { result } = setup([PDF()]);
    let outcome!: Awaited<ReturnType<typeof result.current.x.exportPdf>>;
    await act(async () => {
      outcome = await result.current.x.exportPdf({ html: HTML, snapshot: renderSnapshot(empty) });
    });
    expect(outcome).toMatchObject({ ok: false, reason: 'empty', errorKey: 'scr.report-live-p7.err.noFindings' });
    expect(api.callsTo('POST', '/api/render-pdf')).toHaveLength(0);
    expect(save).not.toHaveBeenCalled();
    expect(flag()).toBeNull();
  });
});

describe('ZIP, interactive HTML, XLSX', () => {
  it('ZIP: {html, meta, findings} with acknowledged removed and no leak; flag written', async () => {
    const { result } = setup([ZIP()]);
    await act(async () => {
      await result.current.x.exportZip({ html: HTML, snapshot: renderSnapshot() });
    });
    const body = api.callsTo('POST', '/api/export-zip')[0]?.body as { html: string; meta: Record<string, unknown>; findings: Array<Record<string, unknown>> };
    expect(Object.keys(body).sort()).toEqual(['findings', 'html', 'meta']);
    expect(body.html).toBe(HTML);
    expect(body.meta).not.toHaveProperty('coverImage');
    expect(body.meta).toMatchObject({ client: 'Client A', env: 'dev,prod', reportDate: '03/12/2026' });
    expect(body.findings.map((f) => f.id)).toEqual(['F-1']);
    expect(body.findings[0]).not.toHaveProperty('_ruleKey');
    expect(JSON.stringify(body)).not.toMatch(/LEAK-CANARY|formDraft|"notes"|_wizSourceId|"uid"|coverImage/);
    expect(save.mock.calls[0]?.[1]).toBe('cspm_report_Client_A_GCP_dev-prod_03-12-2026.zip');
    expect(flag()).toBe('1');
  });

  it('interactive HTML: {version, meta, findings} only; saved as .html; NO flag (decision D8)', async () => {
    const { result } = setup([HTMLX()]);
    await act(async () => {
      await result.current.x.exportInteractiveHtml({ snapshot: renderSnapshot() });
    });
    const body = api.callsTo('POST', '/api/export/html')[0]?.body as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['findings', 'meta', 'version']);
    expect(body).not.toHaveProperty('formDraft');
    expect(body.meta).not.toHaveProperty('coverImage');
    expect(JSON.stringify(body)).not.toMatch(/LEAK-CANARY|formDraft|"notes"|_wizSourceId|"uid"|coverImage/);
    expect(save.mock.calls[0]?.[1]).toBe('cspm_report_Client_A_GCP_dev-prod_03-12-2026.html');
    expect(flag()).toBeNull();
  });

  it('XLSX: {meta, findings}; saved as .xlsx; NO flag', async () => {
    const { result } = setup([XLSX()]);
    await act(async () => {
      await result.current.x.exportXlsx({ snapshot: renderSnapshot() });
    });
    const body = api.callsTo('POST', '/api/export/xlsx')[0]?.body as { meta: unknown; findings: Array<{ id: string }> };
    expect(Object.keys(body).sort()).toEqual(['findings', 'meta']);
    expect(body.findings.map((f) => f.id)).toEqual(['F-1']);
    expect(save.mock.calls[0]?.[1]).toBe('cspm_report_Client_A_GCP_dev-prod_03-12-2026.xlsx');
    expect(flag()).toBeNull();
  });

  it('XLSX with only acknowledged findings is refused locally with the "no findings" copy (the server would answer 400)', async () => {
    const { result } = setup([XLSX()]);
    let outcome!: Awaited<ReturnType<typeof result.current.x.exportXlsx>>;
    await act(async () => {
      outcome = await result.current.x.exportXlsx({ snapshot: renderSnapshot(onlyAcknowledged) });
    });
    expect(outcome).toMatchObject({ ok: false, reason: 'empty', errorKey: 'scr.report-live-p7.err.noFindings' });
    expect(api.callsTo('POST', '/api/export/xlsx')).toHaveLength(0);
    expect(result.current.x.errors.xlsx?.reason).toBe('empty');
  });

  it('an empty HTML string is refused for PDF and ZIP (the server would answer 400 "Missing html")', async () => {
    const { result } = setup([PDF(), ZIP()]);
    await act(async () => {
      expect((await result.current.x.exportPdf({ html: '', snapshot: renderSnapshot() })).ok).toBe(false);
      expect((await result.current.x.exportZip({ html: '', snapshot: renderSnapshot() })).ok).toBe(false);
    });
    expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });
});

describe('client-built formats (no request)', () => {
  const textOf = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(blob);
    });

  const bytesOf = (blob: Blob): Promise<Uint8Array> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(blob);
    });

  it('CSV: every finding INCLUDING acknowledged, BOM + CRLF, legacy name, no request, no flag', async () => {
    const { result } = setup();
    const snapshot = renderSnapshot();
    await act(async () => {
      await result.current.x.exportCsv({ findings: snapshot.findings, meta: snapshot.meta });
    });
    expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    const [blob, name] = save.mock.calls[0] as [Blob, string];
    expect(name).toBe('cspm_report_Client_A_GCP_dev-prod_03-12-2026.csv');
    expect(blob.type).toBe('text/csv;charset=utf-8;');
    // `readAsText` strips a BOM while decoding, so look at the raw bytes: EF BB BF first
    const bytes = await bytesOf(blob);
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const lines = new TextDecoder().decode(bytes.slice(3)).split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[1]).toContain('"Open bucket, ""public"""');
    expect(lines[2]).toContain('acknowledge');
    expect(flag()).toBeNull();
  });

  it('CSV with no findings is refused', async () => {
    const { result } = setup();
    let outcome!: Awaited<ReturnType<typeof result.current.x.exportCsv>>;
    await act(async () => {
      outcome = await result.current.x.exportCsv({ findings: [], meta: {} });
    });
    expect(outcome).toMatchObject({ ok: false, reason: 'empty' });
    expect(save).not.toHaveBeenCalled();
  });

  it('JSON configuration works with no findings, is pretty-printed, keeps the cover image, drops notes / wiz key / uid / form draft; no flag', async () => {
    const { result } = setup();
    const doc = docFor(raw);
    const snapshot = buildSnapshot(doc, 'file');
    await act(async () => {
      await result.current.x.exportJson({ snapshot });
    });
    const [blob, name] = save.mock.calls[0] as [Blob, string];
    expect(name).toBe('cspm_report_Client_A_GCP_dev-prod_03-12-2026.json');
    const text = await textOf(blob);
    expect(text).toContain('\n  "meta"');
    expect(text).not.toMatch(/LEAK-CANARY|formDraft|_wizSourceId|"uid"|"notes"/);
    expect(JSON.parse(text).meta.coverImage).toBe('data:image/png;base64,AAAA');
    expect(JSON.parse(text).findings).toHaveLength(2);
    expect(flag()).toBeNull();

    save.mockClear();
    await act(async () => {
      expect((await result.current.x.exportJson({ snapshot: renderSnapshot(empty) })).ok).toBe(true);
    });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('report HTML download: the html as built, text/html, WRITES the flag, no request', async () => {
    const { result } = setup();
    const snapshot = renderSnapshot();
    await act(async () => {
      await result.current.x.exportReportHtml({ html: HTML, meta: snapshot.meta });
    });
    const [blob, name] = save.mock.calls[0] as [Blob, string];
    expect(name).toBe('cspm_report_Client_A_GCP_dev-prod_03-12-2026.html');
    expect(blob.type).toBe('text/html');
    expect(await textOf(blob)).toBe(HTML);
    expect(flag()).toBe('1');
    expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
  });
});

describe('server save', () => {
  it('POSTs the file-purpose snapshot as raw JSON, reports the server id and name, saves no file, writes no flag', async () => {
    const { result } = setup([{ method: 'POST', url: '/api/upload-state', status: 201, body: { id: 'abcdef012345', filename: 'state_abcdef012345.json' } }]);
    const snapshot = buildSnapshot(docFor(raw), 'file');
    let outcome!: Awaited<ReturnType<typeof result.current.x.saveToServer>>;
    await act(async () => {
      outcome = await result.current.x.saveToServer({ snapshot });
    });
    const body = api.callsTo('POST', '/api/upload-state')[0]?.body as LegacySnapshot;
    expect(body.findings).toHaveLength(2);
    expect(JSON.stringify(body)).not.toMatch(/LEAK-CANARY|formDraft|_wizSourceId|"uid"|"notes"/);
    expect(outcome).toMatchObject({ ok: true, kind: 'serverSave', serverId: 'abcdef012345', name: 'state_abcdef012345.json' });
    expect(save).not.toHaveBeenCalled();
    expect(flag()).toBeNull();
    expect(result.current.last).toMatchObject({ kind: 'serverSave', name: 'state_abcdef012345.json' });
  });
});

describe('busy lock', () => {
  it('a double click sends ONE request; the second call is answered `busy`; the lock is released afterwards', async () => {
    const { result } = setup([PDF({ delayMs: 40 })]);
    const snapshot = renderSnapshot();
    let first!: Promise<unknown>;
    let second!: Awaited<ReturnType<typeof result.current.x.exportPdf>>;
    await act(async () => {
      first = result.current.x.exportPdf({ html: HTML, snapshot });
      second = await result.current.x.exportPdf({ html: HTML, snapshot });
      await first;
    });
    expect(second).toMatchObject({ ok: false, reason: 'busy', errorKey: null });
    expect(api.callsTo('POST', '/api/render-pdf')).toHaveLength(1);
    expect(save).toHaveBeenCalledTimes(1);
    expect(result.current.x.errors.pdf).toBeUndefined(); // an ignored click is not an error
    expect(result.current.x.isBusy('pdf')).toBe(false);

    await act(async () => {
      expect((await result.current.x.exportPdf({ html: HTML, snapshot })).ok).toBe(true);
    });
    expect(api.callsTo('POST', '/api/render-pdf')).toHaveLength(2);
  });

  it('`busy` is reactive and per kind: a PDF in flight does not block an XLSX', async () => {
    const { result } = setup([PDF({ delayMs: 60 }), XLSX()]);
    const snapshot = renderSnapshot();
    let pending!: Promise<unknown>;
    act(() => {
      pending = result.current.x.exportPdf({ html: HTML, snapshot });
    });
    await waitFor(() => expect(result.current.x.isBusy('pdf')).toBe(true));
    expect(result.current.x.isBusy('xlsx')).toBe(false);
    await act(async () => {
      expect((await result.current.x.exportXlsx({ snapshot })).ok).toBe(true);
    });
    await act(async () => {
      await pending;
    });
    expect(result.current.x.isBusy('pdf')).toBe(false);
    expect(result.current.x.busy.size).toBe(0);
  });
});

describe('errors', () => {
  const CASES: Array<[string, MockRoute['status'], MockRoute['body'], string, boolean]> = [
    ['400 no findings', 400, { error: 'No findings to export' }, 'scr.report-live-p7.err.noFindings', false],
    ['400 other', 400, { error: "Missing 'html' field" }, 'scr.report-live-p7.err.badRequest', false],
    ['403', 403, { error: 'Forbidden' }, 'scr.report-live-p7.err.forbidden', false],
    ['413 JSON', 413, { error: 'Request body too large (max 20 MB)' }, 'scr.report-live-p7.err.tooLarge', false],
    ['413 HTML page', 413, '<!doctype html><title>413 Request Entity Too Large</title><h1>Request Entity Too Large</h1>', 'scr.report-live-p7.err.tooLarge', false],
    ['429', 429, { error: 'rate limit' }, 'scr.report-live-p7.err.rateLimit', true],
    ['500', 500, { error: 'PDF rendering failed' }, 'scr.report-live-p7.err.server', true],
    ['501', 501, { error: 'not configured' }, 'scr.report-live-p7.err.notConfigured', false],
  ];

  it.each(CASES)('%s -> the mapped message, nothing saved, no flag, the error is kept for the screen', async (_name, status, answer, key, retryable) => {
    const { result } = setup([PDF({ status, body: answer, headers: {} })]);
    let outcome!: Awaited<ReturnType<typeof result.current.x.exportPdf>>;
    await act(async () => {
      outcome = await result.current.x.exportPdf({ html: HTML, snapshot: renderSnapshot() });
    });
    expect(outcome).toMatchObject({ ok: false, reason: 'failed', errorKey: key, retryable, status });
    expect(result.current.x.errors.pdf).toMatchObject({ reason: 'failed', errorKey: key, retryable, status });
    expect(save).not.toHaveBeenCalled();
    expect(flag()).toBeNull();
    expect(result.current.last).toBeNull();
    expect(result.current.x.isBusy('pdf')).toBe(false);
    expect(onForbidden).toHaveBeenCalledTimes(status === 403 ? 1 : 0);
  });

  it('a network failure -> the network copy, retryable', async () => {
    const { result } = setup([PDF({ networkError: true })]);
    let outcome!: Awaited<ReturnType<typeof result.current.x.exportPdf>>;
    await act(async () => {
      outcome = await result.current.x.exportPdf({ html: HTML, snapshot: renderSnapshot() });
    });
    expect(outcome).toMatchObject({ ok: false, reason: 'failed', errorKey: 'scr.report-live-p7.err.network', retryable: true });
  });

  it('retry after a failure works: the error is cleared, the file saved, the flag written', async () => {
    const { result } = setup([PDF({ status: 500, body: { error: 'PDF rendering failed' }, headers: {}, times: 1 }), PDF()]);
    const snapshot = renderSnapshot();
    await act(async () => {
      expect((await result.current.x.exportPdf({ html: HTML, snapshot })).ok).toBe(false);
    });
    expect(result.current.x.errors.pdf?.errorKey).toBe('scr.report-live-p7.err.server');
    await act(async () => {
      expect((await result.current.x.exportPdf({ html: HTML, snapshot })).ok).toBe(true);
    });
    expect(result.current.x.errors.pdf).toBeUndefined();
    expect(save).toHaveBeenCalledTimes(1);
    expect(flag()).toBe('1');
    expect(api.callsTo('POST', '/api/render-pdf')).toHaveLength(2);
  });

  it('errors are per kind and `clearError` removes one', async () => {
    const { result } = setup([ZIP({ status: 500, body: { error: 'x' }, headers: {} })]);
    await act(async () => {
      await result.current.x.exportZip({ html: HTML, snapshot: renderSnapshot() });
    });
    expect(Object.keys(result.current.x.errors)).toEqual(['zip']);
    act(() => result.current.x.clearError('zip'));
    expect(result.current.x.errors).toEqual({});
  });

  it('a flag that cannot be written (blocked storage) does not fail the export', async () => {
    const storage = { setItem: () => { throw new Error('blocked'); } };
    const { result } = setup([PDF()], { storage });
    await act(async () => {
      expect((await result.current.x.exportPdf({ html: HTML, snapshot: renderSnapshot() })).ok).toBe(true);
    });
    expect(save).toHaveBeenCalledTimes(1);
  });

  it('`storage: null` never writes the flag', async () => {
    const { result } = setup([PDF()], { storage: null });
    await act(async () => {
      await result.current.x.exportPdf({ html: HTML, snapshot: renderSnapshot() });
    });
    expect(flag()).toBeNull();
  });
});

describe('abort on unmount', () => {
  it('a request still in flight when the screen goes away saves nothing and writes no flag', async () => {
    const { result, unmount } = setup([PDF({ delayMs: 50 })]);
    let pending!: Promise<Awaited<ReturnType<typeof result.current.x.exportPdf>>>;
    act(() => {
      pending = result.current.x.exportPdf({ html: HTML, snapshot: renderSnapshot() });
    });
    unmount();
    const outcome = await pending;
    expect(outcome).toMatchObject({ ok: false, reason: 'aborted', errorKey: null });
    expect(save).not.toHaveBeenCalled();
    expect(flag()).toBeNull();
  });

  it('the AbortSignal given to fetch is aborted by the unmount', async () => {
    const { result, unmount } = setup([PDF({ delayMs: 50 })]);
    act(() => {
      void result.current.x.exportPdf({ html: HTML, snapshot: renderSnapshot() });
    });
    await waitFor(() => expect(api.callsTo('POST', '/api/render-pdf')).toHaveLength(1));
    const call = vi.mocked(fetch).mock.calls.find(([, init]) => (init as RequestInit | undefined)?.method === 'POST');
    const signal = (call?.[1] as RequestInit).signal as AbortSignal;
    expect(signal.aborted).toBe(false);
    unmount();
    expect(signal.aborted).toBe(true);
  });
});

describe('the 20 MB cap, as the server counts it (PDF: html characters + the global 50 MB; the others: body bytes)', () => {
  it('requestBytes is the exact size of the body sent', async () => {
    const { result } = setup([PDF()]);
    let outcome!: Awaited<ReturnType<typeof result.current.x.exportPdf>>;
    const html = `<html>${'שלום '.repeat(1000)}</html>`;
    await act(async () => {
      outcome = await result.current.x.exportPdf({ html, snapshot: renderSnapshot() });
    });
    const sent = api.callsTo('POST', '/api/render-pdf')[0]?.body;
    expect(outcome).toMatchObject({ ok: true, requestBytes: new TextEncoder().encode(JSON.stringify(sent)).length });
    expect(payloadBytes(sent)).toBe((outcome as { requestBytes: number }).requestBytes);
  });

  it('over 20 MB is refused locally with the size in the message params; nothing is sent', async () => {
    const { result } = setup([PDF()]);
    let outcome!: Awaited<ReturnType<typeof result.current.x.exportPdf>>;
    await act(async () => {
      outcome = await result.current.x.exportPdf({ html: HTML, snapshot: renderSnapshot(), measuredBytes: EXPORT_MAX_BYTES + 1 });
    });
    expect(outcome).toMatchObject({ ok: false, reason: 'tooLarge', errorKey: 'scr.report-live-p7.err.tooLargeLocal', errorParams: { size: '20.0 MB', max: '20.0 MB' } });
    expect(api.callsTo('POST', '/api/render-pdf')).toHaveLength(0);
    expect(result.current.x.errors.pdf?.reason).toBe('tooLarge');
  });

  it('PDF: a Hebrew-heavy html of 10 M characters (about 20 MB of bytes) is ACCEPTED: the server limits characters, not bytes', async () => {
    const { result } = setup([PDF()]);
    let outcome!: Awaited<ReturnType<typeof result.current.x.exportPdf>>;
    const html = `<html>${'ש'.repeat(10 * 1024 * 1024)}</html>`;
    await act(async () => {
      outcome = await result.current.x.exportPdf({ html, snapshot: renderSnapshot() });
    });
    expect(outcome).toMatchObject({ ok: true, level: 'ok' });
    expect((outcome as { requestBytes: number }).requestBytes).toBeGreaterThan(EXPORT_MAX_BYTES);
    expect(api.callsTo('POST', '/api/render-pdf')).toHaveLength(1);
  });

  it('PDF: more than 20 M html characters is refused locally (server: len(html) > 20 MB -> 413); exactly 20 M is sent', async () => {
    const { result } = setup([PDF()]);
    const snapshot = renderSnapshot();
    let over!: Awaited<ReturnType<typeof result.current.x.exportPdf>>;
    await act(async () => {
      over = await result.current.x.exportPdf({ html: 'x'.repeat(EXPORT_MAX_BYTES + 1), snapshot });
    });
    expect(over).toMatchObject({ ok: false, reason: 'tooLarge', errorKey: 'scr.report-live-p7.err.tooLargeLocal', errorParams: { size: '20.0 MB', max: '20.0 MB' } });
    expect(api.callsTo('POST', '/api/render-pdf')).toHaveLength(0);
    let atLimit!: Awaited<ReturnType<typeof result.current.x.exportPdf>>;
    await act(async () => {
      atLimit = await result.current.x.exportPdf({ html: 'x'.repeat(EXPORT_MAX_BYTES), snapshot });
    });
    expect(atLimit).toMatchObject({ ok: true, level: 'near' });
  });

  it('PDF: a body over the global 50 MB is refused even when the html is under 20 M characters (3-byte characters)', async () => {
    const { result } = setup([PDF()]);
    let outcome!: Awaited<ReturnType<typeof result.current.x.exportPdf>>;
    await act(async () => {
      outcome = await result.current.x.exportPdf({ html: '€'.repeat(18 * 1024 * 1024), snapshot: renderSnapshot() });
    });
    expect(outcome).toMatchObject({ ok: false, reason: 'tooLarge', errorParams: { max: '50.0 MB' } });
    expect(api.callsTo('POST', '/api/render-pdf')).toHaveLength(0);
  });

  it('PDF: astral characters count once, as Python counts them (html of 12 M emoji = 24 M UTF-16 units but 12 M characters)', async () => {
    const { result } = setup([PDF()]);
    let outcome!: Awaited<ReturnType<typeof result.current.x.exportPdf>>;
    await act(async () => {
      outcome = await result.current.x.exportPdf({ html: '😀'.repeat(12 * 1024 * 1024), snapshot: renderSnapshot() });
    });
    expect(outcome).toMatchObject({ ok: true });
  });

  it('a REAL body over the cap is refused (no hook override)', async () => {
    const { result } = setup([ZIP()]);
    let outcome!: Awaited<ReturnType<typeof result.current.x.exportZip>>;
    const html = `<html>${'x'.repeat(EXPORT_MAX_BYTES + 10)}</html>`;
    await act(async () => {
      outcome = await result.current.x.exportZip({ html, snapshot: renderSnapshot() });
    });
    expect(outcome).toMatchObject({ ok: false, reason: 'tooLarge' });
    expect(api.callsTo('POST', '/api/export-zip')).toHaveLength(0);
  });

  it('ZIP counts BYTES like the server: 10 M Hebrew characters (about 20 MB) are refused for the ZIP, not for the PDF', async () => {
    const { result } = setup([ZIP()]);
    let outcome!: Awaited<ReturnType<typeof result.current.x.exportZip>>;
    await act(async () => {
      outcome = await result.current.x.exportZip({ html: `<html>${'ש'.repeat(10 * 1024 * 1024)}</html>`, snapshot: renderSnapshot() });
    });
    expect(outcome).toMatchObject({ ok: false, reason: 'tooLarge' });
    expect(api.callsTo('POST', '/api/export-zip')).toHaveLength(0);
  });

  it('from 75 % up to the cap the export is still sent and the outcome says `near` (the measuredBytes hook replaces the PDF character count)', async () => {
    const { result } = setup([PDF()]);
    let outcome!: Awaited<ReturnType<typeof result.current.x.exportPdf>>;
    await act(async () => {
      outcome = await result.current.x.exportPdf({ html: HTML, snapshot: renderSnapshot(), measuredBytes: EXPORT_WARN_BYTES });
    });
    expect(outcome).toMatchObject({ ok: true, level: 'near' });
    expect(api.callsTo('POST', '/api/render-pdf')).toHaveLength(1);
  });
});

describe('role gate (decision D5)', () => {
  it('the pure helpers: server formats and the server save need an editor; CSV, JSON, report HTML do not', () => {
    for (const k of ['pdf', 'zip', 'interactiveHtml', 'xlsx', 'serverSave'] as const) {
      expect(exportKindNeedsEditor(k)).toBe(true);
      expect(canExportKind(k, 'viewer')).toBe(false);
      expect(canExportKind(k, null)).toBe(false);
      expect(canExportKind(k, 'editor')).toBe(true);
      expect(canExportKind(k, 'admin')).toBe(true);
    }
    for (const k of ['csv', 'json', 'reportHtml'] as const) {
      expect(exportKindNeedsEditor(k)).toBe(false);
      expect(canExportKind(k, 'viewer')).toBe(true);
      expect(canExportKind(k, null)).toBe(true);
    }
  });

  it('a VIEWER (from the session, OAuth on) cannot export server formats: refused locally, nothing sent; CSV / JSON / report HTML work', async () => {
    api = installFetchMock([meAs('viewer'), PDF(), ZIP(), HTMLX(), XLSX()]);
    const { wrapper } = hookWrapper('live');
    const { result } = renderHook(() => useExporter({ save }), { wrapper });
    await waitFor(() => expect(result.current.can('csv')).toBe(true));
    await waitFor(() => expect(api.callsTo('GET', '/api/me')).toHaveLength(1));
    await waitFor(() => expect(result.current.can('pdf')).toBe(false));
    expect(result.current.can('xlsx')).toBe(false);
    const snapshot = renderSnapshot();
    await act(async () => {
      for (const outcome of [
        await result.current.exportPdf({ html: HTML, snapshot }),
        await result.current.exportZip({ html: HTML, snapshot }),
        await result.current.exportInteractiveHtml({ snapshot }),
        await result.current.exportXlsx({ snapshot }),
        await result.current.saveToServer({ snapshot }),
      ]) {
        expect(outcome).toMatchObject({ ok: false, reason: 'forbidden', errorKey: 'scr.report-live-p7.err.forbidden' });
      }
    });
    expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    await act(async () => {
      expect((await result.current.exportCsv({ findings: snapshot.findings, meta: snapshot.meta })).ok).toBe(true);
      expect((await result.current.exportJson({ snapshot })).ok).toBe(true);
      expect((await result.current.exportReportHtml({ html: HTML, meta: snapshot.meta })).ok).toBe(true);
    });
    expect(save).toHaveBeenCalledTimes(3);
  });

  it('an EDITOR from the session can export everything', async () => {
    api = installFetchMock([meAs('editor'), PDF()]);
    const { wrapper } = hookWrapper('live');
    const { result } = renderHook(() => useExporter({ save }), { wrapper });
    await waitFor(() => expect(result.current.can('pdf')).toBe(true));
    await act(async () => {
      expect((await result.current.exportPdf({ html: HTML, snapshot: renderSnapshot() })).ok).toBe(true);
    });
  });
});

describe('mock mode keeps the demo: the mock port timers, no file, no flag, no network', () => {
  it('PDF resolves after the PDF timer, saves nothing, writes no flag, still remembers the export', async () => {
    vi.useFakeTimers();
    const { result } = setup([], {}, 'mock');
    let outcome: Awaited<ReturnType<typeof result.current.x.exportPdf>> | undefined;
    act(() => {
      void result.current.x.exportPdf({ html: HTML, snapshot: renderSnapshot() }).then((o) => (outcome = o));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(MOCK_PDF_MS - 1);
    });
    expect(outcome).toBeUndefined();
    expect(result.current.x.isBusy('pdf')).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(outcome).toMatchObject({ ok: true, kind: 'pdf' });
    expect(save).not.toHaveBeenCalled();
    expect(flag()).toBeNull();
    expect(api.calls.filter((c) => c.method === 'POST')).toHaveLength(0);
    expect(result.current.last).toMatchObject({ kind: 'pdf' });
  });

  it('CSV / JSON / report HTML wait for the download timer (settle) and save nothing', async () => {
    vi.useFakeTimers();
    const { result } = setup([], {}, 'mock');
    const snapshot = renderSnapshot();
    let done = 0;
    act(() => {
      void result.current.x.exportCsv({ findings: snapshot.findings, meta: snapshot.meta }).then(() => (done += 1));
      void result.current.x.exportJson({ snapshot }).then(() => (done += 1));
      void result.current.x.exportReportHtml({ html: HTML, meta: snapshot.meta }).then(() => (done += 1));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(MOCK_DOWNLOAD_MS - 1);
    });
    expect(done).toBe(0);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(done).toBe(3);
    expect(save).not.toHaveBeenCalled();
    expect(flag()).toBeNull();
  });

  it('the failure hook makes a server format fail like the old simulated error (403 -> forbidden copy)', async () => {
    vi.useFakeTimers();
    const { result } = setup([], {}, 'mock');
    setMockExportFailure(403);
    let outcome: Awaited<ReturnType<typeof result.current.x.exportZip>> | undefined;
    act(() => {
      void result.current.x.exportZip({ html: HTML, snapshot: renderSnapshot() }).then((o) => (outcome = o));
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(MOCK_DOWNLOAD_MS);
    });
    expect(outcome).toMatchObject({ ok: false, reason: 'failed', errorKey: 'scr.report-live-p7.err.forbidden', status: 403 });
  });

  it('the mock role comes from ?role= (a viewer cannot export server formats in the demo either)', async () => {
    const { result } = setup([], { role: undefined }, 'mock', '/?role=viewer');
    await act(async () => {
      expect((await result.current.x.exportPdf({ html: HTML, snapshot: renderSnapshot() })).ok).toBe(false);
    });
    expect(result.current.x.can('pdf')).toBe(false);
    expect(result.current.x.can('csv')).toBe(true);
  });
});

describe('exportErrorKey', () => {
  const err = (status: number, kind: ApiError['kind'], message = 'x') => new ApiError({ status, kind, message });
  it('maps every status the export routes can answer', () => {
    expect(exportErrorKey(err(400, 'validation', 'No findings to export'))).toBe('scr.report-live-p7.err.noFindings');
    expect(exportErrorKey(err(400, 'validation', 'Request body must be valid JSON'))).toBe('scr.report-live-p7.err.badRequest');
    expect(exportErrorKey(err(403, 'forbidden'))).toBe('scr.report-live-p7.err.forbidden');
    expect(exportErrorKey(err(413, 'tooLarge'))).toBe('scr.report-live-p7.err.tooLarge');
    expect(exportErrorKey(err(429, 'rateLimit'))).toBe('scr.report-live-p7.err.rateLimit');
    expect(exportErrorKey(err(500, 'server'))).toBe('scr.report-live-p7.err.server');
    expect(exportErrorKey(err(502, 'server'))).toBe('scr.report-live-p7.err.server');
    expect(exportErrorKey(err(501, 'notConfigured'))).toBe('scr.report-live-p7.err.notConfigured');
    expect(exportErrorKey(err(0, 'network'))).toBe('scr.report-live-p7.err.network');
    expect(exportErrorKey(err(404, 'notFound'))).toBe('scr.report-live-p7.err.unknown');
    expect(exportErrorKey(new Error('boom'))).toBe('scr.report-live-p7.err.unknown');
  });
  it('a cancellation has no message', () => {
    expect(exportErrorKey(new DOMException('aborted', 'AbortError'))).toBeNull();
    expect(exportErrorKey(Object.assign(new Error('Aborted'), { name: 'AbortError' }))).toBeNull();
  });
  it('retryable = network, 5xx and the limiter only', () => {
    expect(isExportRetryable(err(429, 'rateLimit'))).toBe(true);
    expect(isExportRetryable(err(500, 'server'))).toBe(true);
    expect(isExportRetryable(err(0, 'network'))).toBe(true);
    for (const e of [err(400, 'validation'), err(403, 'forbidden'), err(413, 'tooLarge'), err(501, 'notConfigured')]) expect(isExportRetryable(e)).toBe(false);
    expect(isExportRetryable(new Error('x'))).toBe(false);
  });
  it('every key it returns exists in both catalogues, with no em dash in the copy', async () => {
    const { messages } = await import('../i18n');
    const keys = ['noFindings', 'badRequest', 'forbidden', 'tooLarge', 'tooLargeLocal', 'rateLimit', 'server', 'notConfigured', 'network', 'unknown'].map((k) => `scr.report-live-p7.err.${k}`);
    for (const lang of ['he', 'en'] as const) {
      for (const k of keys) {
        const text = (messages[lang] as Record<string, string>)[k];
        expect(text, `${lang} ${k}`).toBeTruthy();
        expect(text).not.toContain('—');
      }
    }
    expect(buildPdfMeta({})).toBeTruthy();
  });
});

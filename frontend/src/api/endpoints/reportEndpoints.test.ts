import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFetchMock, type FetchMock } from '../../test/fetchMock';
import { configureApiClient, resetApiClientState } from '../client';
import { isApiError, type ApiError } from '../errors';
import { aiIssue, isAiRetryable } from '../serverErrors';
import { SUGGEST_FIELD_EXCEPTION_REASON, detectDuplicates, fetchStateFile, generateExecSummary, generateKeyTopics, suggestText, summarizeRemediation } from './index';

/*
 * The report-workspace endpoints (AI helpers + duplicate detection). Bodies are SYNTHETIC; shapes follow ai.py and products.py.
 */
let api: FetchMock;
afterEach(() => api?.restore());
beforeEach(() => {
  resetApiClientState();
  return configureApiClient({ navigateToLogin: vi.fn(), onForbidden: vi.fn() });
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
const fetchInit = (): RequestInit => (vi.mocked(fetch).mock.calls[0]?.[1] ?? {}) as RequestInit;

describe('AI POST endpoints', () => {
  it.each([
    ['suggestText', '/api/suggest', () => suggestText({ text: 'raw text', field: SUGGEST_FIELD_EXCEPTION_REASON, model: 'gemini-2.5-pro' }), { text: 'raw text', field: 'exception_reason', model: 'gemini-2.5-pro' }, { suggestion: 'better text', model: 'gemini-2.5-pro' }],
    ['summarizeRemediation', '/api/summarize-remediation', () => summarizeRemediation({ text: 'steps', title: 'T', description: 'D' }), { text: 'steps', title: 'T', description: 'D' }, { summary: 'short', model: 'gemini-2.5-flash' }],
    [
      'generateExecSummary',
      '/api/generate-exec-summary',
      () => generateExecSummary({ findings: [{ title: 'F1', severity: 'high', category: 'CSPM', exception: { active: false, kind: '' } }], client: 'Client A' }),
      { findings: [{ title: 'F1', severity: 'high', category: 'CSPM', exception: { active: false, kind: '' } }], client: 'Client A' },
      { summary: 'three paragraphs', model: 'gemini-2.5-flash' },
    ],
    ['generateKeyTopics', '/api/generate-key-topics', () => generateKeyTopics({ findings: [{ title: 'F1', severity: 'low' }], client: 'Client A' }), { findings: [{ title: 'F1', severity: 'low' }], client: 'Client A' }, { topics: 'one\ntwo\nthree', model: 'gemini-2.5-flash' }],
  ])('%s: POST %s with the JSON body and returns the raw answer', async (_name, path, call, body, answer) => {
    api = installFetchMock([{ method: 'POST', url: path, body: answer }]);
    expect(await call()).toEqual(answer);
    expect(api.callsTo('POST', path)).toHaveLength(1);
    expect(api.callsTo('POST', path)[0]?.body).toEqual(body);
    expect(fetchInit().headers).toMatchObject({ 'Content-Type': 'application/json' });
  });

  it('passes the AbortSignal to fetch, and a cancelled request is not an ApiError', async () => {
    api = installFetchMock([{ method: 'POST', url: '/api/suggest', body: { suggestion: 'x', model: 'm' } }]);
    const ctrl = new AbortController();
    await suggestText({ text: 'a' }, ctrl.signal);
    expect(fetchInit().signal).toBe(ctrl.signal);

    ctrl.abort();
    vi.mocked(fetch).mockRejectedValueOnce(new DOMException('aborted', 'AbortError'));
    const e = await suggestText({ text: 'a' }, ctrl.signal).catch((x: unknown) => x);
    expect(isApiError(e)).toBe(false);
    expect(aiIssue(e)).toBe('aborted');
  });

  it('sends no signal when none is given', async () => {
    api = installFetchMock([{ method: 'POST', url: '/api/generate-key-topics', body: { topics: '', model: 'm' } }]);
    await generateKeyTopics({ findings: [] });
    expect(fetchInit().signal).toBeUndefined();
  });

  it('maps each failure of the AI routes (the server sends sentences without a code)', async () => {
    api = installFetchMock([
      { method: 'POST', url: '/api/suggest', status: 501, body: { error: 'AI assist not configured (GEMINI_API_KEY not set)' } },
      { method: 'POST', url: '/api/summarize-remediation', status: 400, body: { error: 'No text provided' } },
      { method: 'POST', url: '/api/generate-exec-summary', status: 502, body: { error: 'All models failed (last error code: 503): upstream' } },
      { method: 'POST', url: '/api/generate-key-topics', status: 429, body: { error: 'Rate limit exceeded' } },
    ]);
    const notConfigured = await errorOf(suggestText({ text: 'a' }));
    expect(notConfigured).toMatchObject({ kind: 'notConfigured', status: 501, code: undefined });
    expect(aiIssue(notConfigured)).toBe('notConfigured');
    const invalid = await errorOf(summarizeRemediation({ text: '' }));
    expect(invalid).toMatchObject({ kind: 'validation', status: 400 });
    expect(aiIssue(invalid)).toBe('invalid');
    const upstream = await errorOf(generateExecSummary({ findings: [] }));
    expect(upstream).toMatchObject({ kind: 'server', status: 502 });
    expect(aiIssue(upstream)).toBe('upstream');
    expect(isAiRetryable(aiIssue(upstream))).toBe(true);
    const limited = await errorOf(generateKeyTopics({ findings: [] }));
    expect(limited).toMatchObject({ kind: 'rateLimit', status: 429 });
    expect(aiIssue(limited)).toBe('rateLimit');
  });

  it('a 403 (role below editor) reaches the caller as forbidden', async () => {
    api = installFetchMock([{ method: 'POST', url: '/api/suggest', status: 403, body: { error: 'Forbidden' } }]);
    expect(aiIssue(await errorOf(suggestText({ text: 'a' })))).toBe('forbidden');
  });
});

describe('detectDuplicates (GET .../findings/detect-duplicates)', () => {
  const url = '/api/products/product-a/findings/detect-duplicates';

  it('first call: no query string; the confirmed call adds confirmed=true', async () => {
    api = installFetchMock([{ url, body: { pairs: [], warnings: [] } }]);
    await detectDuplicates('product-a');
    await detectDuplicates('product-a', true);
    expect(api.calls.map((c) => c.url)).toEqual([url, `${url}?confirmed=true`]);
    expect(api.calls.every((c) => c.method === 'GET' && c.body === null)).toBe(true);
  });

  it('returns the "confirmation required" answer untouched', async () => {
    const body = { requiresConfirmation: true, categoriesOverLimit: [{ category: 'CSPM', count: 151 }], message: 'sentence' };
    api = installFetchMock([{ url, body }]);
    expect(await detectDuplicates('product-a')).toEqual(body);
  });

  it('encodes the product id, passes the signal', async () => {
    api = installFetchMock([{ url: /detect-duplicates/, body: { pairs: [], warnings: ['No snapshot found'] } }]);
    const ctrl = new AbortController();
    await detectDuplicates('a b/c', false, ctrl.signal);
    expect(api.calls[0]?.path).toBe('/api/products/a%20b%2Fc/findings/detect-duplicates');
    expect(fetchInit().signal).toBe(ctrl.signal);
  });

  it('maps 404 / 501 / 502', async () => {
    api = installFetchMock([
      { url: '/api/products/missing/findings/detect-duplicates', status: 404, body: { error: 'Product not found' } },
      { url: '/api/products/p501/findings/detect-duplicates', status: 501, body: { error: 'Gemini API key not configured' } },
      { url: '/api/products/p502/findings/detect-duplicates', status: 502, body: { error: 'Internal error' } },
    ]);
    expect(aiIssue(await errorOf(detectDuplicates('missing')))).toBe('notFound');
    expect(aiIssue(await errorOf(detectDuplicates('p501')))).toBe('notConfigured');
    expect(aiIssue(await errorOf(detectDuplicates('p502')))).toBe('upstream');
  });
});

describe('fetchStateFile (GET /api/download-state/<id>)', () => {
  it('reads the stored JSON of a saved state (already part of the library endpoints; reused by the report workspace)', async () => {
    const state = { version: 1, meta: { client: 'Client A' }, findings: [] };
    api = installFetchMock([{ url: '/api/download-state/0123456789ab', body: state }]);
    expect(await fetchStateFile('0123456789ab')).toEqual(state);
    expect(api.calls[0]?.method).toBe('GET');
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { messages } from '../i18n';
import { installFetchMock, type FetchMock } from '../test/fetchMock';
import { fixture, fixtureBody } from '../test/fixtures';
import { apiDownload, apiFetch, buildUrl, configureApiClient, filenameFromDisposition, resetApiClientState, toApiError } from './client';
import { errorMessageKey, messageKeyOf } from './errorMessages';
import { ApiError, isApiError, kindOfStatus, type ApiErrorKind } from './errors';
import { createProduct, deleteMemoryEntry, downloadBackup, getScanStatus, listAuditLog, listProducts, restoreBackup, restoreUploadName, startScan, updateProduct, uploadState } from './endpoints';

let api: FetchMock;
const navigateToLogin = vi.fn();
const onForbidden = vi.fn();
let restore: () => void;

beforeEach(() => {
  resetApiClientState();
  navigateToLogin.mockClear();
  onForbidden.mockClear();
  restore = configureApiClient({ navigateToLogin, onForbidden });
});
afterEach(() => {
  restore();
  api?.restore();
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

describe('apiFetch', () => {
  it('GETs JSON from the same origin with credentials and an Accept header', async () => {
    api = installFetchMock([{ url: '/api/products', body: fixtureBody('products.list') }]);
    const rows = await listProducts();
    expect(rows).toHaveLength(5);
    const init = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![1] as RequestInit;
    expect(init.credentials).toBe('same-origin');
    expect((init.headers as Record<string, string>).Accept).toBe('application/json');
    expect(init.body).toBeUndefined();
  });

  it('sends a JSON body with a Content-Type and the right verb', async () => {
    api = installFetchMock([{ method: 'POST', url: '/api/products', status: 201, body: fixtureBody('products.detail') }, { method: 'PUT', url: '/api/products/product-b', body: fixtureBody('products.detail') }]);
    const input = { name: 'N', owner: 'O', ownerEmail: 'o@x.co', env: 'prod', subscriptionIds: ['s1'], scanFrequency: 'monthly' as const };
    await createProduct(input);
    await updateProduct('product-b', { name: 'M' });
    expect(api.callsTo('POST', '/api/products')[0]!.body).toEqual(input);
    expect(api.callsTo('PUT', '/api/products/product-b')[0]!.body).toEqual({ name: 'M' });
    const headers = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![1].headers as Record<string, string>;
    expect(headers['Content-Type']).toBe('application/json');
  });

  it('encodes path segments and builds query strings, skipping empty values', async () => {
    api = installFetchMock([{ url: /./, body: {} }]);
    await startScan('a b/c', { subscription_ids: ['x'] }).catch(() => undefined);
    await getScanStatus('p', 7);
    await listAuditLog({ action: 'version.publish', actor: '', page: 2, page_size: 25, date_from: undefined });
    expect(api.calls.map((c) => c.url)).toEqual(['/api/pipeline/a%20b%2Fc/start-scan', '/api/pipeline/p/scan-status/7', '/api/admin/audit-log?action=version.publish&page=2&page_size=25']);
    expect(buildUrl('/x', { a: 1, b: false, c: null, d: '' })).toBe('/x?a=1&b=false');
    expect(buildUrl('/x?y=1', { a: 1 })).toBe('/x?y=1&a=1');
    expect(buildUrl('/x')).toBe('/x');
  });

  it('DELETE memory entry carries the body and the system marker as a query', async () => {
    api = installFetchMock([{ method: 'DELETE', url: '/api/products/p/memory/entry', body: { ok: true } }]);
    await deleteMemoryEntry('p', { subscription: 's', title: 't', clear_siblings: true }, 'consumed');
    const call = api.calls[0]!;
    expect(call.query.get('reason')).toBe('consumed');
    expect(call.body).toEqual({ subscription: 's', title: 't', clear_siblings: true });
  });
});

describe('global behaviours (wiring spec section 1)', () => {
  it('401 -> one full-page navigation to /auth/login, however many requests fail, and a typed error', async () => {
    api = installFetchMock([{ url: '/api/products', status: 401, body: { error: 'Unauthorized' } }]);
    const e1 = await errorOf(listProducts());
    const e2 = await errorOf(listProducts());
    expect(e1).toMatchObject({ kind: 'unauthorized', status: 401 });
    expect(e2.kind).toBe('unauthorized');
    expect(navigateToLogin).toHaveBeenCalledTimes(1);
  });

  it('the default 401 handler navigates to the ORIGIN-relative /auth/login (outside the /app/ router basename)', async () => {
    restore();
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    api = installFetchMock([{ url: '/api/products', status: 401, body: { error: 'Unauthorized' } }]);
    await errorOf(listProducts());
    expect(assign).toHaveBeenCalledWith('/auth/login');
    restore = configureApiClient({ navigateToLogin, onForbidden });
  });

  it('403 -> the session is refreshed (onForbidden) and a typed forbidden error is thrown; no login navigation', async () => {
    api = installFetchMock([{ method: 'DELETE', url: '/api/products/p', status: 403, body: { error: 'Forbidden' } }]);
    const e = await errorOf(apiFetch('/api/products/p', { method: 'DELETE' }));
    expect(e).toMatchObject({ kind: 'forbidden', status: 403 });
    expect(onForbidden).toHaveBeenCalledTimes(1);
    expect(navigateToLogin).not.toHaveBeenCalled();
  });

  it('quiet requests (the session probe) skip the global 401 / 403 side effects', async () => {
    api = installFetchMock([{ url: '/api/me', status: 401, body: fixtureBody('me.oauth-anonymous') }]);
    const e = await errorOf(apiFetch('/api/me', { quiet: true }));
    expect(e.status).toBe(401);
    expect(e.body).toEqual({ authenticated: false, oauth_enabled: true });
    expect(navigateToLogin).not.toHaveBeenCalled();
  });

  it('429 -> a retryable rate-limit error', async () => {
    api = installFetchMock([{ method: 'POST', url: '/api/products', status: 429, body: { error: 'Rate limit exceeded' } }]);
    const e = await errorOf(createProduct({ name: 'a', owner: '', ownerEmail: 'a@b.c', env: 'x', subscriptionIds: ['s'] }));
    expect(e).toMatchObject({ kind: 'rateLimit', status: 429, retryable: true });
  });

  it('413 from Flask is an HTML page, not JSON: still a typed size error', async () => {
    api = installFetchMock([{ method: 'POST', url: '/api/products', status: 413, body: '<!doctype html><title>413 Request Entity Too Large</title>' }]);
    const e = await errorOf(apiFetch('/api/products', { method: 'POST', body: {} }));
    expect(e).toMatchObject({ kind: 'tooLarge', status: 413 });
    expect(e.message).toContain('413');
  });

  it('a failed fetch is a typed network error (retryable)', async () => {
    api = installFetchMock([{ url: '/api/products', networkError: true }]);
    const e = await errorOf(listProducts());
    expect(e).toMatchObject({ kind: 'network', status: 0, retryable: true });
  });

  it('5xx -> server error (retryable); the server text is kept only as the developer message', async () => {
    api = installFetchMock([{ url: '/api/exceptions', status: 500, body: { error: 'internal error' } }]);
    const e = await errorOf(apiFetch('/api/exceptions'));
    expect(e).toMatchObject({ kind: 'server', status: 500, retryable: true, message: 'internal error' });
  });

  it('an aborted request is not reported as a network error', async () => {
    api = installFetchMock([{ url: '/api/products', delayMs: 5, body: [] }]);
    const ctrl = new AbortController();
    ctrl.abort();
    (fetch as unknown as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new DOMException('aborted', 'AbortError'));
    await expect(apiFetch('/api/products', { signal: ctrl.signal })).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('toApiError (recorded error shapes)', () => {
  it('404 not found', () => {
    const f = fixture<{ error: string }>('errors.product-not-found');
    expect(toApiError(f.status, f.body)).toMatchObject({ kind: 'notFound', code: undefined, message: 'Product not found' });
  });

  it('400 audit-log bad date', () => {
    const f = fixture('audit-log.bad-date');
    expect(toApiError(f.status, f.body)).toMatchObject({ kind: 'validation', status: 400 });
  });

  it('409 draft_exists: the machine code is in `error`, the Hebrew sentence in `message`', () => {
    const e = toApiError(409, { error: 'draft_exists', message: 'טיוטה פעילה קיימת.' });
    expect(e).toMatchObject({ kind: 'conflict', code: 'draft_exists', message: 'טיוטה פעילה קיימת.' });
    expect(errorMessageKey(e)).toBe('scr.api.err.code.draft_exists');
  });

  it('a 409 that is a plain sentence has no code', () => {
    expect(toApiError(409, { error: 'Cannot delete a published version' }).code).toBeUndefined();
  });

  it('400 names the product field (products.py _validate_product_fields)', () => {
    expect(toApiError(400, { error: 'name: must be a string of max 100 characters' }).field).toBe('name');
    expect(toApiError(400, { error: 'ownerEmail: must be a valid email address of max 254 characters' }).field).toBe('ownerEmail');
    expect(toApiError(400, { error: 'subscriptionIds: must be a non-empty array of 1-50 items' }).field).toBe('subscriptionIds');
    expect(toApiError(400, { error: 'Missing required field: owner' }).field).toBe('owner');
    expect(toApiError(400, { error: 'Invalid field value: env' }).field).toBe('env');
    expect(toApiError(400, { error: 'scanFrequency: must be monthly, quarterly, or annual' }).field).toBe('scanFrequency');
    expect(toApiError(400, { error: 'something else' }).field).toBeUndefined();
    expect(toApiError(404, { error: 'name: x' }).field).toBeUndefined();
  });

  it('plain-text and empty bodies', () => {
    expect(toApiError(502, 'Bad gateway').message).toBe('Bad gateway');
    expect(toApiError(503, null).message).toBe('HTTP 503');
  });

  it('maps every status class', () => {
    const table: Array<[number, ApiErrorKind]> = [[0, 'network'], [400, 'validation'], [401, 'unauthorized'], [403, 'forbidden'], [404, 'notFound'], [409, 'conflict'], [413, 'tooLarge'], [429, 'rateLimit'], [501, 'notConfigured'], [500, 'server'], [503, 'server'], [418, 'unknown']];
    for (const [status, kind] of table) expect(kindOfStatus(status)).toBe(kind);
  });
});

describe('error messages (i18n: no Hebrew in the SPA code)', () => {
  const kinds: ApiErrorKind[] = ['unauthorized', 'forbidden', 'notFound', 'conflict', 'validation', 'rateLimit', 'tooLarge', 'notConfigured', 'network', 'server', 'unknown'];

  it('every kind has a key that exists in BOTH catalogues', () => {
    for (const kind of kinds) {
      const key = errorMessageKey({ kind, code: undefined });
      expect(messages.he[key], `he ${key}`).toBeTruthy();
      expect(messages.en[key], `en ${key}`).toBeTruthy();
    }
    expect(messages.he['scr.api.err.code.draft_exists']).toBeTruthy();
    expect(messages.en['scr.api.err.code.draft_exists']).toBeTruthy();
  });

  it('a thrown non-ApiError is the generic message', () => {
    expect(messageKeyOf(new Error('boom'))).toBe('scr.api.err.unknown');
    expect(messageKeyOf(new ApiError({ status: 429, kind: 'rateLimit', message: 'x' }))).toBe('scr.api.err.rateLimit');
  });
});

describe('multipart uploads (formData)', () => {
  it('sends the FormData as is: no JSON Content-Type (the browser adds the boundary), the file under its field name', async () => {
    api = installFetchMock([{ method: 'POST', url: '/api/admin/restore', body: { status: 'success' } }]);
    const file = new File(['PK'], 'cspm-backup.zip', { type: 'application/zip' });
    await restoreBackup(file);
    const init = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![1] as RequestInit;
    expect(init.method).toBe('POST');
    expect(init.body).toBeInstanceOf(FormData);
    expect((init.headers as Record<string, string>)['Content-Type']).toBeUndefined();
    expect((init.headers as Record<string, string>).Accept).toBe('application/json');
    const sent = api.callsTo('POST', '/api/admin/restore')[0]!.body as { backup: File };
    expect(sent.backup.name).toBe('cspm-backup.zip');
    expect(sent.backup.size).toBe(2);
  });

  it('the upload name is sent with a lower-case .zip (the server checks the extension case-sensitively)', async () => {
    expect(restoreUploadName('BACKUP.ZIP')).toBe('BACKUP.zip');
    expect(restoreUploadName('a.Zip')).toBe('a.zip');
    expect(restoreUploadName('a.zip.txt')).toBe('a.zip.txt');
    api = installFetchMock([{ method: 'POST', url: '/api/admin/restore', body: { status: 'success' } }]);
    await restoreBackup(new File(['PK'], 'BACKUP.ZIP'));
    expect((api.callsTo('POST', '/api/admin/restore')[0]!.body as { backup: File }).backup.name).toBe('BACKUP.zip');
  });

  it('library upload uses the `file` field', async () => {
    api = installFetchMock([{ method: 'POST', url: '/api/upload-state', status: 201, body: { id: 'a1b2c3d4e5f6', filename: 'state_a1b2c3d4e5f6.json' } }]);
    await expect(uploadState(new File(['{}'], 'mine.json', { type: 'application/json' }))).resolves.toEqual({ id: 'a1b2c3d4e5f6', filename: 'state_a1b2c3d4e5f6.json' });
    expect((api.callsTo('POST', '/api/upload-state')[0]!.body as { file: File }).file.name).toBe('mine.json');
  });

  it('a JSON body and a FormData are exclusive: the FormData wins and no Content-Type is set', async () => {
    api = installFetchMock([{ method: 'POST', url: '/x', body: {} }]);
    await apiFetch('/x', { method: 'POST', formData: new FormData(), body: { a: 1 } });
    const init = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![1] as RequestInit;
    expect(init.body).toBeInstanceOf(FormData);
  });
});

describe('downloads (apiDownload)', () => {
  const bytes = new Uint8Array([80, 75, 3, 4, 0, 0]);

  it('returns the Blob, the file name from Content-Disposition (unquoted, as Flask sends it) and the content type', async () => {
    api = installFetchMock([{ url: '/api/admin/backup', body: bytes, headers: { 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename=cspm-backup-2026-12-02-110333.zip' } }]);
    const file = await downloadBackup();
    expect(file.filename).toBe('cspm-backup-2026-12-02-110333.zip');
    expect(file.contentType).toBe('application/zip');
    expect(file.blob.size).toBe(6);
    expect(new Uint8Array(await file.blob.arrayBuffer())).toEqual(bytes); // the bytes are untouched
    const init = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![1] as RequestInit;
    expect((init.headers as Record<string, string>).Accept).toBe('*/*');
  });

  it('without a Content-Disposition the fallback name is used', async () => {
    api = installFetchMock([{ url: '/api/admin/backup', body: bytes }]);
    expect((await downloadBackup()).filename).toBe('cspm-backup.zip');
    expect((await apiDownload('/api/admin/backup', {}, 'x.bin')).filename).toBe('x.bin');
  });

  it('a failed download is a typed ApiError with the global 401 / 403 behaviour', async () => {
    api = installFetchMock([
      { url: '/api/admin/backup', status: 403, body: { error: 'Forbidden' }, times: 1 },
      { url: '/api/admin/backup', status: 401, body: { error: 'Unauthorized' }, times: 1 },
      { url: '/api/admin/backup', status: 500, body: { error: 'server text' }, times: 1 },
    ]);
    expect(await errorOf(downloadBackup())).toMatchObject({ kind: 'forbidden' });
    expect(onForbidden).toHaveBeenCalledTimes(1);
    expect(await errorOf(downloadBackup())).toMatchObject({ kind: 'unauthorized' });
    expect(navigateToLogin).toHaveBeenCalledTimes(1);
    expect(await errorOf(downloadBackup())).toMatchObject({ kind: 'server', status: 500 });
  });

  it('filenameFromDisposition: quoted, bare, RFC 5987, escaped quotes, path separators stripped', () => {
    expect(filenameFromDisposition('attachment; filename="a b.zip"')).toBe('a b.zip');
    expect(filenameFromDisposition('attachment; filename=a.zip')).toBe('a.zip');
    expect(filenameFromDisposition("attachment; filename*=UTF-8''%D7%92%D7%99%D7%91%D7%95%D7%99.zip")).toBe('גיבוי.zip');
    expect(filenameFromDisposition('attachment; filename="plain.zip"; filename*=UTF-8\'\'real.zip')).toBe('real.zip');
    expect(filenameFromDisposition('attachment; filename="a\\"b.zip"')).toBe('a"b.zip');
    expect(filenameFromDisposition('attachment; filename="../../etc/passwd"')).toBe('passwd');
    expect(filenameFromDisposition('attachment')).toBeNull();
    expect(filenameFromDisposition(null)).toBeNull();
    expect(filenameFromDisposition('attachment; filename=""')).toBeNull();
  });
});

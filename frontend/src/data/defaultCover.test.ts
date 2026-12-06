import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { installFetchMock, type FetchMock } from '../test/fetchMock';
import { DEFAULT_COVER_URL, loadDefaultCover, resetDefaultCoverCache } from './defaultCover';

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2, 255]);
const PNG_B64 = btoa(String.fromCharCode(...PNG));

let api: FetchMock;
beforeEach(() => resetDefaultCoverCache());
afterEach(() => api?.restore());

describe('loadDefaultCover', () => {
  it('reads /assets/cover.png (the absolute path Flask serves, not under /app/) as the data URL the legacy page builds', async () => {
    api = installFetchMock([{ url: DEFAULT_COVER_URL, body: PNG, headers: { 'Content-Type': 'image/png' } }]);
    expect(DEFAULT_COVER_URL).toBe('/assets/cover.png');
    expect(await loadDefaultCover()).toBe(`data:image/png;base64,${PNG_B64}`);
    expect(api.callsTo('GET', '/assets/cover.png')).toHaveLength(1);
  });

  it('encodes a large file (the real cover is 6.4 MB) without overflowing the call stack', async () => {
    const big = new Uint8Array(3_000_000).fill(7);
    api = installFetchMock([{ url: DEFAULT_COVER_URL, body: big, headers: { 'Content-Type': 'image/png' } }]);
    const url = await loadDefaultCover();
    expect(url?.startsWith('data:image/png;base64,')).toBe(true);
    expect((url?.length ?? 0) - 'data:image/png;base64,'.length).toBe(Math.ceil(big.length / 3) * 4);
  });

  it('caches a success: later calls and concurrent calls do not fetch again', async () => {
    api = installFetchMock([{ url: DEFAULT_COVER_URL, body: PNG, headers: { 'Content-Type': 'image/png' } }]);
    const [a, b] = await Promise.all([loadDefaultCover(), loadDefaultCover()]);
    expect(a).toBe(b);
    await loadDefaultCover();
    expect(api.callsTo('GET', '/assets/cover.png')).toHaveLength(1);
  });

  it('is silently absent when the file is missing, the network fails, or the answer is not an image (the dev server answers index.html with 200)', async () => {
    api = installFetchMock([{ url: DEFAULT_COVER_URL, status: 404, body: 'Not found' }]);
    expect(await loadDefaultCover()).toBeNull();
    api.restore();
    api = installFetchMock([{ url: DEFAULT_COVER_URL, networkError: true }]);
    expect(await loadDefaultCover()).toBeNull();
    api.restore();
    api = installFetchMock([{ url: DEFAULT_COVER_URL, body: '<!doctype html><html></html>', headers: { 'Content-Type': 'text/html' } }]);
    expect(await loadDefaultCover()).toBeNull();
  });

  it('a failure is not cached: the next call tries again', async () => {
    api = installFetchMock([
      { url: DEFAULT_COVER_URL, status: 500, body: 'x', times: 1 },
      { url: DEFAULT_COVER_URL, body: PNG, headers: { 'Content-Type': 'image/png' } },
    ]);
    expect(await loadDefaultCover()).toBeNull();
    expect(await loadDefaultCover()).toBe(`data:image/png;base64,${PNG_B64}`);
  });
});

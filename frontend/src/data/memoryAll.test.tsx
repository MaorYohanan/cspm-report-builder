import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { MEMORY_ENTRIES } from '../mocks';
import type { MemoryResponse } from '../api/types';
import { installFetchMock, type FetchMock, type MockRoute } from '../test/fetchMock';
import { fixtureBody } from '../test/fixtures';
import { hookWrapper } from '../test/hookWrapper';
import { MEMORY_READ_CONCURRENCY, useMemoryAll } from './index';

/*
 * MEMORY OF ALL PRODUCTS: GET /api/products, then one memory read per product. The RECORDED memory response belongs to product-c (3 entries:
 * 2 deleted + 1 excepted); the other products are given inline bodies.
 */
let api: FetchMock;
afterEach(() => api?.restore());

const memory = (): MemoryResponse => fixtureBody<MemoryResponse>('memory');
const EMPTY: MemoryResponse = { version: 1, entries: {} };
const entry = (subscription: string, title: string, source: 'excepted' | 'deleted' | 'acknowledged' | 'temp_excepted' = 'excepted', rule_key: string | null = null) => ({
  exception: true as const,
  reason: 'r',
  source,
  subscription,
  title,
  rule_key,
});
const PRODUCTS: MockRoute = { url: '/api/products', body: fixtureBody('products.list') }; // c, a, b, d, e
const mem = (id: string, body: MemoryResponse | { error: string }, status = 200, extra: Partial<MockRoute> = {}): MockRoute => ({ url: `/api/products/${id}/memory`, status, body, ...extra });
const ME: MockRoute = { url: '/api/me', body: { oauth_enabled: false, authenticated: true } };
const allMemory = (): MockRoute[] => [PRODUCTS, mem('product-c', memory()), mem('product-a', EMPTY), mem('product-b', EMPTY), mem('product-d', EMPTY), mem('product-e', EMPTY), ME];

describe('useMemoryAll: mock mode', () => {
  it('is ready with the mock entries, products with names, no failures; removal sweeps same-rule siblings; no network', async () => {
    api = installFetchMock([]);
    const { result } = renderHook(() => useMemoryAll(), { wrapper: hookWrapper('mock').wrapper });
    expect(result.current.status).toBe('ready');
    expect(result.current.data).toHaveLength(MEMORY_ENTRIES.length);
    expect(result.current.failedProducts).toEqual([]);
    expect(result.current.products.length).toBeGreaterThan(0);
    const first = result.current.data![0]!;
    const out = await act(() => result.current.actions.remove([first]));
    expect(out.removed).toBeGreaterThanOrEqual(1);
    expect(out.error).toBeNull();
    expect(result.current.data).toHaveLength(MEMORY_ENTRIES.length - out.removed);
    expect(api.calls).toEqual([]);
  });
});

describe('useMemoryAll: live mode', () => {
  it('reads the product list, then every product\'s memory; ids are product-scoped; the product list keeps products with no entries', async () => {
    api = installFetchMock(allMemory());
    const { result } = renderHook(() => useMemoryAll(), { wrapper: hookWrapper('live').wrapper });
    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.data).toHaveLength(3);
    expect(result.current.data!.every((e) => e.productId === 'product-c' && e.id.startsWith('product-c::sub-'))).toBe(true);
    expect(result.current.products.map((p) => p.id)).toEqual(['product-c', 'product-a', 'product-b', 'product-d', 'product-e']);
    expect(result.current.products[0]).toEqual({ id: 'product-c', name: 'Product C' });
    expect(result.current.failedProducts).toEqual([]);
    expect(api.calls.filter((c) => c.path.endsWith('/memory'))).toHaveLength(5);
    expect(MEMORY_READ_CONCURRENCY).toBe(4);
  });

  it('one failing product does not blank the screen: it is in failedProducts, the others stay', async () => {
    api = installFetchMock([mem('product-a', { error: 'Internal error' }, 500), ...allMemory()]);
    const { result } = renderHook(() => useMemoryAll(), { wrapper: hookWrapper('live').wrapper });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.data).toHaveLength(3);
    expect(result.current.failedProducts).toHaveLength(1);
    expect(result.current.failedProducts[0]).toMatchObject({ productId: 'product-a', productName: 'Product A', error: { kind: 'server', status: 500 } });
  });

  it('a product deleted meanwhile (404) is isolated the same way', async () => {
    api = installFetchMock([mem('product-d', { error: 'Product not found' }, 404), ...allMemory()]);
    const { result } = renderHook(() => useMemoryAll(), { wrapper: hookWrapper('live').wrapper });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.failedProducts.map((f) => [f.productId, f.error.kind])).toEqual([['product-d', 'notFound']]);
  });

  it('when EVERY product fails the whole read is an error (with retry), when the product list fails too', async () => {
    api = installFetchMock([
      { url: /^\/api\/products\/[^/]+\/memory$/, status: 500, body: { error: 'x' } },
      PRODUCTS,
      ME,
    ]);
    const { result } = renderHook(() => useMemoryAll(), { wrapper: hookWrapper('live').wrapper });
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.error).toMatchObject({ kind: 'server' });
    api.restore();
    api = installFetchMock([{ url: '/api/products', status: 403, body: { error: 'Forbidden' } }, ME]);
    const second = renderHook(() => useMemoryAll(), { wrapper: hookWrapper('live').wrapper });
    await waitFor(() => expect(second.result.current.status).toBe('error'));
    expect(second.result.current.error).toMatchObject({ kind: 'forbidden' });
  });

  it('seeds each product\'s own memory cache (the product memory page opens warm)', async () => {
    api = installFetchMock(allMemory());
    const { wrapper, client } = hookWrapper('live');
    const { result } = renderHook(() => useMemoryAll(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(client.getQueryData(['memory', 'product-c'])).toEqual(memory());
  });

  it('removal: one DELETE per entry (with the rule key), then ONLY the touched product is re-read; removed = what really went', async () => {
    const entries: MemoryResponse = { version: 1, entries: { 'sub-1::one': entry('sub-1', 'one', 'excepted', 'configurationfindings|r1'), 'sub-1::two': entry('sub-1', 'two', 'excepted', 'configurationfindings|r1'), 'sub-1::three': entry('sub-1', 'three') } };
    const after: MemoryResponse = { version: 1, entries: { 'sub-1::three': entry('sub-1', 'three') } };
    api = installFetchMock([
      { method: 'DELETE', url: '/api/products/product-a/memory/entry', body: { ok: true } },
      mem('product-a', after, 200, { times: 99 }),
      { url: '/api/products', body: fixtureBody('products.list') },
      mem('product-c', memory()),
      ME,
    ]);
    // first read of product-a returns the 3 entries, later reads the state after the delete (the server swept the sibling "two")
    api.prepend(mem('product-a', entries, 200, { times: 1 }));
    for (const id of ['product-b', 'product-d', 'product-e']) api.prepend(mem(id, EMPTY));
    const { result } = renderHook(() => useMemoryAll(), { wrapper: hookWrapper('live').wrapper });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.data).toHaveLength(6);
    const one = result.current.data!.find((e) => e.title === 'one')!;
    const two = result.current.data!.find((e) => e.title === 'two')!;
    const outcome = await act(() => result.current.actions.remove([one, two], { gapMs: 0 }));
    // "two" was swept with "one" (same product + subscription + rule key + source): it is NOT requested again
    expect(api.callsTo('DELETE', '/api/products/product-a/memory/entry')).toHaveLength(1);
    expect(api.callsTo('DELETE', '/api/products/product-a/memory/entry')[0]!.body).toEqual({ subscription: 'sub-1', title: 'one', rule_key: 'configurationfindings|r1' });
    expect(outcome).toMatchObject({ removed: 2, error: null, remaining: [], failed: [] });
    expect(api.callsTo('GET', '/api/products/product-a/memory')).toHaveLength(2); // initial + the refresh of the touched product
    expect(api.callsTo('GET', '/api/products/product-c/memory')).toHaveLength(1); // untouched products are not re-read
    await waitFor(() => expect(result.current.data!.filter((e) => e.productId === 'product-a').map((e) => e.title)).toEqual(['three']));
  });

  it('removal through a 429: stops, reports the error and what is left; what already went stays gone', async () => {
    const entries: MemoryResponse = { version: 1, entries: { 'sub-1::a': entry('sub-1', 'a'), 'sub-1::b': entry('sub-1', 'b'), 'sub-1::c': entry('sub-1', 'c'), 'sub-1::d': entry('sub-1', 'd') } };
    const afterOne: MemoryResponse = { version: 1, entries: { 'sub-1::b': entry('sub-1', 'b'), 'sub-1::c': entry('sub-1', 'c'), 'sub-1::d': entry('sub-1', 'd') } };
    api = installFetchMock([
      { method: 'DELETE', url: '/api/products/product-a/memory/entry', body: { ok: true }, times: 1 },
      { method: 'DELETE', url: '/api/products/product-a/memory/entry', status: 429, body: { error: 'Rate limit exceeded' } },
      mem('product-a', entries, 200, { times: 1 }),
      mem('product-a', afterOne),
      PRODUCTS,
      mem('product-c', memory()),
      mem('product-b', EMPTY),
      mem('product-d', EMPTY),
      mem('product-e', EMPTY),
      ME,
    ]);
    const { result } = renderHook(() => useMemoryAll(), { wrapper: hookWrapper('live').wrapper });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const picked = ['a', 'b', 'c'].map((t) => result.current.data!.find((e) => e.productId === 'product-a' && e.title === t)!);
    const outcome = await act(() => result.current.actions.remove(picked, { gapMs: 0 }));
    expect(outcome.error).toMatchObject({ kind: 'rateLimit', status: 429 });
    expect(outcome.removed).toBe(1);
    expect(outcome.remaining.map((e) => e.title)).toEqual(['c']);
    expect(outcome.failed.map((f) => f.entry.title)).toEqual(['b']);
    expect(api.callsTo('DELETE', '/api/products/product-a/memory/entry')).toHaveLength(2); // never a third request
    await waitFor(() => expect(result.current.data!.filter((e) => e.productId === 'product-a').map((e) => e.title)).toEqual(['b', 'c', 'd']));
  });

  it('a 403 on removal (a viewer) reaches the caller in `error`', async () => {
    api = installFetchMock([{ method: 'DELETE', url: /\/memory\/entry$/, status: 403, body: { error: 'Forbidden' } }, ...allMemory()]);
    const { result } = renderHook(() => useMemoryAll(), { wrapper: hookWrapper('live').wrapper });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const outcome = await act(() => result.current.actions.remove([result.current.data![0]!], { gapMs: 0 }));
    expect(outcome.error).toMatchObject({ kind: 'forbidden' });
    expect(outcome.removed).toBe(0);
  });
});

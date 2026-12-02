import { QueryClientProvider } from '@tanstack/react-query';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DataModeProvider, useDataMode, type DataMode } from '../api/dataMode';
import { ApiError } from '../api/errors';
import { createQueryClient } from '../api/queryClient';
import { StateGate } from '../screens/_lib';
import { useProductsStore } from '../screens/products/_parts/store';
import { installFetchMock, type FetchMock } from '../test/fetchMock';
import { fixtureBody, liveRoutes } from '../test/fixtures';
import { initPrefs, usePrefs } from '../lib/prefs';
import { usePipeline, useProducts } from './index';

let api: FetchMock;
beforeEach(() => act(() => useProductsStore.getState().reset()));
afterEach(() => api?.restore());

function wrapper(mode?: DataMode, url = '/') {
  const client = createQueryClient();
  client.setDefaultOptions({ queries: { retry: false, staleTime: 0 } });
  return ({ children }: { children: ReactNode }) => {
    const inner = <MemoryRouter initialEntries={[url]}>{children}</MemoryRouter>;
    return <QueryClientProvider client={client}>{mode ? <DataModeProvider mode={mode}>{inner}</DataModeProvider> : inner}</QueryClientProvider>;
  };
}

describe('data mode', () => {
  it('defaults to mock without a provider (every existing isolated test keeps working)', () => {
    expect(renderHook(() => useDataMode()).result.current).toBe('mock');
  });

  it('a provider switches the subtree', () => {
    expect(renderHook(() => useDataMode(), { wrapper: ({ children }) => <DataModeProvider mode="live">{children}</DataModeProvider> }).result.current).toBe('live');
  });
});

describe('useProducts: ONE interface, two implementations', () => {
  it('mock: ready at once from the products store, never touches the network, writes go to the store', async () => {
    api = installFetchMock([]);
    const { result } = renderHook(() => useProducts(), { wrapper: wrapper('mock') });
    expect(result.current.status).toBe('ready');
    expect(result.current.data).toHaveLength(useProductsStore.getState().products.length);
    expect(result.current.data![0]).toMatchObject({ cloud: expect.any(String), trend: expect.any(Array) }); // the mock fills the optional extras
    const created = await act(() => result.current.actions.create({ name: 'brand-new', owner: '', ownerEmail: 'a@b.co', env: 'prod', scanFrequency: 'quarterly', subscriptionIds: ['s1'] }));
    expect(created).toEqual({ id: 'brand-new', name: 'brand-new' });
    expect(useProductsStore.getState().products.some((p) => p.id === 'brand-new')).toBe(true);
    await expect(result.current.actions.loadInput('brand-new')).resolves.toMatchObject({ ownerEmail: 'a@b.co' });
    expect(api.calls).toEqual([]);
  });

  it('live: loading -> ready from /api/products + /api/pipeline; the mock store is not read', async () => {
    api = installFetchMock(liveRoutes());
    const before = useProductsStore.getState().products.length;
    const { result } = renderHook(() => useProducts(), { wrapper: wrapper('live') });
    expect(result.current.status).toBe('loading');
    expect(result.current.data).toBeUndefined();
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.data!.map((p) => p.id)).toEqual(['product-a', 'product-b', 'product-c', 'product-d', 'product-e']);
    expect(result.current.data![0]).not.toHaveProperty('cloud');
    expect(useProductsStore.getState().products).toHaveLength(before);
    expect(api.callsTo('GET', '/api/products')).toHaveLength(1);
  });

  it('live: a failing request is status error with the typed ApiError, and refetch recovers', async () => {
    api = installFetchMock([{ url: '/api/products', status: 500, body: { error: 'boom' }, times: 1 }, ...liveRoutes()]);
    const { result } = renderHook(() => useProducts(), { wrapper: wrapper('live') });
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.error).toBeInstanceOf(ApiError);
    expect(result.current.error).toMatchObject({ kind: 'server' });
    expect(result.current.data).toBeUndefined();
    act(() => result.current.refetch());
    await waitFor(() => expect(result.current.status).toBe('ready'));
  });

  it('live: create / update / remove hit the right endpoints and invalidate the lists', async () => {
    api = installFetchMock([
      { method: 'POST', url: '/api/products', status: 201, body: { ...fixtureBody<object>('products.detail'), id: 'n1', name: 'N1' } },
      { method: 'PUT', url: '/api/products/product-b', body: fixtureBody('products.detail') },
      { method: 'DELETE', url: '/api/products/product-b', body: { deleted: true, id: 'product-b' } },
      ...liveRoutes(),
    ]);
    const { result } = renderHook(() => useProducts(), { wrapper: wrapper('live') });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const input = { name: ' N1 ', owner: ' ', ownerEmail: ' a@b.co ', env: ' dev ', scanFrequency: 'annual' as const, subscriptionIds: ['s1'] };
    await expect(result.current.actions.create(input)).resolves.toEqual({ id: 'n1', name: 'N1' });
    expect(api.callsTo('POST', '/api/products')[0]!.body).toEqual({ name: 'N1', owner: '', ownerEmail: 'a@b.co', env: 'dev', subscriptionIds: ['s1'], scanFrequency: 'annual' });
    await result.current.actions.update('product-b', input);
    expect(api.callsTo('PUT', '/api/products/product-b')).toHaveLength(1);
    await result.current.actions.remove('product-b');
    expect(api.callsTo('DELETE', '/api/products/product-b')).toHaveLength(1);
    // each write invalidated both list queries
    await waitFor(() => expect(api.callsTo('GET', '/api/products').length).toBeGreaterThanOrEqual(4));
    expect(api.callsTo('GET', '/api/pipeline').length).toBeGreaterThanOrEqual(4);
  });

  it('live: a rejected write carries the typed error (the screen maps it to i18n)', async () => {
    api = installFetchMock([{ method: 'POST', url: '/api/products', status: 400, body: { error: 'name: must be a string of max 100 characters' } }, ...liveRoutes()]);
    const { result } = renderHook(() => useProducts(), { wrapper: wrapper('live') });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await expect(result.current.actions.create({ name: 'x', owner: '', ownerEmail: 'a@b.co', env: 'e', scanFrequency: 'monthly', subscriptionIds: ['s'] })).rejects.toMatchObject({ kind: 'validation', field: 'name' });
  });

  it('live: loadInput fetches the detail (the e-mail is not in the list)', async () => {
    api = installFetchMock(liveRoutes());
    const { result } = renderHook(() => useProducts(), { wrapper: wrapper('live') });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await expect(result.current.actions.loadInput('product-b')).resolves.toEqual({ name: 'Product B', owner: 'Owner B', ownerEmail: 'owner@example.com', env: 'AWS', scanFrequency: 'quarterly', subscriptionIds: ['sub-003'] });
  });
});

describe('usePipeline', () => {
  it('mock: derived from the store; live: GET /api/pipeline', async () => {
    api = installFetchMock(liveRoutes());
    const mock = renderHook(() => usePipeline(), { wrapper: wrapper('mock') });
    expect(mock.result.current.status).toBe('ready');
    expect(mock.result.current.data!.length).toBe(useProductsStore.getState().products.length);
    expect(api.calls).toEqual([]);

    const live = renderHook(() => usePipeline(), { wrapper: wrapper('live') });
    await waitFor(() => expect(live.result.current.status).toBe('ready'));
    expect(live.result.current.data!.map((r) => r.status)).toEqual(['overdue', 'overdue', 'ok', 'noScans', 'noScans']);
  });
});

describe('StateGate with a data status', () => {
  beforeEach(() => {
    act(() => usePrefs.setState({ lang: 'en' }));
    initPrefs();
    api = installFetchMock(liveRoutes());
  });

  const view = (ui: ReactNode, url = '/') => render(<MemoryRouter initialEntries={[url]}>{ui}</MemoryRouter>);

  it('loading -> skeleton, error -> banner with the message of the error KIND, ready -> children', () => {
    const { rerender } = view(<StateGate status="loading">content</StateGate>);
    expect(screen.getByTestId('state-loading')).toBeInTheDocument();
    rerender(
      <MemoryRouter>
        <StateGate status="error" error={new ApiError({ status: 429, kind: 'rateLimit', message: 'server text' })}>content</StateGate>
      </MemoryRouter>,
    );
    expect(screen.getByTestId('state-error')).toHaveTextContent('Too many actions');
    expect(screen.getByTestId('state-error')).not.toHaveTextContent('server text');
    rerender(
      <MemoryRouter>
        <StateGate status="ready">content</StateGate>
      </MemoryRouter>,
    );
    expect(screen.getByText('content')).toBeInTheDocument();
  });

  it('a ?state= preview still wins in mock mode (the review states keep working)', () => {
    view(<StateGate status="ready">content</StateGate>, '/?state=loading');
    expect(screen.getByTestId('state-loading')).toBeInTheDocument();
  });

  it('...and is ignored in live mode', () => {
    view(
      <DataModeProvider mode="live">
        <StateGate status="ready">content</StateGate>
      </DataModeProvider>,
      '/?state=loading',
    );
    expect(screen.getByText('content')).toBeInTheDocument();
    expect(screen.queryByTestId('state-loading')).toBeNull();
  });
});


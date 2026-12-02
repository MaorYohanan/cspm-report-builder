import { QueryClientProvider, focusManager } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFetchMock, type FetchMock } from '../test/fetchMock';
import { fixture, fixtureBody, meAs } from '../test/fixtures';
import { configureApiClient, resetApiClientState } from './client';
import { DataModeProvider, useShellMode, type DataMode } from './dataMode';
import { createQueryClient } from './queryClient';
import { mockRoleFromSearch, roleAtLeast, useCan, useForbiddenRefetch, useSession } from './session';

let api: FetchMock;
const navigateToLogin = vi.fn();
let restore: () => void;

beforeEach(() => {
  resetApiClientState();
  navigateToLogin.mockClear();
  restore = configureApiClient({ navigateToLogin });
});
afterEach(() => {
  restore();
  api?.restore();
});

function wrap(mode: DataMode, url = '/') {
  const client = createQueryClient();
  client.setDefaultOptions({ queries: { retry: false, staleTime: 0 } });
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <DataModeProvider mode={mode}>{children}</DataModeProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return { Wrapper, client };
}

describe('role arithmetic', () => {
  it('follows the backend hierarchy viewer < editor < admin; null never passes', () => {
    expect(roleAtLeast('admin', 'editor')).toBe(true);
    expect(roleAtLeast('editor', 'editor')).toBe(true);
    expect(roleAtLeast('viewer', 'editor')).toBe(false);
    expect(roleAtLeast('editor', 'admin')).toBe(false);
    expect(roleAtLeast(null, 'viewer')).toBe(false);
  });

  it('mock role: ?role=, readonly implies viewer, default admin', () => {
    expect(mockRoleFromSearch(new URLSearchParams('role=editor'))).toBe('editor');
    expect(mockRoleFromSearch(new URLSearchParams('state=readonly'))).toBe('viewer');
    expect(mockRoleFromSearch(new URLSearchParams('role=viewer&state=default'))).toBe('viewer');
    expect(mockRoleFromSearch(new URLSearchParams('role=root'))).toBe('admin');
    expect(mockRoleFromSearch(new URLSearchParams(''))).toBe('admin');
  });
});

describe('useSession / useCan in MOCK mode (the reviewer ?role= keeps working through the same hook)', () => {
  it('reads ?role= and never touches the network', () => {
    api = installFetchMock([]);
    const { Wrapper } = wrap('mock', '/x?role=viewer');
    const { result } = renderHook(() => ({ s: useSession(), canEdit: useCan('editor'), canView: useCan('viewer') }), { wrapper: Wrapper });
    expect(result.current.s).toMatchObject({ status: 'signedIn', role: 'viewer' });
    expect(result.current.canEdit).toBe(false);
    expect(result.current.canView).toBe(true);
    expect(api.calls).toEqual([]);
  });

  it('works without any provider at all (a screen rendered in isolation)', () => {
    const { result } = renderHook(() => useCan('admin'), { wrapper: ({ children }) => <MemoryRouter initialEntries={['/?role=admin']}>{children}</MemoryRouter> });
    expect(result.current).toBe(true);
  });
});

describe('useSession / useCan in LIVE mode', () => {
  it('?role= is IGNORED: the session decides', async () => {
    api = installFetchMock([meAs('viewer')]);
    const { Wrapper } = wrap('live', '/products?role=admin');
    const { result } = renderHook(() => ({ s: useSession(), admin: useCan('admin') }), { wrapper: Wrapper });
    expect(result.current.s.status).toBe('loading');
    expect(result.current.admin).toBe(false); // closed while loading
    await waitFor(() => expect(result.current.s.status).toBe('signedIn'));
    expect(result.current.s).toMatchObject({ email: 'viewer@example.com', role: 'viewer', oauthEnabled: true });
    expect(result.current.admin).toBe(false);
  });

  it('OAuth off (recorded /api/me): open mode, everything allowed, sign out not applicable', async () => {
    api = installFetchMock([{ url: '/api/me', body: fixtureBody('me.oauth-off') }]);
    const { Wrapper } = wrap('live');
    const { result } = renderHook(() => ({ s: useSession(), admin: useCan('admin') }), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.s.status).toBe('open'));
    expect(result.current.s).toMatchObject({ oauthEnabled: false, email: null, role: 'admin' });
    expect(result.current.admin).toBe(true);
  });

  it('recorded editor session', async () => {
    api = installFetchMock([{ url: '/api/me', body: fixtureBody('me.oauth-editor') }]);
    const { Wrapper } = wrap('live');
    const { result } = renderHook(() => ({ s: useSession(), editor: useCan('editor'), admin: useCan('admin') }), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.s.status).toBe('signedIn'));
    expect(result.current.editor).toBe(true);
    expect(result.current.admin).toBe(false);
  });

  it('401 from /api/me: anonymous and ONE full-page navigation to the login route', async () => {
    const f = fixture('me.oauth-anonymous');
    api = installFetchMock([{ url: '/api/me', status: f.status, body: f.body }]);
    const { Wrapper } = wrap('live');
    const { result } = renderHook(() => useSession(), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.status).toBe('anonymous'));
    await waitFor(() => expect(navigateToLogin).toHaveBeenCalledTimes(1));
    expect(result.current.role).toBeNull();
  });

  it('a network failure is an error session, roles stay closed', async () => {
    api = installFetchMock([{ url: '/api/me', networkError: true }]);
    const { Wrapper } = wrap('live');
    const { result } = renderHook(() => ({ s: useSession(), can: useCan('viewer') }), { wrapper: Wrapper });
    await waitFor(() => expect(result.current.s.status).toBe('error'));
    expect(result.current.can).toBe(false);
  });

  it('refetches /api/me when the window regains focus (a demoted editor loses the write controls without a reload)', async () => {
    let role: 'editor' | 'viewer' = 'editor';
    api = installFetchMock([{ url: '/api/me', body: () => ({ oauth_enabled: true, authenticated: true, email: 'e@x.co', role }) }]);
    const { Wrapper } = wrap('live');
    const { result } = renderHook(() => useCan('editor'), { wrapper: Wrapper });
    await waitFor(() => expect(result.current).toBe(true));
    role = 'viewer';
    act(() => {
      // react-query's focusManager is what window-focus refetching listens to (visibilitychange in a browser).
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    await waitFor(() => expect(result.current).toBe(false));
    expect(api.callsTo('GET', '/api/me').length).toBeGreaterThanOrEqual(2);
  });

  it('a 403 from any request refetches the session (useForbiddenRefetch)', async () => {
    let role: 'editor' | 'viewer' = 'editor';
    api = installFetchMock([{ url: '/api/me', body: () => ({ oauth_enabled: true, authenticated: true, email: 'e@x.co', role }) }, { method: 'DELETE', url: '/api/products/p', status: 403, body: { error: 'Forbidden' } }]);
    restore();
    const { Wrapper } = wrap('live');
    const { result } = renderHook(() => { useForbiddenRefetch(); return useCan('editor'); }, { wrapper: Wrapper });
    await waitFor(() => expect(result.current).toBe(true));
    role = 'viewer';
    const { apiFetch } = await import('./client');
    await expect(apiFetch('/api/products/p', { method: 'DELETE' })).rejects.toMatchObject({ kind: 'forbidden' });
    await waitFor(() => expect(result.current).toBe(false));
    restore = configureApiClient({ navigateToLogin });
  });
});

describe('shell mode', () => {
  it('live pages, and demo pages marked ?shell=live, navigate in the live shell; plain mock pages do not', () => {
    const mode = (m: DataMode, url: string) => renderHook(() => useShellMode(), { wrapper: wrap(m, url).Wrapper }).result.current;
    expect(mode('live', '/products')).toBe('live');
    expect(mode('mock', '/mock/admin/users?shell=live')).toBe('live');
    expect(mode('mock', '/mock/admin/users')).toBe('mock');
    expect(mode('mock', '/mock/admin/users?shell=other')).toBe('mock');
  });
});

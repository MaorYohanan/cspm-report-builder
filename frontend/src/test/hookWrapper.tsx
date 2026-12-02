import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { DataModeProvider, type DataMode } from '../api/dataMode';
import { createQueryClient } from '../api/queryClient';

/**
 * Wrapper for `renderHook` of the `src/data/*` hooks: a fresh query client (no retries, always stale), a router (the mock implementations read
 * `?state=` through `useScreenState`) and the data mode. `client` is returned so a test can read the cache.
 */
export function hookWrapper(mode: DataMode, url = '/'): { wrapper: (props: { children: ReactNode }) => ReactNode; client: QueryClient } {
  const client = createQueryClient();
  client.setDefaultOptions({ queries: { retry: false, staleTime: 0 }, mutations: { retry: false } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <DataModeProvider mode={mode}>
        <MemoryRouter initialEntries={[url]}>{children}</MemoryRouter>
      </DataModeProvider>
    </QueryClientProvider>
  );
  return { wrapper, client };
}

/** Awaits a promise expected to reject and returns the rejection (so a test can assert on the ApiError). */
export async function rejection(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (e) {
    return e;
  }
  throw new Error('expected the promise to reject');
}

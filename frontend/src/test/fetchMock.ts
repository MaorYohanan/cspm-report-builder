import { vi } from 'vitest';

/**
 * A tiny `fetch` mock for the live data layer (no MSW, no dependency). Install it per test:
 *
 *   const api = installFetchMock([{ url: '/api/products', body: [...] }, { method: 'POST', url: '/api/products', status: 201, body: {...} }]);
 *   ...
 *   expect(api.calls).toContainEqual(expect.objectContaining({ method: 'POST', path: '/api/products' }));
 *
 * Routes match by method (default GET) and by path (string = exact path without query, RegExp = tested against path + query).
 * The FIRST matching route wins, so put specific routes before generic ones. An unmatched request answers 599 and is listed in
 * `api.unmatched`, so a forgotten route fails loudly instead of hanging. `body` may be a function of the parsed request.
 * Remember `api.restore()` (or `vi.unstubAllGlobals()` in an afterEach).
 */
export interface MockRoute {
  method?: string;
  url: string | RegExp;
  status?: number;
  /** JSON-serialised unless it is a string (sent as is: plain-text / HTML error pages) or binary (a Blob / ArrayBuffer / Uint8Array: a file download). */
  body?: unknown | ((req: RecordedCall) => unknown);
  /** Response headers (e.g. `Content-Disposition`, `Content-Type`); win over the defaults. */
  headers?: Record<string, string>;
  /** Throw a TypeError like a failed network request. */
  networkError?: boolean;
  /** Answer only the first N times, then fall through to the next matching route. */
  times?: number;
  /** Delay the answer (ms). */
  delayMs?: number;
}

export interface RecordedCall {
  method: string;
  /** Path without the query string. */
  path: string;
  /** Path + query string. */
  url: string;
  query: URLSearchParams;
  /** The parsed JSON, the raw text, or (a multipart upload) `{<field>: File | string}` from the FormData. */
  body: unknown;
}

export interface FetchMock {
  calls: RecordedCall[];
  unmatched: RecordedCall[];
  /** Calls of one endpoint. */
  callsTo: (method: string, path: string) => RecordedCall[];
  /** Adds a route in front of the existing ones. */
  prepend: (route: MockRoute) => void;
  restore: () => void;
}

export function installFetchMock(initial: readonly MockRoute[] = []): FetchMock {
  const routes: Array<MockRoute & { used: number }> = initial.map((r) => ({ ...r, used: 0 }));
  const calls: RecordedCall[] = [];
  const unmatched: RecordedCall[] = [];

  const handler = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const raw = typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url;
    const u = new URL(raw, 'http://localhost');
    let body: unknown = null;
    if (typeof init?.body === 'string') {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = init.body;
      }
    } else if (init?.body instanceof FormData) {
      body = Object.fromEntries(init.body.entries());
    }
    const call: RecordedCall = { method: (init?.method ?? 'GET').toUpperCase(), path: u.pathname, url: u.pathname + u.search, query: u.searchParams, body };
    calls.push(call);

    const route = routes.find((r) => {
      if ((r.method ?? 'GET').toUpperCase() !== call.method) return false;
      if (r.times !== undefined && r.used >= r.times) return false;
      return typeof r.url === 'string' ? r.url === call.path : r.url.test(call.url);
    });
    if (!route) {
      unmatched.push(call);
      return new Response(JSON.stringify({ error: `no mock for ${call.method} ${call.url}` }), { status: 599, headers: { 'Content-Type': 'application/json' } });
    }
    route.used += 1;
    if (route.delayMs) await new Promise((r) => setTimeout(r, route.delayMs));
    if (route.networkError) throw new TypeError('Failed to fetch');
    const payload = typeof route.body === 'function' ? (route.body as (req: RecordedCall) => unknown)(call) : route.body;
    const binary = payload instanceof Blob || payload instanceof ArrayBuffer || payload instanceof Uint8Array;
    const text = typeof payload === 'string' ? payload : payload === undefined ? '' : JSON.stringify(payload);
    const isJson = typeof payload !== 'string' && payload !== undefined && !binary;
    const defaults = binary ? { 'Content-Type': 'application/octet-stream' } : isJson ? { 'Content-Type': 'application/json' } : { 'Content-Type': 'text/html' };
    // A jsdom Blob is not an undici Blob: Node 22's Response rejects it (a "network error"), Node 24's accepts it. Hand over plain bytes.
    const responseBody: BodyInit = payload instanceof Blob ? await payload.arrayBuffer() : binary ? (payload as BodyInit) : text;
    return new Response(responseBody, { status: route.status ?? 200, headers: { ...defaults, ...route.headers } });
  };

  vi.stubGlobal('fetch', vi.fn(handler));
  return {
    calls,
    unmatched,
    callsTo: (method, path) => calls.filter((c) => c.method === method.toUpperCase() && c.path === path),
    prepend: (route) => void routes.unshift({ ...route, used: 0 }),
    restore: () => vi.unstubAllGlobals(),
  };
}

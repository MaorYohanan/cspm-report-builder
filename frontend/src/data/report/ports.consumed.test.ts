import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient, resetApiClientState } from '../../api/client';
import { mockMemoryPort, mockMemoryRemovals } from '../../mocks/reportPorts';
import { installFetchMock, type FetchMock } from '../../test/fetchMock';
import { fixture } from '../../test/fixtures';
import { liveMemoryPort } from './ports';

/*
 * `MemoryPort.remove` with the `consumed` marker (Phase 6: the Wiz import deletes a temporary exception entry it used up): the live port sends
 * `DELETE /api/products/<id>/memory/entry?reason=consumed`, exactly as the recorded fixture; the mock records the call.
 */
let api: FetchMock;
beforeEach(() => {
  resetApiClientState();
  mockMemoryRemovals.length = 0;
  return configureApiClient({ navigateToLogin: vi.fn(), onForbidden: vi.fn() });
});
afterEach(() => api?.restore());

describe('MemoryPort.remove marker `consumed`', () => {
  it('live: DELETE .../memory/entry?reason=consumed with {subscription, title} (the recorded request), no clear_siblings', async () => {
    const f = fixture('memory.delete.consumed-temp') as ReturnType<typeof fixture> & { request: { subscription: string; title: string } };
    const [path, query] = f.url.split('?');
    api = installFetchMock([{ method: 'DELETE', url: path!, status: f.status, body: f.body }]);
    await liveMemoryPort.remove('product-o', { subscription: f.request.subscription, title: f.request.title, marker: 'consumed' });
    const [call] = api.callsTo('DELETE', path!);
    expect(call?.query.toString()).toBe(query);
    expect(call?.body).toEqual(f.request);
  });

  it('live: a rule key travels in the body; `stale_dropped` still works; no marker = no query', async () => {
    api = installFetchMock([{ method: 'DELETE', url: '/api/products/product-a/memory/entry', body: { ok: true } }]);
    await liveMemoryPort.remove('product-a', { subscription: 'sub-001', title: 'Example finding 001', ruleKey: 'configurationfindings|rule-001', marker: 'stale_dropped' });
    await liveMemoryPort.remove('product-a', { subscription: 'sub-001', title: 'Example finding 001' });
    const calls = api.callsTo('DELETE', '/api/products/product-a/memory/entry');
    expect(calls.map((c) => c.query.toString())).toEqual(['reason=stale_dropped', '']);
    expect(calls[0]?.body).toEqual({ subscription: 'sub-001', title: 'Example finding 001', rule_key: 'configurationfindings|rule-001' });
  });

  it('mock: records every removal with its marker and touches no network', async () => {
    api = installFetchMock([]);
    await mockMemoryPort.remove('product-a', { subscription: 'sub-001', title: 'Example finding 001', marker: 'consumed' });
    expect(mockMemoryRemovals).toEqual([{ productId: 'product-a', input: { subscription: 'sub-001', title: 'Example finding 001', marker: 'consumed' } }]);
    expect(api.calls).toEqual([]);
  });
});

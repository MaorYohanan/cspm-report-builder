import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError, kindOfStatus } from '../../api/errors';
import { STORAGE_KEYS } from '../../lib/report/legacy';
import type { MemoryEffect, MemoryWriteEffect } from '../../lib/report/memorySync';
import type { StorageLike } from '../../lib/report/persistence';
import { installFetchMock } from '../../test/fetchMock';
import { asStaleEntry, dropStaleEntry, isMemoryCapError, queueEffects, replayPending, runEffects, runTemporary } from './memorySync';
import { liveMemoryPort, type MemoryPort } from './ports';
import { createReportDocStore, type ReportDocStore } from './store';

/**
 * The runner of the Product Memory side effects against a SCRIPTED port and a real report store (synthetic data only).
 * What is pinned: order and bodies of the calls, the persisted queue after a 429 mid-batch (and its replay), the temporary
 * transaction (snapshot, rollback, nothing half-written), the 2000-entry cap, stale drops, and parity of the rollback with the
 * legacy `memory-match.js` `snapshotMemoryEntries` / `rollbackMemoryWrites`.
 */

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}
const err = (status: number, body?: unknown) => new ApiError({ status, kind: kindOfStatus(status), message: `HTTP ${status}`, ...(body === undefined ? {} : { body }) });

type Call = { op: 'write' | 'remove' | 'list'; productId: string; input?: unknown };
interface Scripted extends MemoryPort {
  calls: Call[];
  /** Fail the Nth (1-based) write/remove call with this error. */
  failAt: Map<number, ApiError | TypeError>;
  entries: Array<{ subscription: string; title: string; source: string; reason: string; ruleKey: string | null }>;
  listError?: ApiError;
}
function scripted(): Scripted {
  let n = 0;
  const p: Scripted = {
    calls: [],
    failAt: new Map(),
    entries: [],
    write: (productId, input) => {
      p.calls.push({ op: 'write', productId, input });
      n += 1;
      const e = p.failAt.get(n);
      return e ? Promise.reject(e) : Promise.resolve();
    },
    remove: (productId, input) => {
      p.calls.push({ op: 'remove', productId, input });
      n += 1;
      const e = p.failAt.get(n);
      return e ? Promise.reject(e) : Promise.resolve();
    },
    list: (productId) => {
      p.calls.push({ op: 'list', productId });
      return p.listError ? Promise.reject(p.listError) : Promise.resolve(p.entries.map((e, i) => ({ key: `k${i}`, ...e })));
    },
  };
  return p;
}

const w = (sub: string, title: string, source: MemoryWriteEffect['source'] = 'excepted', extra: Partial<MemoryWriteEffect> = {}): MemoryWriteEffect => ({ op: 'write', subscription: sub, title, reason: 'r', source, ...extra });
const rm = (sub: string, title: string): MemoryEffect => ({ op: 'remove', subscription: sub, title });

const stores: ReportDocStore[] = [];
function makeStore(storage: StorageLike | null = memoryStorage()) {
  const store = createReportDocStore({ storage, target: null, today: () => '03/12/2026' });
  stores.push(store);
  store.getState().hydrate();
  return { store, storage };
}
const queue = (s: ReportDocStore) => s.getState().ctx.pendingMemory;

beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] }));
afterEach(() => {
  for (const s of stores.splice(0)) s.getState().dispose();
  vi.useRealTimers();
});

describe('runEffects (permanent kinds)', () => {
  it('writes in order, one request at a time, with the planner bodies', async () => {
    const { store } = makeStore();
    const port = scripted();
    const res = await runEffects(store, port, 'product-a', [w('s1', 'A', 'excepted', { ruleKey: 'x|1' }), w('s2', 'A'), rm('s3', 'B')]);
    expect(res).toEqual({ written: 3, queued: 0, failed: 0, capped: 0, stopped: null });
    expect(port.calls.map((c) => `${c.op}:${(c.input as { subscription: string }).subscription}`)).toEqual(['write:s1', 'write:s2', 'remove:s3']);
    expect(port.calls[0]).toMatchObject({ productId: 'product-a', input: { subscription: 's1', title: 'A', reason: 'r', source: 'excepted', ruleKey: 'x|1' } });
    expect(queue(store)).toEqual([]);
  });

  it('a 429 in the middle of a batch persists the rest in ctx.pendingMemory (survives a restart) and replays it idempotently', async () => {
    const storage = memoryStorage();
    const { store } = makeStore(storage);
    store.getState().setMeta({ client: 'Example Client' }); // some content so the autosave exists
    const port = scripted();
    port.failAt.set(3, err(429, { error: 'Rate limit exceeded' }));
    const effects = ['a', 'b', 'c', 'd', 'e'].map((t) => w('s1', t, 'deleted'));
    const res = await runEffects(store, port, 'product-a', effects);
    expect(res).toMatchObject({ written: 2, queued: 3, failed: 0, capped: 0 });
    expect(res.stopped?.kind).toBe('rateLimit');
    expect(port.calls).toHaveLength(3); // the run STOPPED at the 429: d and e were never attempted
    expect(queue(store).map((p) => p.title)).toEqual(['c', 'd', 'e']);
    expect(queue(store).every((p) => p.productId === 'product-a')).toBe(true);

    // persisted: another session of the same browser finds the queue
    expect(store.getState().flush()).toBe(true);
    const again = makeStore(storage);
    expect(queue(again.store).map((p) => p.title)).toEqual(['c', 'd', 'e']);

    // replay: oldest first, the queue empties, nothing is sent twice that already went through
    const port2 = scripted();
    const replay = await replayPending(again.store, port2);
    expect(replay).toMatchObject({ total: 3, written: 3, left: 0, failed: 0, stopped: null });
    expect(port2.calls.map((c) => (c.input as { title: string }).title)).toEqual(['c', 'd', 'e']);
    expect(queue(again.store)).toEqual([]);
  });

  it('a replay that hits the limit again keeps exactly what is left', async () => {
    const { store } = makeStore();
    queueEffects(store, 'p', ['a', 'b', 'c'].map((t) => w('s', t)));
    const port = scripted();
    port.failAt.set(2, err(429));
    const res = await replayPending(store, port);
    expect(res).toMatchObject({ total: 3, written: 1, left: 2 });
    expect(queue(store).map((p) => p.title)).toEqual(['b', 'c']);
  });

  it('403 and a network failure also queue (the user may regain access / connectivity); a 400 is refused for good and dropped while the run goes on', async () => {
    const { store } = makeStore();
    const forbidden = scripted();
    forbidden.failAt.set(1, err(403));
    expect((await runEffects(store, forbidden, 'p', [w('s', 'a'), w('s', 'b')])).stopped?.kind).toBe('forbidden');
    expect(queue(store).map((p) => p.title)).toEqual(['a', 'b']);

    const net = scripted();
    net.failAt.set(1, new ApiError({ status: 0, kind: 'network', message: 'Failed to fetch' }));
    await runEffects(store, net, 'p', [w('s', 'c')]);
    expect(queue(store).map((p) => p.title)).toEqual(['a', 'b', 'c']);

    const { store: s2 } = makeStore();
    const refused = scripted();
    refused.failAt.set(1, err(400));
    const res = await runEffects(s2, refused, 'p', [w('s', 'bad'), w('s', 'good')]);
    expect(res).toMatchObject({ written: 1, queued: 0, failed: 1, stopped: null });
    expect(queue(s2)).toEqual([]);
  });

  it('the 2000-entry cap (429 "Memory limit reached") is reported as capped and NEVER queued: waiting does not fix it', async () => {
    const { store } = makeStore();
    const port = scripted();
    const cap = err(429, { error: 'Memory limit reached' });
    expect(isMemoryCapError(cap)).toBe(true);
    expect(isMemoryCapError(err(429, { error: 'Rate limit exceeded' }))).toBe(false);
    port.failAt.set(2, cap);
    const res = await runEffects(store, port, 'p', [w('s', 'a'), w('s', 'b'), w('s', 'c')]);
    expect(res).toMatchObject({ written: 1, queued: 0, capped: 2 });
    expect(queue(store)).toEqual([]);
  });

  it('a fresh decision supersedes a stale queued entry of the same (subscription, title): the last decision is what the server sees', async () => {
    const { store } = makeStore();
    queueEffects(store, 'p', [w('S', 'Title', 'excepted')]);
    const port = scripted();
    await runEffects(store, port, 'p', [rm(' s', 'title ')]);
    expect(queue(store)).toEqual([]);
    queueEffects(store, 'p', [w('S', 'Title', 'excepted')]);
    queueEffects(store, 'p', [rm('s', 'title')]);
    expect(queue(store)).toEqual([{ op: 'remove', productId: 'p', subscription: 's', title: 'title' }]);
  });

  it('runs of one store are serialised: an Undo issued while the forward writes are in flight runs after them', async () => {
    const { store } = makeStore();
    const order: string[] = [];
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const slow: MemoryPort = {
      write: async (_p, i) => {
        order.push(`w:${i.title}`);
        await gate;
      },
      remove: (_p, i) => {
        order.push(`r:${i.title}`);
        return Promise.resolve();
      },
      list: () => Promise.resolve([]),
    };
    const forward = runEffects(store, slow, 'p', [w('s', 'x')]);
    const undo = runEffects(store, slow, 'p', [rm('s', 'x')]);
    await Promise.resolve();
    expect(order).toEqual(['w:x']);
    release();
    await Promise.all([forward, undo]);
    expect(order).toEqual(['w:x', 'r:x']);
  });
});

describe('runTemporary (a transaction)', () => {
  it('snapshots first (GET), then writes every entry; nothing queued', async () => {
    const { store } = makeStore();
    const port = scripted();
    const res = await runTemporary(store, port, 'product-a', [w('s1', 'T', 'temp_excepted'), w('s2', 'T', 'temp_excepted')]);
    expect(res).toEqual({ ok: true, written: 2 });
    expect(port.calls.map((c) => c.op)).toEqual(['list', 'write', 'write']);
    expect(queue(store)).toEqual([]);
  });

  it('a failed write rolls back: the earlier entry is DELETEd (nothing existed) or re-POSTed with its own source, reason and rule key (it existed); nothing is queued', async () => {
    const { store } = makeStore();
    const port = scripted();
    port.entries = [{ subscription: 's1', title: 't', source: 'excepted', reason: 'permanent', ruleKey: 'q|9' }];
    port.failAt.set(3, err(400)); // list is not counted: write s1 ok (1), write s2 ok (2), write s3 fails (3)
    const res = await runTemporary(store, port, 'p', [w('S1', 'T', 'temp_excepted'), w('s2', 'T', 'temp_excepted'), w('s3', 'T', 'temp_excepted')]);
    expect(res).toMatchObject({ ok: false, stage: 'write', rolledBack: 2, rollbackQueued: 0 });
    const after = port.calls.slice(4); // list + 3 writes, then the rollback
    expect(after.map((c) => c.op)).toEqual(['write', 'remove']);
    expect(after[0]?.input).toMatchObject({ subscription: 'S1', title: 'T', reason: 'permanent', source: 'excepted', ruleKey: 'q|9' });
    expect(after[1]?.input).toEqual({ subscription: 's2', title: 'T', ruleKey: undefined, clearSiblings: undefined, marker: undefined });
    expect(queue(store)).toEqual([]);
  });

  it('a server / network failure rolls back the failed request too (it may have been applied)', async () => {
    const { store } = makeStore();
    const port = scripted();
    port.failAt.set(1, err(500));
    const res = await runTemporary(store, port, 'p', [w('s1', 'T', 'temp_excepted')]);
    expect(res).toMatchObject({ ok: false, rolledBack: 1 });
    expect(port.calls.map((c) => c.op)).toEqual(['list', 'write', 'remove']);
  });

  it('when the memory cannot even be read nothing is written', async () => {
    const { store } = makeStore();
    const port = scripted();
    port.listError = err(500);
    const res = await runTemporary(store, port, 'p', [w('s1', 'T', 'temp_excepted')]);
    expect(res).toMatchObject({ ok: false, stage: 'snapshot' });
    expect(port.calls.map((c) => c.op)).toEqual(['list']);
  });

  it('a rollback that itself hits the limit is queued, so nothing stays half-written', async () => {
    const { store } = makeStore();
    const port = scripted();
    port.failAt.set(2, err(429)); // write s1 ok (1), write s2 -> 429 (2): the rollback of s1 hits the limiter too (3)
    port.failAt.set(3, err(429));
    const res = await runTemporary(store, port, 'p', [w('s1', 'T', 'temp_excepted'), w('s2', 'T', 'temp_excepted')]);
    expect(res).toMatchObject({ ok: false, rolledBack: 0, rollbackQueued: 1 });
    expect(queue(store)).toEqual([{ op: 'remove', productId: 'p', subscription: 's1', title: 'T' }]);
  });
});

describe('parity with the legacy rollback (memory-match.js snapshotMemoryEntries / rollbackMemoryWrites)', () => {
  // @ts-expect-error untyped legacy ESM, loaded for parity only
  const legacyP: Promise<unknown> = import('../../../../static/js/src/memory-match.js');
  interface Legacy {
    snapshotMemoryEntries: (productId: string, subs: string[], title: string) => Promise<Record<string, unknown>>;
    rollbackMemoryWrites: (productId: string, title: string, wrote: string[], snapshot: Record<string, unknown>) => Promise<unknown>;
  }

  afterEach(() => vi.unstubAllGlobals());

  it('issues the same HTTP calls for the same scenario (a 4xx on the second of three writes)', async () => {
    const legacy = (await legacyP) as Legacy;
    const memory = {
      version: 1,
      entries: { 'sub-a::example title': { exception: true, reason: 'permanent', source: 'excepted', subscription: 'sub-a', title: 'example title', rule_key: 'configurationfindings|r-0' } },
    };
    // legacy side: snapshot + the first write succeeded (`wrote = ['Sub-A']`), the second failed -> rollbackMemoryWrites(wrote = ['Sub-A'])
    const legacyApi = installFetchMock([
      { url: '/api/products/product-a/memory', body: memory },
      { method: 'POST', url: '/api/products/product-a/memory/entry', body: { ok: true } },
      { method: 'DELETE', url: '/api/products/product-a/memory/entry', body: { ok: true } },
    ]);
    const snap = await legacy.snapshotMemoryEntries('product-a', ['Sub-A', 'sub-b', 'sub-c'], 'Example Title');
    await legacy.rollbackMemoryWrites('product-a', 'Example Title', ['Sub-A'], snap);
    const legacyCalls = legacyApi.calls.map((c) => ({ method: c.method, path: c.path, body: c.body }));
    legacyApi.restore();

    // new side: the same scenario through the LIVE port
    const { store } = makeStore();
    const api = installFetchMock([
      { url: '/api/products/product-a/memory', body: memory },
      { method: 'POST', url: '/api/products/product-a/memory/entry', body: { ok: true }, times: 1 },
      { method: 'POST', url: '/api/products/product-a/memory/entry', status: 400, body: { error: 'bad' }, times: 1 },
      { method: 'POST', url: '/api/products/product-a/memory/entry', body: { ok: true } },
      { method: 'DELETE', url: '/api/products/product-a/memory/entry', body: { ok: true } },
    ]);
    const effects = ['Sub-A', 'sub-b', 'sub-c'].map((s) => w(s, 'Example Title', 'temp_excepted', { reason: '' }));
    const res = await runTemporary(store, liveMemoryPort, 'product-a', effects);
    expect(res).toMatchObject({ ok: false, stage: 'write', rolledBack: 1 });
    // legacy: GET, POST (restore Sub-A); mine: GET, POST Sub-A (the write), POST sub-b (the 400), POST Sub-A (restore)
    const mine = api.calls.map((c) => ({ method: c.method, path: c.path, body: c.body }));
    const legacyRollback = legacyCalls.slice(1);
    const myRollback = mine.slice(mine.length - legacyRollback.length);
    expect(myRollback).toEqual(legacyRollback);
    expect(myRollback[0]).toMatchObject({ method: 'POST', body: { subscription: 'Sub-A', title: 'Example Title', reason: 'permanent', source: 'excepted', rule_key: 'configurationfindings|r-0' } });
    api.restore();
  });

  it('a subscription with no pre-existing entry is rolled back with a DELETE of title + subscription only (no rule key, no siblings)', async () => {
    const legacy = (await legacyP) as Legacy;
    const empty = { version: 1, entries: {} };
    const legacyApi = installFetchMock([
      { url: '/api/products/product-a/memory', body: empty },
      { method: 'DELETE', url: '/api/products/product-a/memory/entry', body: { ok: true } },
    ]);
    const snap = await legacy.snapshotMemoryEntries('product-a', ['sub-b'], 'Example Title');
    await legacy.rollbackMemoryWrites('product-a', 'Example Title', ['sub-b'], snap);
    const legacyDelete = legacyApi.calls.find((c) => c.method === 'DELETE');
    legacyApi.restore();

    const { store } = makeStore();
    const api = installFetchMock([
      { url: '/api/products/product-a/memory', body: empty },
      { method: 'POST', url: '/api/products/product-a/memory/entry', body: { ok: true }, times: 1 },
      { method: 'POST', url: '/api/products/product-a/memory/entry', status: 400, body: { error: 'bad' } },
      { method: 'DELETE', url: '/api/products/product-a/memory/entry', body: { ok: true } },
    ]);
    await runTemporary(store, liveMemoryPort, 'product-a', [w('sub-b', 'Example Title', 'temp_excepted', { reason: '', ruleKey: 'a|b' }), w('sub-c', 'Example Title', 'temp_excepted', { reason: '' })]);
    const mineDelete = api.calls.find((c) => c.method === 'DELETE');
    expect(mineDelete?.body).toEqual(legacyDelete?.body);
    expect(mineDelete?.body).toEqual({ subscription: 'sub-b', title: 'Example Title' });
    api.restore();
  });
});

describe('stale-memory strip (dropStaleEntry)', () => {
  const stale = (over: Record<string, unknown> = {}) => ({ subscription: 'sub-a', title: 'Old finding', source: 'excepted', reason: 'r', ruleKey: 'configurationfindings|r-1', ...over });

  it('DELETEs every pair of the row with the stale_dropped marker and removes the row from ctx.unmatchedMemory', async () => {
    const { store } = makeStore();
    store.getState().setUnmatchedMemory([stale(), stale({ subscription: 'sub-z', title: 'Another' })], { productId: 'product-a' });
    const api = installFetchMock([{ method: 'DELETE', url: '/api/products/product-a/memory/entry', body: { ok: true } }]);
    const out = await dropStaleEntry(store, liveMemoryPort, 'product-a', asStaleEntry(stale()) as never);
    expect(out).toBeNull();
    expect(api.calls).toHaveLength(1);
    expect(api.calls[0]).toMatchObject({ method: 'DELETE', url: '/api/products/product-a/memory/entry?reason=stale_dropped', body: { subscription: 'sub-a', title: 'Old finding', rule_key: 'configurationfindings|r-1' } });
    expect(store.getState().ctx.unmatchedMemory?.entries).toEqual([stale({ subscription: 'sub-z', title: 'Another' })]);
    api.restore();
  });

  it('a collapsed row deletes each exact (subscription, title) pair; a partial failure shrinks the row to the pairs still there', async () => {
    const { store } = makeStore();
    const row = stale({ subscriptions: ['sub-a', 'sub-b'], entries: [{ subscription: 'sub-a', title: 'Old finding' }, { subscription: 'sub-b', title: 'Old finding renamed' }] });
    store.getState().setUnmatchedMemory([row], { productId: 'product-a' });
    const api = installFetchMock([
      { method: 'DELETE', url: '/api/products/product-a/memory/entry', body: { ok: true }, times: 1 },
      { method: 'DELETE', url: '/api/products/product-a/memory/entry', status: 500, body: { error: 'x' } },
    ]);
    const out = await dropStaleEntry(store, liveMemoryPort, 'product-a', asStaleEntry(row) as never);
    expect(out).toMatchObject({ failed: 1, total: 2 });
    expect(api.calls.map((c) => (c.body as { title: string }).title)).toEqual(['Old finding', 'Old finding renamed']);
    const left = store.getState().ctx.unmatchedMemory?.entries as Array<{ entries: unknown[] }>;
    expect(left).toHaveLength(1);
    expect(left[0]?.entries).toEqual([{ subscription: 'sub-b', title: 'Old finding renamed' }]);
    api.restore();
  });

  it('reads the list defensively', () => {
    expect(asStaleEntry(null)).toBeNull();
    expect(asStaleEntry({ title: '' })).toBeNull();
    expect(asStaleEntry({ title: 'T', subscription: 5, source: 'deleted' })).toMatchObject({ title: 'T', subscription: '', source: 'deleted' });
  });
});

describe('the persisted queue and the load paths', () => {
  it('survives loading another report and starting a new one (a user decision must not be lost with the report)', () => {
    const { store } = makeStore();
    queueEffects(store, 'p', [w('s', 'a')]);
    store.getState().loadSnapshot({ version: 1, meta: { client: 'Other' }, findings: [] }, 'version');
    expect(queue(store)).toHaveLength(1);
    store.getState().newReport();
    expect(queue(store)).toHaveLength(1);
  });

  it('is part of the sidecar: it is written next to the autosave and read back', () => {
    const storage = memoryStorage();
    const { store } = makeStore(storage);
    queueEffects(store, 'p', [w('s', 'a')]);
    store.getState().flush();
    const ctx = JSON.parse(storage.data.get(STORAGE_KEYS.ctx) ?? '{}') as { ctx?: { pendingMemory?: unknown[] } };
    expect(ctx.ctx?.pendingMemory).toHaveLength(1);
  });
});

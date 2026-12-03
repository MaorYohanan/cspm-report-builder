import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adaptWizBulkSingle, adaptWizFindById, adaptWizIgnore, adaptWizIssues, adaptWizStatus, adaptWizSubscriptions, wizBulkSingleRequest, wizFindByIdRequest, wizIgnoreRequest, wizIssuesRequest, wizScopeFields } from '../api/adapters';
import { configureApiClient, resetApiClientState } from '../api/client';
import { ApiError } from '../api/errors';
import { isWizRetryable, isWizRunStopper, wizIssue } from '../api/serverErrors';
import type { WizIssuesResponse } from '../api/types';
import { installFetchMock, type FetchMock, type MockRoute } from '../test/fetchMock';
import { fixture, fixtureBody } from '../test/fixtures';
import { hookWrapper } from '../test/hookWrapper';
import { CallBudget } from './aiEnrich';
import { mockWizSource } from '../mocks/wizSource';
import { createLiveWizSource, useWizActions, useWizStatus, useWizSubscriptions, wizErrorMessageKey } from './wiz';
import { MUTATE_MAX_PER_MINUTE, mutateBudget } from './throttle';

/*
 * The Wiz data layer against the HAND-BUILT fixtures (`wiz.*`; Wiz cannot be recorded): request builders, adapters, error classes, the live source with its mutate
 * budget, the hooks in both data modes. No network: `installFetchMock`.
 */
let api: FetchMock;
beforeEach(() => {
  resetApiClientState();
  mutateBudget.reset();
  return configureApiClient({ navigateToLogin: vi.fn(), onForbidden: vi.fn() });
});
afterEach(() => {
  api?.restore();
  mutateBudget.reset();
});

const reply = (name: string): MockRoute => {
  const f = fixture(name) as ReturnType<typeof fixture> & { httpMethod?: string };
  return { method: f.httpMethod ?? 'GET', url: f.url, status: f.status, body: f.body };
};
const A1 = { id: 'a001b001-0000-4000-8000-0000c0de0001', name: 'sub-001', externalId: 'ext-001' };

describe('request builders', () => {
  it('a blank subscription sends no scope; a pick sends its ids ONLY while the text still equals the picked name', () => {
    expect(wizScopeFields(null)).toEqual({});
    expect(wizScopeFields({ subscription: '   ' })).toEqual({});
    expect(wizScopeFields({ subscription: ' sub-001 ' })).toEqual({ subscription: 'sub-001' });
    expect(wizScopeFields({ subscription: 'sub-001', pick: A1 })).toEqual({ subscription: 'sub-001', subscriptionWizId: A1.id, subscriptionExternalId: 'ext-001', subscriptionName: 'sub-001' });
    expect(wizScopeFields({ subscription: 'sub-0', pick: A1 })).toEqual({ subscription: 'sub-0' }); // edited after the pick: free text
  });

  it('issues: only the lists that have values; `first` is never sent (the route ignores it)', () => {
    expect(wizIssuesRequest({ queryType: 'issues' })).toEqual({ queryType: 'issues' });
    expect(wizIssuesRequest({ queryType: 'configurationFindings', severity: ['CRITICAL', ' HIGH '], status: ['FAIL'], scope: { subscription: 'sub-001' } })).toEqual({
      queryType: 'configurationFindings',
      severity: ['CRITICAL', 'HIGH'],
      status: ['FAIL'],
      subscription: 'sub-001',
    });
    expect(wizIssuesRequest({ queryType: 'issues', severity: [], status: [] })).not.toHaveProperty('first');
  });

  it('bulk stage: the subscription is always present (the route answers 400 without); by-id: trimmed id, optional paging; ignore: trimmed reason dropped when blank', () => {
    expect(wizBulkSingleRequest({ queryType: 'issues', scope: { subscription: '' } })).toEqual({ queryType: 'issues', subscription: '' });
    expect(wizBulkSingleRequest({ queryType: 'issues', scope: { subscription: 'sub-001', pick: A1 } })).toMatchObject({ subscription: 'sub-001', subscriptionWizId: A1.id });
    expect(wizFindByIdRequest({ id: ' EX-001 ', page: 1, pageSize: 5 })).toEqual({ id: 'EX-001', page: 1, pageSize: 5 });
    expect(wizFindByIdRequest({ id: 'x', scope: { subscription: 'sub-002' } })).toEqual({ id: 'x', subscription: 'sub-002' });
    expect(wizIgnoreRequest({ issueId: ' u ', queryType: 'issues', reason: '  ' })).toEqual({ issueId: 'u', queryType: 'issues' });
    expect(wizIgnoreRequest({ issueId: 'u', queryType: 'issues', reason: ' Example text ' })).toEqual({ issueId: 'u', queryType: 'issues', reason: 'Example text' });
  });
});

describe('adapters over the fixtures', () => {
  it('status: connected / not configured / unreachable', () => {
    expect(adaptWizStatus(fixtureBody('wiz.status.connected'))).toEqual({ kind: 'connected', totalIssues: 42 });
    expect(adaptWizStatus(fixtureBody('wiz.status.not-configured'))).toEqual({ kind: 'not-configured', totalIssues: null });
    expect(adaptWizStatus(fixtureBody('wiz.status.unreachable'))).toEqual({ kind: 'unreachable', totalIssues: null });
  });

  it('subscriptions: sorted by name, rows without an id or a name dropped, nothing invented', () => {
    const rows = adaptWizSubscriptions(fixtureBody('wiz.subscriptions'));
    expect(rows.map((r) => r.name)).toEqual(['sub-001', 'sub-002', 'sub-003']);
    expect(rows[0]).toEqual({ id: A1.id, name: 'sub-001', cloudProvider: 'Azure', externalId: 'ext-001' });
    expect(adaptWizSubscriptions({ subscriptions: [{ id: '', name: 'x', cloudProvider: '', externalId: '' }, { id: 'i', name: '', cloudProvider: '', externalId: '' }] })).toEqual([]);
    expect(adaptWizSubscriptions({} as never)).toEqual([]);
  });

  it('issues: every type reads its own root key; the warning means an unresolved scope; hasNextPage is false', () => {
    for (const qt of ['issues', 'configurationFindings', 'endOfLifeFindings', 'softwareSupplyChainFindings'] as const) {
      const r = adaptWizIssues(fixtureBody<WizIssuesResponse>(`wiz.issues.${qt}`), qt);
      expect(r).toMatchObject({ queryType: qt, totalCount: 3, hasNextPage: false, unresolvedScope: false });
      expect(r.nodes).toHaveLength(3);
    }
    expect(adaptWizIssues(fixtureBody<WizIssuesResponse>('wiz.issues.unresolved-scope'), 'issues').unresolvedScope).toBe(true);
    expect(adaptWizIssues({ queryType: 'issues' } as WizIssuesResponse, 'issues')).toMatchObject({ nodes: [], totalCount: 0 });
  });

  it('bulk stage: the resolved ids come through; an empty resolution is an unresolved scope', () => {
    const ok = adaptWizBulkSingle(fixtureBody('wiz.bulk-single.vulnerabilityFindings'), 'vulnerabilityFindings');
    expect(ok.resolved).toEqual({ ids: [A1.id], externalIds: ['ext-001'], names: ['sub-001'] });
    expect([ok.unresolvedScope, ok.nodes.length, ok.totalCount]).toEqual([false, 3, 3]);
    expect(adaptWizBulkSingle(fixtureBody('wiz.bulk-single.unresolved'), 'issues').unresolvedScope).toBe(true);
  });

  it('by-id: a page, or not-found for an empty answer; ignore: ignored or not-supported', () => {
    expect(adaptWizFindById(fixtureBody('wiz.find-by-id.paged'))).toMatchObject({ kind: 'found', queryType: 'configurationFindings', total: 5, page: 0, pageSize: 2, hasMore: true });
    expect(adaptWizFindById({ queryType: 'issues', nodes: [], total: 0, page: 0, pageSize: 5, hasMore: false })).toEqual({ kind: 'not-found' });
    expect(adaptWizIgnore(fixtureBody('wiz.ignore.ok'))).toEqual({ kind: 'ignored', issueId: 'a002b001-0000-4000-8000-0000c0de0001' });
    expect(adaptWizIgnore(fixtureBody('wiz.ignore.not-supported'))).toEqual({ kind: 'not-supported' });
  });
});

describe('error classes (wizIssue): the status decides, the sentence is never parsed', () => {
  const err = (status: number, kind: ApiError['kind']): ApiError => new ApiError({ status, kind, message: 'x' });
  it('maps 501 / 502 / 500 / 429 / 400 / 404 / 403 / network / abort', () => {
    expect(wizIssue(err(501, 'notConfigured'))).toBe('notConfigured');
    expect(wizIssue(err(502, 'server'))).toBe('upstream');
    expect(wizIssue(err(504, 'server'))).toBe('upstream');
    expect(wizIssue(err(500, 'server'))).toBe('internal');
    expect(wizIssue(err(429, 'rateLimit'))).toBe('rateLimit');
    expect(wizIssue(err(400, 'validation'))).toBe('invalid');
    expect(wizIssue(err(404, 'notFound'))).toBe('notFound');
    expect(wizIssue(err(403, 'forbidden'))).toBe('forbidden');
    expect(wizIssue(err(0, 'network'))).toBe('network');
    expect(wizIssue(Object.assign(new Error('x'), { name: 'AbortError' }))).toBe('aborted');
    expect(wizIssue(new Error('boom'))).toBe('unknown');
    expect(wizErrorMessageKey(Object.assign(new Error('x'), { name: 'AbortError' }))).toBeNull();
    expect(wizErrorMessageKey(err(502, 'server'))).toBe('scr.api.err.wiz.upstream');
  });

  it('retryable: 429 / 502 / network; run stoppers: not configured, 429, 403, network (a per-stage 502 or 500 does not stop a bulk run)', () => {
    expect(['rateLimit', 'upstream', 'network', 'internal', 'invalid', 'notFound'].filter((i) => isWizRetryable(i as never))).toEqual(['rateLimit', 'upstream', 'network']);
    expect(['notConfigured', 'rateLimit', 'forbidden', 'network', 'upstream', 'internal', 'invalid'].filter((i) => isWizRunStopper(i as never))).toEqual(['notConfigured', 'rateLimit', 'forbidden', 'network']);
  });

  it('every real failure fixture classifies as documented', () => {
    const status = (name: string): number => fixture(name).status;
    const issue = (name: string): ReturnType<typeof wizIssue> => {
      const s = status(name);
      const kind = s === 501 ? 'notConfigured' : s === 429 ? 'rateLimit' : s === 404 ? 'notFound' : s === 400 ? 'validation' : 'server';
      return wizIssue(new ApiError({ status: s, kind, message: 'x' }));
    };
    expect([issue('wiz.issues.501'), issue('wiz.issues.502'), issue('wiz.bulk-single.500'), issue('wiz.bulk-single.502'), issue('wiz.bulk-single.400-no-subscription'), issue('wiz.find-by-id.404'), issue('wiz.ignore.400-uuid'), issue('wiz.ignore.502')]).toEqual([
      'notConfigured',
      'upstream',
      'internal',
      'upstream',
      'invalid',
      'notFound',
      'invalid',
      'upstream',
    ]);
  });
});

describe('CallBudget additions (acquire, saturate)', () => {
  it('acquire records at once when a slot is free, waits for the window when full, and reports what it waited', async () => {
    let t = 0;
    const sleeps: number[] = [];
    const b = new CallBudget(2, 60_000);
    const opts = { now: () => t, sleep: (ms: number) => { sleeps.push(ms); t += ms; return Promise.resolve(); } };
    expect(await b.acquire(opts)).toBe(0);
    t = 10_000;
    expect(await b.acquire(opts)).toBe(0);
    const waits: number[] = [];
    expect(await b.acquire({ ...opts, onWait: (ms) => waits.push(ms) })).toBe(50_000); // the t=0 call leaves the window at 60 000
    expect(sleeps).toEqual([50_000]);
    expect(waits).toEqual([50_000]);
    expect(b.used(t)).toBe(2);
  });

  it('acquire rejects with an AbortError when aborted (and records nothing)', async () => {
    const b = new CallBudget(1, 60_000);
    b.record();
    const ctl = new AbortController();
    const p = b.acquire({ signal: ctl.signal, sleep: () => { ctl.abort(); return Promise.resolve(); } });
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
    expect(b.used()).toBe(1);
  });

  it('saturate fills the window as of now', () => {
    const b = new CallBudget(3, 60_000);
    b.record(0);
    b.saturate(1_000);
    expect(b.used(1_000)).toBe(3);
    expect(b.waitMs(1_000)).toBe(59_000);
    expect(b.waitMs(60_000)).toBe(0); // the t=0 call has left the window: two stamps of three remain, a slot is free
  });

  it('the shared budget stays under the server limit of 30', () => {
    expect(MUTATE_MAX_PER_MINUTE).toBeLessThan(30);
  });
});

describe('the live source', () => {
  it('issues: POSTs the built request and adapts the answer; one budget slot per call', async () => {
    api = installFetchMock([reply('wiz.issues.configurationFindings')]);
    const budget = new CallBudget(5, 60_000);
    const source = createLiveWizSource(budget);
    const r = await source.issues({ queryType: 'configurationFindings', severity: ['CRITICAL', 'HIGH'], status: ['FAIL'], scope: { subscription: 'sub-001' } });
    expect(r).toMatchObject({ queryType: 'configurationFindings', totalCount: 3, unresolvedScope: false });
    expect(api.callsTo('POST', '/api/wizi/issues')[0]?.body).toEqual({ queryType: 'configurationFindings', severity: ['CRITICAL', 'HIGH'], status: ['FAIL'], subscription: 'sub-001' });
    expect(budget.used()).toBe(1);
  });

  it('GETs (status, subscriptions) do not use the budget', async () => {
    api = installFetchMock([reply('wiz.status.connected'), reply('wiz.subscriptions')]);
    const budget = new CallBudget(5, 60_000);
    const source = createLiveWizSource(budget);
    expect(await source.status()).toEqual({ kind: 'connected', totalIssues: 42 });
    expect((await source.subscriptions()).map((a) => a.name)).toEqual(['sub-001', 'sub-002', 'sub-003']);
    expect(budget.used()).toBe(0);
  });

  it('a 429 saturates the budget so the next call waits a full window (R4: the bulk runner pauses and resumes)', async () => {
    api = installFetchMock([{ method: 'POST', url: '/api/wizi/bulk-fetch-single', status: 429, body: fixtureBody('rate-limit.429') }]);
    const budget = new CallBudget(3, 60_000);
    const source = createLiveWizSource(budget);
    await expect(source.bulkSingle({ queryType: 'issues', scope: { subscription: 'sub-001' } })).rejects.toMatchObject({ kind: 'rateLimit', status: 429 });
    expect(budget.used()).toBe(3);
    expect(budget.waitMs()).toBeGreaterThan(59_000);
    const waits: number[] = [];
    const ctl = new AbortController();
    const second = source.bulkSingle({ queryType: 'issues', scope: { subscription: 'sub-001' } }, { signal: ctl.signal, onWait: (ms) => { waits.push(ms); ctl.abort(); } });
    await expect(second).rejects.toMatchObject({ name: 'AbortError' });
    expect(waits).toHaveLength(1);
    expect(api.callsTo('POST', '/api/wizi/bulk-fetch-single')).toHaveLength(1); // the paused call never reached the server
  });

  it('by-id: a 404 is {kind: not-found}, any other failure rejects', async () => {
    api = installFetchMock([reply('wiz.find-by-id.404')]);
    const source = createLiveWizSource(new CallBudget(5, 60_000));
    expect(await source.findById({ id: 'nothing-here' })).toEqual({ kind: 'not-found' });
    api.restore();
    api = installFetchMock([reply('wiz.find-by-id.400')]);
    await expect(source.findById({ id: '' })).rejects.toMatchObject({ kind: 'validation' });
  });

  it('bulk stage 502 / 500 / 501 reject with the right ApiError', async () => {
    const source = createLiveWizSource(new CallBudget(5, 60_000));
    for (const [name, status] of [['wiz.bulk-single.502', 502], ['wiz.bulk-single.500', 500], ['wiz.bulk-single.501', 501]] as const) {
      api = installFetchMock([reply(name)]);
      await expect(source.bulkSingle({ queryType: 'issues', scope: { subscription: 'sub-001' } })).rejects.toMatchObject({ status });
      api.restore();
    }
  });

  it('ignore: ok, not-supported (200) and a 400', async () => {
    const source = createLiveWizSource(new CallBudget(5, 60_000));
    api = installFetchMock([reply('wiz.ignore.ok')]);
    expect(await source.ignore({ issueId: 'a002b001-0000-4000-8000-0000c0de0001', queryType: 'issues', reason: 'Example text' })).toMatchObject({ kind: 'ignored' });
    api.restore();
    api = installFetchMock([reply('wiz.ignore.not-supported')]);
    expect(await source.ignore({ issueId: 'a009b001-0000-4000-8000-0000c0de0001', queryType: 'networkExposures' })).toEqual({ kind: 'not-supported' });
    api.restore();
    api = installFetchMock([reply('wiz.ignore.400-uuid')]);
    await expect(source.ignore({ issueId: 'not-a-uuid', queryType: 'issues' })).rejects.toMatchObject({ kind: 'validation' });
  });
});

describe('the mock source', () => {
  it('serves SYNTHETIC RAW nodes derived from the fixture rows: all 12 types, severity / status narrowing (CSPM reads `result`), unresolved scope, by-id, ignore rules', async () => {
    const all = await mockWizSource.issues({ queryType: 'issues' });
    expect(all.nodes.length).toBeGreaterThan(10);
    expect(all.nodes.every((n) => typeof n.id === 'string' && Array.isArray(n.sourceRules))).toBe(true); // raw `issues` nodes, not table rows
    expect((await mockWizSource.issues({ queryType: 'issues', severity: ['CRITICAL'] })).nodes.every((n) => n.severity === 'CRITICAL')).toBe(true);
    const pass = (await mockWizSource.issues({ queryType: 'configurationFindings', status: ['PASS'] })).nodes;
    expect(pass.length).toBeGreaterThan(0);
    expect(pass.every((n) => n.result === 'PASS')).toBe(true);
    expect((await mockWizSource.issues({ queryType: 'issues', scope: { subscription: 'sub-404' } })).unresolvedScope).toBe(true);
    expect((await mockWizSource.issues({ queryType: 'issues', scope: { subscription: 'acme-prod' } })).unresolvedScope).toBe(false);
    const first = all.nodes[0]!;
    expect(await mockWizSource.findById({ id: String(first.id) })).toMatchObject({ kind: 'found', queryType: 'issues', total: 1 });
    expect(await mockWizSource.findById({ id: 'nothing-here' })).toEqual({ kind: 'not-found' });
    await expect(mockWizSource.bulkSingle({ queryType: 'issues', scope: { subscription: '' } })).rejects.toMatchObject({ kind: 'validation' });
    expect((await mockWizSource.bulkSingle({ queryType: 'issues', scope: { subscription: 'acme-prod' } })).resolved.names).toEqual(['acme-prod']);
    expect(await mockWizSource.ignore({ issueId: String(first.id), queryType: 'networkExposures' })).toEqual({ kind: 'not-supported' });
    await expect(mockWizSource.ignore({ issueId: String(first.id), queryType: 'malwareFindings' })).rejects.toMatchObject({ kind: 'validation' });
    await expect(mockWizSource.ignore({ issueId: 'nope', queryType: 'issues' })).rejects.toMatchObject({ kind: 'validation' });
  });
});

describe('hooks', () => {
  it('mock mode: status and subscriptions are ready at once and never touch the network', () => {
    api = installFetchMock([]);
    const wrapper = hookWrapper('mock').wrapper;
    const status = renderHook(() => useWizStatus(), { wrapper });
    const subs = renderHook(() => useWizSubscriptions(), { wrapper });
    expect(status.result.current).toMatchObject({ status: 'ready', data: { kind: 'connected' } });
    expect(subs.result.current.data?.map((a) => a.name)).toContain('acme-prod'); // the demo projects (the same list the mock screens used)
    expect(api.calls).toEqual([]);
  });

  it('live: useWizStatus reads /api/wizi/status once; "not configured" is data, not an error', async () => {
    api = installFetchMock([reply('wiz.status.not-configured')]);
    const { result } = renderHook(() => useWizStatus(), { wrapper: hookWrapper('live').wrapper });
    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.data).toEqual({ kind: 'not-configured', totalIssues: null });
    expect(api.callsTo('GET', '/api/wizi/status')).toHaveLength(1);
  });

  it('live: useWizSubscriptions reads the list once; `enabled: false` (a viewer) makes no request; 501 is an error state', async () => {
    api = installFetchMock([reply('wiz.subscriptions')]);
    const { result } = renderHook(() => useWizSubscriptions(), { wrapper: hookWrapper('live').wrapper });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.data).toHaveLength(3);
    expect(api.callsTo('GET', '/api/wizi/subscriptions')).toHaveLength(1);
    api.restore();

    api = installFetchMock([reply('wiz.subscriptions')]);
    renderHook(() => useWizSubscriptions({ enabled: false }), { wrapper: hookWrapper('live').wrapper });
    await act(async () => {
      await Promise.resolve();
    });
    expect(api.calls).toEqual([]);
    api.restore();

    api = installFetchMock([reply('wiz.subscriptions.501')]);
    const failing = renderHook(() => useWizSubscriptions(), { wrapper: hookWrapper('live').wrapper });
    await waitFor(() => expect(failing.result.current.status).toBe('error'));
    expect(failing.result.current.error).toMatchObject({ kind: 'notConfigured' });
  });

  it('live: useWizActions sends the POSTs through the shared budget and reports `pending`', async () => {
    api = installFetchMock([reply('wiz.issues.issues'), reply('wiz.find-by-id.404')]);
    const { result } = renderHook(() => useWizActions(), { wrapper: hookWrapper('live').wrapper });
    expect(result.current.actions.budgetWaitMs()).toBe(0);
    let issues: Awaited<ReturnType<typeof result.current.actions.issues>> | undefined;
    await act(async () => {
      issues = await result.current.actions.issues({ queryType: 'issues', scope: { subscription: 'sub-001' } });
    });
    expect(issues?.nodes).toHaveLength(3);
    expect(mutateBudget.used()).toBe(1);
    let byId: Awaited<ReturnType<typeof result.current.actions.findById>> | undefined;
    await act(async () => {
      byId = await result.current.actions.findById({ id: 'nothing-here' });
    });
    expect(byId).toEqual({ kind: 'not-found' });
    expect(mutateBudget.used()).toBe(2);
    expect(result.current.pending).toEqual({ issues: false, bulkSingle: false, findById: false, ignore: false });
  });

  it('mock: useWizActions answers from the fixtures, never uses the budget or the network', async () => {
    api = installFetchMock([]);
    const { result } = renderHook(() => useWizActions(), { wrapper: hookWrapper('mock').wrapper });
    let r: Awaited<ReturnType<typeof result.current.actions.issues>> | undefined;
    await act(async () => {
      r = await result.current.actions.issues({ queryType: 'vulnerabilityFindings' });
    });
    expect(r?.nodes.length).toBeGreaterThan(0);
    expect(api.calls).toEqual([]);
    expect(mutateBudget.used()).toBe(0);
    expect(result.current.actions.budgetWaitMs()).toBe(0);
  });
});



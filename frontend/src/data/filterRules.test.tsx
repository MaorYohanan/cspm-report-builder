import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ApiError } from '../api/errors';
import { FILTER_RULES } from '../mocks';
import { installFetchMock, type FetchMock, type MockRoute, type RecordedCall } from '../test/fetchMock';
import { fixtureBody } from '../test/fixtures';
import { hookWrapper, rejection } from '../test/hookWrapper';
import type { ExcludeRuleRaw, ExcludeRulesResponse } from '../api/types';
import { duplicateRuleId, ruleFieldErrors, useFilterRules } from './index';

/*
 * FILTER RULES: mock mode behaves like the server (same checks, same error codes); live mode replays the RECORDED exclude-rules response.
 */
let api: FetchMock;
afterEach(() => api?.restore());

const recorded = () => fixtureBody<ExcludeRulesResponse>('exclude-rules');
const LIST: MockRoute = { url: '/api/wizi/exclude-rules', body: recorded() };
const ME: MockRoute = { url: '/api/me', body: { oauth_enabled: false, authenticated: true } };
const input = { type: 'title' as const, operator: 'contains' as const, pattern: 'a new pattern', seconds: [], active: true };

describe('useFilterRules: mock mode (the fixtures, the server\'s rules)', () => {
  it('is ready at once with the mock rules and never touches the network', async () => {
    api = installFetchMock([]);
    const { result } = renderHook(() => useFilterRules(), { wrapper: hookWrapper('mock').wrapper });
    expect(result.current.status).toBe('ready');
    expect(result.current.data).toHaveLength(FILTER_RULES.length);
    await act(() => result.current.actions.create({ ...input, pattern: 'brand new' }));
    expect(result.current.data).toHaveLength(FILTER_RULES.length + 1);
    expect(api.calls).toEqual([]);
  });

  it('create: a duplicate (case-insensitive) is 409 `duplicate` and names the existing rule; an unsafe regex is 400 `regex_unsafe`; empty is `pattern_empty`', async () => {
    api = installFetchMock([]);
    const { result } = renderHook(() => useFilterRules(), { wrapper: hookWrapper('mock').wrapper });
    const dup = await rejection(result.current.actions.create({ type: 'category', operator: 'contains', pattern: 'eolm', seconds: [], active: true }));
    expect(dup).toMatchObject({ status: 409, kind: 'conflict', code: 'duplicate', field: 'pattern' });
    expect(duplicateRuleId(dup)).toBe('rule-003');
    expect(await rejection(result.current.actions.create({ ...input, operator: 'regex', pattern: '(a+)+' }))).toMatchObject({ status: 400, code: 'regex_unsafe', field: 'pattern' });
    expect(await rejection(result.current.actions.create({ ...input, pattern: '   ' }))).toMatchObject({ status: 400, code: 'pattern_empty' });
  });

  it('toggle: a rule with an unsafe regex cannot be switched on (the server re-validates), others can; bulk reports the refused ones', async () => {
    api = installFetchMock([]);
    const { result } = renderHook(() => useFilterRules(), { wrapper: hookWrapper('mock').wrapper });
    await act(() => result.current.actions.setActive('rule-007', false)); // switching a broken rule OFF is fine
    expect(result.current.data!.find((r) => r.id === 'rule-007')!.active).toBe(false);
    expect(await rejection(result.current.actions.setActive('rule-007', true))).toMatchObject({ status: 400, code: 'regex_unsafe', field: 'pattern' });
    expect(result.current.data!.find((r) => r.id === 'rule-007')!.active).toBe(false); // refused: unchanged
    const outcome = await act(() => result.current.actions.setActiveMany(['rule-007', 'rule-003'], true));
    expect(outcome.done).toEqual(['rule-003']);
    expect(outcome.failed.map((f) => [f.item, f.error.code])).toEqual([['rule-007', 'regex_unsafe']]);
    expect(outcome.stopped).toBeNull();
    expect(api.calls).toEqual([]);
  });
});

describe('useFilterRules: live mode', () => {
  it('loading -> ready with the adapted rules (pair patterns split, days, ids as strings)', async () => {
    api = installFetchMock([LIST, ME]);
    const { result } = renderHook(() => useFilterRules(), { wrapper: hookWrapper('live').wrapper });
    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.data).toHaveLength(8);
    expect(result.current.data![3]).toMatchObject({ id: '4', type: 'title+path', pattern: 'Example title', path: 'example/', createdAt: '2026-01-05' });
    expect(api.callsTo('GET', '/api/wizi/exclude-rules')).toHaveLength(1);
  });

  it('error -> typed ApiError and refetch recovers', async () => {
    api = installFetchMock([{ url: '/api/wizi/exclude-rules', status: 500, body: { error: 'Internal error' }, times: 1 }, LIST, ME]);
    const { result } = renderHook(() => useFilterRules(), { wrapper: hookWrapper('live').wrapper });
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.error).toBeInstanceOf(ApiError);
    expect(result.current.error).toMatchObject({ kind: 'server' });
    act(() => result.current.refetch());
    await waitFor(() => expect(result.current.status).toBe('ready'));
  });

  it('a viewer (403 on a write) gets a typed forbidden error', async () => {
    api = installFetchMock([{ method: 'POST', url: '/api/wizi/exclude-rules', status: 403, body: { error: 'Forbidden' } }, LIST, ME]);
    const { result } = renderHook(() => useFilterRules(), { wrapper: hookWrapper('live').wrapper });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const e = await rejection(result.current.actions.create(input));
    expect(e).toMatchObject({ kind: 'forbidden', status: 403 });
    expect(ruleFieldErrors(e, false)).toBeNull(); // not a field problem: the screen toasts it
  });

  it('create sends the trimmed body; a pair rule is serialised into ONE JSON pattern; the list re-reads', async () => {
    const created: ExcludeRuleRaw = { id: 20, field: 'title_resource', operator: 'startsWith', pattern: '{"title":"T","resource":"r-"}', active: true, created_at: '2026-12-02T10:00:00' };
    api = installFetchMock([{ method: 'POST', url: '/api/wizi/exclude-rules', status: 201, body: { rule: created } }, LIST, ME]);
    const { result } = renderHook(() => useFilterRules(), { wrapper: hookWrapper('live').wrapper });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const rule = await act(() => result.current.actions.create({ type: 'title+resource', operator: 'startsWith', pattern: ' T ', seconds: [{ operator: 'startsWith', value: ' r- ' }], active: true }));
    expect(rule).toMatchObject({ id: '20', type: 'title+resource', pattern: 'T', resource: 'r-', createdAt: '2026-12-02' });
    expect(api.callsTo('POST', '/api/wizi/exclude-rules')[0]!.body).toEqual({ field: 'title_resource', operator: 'startsWith', pattern: '{"title":"T","resource":"r-"}', active: true });
    await waitFor(() => expect(api.callsTo('GET', '/api/wizi/exclude-rules').length).toBeGreaterThan(1)); // invalidate.ruleChanged
  });

  it('400 with a field: the pattern problem is typed (code + field) and mapped under the right form fields', async () => {
    api = installFetchMock([
      { method: 'POST', url: '/api/wizi/exclude-rules', status: 400, body: { error: 'pattern must be non-empty', code: 'pattern_empty' }, times: 1 },
      { method: 'POST', url: '/api/wizi/exclude-rules', status: 400, body: { error: 'unsafe regex sentence', code: 'regex_unsafe' }, times: 1 },
      { method: 'POST', url: '/api/wizi/exclude-rules', status: 400, body: { error: "operator must be one of ['contains', 'regex', 'startsWith']", code: 'rule_bad_operator' }, times: 1 },
      LIST,
      ME,
    ]);
    const { result } = renderHook(() => useFilterRules(), { wrapper: hookWrapper('live').wrapper });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const empty = await rejection(result.current.actions.create({ ...input, pattern: '' }));
    expect(empty).toMatchObject({ kind: 'validation', code: 'pattern_empty', field: 'pattern' });
    expect(ruleFieldErrors(empty, false)).toEqual({ pattern: 'scr.api.err.code.pattern_empty' });
    const regex = await rejection(result.current.actions.create({ ...input, operator: 'regex', pattern: '(a+)+' }));
    expect(ruleFieldErrors(regex, false)).toEqual({ pattern: 'scr.api.err.code.regex_unsafe' });
    // a pair rule: the server cannot say which of the two patterns is wrong, so both fields show it
    expect(ruleFieldErrors(regex, true)).toEqual({ pattern: 'scr.api.err.code.regex_unsafe', second: 'scr.api.err.code.regex_unsafe' });
    const op = await rejection(result.current.actions.create(input));
    expect(ruleFieldErrors(op, false)).toEqual({ operator: 'scr.api.err.code.rule_bad_operator' });
  });

  it('409 duplicate: typed, with the id of the existing rule (the Drawer offers "enable existing")', async () => {
    api = installFetchMock([{ method: 'POST', url: '/api/wizi/exclude-rules', status: 409, body: { error: 'duplicate', rule: recorded().rules[1] } }, LIST, ME]);
    const { result } = renderHook(() => useFilterRules(), { wrapper: hookWrapper('live').wrapper });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const e = await rejection(result.current.actions.create(input));
    expect(e).toMatchObject({ status: 409, kind: 'conflict', code: 'duplicate' });
    expect(duplicateRuleId(e)).toBe('2');
    expect(ruleFieldErrors(e, false)).toEqual({ pattern: 'scr.api.err.code.duplicate' });
  });

  it('update PUTs every field; setActive PUTs only {active} and flips the switch at once (optimistic), then confirms', async () => {
    const after = { ...recorded().rules[1]!, active: true };
    api = installFetchMock([
      { method: 'PUT', url: '/api/wizi/exclude-rules/2', delayMs: 120, body: (req: RecordedCall) => ({ rule: (req.body as { active?: boolean }).active === undefined ? { ...after, pattern: 'edited' } : after }) },
      LIST,
      ME,
    ]);
    const { result } = renderHook(() => useFilterRules(), { wrapper: hookWrapper('live').wrapper });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.data![1]!.active).toBe(false);
    let toggle!: Promise<unknown>;
    act(() => {
      toggle = result.current.actions.setActive('2', true);
    });
    await waitFor(() => expect(result.current.data![1]!.active).toBe(true)); // flipped before the server answered
    expect(api.callsTo('PUT', '/api/wizi/exclude-rules/2')).toHaveLength(1);
    await act(async () => {
      await toggle;
    });
    expect(api.callsTo('PUT', '/api/wizi/exclude-rules/2')[0]!.body).toEqual({ active: true });
    await act(() => result.current.actions.update('2', { type: 'title', operator: 'contains', pattern: 'edited', seconds: [], active: true }));
    expect(api.callsTo('PUT', '/api/wizi/exclude-rules/2')[1]!.body).toEqual({ field: 'title', operator: 'contains', pattern: 'edited', active: true });
  });

  it('a refused toggle (400 regex_unsafe) and a 429 roll the switch back', async () => {
    api = installFetchMock([
      { method: 'PUT', url: '/api/wizi/exclude-rules/2', status: 400, body: { error: 'unsafe regex sentence', code: 'regex_unsafe' }, times: 1 },
      { method: 'PUT', url: '/api/wizi/exclude-rules/2', status: 429, body: { error: 'Rate limit exceeded' }, times: 1 },
      LIST,
      ME,
    ]);
    const { result } = renderHook(() => useFilterRules(), { wrapper: hookWrapper('live').wrapper });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(await rejection(act(() => result.current.actions.setActive('2', true)))).toMatchObject({ code: 'regex_unsafe' });
    await waitFor(() => expect(result.current.data![1]!.active).toBe(false));
    expect(await rejection(act(() => result.current.actions.setActive('2', true)))).toMatchObject({ kind: 'rateLimit', status: 429 });
    await waitFor(() => expect(result.current.data![1]!.active).toBe(false));
  });

  it('remove DELETEs and the list re-reads', async () => {
    api = installFetchMock([{ method: 'DELETE', url: '/api/wizi/exclude-rules/3', body: { deleted: 3 } }, LIST, ME]);
    const { result } = renderHook(() => useFilterRules(), { wrapper: hookWrapper('live').wrapper });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    await act(() => result.current.actions.remove('3'));
    expect(api.callsTo('DELETE', '/api/wizi/exclude-rules/3')).toHaveLength(1);
    await waitFor(() => expect(api.callsTo('GET', '/api/wizi/exclude-rules').length).toBeGreaterThan(1));
  });

  it('bulk toggle: single PUTs one after the other; a refused rule is `failed`, a 429 ends the run with the rest `remaining`', async () => {
    const put = (id: number, status = 200, body: unknown = { rule: { ...recorded().rules[id - 1]!, active: false } }): MockRoute => ({ method: 'PUT', url: `/api/wizi/exclude-rules/${id}`, status, body });
    api = installFetchMock([
      put(1),
      put(2, 400, { error: 'unsafe regex sentence', code: 'regex_unsafe' }),
      put(3),
      put(4, 429, { error: 'Rate limit exceeded' }),
      LIST,
      ME,
    ]);
    const { result } = renderHook(() => useFilterRules(), { wrapper: hookWrapper('live').wrapper });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const outcome = await act(() => result.current.actions.setActiveMany(['1', '2', '3', '4', '5', '6'], false, { gapMs: 0 }));
    expect(outcome.done).toEqual(['1', '3']);
    expect(outcome.failed.map((f) => [f.item, f.error.code ?? f.error.kind])).toEqual([['2', 'regex_unsafe'], ['4', 'rateLimit']]);
    expect(outcome.stopped).toMatchObject({ kind: 'rateLimit' });
    expect(outcome.remaining).toEqual(['5', '6']);
    expect(api.callsTo('PUT', '/api/wizi/exclude-rules/5')).toHaveLength(0); // never attempted
    expect(api.callsTo('PUT', '/api/wizi/exclude-rules/1')[0]!.body).toEqual({ active: false });
  });
});

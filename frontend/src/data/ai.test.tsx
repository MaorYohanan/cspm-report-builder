import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient, resetApiClientState } from '../api/client';
import { ApiError } from '../api/errors';
import { aiIssue } from '../api/serverErrors';
import { AI_DEFAULT_MODEL, AI_MODEL_STORAGE_KEY, AI_MODELS, useAiSettings } from '../lib/aiSettings';
import { installFetchMock, type FetchMock, type MockRoute } from '../test/fetchMock';
import { fixture, replay } from '../test/fixtures';
import { hookWrapper } from '../test/hookWrapper';
import { aiErrorMessageKey, EXEC_SUMMARY_MAX_FINDINGS, useAiCapabilities, useExecSummary, useKeyTopics } from './ai';
import { liveAiPort } from './report/ports';

/*
 * Capabilities (/api/health -> aiSettings), the typed exec-summary / key-topics hooks and the live AI port, against the recorded
 * fixtures (`health.ai-on|off`, `ai.exec-summary.*`, `ai.key-topics.*`, `ai.suggest.*`).
 */
let api: FetchMock;
beforeEach(() => {
  resetApiClientState();
  localStorage.clear();
  useAiSettings.setState({ aiEnabled: true, models: AI_MODELS, defaultModel: AI_DEFAULT_MODEL, model: AI_DEFAULT_MODEL });
  return configureApiClient({ navigateToLogin: vi.fn(), onForbidden: vi.fn() });
});
afterEach(() => {
  api?.restore();
  useAiSettings.setState({ aiEnabled: true, models: AI_MODELS, defaultModel: AI_DEFAULT_MODEL, model: AI_DEFAULT_MODEL });
});

const post = (name: string): MockRoute => {
  const f = fixture(name);
  return { method: 'POST', url: f.url, status: f.status, body: f.body };
};
const SEV = [{ title: 'Synthetic finding A', severity: 'high' }];
const EXEC = [{ title: 'Synthetic finding A', severity: 'high', category: 'CSPM', exception: { active: false } }];

describe('useAiCapabilities', () => {
  it('live: GET /api/health feeds the store (ai_enabled, models, default model)', async () => {
    api = installFetchMock([replay('health.ai-on')]);
    const { result } = renderHook(() => useAiCapabilities(), { wrapper: hookWrapper('live').wrapper });
    await waitFor(() => expect(result.current.status).toBe('on'));
    expect(api.callsTo('GET', '/api/health')).toHaveLength(1);
    expect(result.current).toMatchObject({ aiEnabled: true, models: ['gemini-2.5-flash', 'gemini-2.5-pro'] });
    expect(useAiSettings.getState()).toMatchObject({ aiEnabled: true, defaultModel: 'gemini-2.5-flash' });
  });

  it('live: ai_enabled false turns the flag off in the store (every AI control reads it)', async () => {
    api = installFetchMock([replay('health.ai-off')]);
    const { result } = renderHook(() => useAiCapabilities(), { wrapper: hookWrapper('live').wrapper });
    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.status).toBe('off'));
    expect(result.current.aiEnabled).toBe(false);
    await waitFor(() => expect(useAiSettings.getState().aiEnabled).toBe(false));
  });

  it('live: a saved model the server does not offer falls back to the server default, without erasing the saved choice', async () => {
    localStorage.setItem(AI_MODEL_STORAGE_KEY, 'gemini-2.5-pro');
    useAiSettings.setState({ model: 'gemini-2.5-pro' });
    api = installFetchMock([{ url: '/api/health', body: { status: 'ok', ai_enabled: true, wizi_enabled: true, ai_models: ['gemini-x-only'], ai_default_model: 'gemini-x-only' } }]);
    const { result } = renderHook(() => useAiCapabilities(), { wrapper: hookWrapper('live').wrapper });
    await waitFor(() => expect(result.current.model).toBe('gemini-x-only'));
    expect(result.current.models).toEqual(['gemini-x-only']);
    expect(localStorage.getItem(AI_MODEL_STORAGE_KEY)).toBe('gemini-2.5-pro');
  });

  it('live: a failing /api/health keeps the last known flag and says `unknown`', async () => {
    api = installFetchMock([{ url: '/api/health', status: 500, body: { error: 'x' } }]);
    const { result } = renderHook(() => useAiCapabilities(), { wrapper: hookWrapper('live').wrapper });
    await waitFor(() => expect(result.current.status).toBe('unknown'));
    expect(result.current.aiEnabled).toBe(true);
  });

  it('mock: no request, the URL flag (the store) decides', () => {
    api = installFetchMock([]);
    useAiSettings.setState({ aiEnabled: false });
    const { result } = renderHook(() => useAiCapabilities(), { wrapper: hookWrapper('mock').wrapper });
    expect(result.current).toMatchObject({ aiEnabled: false, status: 'off' });
    expect(api.calls).toEqual([]);
  });
});

describe('aiErrorMessageKey', () => {
  const err = (status: number, kind: ApiError['kind']) => new ApiError({ status, kind, message: 'x' });
  it('maps 501 to the not-configured copy, 429 / 502 / 400 to AI wording, a cancel to nothing', () => {
    expect(aiErrorMessageKey(err(501, 'notConfigured'))).toBe('scr.api.err.notConfigured');
    expect(aiErrorMessageKey(err(429, 'rateLimit'))).toBe('scr.report.ai.live.err.rateLimit');
    expect(aiErrorMessageKey(err(502, 'server'))).toBe('scr.report.ai.live.err.upstream');
    expect(aiErrorMessageKey(err(400, 'validation'))).toBe('scr.report.ai.live.err.invalid');
    expect(aiErrorMessageKey(err(403, 'forbidden'))).toBe('scr.api.err.forbidden');
    expect(aiErrorMessageKey(new DOMException('a', 'AbortError'))).toBeNull();
  });
});

describe('useExecSummary (live port)', () => {
  const wrap = () => renderHook(() => useExecSummary(), { wrapper: hookWrapper('live').wrapper });

  it('POSTs the findings, client and the picked model, and returns the text', async () => {
    api = installFetchMock([post('ai.exec-summary.ok')]);
    useAiSettings.setState({ model: 'gemini-2.5-pro' });
    const { result } = wrap();
    let text: string | null = null;
    await act(async () => {
      text = await result.current.run({ findings: EXEC, client: 'Synthetic Client' });
    });
    expect(api.callsTo('POST', '/api/generate-exec-summary')[0]?.body).toEqual({ findings: EXEC, client: 'Synthetic Client', model: 'gemini-2.5-pro' });
    const expected = (fixture('ai.exec-summary.ok').body as { summary: string }).summary.trim();
    expect(text).toBe(expected);
    expect(result.current).toMatchObject({ status: 'done', text: expected, messageKey: null });
  });

  it.each([
    ['ai.exec-summary.501', 'notConfigured', 'scr.api.err.notConfigured'],
    ['ai.exec-summary.400', 'invalid', 'scr.report.ai.live.err.invalid'],
  ] as const)('%s -> issue %s', async (name, issue, key) => {
    api = installFetchMock([post(name)]);
    const { result } = wrap();
    await act(async () => {
      expect(await result.current.run({ findings: EXEC })).toBeNull();
    });
    expect(result.current).toMatchObject({ status: 'error', issue, messageKey: key, text: null });
  });

  it('refuses 0 or more than 500 findings without a request', async () => {
    api = installFetchMock([post('ai.exec-summary.ok')]);
    const { result } = wrap();
    await act(async () => {
      await result.current.run({ findings: [] });
    });
    expect(result.current.issue).toBe('invalid');
    await act(async () => {
      await result.current.run({ findings: Array.from({ length: EXEC_SUMMARY_MAX_FINDINGS + 1 }, () => EXEC[0]!) });
    });
    expect(result.current.issue).toBe('invalid');
    expect(api.calls).toEqual([]);
  });

  it('with AI off it never calls the server and reports not configured', async () => {
    api = installFetchMock([post('ai.exec-summary.ok')]);
    useAiSettings.setState({ aiEnabled: false });
    const { result } = wrap();
    await act(async () => {
      await result.current.run({ findings: EXEC });
    });
    expect(api.calls).toEqual([]);
    expect(result.current).toMatchObject({ status: 'error', issue: 'notConfigured' });
  });

  it('cancel aborts the request in flight and returns to idle without an error', async () => {
    api = installFetchMock([{ ...post('ai.exec-summary.ok'), delayMs: 200 }]);
    const { result } = wrap();
    let pending: Promise<string | null> = Promise.resolve(null);
    act(() => {
      pending = result.current.run({ findings: EXEC });
    });
    await waitFor(() => expect(result.current.status).toBe('working'));
    act(() => result.current.cancel());
    expect(await pending).toBeNull();
    expect(result.current).toMatchObject({ status: 'idle', messageKey: null });
  });
});

describe('useKeyTopics (live port)', () => {
  const wrap = () => renderHook(() => useKeyTopics(), { wrapper: hookWrapper('live').wrapper });

  it('POSTs {title, severity} items and returns ONE string', async () => {
    api = installFetchMock([post('ai.key-topics.ok')]);
    const { result } = wrap();
    await act(async () => {
      await result.current.run({ findings: SEV, client: 'Synthetic Client' });
    });
    expect(api.callsTo('POST', '/api/generate-key-topics')[0]?.body).toEqual({ findings: SEV, client: 'Synthetic Client', model: AI_DEFAULT_MODEL });
    expect(typeof result.current.text).toBe('string');
    expect(result.current.status).toBe('done');
  });

  it.each([
    ['ai.key-topics.501', 'notConfigured', 'scr.api.err.notConfigured'],
    ['ai.key-topics.400', 'invalid', 'scr.report.ai.live.err.invalid'],
    ['ai.key-topics.502', 'upstream', 'scr.report.ai.live.err.upstream'],
  ] as const)('%s -> issue %s', async (name, issue, key) => {
    api = installFetchMock([post(name)]);
    const { result } = wrap();
    await act(async () => {
      await result.current.run({ findings: SEV });
    });
    expect(result.current).toMatchObject({ status: 'error', issue, messageKey: key });
  });

  it('refuses an empty list without a request', async () => {
    api = installFetchMock([]);
    const { result } = wrap();
    await act(async () => {
      await result.current.run({ findings: [] });
    });
    expect(result.current.issue).toBe('invalid');
    expect(api.calls).toEqual([]);
  });
});

describe('live AI port', () => {
  beforeEach(() => {
    api = installFetchMock([post('ai.suggest.ok'), post('ai.summarize.ok')]);
  });

  it('improve trims the text, sends field and model, returns the suggestion', async () => {
    const out = await liveAiPort.improve({ text: '  raw text  ', field: 'exception_reason', model: 'gemini-2.5-pro' });
    expect(api.callsTo('POST', '/api/suggest')[0]?.body).toEqual({ text: 'raw text', field: 'exception_reason', model: 'gemini-2.5-pro' });
    expect(out).toBe((fixture('ai.suggest.ok').body as { suggestion: string }).suggestion);
  });

  it('improve refuses blank and over-5000-character text before any request (empty text guard)', async () => {
    await expect(liveAiPort.improve({ text: '   ', field: 'x' })).rejects.toMatchObject({ kind: 'validation' });
    await expect(liveAiPort.improve({ text: 'x'.repeat(5001), field: 'x' })).rejects.toMatchObject({ kind: 'validation' });
    expect(api.calls).toEqual([]);
  });

  it.each([
    ['ai.suggest.501', 'notConfigured'],
    ['ai.suggest.400', 'invalid'],
    ['ai.suggest.502', 'upstream'],
  ] as const)('improve: %s', async (name, issue) => {
    api.restore();
    api = installFetchMock([post(name)]);
    const e = await liveAiPort.improve({ text: 'raw', field: 'description' }).catch((x: unknown) => x);
    expect(aiIssue(e)).toBe(issue);
  });

  it('summarizeRemediation needs text or a title and omits blank optional fields', async () => {
    await expect(liveAiPort.summarizeRemediation({ text: ' ', title: ' ' })).rejects.toMatchObject({ kind: 'validation' });
    await liveAiPort.summarizeRemediation({ text: 'steps', title: 'T', description: '  ' });
    expect(api.callsTo('POST', '/api/summarize-remediation')[0]?.body).toEqual({ text: 'steps', title: 'T' });
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient, resetApiClientState } from '../api/client';
import { installFetchMock, type FetchMock, type MockRoute } from '../test/fetchMock';
import { fixture } from '../test/fixtures';
import {
  ENRICH_MARK,
  CallBudget,
  abortableSleep,
  clearEnrichCache,
  enrichCacheKey,
  isEnrichCandidate,
  runEnrichment,
  withSummary,
  type EnrichOptions,
  type EnrichProgress,
  type EnrichTarget,
} from './aiEnrich';
import { liveAiPort } from './report/ports';

/*
 * The enrichment engine against the REAL live AI port and the recorded fixtures (`ai.summarize.*`, `rate-limit.429`): a fetch mock answers,
 * nothing else is faked. Waits are recorded through an injected `sleep` (and once through the real abortable sleep with fake timers).
 */
let api: FetchMock;
beforeEach(() => {
  resetApiClientState();
  clearEnrichCache();
  return configureApiClient({ navigateToLogin: vi.fn(), onForbidden: vi.fn() });
});
afterEach(() => {
  api?.restore();
  vi.useRealTimers();
});

const PATH = '/api/summarize-remediation';
const post = (name: string, extra: Partial<MockRoute> = {}): MockRoute => {
  const f = fixture(name);
  return { method: 'POST', url: PATH, status: f.status, body: f.body, ...extra };
};
const ok = (extra: Partial<MockRoute> = {}) => post('ai.summarize.ok', extra);
/** The 429 the app's own limiter sends (recorded on a memory write; the body is the same on every route). */
const limited = (extra: Partial<MockRoute> = {}): MockRoute => ({ method: 'POST', url: PATH, status: fixture('rate-limit.429').status, body: fixture('rate-limit.429').body, ...extra });
const upstream = (extra: Partial<MockRoute> = {}): MockRoute => ({ method: 'POST', url: PATH, status: 502, body: { error: 'API error 503: example upstream failure' }, ...extra });

const target = (n: number, over: Partial<EnrichTarget> = {}): EnrichTarget => ({ id: `SYN-00${n}`, title: `Synthetic finding ${n}`, description: `Synthetic description ${n}`, recommendations: [`Synthetic remediation step one of finding ${n}`, 'Synthetic step two'], ...over });

interface Harness {
  sleeps: number[];
  progress: EnrichProgress[];
  applied: Array<[string, string]>;
  opts: (over?: Partial<EnrichOptions>) => EnrichOptions;
  ctl: AbortController;
}
function harness(targets: EnrichTarget[], over: Partial<EnrichOptions> = {}): Harness {
  const sleeps: number[] = [];
  const progress: EnrichProgress[] = [];
  const applied: Array<[string, string]> = [];
  const ctl = new AbortController();
  const make = (extra: Partial<EnrichOptions> = {}): EnrichOptions => ({
    targets,
    summarize: (input, signal) => liveAiPort.summarizeRemediation(input, signal),
    model: 'gemini-2.5-flash',
    signal: ctl.signal,
    apply: (t, s) => (applied.push([t.id, s]), true),
    onProgress: (p) => progress.push(p),
    budget: new CallBudget(),
    sleep: (ms) => (sleeps.push(ms), Promise.resolve()),
    ...over,
    ...extra,
  });
  return { sleeps, progress, applied, opts: make, ctl };
}

describe('skip rules (legacy wizi.js 2483-2488, 2423)', () => {
  it('needs recommendations, not already robot-marked, and 30+ characters of text or a description', () => {
    expect(isEnrichCandidate({ recommendations: ['Synthetic remediation step of reasonable length'] })).toBe(true);
    expect(isEnrichCandidate({ recommendations: [] })).toBe(false);
    expect(isEnrichCandidate({ recommendations: [`${ENRICH_MARK} already a summary`, 'Synthetic remediation step of reasonable length'] })).toBe(false);
    expect(isEnrichCandidate({ recommendations: ['short'] })).toBe(false);
    expect(isEnrichCandidate({ recommendations: ['short'], description: '   ' })).toBe(false);
    expect(isEnrichCandidate({ recommendations: ['short'], description: 'Synthetic description' })).toBe(true);
  });

  it('withSummary unshifts the marked summary and keeps the steps', () => {
    expect(withSummary(['a', 'b'], 'sum')).toEqual([`${ENRICH_MARK} sum`, 'a', 'b']);
  });
});

describe('CallBudget', () => {
  it('allows `max` calls per rolling window and says how long the next one waits', () => {
    const b = new CallBudget(3, 60_000);
    expect(b.waitMs(0)).toBe(0);
    b.record(0);
    b.record(10_000);
    expect(b.waitMs(10_000)).toBe(0);
    b.record(20_000);
    expect(b.waitMs(20_000)).toBe(40_000); // the oldest call (t=0) leaves the window at 60 000
    expect(b.waitMs(60_000)).toBe(0);
    expect(b.used(60_000)).toBe(2);
    b.reset();
    expect(b.used(0)).toBe(0);
  });
});

describe('runEnrichment over the live port', () => {
  it('sends {title, description, text, model} per finding, one at a time, writes the recorded summary and a 500 ms gap follows each but the last', async () => {
    api = installFetchMock([ok()]);
    const h = harness([target(1), target(2)]);
    const r = await runEnrichment(h.opts());
    expect(api.callsTo('POST', PATH).map((c) => c.body)).toEqual([
      { title: 'Synthetic finding 1', description: 'Synthetic description 1', text: 'Synthetic remediation step one of finding 1\nSynthetic step two', model: 'gemini-2.5-flash' },
      { title: 'Synthetic finding 2', description: 'Synthetic description 2', text: 'Synthetic remediation step one of finding 2\nSynthetic step two', model: 'gemini-2.5-flash' },
    ]);
    const summary = (fixture('ai.summarize.ok').body as { summary: string }).summary;
    expect(h.applied).toEqual([
      ['SYN-001', summary],
      ['SYN-002', summary],
    ]);
    expect(r).toMatchObject({ enriched: ['SYN-001', 'SYN-002'], skipped: [], stopped: null, cancelled: false, done: 2, total: 2 });
    expect(h.sleeps).toEqual([500]);
    expect(h.progress.at(-1)).toMatchObject({ done: 2, total: 2, enriched: 2 });
  });

  it('sends the model picked in the menu; no model key when none is set', async () => {
    api = installFetchMock([ok()]);
    await runEnrichment(harness([target(1)]).opts({ model: 'gemini-2.5-pro' }));
    expect((api.callsTo('POST', PATH)[0]?.body as { model?: string }).model).toBe('gemini-2.5-pro');
    clearEnrichCache();
    await runEnrichment(harness([target(1)]).opts({ model: '' }));
    expect(api.callsTo('POST', PATH)[1]?.body).not.toHaveProperty('model');
  });

  it('a 429 is retried after 3 s, 6 s, 9 s (legacy steps) and succeeds on the last retry', async () => {
    api = installFetchMock([limited({ times: 3 }), ok()]);
    const h = harness([target(1)]);
    const r = await runEnrichment(h.opts());
    expect(api.callsTo('POST', PATH)).toHaveLength(4);
    expect(h.sleeps).toEqual([3000, 6000, 9000]);
    expect(r.enriched).toEqual(['SYN-001']);
    expect(h.progress.filter((p) => p.wait?.kind === 'retry').map((p) => p.wait)).toEqual([
      { kind: 'retry', seconds: 3, attempt: 1, of: 3 },
      { kind: 'retry', seconds: 6, attempt: 2, of: 3 },
      { kind: 'retry', seconds: 9, attempt: 3, of: 3 },
    ]);
    expect(h.progress.at(-1)?.wait).toBeUndefined();
  });

  it('a 502 (model failed, or ALL models rate limited) is retried like a 429; after the retries the run stops and keeps what it did', async () => {
    api = installFetchMock([ok({ times: 1 }), upstream()]);
    const h = harness([target(1), target(2), target(3)]);
    const r = await runEnrichment(h.opts());
    expect(r.enriched).toEqual(['SYN-001']);
    expect(r.stopped).toBe('upstream');
    expect(r.done).toBe(1);
    // finding 2: 1 call + 3 retries; finding 3 is never attempted
    expect(api.callsTo('POST', PATH)).toHaveLength(1 + 4);
    expect(h.sleeps).toEqual([500, 3000, 6000, 9000]);
  });

  it('backoff is real time: nothing is sent during the wait (fake timers, real abortable sleep)', async () => {
    vi.useFakeTimers();
    api = installFetchMock([limited({ times: 1 }), ok()]);
    const h = harness([target(1)]);
    const run = runEnrichment(h.opts({ sleep: abortableSleep }));
    await vi.advanceTimersByTimeAsync(2900);
    expect(api.callsTo('POST', PATH)).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(api.callsTo('POST', PATH)).toHaveLength(2);
    expect((await run).enriched).toEqual(['SYN-001']);
  });

  it('501 (no key on the server) ends the run at once with `notConfigured`, no retry', async () => {
    api = installFetchMock([post('ai.summarize.501')]);
    const h = harness([target(1), target(2)]);
    const r = await runEnrichment(h.opts());
    expect(r).toMatchObject({ enriched: [], stopped: 'notConfigured', done: 0 });
    expect(api.callsTo('POST', PATH)).toHaveLength(1);
    expect(h.sleeps).toEqual([]);
  });

  it('a 400 for one finding skips just that finding and the run goes on', async () => {
    api = installFetchMock([post('ai.summarize.400', { times: 1 }), ok()]);
    const h = harness([target(1), target(2)]);
    const r = await runEnrichment(h.opts());
    expect(r).toMatchObject({ enriched: ['SYN-002'], skipped: ['SYN-001'], stopped: null, done: 2 });
  });

  it('a network failure ends the run (it would repeat for every finding)', async () => {
    api = installFetchMock([{ method: 'POST', url: PATH, networkError: true }]);
    const r = await runEnrichment(harness([target(1), target(2)]).opts());
    expect(r.stopped).toBe('network');
    expect(api.callsTo('POST', PATH)).toHaveLength(1);
  });

  it('Stop aborts the request in flight: nothing is written for it, the signal reached fetch', async () => {
    api = installFetchMock([ok({ delayMs: 50 })]);
    const h = harness([target(1), target(2)]);
    let seen: AbortSignal | undefined;
    const run = runEnrichment(
      h.opts({
        summarize: (_input, signal) => {
          seen = signal;
          return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }))));
        },
      }),
    );
    await Promise.resolve();
    h.ctl.abort();
    const r = await run;
    expect(seen?.aborted).toBe(true);
    expect(r).toMatchObject({ enriched: [], cancelled: true, stopped: null });
    expect(h.applied).toEqual([]);
  });

  it('a result that arrives after Stop is dropped (the mock port ignores the signal)', async () => {
    const h = harness([target(1), target(2)]);
    const run = runEnrichment(
      h.opts({
        summarize: () => {
          h.ctl.abort();
          return Promise.resolve('late summary');
        },
      }),
    );
    expect(await run).toMatchObject({ enriched: [], cancelled: true });
    expect(h.applied).toEqual([]);
  });

  it('Stop during the gap or a backoff ends the run without another request', async () => {
    api = installFetchMock([ok()]);
    const h = harness([target(1), target(2)]);
    const r = await runEnrichment(h.opts({ sleep: (ms) => (h.sleeps.push(ms), h.ctl.abort(), Promise.resolve()) }));
    expect(r).toMatchObject({ enriched: ['SYN-001'], cancelled: true, done: 1 });
    expect(api.callsTo('POST', PATH)).toHaveLength(1);
  });

  it('a per-finding cache: the same title / model / text is never sent twice, not even by a second run', async () => {
    api = installFetchMock([ok()]);
    await runEnrichment(harness([target(1)]).opts());
    const again = harness([target(1)]);
    await runEnrichment(again.opts());
    expect(api.callsTo('POST', PATH)).toHaveLength(1);
    expect(again.applied).toHaveLength(1);
    // another model is another key
    await runEnrichment(harness([target(1)]).opts({ model: 'gemini-2.5-pro' }));
    expect(api.callsTo('POST', PATH)).toHaveLength(2);
    expect(enrichCacheKey('t', 'm', 'x'.repeat(300))).toBe(`t|m|${'x'.repeat(200)}`);
  });

  it('the calls-per-minute budget makes the loop wait (and records every attempt, retries included)', async () => {
    api = installFetchMock([ok()]);
    let clock = 0;
    const budget = new CallBudget(2, 60_000);
    const h = harness([target(1), target(2), target(3)]);
    const r = await runEnrichment(
      h.opts({
        budget,
        now: () => clock,
        sleep: (ms) => {
          h.sleeps.push(ms);
          clock += ms;
          return Promise.resolve();
        },
      }),
    );
    expect(r.enriched).toEqual(['SYN-001', 'SYN-002', 'SYN-003']);
    // gaps of 500 between findings, then the third has to wait for the window to free a slot
    expect(h.sleeps).toEqual([500, 500, 59_000]);
    expect(h.progress.some((p) => p.wait?.kind === 'throttle' && p.wait.seconds === 59)).toBe(true);
    expect(budget.used(clock)).toBe(2);
  });

  it('writes nothing when `apply` says the finding changed meanwhile', async () => {
    api = installFetchMock([ok()]);
    const h = harness([target(1)]);
    const r = await runEnrichment(h.opts({ apply: () => false }));
    expect(r).toMatchObject({ enriched: [], skipped: ['SYN-001'] });
  });

  it('an empty summary is not written', async () => {
    api = installFetchMock([{ method: 'POST', url: PATH, body: { summary: '   ', model: 'gemini-2.5-flash' } }]);
    const h = harness([target(1)]);
    const r = await runEnrichment(h.opts());
    expect(r.enriched).toEqual([]);
    expect(h.applied).toEqual([]);
  });
});

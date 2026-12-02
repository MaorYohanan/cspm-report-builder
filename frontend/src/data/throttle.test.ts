import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../api/errors';
import { mapLimited, runThrottled, toBulkOutcome } from './throttle';

const err = (status: number, kind: ApiError['kind']) => new ApiError({ status, kind, message: `HTTP ${status}` });
const noGap = { gapMs: 0 } as const;

describe('runThrottled (bulk writes)', () => {
  it('runs one request at a time, in order, with the gap between requests (not after the last)', async () => {
    const order: string[] = [];
    let inFlight = 0;
    let maxInFlight = 0;
    const sleep = vi.fn(() => Promise.resolve());
    const res = await runThrottled(
      ['a', 'b', 'c'],
      async (x) => {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await Promise.resolve();
        order.push(x);
        inFlight -= 1;
        return x.toUpperCase();
      },
      { gapMs: 50, sleep },
    );
    expect(order).toEqual(['a', 'b', 'c']);
    expect(maxInFlight).toBe(1);
    expect(sleep).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(50);
    expect(res.done.map((d) => d.result)).toEqual(['A', 'B', 'C']);
    expect(res.stopped).toBeNull();
    expect(res.remaining).toEqual([]);
  });

  it('a 429 STOPS the run: the item that hit it is failed, the rest is `remaining`', async () => {
    const calls: number[] = [];
    const res = await runThrottled(
      [1, 2, 3, 4, 5],
      (n) => {
        calls.push(n);
        return n === 3 ? Promise.reject(err(429, 'rateLimit')) : Promise.resolve(n);
      },
      noGap,
    );
    expect(calls).toEqual([1, 2, 3]);
    expect(res.done.map((d) => d.item)).toEqual([1, 2]);
    expect(res.failed.map((f) => f.item)).toEqual([3]);
    expect(res.stopped?.kind).toBe('rateLimit');
    expect(res.remaining).toEqual([4, 5]);
    expect(toBulkOutcome(res)).toMatchObject({ done: [1, 2], remaining: [4, 5], cancelled: false });
  });

  it.each([['forbidden', 403], ['unauthorized', 401], ['network', 0], ['server', 500]] as const)('%s also stops the run (the next request would fail the same way)', async (kind, status) => {
    const res = await runThrottled([1, 2, 3], (n) => (n === 2 ? Promise.reject(err(status, kind)) : Promise.resolve(n)), noGap);
    expect(res.stopped?.kind).toBe(kind);
    expect(res.remaining).toEqual([3]);
  });

  it('a per-item failure (400 / 404 / 409) is isolated: the run goes on', async () => {
    const res = await runThrottled(
      [1, 2, 3, 4],
      (n) => (n === 1 ? Promise.reject(err(400, 'validation')) : n === 3 ? Promise.reject(err(404, 'notFound')) : Promise.resolve(n)),
      noGap,
    );
    expect(res.done.map((d) => d.item)).toEqual([2, 4]);
    expect(res.failed.map((f) => [f.item, f.error.kind])).toEqual([[1, 'validation'], [3, 'notFound']]);
    expect(res.stopped).toBeNull();
    expect(res.remaining).toEqual([]);
  });

  it('reports progress after every item and can be cancelled between two requests', async () => {
    const progress: Array<[number, number]> = [];
    const ctl = new AbortController();
    const res = await runThrottled(
      [1, 2, 3, 4],
      (n) => {
        if (n === 2) ctl.abort();
        return Promise.resolve(n);
      },
      { ...noGap, signal: ctl.signal, onProgress: (h, t) => progress.push([h, t]) },
    );
    expect(progress).toEqual([[1, 4], [2, 4]]);
    expect(res.cancelled).toBe(true);
    expect(res.done.map((d) => d.item)).toEqual([1, 2]);
    expect(res.remaining).toEqual([3, 4]);
  });

  it('a non-ApiError is a bug and propagates', async () => {
    await expect(runThrottled([1], () => Promise.reject(new Error('boom')), noGap)).rejects.toThrow('boom');
  });
});

describe('mapLimited (bounded-concurrency reads)', () => {
  it('never has more than `limit` requests in flight and returns the results in input order', async () => {
    let inFlight = 0;
    let max = 0;
    const out = await mapLimited(Array.from({ length: 10 }, (_, i) => i), 4, async (i) => {
      inFlight += 1;
      max = Math.max(max, inFlight);
      await new Promise((r) => setTimeout(r, 5 - (i % 3)));
      inFlight -= 1;
      return i * 2;
    });
    expect(max).toBe(4);
    expect(out.map((s) => (s?.ok ? s.value : null))).toEqual([0, 2, 4, 6, 8, 10, 12, 14, 16, 18]);
  });

  it('isolates a failing item and keeps the others', async () => {
    const out = await mapLimited(['a', 'b', 'c'], 2, (x) => (x === 'b' ? Promise.reject(err(500, 'server')) : Promise.resolve(x)));
    expect(out[0]).toEqual({ ok: true, value: 'a' });
    expect(out[1]).toMatchObject({ ok: false, error: { kind: 'server' } });
    expect(out[2]).toEqual({ ok: true, value: 'c' });
  });

  it('an empty list is fine and a non-ApiError propagates', async () => {
    expect(await mapLimited([], 4, () => Promise.resolve(1))).toEqual([]);
    await expect(mapLimited([1], 4, () => Promise.reject(new Error('bug')))).rejects.toThrow('bug');
  });

  it('stops starting new items once the signal is aborted', async () => {
    const ctl = new AbortController();
    const started: number[] = [];
    const out = await mapLimited([1, 2, 3, 4], 1, (n) => {
      started.push(n);
      if (n === 2) ctl.abort();
      return Promise.resolve(n);
    }, ctl.signal);
    expect(started).toEqual([1, 2]);
    expect(out[2]).toBeUndefined();
  });
});

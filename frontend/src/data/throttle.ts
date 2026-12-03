import { isApiError, type ApiError, type ApiErrorKind } from '../api/errors';
import { CallBudget } from './aiEnrich';

/**
 * Bulk writes of the governance / library screens (delete files, toggle rules, remove memory entries): the API has no bulk calls and the
 * server allows 30 mutating requests per 60 s per IP (HTTP 429 after that, and every other write of the app counts too). So a bulk action is
 * a loop of single requests, ONE AT A TIME with a short gap, that
 *  - isolates a per-item failure (a 400 for one rule, a 404 for a file that is already gone) and goes on, and
 *  - STOPS at a failure that will repeat for every following item (429, 403, 401, no network, 5xx) and reports what is left, so the screen can
 *    say "done N, M left" and offer to continue once the user has waited.
 * A non-ApiError thrown by the worker is a bug and propagates.
 */

/** Pause between two requests of a run (ms). */
export const BULK_GAP_MS = 120;

/** A failure of one of these kinds ends the run: the next request would fail the same way. */
export const STOP_KINDS: ReadonlySet<ApiErrorKind> = new Set<ApiErrorKind>(['rateLimit', 'forbidden', 'unauthorized', 'network', 'server']);

export interface ThrottleOptions {
  /** Pause between two requests; default `BULK_GAP_MS`. 0 = none (tests). */
  gapMs?: number;
  /** Called after every item (handled or failed) with the number handled so far and the total. */
  onProgress?: (handled: number, total: number) => void;
  /** Cancels the run between two requests (the item in flight finishes). */
  signal?: AbortSignal;
  /** Test hook. */
  sleep?: (ms: number) => Promise<void>;
}

export interface ThrottleResult<I, R> {
  done: Array<{ item: I; result: R }>;
  /** Items whose request failed with an error that does not repeat (validation, notFound, conflict ...). */
  failed: Array<{ item: I; error: ApiError }>;
  /** The error that stopped the run (kind in `STOP_KINDS`), or null. */
  stopped: ApiError | null;
  /** Items never attempted because the run stopped or was cancelled (the item that raised `stopped` is NOT in here: it is in `failed`). */
  remaining: I[];
  /** The run was cancelled through `signal`. */
  cancelled: boolean;
}

const defaultSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export async function runThrottled<I, R>(items: readonly I[], worker: (item: I) => Promise<R>, options: ThrottleOptions = {}): Promise<ThrottleResult<I, R>> {
  const { gapMs = BULK_GAP_MS, onProgress, signal, sleep = defaultSleep } = options;
  const result: ThrottleResult<I, R> = { done: [], failed: [], stopped: null, remaining: [], cancelled: false };
  for (let i = 0; i < items.length; i += 1) {
    if (signal?.aborted) {
      result.cancelled = true;
      result.remaining = items.slice(i);
      break;
    }
    const item = items[i] as I;
    try {
      result.done.push({ item, result: await worker(item) });
    } catch (e) {
      if (!isApiError(e)) throw e;
      result.failed.push({ item, error: e });
      if (STOP_KINDS.has(e.kind)) {
        result.stopped = e;
        result.remaining = items.slice(i + 1);
        onProgress?.(i + 1, items.length);
        break;
      }
    }
    onProgress?.(i + 1, items.length);
    if (gapMs > 0 && i < items.length - 1) await sleep(gapMs);
  }
  return result;
}

/**
 * Bounded-concurrency map for READS (the cross-product memory read): at most `limit` workers in flight, results in input order, each outcome
 * isolated (`{ok: true, value}` or `{ok: false, error}`), never rejects for an ApiError. Stops starting new items when `signal` aborts.
 */
export type Settled<R> = { ok: true; value: R } | { ok: false; error: ApiError };

export async function mapLimited<I, R>(items: readonly I[], limit: number, worker: (item: I) => Promise<R>, signal?: AbortSignal): Promise<Array<Settled<R> | undefined>> {
  const out: Array<Settled<R> | undefined> = new Array<Settled<R> | undefined>(items.length).fill(undefined);
  let next = 0;
  const lane = async (): Promise<void> => {
    while (next < items.length && !signal?.aborted) {
      const index = next;
      next += 1;
      try {
        out[index] = { ok: true, value: await worker(items[index] as I) };
      } catch (e) {
        if (!isApiError(e)) {
          if (signal?.aborted) return; // an aborted fetch rejects with an AbortError: the query is being cancelled
          throw e;
        }
        out[index] = { ok: false, error: e };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, lane));
  return out;
}

/**
 * The app-wide budget of MUTATING requests (POST / PUT / PATCH / DELETE): the server counts 30 per 60 s per IP across every route (`app.py` limiter), and the
 * Wiz import alone sends a POST per fetch (11 for one bulk run). One module-level instance, so two screens cannot both think they have the whole minute.
 * The cap is lower than the server's so a few memory writes, version saves and AI calls of the user still fit. `acquire` waits for a slot and records it; after
 * a 429 call `saturate()`. Reads (GET) never use it. It only knows about the callers that go through it: other writers still count on the server.
 */
export const MUTATE_MAX_PER_MINUTE = 24;
export const MUTATE_WINDOW_MS = 60_000;
export const mutateBudget = new CallBudget(MUTATE_MAX_PER_MINUTE, MUTATE_WINDOW_MS);

/** What a bulk action of a hook reports to its screen (`I` = the item type the screen passed in). */
export interface BulkOutcome<I> {
  done: I[];
  failed: Array<{ item: I; error: ApiError }>;
  /** The error that ended the run early (429 / 403 / network / 5xx); null when every item was attempted. */
  stopped: ApiError | null;
  /** Never attempted: the run stopped (or was cancelled) before them. Offer "continue" with exactly these. */
  remaining: I[];
  cancelled: boolean;
}

export const toBulkOutcome = <I, R>(r: ThrottleResult<I, R>): BulkOutcome<I> => ({ done: r.done.map((d) => d.item), failed: r.failed, stopped: r.stopped, remaining: r.remaining, cancelled: r.cancelled });

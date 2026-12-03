import type { AiIssue } from '../api/serverErrors';
import { aiIssue } from '../api/serverErrors';
import type { AiRemediationInput } from './report/ports';

/**
 * AI remediation ENRICHMENT engine (package E; legacy `enrichFindingsWithAiSummaries` + `fetchRemediationSummary`, wizi.js 2421-2562).
 * Pure async logic, no React and no network of its own: the caller passes the AI port call and a `apply` function that writes into the
 * report, so the loop is testable with fake timers and a fetch mock, and mock mode runs the very same code as live mode.
 *
 * What it guards (risk R8: privacy / cost / rate):
 *  - SKIP rules (`isEnrichCandidate` + the workspace's `enrichable`): nothing to summarise (no recs, a single generic placeholder rec, or text shorter than
 *    30 characters without a description) and findings that already start with the robot mark are never sent.
 *  - ONE request at a time with a 500 ms gap (legacy), per-finding progress, abortable at any moment (Stop aborts the request in flight).
 *  - 429 / 502 BACKOFF: up to 3 retries, waiting 3 s, 6 s, 9 s (legacy `(retries + 1) * 3000`). Anything else that repeats for every
 *    finding (501, 403, network) ends the run; a 400 for one finding skips just that finding.
 *  - A client-side BUDGET of `ENRICH_MAX_PER_MINUTE` calls per rolling minute. The server allows 30 mutating requests per 60 s per IP and
 *    counts AI calls, memory writes and version saves together, so the engine leaves the rest of the budget to the user's other actions.
 *  - A per-finding CACHE (legacy key: title | model | first 200 characters of the recs), so a repeat of the same text is never re-sent.
 */

export const ENRICH_MAX_PER_MINUTE = 20;
export const ENRICH_WINDOW_MS = 60_000;
export const ENRICH_GAP_MS = 500;
export const ENRICH_RETRY_STEP_MS = 3_000;
export const ENRICH_MAX_RETRIES = 3;
/** The legacy marker: an enriched finding's first recommendation starts with it. */
export const ENRICH_MARK = '\u{1F916}';
/** Legacy skip rule: text shorter than this (and no description) is not worth a request. */
export const ENRICH_MIN_TEXT = 30;

/* ------------------------------------------------------------------ eligibility */
export interface EnrichSource {
  recommendations: readonly string[];
  description?: string | undefined;
}

/**
 * A finding the enrichment may send (legacy: wizi.js 2483-2488 + fetchRemediationSummary 2423). The one rule that needs the Hebrew generic
 * placeholder rec ("a single rec that starts with the generic `treat the finding` line") lives in `screens/report/_parts/model.ts`
 * (`enrichable`); the workspace hook applies both.
 */
export function isEnrichCandidate(f: EnrichSource): boolean {
  const recs = f.recommendations;
  if (recs.length === 0) return false;
  if ((recs[0] ?? '').startsWith(ENRICH_MARK)) return false;
  const text = recs.join('\n');
  if (text.length < ENRICH_MIN_TEXT && !(f.description ?? '').trim()) return false;
  return true;
}

/** `recs` with the summary unshifted, the way legacy does it (`'🤖 ' + summary`). */
export const withSummary = (recs: readonly string[], summary: string): string[] => [`${ENRICH_MARK} ${summary}`, ...recs];

/* ------------------------------------------------------------------ the shared call budget */
/**
 * Rolling-window budget of AI calls. One module-level instance (`aiBudget`) is shared by every run and by the per-field improver, so
 * two runs (or a run plus a few "improve wording" clicks) still stay under the cap. `waitMs` says how long the NEXT call must wait.
 */
export class CallBudget {
  private stamps: number[] = [];
  constructor(
    private readonly max: number = ENRICH_MAX_PER_MINUTE,
    private readonly windowMs: number = ENRICH_WINDOW_MS,
  ) {}
  private prune(now: number): void {
    this.stamps = this.stamps.filter((s) => now - s < this.windowMs);
  }
  record(now: number = Date.now()): void {
    this.prune(now);
    this.stamps.push(now);
  }
  /** 0 when a call may go out now, else the pause until the oldest call of the window leaves it. */
  waitMs(now: number = Date.now()): number {
    this.prune(now);
    if (this.stamps.length < this.max) return 0;
    const oldest = this.stamps[this.stamps.length - this.max] as number;
    return Math.max(0, oldest + this.windowMs - now);
  }
  used(now: number = Date.now()): number {
    this.prune(now);
    return this.stamps.length;
  }
  reset(): void {
    this.stamps = [];
  }
  /** The server just answered 429: whatever this count says, the window is full as of `now` (the next call waits until the oldest stamp leaves it). */
  saturate(now: number = Date.now()): void {
    this.prune(now);
    while (this.stamps.length < this.max) this.stamps.push(now);
  }
  /**
   * Waits until a call may go out, then RECORDS it, so callers cannot race past the cap. Resolves with the milliseconds waited (0 = no wait).
   * Rejects with an `AbortError` when `signal` aborts while waiting (nothing is recorded then). `onWait(ms)` fires before each pause (a "waiting" notice).
   */
  async acquire(opts: { signal?: AbortSignal; onWait?: (ms: number) => void; sleep?: (ms: number, signal: AbortSignal) => Promise<void>; now?: () => number } = {}): Promise<number> {
    const now = opts.now ?? Date.now;
    const sleep = opts.sleep ?? abortableSleep;
    const never = new AbortController().signal;
    let waited = 0;
    for (;;) {
      if (opts.signal?.aborted) throw abortError();
      const wait = this.waitMs(now());
      if (wait === 0) {
        this.record(now());
        return waited;
      }
      opts.onWait?.(wait);
      await sleep(wait, opts.signal ?? never);
      waited += wait;
    }
  }
}

const abortError = (): Error => Object.assign(new Error('Aborted'), { name: 'AbortError' });

export const aiBudget = new CallBudget();

/* ------------------------------------------------------------------ per-finding cache */
const summaryCache = new Map<string, string>();
export const enrichCacheKey = (title: string, model: string, recsText: string): string => `${title}|${model}|${recsText.slice(0, 200)}`;
export const clearEnrichCache = (): void => summaryCache.clear();

/* ------------------------------------------------------------------ the loop */
export interface EnrichTarget extends EnrichSource {
  id: string;
  title: string;
}

export interface EnrichWait {
  kind: 'throttle' | 'retry';
  /** Whole seconds the engine is about to wait. */
  seconds: number;
  /** `retry` only: which retry (1-based) and how many there are. */
  attempt?: number;
  of?: number;
}

export interface EnrichProgress {
  done: number;
  total: number;
  enriched: number;
  /** Set while the engine is pausing (throttle or backoff); cleared when the next request goes out. */
  wait?: EnrichWait | undefined;
}

export interface EnrichOptions {
  targets: readonly EnrichTarget[];
  summarize: (input: AiRemediationInput, signal: AbortSignal) => Promise<string>;
  model: string;
  signal: AbortSignal;
  /** Writes one summary into the report. Returns false when the finding changed meanwhile and nothing was written. */
  apply: (target: EnrichTarget, summary: string) => boolean;
  onProgress?: (p: EnrichProgress) => void;
  budget?: CallBudget;
  gapMs?: number;
  retryStepMs?: number;
  maxRetries?: number;
  /** Abortable pause. Test hook; the default is a `setTimeout` that ends early on abort. */
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  now?: () => number;
}

export interface EnrichResult {
  /** Ids whose summary was written. */
  enriched: string[];
  /** Ids the server refused for their own content (400) or that returned no summary: left as they were. */
  skipped: string[];
  /** The failure that ended the run (501, 403, network, 429/502 after the retries ...), or null. */
  stopped: AiIssue | null;
  cancelled: boolean;
  /** Findings looked at (the progress counter). */
  done: number;
  total: number;
}

export const abortableSleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      window.clearTimeout(id);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const id = window.setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });

export async function runEnrichment(opts: EnrichOptions): Promise<EnrichResult> {
  const { targets, summarize, model, signal, apply, onProgress } = opts;
  const budget = opts.budget ?? aiBudget;
  const gapMs = opts.gapMs ?? ENRICH_GAP_MS;
  const retryStepMs = opts.retryStepMs ?? ENRICH_RETRY_STEP_MS;
  const maxRetries = opts.maxRetries ?? ENRICH_MAX_RETRIES;
  const sleep = opts.sleep ?? abortableSleep;
  const now = opts.now ?? Date.now;
  const result: EnrichResult = { enriched: [], skipped: [], stopped: null, cancelled: false, done: 0, total: targets.length };
  const report = (wait?: EnrichWait) => onProgress?.({ done: result.done, total: result.total, enriched: result.enriched.length, ...(wait ? { wait } : {}) });
  report();

  /** One finding: the summary, or null (no summary / skipped); sets `result.stopped` / `result.cancelled` when the run must end. */
  const summaryFor = async (target: EnrichTarget): Promise<string | null> => {
    const text = target.recommendations.join('\n');
    const key = enrichCacheKey(target.title, model, text);
    const cached = summaryCache.get(key);
    if (cached) return cached;
    let attempt = 0;
    for (;;) {
      const wait = budget.waitMs(now());
      if (wait > 0) {
        report({ kind: 'throttle', seconds: Math.ceil(wait / 1000) });
        await sleep(wait, signal);
        if (signal.aborted) return null;
        report();
        continue; // re-check: another run may have used the freed slot
      }
      if (signal.aborted) return null;
      budget.record(now());
      try {
        const summary = (await summarize({ title: target.title, description: target.description ?? '', text, ...(model ? { model } : {}) }, signal)).trim();
        if (signal.aborted) return null;
        if (summary) summaryCache.set(key, summary);
        return summary || null;
      } catch (e) {
        if (signal.aborted) return null;
        const issue = aiIssue(e);
        if (issue === 'aborted') return null;
        if ((issue === 'rateLimit' || issue === 'upstream') && attempt < maxRetries) {
          const ms = (attempt + 1) * retryStepMs;
          report({ kind: 'retry', seconds: Math.ceil(ms / 1000), attempt: attempt + 1, of: maxRetries });
          await sleep(ms, signal);
          if (signal.aborted) return null;
          report();
          attempt += 1;
          continue;
        }
        if (issue === 'invalid') {
          result.skipped.push(target.id);
          return null;
        }
        result.stopped = issue;
        return null;
      }
    }
  };

  for (const [i, target] of targets.entries()) {
    if (signal.aborted) break;
    const summary = await summaryFor(target);
    if (signal.aborted) break;
    if (result.stopped) break;
    if (summary) {
      if (apply(target, summary)) result.enriched.push(target.id);
      else result.skipped.push(target.id);
    } else if (!result.skipped.includes(target.id)) result.skipped.push(target.id);
    result.done = i + 1;
    report();
    if (i < targets.length - 1) await sleep(gapMs, signal);
  }
  result.cancelled = signal.aborted;
  return result;
}

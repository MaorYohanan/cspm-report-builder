import { useMemo } from 'react';
import { create } from 'zustand';
import { adaptScanStatus } from '../api/adapters';
import type { ScanProgress } from '../api/domain';
import { startScan } from '../api/endpoints';
import { invalidate } from '../api/queryKeys';
import { useApiClient, useApiMutation } from '../api/queryClient';
import { versionKey } from '../lib/versioning';
import { readyResult, type DataResult } from './result';

/**
 * SCANS domain (live): start a Wiz scan of a product and follow its background job.
 *
 * What the API gives (backend/routes/pipeline.py): `POST /api/pipeline/<id>/start-scan` (editor) creates a Major DRAFT at once and
 * answers 202 `{snapshot_id, version, status}`; `GET .../scan-status/<snapshot_id>` is polled until `done` / `error`. There is NO
 * scan history table and no cancel route. So the "history" of a product's Scans tab is the scans started from THIS browser tab
 * (kept here, in memory), and the only way out of a running scan is "Close in background": the job keeps running on the server and
 * this module keeps polling it (`ScanJobsHost`), announcing the end with a toast. A finished scan never moves the pipeline status
 * (only a publish does).
 *
 * The mock screens keep driving their simulated scans from the products store; this module is client session state plus ONE
 * write, so it behaves the same in both data modes (only the live scan dialog ever calls `actions.start`).
 */

/** `timeout`: the 10-minute polling cap of the legacy UI was reached, the job's fate is unknown (look at the product's versions). */
export type LiveScanPhase = 'running' | 'done' | 'failed' | 'timeout';

export interface LiveScanJob {
  /** `<productId>#<snapshotId>`. */
  key: string;
  productId: string;
  productName: string;
  snapshotId: number;
  /** The Major draft the scan created, as a version KEY (`lib/versioning.ts`): `2.0`, or `dev@2.0` when the scan covered an environment. Display it with `versionText`. */
  version: string;
  /** Client clock instant of the start. */
  startedAt: string;
  subscriptionIds: string[];
  phase: LiveScanPhase;
  /** The last status answer (aggregate done / total, findings, rules, unmatched memory). Null before the first answer. */
  progress: ScanProgress | null;
  /** How many dialogs currently show this job. At 0 the end of the scan is announced by a toast. */
  viewers: number;
}

/**
 * Polling schedule. Quick at first (a scan is usually minutes long), calmer after, and a cap (legacy: 10 minutes) after which we stop
 * waiting. A mutable object only so tests can shrink the delays; the app never writes to it.
 */
export const SCAN_POLL = { fastMs: 2_000, midMs: 4_000, slowMs: 8_000, capMs: 10 * 60_000 };

/** Delay before the next status poll, by how many answers (or failures) came back so far. */
export function scanPollDelay(attempts: number): number {
  return attempts < 5 ? SCAN_POLL.fastMs : attempts < 20 ? SCAN_POLL.midMs : SCAN_POLL.slowMs;
}

export const scanKey = (productId: string, snapshotId: number): string => `${productId}#${snapshotId}`;

interface ScanJobsState {
  jobs: LiveScanJob[];
  add: (job: LiveScanJob) => void;
  patch: (key: string, patch: Partial<LiveScanJob>) => void;
  watch: (key: string) => void;
  unwatch: (key: string) => void;
  clear: () => void;
}

const update = (jobs: LiveScanJob[], key: string, fn: (j: LiveScanJob) => LiveScanJob): LiveScanJob[] => jobs.map((j) => (j.key === key ? fn(j) : j));

/** In-memory (never persisted: a reload forgets the list, the drafts themselves live on the server). */
export const useScanJobsStore = create<ScanJobsState>((set) => ({
  jobs: [],
  add: (job) => set((s) => ({ jobs: [job, ...s.jobs.filter((j) => j.key !== job.key)] })),
  patch: (key, patch) => set((s) => ({ jobs: update(s.jobs, key, (j) => ({ ...j, ...patch })) })),
  watch: (key) => set((s) => ({ jobs: update(s.jobs, key, (j) => ({ ...j, viewers: j.viewers + 1 })) })),
  unwatch: (key) => set((s) => ({ jobs: update(s.jobs, key, (j) => ({ ...j, viewers: Math.max(0, j.viewers - 1) })) })),
  clear: () => set({ jobs: [] }),
}));

export interface ScansActions {
  /**
   * Start a scan (editor). Registers the job so it is polled even after the dialog closes. Rejects with an ApiError:
   * `code: 'draft_exists'` (409), `kind: 'notConfigured'` (501, Wiz not set up), `validation` (400, not the product's
   * subscriptions), `notFound`, `rateLimit`, `network`.
   */
  start: (target: { id: string; name: string }, subscriptionIds: readonly string[], environment?: string) => Promise<LiveScanJob>;
}

export type ScansData = DataResult<LiveScanJob[]> & { actions: ScansActions };

/** The scans started from this tab, newest first (all products, or one). */
export function useScans(productId?: string): ScansData {
  const qc = useApiClient();
  const jobs = useScanJobsStore((s) => s.jobs);
  const add = useScanJobsStore((s) => s.add);
  const data = useMemo(() => (productId ? jobs.filter((j) => j.productId === productId) : jobs), [jobs, productId]);

  const mutation = useApiMutation({
    mutationFn: ({ id, subscriptionIds, environment }: { id: string; name: string; subscriptionIds: readonly string[]; environment: string }) =>
      startScan(id, { subscription_ids: [...subscriptionIds], ...(environment ? { environment } : {}) }),
    // A Major draft exists now: the versions list and the registry (draftExists) are stale. The pipeline status is NOT.
    onSuccess: (_res, { id }) => invalidate.scanChanged(qc, id),
  });
  const { mutateAsync } = mutation;

  const actions = useMemo<ScansActions>(
    () => ({
      start: async (target, subscriptionIds, environment = '') => {
        const res = await mutateAsync({ id: target.id, name: target.name, subscriptionIds, environment });
        const job: LiveScanJob = {
          key: scanKey(target.id, res.snapshot_id),
          productId: target.id,
          productName: target.name,
          snapshotId: res.snapshot_id,
          version: versionKey(res.environment ?? environment, res.version),
          startedAt: new Date().toISOString(),
          subscriptionIds: [...subscriptionIds],
          phase: 'running',
          progress: null,
          viewers: 0,
        };
        add(job);
        return job;
      },
    }),
    [mutateAsync, add],
  );
  return { ...readyResult(data), actions };
}

/** One tracked job by key (undefined when unknown). */
export function useScanJob(key: string | null): LiveScanJob | undefined {
  return useScanJobsStore((s) => (key ? s.jobs.find((j) => j.key === key) : undefined));
}

/** Pure: what a status answer does to a job. `done` / `error` end the polling. */
export function jobPatchFrom(raw: Parameters<typeof adaptScanStatus>[0]): { phase: 'running' | 'done' | 'failed'; progress: ScanProgress } {
  const progress = adaptScanStatus(raw);
  return { progress, phase: progress.phase === 'running' ? 'running' : progress.phase === 'done' ? 'done' : 'failed' };
}

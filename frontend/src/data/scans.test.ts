import { afterEach, describe, expect, it } from 'vitest';
import type { ScanStatusRaw } from '../api/types';
import { fixtureBody } from '../test/fixtures';
import { jobPatchFrom, scanKey, scanPollDelay, SCAN_POLL, useScanJobsStore, type LiveScanJob } from './scans';

const job = (over: Partial<LiveScanJob> = {}): LiveScanJob => ({
  key: scanKey('product-a', 31),
  productId: 'product-a',
  productName: 'Product A',
  snapshotId: 31,
  version: '2.0',
  startedAt: '2026-12-01T10:00:00.000Z',
  subscriptionIds: ['sub-001'],
  phase: 'running',
  progress: null,
  viewers: 0,
  ...over,
});

afterEach(() => useScanJobsStore.getState().clear());

describe('scan polling schedule', () => {
  it('is quick at first, then calmer, never faster again', () => {
    const delays = [0, 4, 5, 19, 20, 200].map(scanPollDelay);
    expect(delays).toEqual([SCAN_POLL.fastMs, SCAN_POLL.fastMs, SCAN_POLL.midMs, SCAN_POLL.midMs, SCAN_POLL.slowMs, SCAN_POLL.slowMs]);
    expect(SCAN_POLL.fastMs).toBeLessThan(SCAN_POLL.midMs);
    expect(SCAN_POLL.midMs).toBeLessThan(SCAN_POLL.slowMs);
    expect(SCAN_POLL.capMs).toBe(10 * 60_000); // the legacy cap
  });
});

describe('status answer -> job patch (recorded scan-status responses)', () => {
  const patch = (name: string) => jobPatchFrom(fixtureBody<ScanStatusRaw>(name));

  it('fetching keeps the job running with the aggregate progress', () => {
    expect(patch('scan-status.job-fetching')).toMatchObject({ phase: 'running', progress: { done: 4, total: 12 } });
  });
  it('done ends it and carries the findings, the rules feedback and the unmatched memory', () => {
    const p = patch('scan-status.job-done');
    expect(p.phase).toBe('done');
    expect(p.progress).toMatchObject({ findingsCount: 7, excludedByRules: 3, rulesLoadFailed: false, skippedRules: [] });
    expect(p.progress.unmatchedMemory.map((u) => u.title)).toEqual(['Example finding 009']);
  });
  it('error ends it as failed', () => {
    expect(patch('scan-status.db-error').phase).toBe('failed');
  });
});

describe('job store', () => {
  it('adds newest first, replaces the same scan, counts the dialogs that show a job', () => {
    const { add, watch, unwatch, patch } = useScanJobsStore.getState();
    add(job());
    add(job({ key: scanKey('product-b', 7), productId: 'product-b', snapshotId: 7 }));
    expect(useScanJobsStore.getState().jobs.map((j) => j.productId)).toEqual(['product-b', 'product-a']);
    add(job({ version: '3.0' }));
    expect(useScanJobsStore.getState().jobs).toHaveLength(2);
    watch(scanKey('product-a', 31));
    watch(scanKey('product-a', 31));
    unwatch(scanKey('product-a', 31));
    expect(useScanJobsStore.getState().jobs.find((j) => j.productId === 'product-a')?.viewers).toBe(1);
    unwatch(scanKey('product-a', 31));
    unwatch(scanKey('product-a', 31)); // never below zero
    expect(useScanJobsStore.getState().jobs.find((j) => j.productId === 'product-a')?.viewers).toBe(0);
    patch(scanKey('product-a', 31), { phase: 'done' });
    expect(useScanJobsStore.getState().jobs.find((j) => j.productId === 'product-a')?.phase).toBe('done');
  });
});

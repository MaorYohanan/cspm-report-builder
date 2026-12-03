import { describe, expect, it } from 'vitest';
import { buildSnapshot } from '../../lib/report/snapshot';
import type { StorageLike } from '../../lib/report/persistence';
import { createReportDocStore } from './store';

/**
 * R6 budgets at 3,000 findings (the largest report the legacy app was ever used with): ONE patch < 20 ms, snapshot + stringify
 * < 300 ms. Generous margins over the measured numbers (the CI box is shared); a regression to O(n^2) or a deep clone per patch
 * would blow through them by an order of magnitude.
 */
const N = 3000;

function rawFinding(i: number): Record<string, unknown> {
  const id = `CSPM-${String(i + 1).padStart(4, '0')}`;
  return {
    id,
    title: `Synthetic finding ${i + 1} with a reasonably long title to look like a real one`,
    severity: ['critical', 'high', 'medium', 'low', 'info'][i % 5],
    category: ['CSPM', 'EAPM', 'VULN', 'NEXP'][i % 4],
    description: `Description ${i}. `.repeat(40),
    impact: `Impact ${i}. `.repeat(20),
    technical: Array.from({ length: 6 }, (_, k) => `Resource ${k}: res-${i}-${k}`),
    policies: ['Policy: p-1', 'Policy: p-2'],
    recs: ['Step one of the fix', 'Step two of the fix', 'Step three of the fix'],
    priority: '',
    owner: `Owner ${i % 7}`,
    evidence: [],
    exception: { active: i % 9 === 0, reason: i % 9 === 0 ? 'Accepted' : '' },
    notes: [],
    _sourceSubscription: `sub-${i % 12}`,
    _ruleKey: `cloud-config|rule-${i % 200}`,
  };
}

function build() {
  const storage: StorageLike = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
  const store = createReportDocStore({ storage, target: null });
  store.getState().hydrate();
  store.getState().append(Array.from({ length: N }, (_, i) => rawFinding(i)));
  return store;
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;

describe(`performance with ${N} findings`, () => {
  it('one patch takes < 20 ms (median of 15)', () => {
    const store = build();
    expect(store.getState().findings).toHaveLength(N);
    const times: number[] = [];
    for (let i = 0; i < 15; i += 1) {
      const t0 = performance.now();
      store.getState().patchFindings([`CSPM-${String(1500 + i).padStart(4, '0')}`], { owner: `Edited ${i}` });
      times.push(performance.now() - t0);
    }
    store.getState().dispose();
    console.log(`[perf] patch median ${median(times).toFixed(2)} ms, max ${Math.max(...times).toFixed(2)} ms`);
    expect(median(times)).toBeLessThan(20);
  });

  it('buildSnapshot + JSON.stringify takes < 300 ms for every purpose that writes (median of 3)', () => {
    const store = build();
    const doc = store.getState();
    for (const purpose of ['autosave', 'version'] as const) {
      const times: number[] = [];
      let bytes = 0;
      for (let i = 0; i < 3; i += 1) {
        const t0 = performance.now();
        bytes = JSON.stringify(buildSnapshot(doc, purpose)).length;
        times.push(performance.now() - t0);
      }
      console.log(`[perf] ${purpose} snapshot+stringify median ${median(times).toFixed(1)} ms (${(bytes / 1e6).toFixed(1)} MB)`);
      expect(median(times), purpose).toBeLessThan(300);
    }
    store.getState().dispose();
  });

  it('append of 3,000 findings (normalise + uid + id repair) stays under 1 s', () => {
    const t0 = performance.now();
    build().getState().dispose();
    const ms = performance.now() - t0;
    console.log(`[perf] append ${N} ${ms.toFixed(0)} ms`);
    expect(ms).toBeLessThan(1000);
  });
});

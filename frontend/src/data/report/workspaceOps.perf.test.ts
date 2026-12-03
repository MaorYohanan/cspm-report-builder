import { describe, expect, it } from 'vitest';
import { EMPTY_FILTERS, applyFilters, sortRows } from '../../screens/report/_parts/model';
import type { StorageLike } from '../../lib/report/persistence';
import { createReportDocStore } from './store';
import { docToWork } from './workFinding';
import { createWorkspaceOps } from './workspaceOps';

/**
 * R6 for the Findings workspace on the LIVE document, 3,000 synthetic findings (a report the size of the biggest the legacy app
 * ever held). Budgets from the Phase 5 plan: one edit < 20 ms, snapshot + stringify < 300 ms, filter + sort < 100 ms. They are
 * generous (the box is shared): an O(n^2) step or a deep clone per edit would miss them by an order of magnitude.
 * An edit here = what the workspace does per keystroke-level action: the store write PLUS rebuilding the row view
 * (`findings.map(docToWork)`, unchanged findings come from the WeakMap cache).
 */
const N = 3000;
const IMG = 'data:image/png;base64,iVBORw0KGgo=';

const raw = (i: number): Record<string, unknown> => ({
  id: `CSPM-${String(i + 1).padStart(4, '0')}`,
  title: `Synthetic finding ${i + 1} with a reasonably long title to look like a real one`,
  severity: ['critical', 'high', 'medium', 'low', 'info'][i % 5],
  category: 'CSPM',
  description: `Description ${i}. `.repeat(40),
  impact: `Impact ${i}. `.repeat(20),
  technical: Array.from({ length: 6 }, (_, k) => `Resource ${k}: res-${i}-${k}`),
  policies: ['Policy: p-1'],
  recs: ['Step one', 'Step two'],
  owner: `Owner ${i % 7}`,
  priority: i % 3 === 0 ? 'בינונית (30–60 ימים)' : '',
  evidence: i % 50 === 0 ? [IMG] : [],
  exception: { active: i % 9 === 0, reason: i % 9 === 0 ? 'Accepted' : '' },
  notes: [],
  _ruleKey: `cloud-config|rule-${i % 200}`,
});

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
const time = (fn: () => void) => {
  const t0 = performance.now();
  fn();
  return performance.now() - t0;
};

function build() {
  const storage: StorageLike = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
  const store = createReportDocStore({ storage, target: null });
  store.getState().hydrate();
  store.getState().append(Array.from({ length: N }, (_, i) => raw(i)));
  const ops = createWorkspaceOps(store);
  const rows = () => store.getState().findings.map(docToWork);
  rows();
  return { store, ops, rows };
}

describe(`Findings workspace on the live document with ${N} findings`, () => {
  it('one edit (store write + row view) takes < 20 ms', () => {
    const { store, ops, rows } = build();
    expect(rows()).toHaveLength(N);
    const times: number[] = [];
    for (let i = 0; i < 15; i += 1) {
      times.push(
        time(() => {
          ops.patch([`CSPM-${String(1500 + i).padStart(4, '0')}`], { owner: `Edited ${i}`, priority: 'custom' });
          rows();
        }),
      );
    }
    store.getState().dispose();
    console.log(`[perf] edit + row view median ${median(times).toFixed(2)} ms, max ${Math.max(...times).toFixed(2)} ms`);
    expect(median(times)).toBeLessThan(20);
  });

  it('a bulk edit of all 3,000 findings in ONE write, and its undo, stay well under a second', () => {
    const { store, ops, rows } = build();
    const snapshot = rows();
    const all = snapshot.map((f) => f.id);
    const bulk = time(() => {
      ops.patchEach(all, (f) => ({ owner: 'Bulk Owner', priority: f.severity === 'critical' ? 'מיידי (0–7 ימים)' : f.priority }));
      rows();
    });
    const undo = time(() => {
      ops.replace(snapshot);
      rows();
    });
    console.log(`[perf] bulk edit 3000 ${bulk.toFixed(1)} ms, undo ${undo.toFixed(1)} ms`);
    expect(bulk).toBeLessThan(1000);
    expect(undo).toBeLessThan(1000);
    expect(store.getState().findings.every((f, i) => f === (snapshot[i] as { doc: unknown }).doc)).toBe(true);
    store.getState().dispose();
  });

  it('snapshot + JSON.stringify of the autosave takes < 300 ms', () => {
    const { store } = build();
    const times = [0, 1, 2].map(() => time(() => JSON.stringify(store.getState().snapshot('autosave'))));
    console.log(`[perf] autosave snapshot + stringify median ${median(times).toFixed(1)} ms`);
    expect(median(times)).toBeLessThan(300);
    store.getState().dispose();
  });

  it('filter + sort of the row view takes < 100 ms (search, owner, severity chip, priority / owner sort)', () => {
    const { store, rows } = build();
    const list = rows();
    const run = () => {
      const filtered = applyFilters(list, { ...EMPTY_FILTERS, query: 'finding 29', owner: 'Owner 3' });
      sortRows(filtered, [{ id: 'priority', desc: false }]);
      sortRows(applyFilters(list, { ...EMPTY_FILTERS, severities: ['critical', 'high'] }), [{ id: 'owner', desc: true }]);
      sortRows(list, [{ id: 'severity', desc: false }]);
    };
    run();
    const times = [0, 1, 2, 3, 4].map(() => time(run));
    console.log(`[perf] filter + sort (4 passes) median ${median(times).toFixed(1)} ms`);
    expect(median(times)).toBeLessThan(100);
    store.getState().dispose();
  });
});

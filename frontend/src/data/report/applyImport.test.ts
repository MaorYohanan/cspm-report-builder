import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS, type LegacySnapshot } from '../../lib/report/legacy';
import type { StorageLike } from '../../lib/report/persistence';
import { EMPTY_IMPORT_COUNTS, type ImportPlan } from '../../lib/wiz/types';
import { createReportDocStore, type ReportDocStore } from './store';

/*
 * `applyImport(plan)`: a whole Wiz import as ONE mutate (one rev bump, one autosave). Synthetic findings only.
 */
function memoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}

const meta = { client: 'Example Client', reportDate: '01/12/2026', reportVersion: '1.0', reportLang: 'he' };
const raw = (id: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({ id, title: `Example finding ${id}`, severity: 'high', category: 'CSPM', ...over });
const autosave = (findings: unknown[]): string => JSON.stringify({ version: 1, meta, findings });
const stored = (s: { data: Map<string, string> }): LegacySnapshot => JSON.parse(s.data.get(STORAGE_KEYS.autosave) ?? 'null') as LegacySnapshot;
const plan = (over: Partial<ImportPlan> = {}): ImportPlan => ({ path: 'bulk', replaceAll: false, created: [], updates: [], removedUids: [], counts: EMPTY_IMPORT_COUNTS, seenNodes: [], ...over });

class FakeTarget extends EventTarget {
  document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
}
type StoreTarget = NonNullable<Parameters<typeof createReportDocStore>[0]['target']>;
const stores: ReportDocStore[] = [];
function make(storage: StorageLike | null) {
  const store = createReportDocStore({ storage, target: new FakeTarget() as unknown as StoreTarget, today: () => '03/12/2026' });
  stores.push(store);
  return store;
}
const three = (): string => autosave([raw('CSPM-001', { notes: [{ text: 'my note', time: '01/12/2026' }] }), raw('CSPM-002'), raw('CSPM-003')]);

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  for (const s of stores.splice(0)) s.getState().dispose();
  vi.useRealTimers();
});

describe('applyImport: one mutate', () => {
  it('appends created findings at the END (normalised, uid, unique id) in ONE rev bump and ONE autosave', () => {
    const storage = memoryStorage({ [STORAGE_KEYS.autosave]: three() });
    const store = make(storage);
    store.getState().hydrate();
    const rev = store.getState().rev;
    const writes = vi.spyOn(storage, 'setItem');
    const r = store.getState().applyImport(plan({ created: [raw('CSPM-004'), raw('CSPM-004', { title: 'Example finding twin' }), raw('VULN-001', { category: 'VULN' })] }));
    expect(store.getState().rev).toBe(rev + 1);
    expect(r.changed).toBe(true);
    expect(r.added.map((f) => f.id)).toEqual(['CSPM-004', 'CSPM-005', 'VULN-001']); // the duplicate id was repaired, nothing else renumbered
    expect(store.getState().findings.map((f) => f.id)).toEqual(['CSPM-001', 'CSPM-002', 'CSPM-003', 'CSPM-004', 'CSPM-005', 'VULN-001']);
    expect(new Set(store.getState().findings.map((f) => f.uid)).size).toBe(6);
    vi.advanceTimersByTime(600);
    expect(writes.mock.calls.filter(([k]) => k === STORAGE_KEYS.autosave)).toHaveLength(1);
    expect(stored(storage).findings).toHaveLength(6);
  });

  it('the placeholder id of the builders `<CATEGORY>-NEW` becomes the next free number of the category (legacy generateNextId), in order, after every existing finding', () => {
    const store = make(memoryStorage({ [STORAGE_KEYS.autosave]: three() }));
    store.getState().hydrate();
    const r = store.getState().applyImport(plan({ created: [raw('CSPM-NEW'), raw('VULN-NEW', { category: 'VULN' }), raw('CSPM-NEW', { title: 'Example finding twin' })] }));
    expect(r.added.map((f) => f.id)).toEqual(['CSPM-004', 'VULN-001', 'CSPM-005']);
    const fresh = make(null);
    fresh.getState().hydrate();
    expect(fresh.getState().applyImport(plan({ replaceAll: true, created: [raw('EAPM-NEW', { category: 'EAPM' }), raw('EAPM-NEW', { category: 'EAPM' })] })).added.map((f) => f.id)).toEqual(['EAPM-001', 'EAPM-002']); // start fresh numbers from 1
  });

  it('updates keep the uid and the local notes; untouched findings keep their object identity; removals drop the merged-away finding', () => {
    const store = make(memoryStorage({ [STORAGE_KEYS.autosave]: three() }));
    store.getState().hydrate();
    const [a, b, c] = store.getState().findings;
    const r = store.getState().applyImport(
      plan({ updates: [{ uid: a!.uid, finding: { ...raw('CSPM-001'), title: 'Example finding merged', technical: ['Resource: r1, r2'] } }], removedUids: [c!.uid] }),
    );
    const after = store.getState().findings;
    expect(r).toMatchObject({ updated: 1, removed: 1, replaced: 0, changed: true });
    expect(after).toHaveLength(2);
    expect(after[0]).toMatchObject({ uid: a!.uid, title: 'Example finding merged', technical: ['Resource: r1, r2'] });
    expect(after[0]?.notes).toEqual(a!.notes); // notes are local-only and a merge never touches them
    expect(after[1]).toBe(b); // untouched: same object, so a derived view re-renders nothing
  });

  it('a plan that changes nothing writes nothing (no rev bump); an update for a uid that is gone is ignored', () => {
    const store = make(memoryStorage({ [STORAGE_KEYS.autosave]: three() }));
    store.getState().hydrate();
    const rev = store.getState().rev;
    expect(store.getState().applyImport(plan()).changed).toBe(false);
    expect(store.getState().applyImport(plan({ updates: [{ uid: 'gone', finding: raw('CSPM-009') }], removedUids: ['also-gone'] })).changed).toBe(false);
    expect(store.getState().rev).toBe(rev);
  });

  it('works on the mock instance (no storage) too', () => {
    const store = make(null);
    store.getState().hydrate();
    const r = store.getState().applyImport(plan({ replaceAll: true, created: [raw('CSPM-001')] }));
    expect(r.added).toHaveLength(1);
    expect(store.getState().findings).toHaveLength(1);
  });
});

describe('applyImport: start fresh (replaceAll)', () => {
  it('drops every existing finding, keeps only the new ones, and takes a backup_prev copy of the report as it was', () => {
    const storage = memoryStorage({ [STORAGE_KEYS.autosave]: three() });
    const store = make(storage);
    store.getState().hydrate();
    store.getState().patchFindings(['CSPM-002'], { title: 'Example finding edited just now' }); // not autosaved yet (500 ms debounce): the backup must still hold it
    const r = store.getState().applyImport(plan({ replaceAll: true, created: [raw('CSPM-001', { title: 'Example finding fresh' }), raw('VULN-001', { category: 'VULN' })] }));
    expect(r).toMatchObject({ replaced: 3, changed: true });
    expect(store.getState().findings.map((f) => f.title)).toEqual(['Example finding fresh', 'Example finding VULN-001']);
    const backup = JSON.parse(storage.data.get(STORAGE_KEYS.backupPrev) ?? 'null') as LegacySnapshot;
    expect(backup.findings.map((f) => f.title)).toEqual(['Example finding CSPM-001', 'Example finding edited just now', 'Example finding CSPM-003']);
    vi.advanceTimersByTime(600);
    expect(stored(storage).findings).toHaveLength(2);
  });

  it('clears what only made sense for the old findings (stale-memory strip, duplicate pairs); a pending memory queue survives', () => {
    const store = make(memoryStorage({ [STORAGE_KEYS.autosave]: three() }));
    store.getState().hydrate();
    store.getState().setUnmatchedMemory([{ title: 'x' }], 'scope');
    store.getState().setCtx({ duplicatePairs: 2 });
    store.getState().applyImport(plan({ replaceAll: true, created: [raw('CSPM-001')] }));
    expect(store.getState().ctx).toMatchObject({ unmatchedMemory: null, duplicatePairs: null });
  });

  it('ignores updates and removals (nothing is left to update)', () => {
    const store = make(memoryStorage({ [STORAGE_KEYS.autosave]: three() }));
    store.getState().hydrate();
    const a = store.getState().findings[0]!;
    const r = store.getState().applyImport(plan({ replaceAll: true, created: [raw('CSPM-001')], updates: [{ uid: a.uid, finding: raw('CSPM-001', { title: 'Example finding ghost' }) }], removedUids: [a.uid] }));
    expect(r).toMatchObject({ updated: 0, removed: 0, replaced: 3 });
    expect(store.getState().findings.map((f) => f.title)).toEqual(['Example finding CSPM-001']);
  });

  it('an import that produces nothing still starts fresh (an empty report is the user\'s explicit choice, and the backup exists)', () => {
    const storage = memoryStorage({ [STORAGE_KEYS.autosave]: three() });
    const store = make(storage);
    store.getState().hydrate();
    store.getState().applyImport(plan({ replaceAll: true }));
    expect(store.getState().findings).toEqual([]);
    expect(storage.data.get(STORAGE_KEYS.backupPrev)).toBeTruthy();
  });
});

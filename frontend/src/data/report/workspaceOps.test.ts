import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS, type LegacySnapshot } from '../../lib/report/legacy';
import type { StorageLike } from '../../lib/report/persistence';
import { createReportDocStore, type ReportDocStore } from './store';
import { docToWork } from './workFinding';
import { createWorkspaceOps, type WorkspaceOps } from './workspaceOps';

const IMG = 'data:image/png;base64,iVBORw0KGgo=';

function memoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}

const raw = (id: string, over: Record<string, unknown> = {}) => ({ id, title: `Synthetic ${id}`, severity: 'high', category: id.split('-')[0], ...over });

let storage: ReturnType<typeof memoryStorage>;
let store: ReportDocStore;
let ops: WorkspaceOps;
const rows = () => store.getState().findings.map(docToWork);
const ids = () => store.getState().findings.map((f) => f.id);
const saved = (): LegacySnapshot => JSON.parse(storage.data.get(STORAGE_KEYS.autosave) ?? 'null') as LegacySnapshot;

function setup(findings: Array<Record<string, unknown>>, allowed = () => true) {
  storage = memoryStorage();
  store = createReportDocStore({ storage, target: null, today: () => '03/12/2026' });
  store.getState().hydrate();
  store.getState().append(findings);
  store.getState().flush();
  ops = createWorkspaceOps(store, allowed);
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  store.getState().dispose();
  vi.useRealTimers();
});

describe('every edit goes through the store (rev + autosave follow)', () => {
  beforeEach(() => setup([raw('CSPM-001'), raw('CSPM-002'), raw('EAPM-001')]));

  it('patch: one rev bump, written to the legacy autosave after the debounce', () => {
    const rev = store.getState().rev;
    ops.patch(['CSPM-002'], { owner: 'Owner A', priority: 'custom' });
    expect(store.getState().rev).toBe(rev + 1);
    expect(store.getState().findings.find((f) => f.id === 'CSPM-002')).toMatchObject({ owner: 'Owner A', priority: 'custom' });
    vi.advanceTimersByTime(600);
    expect(saved().findings.find((f) => f.id === 'CSPM-002')).toMatchObject({ owner: 'Owner A', priority: 'custom' });
  });

  it('a patch that changes nothing does not write at all', () => {
    const rev = store.getState().rev;
    ops.patch(['CSPM-001'], { updatedAt: '2026-12-03', owner: '' });
    ops.patch(['NOPE-001'], { owner: 'x' });
    expect(store.getState().rev).toBe(rev);
  });

  it('untouched findings keep their object identity', () => {
    const before = store.getState().findings;
    ops.patch(['CSPM-002'], { owner: 'Owner A' });
    const after = store.getState().findings;
    expect(after[0]).toBe(before[0]);
    expect(after[1]).not.toBe(before[1]);
    expect(after[2]).toBe(before[2]);
  });

  it('patchEach: every id gets its own patch in ONE write', () => {
    const rev = store.getState().rev;
    ops.patchEach(['CSPM-001', 'CSPM-002'], (f) => ({ owner: `Owner ${f.id}` }));
    expect(store.getState().rev).toBe(rev + 1);
    expect(store.getState().findings.map((f) => f.owner)).toEqual(['Owner CSPM-001', 'Owner CSPM-002', '']);
  });

  it('remove / replace (undo) round trip restores the exact documents', () => {
    const snapshot = rows();
    const docs = store.getState().findings;
    ops.remove(['CSPM-001', 'EAPM-001']);
    expect(ids()).toEqual(['CSPM-002']);
    ops.replace(snapshot);
    expect(ids()).toEqual(['CSPM-001', 'CSPM-002', 'EAPM-001']);
    expect(store.getState().findings).toEqual(docs);
    expect(store.getState().findings[0]).toBe(docs[0]);
  });

  it('upsert: a new finding goes to the END, an existing id is replaced in place, a stale id gets the next free one', () => {
    const base = rows()[0] as ReturnType<typeof docToWork>;
    ops.upsert({ ...base, doc: undefined, uid: undefined, id: 'CSPM-003', title: 'Appended' });
    expect(ids()).toEqual(['CSPM-001', 'CSPM-002', 'EAPM-001', 'CSPM-003']);
    ops.upsert({ ...base, doc: undefined, uid: undefined, id: 'CSPM-002', title: 'Same id, stale form' });
    expect(ids()).toEqual(['CSPM-001', 'CSPM-002', 'EAPM-001', 'CSPM-003']);
    expect(store.getState().findings[1]?.title).toBe('Same id, stale form');
  });

  it('dismiss / restore write the legacy exception shapes and clear the markers', () => {
    ops.dismiss(['CSPM-001'], 'acknowledge', 'seen', '2026-12-03');
    expect(store.getState().findings[0]?.exception).toEqual({ active: true, reason: 'seen', kind: 'acknowledge' });
    ops.dismiss(['CSPM-002'], 'temporary', 'ignored', '2026-12-03');
    expect(store.getState().findings[1]?.exception).toEqual({ active: true, reason: '', source: 'temp_excepted' });
    ops.restore(['CSPM-001', 'CSPM-002'], '2026-12-03');
    expect(store.getState().findings.slice(0, 2).map((f) => f.exception)).toEqual([{ active: false, reason: '' }, { active: false, reason: '' }]);
  });

  it('notes and evidence persist into the autosave (notes never into a version)', () => {
    const f = rows()[0] as ReturnType<typeof docToWork>;
    ops.patch(['CSPM-001'], { notesList: [{ id: 'new-n-1', author: '', at: '', label: '3.12.2026 14:05', text: 'Checked with the owner' }], evidence: [{ id: 'new-ev-1', kind: 'screenshot', name: 'x', caption: '', sizeKb: 1, url: IMG }] });
    expect(f.evidence).toEqual([]);
    vi.advanceTimersByTime(600);
    expect(saved().findings[0]).toMatchObject({ notes: [{ text: 'Checked with the owner', time: '3.12.2026 14:05' }], evidence: [IMG] });
    const version = store.getState().snapshot('version');
    expect(version.findings[0]).not.toHaveProperty('notes');
    expect(version.findings[0]).toMatchObject({ evidence: [IMG] });
    expect(JSON.stringify(version)).not.toContain('uid');
  });
});

describe('duplicate (legacy: immediate deep clone after the original)', () => {
  beforeEach(() => setup([raw('CSPM-001', { exception: { active: true, reason: 'why' }, evidence: [IMG], notes: [{ text: 'n', time: 't' }], _ruleKey: 'k' }), raw('CSPM-002'), raw('EAPM-001')]));

  it('inserts a clone with the next free id right after the original, exception / evidence / notes / _ fields included', () => {
    expect(ops.duplicate('CSPM-001')).toBe('CSPM-003');
    expect(ids()).toEqual(['CSPM-001', 'CSPM-003', 'CSPM-002', 'EAPM-001']);
    const [orig, copy] = store.getState().findings;
    expect(copy).toMatchObject({ title: orig?.title, exception: { active: true, reason: 'why' }, evidence: [IMG], notes: [{ text: 'n', time: 't' }], _ruleKey: 'k' });
    expect(copy?.uid).not.toBe(orig?.uid);
    expect(copy?.notes[0]).not.toBe(orig?.notes[0]);
  });

  it('duplicating twice never reuses an id; an unknown id does nothing', () => {
    ops.duplicate('CSPM-001');
    expect(ops.duplicate('CSPM-001')).toBe('CSPM-004');
    const rev = store.getState().rev;
    expect(ops.duplicate('NOPE-001')).toBeNull();
    expect(store.getState().rev).toBe(rev);
  });
});

describe('renumber (explicit; decision D2: nothing renumbers by itself)', () => {
  beforeEach(() => setup([raw('CSPM-004'), raw('CSPM-009'), raw('EAPM-007'), raw('CSPM-012')]));

  it('deleting leaves the other ids alone', () => {
    ops.remove(['CSPM-004']);
    expect(ids()).toEqual(['CSPM-009', 'EAPM-007', 'CSPM-012']);
  });

  it('renumbers every category 001.. in list order, returns the id map, and undo restores the old ids', () => {
    const snapshot = rows();
    const map = ops.renumber();
    expect(ids()).toEqual(['CSPM-001', 'CSPM-002', 'EAPM-001', 'CSPM-003']);
    expect([...map]).toEqual([['CSPM-004', 'CSPM-001'], ['CSPM-009', 'CSPM-002'], ['EAPM-007', 'EAPM-001'], ['CSPM-012', 'CSPM-003']]);
    ops.replace(snapshot);
    expect(ids()).toEqual(['CSPM-004', 'CSPM-009', 'EAPM-007', 'CSPM-012']);
  });

  it('tidy ids: nothing is written', () => {
    ops.renumber();
    const rev = store.getState().rev;
    expect(ops.renumber().size).toBe(0);
    expect(store.getState().rev).toBe(rev);
  });
});

describe('viewers are read-only (decision D5)', () => {
  it('no operation writes when not allowed', () => {
    let can = false;
    setup([raw('CSPM-001'), raw('CSPM-002')], () => can);
    const rev = store.getState().rev;
    const first = rows()[0] as ReturnType<typeof docToWork>;
    ops.patch(['CSPM-001'], { owner: 'x' });
    ops.patchEach(['CSPM-001'], () => ({ owner: 'x' }));
    ops.remove(['CSPM-001']);
    ops.dismiss(['CSPM-001'], 'exclude', 'r', '');
    ops.restore(['CSPM-001'], '');
    ops.replace([]);
    ops.upsert({ ...first, id: 'CSPM-099', doc: undefined, uid: undefined });
    expect(ops.duplicate('CSPM-001')).toBeNull();
    expect(ops.renumber().size).toBe(0);
    expect(store.getState().rev).toBe(rev);
    expect(ids()).toEqual(['CSPM-001', 'CSPM-002']);
    can = true;
    ops.patch(['CSPM-001'], { owner: 'x' });
    expect(store.getState().rev).toBe(rev + 1);
  });
});

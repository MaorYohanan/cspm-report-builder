import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocFinding } from '../../lib/report/doc';
import { STORAGE_KEYS, type LegacySnapshot } from '../../lib/report/legacy';
import type { StorageLike } from '../../lib/report/persistence';
import { createReportDocStore, type ReportDocStore } from './store';

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Map<string, string>; sets: string[] } {
  const data = new Map(Object.entries(initial));
  const sets: string[] = [];
  return {
    data,
    sets,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      sets.push(k);
      data.set(k, v);
    },
    removeItem: (k) => void data.delete(k),
  };
}

class FakeTarget extends EventTarget {
  document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
}
type StoreTarget = NonNullable<Parameters<typeof createReportDocStore>[0]['target']>;

const meta = (over: Record<string, unknown> = {}) => ({ client: 'Example Client', reportDate: '01/12/2026', reportVersion: '1.0', reportLang: 'he', ...over });
const raw = (id: string, over: Record<string, unknown> = {}) => ({ id, title: `Finding ${id}`, severity: 'high', category: 'CSPM', ...over });
const autosaveText = (findings: unknown[], over: Record<string, unknown> = {}) => JSON.stringify({ version: 1, meta: meta(), findings, ...over });

const stores: ReportDocStore[] = [];
function make(storage: StorageLike | null, over: Partial<Parameters<typeof createReportDocStore>[0]> = {}) {
  const target = new FakeTarget();
  const store = createReportDocStore({ storage, target: target as unknown as StoreTarget, today: () => '03/12/2026', ...over });
  stores.push(store);
  return { store, target, state: () => store.getState() };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  for (const s of stores.splice(0)) s.getState().dispose();
  vi.useRealTimers();
});

const stored = (s: { data: Map<string, string> }): LegacySnapshot => JSON.parse(s.data.get(STORAGE_KEYS.autosave) ?? 'null') as LegacySnapshot;

describe('hydration', () => {
  it('is lazy: creating the store never touches storage', () => {
    const storage = memoryStorage();
    const get = vi.spyOn(storage, 'getItem');
    const { state } = make(storage);
    expect(get).not.toHaveBeenCalled();
    expect(state().hydrated).toBe(false);
    expect(state().findings).toEqual([]);
  });

  it('is idempotent: a second hydrate reads nothing', () => {
    const storage = memoryStorage({ [STORAGE_KEYS.autosave]: autosaveText([raw('CSPM-001')]) });
    const { state } = make(storage);
    state().hydrate();
    const get = vi.spyOn(storage, 'getItem');
    state().hydrate();
    expect(get).not.toHaveBeenCalled();
    expect(state().findings).toHaveLength(1);
  });

  it('starts blank with today as the date when nothing is stored (and applies a saved profile like legacy)', () => {
    const storage = memoryStorage({ [STORAGE_KEYS.defaults]: JSON.stringify({ 'report-consultant': 'Consultant A', 'report-cloud': 'AWS' }) });
    const { state } = make(storage);
    state().hydrate();
    expect(state()).toMatchObject({ hydrated: true, origin: 'blank', findings: [], notices: [], rev: 0 });
    expect(state().meta).toMatchObject({ reportDate: '03/12/2026', consultant: 'Consultant A', cloud: 'AWS', client: '' });
    expect(state().persist.status).toBe('idle');
    expect(state().isDirty()).toBe(false);
  });

  it('restores the legacy autosave silently, with a notice, and does not write until something changes', () => {
    const text = autosaveText([raw('CSPM-001'), raw('CSPM-002', { technical: 'a: 1\nb: 2' })], { formDraft: { editingIndex: null, title: 'half typed' } });
    const storage = memoryStorage({ [STORAGE_KEYS.autosave]: text });
    const { state } = make(storage);
    state().hydrate();
    expect(state()).toMatchObject({ origin: 'restored', rev: 0 });
    expect(state().findings.map((f) => f.id)).toEqual(['CSPM-001', 'CSPM-002']);
    expect(state().findings[1]?.technical).toEqual(['a: 1', 'b: 2']);
    expect(state().formDraft?.title).toBe('half typed');
    expect(state().notices.map((n) => n.kind)).toEqual(['restored']);
    vi.advanceTimersByTime(60_000);
    expect(storage.sets).toEqual([]);
    expect(storage.data.get(STORAGE_KEYS.autosave)).toBe(text);
  });

  it('restores Details typed without any finding (legacy dropped those)', () => {
    const storage = memoryStorage({ [STORAGE_KEYS.autosave]: autosaveText([]) });
    const { state } = make(storage);
    state().hydrate();
    expect(state().origin).toBe('restored');
    expect(state().meta.client).toBe('Example Client');
  });

  it('repairs duplicate / empty ids on restore, says so, and marks the doc dirty so the repair is saved', () => {
    const storage = memoryStorage({ [STORAGE_KEYS.autosave]: autosaveText([raw('CSPM-001'), raw('CSPM-001'), raw('')]) });
    const { state } = make(storage);
    state().hydrate();
    expect(state().findings.map((f) => f.id)).toEqual(['CSPM-001', 'CSPM-002', 'CSPM-003']);
    expect(state().notices.find((n) => n.kind === 'ids-repaired')?.detail).toBe(2);
    expect(state().isDirty()).toBe(true);
    vi.advanceTimersByTime(500);
    expect(stored(storage).findings.map((f) => f.id)).toEqual(['CSPM-001', 'CSPM-002', 'CSPM-003']);
  });

  it('corrupt autosave: starts blank, quarantines the text, keeps the key until the first real write', () => {
    const storage = memoryStorage({ [STORAGE_KEYS.autosave]: '{"version":1,"meta":' });
    const { state } = make(storage);
    state().hydrate();
    expect(state().findings).toEqual([]);
    expect(state().notices.map((n) => n.kind)).toEqual(['corrupt']);
    expect(storage.data.get(STORAGE_KEYS.corrupt)).toBe('{"version":1,"meta":');
  });

  it('newer-schema autosave: blocks every write and leaves the stored text alone', () => {
    const text = JSON.stringify({ version: 2, meta: {}, findings: [raw('X-1')] });
    const storage = memoryStorage({ [STORAGE_KEYS.autosave]: text });
    const { state } = make(storage);
    state().hydrate();
    expect(state().persist).toMatchObject({ status: 'blocked', failure: 'future-version' });
    expect(state().notices.map((n) => n.kind)).toEqual(['future-version']);
    state().append([raw('', { title: 'new' })]);
    vi.advanceTimersByTime(30_000);
    state().flush();
    expect(storage.data.get(STORAGE_KEYS.autosave)).toBe(text);
    expect(state().persist.status).toBe('blocked');
  });

  it('unavailable storage: blank doc, error status, no throw', () => {
    const storage: StorageLike = {
      getItem: () => {
        throw Object.assign(new Error('x'), { name: 'SecurityError' });
      },
      setItem: () => {
        throw new Error('x');
      },
      removeItem: () => undefined,
    };
    const { state } = make(storage);
    expect(() => state().hydrate()).not.toThrow();
    expect(state().persist).toMatchObject({ status: 'error', failure: 'blocked' });
    state().append([raw('CSPM-001')]);
    expect(() => vi.advanceTimersByTime(30_000)).not.toThrow();
    expect(state().findings).toHaveLength(1);
  });

  it('reads the sidecar only when it belongs to the autosave text', () => {
    const text = autosaveText([raw('CSPM-001')]);
    const a = memoryStorage({ [STORAGE_KEYS.autosave]: text });
    const first = make(a);
    first.state().hydrate();
    first.state().setCtx({ productId: 'product-a', riskAuto: true, loaded: { version: '1.1', status: 'draft' } });
    vi.advanceTimersByTime(500);
    const second = make(a);
    second.state().hydrate();
    expect(second.state().ctx).toMatchObject({ productId: 'product-a', riskAuto: true, loaded: { version: '1.1', status: 'draft' } });
    // a write by someone else (legacy app) makes the sidecar stale
    a.data.set(STORAGE_KEYS.autosave, autosaveText([raw('CSPM-001'), raw('CSPM-002')]));
    const third = make(a);
    third.state().hydrate();
    expect(third.state().ctx).toMatchObject({ productId: null, riskAuto: false, loaded: null });
  });
});

describe('autosave contract', () => {
  it('writes 500 ms after the LAST change, once, in the legacy shape (notes and draft kept, uid and _wizSourceId dropped)', () => {
    const storage = memoryStorage();
    const { state } = make(storage);
    state().hydrate();
    state().append([raw('CSPM-001', { _wizSourceId: 'wiz-1', notes: [{ text: 'n', time: 't' }] })]);
    vi.advanceTimersByTime(300);
    state().setMeta({ client: 'Client X' });
    vi.advanceTimersByTime(499);
    expect(storage.sets).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(storage.sets.filter((k) => k === STORAGE_KEYS.autosave)).toHaveLength(1);
    const s = stored(storage);
    expect(s.version).toBe(1);
    expect(s.meta.client).toBe('Client X');
    expect(s.findings[0]).toMatchObject({ id: 'CSPM-001', notes: [{ text: 'n', time: 't' }] });
    expect(s.findings[0]).not.toHaveProperty('_wizSourceId');
    expect(JSON.stringify(s)).not.toContain('uid');
    expect(state().persist).toMatchObject({ status: 'saved', failure: null });
    expect(state().persist.savedAt).not.toBeNull();
    expect(state().isDirty()).toBe(false);
  });

  it('rewrites every 10 s ONLY when rev changed', () => {
    const storage = memoryStorage();
    const { state } = make(storage);
    state().hydrate();
    state().append([raw('CSPM-001')]);
    vi.advanceTimersByTime(500);
    const writes = () => storage.sets.filter((k) => k === STORAGE_KEYS.autosave).length;
    expect(writes()).toBe(1);
    vi.advanceTimersByTime(60_000);
    expect(writes()).toBe(1);
    state().setMeta({ client: 'Changed' });
    vi.advanceTimersByTime(500);
    expect(writes()).toBe(2);
  });

  it('a failed write keeps the doc dirty and the 10 s tick retries it until it succeeds', () => {
    const storage = memoryStorage();
    let full = true;
    const original = storage.setItem;
    storage.setItem = (k, v) => {
      if (full && k === STORAGE_KEYS.autosave) throw Object.assign(new Error('full'), { name: 'QuotaExceededError', code: 22 });
      original(k, v);
    };
    const { state } = make(storage);
    state().hydrate();
    state().append([raw('CSPM-001')]);
    vi.advanceTimersByTime(500);
    expect(state().persist).toMatchObject({ status: 'error', failure: 'quota' });
    expect(state().isDirty()).toBe(true);
    full = false;
    vi.advanceTimersByTime(10_000);
    expect(state().persist.status).toBe('saved');
    expect(stored(storage).findings).toHaveLength(1);
  });

  it('flushes synchronously on pagehide and when the page becomes hidden', () => {
    const storage = memoryStorage();
    const { state, target } = make(storage);
    state().hydrate();
    state().append([raw('CSPM-001')]);
    expect(storage.data.has(STORAGE_KEYS.autosave)).toBe(false);
    target.dispatchEvent(new Event('pagehide'));
    expect(stored(storage).findings).toHaveLength(1);
    state().setMeta({ client: 'After hide' });
    target.document.visibilityState = 'hidden';
    target.document.dispatchEvent(new Event('visibilitychange'));
    expect(stored(storage).meta.client).toBe('After hide');
  });

  it('click-to-save: flush() writes now and clears the pending timer', () => {
    const storage = memoryStorage();
    const { state } = make(storage);
    state().hydrate();
    state().append([raw('CSPM-001')]);
    expect(state().flush()).toBe(true);
    expect(storage.sets.filter((k) => k === STORAGE_KEYS.autosave)).toHaveLength(1);
    vi.advanceTimersByTime(1000);
    expect(storage.sets.filter((k) => k === STORAGE_KEYS.autosave)).toHaveLength(1);
    expect(state().flush()).toBe(false);
  });

  it('keeps the previous autosave as backup_prev before the first overwrite of a session', () => {
    const previous = autosaveText([raw('CSPM-001'), raw('CSPM-002')]);
    const storage = memoryStorage({ [STORAGE_KEYS.autosave]: previous });
    const { state } = make(storage);
    state().hydrate();
    state().removeFindings(['CSPM-002']);
    vi.advanceTimersByTime(500);
    expect(storage.data.get(STORAGE_KEYS.backupPrev)).toBe(previous);
    expect(stored(storage).findings).toHaveLength(1);
  });

  it('deleting every finding of a restored report IS saved (an emptied report is the user\'s choice, no resurrection)', () => {
    const storage = memoryStorage({ [STORAGE_KEYS.autosave]: autosaveText([raw('CSPM-001')], { meta: { reportDate: '01/12/2026' } }) });
    const { state } = make(storage);
    state().hydrate();
    state().removeFindings(['CSPM-001']);
    vi.advanceTimersByTime(500);
    expect(stored(storage).findings).toEqual([]);
  });

  it('a session that never held work cannot wipe a non-empty autosave (e.g. another tab saved after our hydrate)', () => {
    const storage = memoryStorage();
    const { state } = make(storage);
    state().hydrate();
    storage.data.set(STORAGE_KEYS.autosave, autosaveText([raw('CSPM-001')]));
    // an edit that leaves the doc empty (a blank meta tweak) must not overwrite the other tab's work
    state().setMeta({ reportDate: '04/12/2026' });
    expect(state().flush()).toBe(false);
    expect(stored(storage).findings).toHaveLength(1);
    expect(state().persist).toMatchObject({ status: 'error', failure: 'refused-empty' });
  });
});

describe('other tabs / legacy app', () => {
  const fireStorage = (target: EventTarget) => target.dispatchEvent(Object.assign(new Event('storage'), { key: STORAGE_KEYS.autosave }));

  it('an unmodified doc adopts what the other writer stored', () => {
    const storage = memoryStorage({ [STORAGE_KEYS.autosave]: autosaveText([raw('CSPM-001')]) });
    const { state, target } = make(storage);
    state().hydrate();
    storage.data.set(STORAGE_KEYS.autosave, autosaveText([raw('CSPM-001'), raw('CSPM-002')]));
    fireStorage(target);
    expect(state().findings.map((f) => f.id)).toEqual(['CSPM-001', 'CSPM-002']);
    expect(state().origin).toBe('external');
    expect(state().notices.map((n) => n.kind)).toContain('external-adopted');
    expect(state().isDirty()).toBe(false);
  });

  it('a modified doc enters conflict: autosave pauses and the other writer\'s text is untouched until the user chooses', () => {
    const storage = memoryStorage({ [STORAGE_KEYS.autosave]: autosaveText([raw('CSPM-001')]) });
    const { state, target } = make(storage);
    state().hydrate();
    state().patchFindings(['CSPM-001'], { title: 'Mine' });
    const theirs = autosaveText([raw('CSPM-001', { title: 'Theirs' }), raw('CSPM-009')]);
    storage.data.set(STORAGE_KEYS.autosave, theirs);
    fireStorage(target);
    expect(state().persist.status).toBe('conflict');
    vi.advanceTimersByTime(30_000);
    expect(storage.data.get(STORAGE_KEYS.autosave)).toBe(theirs);
    state().resolveConflict('keep-mine');
    expect(stored(storage).findings[0]?.title).toBe('Mine');
    expect(state().persist.status).toBe('saved');
  });

  it('use-theirs replaces the working report with the stored one', () => {
    const storage = memoryStorage({ [STORAGE_KEYS.autosave]: autosaveText([raw('CSPM-001')]) });
    const { state, target } = make(storage);
    state().hydrate();
    state().patchFindings(['CSPM-001'], { title: 'Mine' });
    storage.data.set(STORAGE_KEYS.autosave, autosaveText([raw('CSPM-001', { title: 'Theirs' })]));
    fireStorage(target);
    state().resolveConflict('use-theirs');
    expect(state().findings[0]?.title).toBe('Theirs');
    expect(state().persist.status).not.toBe('conflict');
  });

  it('ignores the event for its own last write', () => {
    const storage = memoryStorage();
    const { state, target } = make(storage);
    state().hydrate();
    state().append([raw('CSPM-001')]);
    vi.advanceTimersByTime(500);
    const rev = state().rev;
    fireStorage(target);
    expect(state().rev).toBe(rev);
    expect(state().notices).toEqual([]);
  });
});

describe('replace and extend paths', () => {
  it('loadSnapshot(version): replaces the report, ignores the stored formDraft, backs up the old one, flushes at once, sets the context', () => {
    const old = autosaveText([raw('CSPM-001')]);
    const storage = memoryStorage({ [STORAGE_KEYS.autosave]: old });
    const { state } = make(storage);
    state().hydrate();
    const res = state().loadSnapshot({ version: '2.1', status: 'draft', meta: meta({ client: 'Loaded Client' }), findings: [raw('EAPM-001'), raw('EAPM-001')], formDraft: { editingIndex: null, title: 'stale draft' } }, 'version', { productId: 'product-b', loaded: { version: '2.1', status: 'draft' } });
    expect(res.ok).toBe(true);
    expect(state().origin).toBe('loaded-version');
    expect(state().meta.client).toBe('Loaded Client');
    expect(state().findings.map((f) => f.id)).toEqual(['EAPM-001', 'EAPM-002']);
    expect(state().formDraft).toBeNull();
    expect(state().ctx).toMatchObject({ productId: 'product-b', loaded: { version: '2.1', status: 'draft' } });
    expect(storage.data.get(STORAGE_KEYS.backupPrev)).toBe(old);
    expect(stored(storage).meta.client).toBe('Loaded Client');
    expect(state().isDirty()).toBe(false);
    expect(state().notices.some((n) => n.kind === 'ids-repaired')).toBe(true);
  });

  it('loadSnapshot(file) keeps the draft; garbage is refused and changes nothing', () => {
    const storage = memoryStorage();
    const { state } = make(storage);
    state().hydrate();
    state().append([raw('CSPM-001')]);
    const rev = state().rev;
    expect(state().loadSnapshot('nope', 'file')).toEqual({ ok: false, reason: 'not-object' });
    expect(state().loadSnapshot({ version: 3, meta: {}, findings: [] }, 'file')).toEqual({ ok: false, reason: 'future-version' });
    expect(state().findings).toHaveLength(1);
    expect(state().rev).toBe(rev);
    expect(state().loadSnapshot({ version: 1, meta: meta(), findings: [], formDraft: { editingIndex: null, title: 'draft kept' } }, 'file').ok).toBe(true);
    expect(state().formDraft?.title).toBe('draft kept');
  });

  it('newReport: backs up, empties (profile applied, today), flushes an empty autosave on purpose', () => {
    const storage = memoryStorage({ [STORAGE_KEYS.defaults]: JSON.stringify({ 'report-org-name': 'Org A' }) });
    const { state } = make(storage);
    state().hydrate();
    state().append([raw('CSPM-001')]);
    state().setMeta({ client: 'Old client' });
    state().flush();
    const before = storage.data.get(STORAGE_KEYS.autosave);
    state().newReport();
    expect(state().findings).toEqual([]);
    expect(state().meta).toMatchObject({ client: '', orgName: 'Org A', reportDate: '03/12/2026' });
    expect(state().ctx).toEqual({ productId: null, loaded: null, riskAuto: false, unmatchedMemory: null });
    expect(storage.data.get(STORAGE_KEYS.backupPrev)).toBe(before);
    expect(stored(storage).findings).toEqual([]);
    expect(state().origin).toBe('blank');
  });

  it('newReport without defaults leaves the profile out', () => {
    const storage = memoryStorage({ [STORAGE_KEYS.defaults]: JSON.stringify({ 'report-org-name': 'Org A' }) });
    const { state } = make(storage);
    state().newReport({ withDefaults: false });
    expect(state().meta.orgName).toBe('');
  });

  it('append: normalises any object shape, gives uids, keeps ids unique, returns what was stored (Phase 6 plug point)', () => {
    const { state } = make(memoryStorage());
    state().hydrate();
    state().append([raw('CSPM-001')]);
    const added = state().append([{ id: 'CSPM-001', title: 'Same id', technical: 'k: v', _sourceSubscription: 'sub-aaaa-0001', _ruleKey: 'cloud-config|rule-0009', _wizSourceId: 'w1' }, { title: 'No id', category: 'EAPM' }]);
    expect(added.map((f) => f.id)).toEqual(['CSPM-002', 'EAPM-001']);
    expect(added[0]).toMatchObject({ technical: ['k: v'], _sourceSubscription: 'sub-aaaa-0001', _ruleKey: 'cloud-config|rule-0009', _wizSourceId: 'w1' });
    const uids = state().findings.map((f) => f.uid);
    expect(new Set(uids).size).toBe(3);
    expect(state().findings).toHaveLength(3);
  });

  it('setUnmatchedMemory and setCtx are plain mutations (rev + autosave + sidecar)', () => {
    const storage = memoryStorage();
    const { state } = make(storage);
    state().hydrate();
    state().append([raw('CSPM-001')]);
    state().setUnmatchedMemory([{ title: 't' }], { subscription: 's' });
    expect(state().ctx.unmatchedMemory).toEqual({ entries: [{ title: 't' }], scope: { subscription: 's' } });
    vi.advanceTimersByTime(500);
    const again = make(storage);
    again.state().hydrate();
    expect(again.state().ctx.unmatchedMemory).toEqual({ entries: [{ title: 't' }], scope: { subscription: 's' } });
  });

  it('every mutation bumps rev exactly once; a no-op recipe changes nothing', () => {
    const { state } = make(memoryStorage());
    state().hydrate();
    const r0 = state().rev;
    state().setMeta({ client: 'a' });
    expect(state().rev).toBe(r0 + 1);
    expect(state().mutate(() => undefined)).toBe(false);
    expect(state().rev).toBe(r0 + 1);
    state().append([raw('A-1'), raw('A-2')]);
    expect(state().rev).toBe(r0 + 2);
  });

  it('untouched findings keep their object identity across a patch (memoisation by reference)', () => {
    const { state } = make(memoryStorage());
    state().hydrate();
    state().append([raw('A-1'), raw('A-2')]);
    const [a, b] = state().findings;
    state().patchFindings(['A-1'], { owner: 'Owner A' });
    expect(state().findings[1]).toBe(b);
    expect(state().findings[0]).not.toBe(a);
  });

  it('snapshot(purpose) and hash() are views of the same doc', () => {
    const { state } = make(memoryStorage());
    state().hydrate();
    state().append([raw('A-1', { notes: [{ text: 'n', time: 't' }] })]);
    expect(state().snapshot('version').findings[0]).not.toHaveProperty('notes');
    expect(state().snapshot('autosave').findings[0]).toHaveProperty('notes');
    const h = state().hash();
    state().patchFindings(['A-1'], { title: 'Finding A-2' });
    expect(state().hash()).not.toBe(h);
  });

  it('dismissNotice removes one notice', () => {
    const storage = memoryStorage({ [STORAGE_KEYS.autosave]: autosaveText([raw('CSPM-001')]) });
    const { state } = make(storage);
    state().hydrate();
    const id = state().notices[0]?.id ?? -1;
    state().dismissNotice(id);
    expect(state().notices).toEqual([]);
  });
});

describe('mock instance', () => {
  it('has no storage: a seed is loaded lazily, nothing is ever written, no timers run', () => {
    const seed: LegacySnapshot = { version: 1, meta: meta() as unknown as LegacySnapshot['meta'], findings: [] };
    const seedFn = vi.fn(() => ({ ...seed, findings: [raw('CSPM-001')] }));
    const { state } = make(null, { seed: seedFn });
    expect(seedFn).not.toHaveBeenCalled();
    state().hydrate();
    expect(seedFn).toHaveBeenCalledTimes(1);
    expect(state()).toMatchObject({ origin: 'mock', hydrated: true });
    expect(state().findings.map((f) => f.id)).toEqual(['CSPM-001']);
    state().append([raw('CSPM-002')]);
    expect(state().flush()).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    expect(state().persist.status).toBe('idle');
  });

  it('a seed that does not normalise leaves a blank doc (never throws)', () => {
    const { state } = make(null, { seed: () => 'garbage' });
    state().hydrate();
    expect(state()).toMatchObject({ hydrated: true, origin: 'blank', findings: [] });
  });
});

describe('dispose', () => {
  it('removes the timers and listeners', () => {
    const storage = memoryStorage();
    const { state, target } = make(storage);
    state().hydrate();
    state().append([raw('CSPM-001')]);
    state().dispose();
    vi.advanceTimersByTime(60_000);
    target.dispatchEvent(new Event('pagehide'));
    expect(storage.data.has(STORAGE_KEYS.autosave)).toBe(false);
  });
});

describe('doc helpers keep types honest', () => {
  it('DocFinding carries uid and an extra bag', () => {
    const { state } = make(memoryStorage());
    state().append([raw('A-1', { futureKey: 1 })]);
    const f: DocFinding | undefined = state().findings[0];
    expect(f?.uid).toBeTruthy();
    expect(f?.extra).toEqual({ futureKey: 1 });
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../lib/report/legacy';
import type { StorageLike } from '../../lib/report/persistence';
import { BASELINE_KEY, readBaseline } from '../../lib/report/replaceGuard';
import { loadReport, markReportSaved, replaceGuardReason, syncLoadedStatus } from './versionBridge';
import { createReportDocStore, type ReportDocStore } from './store';

function memoryStorage(): StorageLike & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}
class FakeTarget extends EventTarget {
  document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
}
type StoreTarget = NonNullable<Parameters<typeof createReportDocStore>[0]['target']>;

const meta = { client: 'Synthetic Client', reportDate: '01/12/2026', reportVersion: '1.0', reportLang: 'he' };
const finding = (id: string, over: Record<string, unknown> = {}) => ({ id, title: `Synthetic ${id}`, severity: 'high', category: 'CSPM', ...over });
const snapshot = (findings: unknown[], over: Record<string, unknown> = {}) => ({ version: 1, meta, findings, ...over });

let store: ReportDocStore;
let storage: ReturnType<typeof memoryStorage>;
beforeEach(() => {
  vi.useFakeTimers();
  storage = memoryStorage();
  store = createReportDocStore({ storage, target: new FakeTarget() as unknown as StoreTarget, today: () => '03/12/2026' });
});
afterEach(() => {
  store.getState().dispose();
  vi.useRealTimers();
});

const stored = () => JSON.parse(storage.data.get(STORAGE_KEYS.autosave) ?? 'null') as { findings: Array<Record<string, unknown>> };
const guard = () => replaceGuardReason(store, storage);

describe('markReportSaved: the report becomes the saved version', () => {
  it('sets the product and the loaded version, flushes the autosave and writes the baseline: isDirty() is false', () => {
    store.getState().loadSnapshot(snapshot([finding('F-1')]), 'file');
    store.getState().patchFindings(['F-1'], { owner: 'Synthetic Owner' });
    expect(store.getState().isDirty()).toBe(true);
    expect(guard()).toBe('nonEmpty');

    markReportSaved({ productId: 'product-b', version: '1.2', status: 'draft' }, store, storage);

    const s = store.getState();
    expect(s.isDirty()).toBe(false);
    expect(s.ctx.productId).toBe('product-b');
    expect(s.ctx.loaded).toEqual({ version: '1.2', status: 'draft' });
    expect(readBaseline(storage)).toBe(s.hash());
    expect(guard()).toBeNull();
    // the sidecar written with the autosave carries the context, so a reload keeps it
    expect(storage.data.get(STORAGE_KEYS.ctx)).toContain('product-b');
  });

  it('an edit after the save makes the report "unsaved" again', () => {
    store.getState().loadSnapshot(snapshot([finding('F-1')]), 'file');
    markReportSaved({ productId: 'product-b', version: '1.0', status: 'draft' }, store, storage);
    store.getState().patchFindings(['F-1'], { title: 'Edited' });
    expect(guard()).toBe('unsaved');
  });

  it('publishing only moves the status of the loaded version; the baseline stays (edits after the draft are not in the published version)', () => {
    store.getState().loadSnapshot(snapshot([finding('F-1')]), 'file');
    markReportSaved({ productId: 'product-b', version: '1.0', status: 'draft' }, store, storage);
    store.getState().patchFindings(['F-1'], { title: 'Edited after the draft' });
    const baseline = readBaseline(storage);
    syncLoadedStatus('product-b', '1.0', 'published', store);
    expect(store.getState().ctx.loaded).toEqual({ version: '1.0', status: 'published' });
    expect(readBaseline(storage)).toBe(baseline);
    expect(guard()).toBe('unsaved');
    // another product or version: untouched
    syncLoadedStatus('product-c', '1.0', 'draft', store);
    syncLoadedStatus('product-b', '9.9', 'draft', store);
    expect(store.getState().ctx.loaded).toEqual({ version: '1.0', status: 'published' });
  });
});

describe('loadReport: replace, set the context, baseline = what was loaded', () => {
  it('a version: findings replaced, ctx.loaded + productId set, no question afterwards, formDraft and the string version ignored', () => {
    store.getState().loadSnapshot(snapshot([finding('OLD-1')]), 'file');
    const res = loadReport(
      { ...snapshot([finding('NEW-1'), finding('NEW-2')]), version: '1.4', status: 'draft', savedAt: '2026-12-01T10:00:00Z', formDraft: { title: 'Server draft', description: 'x' } },
      { origin: 'version', ctx: { productId: 'product-b', loaded: { version: '1.4', status: 'draft' } }, store, storage },
    );
    expect(res.ok).toBe(true);
    const s = store.getState();
    expect(s.findings.map((f) => f.id)).toEqual(['NEW-1', 'NEW-2']);
    expect(s.formDraft).toBeNull();
    expect(s.ctx).toMatchObject({ productId: 'product-b', loaded: { version: '1.4', status: 'draft' } });
    expect(s.origin).toBe('loaded-version');
    expect(s.isDirty()).toBe(false);
    expect(readBaseline(storage)).toBe(s.hash());
    expect(guard()).toBeNull();
    expect(stored().findings.map((f) => f.id)).toEqual(['NEW-1', 'NEW-2']);
  });

  it('a file / saved state starts with no product and no loaded version (a stale target must not receive the next save)', () => {
    store.getState().setCtx({ productId: 'product-a', loaded: { version: '1.0', status: 'published' } });
    expect(loadReport(snapshot([finding('F-9')]), { origin: 'file', store, storage }).ok).toBe(true);
    expect(store.getState().ctx).toMatchObject({ productId: null, loaded: null });
  });

  it('a snapshot it cannot read changes nothing (document, baseline and autosave stay)', () => {
    store.getState().loadSnapshot(snapshot([finding('KEEP-1')]), 'file');
    markReportSaved({ productId: 'product-b', version: '1.0', status: 'draft' }, store, storage);
    const baseline = storage.data.get(BASELINE_KEY);
    const before = storage.data.get(STORAGE_KEYS.autosave);
    expect(loadReport({ nothing: true }, { origin: 'file', store, storage })).toEqual({ ok: false, reason: 'no-meta' });
    expect(loadReport(snapshot([], { version: 99 }), { origin: 'file', store, storage })).toEqual({ ok: false, reason: 'future-version' });
    expect(store.getState().findings.map((f) => f.id)).toEqual(['KEEP-1']);
    expect(storage.data.get(BASELINE_KEY)).toBe(baseline);
    expect(storage.data.get(STORAGE_KEYS.autosave)).toBe(before);
  });

  it('keeps the previous report as the one-step backup', () => {
    store.getState().loadSnapshot(snapshot([finding('FIRST-1')]), 'file');
    store.getState().flush();
    loadReport(snapshot([finding('SECOND-1')]), { origin: 'file', store, storage });
    expect(storage.data.get(STORAGE_KEYS.backupPrev)).toContain('FIRST-1');
  });
});

describe('replaceGuardReason', () => {
  it('a fresh document needs no question; typed Details or findings do', () => {
    expect(guard()).toBeNull();
    store.getState().setMeta({ client: 'Typed Client' });
    expect(guard()).toBe('nonEmpty');
  });

  it('reads the profile defaults: a report that only holds them is blank', () => {
    storage.data.set(STORAGE_KEYS.defaults, JSON.stringify({ 'report-org-name': 'Synthetic Org' }));
    store.getState().reset();
    expect(guard()).toBeNull();
  });
});

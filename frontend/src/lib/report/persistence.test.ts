import { describe, expect, it, vi } from 'vitest';
import { applyDefaults, blankMeta, clearDefaults, DEFAULT_EXPORT_PREFS, readDefaults, readExportPrefs, todayDDMMYYYY, writeDefaults, writeExportPrefs } from './defaults';
import type { DocCtx } from './doc';
import { STORAGE_KEYS, type LegacySnapshot } from './legacy';
import { backupPrev, classifyStorageError, clearAutosave, isEmptySnapshot, quarantine, readAutosave, readBackupPrev, readCtx, readQuarantined, watchAutosave, writeAutosave, writeCtx, type StorageLike } from './persistence';
import { normalizeSnapshot } from './normalize';
import { fnv1a } from './snapshot';

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}

const named = (name: string, code?: number) => Object.assign(new Error(name), { name, ...(code ? { code } : {}) });

/** A storage that refuses writes (full) or everything (blocked), optionally only for some keys. */
function failingStorage(kind: 'quota' | 'blocked' | 'broken', opts: { onlyKeys?: string[]; reads?: boolean } = {}): StorageLike & { data: Map<string, string> } {
  const base = memoryStorage();
  const err = () => (kind === 'quota' ? named('QuotaExceededError', 22) : kind === 'blocked' ? named('SecurityError') : new Error('boom'));
  const applies = (k: string) => !opts.onlyKeys || opts.onlyKeys.includes(k);
  return {
    data: base.data,
    getItem: (k) => {
      if (opts.reads !== false && kind !== 'quota' && applies(k)) throw err();
      return base.getItem(k);
    },
    setItem: (k, v) => {
      if (applies(k)) throw err();
      base.setItem(k, v);
    },
    removeItem: (k) => {
      if (kind !== 'quota' && applies(k)) throw err();
      base.removeItem(k);
    },
  };
}

const meta = (over: Record<string, unknown> = {}) => ({ client: '', reportDate: '03/12/2026', reportVersion: '1.0', reportLang: 'he', coverImage: null, ...over });
const finding = (id: string) => ({ id, title: `Finding ${id}`, severity: 'high', category: 'CSPM' });
const snap = (findings: unknown[] = [], over: Record<string, unknown> = {}): LegacySnapshot => {
  const r = normalizeSnapshot({ version: 1, meta: meta(), findings, ...over });
  if (!r.ok) throw new Error('bad test snapshot');
  return r.snapshot;
};
const filled = () => snap([finding('CSPM-001'), finding('CSPM-002')]);
const empty = () => snap([]);

describe('isEmptySnapshot', () => {
  it('is empty without findings, draft content or typed Details fields (bootstrap fields do not count)', () => {
    expect(isEmptySnapshot(empty())).toBe(true);
    expect(isEmptySnapshot(snap([], { meta: meta({ reportDate: '' }) }))).toBe(true);
  });
  it('is not empty with a finding, a typed client, a cover image or a draft with content', () => {
    expect(isEmptySnapshot(filled())).toBe(false);
    expect(isEmptySnapshot(snap([], { meta: meta({ client: 'X' }) }))).toBe(false);
    expect(isEmptySnapshot(snap([], { meta: meta({ coverImage: 'data:image/png;base64,AA' }) }))).toBe(false);
    expect(isEmptySnapshot(snap([], { formDraft: { editingIndex: null, title: 'half' } }))).toBe(false);
    expect(isEmptySnapshot(snap([], { formDraft: { editingIndex: null, title: '' } }))).toBe(true);
  });
});

describe('readAutosave', () => {
  it('none when the key is absent or empty', () => {
    expect(readAutosave(memoryStorage())).toEqual({ kind: 'none' });
    expect(readAutosave(memoryStorage({ [STORAGE_KEYS.autosave]: '' }))).toEqual({ kind: 'none' });
  });

  it('reads and normalises a legacy autosave (string technical, missing fields)', () => {
    const raw = JSON.stringify({ version: 1, meta: { client: 'C' }, findings: [{ id: 'A-1', technical: 'x: 1\ny: 2' }] });
    const r = readAutosave(memoryStorage({ [STORAGE_KEYS.autosave]: raw }));
    expect(r.kind).toBe('ok');
    if (r.kind === 'ok') {
      expect(r.raw).toBe(raw);
      expect(r.snapshot.findings[0]?.technical).toEqual(['x: 1', 'y: 2']);
      expect(r.empty).toBe(false);
    }
  });

  it('quarantines corrupt JSON (and keeps the original key untouched)', () => {
    const s = memoryStorage({ [STORAGE_KEYS.autosave]: '{"version":1,"meta":' });
    expect(readAutosave(s)).toEqual({ kind: 'corrupt', quarantined: true });
    expect(readQuarantined(s)).toBe('{"version":1,"meta":');
    expect(s.data.get(STORAGE_KEYS.autosave)).toBe('{"version":1,"meta":');
  });

  it('treats valid JSON of the wrong shape as corrupt and quarantines it', () => {
    const s = memoryStorage({ [STORAGE_KEYS.autosave]: '[1,2,3]' });
    expect(readAutosave(s)).toEqual({ kind: 'corrupt', quarantined: true });
    expect(readQuarantined(s)).toBe('[1,2,3]');
  });

  it('reports a newer schema without touching it', () => {
    const raw = JSON.stringify({ version: 2, meta: {}, findings: [] });
    const s = memoryStorage({ [STORAGE_KEYS.autosave]: raw });
    expect(readAutosave(s)).toEqual({ kind: 'future', version: 2 });
    expect(s.data.get(STORAGE_KEYS.autosave)).toBe(raw);
  });

  it('reports a throwing storage as unavailable (never throws)', () => {
    expect(readAutosave(failingStorage('blocked'))).toEqual({ kind: 'unavailable', failure: 'blocked' });
    expect(readAutosave(failingStorage('broken'))).toEqual({ kind: 'unavailable', failure: 'unavailable' });
  });

  it('still returns corrupt when even the quarantine copy cannot be stored (full storage)', () => {
    const s = failingStorage('quota', { onlyKeys: [STORAGE_KEYS.corrupt] });
    s.data.set(STORAGE_KEYS.autosave, 'not json');
    expect(readAutosave(s)).toEqual({ kind: 'corrupt', quarantined: false });
  });
});

describe('writeAutosave', () => {
  it('writes JSON that the legacy app can parse (same key, version 1)', () => {
    const s = memoryStorage();
    const r = writeAutosave(s, filled());
    expect(r.ok).toBe(true);
    const stored = JSON.parse(s.data.get(STORAGE_KEYS.autosave) ?? 'null') as LegacySnapshot;
    expect(stored.version).toBe(1);
    expect(stored.findings.map((f) => f.id)).toEqual(['CSPM-001', 'CSPM-002']);
  });

  it('NEVER overwrites a non-empty autosave with an empty report', () => {
    const s = memoryStorage();
    writeAutosave(s, filled());
    const before = s.data.get(STORAGE_KEYS.autosave);
    expect(writeAutosave(s, empty())).toEqual({ ok: false, reason: 'refused-empty' });
    expect(s.data.get(STORAGE_KEYS.autosave)).toBe(before);
  });

  it('refuses even when this session wrote the stored text itself (a bug must not wipe work)', () => {
    const s = memoryStorage();
    const first = writeAutosave(s, filled());
    if (!first.ok) throw new Error('write failed');
    expect(writeAutosave(s, empty(), { known: first.raw })).toEqual({ ok: false, reason: 'refused-empty' });
  });

  it('allows empty over non-empty only on request (explicit new report), after the caller backed up', () => {
    const s = memoryStorage();
    writeAutosave(s, filled());
    expect(backupPrev(s)).toBe(true);
    expect(writeAutosave(s, empty(), { allowEmpty: true }).ok).toBe(true);
    expect(JSON.parse(readBackupPrev(s) ?? 'null').findings).toHaveLength(2);
  });

  it('allows an empty report over an empty or absent autosave', () => {
    expect(writeAutosave(memoryStorage(), empty()).ok).toBe(true);
    const s = memoryStorage();
    writeAutosave(s, empty());
    expect(writeAutosave(s, empty()).ok).toBe(true);
  });

  it('refuses to overwrite an autosave written by a newer schema', () => {
    const raw = JSON.stringify({ version: 2, meta: {}, findings: [{ id: 'X' }] });
    const s = memoryStorage({ [STORAGE_KEYS.autosave]: raw });
    expect(writeAutosave(s, filled())).toEqual({ ok: false, reason: 'future-version' });
    expect(s.data.get(STORAGE_KEYS.autosave)).toBe(raw);
  });

  it('quarantines an unreadable stored text before overwriting it', () => {
    const s = memoryStorage({ [STORAGE_KEYS.autosave]: '{broken' });
    expect(writeAutosave(s, filled()).ok).toBe(true);
    expect(readQuarantined(s)).toBe('{broken');
  });

  it('a corrupt stored text does not block writing an empty report either (nothing to lose, and it is quarantined)', () => {
    const s = memoryStorage({ [STORAGE_KEYS.autosave]: '[]' });
    expect(writeAutosave(s, empty()).ok).toBe(true);
    expect(readQuarantined(s)).toBe('[]');
  });

  it('reports a full storage as quota, leaving the old text in place', () => {
    const s = failingStorage('quota');
    s.data.set(STORAGE_KEYS.autosave, JSON.stringify(filled()));
    const before = s.data.get(STORAGE_KEYS.autosave);
    expect(writeAutosave(s, snap([finding('CSPM-001'), finding('CSPM-002'), finding('CSPM-003')]))).toEqual({ ok: false, reason: 'quota' });
    expect(s.data.get(STORAGE_KEYS.autosave)).toBe(before);
  });

  it('reports a blocked / broken storage without throwing', () => {
    expect(writeAutosave(failingStorage('blocked'), filled())).toEqual({ ok: false, reason: 'blocked' });
    expect(writeAutosave(failingStorage('broken'), filled())).toEqual({ ok: false, reason: 'unavailable' });
    expect(writeAutosave(failingStorage('blocked', { reads: false }), filled())).toEqual({ ok: false, reason: 'blocked' });
  });

  it('skips the parsing safety reads when the stored text is the one this session wrote', () => {
    const s = memoryStorage();
    const first = writeAutosave(s, filled());
    if (!first.ok) throw new Error('write failed');
    const parse = vi.spyOn(JSON, 'parse');
    expect(writeAutosave(s, snap([finding('CSPM-001')]), { known: first.raw }).ok).toBe(true);
    expect(parse).not.toHaveBeenCalled();
    parse.mockRestore();
  });
});

describe('backupPrev / clear / quarantine', () => {
  it('copies a non-empty autosave, skips an empty one, and is idempotent', () => {
    const s = memoryStorage();
    expect(backupPrev(s)).toBe(false);
    writeAutosave(s, empty());
    expect(backupPrev(s)).toBe(false);
    writeAutosave(s, filled());
    expect(backupPrev(s)).toBe(true);
    expect(readBackupPrev(s)).toBe(s.data.get(STORAGE_KEYS.autosave));
    expect(backupPrev(s)).toBe(true);
  });

  it('drops the old backup and retries when the storage is full', () => {
    const s = memoryStorage();
    writeAutosave(s, filled());
    s.data.set(STORAGE_KEYS.backupPrev, 'old backup');
    let failed = false;
    const original = s.setItem;
    s.setItem = (k, v) => {
      if (k === STORAGE_KEYS.backupPrev && !failed) {
        failed = true;
        throw named('QuotaExceededError', 22);
      }
      original(k, v);
    };
    expect(backupPrev(s)).toBe(true);
    expect(readBackupPrev(s)).toBe(s.data.get(STORAGE_KEYS.autosave));
  });

  it('clearAutosave removes the autosave and its sidecar; quarantine reports failure instead of throwing', () => {
    const s = memoryStorage();
    writeAutosave(s, filled());
    writeCtx(s, { productId: 'p', loaded: null, riskAuto: false, unmatchedMemory: null }, 'x');
    expect(clearAutosave(s)).toBe(true);
    expect(s.data.size).toBe(0);
    expect(quarantine(failingStorage('quota'), 'x')).toBe(false);
    expect(clearAutosave(failingStorage('broken'))).toBe(false);
  });
});

describe('sidecar context', () => {
  const ctx: DocCtx = { productId: 'product-a', loaded: { version: '1.2', status: 'draft' }, riskAuto: true, unmatchedMemory: { entries: [{ title: 't' }], scope: { subscription: 's' } } };

  it('round-trips while the autosave it was written with is current', () => {
    const s = memoryStorage();
    const w = writeAutosave(s, filled());
    if (!w.ok) throw new Error('write failed');
    expect(writeCtx(s, ctx, w.raw)).toBe(true);
    expect(readCtx(s, w.raw)).toEqual(ctx);
  });

  it('is ignored once the autosave changed behind its back (a legacy write)', () => {
    const s = memoryStorage();
    const w = writeAutosave(s, filled());
    if (!w.ok) throw new Error('write failed');
    writeCtx(s, ctx, w.raw);
    expect(readCtx(s, w.raw + ' ')).toBeNull();
    expect(readCtx(s, JSON.stringify(empty()))).toBeNull();
  });

  it('ignores a corrupt, foreign or wrongly shaped sidecar', () => {
    const raw = 'autosave text';
    expect(readCtx(memoryStorage({ [STORAGE_KEYS.ctx]: '{nope' }), raw)).toBeNull();
    expect(readCtx(memoryStorage({ [STORAGE_KEYS.ctx]: JSON.stringify({ v: 2, forAutosave: fnv1a(raw), ctx }) }), raw)).toBeNull();
    expect(readCtx(memoryStorage({ [STORAGE_KEYS.ctx]: JSON.stringify({ v: 1, forAutosave: fnv1a(raw), ctx: 'x' }) }), raw)).toBeNull();
    expect(readCtx(failingStorage('broken'), raw)).toBeNull();
    const odd = readCtx(memoryStorage({ [STORAGE_KEYS.ctx]: JSON.stringify({ v: 1, forAutosave: fnv1a(raw), ctx: { productId: 5, loaded: { version: 1 }, riskAuto: 'yes' } }) }), raw);
    expect(odd).toEqual({ productId: null, loaded: null, riskAuto: false, unmatchedMemory: null });
  });
});

describe('watchAutosave (other tabs / the legacy app)', () => {
  it('fires for the autosave key and for a storage clear, not for other keys; unsubscribes', () => {
    const target = new EventTarget() as unknown as Pick<Window, 'addEventListener' | 'removeEventListener'> & EventTarget;
    const onChange = vi.fn();
    const stop = watchAutosave(target, onChange);
    const fire = (key: string | null) => target.dispatchEvent(Object.assign(new Event('storage'), { key }));
    fire(STORAGE_KEYS.autosave);
    fire(null);
    fire('something-else');
    expect(onChange).toHaveBeenCalledTimes(2);
    stop();
    fire(STORAGE_KEYS.autosave);
    expect(onChange).toHaveBeenCalledTimes(2);
  });
});

describe('classifyStorageError', () => {
  it('tells quota from blocked from anything else', () => {
    expect(classifyStorageError(named('QuotaExceededError'))).toBe('quota');
    expect(classifyStorageError(named('NS_ERROR_DOM_QUOTA_REACHED'))).toBe('quota');
    expect(classifyStorageError(Object.assign(new Error('x'), { code: 22 }))).toBe('quota');
    expect(classifyStorageError(named('SecurityError'))).toBe('blocked');
    expect(classifyStorageError('weird')).toBe('unavailable');
    expect(classifyStorageError(null)).toBe('unavailable');
  });
});

describe('defaults (legacy `cspm_report_defaults`) and export preferences', () => {
  it('writes the legacy field ids and reads them back as meta fields', () => {
    const s = memoryStorage();
    const m = { ...blankMeta(), client: 'Client X', cloud: 'GCP', env: 'prod,dev', consultant: 'C', reportLang: 'en', execSummary: 'Sum' };
    expect(writeDefaults(s, m)).toBe(true);
    const stored = JSON.parse(s.data.get(STORAGE_KEYS.defaults) ?? '{}') as Record<string, string>;
    expect(stored['report-client']).toBe('Client X');
    expect(stored['report-env-stage']).toBe('prod,dev');
    expect(stored['report-lang']).toBe('en');
    const r = readDefaults(s);
    expect(r.kind).toBe('ok');
    if (r.kind === 'ok') expect(r.defaults).toMatchObject({ client: 'Client X', env: 'prod,dev', reportLang: 'en', execSummary: 'Sum' });
  });

  it('reads a profile saved by the legacy app (missing fields stay absent) and never touches date, range, risk or cover', () => {
    const s = memoryStorage({ [STORAGE_KEYS.defaults]: JSON.stringify({ 'report-client': 'Legacy Client', 'report-lang': '' }) });
    const r = readDefaults(s);
    if (r.kind !== 'ok') throw new Error('not ok');
    const base = { ...blankMeta('03/12/2026'), range: 'r', reportRisk: 'x', reportLang: 'en' };
    const merged = applyDefaults(base, r.defaults);
    expect(merged.client).toBe('Legacy Client');
    expect(merged.reportLang).toBe('en');
    expect(merged).toMatchObject({ reportDate: '03/12/2026', range: 'r', reportRisk: 'x', coverImage: null });
  });

  it('reports none / corrupt / unavailable and clears', () => {
    expect(readDefaults(memoryStorage())).toEqual({ kind: 'none' });
    expect(readDefaults(memoryStorage({ [STORAGE_KEYS.defaults]: '{x' }))).toEqual({ kind: 'corrupt' });
    expect(readDefaults(memoryStorage({ [STORAGE_KEYS.defaults]: '[1]' }))).toEqual({ kind: 'corrupt' });
    expect(readDefaults(failingStorage('blocked'))).toEqual({ kind: 'unavailable' });
    expect(writeDefaults(failingStorage('quota'), blankMeta())).toBe(false);
    const s = memoryStorage();
    writeDefaults(s, blankMeta());
    expect(clearDefaults(s)).toBe(true);
    expect(readDefaults(s)).toEqual({ kind: 'none' });
    expect(clearDefaults(failingStorage('broken'))).toBe(false);
  });

  it('mirrors the three export-* keys with the legacy defaults and string values', () => {
    const s = memoryStorage();
    expect(readExportPrefs(s)).toEqual(DEFAULT_EXPORT_PREFS);
    expect(writeExportPrefs(s, { golden5: false, severitySort: true, pdfLang: 'en' })).toBe(true);
    expect(s.data.get('export-golden5-enabled')).toBe('false');
    expect(s.data.get('export-severity-sort-enabled')).toBe('true');
    expect(s.data.get('export-pdf-lang')).toBe('en');
    expect(readExportPrefs(s)).toEqual({ golden5: false, severitySort: true, pdfLang: 'en' });
    expect(writeExportPrefs(failingStorage('quota'), { golden5: true })).toBe(false);
    expect(readExportPrefs(failingStorage('blocked'))).toEqual(DEFAULT_EXPORT_PREFS);
  });

  it('formats today like the legacy picker (DD/MM/YYYY)', () => {
    expect(todayDDMMYYYY(new Date(2026, 11, 3))).toBe('03/12/2026');
    expect(todayDDMMYYYY(new Date(2026, 0, 31))).toBe('31/01/2026');
  });
});

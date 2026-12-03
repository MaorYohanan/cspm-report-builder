import { createStore, type StoreApi } from 'zustand/vanilla';
import { findingFromLegacy, fromLegacy } from '../../lib/report/convert';
import { applyDefaults, blankMeta, readDefaults, todayDDMMYYYY } from '../../lib/report/defaults';
import { EMPTY_CTX, type DocCtx, type DocFinding, type DocFormDraft, type DocMeta } from '../../lib/report/doc';
import { repairIds, type IdRepair } from '../../lib/report/ids';
import { normalizeFinding, normalizeSnapshot, type NormalizeFailure, type NormalizeWarning } from '../../lib/report/normalize';
import {
  backupPrev,
  readAutosave,
  readCtx,
  watchAutosave,
  writeAutosave,
  writeCtx,
  type AutosaveRead,
  type StorageFailure,
  type StorageLike,
} from '../../lib/report/persistence';
import { buildSnapshot, docHash, type SnapshotPurpose } from '../../lib/report/snapshot';
import type { ImportPlan } from '../../lib/wiz/types';

/**
 * THE working report: one zustand store holding a `ReportDoc` (meta + findings + extras + form draft + sidecar context),
 * the autosave status and a revision counter. Two INSTANCES of the same factory exist (see `instances.ts`): the LIVE one
 * (real localStorage, starts EMPTY, never holds fixture data) and the MOCK one (no storage, seeded from `src/mocks`).
 * Screens pick one with `pickByMode` (hooks.ts); nothing else in the app writes the report.
 *
 * Contract (details: `data/README.md`, "Phase 5 report store"):
 *  - every write goes through `mutate` (or a helper built on it): it bumps `rev` exactly once;
 *  - hydration is LAZY and IDEMPOTENT (`hydrate()`; the hooks call it only in live mode), so importing this module never reads storage;
 *  - autosave: 500 ms after the last change, again every 10 s but ONLY when `rev` changed, and a synchronous flush on `pagehide`
 *    / `visibilitychange: hidden`; the write is the legacy snapshot (`buildSnapshot(doc, 'autosave')`) under the legacy key;
 *  - a failed write never throws: `persist.status` becomes `error` (retried every 10 s) or `blocked` (newer schema: never written);
 *  - another tab / the legacy app writing the autosave: an unmodified doc adopts it, a modified one enters `conflict`
 *    (autosave pauses until `resolveConflict`).
 */

export type PersistStatus = 'idle' | 'saving' | 'saved' | 'error' | 'blocked' | 'conflict';
export type PersistFailure = StorageFailure | 'future-version' | 'refused-empty' | null;

export interface PersistInfo {
  status: PersistStatus;
  /** Wall-clock ms of the last successful write (null = none this session). */
  savedAt: number | null;
  failure: PersistFailure;
  /** Size of the last written autosave text (characters). */
  bytes: number;
}

/** Where the current doc came from. */
export type DocOrigin = 'blank' | 'restored' | 'mock' | 'loaded-version' | 'loaded-file' | 'external';

export type NoticeKind = 'restored' | 'ids-repaired' | 'corrupt' | 'future-version' | 'storage-unavailable' | 'external-adopted' | 'conflict';
export interface ReportNotice {
  id: number;
  kind: NoticeKind;
  /** Count or text the banner mentions (repairs, quarantined flag ...). */
  detail?: number | string;
}

export type LoadOrigin = 'version' | 'file';

/** What `applyImport` did (the counts the toast and the memory step read). */
export interface ApplyImportResult {
  /** The stored new findings (uids and unique ids assigned), in plan order. */
  added: DocFinding[];
  /** Existing findings replaced by a merge. */
  updated: number;
  /** Existing findings consumed by a merge. */
  removed: number;
  /** Findings dropped by "start fresh" (a copy is in `cspm2_report_backup_prev` when the store has storage). */
  replaced: number;
  /** False when the plan changed nothing (no write, no rev bump). */
  changed: boolean;
}
export type LoadResult = { ok: true; warnings: NormalizeWarning[]; repairs: IdRepair[] } | { ok: false; reason: NormalizeFailure };

/** What a `mutate` recipe may change. Everything omitted stays as it is. */
export interface DocPatch {
  meta?: DocMeta;
  findings?: DocFinding[];
  formDraft?: DocFormDraft | null;
  extras?: Record<string, unknown>;
  ctx?: DocCtx;
}

export interface ReportDocValues {
  hydrated: boolean;
  origin: DocOrigin;
  meta: DocMeta;
  findings: DocFinding[];
  formDraft: DocFormDraft | null;
  extras: Record<string, unknown>;
  ctx: DocCtx;
  /** Bumped once per mutation; the unit of memoisation for every derived view. */
  rev: number;
  persist: PersistInfo;
  notices: ReportNotice[];
}

export interface ReportDocActions {
  /** Reads storage (live) or the seed (mock), once. Safe to call any number of times. */
  hydrate: () => void;
  /** THE write path: `recipe` gets the current values and returns the part that changes. Returns true when something changed. */
  mutate: (recipe: (s: ReportDocValues) => DocPatch | void, opts?: { flush?: boolean }) => boolean;
  setMeta: (patch: Partial<Omit<DocMeta, 'extra'>>) => void;
  setFormDraft: (draft: DocFormDraft | null) => void;
  setCtx: (patch: Partial<DocCtx>) => void;
  /** Findings by id (ids are unique after `repairIds`; use `mutate` for uid-based edits). */
  patchFindings: (ids: readonly string[], patch: Partial<Omit<DocFinding, 'uid'>>) => void;
  removeFindings: (ids: readonly string[]) => void;
  replaceFindings: (findings: DocFinding[]) => void;
  /** Appends findings (any object shape: they are normalised, given uids, and made id-unique). Returns the stored ones. Phase 6 plug point. */
  append: (items: ReadonlyArray<Record<string, unknown>>) => DocFinding[];
  /**
   * Phase 6: commits a whole Wiz import as ONE `mutate` (one rev bump, one autosave): `updates` replace existing findings keeping their uid (and notes), `removedUids`
   * drop merged-away ones, `created` are appended at the end (normalised, uid + unique id), and `replaceAll` ("start fresh") drops every existing finding first, after
   * the current report was flushed and copied to `backup_prev`. A plan that changes nothing writes nothing.
   */
  applyImport: (plan: ImportPlan) => ApplyImportResult;
  /** Memory entries that matched no finding in the last import (mirror of legacy `state.unmatchedMemory`). Phase 6 plug point. */
  setUnmatchedMemory: (entries: unknown[], scope: unknown) => void;
  /** Replaces the whole report (a saved version, a JSON file). Backs the old one up first; flushes at once. Phase 5 B / Phase 7 plug point. */
  loadSnapshot: (raw: unknown, origin: LoadOrigin, ctx?: Partial<DocCtx>) => LoadResult;
  /** Explicit "new report": backs up, empties (profile defaults applied unless `withDefaults: false`), flushes at once. */
  newReport: (opts?: { withDefaults?: boolean }) => void;
  /** Writes the autosave now (click-to-save, pagehide). Returns false when nothing was due or the write failed. */
  flush: () => boolean;
  /** Is there anything the autosave has not stored yet? */
  isDirty: () => boolean;
  /** `docHash` of the report as a version would contain it (unsaved-changes detection against a saved version). */
  hash: () => string;
  /** The snapshot a given consumer may receive. */
  snapshot: (purpose: SnapshotPurpose, opts?: { riskLabel?: string }) => ReturnType<typeof buildSnapshot>;
  dismissNotice: (id: number) => void;
  /** After a `conflict`: keep this tab's report (overwrite storage) or adopt what the other writer stored. */
  resolveConflict: (choice: 'keep-mine' | 'use-theirs') => void;
  /** Stops timers and listeners (tests, hot reload). */
  dispose: () => void;
  /** Back to the never-hydrated blank state, without touching storage (tests; the next `hydrate()` reads storage again). */
  reset: () => void;
}

export type ReportDocState = ReportDocValues & ReportDocActions;
export type ReportDocStore = StoreApi<ReportDocState>;

export interface CreateReportDocStoreOptions {
  /** localStorage-like; `null` = no persistence (the mock instance). */
  storage: StorageLike | null;
  /** MOCK instance only: a legacy-shaped snapshot to start from. Only `src/mocks/reportDoc.ts` supplies one. */
  seed?: () => unknown;
  /** Page events for pagehide / storage (default `window`; `null` = none). */
  target?: (Pick<Window, 'addEventListener' | 'removeEventListener'> & { document?: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'> }) | null;
  now?: () => number;
  /** `DD/MM/YYYY` of today (the date a new report starts with). */
  today?: () => string;
  debounceMs?: number;
  intervalMs?: number;
}

export const AUTOSAVE_DEBOUNCE_MS = 500;
export const AUTOSAVE_INTERVAL_MS = 10_000;

const IDLE: PersistInfo = { status: 'idle', savedAt: null, failure: null, bytes: 0 };

export function blankValues(reportDate = ''): Omit<ReportDocValues, 'hydrated' | 'persist' | 'notices' | 'rev'> {
  return { origin: 'blank', meta: blankMeta(reportDate), findings: [], formDraft: null, extras: {}, ctx: EMPTY_CTX };
}

const hasContent = (s: Pick<ReportDocValues, 'findings' | 'formDraft' | 'meta'>): boolean =>
  s.findings.length > 0 || (s.formDraft !== null && !!(s.formDraft.title || s.formDraft.description)) || Object.entries(s.meta).some(([k, v]) => k !== 'reportDate' && k !== 'reportVersion' && k !== 'reportLang' && k !== 'extra' && typeof v === 'string' && v.trim() !== '');

export function createReportDocStore(options: CreateReportDocStoreOptions): ReportDocStore {
  const { storage, seed } = options;
  const now = options.now ?? Date.now;
  const today = options.today ?? (() => todayDDMMYYYY());
  const debounceMs = options.debounceMs ?? AUTOSAVE_DEBOUNCE_MS;
  const intervalMs = options.intervalMs ?? AUTOSAVE_INTERVAL_MS;
  const target = options.target === undefined ? (typeof window !== 'undefined' ? window : null) : options.target;

  let noticeSeq = 0;
  let savedRev = 0;
  /** The autosave text this session wrote last (lets the next write skip the safety reads). */
  let lastRaw: string | undefined;
  /** True once the doc held work in this session: an emptied report is then an explicit user action, not a failed restore. */
  let sessionHadContent = false;
  let backedUp = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let interval: ReturnType<typeof setInterval> | null = null;
  let stopWatching: (() => void) | null = null;
  let removePageListeners: (() => void) | null = null;
  let blockedWrites = false;

  const store = createStore<ReportDocState>((set, get) => {
    const notice = (kind: NoticeKind, detail?: number | string): ReportNotice => {
      noticeSeq += 1;
      return { id: noticeSeq, kind, ...(detail !== undefined ? { detail } : {}) };
    };

    const clearTimer = () => {
      if (timer !== null) clearTimeout(timer);
      timer = null;
    };

    const schedule = () => {
      if (!storage) return;
      clearTimer();
      timer = setTimeout(() => {
        timer = null;
        get().flush();
      }, debounceMs);
    };

    /** The doc a fresh report starts with: profile defaults applied, today as the date. */
    const freshValues = (withDefaults: boolean) => {
      const base = blankValues(today());
      if (withDefaults && storage) {
        const d = readDefaults(storage);
        if (d.kind === 'ok') return { ...base, meta: applyDefaults(base.meta, d.defaults) };
      }
      return base;
    };

    const install = () => {
      if (!storage) return;
      if (interval === null) {
        interval = setInterval(() => {
          if (get().isDirty() && !blockedWrites) get().flush();
        }, intervalMs);
      }
      if (target && !removePageListeners) {
        const flushNow = () => void get().flush();
        const onVisibility = () => {
          if (target.document?.visibilityState === 'hidden') flushNow();
        };
        target.addEventListener('pagehide', flushNow);
        target.document?.addEventListener('visibilitychange', onVisibility);
        removePageListeners = () => {
          target.removeEventListener('pagehide', flushNow);
          target.document?.removeEventListener('visibilitychange', onVisibility);
        };
      }
      if (target && !stopWatching) stopWatching = watchAutosave(target, onExternalChange);
    };

    /** The autosave key changed behind our back (another tab, the legacy app). */
    function onExternalChange() {
      if (!storage) return;
      const s = get();
      const read = readAutosave(storage);
      if (read.kind === 'ok' && read.raw === lastRaw) return;
      if (!s.isDirty() && read.kind === 'ok') {
        adopt(read);
        return;
      }
      if (read.kind === 'none' && !s.isDirty()) return;
      blockedWrites = true;
      clearTimer();
      set({ persist: { ...s.persist, status: 'conflict', failure: null }, notices: [...s.notices, notice('conflict')] });
    }

    /** Replace the doc with what storage holds now (an unmodified doc, or the user chose "use theirs"). */
    function adopt(read: AutosaveRead) {
      if (!storage || read.kind !== 'ok') return;
      const core = fromLegacy(read.snapshot);
      const ids = repairIds(core.findings);
      lastRaw = read.raw;
      sessionHadContent = !read.empty;
      blockedWrites = false;
      const s = get();
      const ctx = readCtx(storage, read.raw) ?? EMPTY_CTX;
      savedRev = s.rev + 1;
      set({
        origin: 'external',
        meta: core.meta,
        findings: ids.findings,
        formDraft: core.formDraft,
        extras: core.extras,
        ctx,
        rev: s.rev + 1,
        persist: { ...s.persist, status: 'saved', failure: null },
        notices: [...s.notices, notice('external-adopted')],
      });
    }

    const writeNow = (allowEmpty: boolean): boolean => {
      if (!storage) return false;
      const s = get();
      const rev = s.rev;
      const snapshot = buildSnapshot(s, 'autosave');
      if (!backedUp) {
        backedUp = true;
        backupPrev(storage);
      }
      const res = writeAutosave(storage, snapshot, { allowEmpty: allowEmpty || sessionHadContent, known: lastRaw });
      if (!res.ok) {
        const blocked = res.reason === 'future-version';
        if (blocked) blockedWrites = true;
        set({ persist: { ...s.persist, status: blocked ? 'blocked' : 'error', failure: res.reason } });
        return false;
      }
      lastRaw = res.raw;
      savedRev = rev;
      const wroteAt = now();
      writeCtx(storage, { ...s.ctx, savedAt: wroteAt }, res.raw);
      set({ persist: { status: 'saved', savedAt: wroteAt, failure: null, bytes: res.bytes } });
      return true;
    };

    /** Applies a patch: one `rev` bump, then the autosave is scheduled. */
    const apply = (patch: DocPatch, extra: Partial<ReportDocValues> = {}) => {
      const s = get();
      const next: Partial<ReportDocValues> = { ...extra, rev: s.rev + 1 };
      if (patch.meta) next.meta = patch.meta;
      if (patch.findings) next.findings = patch.findings;
      if (patch.formDraft !== undefined) next.formDraft = patch.formDraft;
      if (patch.extras) next.extras = patch.extras;
      if (patch.ctx) next.ctx = patch.ctx;
      set(next);
      const after = get();
      if (hasContent(after)) sessionHadContent = true;
      schedule();
    };

    return {
      ...blankValues(),
      hydrated: false,
      rev: 0,
      persist: IDLE,
      notices: [],

      hydrate: () => {
        if (get().hydrated) return;
        if (!storage) {
          // MOCK instance: the seed (when given) is a legacy snapshot; no storage, no timers.
          let values: Partial<ReportDocValues> = { ...blankValues(today()), origin: 'blank' };
          if (seed) {
            const r = normalizeSnapshot(seed(), { origin: 'file' });
            if (r.ok) {
              const core = fromLegacy(r.snapshot);
              values = { origin: 'mock', meta: core.meta, findings: repairIds(core.findings).findings, formDraft: core.formDraft, extras: core.extras, ctx: EMPTY_CTX };
            }
          }
          set({ ...values, hydrated: true });
          return;
        }
        const read = readAutosave(storage);
        const notices: ReportNotice[] = [];
        let values: Partial<ReportDocValues>;
        let persist = IDLE;
        let dirty = false;
        switch (read.kind) {
          case 'ok': {
            const core = fromLegacy(read.snapshot);
            const ids = repairIds(core.findings);
            lastRaw = read.raw;
            if (read.empty) {
              values = freshValues(true);
            } else {
              sessionHadContent = true;
              values = { origin: 'restored', meta: core.meta, findings: ids.findings, formDraft: core.formDraft, extras: core.extras, ctx: readCtx(storage, read.raw) ?? EMPTY_CTX };
              notices.push(notice('restored'));
            }
            if (ids.repairs.length > 0) {
              notices.push(notice('ids-repaired', ids.repairs.length));
              dirty = true;
            }
            break;
          }
          case 'corrupt':
            values = freshValues(true);
            notices.push(notice('corrupt', read.quarantined ? 'quarantined' : 'not-quarantined'));
            break;
          case 'future':
            values = freshValues(true);
            blockedWrites = true;
            persist = { ...IDLE, status: 'blocked', failure: 'future-version' };
            notices.push(notice('future-version', read.version));
            break;
          case 'unavailable':
            values = freshValues(false);
            persist = { ...IDLE, status: 'error', failure: read.failure };
            notices.push(notice('storage-unavailable', read.failure));
            break;
          default:
            values = freshValues(true);
        }
        set({ ...values, hydrated: true, persist, notices, rev: dirty ? 1 : 0 });
        install();
        if (dirty) schedule();
      },

      mutate: (recipe, opts = {}) => {
        get().hydrate();
        const patch = recipe(get());
        if (!patch) return false;
        apply(patch);
        if (opts.flush) get().flush();
        return true;
      },

      setMeta: (patch) => {
        get().mutate((s) => ({ meta: { ...s.meta, ...patch } }));
      },
      setFormDraft: (formDraft) => {
        get().mutate(() => ({ formDraft }));
      },
      setCtx: (patch) => {
        get().mutate((s) => ({ ctx: { ...s.ctx, ...patch } }));
      },
      patchFindings: (ids, patch) => {
        const set1 = new Set(ids);
        get().mutate((s) => ({ findings: s.findings.map((f) => (set1.has(f.id) ? { ...f, ...patch } : f)) }));
      },
      removeFindings: (ids) => {
        const set1 = new Set(ids);
        get().mutate((s) => ({ findings: s.findings.filter((f) => !set1.has(f.id)) }));
      },
      replaceFindings: (findings) => {
        get().mutate(() => ({ findings }));
      },

      append: (items) => {
        let added: DocFinding[] = [];
        get().mutate((s) => {
          const fresh = items.map((raw) => findingFromLegacy(normalizeFinding(raw)));
          const all = repairIds([...s.findings, ...fresh]).findings;
          added = all.slice(s.findings.length);
          return { findings: all };
        });
        return added;
      },

      applyImport: (plan) => {
        get().hydrate();
        const result: ApplyImportResult = { added: [], updated: 0, removed: 0, replaced: 0, changed: false };
        if (!plan.replaceAll && plan.created.length === 0 && plan.updates.length === 0 && plan.removedUids.length === 0) return result;
        if (plan.replaceAll && storage) {
          get().flush(); // the copy must hold the report as it is NOW, not as the last autosave saw it
          backupPrev(storage);
        }
        result.changed = get().mutate((s) => {
          // The builders give a new finding the placeholder id `<CATEGORY>-NEW` (legacy `newFinding`): it is not an id, `repairIds` below gives it the next free number of its category.
          const fresh = plan.created.map((raw) => findingFromLegacy(normalizeFinding(typeof raw.id === 'string' && /^[A-Za-z0-9]+-NEW$/.test(raw.id) ? { ...raw, id: '' } : raw)));
          if (plan.replaceAll) {
            result.replaced = s.findings.length;
            const all = repairIds(fresh).findings;
            result.added = all;
            return { findings: all, ctx: { ...s.ctx, unmatchedMemory: null, duplicatePairs: null } };
          }
          const removed = new Set(plan.removedUids);
          const updates = new Map(plan.updates.map((u) => [u.uid, u.finding]));
          const kept: DocFinding[] = [];
          for (const f of s.findings) {
            if (removed.has(f.uid)) {
              result.removed += 1;
              continue;
            }
            const raw = updates.get(f.uid);
            if (raw) {
              const next = findingFromLegacy(normalizeFinding(raw), () => f.uid);
              kept.push({ ...next, notes: next.notes.length > 0 ? next.notes : f.notes });
              result.updated += 1;
            } else kept.push(f);
          }
          if (result.updated === 0 && result.removed === 0 && fresh.length === 0) return; // every uid of the plan is gone: nothing to write
          const all = repairIds([...kept, ...fresh]).findings;
          result.added = all.slice(kept.length);
          return { findings: all };
        });
        return result;
      },

      setUnmatchedMemory: (entries, scope) => {
        get().mutate((s) => ({ ctx: { ...s.ctx, unmatchedMemory: { entries, scope } } }));
      },

      loadSnapshot: (raw, origin, ctx = {}) => {
        const r = normalizeSnapshot(raw, { origin });
        if (!r.ok) return { ok: false, reason: r.reason };
        get().hydrate();
        if (storage) backupPrev(storage);
        const core = fromLegacy(r.snapshot);
        const ids = repairIds(core.findings);
        const s = get();
        apply(
          { meta: core.meta, findings: ids.findings, formDraft: core.formDraft, extras: core.extras, ctx: { ...EMPTY_CTX, pendingMemory: s.ctx.pendingMemory, ...ctx } },
          { origin: origin === 'version' ? 'loaded-version' : 'loaded-file', notices: ids.repairs.length > 0 ? [...s.notices, notice('ids-repaired', ids.repairs.length)] : s.notices },
        );
        sessionHadContent = true;
        blockedWrites = false;
        get().flush();
        return { ok: true, warnings: r.warnings, repairs: ids.repairs };
      },

      newReport: (opts = {}) => {
        get().hydrate();
        if (storage) backupPrev(storage);
        const fresh = freshValues(opts.withDefaults !== false);
        apply({ meta: fresh.meta, findings: [], formDraft: null, extras: {}, ctx: { ...EMPTY_CTX, pendingMemory: get().ctx.pendingMemory } }, { origin: 'blank', notices: [] });
        blockedWrites = false;
        writeNow(true);
      },

      flush: () => {
        clearTimer();
        const s = get();
        if (!storage || !s.hydrated || blockedWrites || s.rev === savedRev) return false;
        return writeNow(false);
      },

      isDirty: () => get().hydrated && get().rev !== savedRev,

      hash: () => docHash(get()),

      snapshot: (purpose, opts) => buildSnapshot(get(), purpose, opts),

      dismissNotice: (id) => set((s) => ({ notices: s.notices.filter((n) => n.id !== id) })),

      resolveConflict: (choice) => {
        if (!storage) return;
        const s = get();
        if (choice === 'keep-mine') {
          blockedWrites = false;
          lastRaw = undefined;
          savedRev = -1;
          set({ persist: { ...s.persist, status: 'idle' }, notices: s.notices.filter((n) => n.kind !== 'conflict') });
          get().flush();
        } else {
          set({ notices: s.notices.filter((n) => n.kind !== 'conflict') });
          adopt(readAutosave(storage));
        }
      },

      dispose: () => {
        clearTimer();
        if (interval !== null) clearInterval(interval);
        interval = null;
        stopWatching?.();
        stopWatching = null;
        removePageListeners?.();
        removePageListeners = null;
      },

      reset: () => {
        get().dispose();
        savedRev = 0;
        lastRaw = undefined;
        sessionHadContent = false;
        backedUp = false;
        blockedWrites = false;
        set({ ...blankValues(), hydrated: false, rev: 0, persist: IDLE, notices: [] });
      },
    };
  });

  return store;
}

/** Is a state's report worth saving as a version? (live saving is refused for an empty report). */
export const hasWorkingContent = (s: Pick<ReportDocValues, 'findings'>): boolean => s.findings.length > 0;

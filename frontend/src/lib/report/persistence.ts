import type { DocCtx } from './doc';
import { STORAGE_KEYS, SNAPSHOT_VERSION, type LegacySnapshot } from './legacy';
import { sanitizePending } from './memorySync';
import { formDraftHasContent, normalizeSnapshot, type NormalizeWarning } from './normalize';
import { fnv1a } from './snapshot';

/**
 * The localStorage adapter of the working report. Everything that can lose the user's work is decided HERE, in one pure,
 * unit-tested place (R1):
 *   - the autosave key `cspm_report_autosave` stays byte-compatible with the legacy app;
 *   - corrupt JSON is QUARANTINED (`cspm2_report_autosave_corrupt`) before anything overwrites it;
 *   - an EMPTY report never overwrites a NON-EMPTY autosave (only an explicit `allowEmpty`: "new report");
 *   - an autosave written by a NEWER schema (`version` > 1) is never overwritten;
 *   - `backupPrev` keeps the previous content (`cspm2_report_backup_prev`) before a replace;
 *   - a throwing / full / blocked storage is reported as a typed failure, never thrown;
 *   - the sidecar context (`cspm2_report_ctx`) is bound to the autosave text it was written with.
 */

/** The part of `Storage` we use (a test passes a throwing or full fake). */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type StorageFailure = 'quota' | 'blocked' | 'unavailable';

/** What a thrown storage error means. */
export function classifyStorageError(e: unknown): StorageFailure {
  const err = e as { name?: string; code?: number } | null;
  if (err && (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED' || err.code === 22 || err.code === 1014)) return 'quota';
  if (err && err.name === 'SecurityError') return 'blocked';
  return 'unavailable';
}

type Got = { ok: true; value: string | null } | { ok: false; failure: StorageFailure };

function safeGet(storage: StorageLike, key: string): Got {
  try {
    return { ok: true, value: storage.getItem(key) };
  } catch (e) {
    return { ok: false, failure: classifyStorageError(e) };
  }
}

/** Best effort: true when the value was stored. */
function safeSet(storage: StorageLike, key: string, value: string): boolean {
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function safeRemove(storage: StorageLike, key: string): boolean {
  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ emptiness */

/** Meta fields that carry no user work (defaults the app fills in itself). */
const BOOTSTRAP_META: ReadonlySet<string> = new Set(['reportDate', 'reportVersion', 'reportLang', 'coverImage']);

/** A snapshot with no findings, no form draft and no typed Details field: nothing a user would miss. */
export function isEmptySnapshot(s: LegacySnapshot): boolean {
  if (s.findings.length > 0) return false;
  if (s.formDraft && formDraftHasContent(s.formDraft)) return false;
  if (s.meta.coverImage) return false;
  for (const [k, v] of Object.entries(s.meta)) if (!BOOTSTRAP_META.has(k) && typeof v === 'string' && v.trim() !== '') return false;
  return true;
}

/* ------------------------------------------------------------------ read */

export type AutosaveRead =
  | { kind: 'none' }
  | { kind: 'unavailable'; failure: StorageFailure }
  | { kind: 'corrupt'; quarantined: boolean }
  | { kind: 'future'; version: number }
  | { kind: 'ok'; raw: string; snapshot: LegacySnapshot; warnings: NormalizeWarning[]; empty: boolean };

/** Copies unreadable text aside so a later write cannot destroy the only copy. Returns whether the copy was stored. */
export function quarantine(storage: StorageLike, raw: string): boolean {
  return safeSet(storage, STORAGE_KEYS.corrupt, raw);
}

export function readAutosave(storage: StorageLike): AutosaveRead {
  const got = safeGet(storage, STORAGE_KEYS.autosave);
  if (!got.ok) return { kind: 'unavailable', failure: got.failure };
  const raw = got.value;
  if (!raw) return { kind: 'none' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { kind: 'corrupt', quarantined: quarantine(storage, raw) };
  }
  const result = normalizeSnapshot(parsed, { origin: 'autosave' });
  if (result.ok) return { kind: 'ok', raw, snapshot: result.snapshot, warnings: result.warnings, empty: isEmptySnapshot(result.snapshot) };
  if (result.reason === 'future-version') return { kind: 'future', version: (parsed as { version: number }).version };
  return { kind: 'corrupt', quarantined: quarantine(storage, raw) };
}

/** The previous autosave kept before a replace (null = none or unreadable). Recovery UI reads it. */
export function readBackupPrev(storage: StorageLike): string | null {
  const got = safeGet(storage, STORAGE_KEYS.backupPrev);
  return got.ok ? got.value : null;
}

/** The text quarantined as corrupt (null = none). */
export function readQuarantined(storage: StorageLike): string | null {
  const got = safeGet(storage, STORAGE_KEYS.corrupt);
  return got.ok ? got.value : null;
}

/* ------------------------------------------------------------------ write */

export type AutosaveWrite = { ok: true; raw: string; bytes: number } | { ok: false; reason: StorageFailure | 'refused-empty' | 'future-version' };

export interface WriteAutosaveOptions {
  /** Explicit "new report": an empty snapshot may replace a non-empty one (the previous text is backed up first). */
  allowEmpty?: boolean;
  /** The text this session wrote last: when the stored text is identical nobody else touched the key and the safety reads are skipped. */
  known?: string | undefined;
}

/**
 * Stores `snapshot` under the autosave key, unless that would lose something. Never throws.
 * Order: read what is there -> refuse a newer schema -> refuse empty-over-non-empty -> back up -> write.
 */
export function writeAutosave(storage: StorageLike, snapshot: LegacySnapshot, opts: WriteAutosaveOptions = {}): AutosaveWrite {
  const got = safeGet(storage, STORAGE_KEYS.autosave);
  if (!got.ok) return { ok: false, reason: got.failure };
  const existing = got.value;
  const ours = existing !== null && opts.known !== undefined && existing === opts.known;
  if (existing && !ours) {
    let parsed: unknown;
    let unreadable = false;
    try {
      parsed = JSON.parse(existing);
    } catch {
      unreadable = true;
    }
    if (unreadable) {
      quarantine(storage, existing);
    } else {
      const v = (parsed as { version?: unknown } | null)?.version;
      if (typeof v === 'number' && v > SNAPSHOT_VERSION) return { ok: false, reason: 'future-version' };
      if (!opts.allowEmpty && isEmptySnapshot(snapshot)) {
        const prior = normalizeSnapshot(parsed, { origin: 'autosave' });
        if (prior.ok && !isEmptySnapshot(prior.snapshot)) return { ok: false, reason: 'refused-empty' };
        if (!prior.ok) quarantine(storage, existing);
      }
    }
  } else if (existing && ours && !opts.allowEmpty && isEmptySnapshot(snapshot) && existing !== '') {
    // Our own last write: still protect against an accidental wipe of a non-empty report (a bug elsewhere must not erase work).
    const prior = normalizeSnapshot(safeParse(existing), { origin: 'autosave' });
    if (prior.ok && !isEmptySnapshot(prior.snapshot)) return { ok: false, reason: 'refused-empty' };
  }
  const raw = JSON.stringify(snapshot);
  try {
    storage.setItem(STORAGE_KEYS.autosave, raw);
  } catch (e) {
    return { ok: false, reason: classifyStorageError(e) };
  }
  return { ok: true, raw, bytes: raw.length };
}

function safeParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** Copies the current autosave to `cspm2_report_backup_prev` (only when it holds work and differs from the backup). True when a copy exists afterwards. */
export function backupPrev(storage: StorageLike): boolean {
  const got = safeGet(storage, STORAGE_KEYS.autosave);
  if (!got.ok || !got.value) return false;
  const parsed = normalizeSnapshot(safeParse(got.value), { origin: 'autosave' });
  if (parsed.ok && isEmptySnapshot(parsed.snapshot)) return false;
  const prev = safeGet(storage, STORAGE_KEYS.backupPrev);
  if (prev.ok && prev.value === got.value) return true;
  if (safeSet(storage, STORAGE_KEYS.backupPrev, got.value)) return true;
  // Full: drop the old backup and retry once (the new text is the more valuable one).
  safeRemove(storage, STORAGE_KEYS.backupPrev);
  return safeSet(storage, STORAGE_KEYS.backupPrev, got.value);
}

/** Removes the autosave (explicit "new report" only; the caller backs up first). */
export function clearAutosave(storage: StorageLike): boolean {
  return safeRemove(storage, STORAGE_KEYS.autosave) && safeRemove(storage, STORAGE_KEYS.ctx);
}

/* ------------------------------------------------------------------ sidecar */

interface CtxEnvelope {
  v: 1;
  /** `fnv1a` of the autosave text this context belongs to. */
  forAutosave: string;
  ctx: DocCtx;
}

export function writeCtx(storage: StorageLike, ctx: DocCtx, autosaveRaw: string): boolean {
  const envelope: CtxEnvelope = { v: 1, forAutosave: fnv1a(autosaveRaw), ctx };
  return safeSet(storage, STORAGE_KEYS.ctx, JSON.stringify(envelope));
}

/** The sidecar, only when it belongs to `autosaveRaw` (else a legacy write happened in between: the context is stale and ignored). */
export function readCtx(storage: StorageLike, autosaveRaw: string): DocCtx | null {
  const got = safeGet(storage, STORAGE_KEYS.ctx);
  if (!got.ok || !got.value) return null;
  const parsed = safeParse(got.value) as Partial<CtxEnvelope> | null;
  if (!parsed || parsed.v !== 1 || parsed.forAutosave !== fnv1a(autosaveRaw) || !parsed.ctx || typeof parsed.ctx !== 'object') return null;
  const c = parsed.ctx as Partial<DocCtx>;
  const loaded = c.loaded && typeof c.loaded.version === 'string' ? { version: c.loaded.version, status: c.loaded.status === 'draft' || c.loaded.status === 'published' ? c.loaded.status : null } : null;
  const um = c.unmatchedMemory && Array.isArray(c.unmatchedMemory.entries) ? { entries: c.unmatchedMemory.entries, scope: c.unmatchedMemory.scope ?? null } : null;
  return {
    productId: typeof c.productId === 'string' && c.productId ? c.productId : null,
    loaded,
    riskAuto: c.riskAuto === true,
    unmatchedMemory: um,
    savedAt: typeof c.savedAt === 'number' && Number.isFinite(c.savedAt) ? c.savedAt : null,
    summaryApproved: c.summaryApproved === true,
    baselineChosen: c.baselineChosen === true,
    tempReviewed: c.tempReviewed === true,
    duplicatePairs: typeof c.duplicatePairs === 'number' && Number.isFinite(c.duplicatePairs) ? c.duplicatePairs : null,
    pendingMemory: sanitizePending(c.pendingMemory),
  };
}

/* ------------------------------------------------------------------ other tabs */

/** Calls `onChange` when ANOTHER tab / the legacy app wrote or cleared the autosave key. Returns the unsubscribe. */
export function watchAutosave(target: Pick<Window, 'addEventListener' | 'removeEventListener'>, onChange: () => void): () => void {
  const handler = (e: StorageEvent) => {
    if (e.key === null || e.key === STORAGE_KEYS.autosave) onChange();
  };
  target.addEventListener('storage', handler);
  return () => target.removeEventListener('storage', handler);
}

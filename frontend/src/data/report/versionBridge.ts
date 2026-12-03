import { readDefaults } from '../../lib/report/defaults';
import { EMPTY_CTX, type DocCtx } from '../../lib/report/doc';
import { readBaseline, replaceReason, writeBaseline, type ReplaceReason } from '../../lib/report/replaceGuard';
import { docHash } from '../../lib/report/snapshot';
import type { StorageLike } from '../../lib/report/persistence';
import { browserStorage, liveReportDoc } from './instances';
import type { LoadOrigin, LoadResult, ReportDocStore } from './store';

/**
 * The seam between the working report and the version / file round trip (Phase 5 package B). Everything here works on the LIVE
 * document (the mock one has no storage and is never replaced from a server).
 *
 * "Saved" has one definition: the `docHash` of the report (meta + findings, as a version would contain them) equals the baseline
 * written when the report was last saved as a version or loaded from a version / state / file. The baseline lives in its own
 * localStorage key (`replaceGuard.ts`), so a reload keeps it and the legacy app never sees it.
 */

/** What a version save / publish tells the document. */
export interface SavedVersionInfo {
  productId: string;
  version: string;
  status: 'draft' | 'published';
}

/**
 * After a version was saved (draft) or published: the report now IS that version (`ctx.loaded`, `ctx.productId`), the baseline is
 * its hash, and the autosave is flushed at once, so `isDirty()` is false until the next edit.
 */
export function markReportSaved(info: SavedVersionInfo, store: ReportDocStore = liveReportDoc, storage: StorageLike = browserStorage): void {
  store.getState().hydrate();
  const hash = store.getState().hash();
  store.getState().mutate((s) => ({ ctx: { ...s.ctx, productId: info.productId, loaded: { version: info.version, status: info.status } } }), { flush: true });
  writeBaseline(storage, hash);
}

/** A version of the loaded product changed status (published from the Versions tab): keep `ctx.loaded` truthful. */
export function syncLoadedStatus(productId: string, version: string, status: 'draft' | 'published', store: ReportDocStore = liveReportDoc): void {
  const s = store.getState();
  if (!s.hydrated || s.ctx.productId !== productId || s.ctx.loaded?.version !== version || s.ctx.loaded.status === status) return;
  s.mutate((cur) => ({ ctx: { ...cur.ctx, loaded: { version, status } } }), { flush: true });
}

/** Would replacing the working report lose something? (`null` = no, just replace.) Hydrates the live document first. */
export function replaceGuardReason(store: ReportDocStore = liveReportDoc, storage: StorageLike = browserStorage): ReplaceReason | null {
  store.getState().hydrate();
  const s = store.getState();
  const defaults = readDefaults(storage);
  return replaceReason({
    meta: s.meta,
    findings: s.findings,
    formDraft: s.formDraft,
    hash: docHash(s),
    baseline: readBaseline(storage),
    defaults: defaults.kind === 'ok' ? defaults.defaults : null,
  });
}

export interface LoadReportOptions {
  origin: LoadOrigin;
  /** Sidecar to start the loaded report with (a version: its product and `loaded`). A file / state starts with none. */
  ctx?: Partial<DocCtx>;
  store?: ReportDocStore;
  storage?: StorageLike;
}

/**
 * Replaces the working report (the caller has asked the replace guard) and makes the loaded content the baseline. The store backs
 * the previous report up and flushes at once. Returns the store's own result (a snapshot it cannot read changes nothing).
 */
export function loadReport(raw: unknown, options: LoadReportOptions): LoadResult {
  const store = options.store ?? liveReportDoc;
  const storage = options.storage ?? browserStorage;
  const result = store.getState().loadSnapshot(raw, options.origin, { ...EMPTY_CTX, ...options.ctx });
  if (result.ok) writeBaseline(storage, store.getState().hash());
  return result;
}

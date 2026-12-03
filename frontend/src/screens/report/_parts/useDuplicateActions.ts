import { useCallback, useEffect, useMemo, useState } from 'react';
import { useStore } from 'zustand';
import { useDataMode } from '../../../api/dataMode';
import type { DuplicatePair } from '../../../api/domain';
import { ApiError } from '../../../api/errors';
import { useVersions } from '../../../data/versions';
import { findingIndex } from '../../../data/report/hooks';
import { liveReportDoc } from '../../../data/report/instances';
import { useReportPorts } from '../../../data/report/ports';
import { translate } from '../../../i18n';
import { toast } from '../../../kit/overlays';
import { countLivePairs } from '../../../lib/report/duplicates';
import { memorySubscriptionsForSave } from '../../../lib/report/memoryMatch';
import { DUPLICATE_PAIRS } from '../../../mocks/ext-report-core';
import type { DetectFn } from './DuplicatesDialog';
import { memorySubscriptions, writeNote, type MemoryNote } from './memoryEffects';
import { duplicatesBlockedReason, type MockFlags } from './mockFlags';
import type { WorkspaceCtx } from './workspaceCtx';

/** Mock numbers of the "large product" confirmation (legacy `categoriesOverLimit`), shown by `?dups=large`. */
const LARGE_CATEGORIES: ReadonlyArray<{ category: string; count: number }> = [
  { category: 'CSPM', count: 3400 },
  { category: 'VULN', count: 2100 },
];

/**
 * MOCK scenarios (`?dups=large|error|warn`) wrapped around the port's answer, so the dialog runs the SAME code in mock and live mode:
 * large = ask for confirmation first, error = a 502, warn = the answer plus a warning line. Pure, exported for tests.
 */
export function scenarioDetect(scenario: MockFlags['dups'], detect: DetectFn, warning: string): DetectFn {
  if (scenario === 'normal') return detect;
  return async (opts) => {
    if (scenario === 'error') throw new ApiError({ status: 502, kind: 'server', message: 'mock duplicate detection failure' });
    if (scenario === 'large' && !opts.confirmed) return { kind: 'confirm', categoriesOverLimit: LARGE_CATEGORIES.map((c) => ({ ...c })) };
    const result = await detect(opts);
    return scenario === 'warn' && result.kind === 'result' ? { ...result, warnings: [warning, ...result.warnings] } : result;
  };
}

/** The stored reason of the product-memory entry a merge writes: Hebrew like the legacy app, whatever the UI language (it is report data). */
export const mergedReason = (keepId: string): string => translate('he', 'scr.report-live-f.dup.mergedNote', { id: keepId });

/**
 * Package F: the duplicates dialog state, merging a pair and whether detection is available.
 *  - Live mode: needs the report's product (`ctx.productId`), a SAVED version of it (the server reads the newest draft else published snapshot)
 *    and at least 2 findings. Detection goes through `useReportPorts().duplicates` (GET .../detect-duplicates).
 *  - Merging deletes the dropped finding through `ws.remove` and records it in product memory as `deleted`, reason "merged with X", one entry per
 *    contributing subscription (`useReportPorts().memory`); Undo puts the finding back AND removes those entries. Viewers cannot merge.
 *  - The number of pairs still actionable is written to `ctx.duplicatePairs` of the report document (readiness reads it).
 */
export function useDuplicateActions(ctx: WorkspaceCtx) {
  const { list, ws, byId, activeId, setActiveId, memoryLine, memoryCtx, flags, canWrite, t, tp } = ctx;
  const live = useDataMode() === 'live';
  const ports = useReportPorts();
  const [dupOpen, setDupOpen] = useState(false);
  // The pairs of the last detection, bound to the product they were found for (another product = not checked yet).
  const [found, setFound] = useState<{ productId: string | null; pairs: readonly DuplicatePair[] } | null>(null);

  // LIVE: the product the report targets, and whether it has a saved version to compare against. MOCK: the `?product=` / `?snapshot=` switches.
  if (live) liveReportDoc.getState().hydrate();
  const liveProductId = useStore(liveReportDoc, (s) => s.ctx.productId);
  const versions = useVersions(live ? liveProductId : null);
  const productId = live ? liveProductId : flags.hasProduct ? 'mock-product' : null;
  const hasSnapshot = live ? (versions.data?.length ?? 0) > 0 : flags.hasSnapshot;

  /** Why detection is unavailable (`noProduct` / `noSnapshot` / `tooFew`), or null. */
  const dupBlocked = duplicatesBlockedReason({ hasProduct: productId !== null, hasSnapshot }, list.length);

  const detect = useMemo<DetectFn>(() => {
    const base: DetectFn = (opts) => (productId ? ports.duplicates.detect(productId, opts) : Promise.reject(new ApiError({ status: 404, kind: 'notFound', message: 'no product' })));
    return live ? base : scenarioDetect(flags.dups, base, t('scr.report-findings.dup.warning'));
  }, [live, ports, productId, flags.dups, t]);

  const detected = found && found.productId === productId ? found.pairs : null;
  const onDetected = useCallback((pairs: readonly DuplicatePair[]) => setFound({ productId, pairs }), [productId]);

  /** The readiness number: pairs that can still be acted on, written to the document (live) once a detection has run. */
  const pairCount = detected ? countLivePairs(detected, list) : live ? null : DUPLICATE_PAIRS.length;
  useEffect(() => {
    if (!live || detected === null) return;
    const store = liveReportDoc.getState();
    if (store.ctx.duplicatePairs !== pairCount) store.setCtx({ duplicatePairs: pairCount });
  }, [live, detected, pairCount]);

  /** Merge two duplicates: the dropped one is deleted and remembered as "merged with X" (duplicates.js 291-297). */
  const keepOne = useCallback(
    (keepId: string, dropId: string) => {
      if (!canWrite) return;
      const dropped = byId(dropId);
      if (!dropped) return;
      const snapshot = list;
      // The product-memory entries of the dropped finding: from the document's own `_source*` / `_ruleKey` fields (live) or the mock model.
      const raw = live ? findingIndex(liveReportDoc.getState().findings).get(dropId) : undefined;
      const subscriptions = live ? memorySubscriptionsForSave(raw) : memorySubscriptions(dropped);
      const title = raw?.title ?? dropped.title;
      const ruleKey = raw?._ruleKey;
      const reason = mergedReason(keepId);
      const mockNote = live ? null : writeNote(dropped, memoryCtx);

      ws.remove([dropId]);
      if (activeId === dropId) setActiveId(keepId);

      const finish = (written: string[], failed: number) => {
        const note: MemoryNote | null = live
          ? productId === null
            ? { kind: 'noProduct' }
            : subscriptions.length === 0
              ? { kind: 'noSubscription' }
              : { kind: 'merged', id: keepId }
          : mockNote && mockNote.kind === 'saved'
            ? { kind: 'merged', id: keepId }
            : mockNote;
        const undo = () => {
          ws.replace(snapshot);
          if (productId) for (const subscription of written) void ports.memory.remove(productId, { subscription, title, ...(ruleKey ? { ruleKey } : {}) }).catch(() => undefined);
        };
        const message = memoryLine(t('scr.report-findings.toast.dupRemoved', { id: dropId }), [note]);
        const action = { label: t('scr.report-findings.toast.undo'), onClick: undo };
        if (failed > 0) toast.warning(t('scr.report-live-f.dup.memoryFailed', { id: dropId }), { action });
        else toast.success(message, { action });
      };

      if (!productId || subscriptions.length === 0) {
        finish([], 0);
        return;
      }
      void Promise.allSettled(subscriptions.map((subscription) => ports.memory.write(productId, { subscription, title, reason, source: 'deleted', ...(ruleKey ? { ruleKey } : {}) }))).then((results) => {
        const written = subscriptions.filter((_s, i) => results[i]?.status === 'fulfilled');
        finish(written, subscriptions.length - written.length);
      });
    },
    [canWrite, byId, list, live, memoryCtx, ws, activeId, setActiveId, productId, ports, memoryLine, t],
  );

  /** The menu line under "Detect duplicates": the live count after a detection, a hint before it. */
  const dupHint =
    pairCount === null ? t('scr.report-live-f.dup.hint.idle') : tp('scr.report-findings.menu.duplicatesHint', pairCount);

  return { dupOpen, setDupOpen, keepOne, dupBlocked, dupHint, pairCount, detect, canMerge: canWrite, onDetected };
}

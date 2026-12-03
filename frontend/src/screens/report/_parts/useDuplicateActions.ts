import { useState } from 'react';
import { DUPLICATE_PAIRS } from '../../../mocks/ext-report-core';
import { writeNote, type MemoryNote } from './memoryEffects';
import { duplicatesBlockedReason } from './mockFlags';
import type { WorkspaceCtx } from './workspaceCtx';

/** Package F seam: the duplicates dialog state, merging a pair and whether detection is available. */
export function useDuplicateActions(ctx: WorkspaceCtx) {
  const { list, ws, byId, activeId, setActiveId, withUndo, memoryLine, memoryCtx, flags, t } = ctx;
  const [dupOpen, setDupOpen] = useState(false);

  /** Merge two duplicates: the dropped one is remembered as "merged with X" (duplicates.js 291-297). */
  const keepOne = (keepId: string, dropId: string) => {
    const snapshot = list;
    const dropped = byId(dropId);
    const w = dropped ? writeNote(dropped, memoryCtx) : null;
    const note: MemoryNote | null = w && w.kind === 'saved' ? { kind: 'merged', id: keepId } : w;
    ws.remove([dropId]);
    if (activeId === dropId) setActiveId(keepId);
    withUndo(memoryLine(t('scr.report-findings.toast.dupRemoved', { id: dropId }), [note]), snapshot);
  };

  /** Why detection is unavailable (`noProduct` / `noSnapshot` / `tooFew`), or null. */
  const dupBlocked = duplicatesBlockedReason(flags, list.length);

  return { dupOpen, setDupOpen, keepOne, dupBlocked, pairs: DUPLICATE_PAIRS, pairCount: DUPLICATE_PAIRS.length, scenario: flags.dups };
}

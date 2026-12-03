import { useEffect, useRef, useState } from 'react';
import { confirm, toast } from '../../../kit/overlays';
import { NOW } from '../../../mocks';
import { AI_RECS_MARK, mockImprove, mockSummarizeRemediation } from '../../../mocks/ext-report-core';
import { enrichable, type WorkFinding } from './model';
import type { WorkspaceCtx } from './workspaceCtx';

export interface EnrichProgress {
  done: number;
  total: number;
  enriched: number;
}

/**
 * Package E seam: AI enrichment of the list. `runEnrich` is the per-finding enrichment loop (legacy `enrichFindingsWithAiSummaries`:
 * skips findings that are already summarised, shows progress, can be stopped); `improveFinding` is the detail pane's "improve with AI".
 * (The per-field "improve wording" buttons in the add/edit form use the separate `useAiImprove` hook.)
 */
export function useEnrichActions(ctx: WorkspaceCtx) {
  const { list, ws, byId, withUndo, aiEnabled, aiModel, t, tp } = ctx;
  const [enrich, setEnrich] = useState<EnrichProgress | null>(null);
  const enrichAbort = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      enrichAbort.current = true;
    };
  }, []);

  /** Ask a running enrichment to stop after the current finding. */
  const stopEnrich = () => {
    enrichAbort.current = true;
  };

  const runEnrich = async (ids: string[]) => {
    if (ids.length === 0) return;
    if (!aiEnabled) {
      toast.error(t('scr.report.ai.err501'));
      return;
    }
    const targets = ids.map(byId).filter((f): f is WorkFinding => !!f && enrichable(f));
    if (targets.length === 0) {
      toast.info(t('scr.report-findings.enrich.allDone'));
      return;
    }
    const skipped = ids.length - targets.length;
    const body = [tp('scr.report-findings.enrich.body', targets.length), t('scr.report-findings.enrich.model', { model: aiModel }), t('scr.report-findings.enrich.note')];
    if (skipped > 0) body.splice(1, 0, tp('scr.report-findings.enrich.skipped', skipped));
    if (!(await confirm({ title: t('scr.report-findings.enrich.title'), message: body, confirmLabel: t('scr.report-findings.enrich.start') }))) return;
    const snapshot = list;
    enrichAbort.current = false;
    let enriched = 0;
    setEnrich({ done: 0, total: targets.length, enriched });
    for (const [i, f] of targets.entries()) {
      if (enrichAbort.current || !alive.current) break;
      await new Promise((resolve) => window.setTimeout(resolve, 300));
      if (enrichAbort.current || !alive.current) break;
      ws.patch([f.id], { recommendations: [`${AI_RECS_MARK} ${mockSummarizeRemediation(f.recommendations)}`, ...f.recommendations], aiEnriched: true, updatedAt: NOW });
      enriched += 1;
      if (alive.current) setEnrich({ done: i + 1, total: targets.length, enriched });
    }
    if (!alive.current) return;
    setEnrich(null);
    if (enriched > 0) withUndo(tp(enrichAbort.current ? 'scr.report-findings.toast.enrichedStopped' : 'scr.report-findings.toast.enriched', enriched), snapshot);
    else toast.info(t('scr.report-findings.enrich.stopped'));
  };

  /** Detail pane "improve with AI": rewrites description and impact of one finding (deterministic mock), with Undo. */
  const improveFinding = (f: WorkFinding) => {
    if (!aiEnabled) {
      toast.error(t('scr.report.ai.err501'));
      return;
    }
    const snapshot = list;
    ws.patch([f.id], { description: mockImprove(f.description), impact: mockImprove(f.impact), aiEnriched: true, updatedAt: NOW });
    withUndo(t('scr.report-findings.toast.aiImproved'), snapshot);
  };

  return { enrich, runEnrich, stopEnrich, improveFinding };
}

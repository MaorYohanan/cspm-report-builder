import { useEffect, useRef, useState } from 'react';
import { useDataMode } from '../../../api/dataMode';
import { aiIssueMessageKey } from '../../../data/ai';
import { isEnrichCandidate, runEnrichment, withSummary, type EnrichProgress, type EnrichTarget } from '../../../data/aiEnrich';
import { useReportPorts } from '../../../data/report/ports';
import { confirm, toast } from '../../../kit/overlays';
import { NOW } from '../../../mocks';
import { enrichable, isEnriched, type WorkFinding } from './model';
import type { WorkspaceCtx } from './workspaceCtx';

export type { EnrichProgress } from '../../../data/aiEnrich';

/**
 * Package E: AI REMEDIATION ENRICHMENT of the list (legacy `enrichFindingsWithAiSummaries`). `runEnrich(ids)` is the batch (bulk bar, list
 * menu), `improveFinding(f)` the detail pane's AI action: BOTH do the same thing for one or many findings, they never rewrite the
 * description or impact. A short summary of the remediation steps is unshifted into the recommendations with the robot mark.
 *
 * The loop itself (skip rules, 429/502 backoff, 500 ms gap, per-title cache, calls-per-minute budget) is `data/aiEnrich.ts`; this hook adds
 * what only the workspace knows: the opt-in confirm (the finding text goes to Gemini), the writes through `ws` (so autosave follows),
 * progress with Stop, ONE undo for the whole batch, and the messages. Viewers never reach it (`canWrite`).
 * (The per-field "improve wording" buttons of the form use the separate `useAiImprove` hook.)
 */
export function useEnrichActions(ctx: WorkspaceCtx) {
  const { canWrite, aiEnabled, aiModel, t, tp } = ctx;
  const { ai } = useReportPorts();
  const live = useDataMode() === 'live';
  const [enrich, setEnrich] = useState<EnrichProgress | null>(null);
  // The loop outlives the render that started it: it always reads the CURRENT workspace through this ref.
  const latest = useRef(ctx);
  const alive = useRef(true);
  const running = useRef<AbortController | null>(null);
  useEffect(() => {
    latest.current = ctx;
  });
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      running.current?.abort();
    };
  }, []);

  /** Ask a running enrichment to stop: the request in flight is aborted, what was already added stays (and can be undone). */
  const stopEnrich = () => {
    running.current?.abort();
  };

  const runEnrich = async (ids: string[]) => {
    if (ids.length === 0 || !canWrite) return;
    if (!aiEnabled) {
      toast.error(t('scr.report.ai.err501'));
      return;
    }
    if (running.current) {
      toast.info(t('scr.report.ai.live.enrich.busy'));
      return;
    }
    const found = ids.map(ctx.byId).filter((f): f is WorkFinding => !!f);
    const targets = found.filter((f) => enrichable(f) && isEnrichCandidate(f));
    if (targets.length === 0) {
      toast.info(t('scr.report-findings.enrich.allDone'));
      return;
    }
    const skipped = ids.length - targets.length;
    const body = [tp('scr.report-findings.enrich.body', targets.length), t('scr.report-findings.enrich.model', { model: aiModel }), t('scr.report.ai.live.enrich.privacy'), t('scr.report.ai.live.enrich.budget'), t('scr.report-findings.enrich.note')];
    if (skipped > 0) body.splice(1, 0, tp('scr.report.ai.live.enrich.skipped', skipped));
    if (!(await confirm({ title: t('scr.report-findings.enrich.title'), message: body, confirmLabel: t('scr.report-findings.enrich.start') }))) return;
    if (!alive.current || running.current) return;

    const ctl = new AbortController();
    running.current = ctl;
    const stamp = () => (live ? new Date().toISOString() : NOW);
    /** The findings as they were before the run wrote anything, for the single undo. */
    const originals = new Map<string, WorkFinding>();
    for (const f of targets) originals.set(f.id, f);
    const written = new Set<string>();

    const result = await runEnrichment({
      targets: targets.map<EnrichTarget>((f) => ({ id: f.id, title: f.title, description: f.description, recommendations: f.recommendations })),
      summarize: (input, signal) => ai.summarizeRemediation(input, signal),
      model: aiModel,
      signal: ctl.signal,
      onProgress: (p) => {
        if (alive.current) setEnrich(p);
      },
      apply: (target, summary) => {
        const now = latest.current.byId(target.id);
        // The finding was deleted, or enriched by someone else, while the request was in flight: write nothing.
        if (!now || isEnriched(now)) return false;
        latest.current.ws.patchEach([target.id], (f) => (isEnriched(f) ? {} : { recommendations: withSummary(f.recommendations, summary), aiEnriched: true, updatedAt: stamp() }));
        written.add(target.id);
        return true;
      },
    });
    running.current = null;
    if (!alive.current) return;
    setEnrich(null);

    if (result.stopped) {
      const key = aiIssueMessageKey(result.stopped);
      toast.error(t('scr.report.ai.live.enrich.failed', { done: ctx.n(result.enriched.length), total: ctx.n(result.total), reason: key ? t(key) : '' }));
    } else if (result.skipped.length > 0 && result.enriched.length > 0) {
      toast.info(tp('scr.report.ai.live.enrich.skippedFailed', result.skipped.length));
    }
    if (result.enriched.length > 0) {
      // ONE undo for the whole batch: the CURRENT list with only the enriched findings put back (edits made meanwhile survive).
      const snapshot = latest.current.list.map((f) => {
        const was = originals.get(f.id);
        return was && written.has(f.id) ? { ...f, recommendations: [...was.recommendations], aiEnriched: isEnriched(was), updatedAt: was.updatedAt } : f;
      });
      latest.current.withUndo(tp(result.cancelled || result.stopped ? 'scr.report-findings.toast.enrichedStopped' : 'scr.report-findings.toast.enriched', result.enriched.length), snapshot);
    } else if (result.cancelled) toast.info(t('scr.report-findings.enrich.stopped'));
  };

  /** Detail pane AI action: the same enrichment for the one finding (confirm, progress, undo). */
  const improveFinding = (f: WorkFinding) => {
    void runEnrich([f.id]);
  };

  return { enrich, runEnrich, stopEnrich, improveFinding };
}

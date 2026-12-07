import { useCallback, useEffect, useRef, useState } from 'react';
import { useDataMode } from '../../../api/dataMode';
import { aiIssueMessageKey } from '../../../data/ai';
import { CallBudget, isEnrichCandidate, runEnrichment, withSummary, type EnrichProgress, type EnrichTarget } from '../../../data/aiEnrich';
import { useReportDoc, useReportDocStore } from '../../../data/report/hooks';
import { useReportPorts } from '../../../data/report/ports';
import { mutateBudget } from '../../../data/throttle';
import { useI18n } from '../../../i18n';
import { toast } from '../../../kit/overlays';
import { useAiSettings } from '../../../lib/aiSettings';
import { findingToLegacy } from '../../../lib/report/convert';
import type { DocFinding } from '../../../lib/report/doc';
import { applyMemoryToFindings, buildRuleKey, computeUnmatchedEntries, type ApplyMemoryResult, type MemoryListEntry, type RuleKeyItem, type SeenItem } from '../../../lib/report/memoryMatch';
import { applyPlan, planTemplates, type TemplatePlanItem } from '../../../lib/report/templates/plan';
import type { LegacyFinding } from '../../../lib/report/legacy';
import { itemTitle } from '../../../lib/wiz/extract';
import { rulesGate } from '../../../lib/wiz/filters';
import { createBuildApi } from '../../../lib/wiz/build';
import { runImport } from '../../../lib/wiz/pipeline';
import type { ExistingFinding, ImportInput, ImportPlan, WizResolvedSubscription, WizRowView } from '../../../lib/wiz/types';
import { enrichable } from '../_parts/model';
import { useMockFlags } from '../_parts/mockFlags';
import type { ImportOptions, WizRulesState } from './ctx';
import type { WizScopeInput } from '../../../api/domain';

/** One finding the smart-template plan fits: what the offer dialog lists (the TITLE is never touched, only the text below it). */
export interface PlannedOffer {
  /** Index of the finding in the import's created list. */
  index: number;
  title: string;
  severity: string;
  category: string;
  /** The description as it comes from Wiz, and as the template would write it. */
  before: string;
  after: string;
}

export interface TemplateOffer {
  /** How many findings the import creates. */
  total: number;
  planned: PlannedOffer[];
}

/** `offer`: the opt-in card asks whether to enrich; nothing is sent anywhere until the user starts it. */
export interface EnrichState {
  /** Findings the enrichment would send. */
  total: number;
  done: number;
  /** Summaries written (known when finished). */
  enriched?: number;
  phase: 'offer' | 'running' | 'finished';
  /** A pause (the shared call budget or a 429 / 502 retry) is running. */
  waitSeconds?: number;
}

export interface MemoryReport {
  /** Permanent exceptions restored on the new findings ('excepted' / 'deleted'). */
  matched: number;
  acknowledged: number;
  /** Findings flagged because a temporary exception of the last report was consumed. */
  temporary: number;
  /** Restored by the rule key only (the title changed). */
  loose: number;
  /** Remembered entries that matched no finding (the stale strip of the findings step lists them). */
  stale: number;
  /** New findings the memory looked at. */
  total: number;
  /** The run was partial (a type failed or the fetch was incomplete): entries are not marked stale (legacy stale-guard). */
  staleSkipped: boolean;
  /** Why memory could not be applied at all. */
  skipped: 'no-product' | 'no-subscription' | 'unavailable' | null;
}

export interface ImportFlowArgs {
  canWrite: boolean;
  rules: WizRulesState;
  scope: WizScopeInput | null;
  resolved: WizResolvedSubscription | null;
  /** Rows that are now in the report (marked "imported" on screen). */
  onImported: (rowIds: readonly string[]) => void;
  /** Rows to unmark again (the Undo of a start-fresh import). */
  onUndone: (rowIds: readonly string[]) => void;
  /** Opens the findings step (the toast action). */
  goToFindings: () => void;
}

/** Mock mode runs the very same enrichment loop without the real-world pauses (the mock port answers at once). */
const MOCK_ENRICH_BUDGET = new CallBudget(1_000_000);
const MOCK_PRODUCT = 'mock-product';

const noop = (): void => undefined;

/**
 * THE IMPORT FLOW after "import selected" (Phase 6, S2). One function, in this order:
 *   1. `runImport` (pure, `lib/wiz`): filters, builders, merges, the counts. The report is NOT touched yet.
 *   2. smart templates (query and bulk only): `planTemplates` on the NEW findings; when a template fits, the offer dialog previews it and the user decides (cancel = nothing is
 *      imported). The title is never changed.
 *   3. product memory (query and bulk only): the product's memory is read and `applyMemoryToFindings` marks exceptions / acknowledgements / temporary flags on the NEW copies.
 *   4. ONE commit through `store.applyImport(plan)` (one rev bump, one autosave; "start fresh" replaces at this moment and the store takes the `backup_prev` copy).
 *   5. after the commit: the counts toast (with "go to the findings"), the Undo of a start-fresh import, consumed temporary memory entries removed (`?reason=consumed`, through
 *      the shared request budget, in the background), the stale-memory strip published (not after a partial run), and the opt-in AI enrichment OFFERED (never started here).
 * By-id imports exactly the nodes it was given and does nothing else (legacy): no filter, no template offer, no memory.
 */
export function useImportFlow(args: ImportFlowArgs) {
  const { t, tp, n } = useI18n();
  const live = useDataMode() === 'live';
  const store = useReportDocStore();
  const ports = useReportPorts();
  const flags = useMockFlags();
  const ctxProduct = useReportDoc((s) => s.ctx.productId);
  const productId = live ? ctxProduct : flags.hasProduct ? MOCK_PRODUCT : null;
  const aiEnabled = useAiSettings((s) => s.aiEnabled);
  const aiModel = useAiSettings((s) => s.model);

  const [offer, setOffer] = useState<TemplateOffer | null>(null);
  const [enrich, setEnrich] = useState<EnrichState | null>(null);
  const [memory, setMemory] = useState<MemoryReport | null>(null);

  const latest = useRef({ args, productId, aiEnabled, aiModel, t, tp, n });
  useEffect(() => {
    latest.current = { args, productId, aiEnabled, aiModel, t, tp, n };
  });
  const busy = useRef(false);
  const alive = useRef(true);
  const lifetime = useRef(new AbortController());
  const decide = useRef<((chosen: ReadonlySet<number> | null) => void) | null>(null);
  const enrichTargets = useRef<readonly string[]>([]);
  const enrichCtl = useRef<AbortController | null>(null);
  useEffect(() => {
    alive.current = true;
    lifetime.current = new AbortController();
    const life = lifetime.current;
    return () => {
      alive.current = false;
      life.abort();
      enrichCtl.current?.abort();
      decide.current?.(null);
    };
  }, []);

  /** Shows the offer and waits for the user: the indexes to apply, or null (cancel: import nothing). */
  const askTemplates = (planned: PlannedOffer[], total: number): Promise<ReadonlySet<number> | null> =>
    new Promise((resolve) => {
      decide.current = (chosen) => {
        decide.current = null;
        if (alive.current) setOffer(null);
        resolve(chosen);
      };
      setOffer({ total, planned });
    });

  const answerOffer = useCallback((chosen: ReadonlySet<number> | null) => decide.current?.(chosen), []);

  /** Consumed temporary entries: one DELETE each, one at a time, each through the shared request budget; a failure is swallowed (legacy: fire and forget). */
  const consume = (pid: string, items: ReadonlyArray<{ subscription: string; title: string }>): void => {
    if (items.length === 0) return;
    void (async () => {
      for (const item of items) {
        try {
          await mutateBudget.acquire({ signal: lifetime.current.signal });
          await ports.memory.remove(pid, { subscription: item.subscription, title: item.title, marker: 'consumed' }, lifetime.current.signal);
        } catch {
          if (lifetime.current.signal.aborted) return;
        }
      }
    })();
  };

  const runFlow = async (views: readonly WizRowView[], opts: ImportOptions): Promise<boolean> => {
    const cur = latest.current;
    const tr = cur.t;
    const path = opts.source;
    const gate = rulesGate(cur.args.rules, path);
    if (!gate.ok) {
      toast.error(tr('scr.report-wiz-c.blocked'));
      return false;
    }
    const doc = store.getState();
    doc.hydrate();
    const replaceAll = opts.replaceAll === true && path !== 'by-id';
    const state = store.getState();
    const existing: ExistingFinding[] = replaceAll ? [] : state.findings.map((f) => ({ uid: f.uid, legacy: findingToLegacy(f, { wizSourceId: true }) }));
    const subscription = cur.args.scope?.subscription.trim() ?? '';
    const failedTypes = opts.failedTypes ?? [];
    const partial = opts.partialRun === true || failedTypes.length > 0 || opts.complete === false;
    const input: ImportInput = {
      path,
      items: views.map((v) => v.item),
      existing,
      rules: gate.rules,
      subscription,
      resolved: cur.args.resolved,
      complete: !partial,
      ensureSubscription: true,
      ...(failedTypes.length > 0 ? { failedTypes } : {}),
      ...(opts.seen ? { seen: opts.seen } : {}),
    };

    /* 1. the pipeline (pure) */
    let result: ReturnType<typeof runImport>;
    try {
      result = runImport(input, createBuildApi());
    } catch {
      toast.error(tr('scr.report-wiz-c.error.build'));
      return false;
    }
    const nothing = result.created.length === 0 && result.updates.length === 0 && result.removedUids.length === 0;
    if (nothing) {
      // Nothing to write (and a "start fresh" must not empty the report for nothing).
      const { skipped, filteredBuiltin, filteredRule } = result.counts;
      if (skipped > 0) toast.info(tr('scr.report-wiz-c.nothing.skipped', { count: cur.n(skipped) }));
      else if (filteredBuiltin + filteredRule > 0) toast.warning(tr('scr.report-wiz-c.nothing.filtered'));
      else toast.warning(tr('scr.report-wiz-c.nothing.empty'));
      return false;
    }

    /* 2. smart templates on the NEW findings */
    let templates = 0;
    if (path !== 'by-id') {
      const plan = planTemplates(result.created);
      if (plan.length > 0) {
        const planned: PlannedOffer[] = plan.map((p, i) => ({
          index: i,
          title: p.finding.title,
          severity: p.finding.severity,
          category: p.finding.category,
          before: p.finding.description,
          after: p.fields.description,
        }));
        const chosen = await askTemplates(planned, result.created.length);
        if (chosen === null || !alive.current) return false;
        const picked: Array<TemplatePlanItem<LegacyFinding>> = plan.filter((_, i) => chosen.has(i));
        templates = applyPlan(picked);
      }
    }

    /* 3. product memory on the NEW copies */
    let memoryApplied: ApplyMemoryResult | null = null;
    let entries: MemoryListEntry[] | null = null;
    let skipped: MemoryReport['skipped'] = null;
    const pid = latest.current.productId;
    if (path !== 'by-id') {
      if (!pid) skipped = 'no-product';
      else if (!subscription) skipped = 'no-subscription';
      else {
        try {
          entries = await ports.memory.list(pid, lifetime.current.signal);
        } catch {
          skipped = 'unavailable';
        }
        if (!alive.current) return false;
        if (entries) memoryApplied = applyMemoryToFindings(result.created, entries, subscription);
      }
    }

    /* 4. ONE commit */
    const before = replaceAll ? { findings: state.findings, unmatched: state.ctx.unmatchedMemory, duplicates: state.ctx.duplicatePairs } : null;
    const plan: ImportPlan = { path, replaceAll, created: result.created, updates: result.updates, removedUids: result.removedUids, counts: result.counts, seenNodes: result.seenNodes };
    const done = store.getState().applyImport(plan);
    if (!done.changed) return false;
    const rowIds = views.map((v) => v.id);
    latest.current.args.onImported(rowIds);

    /* 5. after the commit */
    const c = result.counts;
    const parts = [tr('scr.report-wiz-c.toast.imported', { count: cur.n(c.imported) })];
    if (c.consolidated) parts.push(tr('scr.report-wiz-c.toast.consolidated', { count: cur.n(c.consolidated) }));
    if (c.updated) parts.push(tr('scr.report-wiz-c.toast.updated', { count: cur.n(c.updated) }));
    if (c.skipped) parts.push(tr('scr.report-wiz-c.toast.skipped', { count: cur.n(c.skipped) }));
    if (templates) parts.push(tr('scr.report-wiz-c.toast.templates', { count: cur.n(templates) }));
    if (c.filteredBuiltin + c.filteredRule) parts.push(tr('scr.report-wiz-c.toast.filtered', { builtin: cur.n(c.filteredBuiltin), rule: cur.n(c.filteredRule) }));
    toast.success(parts.join(' '), { id: 'wiz-import-done', action: { label: tr('scr.report-wiz-c.toast.goToFindings'), onClick: latest.current.args.goToFindings } });

    if (before) {
      toast.info(tr('scr.report-wiz-c.fresh.done', { count: cur.n(done.replaced) }), {
        id: 'wiz-import-fresh',
        action: {
          label: tr('scr.report-wiz-c.fresh.undo'),
          onClick: () => {
            store.getState().mutate((s) => ({ findings: before.findings, ctx: { ...s.ctx, unmatchedMemory: before.unmatched, duplicatePairs: before.duplicates } }), { flush: true });
            latest.current.args.onUndone(rowIds);
            toast.success(latest.current.t('scr.report-wiz-c.fresh.undone'));
          },
        },
      });
    }

    if (path !== 'by-id') {
      const scope = { type: path === 'bulk' ? 'bulk' : 'single', productId: pid, subscription, queryType: path === 'query' ? (views[0]?.typeId ?? null) : null };
      let stale = 0;
      let unmatched: ReturnType<typeof computeUnmatchedEntries> = [];
      if (pid && entries && memoryApplied) {
        consume(pid, memoryApplied.tempToConsume);
        if (!partial) {
          const seen: SeenItem[] = [
            ...result.seenNodes.map((it) => ({ title: itemTitle(it.node, it.queryType), ruleKey: buildRuleKey(it.node as RuleKeyItem, it.queryType) })),
            ...store.getState().findings.map((f) => ({ subscription: f._sourceSubscription ?? '', title: f.title, ruleKey: f._ruleKey ?? null })),
          ];
          unmatched = computeUnmatchedEntries(entries, memoryApplied.matchedKeys, { subscription, queryType: scope.queryType, failedTypes }, seen);
        }
        stale = unmatched.length;
        const restored = memoryApplied.matched + memoryApplied.matchedAck;
        if (restored > 0) toast.info(tr('scr.report-wiz-d.memory.toast', { count: cur.n(restored) }), { id: 'wiz-import-memory' });
      }
      // Always published, like the legacy page: an empty list clears the strip of an earlier import.
      store.getState().setUnmatchedMemory(unmatched, scope);
      setMemory({
        matched: memoryApplied?.matched ?? 0,
        acknowledged: memoryApplied?.matchedAck ?? 0,
        temporary: memoryApplied?.tempFlagged ?? 0,
        loose: memoryApplied?.loose ?? 0,
        stale,
        total: result.created.length,
        staleSkipped: partial && skipped === null,
        skipped,
      });
    } else setMemory(null);

    // AI enrichment is only OFFERED (the text of the findings leaves the browser): the card asks, nothing runs until the user presses its button.
    const candidates = done.added.filter((f) => enrichable({ recommendations: f.recs }) && isEnrichCandidate({ recommendations: f.recs, description: f.description }));
    enrichCtl.current?.abort();
    enrichTargets.current = candidates.map((f) => f.uid);
    setEnrich(candidates.length > 0 && cur.args.canWrite ? { total: candidates.length, done: 0, phase: 'offer' } : null);
    return true;
  };

  /** Starts the import of these rows (a viewer cannot; one import at a time). Resolves true when the report was changed. */
  const begin = async (views: readonly WizRowView[], opts: ImportOptions): Promise<boolean> => {
    if (views.length === 0 || !latest.current.args.canWrite || busy.current) return false;
    busy.current = true;
    try {
      return await runFlow(views, opts);
    } finally {
      busy.current = false;
    }
  };

  /* ---------------------------------------------------------------- opt-in AI enrichment */
  const startEnrich = async (): Promise<void> => {
    const cur = latest.current;
    if (!enrich || enrich.phase !== 'offer' || !cur.aiEnabled || !cur.args.canWrite) return;
    const ctl = new AbortController();
    enrichCtl.current = ctl;
    setEnrich({ ...enrich, phase: 'running', done: 0 });
    const byUid = new Map<string, DocFinding>(store.getState().findings.map((f) => [f.uid, f]));
    const targets = enrichTargets.current.flatMap((uid) => {
      const f = byUid.get(uid);
      return f ? [{ id: f.uid, title: f.title, description: f.description, recommendations: f.recs } satisfies EnrichTarget] : [];
    });
    const progress = (p: EnrichProgress): void => {
      if (alive.current && !ctl.signal.aborted) setEnrich((s) => (s ? { ...s, done: p.done, total: p.total, ...(p.wait ? { waitSeconds: p.wait.seconds } : { waitSeconds: 0 }) } : s));
    };
    const result = await runEnrichment({
      targets,
      summarize: (input, signal) => ports.ai.summarizeRemediation(input, signal),
      model: cur.aiModel,
      signal: ctl.signal,
      onProgress: progress,
      apply: (target, summary) => {
        let wrote = false;
        store.getState().mutate((s) => {
          const f = s.findings.find((x) => x.uid === target.id);
          if (!f || (f.recs[0] ?? '').startsWith('\u{1F916}')) return;
          wrote = true;
          return { findings: s.findings.map((x) => (x.uid === target.id ? { ...x, recs: withSummary(x.recs, summary) } : x)) };
        });
        return wrote;
      },
      ...(live ? {} : { gapMs: 0, budget: MOCK_ENRICH_BUDGET }),
    });
    if (enrichCtl.current === ctl) enrichCtl.current = null;
    if (!alive.current) return;
    if (result.cancelled) return; // the card was closed: nothing more to say
    setEnrich({ total: result.total, done: result.done, enriched: result.enriched.length, phase: 'finished' });
    if (result.stopped) {
      const key = aiIssueMessageKey(result.stopped);
      toast.error(cur.t('scr.report-wiz-e.enrich.stopped', { done: cur.n(result.enriched.length), total: cur.n(result.total), reason: key ? cur.t(key) : '' }));
    } else toast.success(cur.t('scr.report-wiz-import.enrich.toast', { count: cur.n(result.enriched.length) }));
  };

  const closeEnrich = (): void => {
    enrichCtl.current?.abort();
    enrichCtl.current = null;
    setEnrich(null);
  };

  return { offer, enrich, memory, begin, answerOffer, startEnrich: () => void startEnrich(), closeEnrich, noop };
}

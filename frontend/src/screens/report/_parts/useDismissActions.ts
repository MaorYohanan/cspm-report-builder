import { useEffect, useRef, useState } from 'react';
import { confirm, promptText, toast } from '../../../kit/overlays';
import { isTypingTarget } from '../../../kit/shared/isTypingTarget';
import { NOW, type ExceptionKind } from '../../../mocks';
import type { MemoryAction, MemoryPlan } from '../../../lib/report/memorySync';
import { renumberIds } from '../../../lib/report/findingEdit';
import type { DetailActions } from './DetailPane';
import { overlayOpen } from './dom';
import { blockedKinds } from './formModel';
import type { WorkFinding } from './model';
import { readRenumberPref } from './renumberPref';
import { dismissStateOf, usePendingMemory, type MemorySync } from './useMemorySync';
import type { WorkspaceCtx } from './workspaceCtx';

/** The detail-pane actions about dismissing, restoring and deleting. */
export type DismissDetailActions = Pick<DetailActions, 'onDismiss' | 'onSwitchKind' | 'onAddRule' | 'onDelete' | 'onRestore' | 'onRejectLoose'>;

/** What one finding's action needs to be undone in Product Memory: the plan that puts its entries back (the rows themselves come back from the snapshot). */
interface UndoStep {
  inverse: MemoryPlan;
}

/**
 * Package D seam: dismissal (exclude / acknowledge / temporary) with its reason dialog, switching kind in place, restore,
 * delete (one, many, all), the "also delete after creating a filter rule" follow-up, the D shortcut and rejecting a loose match.
 * Every one of them keeps Product Memory in step through the planner (`lib/report/memorySync.ts`) and the runner (`useMemorySync`):
 * the action is applied locally first and written through the throttled queue, EXCEPT the temporary kind, which is a transaction
 * (snapshot, write, roll back on failure, apply nothing locally on failure). The toast's Undo runs the inverse memory effects.
 */
export function useDismissActions(ctx: WorkspaceCtx) {
  const { list, ws, byId, active, activeId, selected, setActiveId, setSelected, neighbourOf, memoryLine, memory: sync, canWrite, t, tp, n } = ctx;
  usePendingMemory(canWrite, true);
  const [dismissOpen, setDismissOpen] = useState(false);
  const [reason, setReason] = useState<{ kind: ExceptionKind; ids: string[] } | null>(null);
  const [ruleFor, setRuleFor] = useState<string | null>(null);
  /** A temporary transaction is in flight: a second click must not start another. */
  const tempBusy = useRef(false);

  /* D opens the dismiss menu for an active, normal finding (E lives in useEditorActions; J/K/X live in the grid). */
  useEffect(() => {
    if (!canWrite) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target) || overlayOpen()) return;
      if (e.code === 'KeyD' && active && active.state === 'normal') {
        e.preventDefault();
        setDismissOpen(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [canWrite, active]);

  /* ---------------------------------------------------------------- undo */
  /** Success toast whose Undo puts the rows back AND runs the inverse memory effects (and says what happened to memory). */
  const undoToast = (message: string, snapshot: WorkFinding[], steps: UndoStep[], productId: string | null) => {
    const effects = steps.flatMap((s) => s.inverse.effects);
    toast.success(message, {
      action: {
        label: t('scr.report-findings.toast.undo'),
        onClick: () => {
          ws.replace(snapshot);
          if (effects.length > 0) void undoMemory(sync, steps, productId, t);
        },
      },
    });
  };

  /* ---------------------------------------------------------------- dismiss */
  const dismissIds = (ids: string[], kind: ExceptionKind) => {
    if (ids.length === 0) return;
    if (kind === 'temporary') {
      // A temporary action would overwrite an acknowledged finding's exception and un-hide it (findings.js 364-374).
      const ok = ids.filter((id) => !blockedKinds(byId(id)?.state).includes('temporary'));
      if (ok.length === 0) {
        toast.warning(t('scr.report-findings.switch.tempBlockedToast'));
        return;
      }
      if (ok.length < ids.length) toast.warning(tp('scr.report-findings.switch.tempSkipped', ids.length - ok.length));
      setReason({ kind, ids: ok });
      return;
    }
    setReason({ kind, ids });
  };

  /** Apply one dismissal kind (new, or an in-place switch that keeps `reasonText`) and say what Product Memory did. Resolves false when nothing was applied. */
  const applyKind = async (ids: readonly string[], kind: ExceptionKind, reasonText: string): Promise<boolean> => {
    const targets = ids.map(byId).filter((f): f is WorkFinding => !!f);
    const action: MemoryAction = { type: 'dismiss', kind, reason: reasonText };
    const plans = targets.map((f) => sync.plan(f, action));
    const steps = targets.map((f): UndoStep => ({ inverse: sync.planUndo(f, action, dismissStateOf(f)) }));
    const effects = plans.flatMap((p) => p.effects);
    const productId = sync.productId;
    // Temporary action: the memory write is a transaction; when it fails NOTHING is applied (the entries written so far are rolled back).
    if (kind === 'temporary' && effects.length > 0) {
      if (tempBusy.current) return false;
      tempBusy.current = true;
      try {
        const res = await sync.sendTemporary({ effects, note: null, transactional: true });
        if (!res.ok) {
          toast.error(t('scr.report-findings.toast.tempFailed', { error: sync.describeError(res.error) }));
          return false;
        }
      } finally {
        tempBusy.current = false;
      }
    }
    const snapshot = list;
    ws.dismiss(ids, kind, reasonText, NOW);
    undoToast(memoryLine(tp('scr.report-findings.toast.dismissed', ids.length), plans.map((p) => p.note)), snapshot, steps, productId);
    if (kind !== 'temporary') void sync.send(effects);
    return true;
  };

  const confirmReason = async (text: string) => {
    if (!reason) return;
    const done = await applyKind(reason.ids, reason.kind, text);
    setReason(null);
    if (done) setSelected(new Set());
  };

  const cancelReason = () => setReason(null);

  const switchKind = (f: WorkFinding, kind: ExceptionKind) => {
    if (blockedKinds(f.state).includes(kind)) {
      toast.warning(t('scr.report-findings.switch.tempBlockedToast'));
      return;
    }
    void applyKind([f.id], kind, kind === 'temporary' ? '' : (f.exception?.reason ?? ''));
  };

  /* ---------------------------------------------------------------- restore */
  const restoreIds = (ids: readonly string[]) => {
    const targets = ids.map(byId).filter((f): f is WorkFinding => !!f);
    const action: MemoryAction = { type: 'restore' };
    const plans = targets.map((f) => sync.plan(f, action));
    const steps = targets.map((f): UndoStep => ({ inverse: sync.planUndo(f, action, dismissStateOf(f)) }));
    const snapshot = list;
    ws.restore(ids, NOW);
    const message = ids.length === 1 ? t('scr.report-findings.toast.restored', { id: ids[0] ?? '' }) : tp('scr.report-findings.toast.restoredMany', ids.length);
    undoToast(memoryLine(message, plans.map((p) => p.note)), snapshot, steps, sync.productId);
    void sync.send(plans.flatMap((p) => p.effects));
  };

  /* ---------------------------------------------------------------- delete */
  /** The local part of every delete flavour: remove, move the selection on, toast with Undo. `all` writes no memory (legacy), `ruleCovered` writes no `deleted` entry. */
  const removeNow = (ids: string[], opts: { ruleCovered?: boolean; all?: boolean }, clearSelection: boolean) => {
    const targets = ids.map(byId).filter((f): f is WorkFinding => !!f);
    const plans: MemoryPlan[] = [];
    const steps: UndoStep[] = [];
    for (const f of targets) {
      const action: MemoryAction = { type: 'delete', reason: f.exception?.reason ?? '', ...(opts.ruleCovered ? { ruleCovered: true } : {}), ...(opts.all ? { all: true } : {}) };
      plans.push(sync.plan(f, action));
      steps.push({ inverse: sync.planUndo(f, action, dismissStateOf(f)) });
    }
    const snapshot = list;
    const next = neighbourOf(ids);
    ws.remove(ids);
    if (clearSelection) setSelected(new Set());
    if (opts.all) setActiveId(null);
    else if (ids.includes(active?.id ?? activeId ?? '')) setActiveId(next);
    undoToast(memoryLine(tp('scr.report-findings.toast.deleted', ids.length), plans.map((p) => p.note)), snapshot, steps, sync.productId);
    void sync.send(plans.flatMap((p) => p.effects));
    if (!opts.all) void closeIdGap(ids);
  };

  /**
   * LIVE: a delete leaves a hole in the numbering (CSPM-001, 002, 004). By the user's preference the ids are renumbered at once
   * (`auto`), a dialog offers it (`ask`, default) or nothing happens (`never`). Either way the delete toast's Undo still restores
   * the report exactly as it was before the delete (its snapshot predates the renumber).
   */
  const closeIdGap = async (deletedIds: readonly string[]) => {
    if (!ws.renumber) return; // the mock workspace never renumbers
    const gone = new Set(deletedIds);
    const remaining = list.filter((f) => !gone.has(f.id));
    if (remaining.length === 0 || renumberIds(remaining).changed === 0) return;
    const pref = readRenumberPref();
    if (pref === 'never') return;
    if (pref === 'ask') {
      const yes = await confirm({
        title: t('scr.report-findings.renumberAfterDelete.title'),
        message: [t('scr.report-findings.renumberAfterDelete.body'), t('scr.report-findings.renumberAfterDelete.hint')],
        confirmLabel: t('scr.report-findings.renumber.confirm'),
        cancelLabel: t('scr.report-findings.renumberAfterDelete.keep'),
      });
      if (!yes) return;
    }
    const idMap = ws.renumber();
    if (idMap.size === 0) return;
    if (selected.size > 0) setSelected(new Set([...selected].map((id) => idMap.get(id) ?? id)));
    const open = activeId;
    if (open && idMap.has(open)) setActiveId(idMap.get(open) ?? null);
    toast.info(tp('scr.report-findings.toast.renumbered', idMap.size));
  };

  /** `remember: false` = a filter rule already keeps the finding out of future imports, so no `deleted` memory entry (legacy `removeFinding(f, false)`). */
  const deleteIds = async (ids: string[], title: string, message: string, opts: { remember?: boolean } = {}) => {
    if (!(await confirm({ title, message: [message, t('scr.report-findings.delete.memoryHint')], danger: true, confirmLabel: t('common.delete'), cancelLabel: t('common.cancel') }))) return;
    removeNow(ids, opts.remember === false ? { ruleCovered: true } : {}, true);
  };

  const deleteAll = async () => {
    const word = t('scr.report-findings.deleteAll.word');
    const typed = await promptText({
      title: t('scr.report-findings.deleteAll.title'),
      message: t('scr.report-findings.deleteAll.body', { count: n(list.length) }),
      label: t('scr.report-findings.deleteAll.label', { word }),
      required: true,
      validate: (v) => (v.trim() === word ? null : t('scr.report-findings.deleteAll.mismatch')),
      confirmLabel: t('scr.report-findings.deleteAll.confirm'),
    });
    if (typed === null) return;
    // Legacy "delete all" (findings.js 2565-2577) writes NOTHING to Product Memory: the next import brings the findings back unless rules / memory already cover them.
    removeNow(
      list.map((f) => f.id),
      { all: true },
      true,
    );
  };

  /** The filter rule for `finding` was created: offer to delete the finding as well (no `deleted` memory entry, the rule covers it). */
  const ruleCreated = async (finding: WorkFinding, rule: { pattern: string }) => {
    setRuleFor(null);
    toast.success(t('scr.report-findings.rule.created', { pattern: rule.pattern }));
    if (await confirm({ title: t('scr.report-findings.rule.alsoDelete.title'), message: t('scr.report-findings.rule.alsoDelete.body', { id: finding.id }), danger: true, confirmLabel: t('scr.report-findings.rule.alsoDelete.yes'), cancelLabel: t('scr.report-findings.rule.alsoDelete.no') })) {
      // The new rule already keeps it out of future imports, so no `deleted` memory entry is written (legacy remember=false).
      removeNow([finding.id], { ruleCovered: true }, false);
    }
  };

  const ruleFinding = ruleFor ? list.find((f) => f.id === ruleFor) : undefined;

  const detailActions = (f: WorkFinding): DismissDetailActions => ({
    onDismiss: (kind) => dismissIds([f.id], kind),
    onSwitchKind: (kind) => switchKind(f, kind),
    onAddRule: () => setRuleFor(f.id),
    onDelete: () => void deleteIds([f.id], t('scr.report-findings.delete.title'), t('scr.report-findings.delete.body', { id: f.id })),
    onRestore: () => restoreIds([f.id]),
    // Reject = give the memory-restored exception back: the finding is active again and its entry leaves Product Memory.
    onRejectLoose: () => restoreIds([f.id]),
  });

  return { dismissOpen, setDismissOpen, reason, cancelReason, confirmReason, dismissIds, applyKind, switchKind, restoreIds, deleteIds, deleteAll, ruleFor, setRuleFor, ruleFinding, ruleCreated, detailActions };
}

/**
 * The Undo of an action, memory side: runs the inverse plans against the product the ORIGINAL action wrote to and says so.
 * Resolves after the toast. When memory cannot be updated (no product / role / the product changed since) the toast says the undo is local only.
 */
async function undoMemory(sync: MemorySync, steps: UndoStep[], productId: string | null, t: WorkspaceCtx['t']): Promise<void> {
  const nowState = sync.now();
  if (!productId || nowState.productId !== productId || !nowState.canWrite) {
    toast.warning(t('scr.report-live-d.undo.localOnly'));
    return;
  }
  const temp = steps.filter((s) => s.inverse.transactional);
  const rest = steps.flatMap((s) => (s.inverse.transactional ? [] : s.inverse.effects));
  let problems = 0;
  if (temp.length > 0) {
    const res = await sync.sendTemporary({ effects: temp.flatMap((s) => s.inverse.effects), note: null, transactional: true });
    if (!res.ok) problems += 1;
  }
  const res = await sync.send(rest, { productId });
  if (res && (res.queued > 0 || res.failed > 0 || res.capped > 0)) problems += 1;
  if (problems === 0) toast.success(t('scr.report-live-d.undo.memory'));
  else toast.warning(t('scr.report-live-d.undo.memoryPartial'));
}

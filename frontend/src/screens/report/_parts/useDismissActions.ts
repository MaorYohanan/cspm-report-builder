import { useEffect, useState } from 'react';
import { confirm, promptText, toast } from '../../../kit/overlays';
import { isTypingTarget } from '../../../kit/shared/isTypingTarget';
import { NOW, type ExceptionKind, type FindingState } from '../../../mocks';
import type { DetailActions } from './DetailPane';
import { overlayOpen } from './dom';
import { blockedKinds } from './formModel';
import { removeNote, transitionNote, writeNote } from './memoryEffects';
import type { WorkFinding } from './model';
import type { WorkspaceCtx } from './workspaceCtx';

const STATE_OF_KIND: Record<ExceptionKind, FindingState> = { exclude: 'excluded', acknowledge: 'acknowledged', temporary: 'temporary' };

/** The detail-pane actions about dismissing, restoring and deleting. */
export type DismissDetailActions = Pick<DetailActions, 'onDismiss' | 'onSwitchKind' | 'onAddRule' | 'onDelete' | 'onRestore' | 'onRejectLoose'>;

/**
 * Package D seam: dismissal (exclude / acknowledge / temporary) with its reason dialog, switching kind in place, restore,
 * delete (one, many, all), the "also delete after creating a filter rule" follow-up, the D shortcut and rejecting a loose match.
 */
export function useDismissActions(ctx: WorkspaceCtx) {
  const { list, ws, byId, active, activeId, setActiveId, setSelected, neighbourOf, withUndo, memoryLine, memoryCtx, flags, canWrite, t, tp, n } = ctx;
  const [dismissOpen, setDismissOpen] = useState(false);
  const [reason, setReason] = useState<{ kind: ExceptionKind; ids: string[] } | null>(null);
  const [ruleFor, setRuleFor] = useState<string | null>(null);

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

  /** Apply one dismissal kind (new, or an in-place switch that keeps `reasonText`) and say what Product Memory did. */
  const applyKind = (ids: readonly string[], kind: ExceptionKind, reasonText: string): boolean => {
    const targets = ids.map(byId).filter((f): f is WorkFinding => !!f);
    const notes = targets.map((f) => transitionNote(f.state, STATE_OF_KIND[kind], f, memoryCtx));
    // Temporary action: the memory write can fail; then NOTHING is applied (legacy rolls the written entries back).
    if (kind === 'temporary' && flags.memoryFails && notes.some((x) => x?.kind === 'saved')) {
      toast.error(t('scr.report-findings.toast.tempFailed', { error: 'HTTP 500' }));
      return false;
    }
    const snapshot = list;
    ws.dismiss(ids, kind, reasonText, NOW);
    withUndo(memoryLine(tp('scr.report-findings.toast.dismissed', ids.length), notes), snapshot);
    return true;
  };

  const confirmReason = (text: string) => {
    if (!reason) return;
    const done = applyKind(reason.ids, reason.kind, text);
    setReason(null);
    if (done) setSelected(new Set());
  };

  const cancelReason = () => setReason(null);

  const switchKind = (f: WorkFinding, kind: ExceptionKind) => {
    if (blockedKinds(f.state).includes(kind)) {
      toast.warning(t('scr.report-findings.switch.tempBlockedToast'));
      return;
    }
    applyKind([f.id], kind, kind === 'temporary' ? '' : (f.exception?.reason ?? ''));
  };

  const restoreIds = (ids: readonly string[]) => {
    const snapshot = list;
    const notes = ids.map(byId).map((f) => (f ? removeNote(f, memoryCtx) : null));
    ws.restore(ids, NOW);
    withUndo(memoryLine(ids.length === 1 ? t('scr.report-findings.toast.restored', { id: ids[0] ?? '' }) : tp('scr.report-findings.toast.restoredMany', ids.length), notes), snapshot);
  };

  /** `remember: false` = a filter rule already keeps the finding out of future imports, so no `deleted` memory entry (legacy `removeFinding(f, false)`). */
  const deleteIds = async (ids: string[], title: string, message: string, opts: { remember?: boolean } = {}) => {
    if (!(await confirm({ title, message: [message, t('scr.report-findings.delete.memoryHint')], danger: true, confirmLabel: t('common.delete'), cancelLabel: t('common.cancel') }))) return;
    const snapshot = list;
    const next = neighbourOf(ids);
    const notes = ids.map(byId).map((f) => (f ? writeNote(f, memoryCtx, opts.remember === false ? { ruleCovered: true } : {}) : null));
    ws.remove(ids);
    setSelected(new Set());
    if (ids.includes(active?.id ?? '')) setActiveId(next);
    withUndo(memoryLine(tp('scr.report-findings.toast.deleted', ids.length), notes), snapshot);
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
    const snapshot = list;
    const notes = list.map((f) => writeNote(f, memoryCtx));
    ws.remove(list.map((f) => f.id));
    setSelected(new Set());
    setActiveId(null);
    withUndo(memoryLine(tp('scr.report-findings.toast.deleted', snapshot.length), notes), snapshot);
  };

  /** The filter rule for `finding` was created: offer to delete the finding as well (no `deleted` memory entry, the rule covers it). */
  const ruleCreated = async (finding: WorkFinding, rule: { pattern: string }) => {
    setRuleFor(null);
    toast.success(t('scr.report-findings.rule.created', { pattern: rule.pattern }));
    if (await confirm({ title: t('scr.report-findings.rule.alsoDelete.title'), message: t('scr.report-findings.rule.alsoDelete.body', { id: finding.id }), danger: true, confirmLabel: t('scr.report-findings.rule.alsoDelete.yes'), cancelLabel: t('scr.report-findings.rule.alsoDelete.no') })) {
      const snapshot = list;
      const next = neighbourOf([finding.id]);
      ws.remove([finding.id]);
      if (activeId === finding.id) setActiveId(next);
      // The new rule already keeps it out of future imports, so no `deleted` memory entry is written (legacy remember=false).
      withUndo(memoryLine(tp('scr.report-findings.toast.deleted', 1), [writeNote(finding, memoryCtx, { ruleCovered: true })]), snapshot);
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

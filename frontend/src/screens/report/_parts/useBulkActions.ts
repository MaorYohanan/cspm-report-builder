import { confirm, toast } from '../../../kit/overlays';
import { followSeverityChange } from '../../../lib/priority';
import { NOW, type Category } from '../../../mocks';
import { recategorize, type WorkFinding } from './model';
import type { WorkspaceCtx } from './workspaceCtx';

/**
 * Package C seam: the bulk bar's field changes (severity / priority / owner and the category with its id rewrite) and the
 * explicit "Renumber ids" action. Every change is ONE workspace write (one autosave, one undo), however many findings it touches.
 */
export function useBulkActions(ctx: WorkspaceCtx) {
  const { list, ws, selectedIds, activeId, setActiveId, selected, setSelected, withUndo, t, tp } = ctx;

  /** Bulk category change: the id prefix follows the category (findings.js 1945-1966), numbered from the next free slot. */
  const bulkCategory = (category: Category) => {
    const snapshot = list;
    const { list: next, idMap } = recategorize(list, new Set(selectedIds), category);
    if (idMap.size === 0) {
      ws.patch(selectedIds, { updatedAt: NOW });
      return;
    }
    const renamed = new Set(idMap.values());
    ws.replace(next.map((f) => (renamed.has(f.id) ? { ...f, updatedAt: NOW } : f)));
    setSelected(new Set(selectedIds.map((id) => idMap.get(id) ?? id)));
    if (activeId && idMap.has(activeId)) setActiveId(idMap.get(activeId) ?? null);
    withUndo(tp('scr.report-findings.toast.recategorized', idMap.size, { category }), snapshot);
  };

  const bulkPatch = (patch: Partial<WorkFinding>) => {
    const snapshot = list;
    if (patch.severity) {
      // A severity change lets the priority follow, but only while it is empty or still the OLD severity's default (A9).
      const next = patch.severity;
      ws.patchEach(selectedIds, (f) => ({ ...patch, updatedAt: NOW, priority: followSeverityChange(f.priority, f.severity, next) }));
    } else ws.patch(selectedIds, { ...patch, updatedAt: NOW });
    withUndo(tp('scr.report-findings.toast.updated', selectedIds.length), snapshot);
  };

  /**
   * Explicit "Renumber ids" (decision D2: deleting never renumbers on its own). Every category is numbered 001, 002 ... in list
   * order (legacy `reorderFindingIds`); asks first, then offers Undo. Selection and the open finding follow their new ids.
   */
  const renumberAll = async () => {
    if (!ws.renumber) return;
    const ok = await confirm({
      title: t('scr.report-findings.renumber.title'),
      message: [tp('scr.report-findings.renumber.body', list.length), t('scr.report-findings.renumber.warn')],
      confirmLabel: t('scr.report-findings.renumber.confirm'),
      cancelLabel: t('common.cancel'),
    });
    if (!ok) return;
    const snapshot = list;
    const idMap = ws.renumber();
    if (idMap.size === 0) {
      toast.info(t('scr.report-findings.renumber.already'));
      return;
    }
    if (selected.size > 0) setSelected(new Set([...selected].map((id) => idMap.get(id) ?? id)));
    if (activeId && idMap.has(activeId)) setActiveId(idMap.get(activeId) ?? null);
    withUndo(tp('scr.report-findings.toast.renumbered', idMap.size), snapshot);
  };

  return { bulkPatch, bulkCategory, renumberAll };
}

import { followSeverityChange } from '../../../lib/priority';
import { NOW, type Category } from '../../../mocks';
import { recategorize, type WorkFinding } from './model';
import type { WorkspaceCtx } from './workspaceCtx';

/** Package C seam: the bulk bar's field changes (severity / priority / owner and the category with its id renumbering). */
export function useBulkActions(ctx: WorkspaceCtx) {
  const { list, ws, selectedIds, activeId, setActiveId, setSelected, withUndo, tp } = ctx;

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
      for (const id of selectedIds) {
        const f = list.find((x) => x.id === id);
        ws.patch([id], { ...patch, updatedAt: NOW, priority: followSeverityChange(f?.priority, f?.severity ?? next, next) });
      }
    } else ws.patch(selectedIds, { ...patch, updatedAt: NOW });
    withUndo(tp('scr.report-findings.toast.updated', selectedIds.length), snapshot);
  };

  return { bulkPatch, bulkCategory };
}

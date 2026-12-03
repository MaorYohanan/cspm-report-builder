import { newUid } from '../../lib/report/convert';
import type { DocFinding } from '../../lib/report/doc';
import { cloneFinding, insertAfter, nextFindingId, renumberIds } from '../../lib/report/findingEdit';
import type { ExceptionKind } from '../../mocks/types';
import type { WorkFinding, Workspace } from '../../screens/report/_parts/model';
import type { ReportDocStore } from './store';
import { applyWork, docToWork, workToDoc } from './workFinding';

/**
 * The Findings workspace's edit operations (`Workspace` in `screens/report/_parts/model.ts`) over the working-report document.
 * Same contract the local-state workspace had, so the action hooks (editor, bulk, dismiss, enrich, duplicates) do not know
 * which one they talk to; every operation is ONE `mutate` (one `rev` bump, one autosave schedule) and a no-op that changes
 * nothing does not write at all. `allowed()` is the viewer guard (decision D5): a read-only session can never write, whatever
 * calls these.
 */
export type WorkspaceOps = Omit<Workspace, 'findings'> & Required<Pick<Workspace, 'duplicate' | 'renumber'>>;

const sameArray = (a: readonly unknown[], b: readonly unknown[]): boolean => a.length === b.length && a.every((x, i) => x === b[i]);

export function createWorkspaceOps(store: ReportDocStore, allowed: () => boolean = () => true): WorkspaceOps {
  const write = (recipe: (findings: DocFinding[]) => DocFinding[] | null) => {
    if (!allowed()) return;
    store.getState().mutate((s) => {
      const next = recipe(s.findings);
      return next && !sameArray(next, s.findings) ? { findings: next } : undefined;
    });
  };

  const patchEach: WorkspaceOps['patchEach'] = (ids, patch) => {
    const set = new Set(ids);
    write((findings) =>
      findings.map((f) => {
        if (!set.has(f.id)) return f;
        const was = docToWork(f);
        return applyWork(f, { ...was, ...patch(was) });
      }),
    );
  };

  const dismiss = (ids: readonly string[], kind: ExceptionKind, reason: string) =>
    patchEach(ids, () => ({
      state: kind === 'exclude' ? 'excluded' : kind === 'acknowledge' ? 'acknowledged' : 'temporary',
      exception: { kind, reason: kind === 'temporary' ? '' : reason, by: '', date: '' },
      looseMatch: false,
      wasTempActioned: false,
    }));

  const restore = (ids: readonly string[]) =>
    patchEach(ids, (f) => {
      const { exception: _gone, ...rest } = f;
      void _gone;
      return { ...rest, state: 'normal' as const, looseMatch: false };
    });

  return {
    replace: (list) => write(() => list.map((w) => workToDoc(w, newUid))),
    patch: (ids, patch) => patchEach(ids, () => patch),
    patchEach,
    dismiss: (ids, kind, reason) => dismiss(ids, kind, reason),
    restore: (ids) => restore(ids),
    remove: (ids) => {
      const set = new Set(ids);
      write((findings) => (findings.some((f) => set.has(f.id)) ? findings.filter((f) => !set.has(f.id)) : null));
    },
    upsert: (row: WorkFinding) =>
      write((findings) => {
        const i = findings.findIndex((f) => f.id === row.id);
        if (i >= 0) {
          const next = [...findings];
          next[i] = workToDoc(row, newUid);
          return next;
        }
        // Legacy: a new finding goes to the END of the list. Ids stay unique even when the form's id went stale.
        const made = workToDoc(row, newUid);
        const unique = made.id && !findings.some((f) => f.id === made.id) ? made : { ...made, id: nextFindingId(made.category, findings) };
        return [...findings, unique];
      }),
    duplicate: (id) => {
      let created: string | null = null;
      write((findings) => {
        const original = findings.find((f) => f.id === id);
        if (!original) return null;
        const copy = cloneFinding(original, findings, newUid());
        created = copy.id;
        return insertAfter(findings, original.uid, copy);
      });
      return created;
    },
    renumber: () => {
      const idMap = new Map<string, string>();
      write((findings) => {
        const { ids, changed } = renumberIds(findings);
        if (changed === 0) return null;
        return findings.map((f, i) => {
          const next = ids[i] as string;
          if (next === f.id) return f;
          idMap.set(f.id, next);
          return { ...f, id: next };
        });
      });
      return idMap;
    },
  };
}

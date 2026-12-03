import { useEffect, useState } from 'react';
import { toast } from '../../../kit/overlays';
import { isTypingTarget } from '../../../kit/shared/isTypingTarget';
import { NOW } from '../../../mocks';
import type { DetailActions } from './DetailPane';
import { overlayOpen } from './dom';
import { buildFinding, type FormValues } from './formModel';
import { transitionNote } from './memoryEffects';
import { CURRENT_USER, findingCopyText, type WorkFinding } from './model';
import type { WorkspaceCtx } from './workspaceCtx';

export interface EditorRequest {
  mode: 'add' | 'edit';
  /** Finding being edited (edit) or used as the starting point (add: duplicate). */
  findingId?: string;
}

/** The detail-pane actions that are pure editing. */
export type EditorDetailActions = Pick<
  DetailActions,
  'onEdit' | 'onDuplicate' | 'onCopy' | 'onUpdateReason' | 'onAddNote' | 'onDeleteNote' | 'onAddEvidence' | 'onRemoveEvidence' | 'onConfirmLoose'
>;

const focusDetail = () => window.setTimeout(() => document.getElementById('finding-title')?.focus(), 30);

/**
 * Package C seam: the add/edit slide-over request, saving it, patching one finding, the E shortcut and the per-finding
 * detail actions that only edit (edit, duplicate-as-clone, copy, notes, evidence, exception reason, confirm a loose match).
 */
export function useEditorActions(ctx: WorkspaceCtx, initialEditor: EditorRequest | null = null) {
  const { list, ws, active, canWrite, setActiveId, memoryLine, memoryCtx, t } = ctx;
  const [editor, setEditor] = useState<EditorRequest | null>(initialEditor);

  /* E opens the editor for the active finding (D lives in useDismissActions; J/K/X live in the grid). */
  useEffect(() => {
    if (!canWrite) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target) || overlayOpen()) return;
      if (e.code === 'KeyE' && active) {
        e.preventDefault();
        setEditor({ mode: 'edit', findingId: active.id });
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [canWrite, active]);

  const patchActive = (id: string, patch: Partial<WorkFinding>) => ws.patch([id], { ...patch, updatedAt: NOW });

  const saveEditor = (values: FormValues) => {
    const base = editor?.mode === 'edit' && editor.findingId ? (list.find((f) => f.id === editor.findingId) ?? null) : null;
    const next = buildFinding(values, base);
    // A category change gives an existing finding a new id: replace it where it stands instead of adding a second one.
    if (base) ws.replace(list.map((f) => (f.id === base.id ? next : f)));
    else ws.upsert(next);
    setActiveId(next.id);
    setEditor(null);
    const note = transitionNote(base?.state ?? 'normal', next.state, next, memoryCtx);
    toast.success(memoryLine(t(base ? 'scr.report-finding-edit.toast.saved' : 'scr.report-finding-edit.toast.added', { id: next.id }), [note]));
    focusDetail();
  };

  /** Close the slide-over without saving and put focus back on the detail title. */
  const closeEditor = () => {
    setEditor(null);
    focusDetail();
  };

  const detailActions = (f: WorkFinding): EditorDetailActions => ({
    onEdit: () => setEditor({ mode: 'edit', findingId: f.id }),
    onDuplicate: () => setEditor({ mode: 'add', findingId: f.id }),
    onCopy: () => {
      // Legacy copies every text field (findings.js 499-530); a missing clipboard is an error toast, not a silent no-op.
      if (!navigator.clipboard) {
        toast.error(t('scr.report-findings.toast.copyFailed'));
        return;
      }
      navigator.clipboard.writeText(findingCopyText(f, t)).then(
        () => toast.success(t('scr.report-findings.toast.copied', { id: f.id })),
        () => toast.error(t('scr.report-findings.toast.copyFailed')),
      );
    },
    onUpdateReason: (text) => ws.patch([f.id], { exception: f.exception ? { ...f.exception, reason: text } : f.exception, history: [{ id: `${f.id}-h${f.history.length}`, at: NOW, by: CURRENT_USER, kind: f.exception?.kind ?? 'exclude', reason: text }, ...f.history] }),
    onAddNote: (text) => ws.patch([f.id], { notesList: [...f.notesList, { id: `${f.id}-n${f.notesList.length}-${Date.now()}`, author: CURRENT_USER, at: NOW, text }] }),
    onDeleteNote: (id) => ws.patch([f.id], { notesList: f.notesList.filter((x) => x.id !== id) }),
    onAddEvidence: (files) =>
      ws.patch([f.id], {
        evidence: [
          ...f.evidence,
          ...files.map((file, i) => ({
            id: `ev-${Date.now()}-${i}`,
            kind: (file.type.startsWith('image/') ? 'screenshot' : 'log') as 'screenshot' | 'log',
            name: file.name,
            caption: '',
            sizeKb: Math.max(1, Math.round(file.size / 1024)),
            ...(file.type.startsWith('image/') && typeof URL.createObjectURL === 'function' ? { url: URL.createObjectURL(file) } : {}),
          })),
        ],
      }),
    onRemoveEvidence: (id) => ws.patch([f.id], { evidence: f.evidence.filter((e) => e.id !== id) }),
    onConfirmLoose: () => ws.patch([f.id], { looseMatch: false }),
  });

  return { editor, setEditor, saveEditor, closeEditor, patchActive, detailActions };
}

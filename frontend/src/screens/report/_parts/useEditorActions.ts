import { useCallback, useEffect, useRef, useState } from 'react';
import { useDataMode } from '../../../api/dataMode';
import { liveReportDoc } from '../../../data/report/instances';
import { evidenceSizeKb, isImageFile, resizeEvidenceFiles, type EvidenceBatch } from '../../../lib/report/evidenceImage';
import { formatNoteTime } from '../../../lib/report/findingEdit';
import { toast } from '../../../kit/overlays';
import { isTypingTarget } from '../../../kit/shared/isTypingTarget';
import { NOW } from '../../../mocks';
import type { DetailActions } from './DetailPane';
import { overlayOpen } from './dom';
import { buildFinding, type FormValues } from './formModel';
import { draftHasContent, draftToValues, valuesToDraft } from './formDraft';
import { transitionNote } from './memoryEffects';
import { CURRENT_USER, findingCopyText, type LocalEvidence, type WorkFinding } from './model';
import type { WorkspaceCtx } from './workspaceCtx';

export interface EditorRequest {
  mode: 'add' | 'edit';
  /** Finding being edited (edit) or used as the starting point (add: duplicate). */
  findingId?: string;
  /** LIVE: the form to reopen, restored from the working report's `formDraft`. */
  draft?: FormValues;
}

/** The detail-pane actions that are pure editing. */
export type EditorDetailActions = Pick<
  DetailActions,
  'onEdit' | 'onDuplicate' | 'onCopy' | 'onUpdateReason' | 'onSetEolTarget' | 'onAddNote' | 'onDeleteNote' | 'onAddEvidence' | 'onRemoveEvidence' | 'onConfirmLoose'
>;

/** LIVE evidence rows for freshly resized images (the document derives the final `evidence-N.png` names itself). */
const evidenceRows = (urls: readonly string[]): LocalEvidence[] => urls.map((url, i) => ({ id: `new-ev-${Date.now()}-${i}`, kind: 'screenshot' as const, name: `evidence-${i + 1}.png`, caption: '', sizeKb: evidenceSizeKb(url), url }));

const focusDetail = () => window.setTimeout(() => document.getElementById('finding-title')?.focus(), 30);

/**
 * Package C seam: the add/edit slide-over request, saving it, patching one finding, the E shortcut and the per-finding
 * detail actions that only edit (edit, duplicate-as-clone, copy, notes, evidence, exception reason, confirm a loose match).
 */
export function useEditorActions(ctx: WorkspaceCtx, initialEditor: EditorRequest | null = null) {
  const { list, ws, active, canWrite, setActiveId, memoryLine, memoryCtx, t, tp } = ctx;
  // The store-backed (live) workspace is the one that can clone; the mock keeps its own flow.
  const live = useDataMode() === 'live' && typeof ws.duplicate === 'function';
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

  /* Form draft (LIVE, legacy `formDraft`): the open form is kept in the working report, so a reload does not lose it. */
  const listRef = useRef(list);
  useEffect(() => {
    listRef.current = list;
  });
  const editorRef = useRef(editor);
  useEffect(() => {
    editorRef.current = editor;
  });
  const onDraftChange = useCallback(
    (values: FormValues | null) => {
      if (!live) return;
      const doc = liveReportDoc.getState();
      if (values === null) {
        if (doc.formDraft !== null) doc.setFormDraft(null);
        return;
      }
      const id = editorRef.current?.findingId;
      const index = editorRef.current?.mode === 'edit' && id ? listRef.current.findIndex((f) => f.id === id) : -1;
      doc.setFormDraft(valuesToDraft(values, index >= 0 ? index : null));
    },
    [live],
  );
  const restored = useRef(false);
  useEffect(() => {
    // Once per page load, for someone who can write, when no form was asked for explicitly: reopen what was left open.
    if (!live || !canWrite || restored.current || initialEditor) return;
    restored.current = true;
    const draft = liveReportDoc.getState().formDraft;
    if (!draftHasContent(draft)) return;
    const r = draftToValues(draft, listRef.current);
    setEditor({ mode: r.mode, ...(r.findingId ? { findingId: r.findingId } : {}), draft: r.values });
    toast.info(t('scr.report-finding-edit.toast.draftRestored'));
  }, [live, canWrite, initialEditor, t]);
  const draftProps = live && editor ? { ...(editor.draft ? { draft: editor.draft } : {}), onDraftChange } : {};

  const patchActive = (id: string, patch: Partial<WorkFinding>) => ws.patch([id], { ...patch, updatedAt: NOW });

  /** LIVE: tell the user which picked files were not images (the only thing evidence can be). */
  const reportRejected = (batch: EvidenceBatch) => {
    if (batch.rejected.length > 0) toast.error(tp('scr.report-findings.evidence.rejected', batch.rejected.length));
  };

  /** A save that is still resizing its images (a second click must not add the finding twice). */
  const saving = useRef(false);
  const saveEditor = (values: FormValues) => {
    if (live && values.files.length > 0) {
      // Images are resized to <= 800x500 PNG data URLs BEFORE the finding is built (legacy resizeImage); no object URLs in the document.
      if (saving.current) return;
      saving.current = true;
      void resizeEvidenceFiles(values.files)
        .then((batch) => {
          reportRejected(batch);
          commit({ ...values, files: [], evidence: [...values.evidence, ...evidenceRows(batch.urls)] });
        })
        .finally(() => {
          saving.current = false;
        });
      return;
    }
    commit(values);
  };

  const commit = (values: FormValues) => {
    onDraftChange(null);
    const base = editor?.mode === 'edit' && editor.findingId ? (list.find((f) => f.id === editor.findingId) ?? null) : null;
    const next = buildFinding(values, base);
    // A category change gives an existing finding a new id: replace it where it stands instead of adding a second one.
    if (base) ws.replace(list.map((f) => (f.id === base.id ? next : f)));
    else ws.upsert(next);
    setActiveId(next.id);
    setEditor(null);
    // LIVE: a change of dismissal state made in the form writes product memory like the detail-pane actions (legacy form path);
    // the mock keeps its note-only behaviour.
    const note = live ? ctx.memory.transition(base, next) : transitionNote(base?.state ?? 'normal', next.state, next, memoryCtx);
    toast.success(memoryLine(t(base ? 'scr.report-finding-edit.toast.saved' : 'scr.report-finding-edit.toast.added', { id: next.id }), [note]));
    focusDetail();
  };

  /** Close the slide-over without saving and put focus back on the detail title. */
  const closeEditor = () => {
    onDraftChange(null);
    setEditor(null);
    focusDetail();
  };

  const detailActions = (f: WorkFinding): EditorDetailActions => ({
    onEdit: () => setEditor({ mode: 'edit', findingId: f.id }),
    // Legacy: duplicate is IMMEDIATE (a deep clone with the next free id, inserted right after the original), not an add form.
    onDuplicate: () => {
      if (!live) {
        setEditor({ mode: 'add', findingId: f.id });
        return;
      }
      const id = ws.duplicate?.(f.id) ?? null;
      if (!id) return;
      setActiveId(id);
      toast.success(t('scr.report-findings.toast.duplicated', { from: f.id, to: id }));
    },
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
    onSetEolTarget: (index, target) =>
      ws.patchEach([f.id], (cur) => ({ eolRows: (cur.eolRows ?? []).map((r, i) => (i === index ? { ...r, target: target.trim() } : r)) })),
    // LIVE notes are the legacy `{text, time}` (no author, `he-IL` time text); they live in the autosave only (decision D1).
    onAddNote: (text) =>
      live
        ? ws.patchEach([f.id], (cur) => ({ notesList: [...cur.notesList, { id: `new-n-${Date.now()}`, author: '', at: '', label: formatNoteTime(new Date()), text }] }))
        : ws.patch([f.id], { notesList: [...f.notesList, { id: `${f.id}-n${f.notesList.length}-${Date.now()}`, author: CURRENT_USER, at: NOW, text }] }),
    onDeleteNote: (id) => ws.patch([f.id], { notesList: f.notesList.filter((x) => x.id !== id) }),
    onAddEvidence: (files) => {
      if (live) {
        // Images only, resized to <= 800x500 PNG and stored as data URLs (legacy); anything else is refused with a message.
        const images = files.filter(isImageFile);
        if (images.length < files.length) toast.error(tp('scr.report-findings.evidence.rejected', files.length - images.length));
        if (images.length === 0) return;
        void resizeEvidenceFiles(images).then((batch) => {
          reportRejected(batch);
          if (batch.urls.length > 0) ws.patchEach([f.id], (cur) => ({ evidence: [...cur.evidence, ...evidenceRows(batch.urls)] }));
        });
        return;
      }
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
      });
    },
    onRemoveEvidence: (id) => ws.patch([f.id], { evidence: f.evidence.filter((e) => e.id !== id) }),
    onConfirmLoose: () => ws.patch([f.id], { looseMatch: false }),
  });

  return { editor, setEditor, saveEditor, closeEditor, patchActive, detailActions, draftProps };
}

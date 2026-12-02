import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useAiSettings } from '../../../lib/aiSettings';
import { followSeverityChange } from '../../../lib/priority';
import { useI18n } from '../../../i18n';
import { usePrefs } from '../../../lib/prefs';
import { EmptyState, Pagination, ProgressBar, Skeleton } from '../../../kit/data';
import { Button } from '../../../kit/forms';
import { Icon, MasterDetail, useStoredString } from '../../../kit/layout';
import { confirm, promptText, toast, type MenuEntry } from '../../../kit/overlays';
import { isTypingTarget } from '../../../kit/shared/isTypingTarget';
import {
  CATEGORIES,
  FINDINGS,
  NOW,
  SEVERITIES,
  countBySeverity,
  type Category,
  type ExceptionKind,
  type FindingState,
  type Priority,
  type Severity,
} from '../../../mocks';
import { AI_RECS_MARK, DUPLICATE_PAIRS, mockImprove, mockSummarizeRemediation } from '../../../mocks/ext-report-core';
import { ReportLayout } from '../../_layouts';
import { StateGate, useReportStore, useScreenState } from '../../_lib';
import { BulkBar } from './BulkBar';
import { overlayOpen } from './dom';
import { DetailPane, type DetailActions } from './DetailPane';
import { FilterRuleDialog, ReasonDialog } from './Dialogs';
import { ExpandBar } from './ExpandBar';
import { useExpandMode } from './expandMode';
import { DuplicatesDialog } from './DuplicatesDialog';
import { FindingsHints } from './FindingsHints';
import { ActiveFilters, FindingsToolbar } from './FindingsToolbar';
import { FindingDrawer } from './FindingForm';
import { FindingsList } from './FindingsList';
import { blockedKinds, buildFinding, type FormValues } from './formModel';
import { LIcon } from './icons';
import { ListHeader, MemoryNotice } from './ListChrome';
import { removeNote, transitionNote, withMemory, writeNote, type MemoryContext, type MemoryNote } from './memoryEffects';
import { duplicatesBlockedReason, useMockFlags } from './mockFlags';
import {
  CURRENT_USER,
  EMPTY_FILTERS,
  activeFilterCount,
  applyFilters,
  enrichable,
  findingCopyText,
  recategorize,
  seedWorkFindings,
  sortRows,
  useWorkspace,
  whatIf,
  type Filters,
  type WorkFinding,
} from './model';
import { useFindingsRailSections } from './useFindingsRailSections';

const STATE_OF_KIND: Record<ExceptionKind, FindingState> = { exclude: 'excluded', acknowledge: 'acknowledged', temporary: 'temporary' };

export interface EditorRequest {
  mode: 'add' | 'edit';
  /** Finding being edited (edit) or used as the starting point (add: duplicate). */
  findingId?: string;
}

export interface FindingsWorkspaceProps {
  /** Open the add/edit slide-over on first render (the `report-finding-edit` screen). */
  initialEditor?: EditorRequest | null;
}

function ListSkeleton() {
  const { t } = useI18n();
  return (
    <div role="status" aria-busy="true" data-testid="state-loading" className="flex min-h-0 flex-1 flex-col">
      <span className="sr-only">{t('scr.state.loading')}</span>
      <div className="flex min-h-0 flex-1" aria-hidden="true">
        <div className="flex w-[560px] flex-col border-e border-hairline">
          {Array.from({ length: 9 }, (_, i) => (
            <div key={i} className="flex items-center gap-3 border-b border-hairline px-4 py-3.5">
              <Skeleton className="size-4" />
              <Skeleton className="h-3 w-10" />
              <div className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-3.5 w-4/5" />
                <Skeleton className="h-3 w-1/3" />
              </div>
              <Skeleton className="size-8 rounded-pill" />
            </div>
          ))}
        </div>
        <div className="flex flex-1 flex-col gap-4 p-8">
          <Skeleton className="h-6 w-1/3" />
          <Skeleton className="h-8 w-3/4" />
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      </div>
    </div>
  );
}

/**
 * The Findings step: filter bar, resizable master/detail, bulk bar, dialogs, add/edit slide-over and the preview rail.
 * All data is a client-side copy of the report fixtures; nothing leaves the page.
 */
export function FindingsWorkspace({ initialEditor = null }: FindingsWorkspaceProps) {
  const { t, tp, n } = useI18n();
  const navigate = useNavigate();
  const [search] = useSearchParams();
  const { canWrite, state } = useScreenState();
  const flags = useMockFlags();
  const memoryCtx: MemoryContext = { hasProduct: flags.hasProduct };
  const aiEnabled = useAiSettings((st) => st.aiEnabled);
  const aiModel = useAiSettings((st) => st.model);
  // The workspace starts from what the report store already knows (dismissed / restored / deleted in this session) and
  // mirrors every change back, so the report card on the other steps shows the same score and counts.
  const seed = useMemo(() => seedWorkFindings(FINDINGS), []);
  const ws = useWorkspace(seed);
  const list = ws.findings;
  const syncFindings = useReportStore((st) => st.syncFindings);
  const setUnmatched = useReportStore((st) => st.setUnmatched);
  const setDuplicates = useReportStore((st) => st.setDuplicates);
  useEffect(() => {
    syncFindings(list);
    setUnmatched(list.filter((f) => f.looseMatch).length);
    const ids = new Set(list.map((f) => f.id));
    setDuplicates(DUPLICATE_PAIRS.filter((p) => ids.has(p.a) && ids.has(p.b)).length);
  }, [list, syncFindings, setUnmatched, setDuplicates]);
  const railSections = useFindingsRailSections();

  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  // Legacy default: no sort (the list keeps the report order); id / category sort live in the View menu.
  const [sorting, setSorting] = useState<Array<{ id: string; desc: boolean }>>([]);
  const [page, setPage] = useState(1);
  const [groupPref, setGroupPref] = useStoredString('cspm2_findings_group', '0');
  const [hiddenColsPref, setHiddenColsPref] = useStoredString('cspm2_findings_hidden_cols', '');
  const [groupedNow, setGroupedNow] = useState<boolean | null>(search.get('group') === '1' ? true : null);
  const grouped = groupedNow ?? groupPref === '1';
  const setGrouped = (on: boolean) => {
    setGroupedNow(on);
    setGroupPref(on ? '1' : '0');
  };
  const hiddenColumns = useMemo(() => new Set(hiddenColsPref.split(',').filter((c): c is 'owner' | 'priority' => c === 'owner' || c === 'priority')), [hiddenColsPref]);
  const toggleColumn = (id: 'owner' | 'priority', visible: boolean) => {
    const next = new Set(hiddenColumns);
    if (visible) next.delete(id);
    else next.add(id);
    setHiddenColsPref([...next].join(','));
  };
  const density = usePrefs((p) => p.density);
  const setDensity = usePrefs((p) => p.setDensity);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [activeId, setActiveId] = useState<string | null>(search.get('finding'));
  const [tab, setTab] = useState('description');
  const expandCtl = useExpandMode();
  const [dismissOpen, setDismissOpen] = useState(false);
  const [reason, setReason] = useState<{ kind: ExceptionKind; ids: string[] } | null>(null);
  const [ruleFor, setRuleFor] = useState<string | null>(null);
  const [dupOpen, setDupOpen] = useState(false);
  const [editor, setEditor] = useState<EditorRequest | null>(initialEditor);
  const [enrich, setEnrich] = useState<{ done: number; total: number; enriched: number } | null>(null);
  const enrichAbort = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      enrichAbort.current = true;
    };
  }, []);
  const [memoryHidden, setMemoryHidden] = useState(false);

  /* ------------------------------------------------------------ derived */
  const filtered = useMemo(() => applyFilters(list, filters), [list, filters]);
  const sorted = useMemo(() => sortRows(filtered, sorting), [filtered, sorting]);
  const pageCount = filters.pageSize > 0 ? Math.max(1, Math.ceil(sorted.length / filters.pageSize)) : 1;
  const safePage = Math.min(page, pageCount);
  const rows = useMemo(() => (filters.pageSize > 0 ? sorted.slice((safePage - 1) * filters.pageSize, safePage * filters.pageSize) : sorted), [sorted, filters.pageSize, safePage]);
  const displayRows = useMemo(() => (grouped ? SEVERITIES.flatMap((s) => rows.filter((f) => f.severity === s)) : rows), [rows, grouped]);
  const context = useMemo(() => applyFilters(list, filters, { ignoreChips: true }), [list, filters]);
  const severityCounts = useMemo(() => countBySeverity(context), [context]);
  const categoryCounts = useMemo(() => {
    const out = Object.fromEntries(CATEGORIES.map((c) => [c, 0])) as Record<Category, number>;
    for (const f of context) out[f.category] += 1;
    return out;
  }, [context]);
  const totals = useMemo(() => countBySeverity(applyFilters(list, { ...EMPTY_FILTERS, view: filters.view })), [list, filters.view]);
  const owners = useMemo(() => [...new Set(list.map((f) => f.owner))].sort((a, b) => a.localeCompare(b, 'he')), [list]);
  const looseCount = useMemo(() => list.filter((f) => f.looseMatch).length, [list]);

  const active: WorkFinding | null = list.find((f) => f.id === activeId) ?? displayRows[0] ?? null;
  const position = active ? Math.max(1, displayRows.findIndex((f) => f.id === active.id) + 1) : 0;
  const selectedList = list.filter((f) => selected.has(f.id));
  const selectedIds = selectedList.map((f) => f.id);
  const risk = useMemo(() => whatIf(list, selected), [list, selected]);

  /* ------------------------------------------------------------ helpers */
  const withUndo = (message: string, snapshot: WorkFinding[]) => toast.success(message, { action: { label: t('scr.report-findings.toast.undo'), onClick: () => ws.replace(snapshot) } });
  const memoryLine = (message: string, notes: ReadonlyArray<MemoryNote | null>) => withMemory(message, notes, t, tp);
  const byId = (id: string) => list.find((f) => f.id === id);
  const focusDetail = () => window.setTimeout(() => document.getElementById('finding-title')?.focus(), 30);
  /** After the view changes the control that was used is gone: put focus on its counterpart (the way back / the way in). */
  const focusExpandControl = (entering: boolean) => window.setTimeout(() => document.querySelector<HTMLElement>(entering ? '[data-testid="expand-restore-icon"]' : '[data-testid="expand-menu"]')?.focus(), 30);
  const setFilter = (next: Filters) => {
    setFilters(next);
    setPage(1);
  };
  const clearFilters = () => setFilter({ ...EMPTY_FILTERS, pageSize: filters.pageSize });
  const move = (delta: number) => {
    if (displayRows.length === 0) return;
    const i = active ? displayRows.findIndex((f) => f.id === active.id) : -1;
    const next = displayRows[Math.max(0, Math.min(displayRows.length - 1, i + delta))];
    if (next) setActiveId(next.id);
  };
  const neighbourOf = (ids: readonly string[]): string | null => {
    const gone = new Set(ids);
    const i = displayRows.findIndex((f) => gone.has(f.id));
    return displayRows.slice(i + 1).find((f) => !gone.has(f.id))?.id ?? [...displayRows].reverse().find((f) => !gone.has(f.id))?.id ?? null;
  };

  /* ------------------------------------------------------------ scoped shortcuts (E, D); J/K/X live in the grid */
  useEffect(() => {
    if (!canWrite) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target) || overlayOpen()) return;
      if (e.code === 'KeyE' && active) {
        e.preventDefault();
        setEditor({ mode: 'edit', findingId: active.id });
      } else if (e.code === 'KeyD' && active && active.state === 'normal') {
        e.preventDefault();
        setDismissOpen(true);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [canWrite, active]);

  /* ------------------------------------------------------------ actions */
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

  /** Per-finding AI enrichment (legacy `enrichFindingsWithAiSummaries`): skips findings that are already summarised, shows progress, can be stopped. */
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

  /** Merge two duplicates: the dropped one is remembered as "merged with X" (duplicates.js 291-297). */
  const keepOne = (keepId: string, dropId: string) => {
    const snapshot = list;
    const dropped = byId(dropId);
    const w = dropped ? writeNote(dropped, memoryCtx) : null;
    const note: MemoryNote | null = w && w.kind === 'saved' ? { kind: 'merged', id: keepId } : w;
    ws.remove([dropId]);
    if (activeId === dropId) setActiveId(keepId);
    withUndo(memoryLine(t('scr.report-findings.toast.dupRemoved', { id: dropId }), [note]), snapshot);
  };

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

  const actions = (f: WorkFinding): DetailActions => ({
    onPrev: () => move(-1),
    onNext: () => move(1),
    onEdit: () => setEditor({ mode: 'edit', findingId: f.id }),
    onDismiss: (kind) => dismissIds([f.id], kind),
    onSwitchKind: (kind) => switchKind(f, kind),
    onAddRule: () => setRuleFor(f.id),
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
    onAiImprove: () => {
      if (!aiEnabled) {
        toast.error(t('scr.report.ai.err501'));
        return;
      }
      const snapshot = list;
      patchActive(f.id, { description: mockImprove(f.description), impact: mockImprove(f.impact), aiEnriched: true });
      withUndo(t('scr.report-findings.toast.aiImproved'), snapshot);
    },
    onExpand: (kind) => {
      expandCtl.expand(kind);
      focusExpandControl(true);
    },
    onRestoreView: () => {
      expandCtl.restore();
      focusExpandControl(false);
    },
    onDelete: () => void deleteIds([f.id], t('scr.report-findings.delete.title'), t('scr.report-findings.delete.body', { id: f.id })),
    onRestore: () => restoreIds([f.id]),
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
    onRejectLoose: () => {
      // Reject = give the memory-restored exception back: the finding is active again and its entry leaves Product Memory.
      restoreIds([f.id]);
    },
  });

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

  const dupBlocked = duplicatesBlockedReason(flags, list.length);

  /** Overflow (...) menu: bulk and destructive list actions only. Adding / importing lives in the Add split button. */
  const overflowMenu: MenuEntry[] = [
    { id: 'enrich', label: t('scr.report-findings.menu.enrichAll'), description: aiEnabled ? undefined : t('scr.report.ai.off'), icon: <LIcon name="sparkle" size={16} />, disabled: list.length === 0 || !aiEnabled, onSelect: () => void runEnrich(list.map((f) => f.id)) },
    {
      id: 'dups',
      label: t('scr.report-findings.menu.duplicates'),
      description: dupBlocked ? t(`scr.report-findings.menu.duplicatesBlocked.${dupBlocked}`) : tp('scr.report-findings.menu.duplicatesHint', DUPLICATE_PAIRS.length),
      icon: <LIcon name="compare" size={16} />,
      disabled: dupBlocked !== null,
      onSelect: () => setDupOpen(true),
    },
    { id: 'sep', type: 'separator' },
    { id: 'del-sel', label: t('scr.report-findings.menu.deleteSelected'), icon: <LIcon name="trash" size={16} />, destructive: true, disabled: selectedIds.length === 0, onSelect: () => void deleteIds(selectedIds, t('scr.report-findings.delete.titleMany', { count: n(selectedIds.length) }), t('scr.report-findings.delete.bodyMany')) },
    { id: 'del-all', label: t('scr.report-findings.menu.deleteAll'), icon: <LIcon name="trash" size={16} />, destructive: true, disabled: list.length === 0, onSelect: () => void deleteAll() },
  ];

  /** View menu: how the list looks (grouping, columns, density), never what it contains. */
  const viewMenu: MenuEntry[] = [
    { id: 'group', type: 'checkbox', label: t('findings.groupBySeverity'), checked: grouped, onCheckedChange: setGrouped },
    { id: 'sep-cols', type: 'separator' },
    { id: 'lbl-cols', type: 'label', label: t('scr.report-findings.toolbar.view.columns') },
    { id: 'col-owner', type: 'checkbox', label: t('findings.col.owner'), checked: !hiddenColumns.has('owner'), onCheckedChange: (v) => toggleColumn('owner', v) },
    { id: 'col-priority', type: 'checkbox', label: t('scr.report-findings.col.priority'), checked: !hiddenColumns.has('priority'), onCheckedChange: (v) => toggleColumn('priority', v) },
    { id: 'sep-sort', type: 'separator' },
    { id: 'lbl-sort', type: 'label', label: t('scr.report-findings.toolbar.view.sort') },
    {
      id: 'sort',
      type: 'radio',
      value: sorting[0]?.id ?? 'none',
      onValueChange: (v) => {
        setSorting(v === 'none' ? [] : [{ id: v, desc: sorting[0]?.desc ?? false }]);
        setPage(1);
      },
      options: (['none', 'severity', 'id', 'title', 'category', 'owner', 'priority'] as const).map((k) => ({ value: k, label: t(`scr.report-findings.sort.${k}`) })),
    },
    { id: 'sort-desc', type: 'checkbox', label: t('scr.report-findings.sort.desc'), checked: sorting[0]?.desc ?? false, disabled: sorting.length === 0, onCheckedChange: (d) => sorting[0] && setSorting([{ id: sorting[0].id, desc: d }]) },
    { id: 'sep-density', type: 'separator' },
    { id: 'lbl-density', type: 'label', label: t('scr.report-findings.toolbar.view.density') },
    {
      id: 'density',
      type: 'radio',
      value: density,
      onValueChange: (v) => setDensity(v === 'compact' ? 'compact' : 'comfortable'),
      options: [
        { value: 'comfortable', label: t('scr.report-findings.toolbar.view.comfortable') },
        { value: 'compact', label: t('scr.report-findings.toolbar.view.compact') },
      ],
    },
  ];

  const filterSummary = [
    filters.query.trim() ? t('scr.report-findings.list.searchOf', { query: filters.query.trim() }) : '',
    filters.severities.length ? `${t('scr.report-findings.toolbar.section.severity')}: ${SEVERITIES.filter((s) => filters.severities.includes(s)).map((s) => t(`severity.${s}`)).join(', ')}` : '',
    filters.categories.length ? `${t('scr.report-findings.toolbar.section.category')}: ${CATEGORIES.filter((c) => filters.categories.includes(c)).join(', ')}` : '',
    filters.owner ? `${t('scr.report-findings.filter.owner')}: ${filters.owner}` : '',
    filters.view !== 'all' ? `${t('scr.report-findings.filter.view')}: ${t(`scr.report-findings.view.${filters.view}`)}` : '',
    filters.loose ? t('scr.report-findings.filter.loose') : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const ruleFinding = ruleFor ? list.find((f) => f.id === ruleFor) : undefined;
  const editorFinding = editor?.findingId ? list.find((f) => f.id === editor.findingId) : undefined;
  const filtersOn = activeFilterCount(filters) > 0;

  const showToolbar = state === 'default' || state === 'readonly';
  // Expanded only while there is a workspace to expand (not while loading / failed / empty): the stored choice survives those.
  const expandable = showToolbar && list.length > 0;
  const expanded = expandable ? expandCtl.mode : 'off';
  const hiddenFilterCount = activeFilterCount(filters);

  /* F toggles the expanded view (re-entering the last used mode), Esc restores it. Neither fires under a dialog, menu or while typing. */
  const { toggle: toggleExpand, restore: restoreExpand } = expandCtl;
  useEffect(() => {
    if (!expandable) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target) || overlayOpen()) return;
      if (e.code === 'KeyF' && !e.shiftKey) {
        e.preventDefault();
        toggleExpand();
        focusExpandControl(expanded === 'off');
      } else if (e.key === 'Escape' && expanded !== 'off') {
        e.preventDefault();
        restoreExpand();
        focusExpandControl(false);
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [expandable, expanded, toggleExpand, restoreExpand]);

  const master = (
    <div className="flex h-full min-h-0 flex-col" data-testid="master-pane">
      <ListHeader
        shown={filtered.length}
        total={list.filter((f) => (filters.view === 'all' ? f.state !== 'acknowledged' : true)).length}
        counts={severityCounts}
        severities={filters.severities}
        onSeverities={(severities) => setFilter({ ...filters, severities })}
      />
      {enrich && (
        <div role="status" className="m-3 mb-0 flex shrink-0 flex-col gap-2 rounded-md border border-hairline bg-sunken px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-medium text-heading">{t('scr.report-findings.enrich.progress', { done: n(enrich.done), total: n(enrich.total) })}</p>
            <Button size="sm" variant="secondary" onClick={() => (enrichAbort.current = true)}>
              {t('common.cancel')}
            </Button>
          </div>
          <ProgressBar value={enrich.done} max={enrich.total} label={t('scr.report-findings.enrich.title')} />
        </div>
      )}
      <FindingsList
        className="flex-1 rounded-none! border-x-0! border-b-0! border-t-0!"
        rows={rows}
        totals={totals}
        grouped={grouped}
        selectedIds={selected}
        onSelectedIdsChange={setSelected}
        activeId={active?.id ?? null}
        onActiveIdChange={(id) => id && setActiveId(id)}
        onOpen={(f) => canWrite && setEditor({ mode: 'edit', findingId: f.id })}
        onClearFilters={clearFilters}
        filtered={filtersOn}
        filterSummary={filterSummary}
        hiddenColumns={hiddenColumns}
        onSortingChange={(s) => {
          setSorting(s);
          setPage(1);
        }}
      />
      {filters.pageSize > 0 && pageCount > 1 && (
        <div className="shrink-0 border-t border-hairline bg-surface px-4 py-2">
          <Pagination page={safePage} pageCount={pageCount} onPageChange={setPage} total={sorted.length} pageSize={filters.pageSize} />
        </div>
      )}
      {looseCount > 0 && !memoryHidden && <MemoryNotice count={looseCount} loose={filters.loose} onToggleLoose={() => setFilter({ ...filters, loose: !filters.loose })} onDismiss={() => setMemoryHidden(true)} />}
      {canWrite && selectedIds.length > 0 && (
        <BulkBar
          count={selectedIds.length}
          risk={risk}
          owners={owners}
          onSeverity={(s: Severity) => bulkPatch({ severity: s })}
          onPriority={(p: Priority) => bulkPatch({ priority: p })}
          onCategory={(c: Category) => bulkCategory(c)}
          onOwner={(o) => bulkPatch({ owner: o })}
          onDismiss={(kind) => dismissIds(selectedIds, kind)}
          onEnrich={() => void runEnrich(selectedIds)}
          onDelete={() => void deleteIds(selectedIds, t('scr.report-findings.delete.titleMany', { count: n(selectedIds.length) }), t('scr.report-findings.delete.bodyMany'))}
          onClear={() => setSelected(new Set())}
        />
      )}
    </div>
  );

  const detail = active ? (
    <DetailPane finding={active} position={position} total={displayRows.length} canWrite={canWrite} expand={expanded} tab={tab} onTabChange={setTab} dismissOpen={dismissOpen} onDismissOpenChange={setDismissOpen} actions={actions(active)} />
  ) : (
    <div className="grid h-full place-items-center p-8">
      <EmptyState icon="inbox" title={t('findings.noSelection')} />
    </div>
  );

  return (
    <ReportLayout
      current="findings"
      fill
      compact={expanded !== 'off'}
      barCenter={<FindingsHints />}
      description={t('scr.report-findings.description')}
      railSections={railSections}
      actions={
        showToolbar && list.length > 0 ? (
          <FindingsToolbar
            filters={filters}
            onChange={setFilter}
            onClear={clearFilters}
            severityCounts={severityCounts}
            categoryCounts={categoryCounts}
            owners={owners}
            canWrite={canWrite}
            onAdd={() => setEditor({ mode: 'add' })}
            onImport={() => void navigate('/mock/report/wiz-import')}
            viewMenu={viewMenu}
            overflowMenu={overflowMenu}
          />
        ) : undefined
      }
      headerBelow={showToolbar && filtersOn ? <ActiveFilters filters={filters} onChange={setFilter} onClear={clearFilters} /> : undefined}
    >
      <StateGate
        className="flex min-h-0 flex-1 flex-col [&>[role=status]]:mb-3"
        skeleton={<ListSkeleton />}
        isEmpty={list.length === 0}
        onRetry={() => void navigate(0)}
        emptySlot={<EmptyFindings canWrite={canWrite} onAdd={() => setEditor({ mode: 'add' })} />}
      >
        {expanded !== 'off' && (
          <ExpandBar
            mode={expanded}
            onMode={expandCtl.expand}
            onRestore={() => {
              expandCtl.restore();
              focusExpandControl(false);
            }}
            position={position}
            total={displayRows.length}
            filterCount={hiddenFilterCount}
          />
        )}
        <div className="min-h-0 flex-1 overflow-hidden rounded-lg border border-hairline bg-surface shadow-1" data-testid="findings-card" data-expand={expanded}>
          {expanded === 'details' ? (
            <div className="h-full overflow-auto">{detail}</div>
          ) : (
            <MasterDetail id="findings" defaultWidth={520} minMaster={380} maxMaster={760} minDetail={400} master={master} detail={detail} />
          )}
        </div>
      </StateGate>

      {reason && (
        <ReasonDialog
          kind={reason.kind}
          count={reason.ids.length}
          {...(reason.ids.length === 1 ? { subject: `${reason.ids[0]} · ${list.find((f) => f.id === reason.ids[0])?.title ?? ''}` } : {})}
          onConfirm={confirmReason}
          onCancel={() => setReason(null)}
        />
      )}
      {ruleFinding && (
        <FilterRuleDialog
          finding={ruleFinding}
          all={list}
          onCancel={() => setRuleFor(null)}
          onCreate={async (rule) => {
            setRuleFor(null);
            toast.success(t('scr.report-findings.rule.created', { pattern: rule.pattern }));
            if (await confirm({ title: t('scr.report-findings.rule.alsoDelete.title'), message: t('scr.report-findings.rule.alsoDelete.body', { id: ruleFinding.id }), danger: true, confirmLabel: t('scr.report-findings.rule.alsoDelete.yes'), cancelLabel: t('scr.report-findings.rule.alsoDelete.no') })) {
              const snapshot = list;
              const next = neighbourOf([ruleFinding.id]);
              ws.remove([ruleFinding.id]);
              if (activeId === ruleFinding.id) setActiveId(next);
              // The new rule already keeps it out of future imports, so no `deleted` memory entry is written (legacy remember=false).
              withUndo(memoryLine(tp('scr.report-findings.toast.deleted', 1), [writeNote(ruleFinding, memoryCtx, { ruleCovered: true })]), snapshot);
            }
          }}
        />
      )}
      {dupOpen && <DuplicatesDialog pairs={DUPLICATE_PAIRS} findings={list} scenario={flags.dups} onKeep={keepOne} onClose={() => setDupOpen(false)} />}
      {editor && (
        <FindingDrawer
          mode={editor.mode}
          finding={editorFinding ?? (editor.mode === 'edit' ? (active ?? null) : null)}
          all={list}
          owners={owners}
          onSave={saveEditor}
          onClose={() => {
            setEditor(null);
            focusDetail();
          }}
        />
      )}
    </ReportLayout>
  );
}

/** Empty report: what is missing and the two ways to fill it (import from Wiz, add by hand). */
function EmptyFindings({ canWrite, onAdd }: { canWrite: boolean; onAdd: () => void }) {
  const { t, n } = useI18n();
  const navigate = useNavigate();
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center gap-6 px-8 py-12" data-testid="state-empty">
      <EmptyState
        icon="inbox"
        title={t('scr.report-findings.empty.title')}
        hint={t('scr.report-findings.empty.hint')}
        actions={
          canWrite ? (
            <>
              <Button variant="primary" iconStart={<LIcon name="upload" size={16} />} onClick={() => void navigate('/mock/report/wiz-import')}>
                {t('scr.report-findings.empty.import')}
              </Button>
              <Button variant="secondary" iconStart={<Icon name="plus" width={16} height={16} />} onClick={onAdd}>
                {t('scr.report-findings.filter.add')}
              </Button>
            </>
          ) : undefined
        }
      />
      <ul className="grid w-full grid-cols-5 gap-3" aria-label={t('scr.report-findings.empty.summary')}>
        {SEVERITIES.map((s) => (
          <li key={s} className="flex flex-col items-center gap-1 rounded-lg border border-hairline bg-surface px-3 py-3">
            <span className="text-2xl font-bold text-heading tabular-nums">{n(0)}</span>
            <span className="text-sm text-muted">{t(`severity.${s}`)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}


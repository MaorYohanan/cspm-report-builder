import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useDataMode } from '../../../api/dataMode';
import { useHrefFor } from '../../../app/hrefFor';
import { useAiCapabilities } from '../../../data/ai';
import { useStoreWorkspace } from '../../../data/report/workspace';
import { useAiSettings } from '../../../lib/aiSettings';
import { useI18n } from '../../../i18n';
import { usePrefs } from '../../../lib/prefs';
import { EmptyState, Pagination, ProgressBar } from '../../../kit/data';
import { Button } from '../../../kit/forms';
import { MasterDetail, useStoredString } from '../../../kit/layout';
import { toast, type MenuEntry } from '../../../kit/overlays';
import { isTypingTarget } from '../../../kit/shared/isTypingTarget';
import {
  CATEGORIES,
  FINDINGS,
  SEVERITIES,
  countBySeverity,
  type Category,
  type Finding,
  type Priority,
  type Severity,
} from '../../../mocks';
import { DUPLICATE_PAIRS } from '../../../mocks/ext-report-core';
import { ReportLayout } from '../../_layouts';
import { StateGate, useReportStore, useScreenState } from '../../_lib';
import { BulkBar } from './BulkBar';
import { overlayOpen } from './dom';
import { DetailPane, type DetailActions } from './DetailPane';
import { FilterRuleDialog, ReasonDialog } from './Dialogs';
import { ExpandBar } from './ExpandBar';
import { useExpandMode } from './expandMode';
import { parseRenumberPref, RENUMBER_PREFS, RENUMBER_PREF_KEY } from './renumberPref';
import { DuplicatesDialog } from './DuplicatesDialog';
import { FindingsHints } from './FindingsHints';
import { ActiveFilters, FindingsToolbar } from './FindingsToolbar';
import { FindingDrawer } from './FindingForm';
import { FindingsList } from './FindingsList';
import { LIcon } from './icons';
import { ListHeader } from './ListChrome';
import { MemoryStrip } from './MemoryStrip';
import { withMemory, type MemoryContext, type MemoryNote } from './memoryEffects';
import { LIVE_FLAGS, useMockFlags } from './mockFlags';
import {
  EMPTY_FILTERS,
  activeFilterCount,
  applyFilters,
  seedWorkFindings,
  sortRows,
  toWork,
  useWorkspace,
  whatIf,
  type Filters,
  type WorkFinding,
} from './model';
import { useBulkActions } from './useBulkActions';
import { useDismissActions } from './useDismissActions';
import { useMemorySync } from './useMemorySync';
import { useDuplicateActions } from './useDuplicateActions';
import { parseColumnOrder, parseHiddenColumns, serializeColumns, type ColumnId } from './columnPrefs';
import { useEditorActions, type EditorRequest } from './useEditorActions';
import { useEnrichActions } from './useEnrichActions';
import { useFindingsRailSections } from './useFindingsRailSections';
import { EmptyFindings, ListSkeleton } from './WorkspaceStates';
import type { WorkspaceCtx } from './workspaceCtx';

export type { EditorRequest };

export interface FindingsWorkspaceProps {
  /** Open the add/edit slide-over on first render (the `report-finding-edit` screen). */
  initialEditor?: EditorRequest | null;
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
  const live = useDataMode() === 'live';
  const hrefFor = useHrefFor();
  const mockFlags = useMockFlags();
  // Live mode claims nothing it is not connected to yet (memory, saved snapshot, AI): see LIVE_FLAGS.
  const flags = live ? LIVE_FLAGS : mockFlags;
  // Package D: Product Memory side effects (planner + runner); a product is selected when the working report has a target (live) or `?product` allows it (mock).
  const memory = useMemorySync(flags, canWrite);
  const memoryCtx: MemoryContext = { hasProduct: memory.productId !== null };
  // Live: the server's `ai_enabled` (GET /api/health, synced into the store); mock: the `?ai=off` flag.
  const { aiEnabled } = useAiCapabilities();
  const aiModel = useAiSettings((st) => st.model);
  // MOCK: the workspace starts from what the mock report store already knows (dismissed / restored / deleted in this session)
  // and mirrors every change back, so the report card on the other steps shows the same score and counts.
  // LIVE: it starts from the working report (the document store, restored from the autosave): empty on a fresh browser, never fixtures.
  // Both workspaces are always called (hook order never depends on the mode); the live one is store-backed (data/report/workspace.ts).
  const [seed] = useState<readonly Finding[]>(() => (live ? [] : seedWorkFindings(FINDINGS)));
  const mockWs = useWorkspace(seed, toWork);
  const liveWs = useStoreWorkspace(live, canWrite);
  const ws = live ? liveWs : mockWs;
  const list = ws.findings;
  const syncFindings = useReportStore((st) => st.syncFindings);
  const setUnmatched = useReportStore((st) => st.setUnmatched);
  const setDuplicates = useReportStore((st) => st.setDuplicates);
  useEffect(() => {
    if (live) return;
    syncFindings(list);
    setUnmatched(list.filter((f) => f.looseMatch).length);
    const ids = new Set(list.map((f) => f.id));
    setDuplicates(DUPLICATE_PAIRS.filter((p) => ids.has(p.a) && ids.has(p.b)).length);
  }, [live, list, syncFindings, setUnmatched, setDuplicates]);
  const railSections = useFindingsRailSections();


  const [filters, setFilters] = useState<Filters>(EMPTY_FILTERS);
  // Legacy default: no sort (the list keeps the report order); id / category sort live in the View menu.
  const [sorting, setSorting] = useState<Array<{ id: string; desc: boolean }>>([]);
  const [page, setPage] = useState(1);
  const [groupPref, setGroupPref] = useStoredString('cspm2_findings_group', '0');
  const [hiddenColsPref, setHiddenColsPref] = useStoredString('cspm2_findings_hidden_cols', '');
  const [renumberPrefRaw, setRenumberPref] = useStoredString(RENUMBER_PREF_KEY, 'ask');
  const renumberPref = parseRenumberPref(renumberPrefRaw);
  const [groupedNow, setGroupedNow] = useState<boolean | null>(search.get('group') === '1' ? true : null);
  const grouped = groupedNow ?? groupPref === '1';
  const setGrouped = (on: boolean) => {
    setGroupedNow(on);
    setGroupPref(on ? '1' : '0');
  };
  const [colOrderPref, setColOrderPref] = useStoredString('cspm2_findings_col_order', '');
  const hiddenColumns = useMemo(() => parseHiddenColumns(hiddenColsPref), [hiddenColsPref]);
  const columnOrder = useMemo(() => parseColumnOrder(colOrderPref), [colOrderPref]);
  const toggleColumn = (id: ColumnId, visible: boolean) => {
    const next = new Set(hiddenColumns);
    if (visible) next.delete(id);
    else next.add(id);
    setHiddenColsPref(serializeColumns(next));
  };
  const density = usePrefs((p) => p.density);
  const setDensity = usePrefs((p) => p.setDensity);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [activeId, setActiveId] = useState<string | null>(search.get('finding'));
  const [tab, setTab] = useState('description');
  const expandCtl = useExpandMode();
  // Owned here (not by MemoryStrip): the master pane unmounts in the details-only view and the choice must survive that.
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


  /* ------------------------------------------------------------ actions: one hook per owner package, all fed by the same ctx */
  const ctx: WorkspaceCtx = { list, ws, byId, active, activeId, setActiveId, selected, selectedIds, setSelected, neighbourOf, withUndo, memoryLine, memoryCtx, memory, flags, canWrite, aiEnabled, aiModel, t, tp, n };
  const { editor, setEditor, saveEditor, closeEditor, detailActions: editorDetail, draftProps } = useEditorActions(ctx, initialEditor);
  const { bulkPatch, bulkCategory, renumberAll } = useBulkActions(ctx);
  const { dismissOpen, setDismissOpen, reason, cancelReason, confirmReason, dismissIds, deleteIds, deleteAll, setRuleFor, ruleFinding, ruleCreated, detailActions: dismissDetail } = useDismissActions(ctx);
  const { enrich, runEnrich, stopEnrich, improveFinding } = useEnrichActions(ctx);
  const { dupOpen, setDupOpen, keepOne, dupBlocked, dupHint, detect: dupDetect, canMerge: dupCanMerge, onDetected: onDupDetected } = useDuplicateActions(ctx);

  const actions = (f: WorkFinding): DetailActions => ({
    ...editorDetail(f),
    ...dismissDetail(f),
    onPrev: () => move(-1),
    onNext: () => move(1),
    onAiImprove: () => improveFinding(f),
    onExpand: (kind) => {
      expandCtl.expand(kind);
      focusExpandControl(true);
    },
    onRestoreView: () => {
      expandCtl.restore();
      focusExpandControl(false);
    },
  });

  /** Overflow (...) menu: bulk and destructive list actions only. Adding / importing lives in the Add split button. */
  const overflowMenu: MenuEntry[] = [
    // AI enrichment writes into the report: viewers do not get it.
    ...(!canWrite ? [] : [{ id: 'enrich', label: t('scr.report-findings.menu.enrichAll'), description: aiEnabled ? undefined : t('scr.report.ai.off'), icon: <LIcon name="sparkle" size={16} />, disabled: list.length === 0 || !aiEnabled, onSelect: () => void runEnrich(list.map((f) => f.id)) } satisfies MenuEntry]),
    {
      id: 'dups',
      label: t('scr.report-findings.menu.duplicates'),
      description: dupBlocked ? t(`scr.report-findings.menu.duplicatesBlocked.${dupBlocked}`) : dupHint,
      icon: <LIcon name="compare" size={16} />,
      disabled: dupBlocked !== null,
      onSelect: () => setDupOpen(true),
    },
    // LIVE only (the store-backed workspace can renumber): ids stay stable after deletes, so tidying them is an explicit action (decision D2).
    ...(ws.renumber ? [{ id: 'renumber', label: t('scr.report-findings.menu.renumber'), description: t('scr.report-findings.menu.renumberHint'), icon: <LIcon name="history" size={16} />, disabled: list.length === 0, onSelect: () => void renumberAll() } satisfies MenuEntry] : []),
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
    // LIVE only (the mock workspace never renumbers): what a delete does to the ids it leaves a gap in.
    ...(ws.renumber
      ? ([
          { id: 'sep-renumber', type: 'separator' },
          { id: 'lbl-renumber', type: 'label', label: t('scr.report-findings.renumberAfterDelete.menu') },
          {
            id: 'renumber-pref',
            type: 'radio',
            value: renumberPref,
            onValueChange: (v: string) => setRenumberPref(parseRenumberPref(v)),
            options: RENUMBER_PREFS.map((p) => ({ value: p, label: t(`scr.report-findings.renumberAfterDelete.pref.${p}`) })),
          },
        ] satisfies MenuEntry[])
      : []),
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
            <Button size="sm" variant="secondary" onClick={stopEnrich}>
              {t('common.cancel')}
            </Button>
          </div>
          <ProgressBar value={enrich.done} max={enrich.total} label={t('scr.report-findings.enrich.title')} />
          {enrich.wait && (
            <p className="text-xs text-muted" data-testid="enrich-wait">
              {enrich.wait.kind === 'retry' ? t('scr.report.ai.live.enrich.waitRetry', { seconds: n(enrich.wait.seconds), attempt: n(enrich.wait.attempt ?? 1), of: n(enrich.wait.of ?? 1) }) : t('scr.report.ai.live.enrich.waitThrottle', { seconds: n(enrich.wait.seconds) })}
            </p>
          )}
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
        columnOrder={columnOrder}
        onColumnOrderChange={(o) => setColOrderPref(serializeColumns(o))}
        onHiddenColumnsChange={(h) => setHiddenColsPref(serializeColumns(h))}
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
      <MemoryStrip count={looseCount} loose={filters.loose} hidden={memoryHidden} onToggleLoose={() => setFilter({ ...filters, loose: !filters.loose })} onDismiss={() => setMemoryHidden(true)} />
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
            onImport={() => void navigate(hrefFor('report-wiz-import'))}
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
          onCancel={cancelReason}
        />
      )}
      {ruleFinding && (
        <FilterRuleDialog
          finding={ruleFinding}
          all={list}
          onCancel={() => setRuleFor(null)}
          onCreate={(rule) => ruleCreated(ruleFinding, rule)}
        />
      )}
      {dupOpen && <DuplicatesDialog findings={list} detect={dupDetect} canMerge={dupCanMerge} onResult={onDupDetected} onKeep={keepOne} onClose={() => setDupOpen(false)} />}
      {editor && canWrite && (
        <FindingDrawer
          mode={editor.mode}
          finding={editorFinding ?? (editor.mode === 'edit' ? (active ?? null) : null)}
          all={list}
          owners={owners}
          onSave={saveEditor}
          onClose={closeEditor}
          {...draftProps}
        />
      )}
    </ReportLayout>
  );
}

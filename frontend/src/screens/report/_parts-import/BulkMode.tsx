import { useEffect, useMemo, useRef, useState } from 'react';
import { useHrefFor } from '../../../app/hrefFor';
import { useReportDoc } from '../../../data/report/hooks';
import { wizErrorMessageKey } from '../../../data/wiz';
import { useI18n, type MessageKey } from '../../../i18n';
import { Badge, Banner, Card, CategoryBadge, EmptyState, Pagination, ProgressBar, SeverityBadge, Skeleton } from '../../../kit/data';
import { Button, RadioGroup, Select } from '../../../kit/forms';
import { AppLink, Icon } from '../../../kit/layout';
import { Dialog, confirm, toast } from '../../../kit/overlays';
import { cx } from '../../../kit/shared/cx';
import { rulesGate } from '../../../lib/wiz/filters';
import { WIZ_QUERY_TYPE_BY_ID, wizTypesFor } from '../../../lib/wiz/registry';
import { buildRowViews, countExcluded } from '../../../lib/wiz/rowView';
import type { WizItem, WizQueryTypeId, WizRowView, WizRuleInput } from '../../../lib/wiz/types';
import { useWiz } from './ctx';
import { PAGE_SIZE, ROW_SORTS, sortRows, type RowSort } from './rows';
import { RowsTable } from './RowsTable';
import { narrowToSubscription } from './scope';
import { Glyph } from './shared/icons';
import { TypeRegistry } from './TypeRegistry';
import { EMPTY_BULK_RUN, failedTypesOf, stageOf, useBulkRun, type BulkRunState } from './useBulkRun';
import { useTicker } from './shared/useTicker';

type ImportMode = 'keep' | 'fresh';
interface CardState {
  sort: RowSort;
  page: number;
}

const NO_RULES: readonly WizRuleInput[] = [];

/** Seconds left until `until` (epoch ms), ticking once a second; 0 when the pause is over. */
function useSecondsLeft(until: number): number {
  const [now, setNow] = useState(() => Date.now());
  useTicker(until > 0, 1000, () => setNow(Date.now()));
  return until > 0 ? Math.max(0, Math.ceil((until - now) / 1000)) : 0;
}

/**
 * Bulk import: tick the query types (nothing is pre-selected), pick the subscription (REQUIRED: the server answers 400 without one, and no request is sent without it),
 * choose "keep existing" or "start fresh" (a second, danger confirm), run with per-type progress, then work through collapsible per-type result cards.
 *
 * The run is real (`useBulkRun`): one request per type, sequentially; it can be cancelled (what was fetched is kept), a type that fails is named in a banner (with a retry for
 * just those types) while the run goes on, a 429 pauses it with a countdown, a 501 stops it. NOTHING is selected after the fetch: the user ticks what to import and confirms the count.
 * Rows come from the RAW nodes (`rowView`); built-in filter and rules FLAG a row (decision D2) and while the rules are not loaded the import is blocked (decision D1).
 * Software supply chain cannot be scoped by Wiz: it is offered, labelled, and narrowed here to the subscription names the server resolved (decision D3).
 */
export function BulkMode({ startDone = false }: { startDone?: boolean }) {
  const { t, tp, n, lang } = useI18n();
  const wiz = useWiz();
  const href = useHrefFor();
  const findingCount = useReportDoc((s) => s.findings.length);
  const bulkTypes = useMemo(() => wizTypesFor('bulk'), []);
  const [selectedTypes, setSelectedTypes] = useState<ReadonlySet<WizQueryTypeId>>(() => new Set());
  const [modeOpen, setModeOpen] = useState(false);
  const [importMode, setImportMode] = useState<ImportMode>('keep');
  const run = useBulkRun(wiz.actions, startDone ? { ...EMPTY_BULK_RUN, phase: 'done' } : EMPTY_BULK_RUN);
  const rs = run.state;
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [expanded, setExpanded] = useState<ReadonlySet<WizQueryTypeId>>(new Set());
  const [cards, setCards] = useState<Record<string, CardState>>({});
  const secondsLeft = useSecondsLeft(rs.waitUntil);

  const scopeName = wiz.scope?.subscription.trim() ?? '';
  const runDisabled = !wiz.canWrite || !wiz.connected || selectedTypes.size === 0 || scopeName === '';
  const label = (id: WizQueryTypeId) => WIZ_QUERY_TYPE_BY_ID.get(id)?.label[lang] ?? id;
  const reasonOf = (error: unknown): string => {
    const key = wizErrorMessageKey(error);
    return key ? t(key) : t('scr.api.err.unknown');
  };

  /* ---------------------------------------------------------------- the run */
  const startRun = (chosen: readonly WizQueryTypeId[], retry: boolean) => {
    if (!wiz.canWrite || !wiz.connected) return;
    if (!retry) {
      setPicked(new Set());
      setExpanded(new Set());
      setCards({});
    }
    run.start(chosen, wiz.scope, { keep: retry });
  };

  /** Step 1 ("Import from Wiz"): only fetches. Nothing in the report is touched, so no keep / erase question here (that is asked by step 2). */
  const begin = () =>
    startRun(
      bulkTypes.filter((x) => selectedTypes.has(x.id)).map((x) => x.id),
      false,
    );

  /* ---------------------------------------------------------------- what the run found, as rows */
  const rules = wiz.rules.status === 'ready' ? wiz.rules.rules : NO_RULES;
  /** The fetched items per type, narrowed (decision D3: software supply chain to the resolved subscription names). */
  const itemsByType = useMemo(() => {
    const out = new Map<WizQueryTypeId, { items: readonly WizItem[]; fetched: number }>();
    for (const [id, items] of rs.results) out.set(id, { items: narrowToSubscription(id, items, rs.resolved), fetched: items.length });
    return out;
  }, [rs.results, rs.resolved]);
  const rowsByType = useMemo(() => {
    const out = new Map<WizQueryTypeId, WizRowView[]>();
    for (const [id, { items }] of itemsByType) out.set(id, buildRowViews(items, { rules }));
    return out;
  }, [itemsByType, rules]);
  const allRows = useMemo(() => [...rowsByType.values()].flat(), [rowsByType]);
  const allItems = useMemo(() => [...itemsByType.values()].flatMap((x) => x.items), [itemsByType]);
  const excluded = countExcluded(allRows);
  const failedTypes = failedTypesOf(rs);
  const gate = rulesGate(wiz.rules, 'bulk');
  const importable = allRows.filter((r) => picked.has(r.id) && !wiz.imported.has(r.id) && !wiz.ignored.has(r.id) && r.exclusion === null);
  const cardOf = (id: WizQueryTypeId): CardState => cards[id] ?? { sort: 'severity', page: 1 };
  const patchCard = (id: WizQueryTypeId, patch: Partial<CardState>) => setCards((c) => ({ ...c, [id]: { ...cardOf(id), ...patch } }));
  const toggleExpanded = (id: WizQueryTypeId) => setExpanded((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])));
  const orderedTypes = bulkTypes.filter((x) => rs.results.has(x.id) || rs.errors.has(x.id) || rs.notRun.includes(x.id)).map((x) => x.id);
  const unresolved = rs.phase === 'done' && rs.results.size > 0 && rs.resolved === null;

  // A run just finished: the rows are now on screen (nothing selected), the page learns what the server resolved, and a summary toast says how it went.
  const finishedRun = useRef<BulkRunState | null>(startDone ? rs : null);
  useEffect(() => {
    if (rs.phase !== 'done' || finishedRun.current === rs) return;
    finishedRun.current = rs;
    wiz.setResolved(rs.resolved);
    const items = [...rs.results].flatMap(([id, list]) => narrowToSubscription(id, list, rs.resolved));
    setExpanded(new Set([...rs.results.entries()].filter(([, list]) => list.length > 0).slice(0, 2).map(([id]) => id)));
    wiz.fetched({ path: 'bulk', items, resolved: rs.resolved });
    const bad = failedTypesOf(rs).length;
    if (rs.stopped?.kind === 'cancelled') toast.info(t('scr.report-wiz-b.toast.cancelled', { done: n(rs.results.size), total: n(rs.queue.length) }));
    else if (rs.stopped?.kind === 'error') toast.error(t('scr.report-wiz-b.toast.stopped', { reason: reasonOf(rs.stopped.error) }));
    else if (bad > 0) toast.warning(t('scr.report-wiz-import.bulk.toast.partial', { failed: n(bad), types: n(rs.queue.length) }));
    else toast.success(t('scr.report-wiz-import.bulk.toast.done', { count: n(items.length), types: n(rs.results.size) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reacts to the run only; the translators and the page contract are read at that moment
  }, [rs]);

  /**
   * Step 2 ("Import findings to the report"): asks how the selection lands (keep what is in the report or erase it first, the latter behind a second danger confirm),
   * then commits. The question lives here, not before the fetch, because only this step changes the report. An empty report has nothing to keep or erase: no radio.
   */
  const perTypeLines = orderedTypes
    .map((id) => ({ id, count: importable.filter((r) => r.typeId === id).length }))
    .filter((x) => x.count > 0)
    .map((x) => `${label(x.id)}: ${n(x.count)}`);

  const commitImport = async () => {
    setModeOpen(false);
    const fresh = importMode === 'fresh' && findingCount > 0;
    if (fresh) {
      const ok = await confirm({
        danger: true,
        title: t('scr.report-wiz-import.bulk.fresh.confirmTitle'),
        message: [t('scr.report-wiz-import.bulk.fresh.confirmBody', { count: n(findingCount) }), { list: [t('scr.report-wiz-import.bulk.fresh.l1'), t('scr.report-wiz-import.bulk.fresh.l2')] }],
        confirmLabel: t('scr.report-wiz-import.bulk.fresh.confirmYes'),
      });
      if (!ok) return;
    }
    const committed = await wiz.importRows(importable, { source: 'bulk', replaceAll: fresh, partialRun: failedTypes.length > 0, failedTypes, complete: failedTypes.length === 0, seen: allItems });
    // A start-fresh import replaces the report ONCE: every later import of the same results adds to what is there.
    if (committed && fresh) setImportMode('keep');
  };

  const importDialog = (
    <Dialog
      open={modeOpen}
      onOpenChange={setModeOpen}
      title={tp('scr.report-wiz-import.bulk.confirm.title', importable.length)}
      description={findingCount > 0 ? t('scr.report-wiz-import.bulk.mode.description', { count: n(findingCount) }) : undefined}
      footer={
        <>
          <Button variant={importMode === 'fresh' && findingCount > 0 ? 'danger' : 'primary'} onClick={() => void commitImport()}>
            {importMode === 'fresh' && findingCount > 0 ? t('scr.report-wiz-import.bulk.mode.continueFresh') : tp('scr.report-wiz-import.results.importSelected', importable.length)}
          </Button>
          <Button variant="ghost" onClick={() => setModeOpen(false)}>
            {t('common.cancel')}
          </Button>
        </>
      }
    >
      {findingCount > 0 && (
        <RadioGroup
          aria-label={t('scr.report-wiz-import.bulk.mode.title')}
          value={importMode}
          onValueChange={(v) => setImportMode(v as ImportMode)}
          options={[
            { value: 'keep', label: t('scr.report-wiz-import.bulk.mode.keep'), description: t('scr.report-wiz-import.bulk.mode.keepHint') },
            { value: 'fresh', label: t('scr.report-wiz-import.bulk.mode.fresh'), description: t('scr.report-wiz-import.bulk.mode.freshHint') },
          ]}
        />
      )}
      {importMode === 'fresh' && findingCount > 0 && (
        <Banner tone="danger" className="mt-4">
          {t('scr.report-wiz-import.bulk.mode.freshWarn')}
        </Banner>
      )}
      <ul className="mt-4 list-disc ps-5 text-sm text-body">
        {perTypeLines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p className="mt-3 text-sm text-muted">
        {failedTypes.length > 0 ? t('scr.report-wiz-import.bulk.confirm.partial', { failed: n(failedTypes.length) }) : t('scr.report-wiz-import.bulk.confirm.filters')}
      </p>
    </Dialog>
  );

  /* ---------------------------------------------------------------- idle: setup */
  if (rs.phase === 'idle') {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)_320px] items-start gap-6">
        <TypeRegistry selected={selectedTypes} onChange={setSelectedTypes} disabled={!wiz.canWrite} />
        <Card headingLevel={2} title={t('scr.report-wiz-import.bulk.run.title')} className="sticky top-4" bodyClassName="flex flex-col gap-4 px-5 pt-3 pb-5">
          <div className="rounded-md bg-sunken px-3 py-2.5 text-sm">
            <p className="font-semibold text-heading">{t('scr.report-wiz-import.bulk.defaults.title')}</p>
            <ul className="mt-1.5 flex flex-col gap-1.5 text-muted">
              <li className="flex flex-wrap items-center gap-1.5">
                {(['critical', 'high'] as const).map((s) => (
                  <SeverityBadge key={s} severity={s} />
                ))}
                <span>{t('scr.report-wiz-import.bulk.defaults.severities')}</span>
              </li>
              <li>{t('scr.report-wiz-import.bulk.defaults.vuln')}</li>
              <li>{t('scr.report-wiz-import.bulk.defaults.status')}</li>
              <li data-testid="bulk-defaults-eapm">{t('scr.report-wiz-b.defaults.eapm')}</li>
              <li>{t('scr.report-wiz-import.bulk.defaults.noFilter')}</li>
            </ul>
          </div>
          <div className="rounded-md border border-hairline px-3 py-2.5 text-sm" data-testid="builtin-filter-row">
            <p className="flex items-center gap-2 font-semibold text-heading">
              <Glyph name="rules" size={15} />
              {t('scr.report-wiz-import.bulk.builtin.title')}
              <Badge tone="neutral">{t('scr.report-wiz-import.bulk.builtin.always')}</Badge>
            </p>
            <p className="mt-1 text-muted">{t('scr.report-wiz-import.bulk.builtin.body')}</p>
          </div>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div>
              <dt className="text-xs text-muted">{t('scr.report-wiz-import.bulk.run.types')}</dt>
              <dd className="text-2xl font-bold text-heading tabular-nums" data-testid="bulk-selected-count">
                {n(selectedTypes.size)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-muted">{t('scr.report-wiz-import.bulk.run.scope')}</dt>
              <dd className={cx('truncate font-semibold', scopeName === '' ? 'text-danger' : 'text-heading')}>{scopeName === '' ? t('scr.report-wiz-import.bulk.run.noScope') : scopeName}</dd>
            </div>
          </dl>
          <Button variant="primary" size="lg" fullWidth disabled={runDisabled} iconStart={<Glyph name="play" size={15} />} onClick={begin}>
            {t('scr.report-wiz-import.bulk.run.start')}
          </Button>
          {!wiz.canWrite && <p className="text-xs text-muted">{t('scr.report-wiz-import.viewerNote')}</p>}
          {wiz.canWrite && !wiz.connected && <p className="text-xs text-danger">{t('scr.report-wiz-import.bulk.run.disconnected')}</p>}
          {wiz.canWrite && wiz.connected && selectedTypes.size === 0 && <p className="text-xs text-danger">{t('scr.report-wiz-import.bulk.run.noTypes')}</p>}
          {wiz.canWrite && wiz.connected && scopeName === '' && <p className="text-xs text-danger" data-testid="bulk-needs-scope">{t('scr.report-wiz-import.bulk.run.needScope')}</p>}
        </Card>
      </div>
    );
  }

  /* ---------------------------------------------------------------- running */
  if (rs.phase === 'running') {
    const finished = rs.queue.filter((id, i) => stageOf(rs, id, i) === 'done' || stageOf(rs, id, i) === 'failed').length;
    const overall = Math.round((finished / Math.max(1, rs.queue.length)) * 100);
    const current = rs.queue[rs.cursor];
    return (
      <Card
        headingLevel={2}
        title={t('scr.report-wiz-import.bulk.running.title')}
        subtitle={t('scr.report-wiz-import.bulk.running.subtitle', { done: n(finished), total: n(rs.queue.length) })}
        actions={
          <Button size="sm" variant="secondary" onClick={run.cancel} iconStart={<Icon name="x" width={14} height={14} />}>
            {t('scr.report-wiz-b.running.cancel')}
          </Button>
        }
      >
        <div data-testid="bulk-running" className="flex flex-col gap-4">
          <div role="status" aria-live="polite" className="sr-only" data-testid="bulk-live">
            {secondsLeft > 0
              ? t('scr.report-wiz-b.running.waiting', { seconds: n(secondsLeft) })
              : t('scr.report-wiz-b.running.stage', { step: n(Math.min(rs.cursor + 1, rs.queue.length)), total: n(rs.queue.length), type: current ? label(current) : '' })}
          </div>
          {secondsLeft > 0 && (
            <Banner tone="warning" title={t('scr.report-wiz-b.running.waitingTitle')}>
              <span data-testid="bulk-waiting">{t('scr.report-wiz-b.running.waiting', { seconds: n(secondsLeft) })}</span>
            </Banner>
          )}
          <ProgressBar value={overall} label={t('scr.report-wiz-import.bulk.running.overall')} showValue />
          <ul className="grid grid-cols-2 gap-x-6 gap-y-2">
            {rs.queue.map((id, i) => {
              const state = stageOf(rs, id, i);
              const bad = state === 'failed';
              return (
                <li key={id} className="grid grid-cols-[minmax(0,1fr)_7rem_6rem] items-center gap-3 text-md" data-stage={state}>
                  <span className={cx('truncate', state === 'queued' && 'text-muted')}>{label(id)}</span>
                  <ProgressBar value={state === 'done' || bad ? 100 : 0} label={label(id)} tone={bad ? 'danger' : state === 'done' ? 'success' : 'accent'} />
                  <span className={cx('text-end text-sm tabular-nums', bad ? 'text-danger' : 'text-muted')}>
                    {bad
                      ? t('scr.report-wiz-import.bulk.running.failed')
                      : state === 'done'
                        ? t('scr.report-wiz-import.bulk.running.count', { count: n(rs.results.get(id)?.length ?? 0) })
                        : state === 'running'
                          ? t('scr.report-wiz-import.bulk.running.fetching')
                          : t('scr.report-wiz-import.bulk.running.queued')}
                  </span>
                </li>
              );
            })}
          </ul>
          <div aria-hidden="true" className="flex flex-col gap-2 rounded-md border border-hairline p-3">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="grid grid-cols-[1.5rem_5rem_minmax(0,1fr)_6rem] items-center gap-3">
                <Skeleton className="size-4" />
                <Skeleton className="h-5" />
                <Skeleton className="h-4" />
                <Skeleton className="h-4" />
              </div>
            ))}
          </div>
        </div>
      </Card>
    );
  }

  /* ---------------------------------------------------------------- done */
  const noResults = allRows.length === 0 && failedTypes.length === 0;
  return (
    <div className="flex flex-col gap-4" data-testid="bulk-results">
      {importDialog}
      {rs.stopped && (
        <Banner tone={rs.stopped.kind === 'cancelled' ? 'info' : 'danger'} title={rs.stopped.kind === 'cancelled' ? t('scr.report-wiz-b.stopped.cancelledTitle') : t('scr.report-wiz-b.stopped.errorTitle')}>
          <span data-testid="bulk-stopped">
            {rs.stopped.kind === 'cancelled'
              ? t('scr.report-wiz-b.stopped.cancelled', { done: n(rs.results.size), total: n(rs.queue.length) })
              : t('scr.report-wiz-b.stopped.error', { reason: reasonOf(rs.stopped.error) })}
          </span>
        </Banner>
      )}
      {failedTypes.length > 0 && (
        <Banner
          tone={failedTypes.length >= orderedTypes.length ? 'danger' : 'warning'}
          title={failedTypes.length >= orderedTypes.length ? t('scr.report-wiz-import.bulk.failed.titleAll') : t('scr.report-wiz-import.bulk.failed.title', { failed: n(failedTypes.length), total: n(orderedTypes.length) })}
          action={
            <Button size="sm" variant="secondary" disabled={!wiz.canWrite || !wiz.connected} iconStart={<Glyph name="refresh" size={14} />} onClick={() => startRun(failedTypes, true)}>
              {tp('scr.report-wiz-import.bulk.failed.retry', failedTypes.length)}
            </Button>
          }
        >
          <span data-testid="bulk-failed-types">{failedTypes.map((id) => label(id)).join(', ')}</span>
          <br />
          {t('scr.report-wiz-import.bulk.failed.body')}
        </Banner>
      )}
      {unresolved && (
        <Banner tone="warning" title={t('scr.report-wiz-import.scope.unresolvedTitle')}>
          {t('scr.report-wiz-import.scope.unresolved', { name: wiz.scope?.subscription ?? '' })}
        </Banner>
      )}
      {!gate.ok && (
        <Banner
          tone="warning"
          title={t(gate.reason === 'failed' ? 'scr.report-wiz-a.rules.blockedFailedTitle' : 'scr.report-wiz-a.rules.blockedLoadingTitle')}
          action={
            wiz.rules.status === 'failed' ? (
              <Button size="sm" variant="secondary" iconStart={<Glyph name="refresh" size={14} />} onClick={wiz.rules.retry}>
                {t('scr.state.retry')}
              </Button>
            ) : undefined
          }
        >
          <span data-testid="bulk-rules-blocked">{t(gate.reason === 'failed' ? 'scr.report-wiz-a.rules.blockedFailedBody' : 'scr.report-wiz-a.rules.blockedLoadingBody')}</span>
        </Banner>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-hairline bg-surface px-5 py-3 shadow-1">
        <div className="min-w-0">
          <p className="text-lg font-semibold text-heading">{t('scr.report-wiz-import.bulk.results.summary', { count: n(allRows.length), types: n(rs.results.size) })}</p>
          <p className="text-sm text-muted" data-testid="bulk-exclusion-summary">
            {t('scr.report-wiz-import.bulk.results.excluded', { count: n(excluded.rule) })} {t('scr.report-wiz-import.bulk.results.excludedBuiltin', { count: n(excluded.builtin) })}{' '}
            <AppLink to={href('gov-filter-rules')} className="font-medium text-accent hover:underline">
              {t('scr.report-wiz-import.bulk.results.rules')}
            </AppLink>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" iconStart={<Glyph name="chevronsDown" size={15} />} onClick={() => setExpanded(new Set(orderedTypes))}>
            {t('scr.report-wiz-import.bulk.results.expandAll')}
          </Button>
          <Button size="sm" variant="ghost" iconStart={<Glyph name="chevronsUp" size={15} />} onClick={() => setExpanded(new Set())}>
            {t('scr.report-wiz-import.bulk.results.collapseAll')}
          </Button>
          <Button size="sm" onClick={() => setPicked(new Set(allRows.filter((r) => !wiz.imported.has(r.id) && !wiz.ignored.has(r.id) && r.exclusion === null).map((r) => r.id)))}>
            {t('scr.report-wiz-import.bulk.results.selectAll')}
          </Button>
          <Button size="sm" onClick={() => setPicked(new Set())}>
            {t('scr.report-wiz-import.bulk.results.selectNone')}
          </Button>
          <Button variant="primary" disabled={!wiz.canWrite || !wiz.connected || !gate.ok || importable.length === 0} onClick={() => setModeOpen(true)}>
            {importable.length === 0 ? t('scr.report-wiz-import.results.importNone') : tp('scr.report-wiz-import.results.importSelected', importable.length)}
          </Button>
          <Button size="sm" variant="ghost" iconStart={<Glyph name="refresh" size={15} />} onClick={() => run.reset()}>
            {t('scr.report-wiz-import.bulk.results.again')}
          </Button>
        </div>
      </div>

      {noResults ? (
        <Card>
          <EmptyState icon="search-empty" title={t('scr.report-wiz-import.bulk.results.emptyTitle')} hint={t('scr.report-wiz-import.bulk.results.emptyHint')} actions={<Button onClick={() => run.reset()}>{t('scr.report-wiz-import.bulk.results.again')}</Button>} />
        </Card>
      ) : (
        <ul className="flex flex-col gap-3">
          {orderedTypes.map((id) => {
            const rows = rowsByType.get(id) ?? [];
            const failedHere = rs.errors.has(id);
            const bad = failedHere || rs.notRun.includes(id);
            const open = expanded.has(id) && !bad;
            const st = cardOf(id);
            const sorted = sortRows(rows, st.sort);
            const pageCount = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
            const page = Math.min(st.page, pageCount);
            const slice = sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
            const pickedHere = rows.filter((r) => picked.has(r.id)).length;
            const type = WIZ_QUERY_TYPE_BY_ID.get(id);
            const dropped = (itemsByType.get(id)?.fetched ?? 0) - rows.length;
            const panelId = `bulk-panel-${id}`;
            return (
              <li key={id} className="overflow-hidden rounded-lg border border-hairline bg-surface shadow-1" data-failed={bad || undefined}>
                <h3>
                  <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={panelId}
                    disabled={bad}
                    onClick={() => toggleExpanded(id)}
                    className="flex w-full items-center gap-3 px-5 py-3 text-start hover:bg-hover disabled:cursor-default disabled:hover:bg-transparent"
                  >
                    <Icon name="chevron-down" width={18} height={18} className={cx('text-muted transition-transform', !open && 'ltr:-rotate-90 rtl:rotate-90')} />
                    {type && <CategoryBadge code={type.category} />}
                    <span className="min-w-0 flex-1 truncate text-lg font-semibold text-heading">{label(id)}</span>
                    {bad ? (
                      <Badge tone={failedHere ? 'danger' : 'neutral'} icon={failedHere ? 'x-circle' : 'clock'}>
                        {failedHere ? t('scr.report-wiz-import.bulk.results.failedCard') : t('scr.report-wiz-b.results.notRunCard')}
                      </Badge>
                    ) : (
                      <span className="text-sm text-muted tabular-nums">{rows.length === 0 ? t('scr.report-wiz-import.bulk.results.none') : t('scr.report-wiz-import.bulk.results.cardCount', { count: n(rows.length), picked: n(pickedHere) })}</span>
                    )}
                  </button>
                </h3>
                {failedHere && (
                  <p className="border-t border-hairline px-5 py-2 text-sm text-danger" data-testid={`bulk-error-${id}`}>
                    {reasonOf(rs.errors.get(id))}
                  </p>
                )}
                {!bad && dropped > 0 && (
                  <p className="border-t border-hairline px-5 py-2 text-xs text-muted" data-testid={`bulk-narrowed-${id}`}>
                    {t('scr.report-wiz-b.results.narrowed', { kept: n(rows.length), total: n(rows.length + dropped) })}
                  </p>
                )}
                {open && (
                  <div id={panelId} className="border-t border-hairline">
                    {rows.length === 0 ? (
                      <p className="px-5 py-6 text-center text-md text-muted">{t('scr.report-wiz-import.bulk.results.typeEmpty')}</p>
                    ) : (
                      <>
                        <div className="flex items-center justify-between gap-3 px-5 py-2">
                          <label className="flex items-center gap-2 text-sm text-muted">
                            {t('scr.report-wiz-import.sort.label')}
                            <Select
                              size="sm"
                              className="w-40"
                              aria-label={t('scr.report-wiz-import.sort.label')}
                              value={st.sort}
                              onValueChange={(v) => patchCard(id, { sort: v as RowSort, page: 1 })}
                              options={ROW_SORTS.map((s) => ({ value: s, label: t(`scr.report-wiz-import.sort.${s}` as MessageKey) }))}
                            />
                          </label>
                        </div>
                        <RowsTable
                          rows={slice}
                          ariaLabel={label(id)}
                          selected={picked}
                          onSelectedChange={(next) => {
                            // Selection of other pages/cards is kept: merge this page's change into the global set.
                            const merged = new Set(picked);
                            for (const r of slice) {
                              if (next.has(r.id)) merged.add(r.id);
                              else merged.delete(r.id);
                            }
                            setPicked(merged);
                          }}
                        />
                        {pageCount > 1 && <Pagination className="border-t border-hairline px-5 py-2" page={page} pageCount={pageCount} total={sorted.length} pageSize={PAGE_SIZE} onPageChange={(p) => patchCard(id, { page: p })} />}
                      </>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useI18n } from '../../../i18n';
import { Badge, Banner, Card, CategoryBadge, EmptyState, Pagination, ProgressBar, SeverityBadge, Skeleton } from '../../../kit/data';
import { Button, RadioGroup, Select } from '../../../kit/forms';
import { AppLink, Icon } from '../../../kit/layout';
import { Dialog, confirm, toast } from '../../../kit/overlays';
import { cx } from '../../../kit/shared/cx';
import { FINDINGS, WIZ_QUERY_TYPE_BY_ID, loc, wizTypesFor, type WizQueryTypeId } from '../../../mocks';
import { BULK_DEFAULT_SEVERITIES, bulkRowsFor, countExclusions, exclusionOf, resolveScope, type WizRow } from '../../../mocks/ext-import-export';
import { useLegacyWiz as useWiz } from './legacyBridge'; // TEMPORARY (Phase 6 S1): the page contract in the fixture-era shape; S2 rewrites this screen on `useWiz()` and deletes the bridge.
import { PAGE_SIZE, ROW_SORTS, sortRows, type RowSort } from './rows';
import { RowsTable } from './RowsTable';
import { Glyph } from './shared/icons';
import { useTicker } from './shared/useTicker';
import { TypeRegistry } from './TypeRegistry';

type Phase = 'idle' | 'running' | 'done';
type ImportMode = 'keep' | 'fresh';
interface CardState {
  sort: RowSort;
  page: number;
}

const TICK_MS = 300;
const STEP = 50;
/** `?bulk=partial` (design and test hook): these types fail the first time they are fetched (a type of the run that is not listed makes the last one fail). */
const PARTIAL_FAILS: readonly WizQueryTypeId[] = ['vulnerabilityFindings', 'inventoryFindings', 'dataFindingsV2'];

function failedTypesOf(hook: string | null, chosen: readonly WizQueryTypeId[]): Set<WizQueryTypeId> {
  if (hook === 'fail') return new Set(chosen);
  if (hook !== 'partial' || chosen.length === 0) return new Set();
  const hit = chosen.filter((id) => PARTIAL_FAILS.includes(id));
  const last = chosen[chosen.length - 1];
  return new Set(hit.length > 0 ? hit : last ? [last] : []);
}

/**
 * Bulk import: tick the query types (nothing is pre-selected), pick the subscription (REQUIRED: the server answers 400
 * without one), choose "keep existing" or "start fresh" (a second, danger confirm), run with per-type progress, then work
 * through collapsible per-type result cards. NOTHING is selected after the fetch: the user ticks what to import and confirms
 * the count. A type that failed is named in a banner (with a retry for just those types).
 */
export function BulkMode({ startDone = false }: { startDone?: boolean }) {
  const { t, tp, n, lang } = useI18n();
  const wiz = useWiz();
  const [search] = useSearchParams();
  const hook = search.get('bulk');
  const bulkTypes = useMemo(() => wizTypesFor('bulk'), []);
  const [selectedTypes, setSelectedTypes] = useState<ReadonlySet<WizQueryTypeId>>(() => new Set());
  const [phase, setPhase] = useState<Phase>(startDone ? 'done' : 'idle');
  const [modeOpen, setModeOpen] = useState(false);
  const [importMode, setImportMode] = useState<ImportMode>('keep');
  const [queue, setQueue] = useState<WizQueryTypeId[]>([]);
  const [cursor, setCursor] = useState(0);
  const [percent, setPercent] = useState(0);
  const [results, setResults] = useState<Map<WizQueryTypeId, WizRow[]>>(() => new Map());
  const [failed, setFailed] = useState<ReadonlySet<WizQueryTypeId>>(new Set());
  const [pendingFailed, setPendingFailed] = useState<ReadonlySet<WizQueryTypeId>>(new Set());
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const [expanded, setExpanded] = useState<ReadonlySet<WizQueryTypeId>>(new Set());
  const [cards, setCards] = useState<Record<string, CardState>>({});

  const scopeName = wiz.scope?.name.trim() ?? '';
  const runDisabled = !wiz.canWrite || !wiz.connected || selectedTypes.size === 0 || scopeName === '';
  const label = (id: WizQueryTypeId) => loc(WIZ_QUERY_TYPE_BY_ID.get(id)?.label ?? { he: id, en: id }, lang);

  /** Starts the fetch of `chosen`; on a retry only the failed types run again and they succeed. */
  const startRun = (chosen: WizQueryTypeId[], retry: boolean) => {
    const failing = retry ? new Set<WizQueryTypeId>() : failedTypesOf(hook, chosen);
    const map = retry ? new Map(results) : new Map<WizQueryTypeId, WizRow[]>();
    for (const id of chosen) {
      if (failing.has(id)) map.delete(id);
      else map.set(id, bulkRowsFor(id, wiz.scope));
    }
    setResults(map);
    setPendingFailed(failing);
    setQueue(chosen);
    setCursor(0);
    setPercent(0);
    if (!retry) {
      setPicked(new Set());
      setExpanded(new Set());
      setCards({});
    }
    setPhase('running');
  };

  const begin = async () => {
    setModeOpen(false);
    if (importMode === 'fresh') {
      const ok = await confirm({
        danger: true,
        title: t('scr.report-wiz-import.bulk.fresh.confirmTitle'),
        message: [t('scr.report-wiz-import.bulk.fresh.confirmBody', { count: n(FINDINGS.length) }), { list: [t('scr.report-wiz-import.bulk.fresh.l1'), t('scr.report-wiz-import.bulk.fresh.l2')] }],
        confirmLabel: t('scr.report-wiz-import.bulk.fresh.confirmYes'),
      });
      if (!ok) return;
    }
    startRun(
      bulkTypes.filter((x) => selectedTypes.has(x.id)).map((x) => x.id),
      false,
    );
  };

  const finish = () => {
    setPhase('done');
    setFailed(pendingFailed);
    // Nothing is selected: the legacy page never pre-selected bulk results, and "import everything in one click" is the over-import risk.
    setExpanded(new Set([...results.entries()].filter(([, rows]) => rows.length > 0).slice(0, 2).map(([id]) => id)));
    const all = [...results.values()].flat();
    if (pendingFailed.size > 0) toast.warning(t('scr.report-wiz-import.bulk.toast.partial', { failed: n(pendingFailed.size), types: n(queue.length) }));
    else toast.success(t('scr.report-wiz-import.bulk.toast.done', { count: n(all.length), types: n(results.size) }));
  };

  useTicker(phase === 'running', TICK_MS, () => {
    const next = percent + STEP;
    if (next < 100) setPercent(next);
    else if (cursor + 1 < queue.length) {
      setCursor(cursor + 1);
      setPercent(0);
    } else finish();
  });

  const allRows = [...results.values()].flat();
  const excluded = countExclusions(allRows);
  const importable = allRows.filter((r) => picked.has(r.id) && !wiz.imported.has(r.id) && !wiz.ignored.has(r.id) && exclusionOf(r) === null);
  const cardOf = (id: WizQueryTypeId): CardState => cards[id] ?? { sort: 'severity', page: 1 };
  const patchCard = (id: WizQueryTypeId, patch: Partial<CardState>) => setCards((c) => ({ ...c, [id]: { ...cardOf(id), ...patch } }));
  const toggleExpanded = (id: WizQueryTypeId) => setExpanded((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])));
  const orderedTypes = bulkTypes.filter((x) => results.has(x.id) || failed.has(x.id)).map((x) => x.id);

  const importSelected = async () => {
    const perType = orderedTypes
      .map((id) => ({ id, count: importable.filter((r) => r.typeId === id).length }))
      .filter((x) => x.count > 0)
      .map((x) => `${label(x.id)}: ${n(x.count)}`);
    const ok = await confirm({
      title: tp('scr.report-wiz-import.bulk.confirm.title', importable.length),
      message: [
        importMode === 'fresh' ? t('scr.report-wiz-import.bulk.confirm.bodyFresh') : t('scr.report-wiz-import.bulk.confirm.bodyKeep', { count: n(FINDINGS.length) }),
        { list: perType },
        failed.size > 0 ? t('scr.report-wiz-import.bulk.confirm.partial', { failed: n(failed.size) }) : t('scr.report-wiz-import.bulk.confirm.filters'),
      ],
      confirmLabel: tp('scr.report-wiz-import.results.importSelected', importable.length),
    });
    if (ok) wiz.importRows(importable, { source: 'bulk', partialRun: failed.size > 0 });
  };

  /* ---------------------------------------------------------------- idle: setup */
  if (phase === 'idle') {
    return (
      <div className="grid grid-cols-[minmax(0,1fr)_320px] items-start gap-6">
        <TypeRegistry selected={selectedTypes} onChange={setSelectedTypes} disabled={!wiz.canWrite} />
        <Card headingLevel={2} title={t('scr.report-wiz-import.bulk.run.title')} className="sticky top-4" bodyClassName="flex flex-col gap-4 px-5 pt-3 pb-5">
          <div className="rounded-md bg-sunken px-3 py-2.5 text-sm">
            <p className="font-semibold text-heading">{t('scr.report-wiz-import.bulk.defaults.title')}</p>
            <ul className="mt-1.5 flex flex-col gap-1.5 text-muted">
              <li className="flex flex-wrap items-center gap-1.5">
                {BULK_DEFAULT_SEVERITIES.map((s) => (
                  <SeverityBadge key={s} severity={s} />
                ))}
                <span>{t('scr.report-wiz-import.bulk.defaults.severities')}</span>
              </li>
              <li>{t('scr.report-wiz-import.bulk.defaults.vuln')}</li>
              <li>{t('scr.report-wiz-import.bulk.defaults.status')}</li>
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
          <Button variant="primary" size="lg" fullWidth disabled={runDisabled} iconStart={<Glyph name="play" size={15} />} onClick={() => setModeOpen(true)}>
            {t('scr.report-wiz-import.bulk.run.start')}
          </Button>
          {!wiz.canWrite && <p className="text-xs text-muted">{t('scr.report-wiz-import.viewerNote')}</p>}
          {wiz.canWrite && !wiz.connected && <p className="text-xs text-danger">{t('scr.report-wiz-import.bulk.run.disconnected')}</p>}
          {wiz.canWrite && wiz.connected && selectedTypes.size === 0 && <p className="text-xs text-danger">{t('scr.report-wiz-import.bulk.run.noTypes')}</p>}
          {wiz.canWrite && wiz.connected && scopeName === '' && <p className="text-xs text-danger" data-testid="bulk-needs-scope">{t('scr.report-wiz-import.bulk.run.needScope')}</p>}
        </Card>

        <Dialog
          open={modeOpen}
          onOpenChange={setModeOpen}
          title={t('scr.report-wiz-import.bulk.mode.title')}
          description={t('scr.report-wiz-import.bulk.mode.description', { count: n(FINDINGS.length) })}
          footer={
            <>
              <Button variant={importMode === 'fresh' ? 'danger' : 'primary'} onClick={() => void begin()}>
                {importMode === 'fresh' ? t('scr.report-wiz-import.bulk.mode.continueFresh') : t('scr.report-wiz-import.bulk.mode.continueKeep')}
              </Button>
              <Button variant="ghost" onClick={() => setModeOpen(false)}>
                {t('common.cancel')}
              </Button>
            </>
          }
        >
          <RadioGroup
            aria-label={t('scr.report-wiz-import.bulk.mode.title')}
            value={importMode}
            onValueChange={(v) => setImportMode(v as ImportMode)}
            options={[
              { value: 'keep', label: t('scr.report-wiz-import.bulk.mode.keep'), description: t('scr.report-wiz-import.bulk.mode.keepHint') },
              { value: 'fresh', label: t('scr.report-wiz-import.bulk.mode.fresh'), description: t('scr.report-wiz-import.bulk.mode.freshHint') },
            ]}
          />
          {importMode === 'fresh' && (
            <Banner tone="danger" className="mt-4">
              {t('scr.report-wiz-import.bulk.mode.freshWarn')}
            </Banner>
          )}
        </Dialog>
      </div>
    );
  }

  /* ---------------------------------------------------------------- running */
  if (phase === 'running') {
    const overall = Math.round(((cursor + percent / 100) / Math.max(1, queue.length)) * 100);
    return (
      <Card headingLevel={2} title={t('scr.report-wiz-import.bulk.running.title')} subtitle={t('scr.report-wiz-import.bulk.running.subtitle', { done: n(cursor), total: n(queue.length) })}>
        <div data-testid="bulk-running" className="flex flex-col gap-4">
          <div role="status" aria-live="polite" className="sr-only">
            {t('scr.report-wiz-import.bulk.running.live', { type: queue[cursor] ? label(queue[cursor]) : '', done: n(cursor), total: n(queue.length) })}
          </div>
          <ProgressBar value={overall} label={t('scr.report-wiz-import.bulk.running.overall')} showValue />
          <ul className="grid grid-cols-2 gap-x-6 gap-y-2">
            {queue.map((id, i) => {
              const state = i < cursor ? 'done' : i === cursor ? 'running' : 'queued';
              const bad = state === 'done' && pendingFailed.has(id);
              return (
                <li key={id} className="grid grid-cols-[minmax(0,1fr)_7rem_4.5rem] items-center gap-3 text-md">
                  <span className={cx('truncate', state === 'queued' && 'text-muted')}>{label(id)}</span>
                  <ProgressBar value={state === 'done' ? 100 : state === 'running' ? percent : 0} label={label(id)} tone={bad ? 'danger' : state === 'done' ? 'success' : 'accent'} />
                  <span className={cx('text-end text-sm tabular-nums', bad ? 'text-danger' : 'text-muted')}>
                    {bad ? t('scr.report-wiz-import.bulk.running.failed') : state === 'done' ? t('scr.report-wiz-import.bulk.running.count', { count: n(results.get(id)?.length ?? 0) }) : state === 'running' ? t('scr.report-wiz-import.bulk.running.fetching') : t('scr.report-wiz-import.bulk.running.queued')}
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
  const scopeState = resolveScope(wiz.scope).state;
  return (
    <div className="flex flex-col gap-4" data-testid="bulk-results">
      {failed.size > 0 && (
        <Banner
          tone={failed.size >= orderedTypes.length ? 'danger' : 'warning'}
          title={failed.size >= orderedTypes.length ? t('scr.report-wiz-import.bulk.failed.titleAll') : t('scr.report-wiz-import.bulk.failed.title', { failed: n(failed.size), total: n(orderedTypes.length) })}
          action={
            <Button size="sm" variant="secondary" disabled={!wiz.canWrite || !wiz.connected} iconStart={<Glyph name="refresh" size={14} />} onClick={() => startRun([...failed], true)}>
              {tp('scr.report-wiz-import.bulk.failed.retry', failed.size)}
            </Button>
          }
        >
          <span data-testid="bulk-failed-types">{[...failed].map((id) => label(id)).join(', ')}</span>
          <br />
          {t('scr.report-wiz-import.bulk.failed.body')}
        </Banner>
      )}
      {scopeState === 'unresolved' && (
        <Banner tone="warning" title={t('scr.report-wiz-import.scope.unresolvedTitle')}>
          {t('scr.report-wiz-import.scope.unresolved', { name: wiz.scope?.name ?? '' })}
        </Banner>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-hairline bg-surface px-5 py-3 shadow-1">
        <div className="min-w-0">
          <p className="text-lg font-semibold text-heading">{t('scr.report-wiz-import.bulk.results.summary', { count: n(allRows.length), types: n(results.size) })}</p>
          <p className="text-sm text-muted" data-testid="bulk-exclusion-summary">
            {t('scr.report-wiz-import.bulk.results.excluded', { count: n(excluded.rule) })} {t('scr.report-wiz-import.bulk.results.excludedBuiltin', { count: n(excluded.builtin) })}{' '}
            <AppLink to="/mock/governance/filter-rules" className="font-medium text-accent hover:underline">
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
          <Button size="sm" onClick={() => setPicked(new Set(allRows.filter((r) => !wiz.imported.has(r.id) && !wiz.ignored.has(r.id) && exclusionOf(r) === null).map((r) => r.id)))}>
            {t('scr.report-wiz-import.bulk.results.selectAll')}
          </Button>
          <Button size="sm" onClick={() => setPicked(new Set())}>
            {t('scr.report-wiz-import.bulk.results.selectNone')}
          </Button>
          <Button variant="primary" disabled={!wiz.canWrite || !wiz.connected || importable.length === 0} onClick={() => void importSelected()}>
            {importable.length === 0 ? t('scr.report-wiz-import.results.importNone') : tp('scr.report-wiz-import.results.importSelected', importable.length)}
          </Button>
          <Button size="sm" variant="ghost" iconStart={<Glyph name="refresh" size={15} />} onClick={() => { setFailed(new Set()); setPhase('idle'); }}>
            {t('scr.report-wiz-import.bulk.results.again')}
          </Button>
        </div>
      </div>

      {allRows.length === 0 && failed.size === 0 ? (
        <Card>
          <EmptyState icon="search-empty" title={t('scr.report-wiz-import.bulk.results.emptyTitle')} hint={t('scr.report-wiz-import.bulk.results.emptyHint')} actions={<Button onClick={() => setPhase('idle')}>{t('scr.report-wiz-import.bulk.results.again')}</Button>} />
        </Card>
      ) : (
        <ul className="flex flex-col gap-3">
          {orderedTypes.map((id) => {
            const rows = results.get(id) ?? [];
            const bad = failed.has(id);
            const open = expanded.has(id) && !bad;
            const st = cardOf(id);
            const sorted = sortRows(rows, st.sort);
            const pageCount = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
            const page = Math.min(st.page, pageCount);
            const slice = sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
            const pickedHere = rows.filter((r) => picked.has(r.id)).length;
            const type = WIZ_QUERY_TYPE_BY_ID.get(id);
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
                      <Badge tone="danger" icon="x-circle">{t('scr.report-wiz-import.bulk.results.failedCard')}</Badge>
                    ) : (
                      <span className="text-sm text-muted tabular-nums">{rows.length === 0 ? t('scr.report-wiz-import.bulk.results.none') : t('scr.report-wiz-import.bulk.results.cardCount', { count: n(rows.length), picked: n(pickedHere) })}</span>
                    )}
                  </button>
                </h3>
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
                              options={ROW_SORTS.map((s) => ({ value: s, label: t(`scr.report-wiz-import.sort.${s}`) }))}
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

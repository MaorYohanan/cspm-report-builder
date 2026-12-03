import { useEffect, useMemo, useRef, useState } from 'react';
import { useDataMode } from '../../../api/dataMode';
import { useHrefFor } from '../../../app/hrefFor';
import { wizErrorMessageKey } from '../../../data/wiz';
import { useI18n, type MessageKey } from '../../../i18n';
import { Banner, Card, EmptyState, Skeleton } from '../../../kit/data';
import { Button, ChipGroup, Field, Select } from '../../../kit/forms';
import { AppLink, Icon } from '../../../kit/layout';
import { confirm, promptText, toast } from '../../../kit/overlays';
import { rulesGate } from '../../../lib/wiz/filters';
import { WIZ_FILTER_CAPS, WIZ_LIMITS, WIZ_QUERY_TYPE_BY_ID, wizTypesFor, type WizPreset } from '../../../lib/wiz/registry';
import { buildRowViews, canIgnoreInWiz, countExcluded, itemsOf } from '../../../lib/wiz/rowView';
import type { WizItem, WizQueryTypeId, WizRuleInput } from '../../../lib/wiz/types';
import { WIZ_PRESETS } from '../../../mocks/wiz';
import { limitOf, newPreset, readPresets, writePresets } from './presets';
import { RowsTable } from './RowsTable';
import { resolvedFor, scopeOfText } from './scope';
import { Glyph } from './shared/icons';
import { useWiz } from './ctx';

const SEV_TONE: Record<string, 'critical' | 'high' | 'medium' | 'low' | 'info'> = { CRITICAL: 'critical', HIGH: 'high', MEDIUM: 'medium', LOW: 'low' };
const NO_RULES: readonly WizRuleInput[] = [];

/** One finished fetch: the RAW items (rows are derived from them with the current rules) and what the server said about the scope. */
interface Fetched {
  typeId: WizQueryTypeId;
  items: WizItem[];
  /** The subscription text matched no cloud account: the results are NOT narrowed. */
  unresolved: boolean;
  /** Always false in practice (the route fetches every page), kept for the stale-memory guard. */
  hasNextPage: boolean;
}

/**
 * Filtered query: one Wiz query for one type. The filter chips follow what Wiz accepts for the chosen type (CSPM filters by "Result", software supply chain and
 * network exposures have no severity or status filter), the subscription comes from the shared bar, and presets use the legacy storage shape (`presets.ts`).
 *
 * The route returns the WHOLE result set and ignores the page size (plan A7 / D6): the "limit" select is only how many rows are shown first, "show more" reveals
 * the rest in the browser (no request), and the limit stays in the preset. Rows come from the raw nodes through `rowView`; the rules and the built-in filter FLAG a
 * row (shown, dimmed, unselectable, decision D2) instead of hiding it. Import is blocked while the rules are loading or failed (decision D1).
 */
export function QueryMode({ startEmpty = false }: { startEmpty?: boolean }) {
  const { t, tp, n, lang } = useI18n();
  const wiz = useWiz();
  const href = useHrefFor();
  const live = useDataMode() === 'live';
  const manualTypes = useMemo(() => wizTypesFor('manual'), []);
  const [typeId, setTypeId] = useState<WizQueryTypeId>('issues');
  const [severities, setSeverities] = useState<string[]>([...WIZ_FILTER_CAPS.issues.defaultSeverities]);
  const [statuses, setStatuses] = useState<string[]>([...WIZ_FILTER_CAPS.issues.defaultStatuses]);
  const [limit, setLimit] = useState<string>('10');
  const [presets, setPresets] = useState<WizPreset[]>(() => readPresets(live ? [] : WIZ_PRESETS));
  const [presetIndex, setPresetIndex] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [waitMs, setWaitMs] = useState(0);
  const [error, setError] = useState<unknown>(null);
  const [fetched, setFetched] = useState<Fetched | null>(startEmpty ? { typeId: 'issues', items: [], unresolved: false, hasNextPage: false } : null);
  const [shown, setShown] = useState(10);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const abort = useRef<AbortController | null>(null);
  const request = useRef(0);
  useEffect(() => () => abort.current?.abort(), []);

  const caps = WIZ_FILTER_CAPS[typeId];
  const typeLabel = (id: WizQueryTypeId) => WIZ_QUERY_TYPE_BY_ID.get(id)?.label[lang] ?? id;

  const changeType = (id: WizQueryTypeId) => {
    const next = WIZ_FILTER_CAPS[id];
    setTypeId(id);
    setSeverities([...next.defaultSeverities]);
    setStatuses([...next.defaultStatuses]);
  };

  const runFetch = async () => {
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    request.current += 1;
    const mine = request.current;
    setLoading(true);
    setWaitMs(0);
    setFetched(null);
    setError(null);
    setPicked(new Set());
    setShown(Number(limit));
    try {
      const result = await wiz.actions.issues(
        { queryType: typeId, severity: caps.severities.length > 0 ? severities : [], status: caps.statusKind === 'none' ? [] : statuses, scope: wiz.scope },
        { signal: controller.signal, onWait: (ms) => mine === request.current && setWaitMs(ms) },
      );
      if (mine !== request.current) return;
      const items = itemsOf(typeId, result.nodes);
      setFetched({ typeId, items, unresolved: result.unresolvedScope, hasNextPage: result.hasNextPage });
      const resolved = resolvedFor(wiz.scope, null, result.unresolvedScope);
      wiz.setResolved(resolved);
      wiz.fetched({ path: 'query', items, resolved: null });
    } catch (e) {
      if (mine !== request.current || controller.signal.aborted) return;
      setError(e);
    } finally {
      if (mine === request.current) setLoading(false);
    }
  };

  const savePreset = async () => {
    const name = await promptText({
      title: t('scr.report-wiz-import.query.preset.saveTitle'),
      message: t('scr.report-wiz-import.query.preset.saveMessage'),
      label: t('scr.report-wiz-import.query.preset.name'),
      placeholder: t('scr.report-wiz-import.query.preset.placeholder'),
      required: true,
      validate: (v) => (presets.some((p) => p.name === v.trim()) ? t('scr.report-wiz-import.query.preset.duplicate') : null),
      confirmLabel: t('scr.report-wiz-import.query.preset.save'),
    });
    if (!name) return;
    // Re-read before appending: the legacy page (or another tab) may have changed the list, and presets are addressed by index.
    const current = readPresets(live ? [] : WIZ_PRESETS);
    const preset = newPreset({ name: name.trim(), queryType: typeId, subscription: wiz.scope?.subscription ?? '', severity: severities, status: statuses, limit });
    const next = [...current, preset];
    setPresets(next);
    writePresets(next);
    setPresetIndex(String(next.length - 1));
    toast.success(t('scr.report-wiz-import.query.preset.saved', { name: preset.name }));
  };

  const loadPreset = (index: string) => {
    setPresetIndex(index);
    const p = presets[Number(index)];
    if (!p) return;
    const c = WIZ_FILTER_CAPS[p.queryType];
    setTypeId(p.queryType);
    setSeverities(p.severity.filter((v) => c.severities.includes(v)));
    setStatuses(p.status.filter((v) => c.statuses.includes(v)));
    setLimit(limitOf(p.limit));
    // The subscription comes back as typed text: a picked account does not outlive the text it belonged to (legacy behaviour).
    wiz.setScope(p.subscription.trim() === '' ? null : scopeOfText(p.subscription));
    toast.info(t('scr.report-wiz-import.query.preset.loaded', { name: p.name }));
  };

  const deletePreset = async () => {
    const p = presets[Number(presetIndex)];
    if (!p) return;
    const ok = await confirm({ danger: true, title: t('scr.report-wiz-import.query.preset.deleteTitle', { name: p.name }), message: t('scr.report-wiz-import.query.preset.deleteBody'), confirmLabel: t('common.delete') });
    if (!ok) return;
    const next = presets.filter((_, i) => i !== Number(presetIndex));
    setPresets(next);
    writePresets(next);
    setPresetIndex('');
    toast.success(t('scr.report-wiz-import.query.preset.deleted', { name: p.name }));
  };

  // Rows are derived from the raw items with the CURRENT rules: when the rules arrive (or change) the flags follow.
  const rules = wiz.rules.status === 'ready' ? wiz.rules.rules : NO_RULES;
  const rows = useMemo(() => (fetched ? buildRowViews(fetched.items, { rules }) : []), [fetched, rules]);
  const visibleRows = rows.slice(0, shown);
  const gate = rulesGate(wiz.rules, 'query');
  const importable = rows.filter((r) => picked.has(r.id) && !wiz.imported.has(r.id) && !wiz.ignored.has(r.id) && r.exclusion === null);
  const excluded = countExcluded(rows);
  const canFetch = wiz.connected && wiz.canWrite;
  const sevLabel = (v: string): string => (v in SEV_TONE ? t(`severity.${v.toLowerCase()}` as MessageKey) : t(`scr.report-wiz-import.sev.${v}` as MessageKey));
  const hasNoFilter = caps.severities.length === 0 && caps.statusKind === 'none';
  const errorKey = error === null ? null : wizErrorMessageKey(error);

  return (
    <div className="flex flex-col gap-5">
      <Card headingLevel={2} title={t('scr.report-wiz-import.query.title')} subtitle={t('scr.report-wiz-import.query.subtitle')}>
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] items-start gap-x-6 gap-y-4">
          <Field label={t('scr.report-wiz-import.query.type')}>
            <Select value={typeId} onValueChange={(v) => changeType(v as WizQueryTypeId)} options={manualTypes.map((x) => ({ value: x.id, label: x.label[lang], description: x.category }))} />
          </Field>
          <Field label={t('scr.report-wiz-import.query.limit')} hint={t('scr.report-wiz-a.query.limitHint')}>
            <Select
              value={limit}
              onValueChange={(v) => {
                setLimit(v);
                setShown(Number(v));
              }}
              options={WIZ_LIMITS.map((l) => ({ value: l, label: l }))}
            />
          </Field>
          {hasNoFilter ? (
            <p className="col-span-2 flex items-start gap-2 rounded-md bg-sunken px-3 py-2 text-sm text-muted" data-testid="query-no-filter">
              <Icon name="info" width={16} height={16} className="mt-0.5 shrink-0" />
              {t(`scr.report-wiz-import.query.noFilter.${typeId}` as MessageKey)}
            </p>
          ) : (
            <>
              <Field label={t('scr.report-wiz-import.query.severity')} hint={caps.severities.length === 0 ? undefined : t('scr.report-wiz-import.query.emptyMeansAll')}>
                {caps.severities.length > 0 ? (
                  <ChipGroup
                    aria-label={t('scr.report-wiz-import.query.severity')}
                    value={severities}
                    onValueChange={setSeverities}
                    options={caps.severities.map((s) => ({ value: s, label: sevLabel(s), tone: SEV_TONE[s] ?? 'info' }))}
                  />
                ) : (
                  <p className="text-sm text-muted">{t('scr.report-wiz-import.query.notRelevant')}</p>
                )}
              </Field>
              <Field label={caps.statusKind === 'result' ? t('scr.report-wiz-import.query.result') : t('scr.report-wiz-import.query.status')}>
                {caps.statusKind !== 'none' ? (
                  <ChipGroup
                    aria-label={caps.statusKind === 'result' ? t('scr.report-wiz-import.query.result') : t('scr.report-wiz-import.query.status')}
                    value={statuses}
                    onValueChange={setStatuses}
                    options={caps.statuses.map((s) => ({ value: s, label: t((caps.statusKind === 'result' ? `scr.report-wiz-import.result.${s}` : `scr.report-wiz-import.status.${s}`) as MessageKey), tone: 'neutral' as const }))}
                  />
                ) : (
                  <p className="text-sm text-muted">{t('scr.report-wiz-import.query.notRelevant')}</p>
                )}
              </Field>
            </>
          )}
        </div>

        <div className="mt-5 flex flex-wrap items-end justify-between gap-4 border-t border-hairline pt-4">
          <div className="flex flex-wrap items-end gap-2">
            <Field label={t('scr.report-wiz-import.query.preset.label')} className="w-60">
              <Select
                value={presetIndex || undefined}
                onValueChange={loadPreset}
                placeholder={t('scr.report-wiz-import.query.preset.choose')}
                options={presets.map((p, i) => ({ value: String(i), label: p.name, description: `${typeLabel(p.queryType)}${p.subscription ? ` · ${p.subscription}` : ''}` }))}
              />
            </Field>
            <Button variant="secondary" disabled={!wiz.canWrite} iconStart={<Glyph name="save" size={15} />} onClick={() => void savePreset()}>
              {t('scr.report-wiz-import.query.preset.saveCurrent')}
            </Button>
            <Button variant="ghost" disabled={!wiz.canWrite || presetIndex === ''} iconStart={<Icon name="x" width={15} height={15} />} onClick={() => void deletePreset()}>
              {t('scr.report-wiz-import.query.preset.delete')}
            </Button>
          </div>
          <div className="flex items-center gap-3">
            <p className="text-sm text-muted">{t('scr.report-wiz-import.query.scope', { scope: wiz.scope?.subscription.trim() || t('scr.report-wiz-import.bulk.run.allSubs') })}</p>
            <Button variant="primary" loading={loading} disabled={!canFetch} iconStart={<Icon name="search" width={16} height={16} />} onClick={() => void runFetch()}>
              {t('scr.report-wiz-import.query.fetch')}
            </Button>
          </div>
        </div>
        {!wiz.canWrite && <p className="mt-2 text-xs text-muted">{t('scr.report-wiz-import.viewerNote')}</p>}
      </Card>

      <div aria-live="polite">
        {loading && (
          <Card headingLevel={2} title={t('scr.report-wiz-import.query.loading')} subtitle={waitMs > 0 ? t('scr.report-wiz-a.query.waiting', { seconds: n(Math.ceil(waitMs / 1000)) }) : undefined}>
            <div data-testid="query-loading" role="status" aria-busy="true" className="flex flex-col gap-3">
              {[0, 1, 2, 3, 4].map((i) => (
                <div key={i} className="grid grid-cols-[1.5rem_5rem_minmax(0,1fr)_6rem] items-center gap-3">
                  <Skeleton className="size-4" />
                  <Skeleton className="h-5" />
                  <Skeleton className="h-4" />
                  <Skeleton className="h-4" />
                </div>
              ))}
            </div>
          </Card>
        )}
        {!loading && error !== null && (
          <Card>
            <div data-testid="query-error">
              <EmptyState
                compact
                icon="alert-triangle"
                title={t('scr.report-wiz-import.query.errorTitle')}
                hint={errorKey ? t(errorKey) : t('scr.report-wiz-import.query.errorHint')}
                actions={<Button onClick={() => void runFetch()}>{t('scr.state.retry')}</Button>}
              />
            </div>
          </Card>
        )}
        {!loading && error === null && fetched === null && (
          <Card>
            <EmptyState compact icon="search" title={t('scr.report-wiz-import.query.idleTitle')} hint={t('scr.report-wiz-import.query.idleHint')} />
          </Card>
        )}
        {!loading && fetched?.unresolved && (
          <Banner tone="warning" className="mb-3" title={t('scr.report-wiz-import.scope.unresolvedTitle')}>
            {t('scr.report-wiz-import.scope.unresolved', { name: wiz.scope?.subscription ?? '' })}
          </Banner>
        )}
        {!loading && fetched && fetched.items.length === 0 && (
          <Card>
            <EmptyState compact icon="search-empty" title={t('scr.report-wiz-import.query.emptyTitle')} hint={t('scr.report-wiz-import.query.emptyHint')} />
          </Card>
        )}
        {!loading && fetched && fetched.items.length > 0 && (
          <Card
            flush
            title={t('scr.report-wiz-import.query.resultsTitle', { type: typeLabel(fetched.typeId) })}
            subtitle={visibleRows.length < rows.length ? t('scr.report-wiz-a.query.showing', { shown: n(visibleRows.length), total: n(rows.length) }) : t('scr.report-wiz-import.query.resultsCount', { total: n(rows.length) })}
            actions={
              <Button
                variant="primary"
                disabled={!wiz.canWrite || !wiz.connected || !gate.ok || importable.length === 0}
                onClick={() => wiz.importRows(importable, { source: 'query', complete: !fetched.hasNextPage, seen: fetched.items })}
              >
                {importable.length === 0 ? t('scr.report-wiz-import.results.importNone') : tp('scr.report-wiz-import.results.importSelected', importable.length)}
              </Button>
            }
            footer={
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted" data-testid="query-exclusion-summary">
                <span>
                  {t('scr.report-wiz-a.query.flaggedByRules', { count: n(excluded.rule) })} {t('scr.report-wiz-import.query.builtinFlagged', { count: n(excluded.builtin) })}
                </span>
                <AppLink to={href('gov-filter-rules')} className="font-medium text-accent hover:underline">
                  {t('scr.report-wiz-import.bulk.results.rules')}
                </AppLink>
              </div>
            }
          >
            {!gate.ok && (
              <Banner
                tone="warning"
                className="mx-5 mb-3"
                title={t(gate.reason === 'failed' ? 'scr.report-wiz-a.rules.blockedFailedTitle' : 'scr.report-wiz-a.rules.blockedLoadingTitle')}
                action={
                  wiz.rules.status === 'failed' ? (
                    <Button size="sm" variant="secondary" iconStart={<Glyph name="refresh" size={14} />} onClick={wiz.rules.retry}>
                      {t('scr.state.retry')}
                    </Button>
                  ) : undefined
                }
              >
                <span data-testid="query-rules-blocked">{t(gate.reason === 'failed' ? 'scr.report-wiz-a.rules.blockedFailedBody' : 'scr.report-wiz-a.rules.blockedLoadingBody')}</span>
              </Banner>
            )}
            <div className="mt-3 border-t border-hairline">
              <RowsTable rows={visibleRows} ariaLabel={t('scr.report-wiz-import.query.resultsTitle', { type: typeLabel(fetched.typeId) })} selected={picked} onSelectedChange={setPicked} />
            </div>
            {visibleRows.length < rows.length && (
              <div className="flex justify-center border-t border-hairline px-5 py-3">
                <Button variant="secondary" onClick={() => setShown((s) => s + Number(limit))}>
                  {t('scr.report-wiz-a.query.showMore', { count: n(Math.min(Number(limit), rows.length - visibleRows.length)), left: n(rows.length - visibleRows.length) })}
                </Button>
              </div>
            )}
            {!canIgnoreInWiz(fetched.typeId) && <p className="border-t border-hairline px-5 py-2 text-xs text-muted">{t('scr.report-wiz-import.query.noIgnore')}</p>}
          </Card>
        )}
      </div>
    </div>
  );
}

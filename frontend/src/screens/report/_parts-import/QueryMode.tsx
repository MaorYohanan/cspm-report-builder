import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useI18n, type MessageKey } from '../../../i18n';
import { Banner, Card, EmptyState, Skeleton } from '../../../kit/data';
import { Button, ChipGroup, Field, Select } from '../../../kit/forms';
import { AppLink, Icon } from '../../../kit/layout';
import { confirm, promptText, toast } from '../../../kit/overlays';
import { WIZ_QUERY_TYPE_BY_ID, loc, wizTypesFor, type WizQueryTypeId } from '../../../mocks';
import { countExclusions, exclusionOf, queryWizRows, resolveScope, type WizRow } from '../../../mocks/ext-import-export';
import { WIZ_FILTER_CAPS, WIZ_LIMITS, WIZ_PRESETS, WIZ_PRESETS_KEY, type WizPreset } from '../../../mocks/wiz';
import { useWiz } from './ctx';
import { RowsTable } from './RowsTable';
import { Glyph } from './shared/icons';

const FETCH_MS = 700;

const SEV_TONE: Record<string, 'critical' | 'high' | 'medium' | 'low' | 'info'> = { CRITICAL: 'critical', HIGH: 'high', MEDIUM: 'medium', LOW: 'low' };

/** Presets as the legacy page stored them (`cspm_wizi_presets`); a browser without the key shows the demo seed. */
function readPresets(): WizPreset[] {
  try {
    const raw = window.localStorage.getItem(WIZ_PRESETS_KEY);
    if (raw === null) return [...WIZ_PRESETS];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((p): p is WizPreset => typeof p === 'object' && p !== null && typeof (p as WizPreset).name === 'string' && WIZ_QUERY_TYPE_BY_ID.has((p as WizPreset).queryType));
  } catch {
    return [];
  }
}

function writePresets(list: readonly WizPreset[]): void {
  try {
    window.localStorage.setItem(WIZ_PRESETS_KEY, JSON.stringify(list));
  } catch {
    /* quota / private mode: the list simply is not persisted */
  }
}

/**
 * Filtered query: one Wiz query for one type. The filter chips follow what Wiz accepts for the chosen type (CSPM filters by
 * "Result", software supply chain and network exposures have no severity or status filter), the subscription comes from the
 * shared bar, and presets use the legacy storage shape. The server returns the whole result set (the route ignores the page
 * size without a cursor), so there is no "load more": the limit is only kept for presets.
 */
export function QueryMode({ startEmpty = false }: { startEmpty?: boolean }) {
  const { t, tp, n, lang } = useI18n();
  const wiz = useWiz();
  const [search] = useSearchParams();
  const failHook = search.get('fetch') === 'error';
  const manualTypes = useMemo(() => wizTypesFor('manual'), []);
  const [typeId, setTypeId] = useState<WizQueryTypeId>('issues');
  const [severities, setSeverities] = useState<string[]>([...WIZ_FILTER_CAPS.issues.defaultSeverities]);
  const [statuses, setStatuses] = useState<string[]>([...WIZ_FILTER_CAPS.issues.defaultStatuses]);
  const [limit, setLimit] = useState<string>('10');
  const [presets, setPresets] = useState<WizPreset[]>(readPresets);
  const [presetIndex, setPresetIndex] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [fetched, setFetched] = useState<{ rows: WizRow[]; hidden: number; typeId: WizQueryTypeId } | null>(startEmpty ? { rows: [], hidden: 0, typeId: 'issues' } : null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const timer = useRef<number | undefined>(undefined);
  const attempts = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const caps = WIZ_FILTER_CAPS[typeId];
  const typeLabel = (id: WizQueryTypeId) => loc(WIZ_QUERY_TYPE_BY_ID.get(id)?.label ?? { he: id, en: id }, lang);

  const changeType = (id: WizQueryTypeId) => {
    const next = WIZ_FILTER_CAPS[id];
    setTypeId(id);
    setSeverities([...next.defaultSeverities]);
    setStatuses([...next.defaultStatuses]);
  };

  const runFetch = () => {
    setLoading(true);
    setFetched(null);
    setError(false);
    setPicked(new Set());
    window.clearTimeout(timer.current);
    attempts.current += 1;
    timer.current = window.setTimeout(() => {
      setLoading(false);
      // `?fetch=error`: the first attempt fails (a Wiz 502), the retry works.
      if (failHook && attempts.current === 1) {
        setError(true);
        return;
      }
      const raw = queryWizRows({ typeId, severities, statuses, scope: wiz.scope });
      // Legacy single-query mode hides what an active rule matches at DISPLAY time; the built-in filter acts at import (flagged in the table).
      const visible = raw.filter((r) => exclusionOf(r) !== 'rule').sort((a, b) => a.ruleId.localeCompare(b.ruleId) || a.title.localeCompare(b.title));
      setFetched({ rows: visible, hidden: raw.length - visible.length, typeId });
    }, FETCH_MS);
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
    const preset: WizPreset = { name: name.trim(), queryType: typeId, project: '', projectId: '', subscription: wiz.scope?.name ?? '', severity: severities, status: statuses, limit };
    const next = [...presets, preset];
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
    setLimit((WIZ_LIMITS as readonly string[]).includes(p.limit) ? p.limit : '10');
    // The subscription comes back as typed text: a picked project does not outlive the text it belonged to (legacy behaviour).
    wiz.setScope(p.subscription.trim() === '' ? null : { name: p.subscription, pick: null });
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

  const rows = fetched?.rows ?? [];
  const importable = rows.filter((r) => picked.has(r.id) && !wiz.imported.has(r.id) && !wiz.ignored.has(r.id) && exclusionOf(r) === null);
  const builtin = countExclusions(rows).builtin;
  const canFetch = wiz.connected;
  const sevLabel = (v: string): string =>
    v in SEV_TONE ? t(`severity.${v.toLowerCase()}` as MessageKey) : t(`scr.report-wiz-import.sev.${v}` as MessageKey);
  const hasNoFilter = caps.severities.length === 0 && caps.statusKind === 'none';

  return (
    <div className="flex flex-col gap-5">
      <Card headingLevel={2} title={t('scr.report-wiz-import.query.title')} subtitle={t('scr.report-wiz-import.query.subtitle')}>
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] items-start gap-x-6 gap-y-4">
          <Field label={t('scr.report-wiz-import.query.type')}>
            <Select value={typeId} onValueChange={(v) => changeType(v as WizQueryTypeId)} options={manualTypes.map((x) => ({ value: x.id, label: loc(x.label, lang), description: x.category }))} />
          </Field>
          <Field label={t('scr.report-wiz-import.query.limit')} hint={t('scr.report-wiz-import.query.limitHint')}>
            <Select value={limit} onValueChange={setLimit} options={WIZ_LIMITS.map((l) => ({ value: l, label: l }))} />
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
            <p className="text-sm text-muted">{t('scr.report-wiz-import.query.scope', { scope: wiz.scope?.name || t('scr.report-wiz-import.bulk.run.allSubs') })}</p>
            <Button variant="primary" loading={loading} disabled={!canFetch} iconStart={<Icon name="search" width={16} height={16} />} onClick={runFetch}>
              {t('scr.report-wiz-import.query.fetch')}
            </Button>
          </div>
        </div>
        {!wiz.canWrite && <p className="mt-2 text-xs text-muted">{t('scr.report-wiz-import.viewerNote')}</p>}
      </Card>

      <div aria-live="polite">
        {loading && (
          <Card headingLevel={2} title={t('scr.report-wiz-import.query.loading')}>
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
        {!loading && error && (
          <Card>
            <div data-testid="query-error">
              <EmptyState
                compact
                icon="alert-triangle"
                title={t('scr.report-wiz-import.query.errorTitle')}
                hint={t('scr.report-wiz-import.query.errorHint')}
                actions={<Button onClick={runFetch}>{t('scr.state.retry')}</Button>}
              />
            </div>
          </Card>
        )}
        {!loading && !error && fetched === null && (
          <Card>
            <EmptyState compact icon="search" title={t('scr.report-wiz-import.query.idleTitle')} hint={t('scr.report-wiz-import.query.idleHint')} />
          </Card>
        )}
        {!loading && fetched && resolveScope(wiz.scope).state === 'unresolved' && (
          <Banner tone="warning" className="mb-3" title={t('scr.report-wiz-import.scope.unresolvedTitle')}>
            {t('scr.report-wiz-import.scope.unresolved', { name: wiz.scope?.name ?? '' })}
          </Banner>
        )}
        {!loading && fetched && fetched.rows.length === 0 && (
          <Card>
            <EmptyState compact icon="search-empty" title={t('scr.report-wiz-import.query.emptyTitle')} hint={fetched.hidden > 0 ? t('scr.report-wiz-import.query.emptyHidden', { count: n(fetched.hidden) }) : t('scr.report-wiz-import.query.emptyHint')} />
          </Card>
        )}
        {!loading && fetched && fetched.rows.length > 0 && (
          <Card
            flush
            title={t('scr.report-wiz-import.query.resultsTitle', { type: typeLabel(fetched.typeId) })}
            subtitle={t('scr.report-wiz-import.query.resultsCount', { total: n(fetched.rows.length) })}
            actions={
              <Button variant="primary" disabled={!wiz.canWrite || !wiz.connected || importable.length === 0} onClick={() => wiz.importRows(importable, { source: 'query' })}>
                {importable.length === 0 ? t('scr.report-wiz-import.results.importNone') : tp('scr.report-wiz-import.results.importSelected', importable.length)}
              </Button>
            }
            footer={
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted" data-testid="query-exclusion-summary">
                <span>
                  {t('scr.report-wiz-import.query.hiddenByRules', { count: n(fetched.hidden) })} {t('scr.report-wiz-import.query.builtinFlagged', { count: n(builtin) })}
                </span>
                <AppLink to="/mock/governance/filter-rules" className="font-medium text-accent hover:underline">
                  {t('scr.report-wiz-import.bulk.results.rules')}
                </AppLink>
              </div>
            }
          >
            <div className="mt-3 border-t border-hairline">
              <RowsTable rows={rows} ariaLabel={t('scr.report-wiz-import.query.resultsTitle', { type: typeLabel(fetched.typeId) })} selected={picked} onSelectedChange={setPicked} />
            </div>
            {!WIZ_QUERY_TYPE_BY_ID.get(fetched.typeId)?.ignoreInWiz && <p className="border-t border-hairline px-5 py-2 text-xs text-muted">{t('scr.report-wiz-import.query.noIgnore')}</p>}
          </Card>
        )}
      </div>
    </div>
  );
}

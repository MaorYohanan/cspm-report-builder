import { useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../../../i18n';
import { Card, EmptyState, Skeleton } from '../../../kit/data';
import { Button, ChipGroup, Field, Select } from '../../../kit/forms';
import { Icon } from '../../../kit/layout';
import { confirm, promptText, toast } from '../../../kit/overlays';
import { SEVERITIES, WIZ_PRESETS, WIZ_QUERY_TYPE_BY_ID, loc, wizTypesFor, type Severity, type WizQueryTypeId } from '../../../mocks';
import { WIZ_STATUSES, queryWizRows, type WizRow, type WizStatus } from '../../../mocks/ext-import-export';
import { useWiz } from './ctx';
import { RowsTable } from './RowsTable';
import { Glyph } from './shared/icons';
import { nextLocalId } from './shared/format';

const FETCH_MS = 700;
const LIMITS = ['10', '25', '50', '100'] as const;

interface Preset {
  id: string;
  name: string;
  typeId: WizQueryTypeId;
  severities: Severity[];
  statuses: WizStatus[];
  subscription: string;
}

/** Filtered query: registry-driven type, severity and status multi-selects, limit, load-more and saved presets. */
export function QueryMode({ startEmpty = false }: { startEmpty?: boolean }) {
  const { t, tp, n, lang } = useI18n();
  const wiz = useWiz();
  const manualTypes = useMemo(() => wizTypesFor('manual'), []);
  const [typeId, setTypeId] = useState<WizQueryTypeId>('issues');
  const [severities, setSeverities] = useState<string[]>(['critical', 'high']);
  const [statuses, setStatuses] = useState<string[]>(['OPEN', 'IN_PROGRESS']);
  const [limit, setLimit] = useState<string>('10');
  const [presets, setPresets] = useState<Preset[]>(() =>
    WIZ_PRESETS.map((p) => ({ id: p.id, name: p.name, typeId: p.types[0] ?? 'issues', severities: p.severities as Severity[], statuses: ['OPEN', 'IN_PROGRESS'], subscription: p.subscription })),
  );
  const [presetId, setPresetId] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [fetched, setFetched] = useState<{ rows: WizRow[]; typeId: WizQueryTypeId } | null>(startEmpty ? { rows: [], typeId: 'issues' } : null);
  const [shown, setShown] = useState(0);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const pageSize = Number(limit);
  const typeLabel = (id: WizQueryTypeId) => loc(WIZ_QUERY_TYPE_BY_ID.get(id)?.label ?? { he: id, en: id }, lang);

  const runFetch = () => {
    setLoading(true);
    setFetched(null);
    setPicked(new Set());
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      const rows = queryWizRows({ typeId, severities: severities as Severity[], statuses: statuses as WizStatus[], subscription: wiz.scope?.name ?? null });
      setFetched({ rows, typeId });
      setShown(Math.min(pageSize, rows.length));
      setLoading(false);
    }, FETCH_MS);
  };

  const loadMore = () => {
    if (!fetched) return;
    setShown((s) => Math.min(fetched.rows.length, s + pageSize));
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
    const preset: Preset = { id: nextLocalId('preset'), name: name.trim(), typeId, severities: severities as Severity[], statuses: statuses as WizStatus[], subscription: wiz.scope?.name ?? '' };
    setPresets((p) => [...p, preset]);
    setPresetId(preset.id);
    toast.success(t('scr.report-wiz-import.query.preset.saved', { name: preset.name }));
  };

  const loadPreset = (id: string) => {
    setPresetId(id);
    const p = presets.find((x) => x.id === id);
    if (!p) return;
    setTypeId(p.typeId);
    setSeverities(p.severities);
    setStatuses(p.statuses);
    toast.info(t('scr.report-wiz-import.query.preset.loaded', { name: p.name }));
  };

  const deletePreset = async () => {
    const p = presets.find((x) => x.id === presetId);
    if (!p) return;
    const ok = await confirm({ danger: true, title: t('scr.report-wiz-import.query.preset.deleteTitle', { name: p.name }), message: t('scr.report-wiz-import.query.preset.deleteBody'), confirmLabel: t('common.delete') });
    if (!ok) return;
    setPresets((all) => all.filter((x) => x.id !== p.id));
    setPresetId('');
    toast.success(t('scr.report-wiz-import.query.preset.deleted', { name: p.name }));
  };

  const rows = fetched ? fetched.rows.slice(0, shown) : [];
  const importable = rows.filter((r) => picked.has(r.id) && !wiz.imported.has(r.id) && !wiz.ignored.has(r.id));
  const canFetch = wiz.connected && severities.length > 0 && statuses.length > 0;

  return (
    <div className="flex flex-col gap-5">
      <Card headingLevel={2} title={t('scr.report-wiz-import.query.title')} subtitle={t('scr.report-wiz-import.query.subtitle')}>
        <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] items-start gap-x-6 gap-y-4">
          <Field label={t('scr.report-wiz-import.query.type')}>
            <Select
              value={typeId}
              onValueChange={(v) => setTypeId(v as WizQueryTypeId)}
              options={manualTypes.map((x) => ({ value: x.id, label: loc(x.label, lang), description: x.category }))}
            />
          </Field>
          <Field label={t('scr.report-wiz-import.query.limit')}>
            <Select value={limit} onValueChange={setLimit} options={LIMITS.map((l) => ({ value: l, label: l }))} />
          </Field>
          <Field label={t('scr.report-wiz-import.query.severity')}>
            <ChipGroup
              aria-label={t('scr.report-wiz-import.query.severity')}
              value={severities}
              onValueChange={setSeverities}
              options={SEVERITIES.map((s) => ({ value: s, label: t(`severity.${s}`), tone: s }))}
            />
          </Field>
          <Field label={t('scr.report-wiz-import.query.status')}>
            <ChipGroup
              aria-label={t('scr.report-wiz-import.query.status')}
              value={statuses}
              onValueChange={setStatuses}
              options={WIZ_STATUSES.map((s) => ({ value: s, label: t(`scr.report-wiz-import.status.${s}`), tone: 'neutral' as const }))}
            />
          </Field>
        </div>

        <div className="mt-5 flex flex-wrap items-end justify-between gap-4 border-t border-hairline pt-4">
          <div className="flex flex-wrap items-end gap-2">
            <Field label={t('scr.report-wiz-import.query.preset.label')} className="w-60">
              <Select
                value={presetId || undefined}
                onValueChange={loadPreset}
                placeholder={t('scr.report-wiz-import.query.preset.choose')}
                options={presets.map((p) => ({ value: p.id, label: p.name, description: `${typeLabel(p.typeId)} · ${p.subscription}` }))}
              />
            </Field>
            <Button variant="secondary" disabled={!wiz.canWrite} iconStart={<Glyph name="save" size={15} />} onClick={() => void savePreset()}>
              {t('scr.report-wiz-import.query.preset.saveCurrent')}
            </Button>
            <Button variant="ghost" disabled={!wiz.canWrite || presetId === ''} iconStart={<Icon name="x" width={15} height={15} />} onClick={() => void deletePreset()}>
              {t('scr.report-wiz-import.query.preset.delete')}
            </Button>
          </div>
          <div className="flex items-center gap-3">
            <p className="text-sm text-muted">{t('scr.report-wiz-import.query.scope', { scope: wiz.scope?.name ?? t('scr.report-wiz-import.bulk.run.allSubs') })}</p>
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
        {!loading && fetched === null && (
          <Card>
            <EmptyState compact icon="search" title={t('scr.report-wiz-import.query.idleTitle')} hint={t('scr.report-wiz-import.query.idleHint')} />
          </Card>
        )}
        {!loading && fetched && fetched.rows.length === 0 && (
          <Card>
            <EmptyState compact icon="search-empty" title={t('scr.report-wiz-import.query.emptyTitle')} hint={t('scr.report-wiz-import.query.emptyHint')} />
          </Card>
        )}
        {!loading && fetched && fetched.rows.length > 0 && (
          <Card
            flush
            title={t('scr.report-wiz-import.query.resultsTitle', { type: typeLabel(fetched.typeId) })}
            subtitle={t('scr.report-wiz-import.query.resultsCount', { shown: n(rows.length), total: n(fetched.rows.length) })}
            actions={
              <Button variant="primary" disabled={!wiz.canWrite || !wiz.connected || importable.length === 0} onClick={() => wiz.importRows(importable)}>
                {importable.length === 0 ? t('scr.report-wiz-import.results.importNone') : tp('scr.report-wiz-import.results.importSelected', importable.length)}
              </Button>
            }
            footer={
              shown < fetched.rows.length ? (
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm text-muted">{t('scr.report-wiz-import.query.remaining', { count: n(fetched.rows.length - shown) })}</span>
                  <Button onClick={loadMore}>{t('scr.report-wiz-import.query.loadMore', { count: n(Math.min(pageSize, fetched.rows.length - shown)) })}</Button>
                </div>
              ) : (
                <span className="text-sm text-muted">{t('scr.report-wiz-import.query.end')}</span>
              )
            }
          >
            <div className="mt-3 border-t border-hairline">
              <RowsTable rows={rows} ariaLabel={t('scr.report-wiz-import.query.resultsTitle', { type: typeLabel(fetched.typeId) })} selected={picked} onSelectedChange={setPicked} />
            </div>
            {fetched && !WIZ_QUERY_TYPE_BY_ID.get(fetched.typeId)?.ignoreInWiz && <p className="border-t border-hairline px-5 py-2 text-xs text-muted">{t('scr.report-wiz-import.query.noIgnore')}</p>}
          </Card>
        )}
      </div>
    </div>
  );
}

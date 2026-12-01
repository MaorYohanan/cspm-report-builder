import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { useI18n } from '../../../i18n';
import { Banner, EnvChip, ProgressBar } from '../../../kit/data';
import { Button, Checkbox } from '../../../kit/forms';
import { AppLink, Icon } from '../../../kit/layout';
import { Dialog, toast } from '../../../kit/overlays';
import { cx } from '../../../kit/shared/cx';
import { WIZ_QUERY_TYPES, WIZ_QUERY_TYPE_BY_ID, WIZ_SUBSCRIPTIONS, loc, wizTypesFor, type PipelineRow, type WizQueryTypeId } from '../../../mocks';
import { scanScriptFor, type ScanScript, type ScanStep } from '../../../mocks/ext-import-export';
import { Glyph } from '../../report/_parts-import/shared/icons';
import { useTicker } from '../../report/_parts-import/shared/useTicker';

type Phase = 'setup' | 'running' | 'result';
export type ScanOutcome = 'done' | 'partial' | 'failed';

interface NewScanModalProps {
  row: PipelineRow;
  onClose: () => void;
  /** Called once per finished run (clean, partial or failed) so the table can update. */
  onFinished: (productId: string, outcome: ScanOutcome) => void;
}

const TICK_MS = 380;
const STEP_PERCENT = 34;

const outcomeOf = (steps: readonly ScanStep[]): ScanOutcome => {
  const failed = steps.filter((s) => s.status === 'failed').length;
  return failed === 0 ? 'done' : failed === steps.length ? 'failed' : 'partial';
};

/**
 * New-scan modal (legacy pipeline scan, plus G2/G3/G6): choose subscriptions and query types, watch per-type progress,
 * then read an honest result: a run with failed query types is PARTIAL (never "done"), and the draft can be opened.
 * Mount it with `key={productId}` so every product starts from a clean setup.
 */
export function NewScanModal({ row, onClose, onFinished }: NewScanModalProps) {
  const { t, n, lang } = useI18n();
  const navigate = useNavigate();
  const pipelineTypes = useMemo(() => wizTypesFor('pipeline'), []);
  const productSubs = useMemo(() => new Set(WIZ_SUBSCRIPTIONS.filter((s) => s.productId === row.productId).map((s) => s.id)), [row.productId]);
  const [phase, setPhase] = useState<Phase>('setup');
  const [subs, setSubs] = useState<ReadonlySet<string>>(productSubs);
  const [types, setTypes] = useState<ReadonlySet<WizQueryTypeId>>(() => new Set(pipelineTypes.map((x) => x.id)));
  const [customizing, setCustomizing] = useState(false);
  const [script, setScript] = useState<ScanScript | null>(null);
  /** Steps already finished and kept (a retry re-runs only the failed ones). */
  const [kept, setKept] = useState<ScanStep[]>([]);
  const [queue, setQueue] = useState<ScanStep[]>([]);
  const [cursor, setCursor] = useState(0);
  const [percent, setPercent] = useState(0);
  const [steps, setSteps] = useState<ScanStep[]>([]);

  const order = (list: readonly ScanStep[]): ScanStep[] => [...list].sort((a, b) => WIZ_QUERY_TYPES.findIndex((x) => x.id === a.type) - WIZ_QUERY_TYPES.findIndex((x) => x.id === b.type));
  const label = (type: WizQueryTypeId): string => loc(WIZ_QUERY_TYPE_BY_ID.get(type)?.label ?? { he: type, en: type }, lang);

  const start = () => {
    const chosen = pipelineTypes.filter((x) => types.has(x.id)).map((x) => x.id);
    const s = scanScriptFor(row.productId, chosen);
    setScript(s);
    setKept([]);
    setQueue(s.steps);
    setCursor(0);
    setPercent(0);
    setPhase('running');
  };

  const finish = (all: ScanStep[]) => {
    const sorted = order(all);
    setSteps(sorted);
    setPhase('result');
    const outcome = outcomeOf(sorted);
    onFinished(row.productId, outcome);
    if (outcome === 'done') toast.success(t('scr.overview.scan.toast.done', { product: row.name }));
    else if (outcome === 'partial') toast.warning(t('scr.overview.scan.toast.partial', { product: row.name }));
    else toast.error(t('scr.overview.scan.toast.failed', { product: row.name }));
  };

  useTicker(phase === 'running', TICK_MS, () => {
    const next = percent + STEP_PERCENT;
    if (next < 100) {
      setPercent(next);
      return;
    }
    if (cursor + 1 < queue.length) {
      setCursor(cursor + 1);
      setPercent(0);
      return;
    }
    finish([...kept, ...queue]);
  });

  const retryFailed = () => {
    const failed = steps.filter((s) => s.status === 'failed');
    const rerun: ScanStep[] = failed.map((s, i) => ({ type: s.type, status: 'ok', count: 4 + i * 3 }));
    setKept(steps.filter((s) => s.status === 'ok'));
    setQueue(rerun);
    setCursor(0);
    setPercent(0);
    setPhase('running');
  };

  const cancelRun = () => {
    setPhase('setup');
    toast.info(t('scr.overview.scan.cancelled'));
  };

  const openDraft = () => {
    onClose();
    void navigate('/mock/report/findings');
  };

  const toggleSub = (id: string, on: boolean) => setSubs((prev) => (on ? new Set([...prev, id]) : new Set([...prev].filter((x) => x !== id))));
  const toggleType = (id: WizQueryTypeId, on: boolean) => setTypes((prev) => (on ? new Set([...prev, id]) : new Set([...prev].filter((x) => x !== id))));

  const outcome = phase === 'result' ? outcomeOf(steps) : null;
  const fetched = steps.reduce((sum, s) => sum + s.count, 0);
  const ratio = script && script.fetched > 0 ? { im: script.imported / script.fetched, ex: script.excludedByRules / script.fetched } : { im: 0, ex: 0 };
  const imported = outcome === 'failed' ? 0 : Math.round(fetched * ratio.im);
  const excluded = outcome === 'failed' ? 0 : Math.round(fetched * ratio.ex);
  const failedSteps = steps.filter((s) => s.status === 'failed');
  const overall = phase === 'running' ? Math.round(((cursor + percent / 100) / Math.max(1, queue.length)) * 100) : 100;
  const subList = [...WIZ_SUBSCRIPTIONS].sort((a, b) => Number(productSubs.has(b.id)) - Number(productSubs.has(a.id)) || a.name.localeCompare(b.name));
  const noSelection = subs.size === 0 || types.size === 0;
  const current = queue[cursor];

  const title =
    phase === 'setup' ? t('scr.overview.scan.title', { product: row.name }) : phase === 'running' ? t('scr.overview.scan.runningTitle', { product: row.name }) : t('scr.overview.scan.resultTitle', { product: row.name });

  const footer =
    phase === 'setup' ? (
      <>
        <Button variant="primary" iconStart={<Glyph name="play" size={14} />} disabled={noSelection} onClick={start}>
          {t('scr.overview.scan.start')}
        </Button>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        {noSelection && <span className="text-sm text-danger">{t('scr.overview.scan.needSelection')}</span>}
      </>
    ) : phase === 'running' ? (
      <Button onClick={cancelRun}>{t('scr.overview.scan.cancel')}</Button>
    ) : (
      <>
        {outcome !== 'failed' && (
          <Button variant="primary" iconEnd={<Icon name="chevron" directional width={16} height={16} />} onClick={openDraft}>
            {t('scr.overview.scan.openDraft', { version: script?.draftVersion ?? '' })}
          </Button>
        )}
        {failedSteps.length > 0 && (
          <Button variant={outcome === 'failed' ? 'primary' : 'secondary'} iconStart={<Glyph name="refresh" size={15} />} onClick={retryFailed}>
            {outcome === 'failed' ? t('scr.overview.scan.retry') : t('scr.overview.scan.retryFailed', { count: n(failedSteps.length) })}
          </Button>
        )}
        <Button onClick={onClose}>{t('common.close')}</Button>
      </>
    );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()} title={title} size="lg" dismissible={phase !== 'running'} footer={footer}>
      {phase === 'setup' && (
        <div className="flex flex-col gap-5 pb-2">
          <p className="text-md text-muted">{t('scr.overview.scan.intro')}</p>
          <fieldset className="min-w-0">
            <legend className="mb-1.5 flex w-full items-center justify-between text-sm font-semibold text-heading">
              {t('scr.overview.scan.subs')}
              <span className="flex gap-3 text-xs font-medium">
                <button type="button" className="text-accent hover:underline" onClick={() => setSubs(new Set(WIZ_SUBSCRIPTIONS.map((s) => s.id)))}>
                  {t('scr.overview.scan.selectAll')}
                </button>
                <button type="button" className="text-accent hover:underline" onClick={() => setSubs(new Set())}>
                  {t('scr.overview.scan.selectNone')}
                </button>
              </span>
            </legend>
            <ul className="grid max-h-44 grid-cols-2 gap-x-4 gap-y-1 overflow-y-auto rounded-md border border-hairline bg-input p-3">
              {subList.map((s) => (
                <li key={s.id} className="flex min-w-0 items-center gap-2">
                  <Checkbox
                    checked={subs.has(s.id)}
                    onCheckedChange={(on) => toggleSub(s.id, on)}
                    label={
                      <bdi dir="ltr" className="font-mono text-sm">
                        {s.name}
                      </bdi>
                    }
                  />
                  <EnvChip env={s.env} />
                  {productSubs.has(s.id) && <span className="text-xs text-muted">{t('scr.overview.scan.ofProduct')}</span>}
                </li>
              ))}
            </ul>
            <p className="mt-1 text-xs text-muted">{t('scr.overview.scan.subsCount', { count: n(subs.size), total: n(WIZ_SUBSCRIPTIONS.length) })}</p>
          </fieldset>

          <fieldset className="min-w-0">
            <legend className="mb-1.5 flex w-full items-center justify-between text-sm font-semibold text-heading">
              {t('scr.overview.scan.types')}
              <button type="button" aria-expanded={customizing} className="text-xs font-medium text-accent hover:underline" onClick={() => setCustomizing((c) => !c)}>
                {customizing ? t('scr.overview.scan.typesHide') : t('scr.overview.scan.typesEdit')}
              </button>
            </legend>
            {customizing ? (
              <ul className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-md border border-hairline bg-input p-3">
                {pipelineTypes.map((x) => (
                  <li key={x.id}>
                    <Checkbox checked={types.has(x.id)} onCheckedChange={(on) => toggleType(x.id, on)} label={loc(x.label, lang)} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="rounded-md border border-hairline bg-sunken px-3 py-2 text-sm text-muted">{t('scr.overview.scan.typesSummary', { count: n(types.size), total: n(pipelineTypes.length) })}</p>
            )}
          </fieldset>
        </div>
      )}

      {phase === 'running' && (
        <div className="flex flex-col gap-4 pb-2" data-testid="scan-running">
          <div role="status" aria-live="polite" className="text-md text-heading">
            {t('scr.overview.scan.progress', { done: n(Math.min(cursor, queue.length)), total: n(queue.length), type: current ? label(current.type) : '' })}
          </div>
          <ProgressBar value={overall} label={t('scr.overview.scan.overall')} showValue />
          <ul className="flex flex-col divide-y divide-hairline rounded-md border border-hairline">
            {queue.map((s, i) => {
              const state = i < cursor ? 'done' : i === cursor ? 'running' : 'queued';
              const bad = state === 'done' && s.status === 'failed';
              return (
                <li key={s.type} className="grid grid-cols-[minmax(0,1fr)_7rem_6rem] items-center gap-3 px-3 py-2 text-md">
                  <span className={cx('truncate', state === 'queued' && 'text-muted')}>{label(s.type)}</span>
                  <ProgressBar value={state === 'done' ? 100 : state === 'running' ? percent : 0} label={label(s.type)} tone={bad ? 'danger' : 'accent'} />
                  <span className={cx('text-end text-sm tabular-nums', bad ? 'font-semibold text-danger' : 'text-muted')}>
                    {state === 'queued' ? t('scr.overview.scan.queued') : state === 'running' ? t('scr.overview.scan.fetching') : bad ? t('scr.overview.scan.failedShort') : t('scr.overview.scan.found', { count: n(s.count) })}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {phase === 'result' && outcome && (
        <div className="flex flex-col gap-4 pb-2" data-testid="scan-result" data-outcome={outcome}>
          {outcome === 'done' && (
            <Banner tone="success" title={t('scr.overview.scan.done.title')}>
              {t('scr.overview.scan.done.body', { version: script?.draftVersion ?? '' })}
            </Banner>
          )}
          {outcome === 'partial' && (
            <Banner tone="warning" title={t('scr.overview.scan.partial.title')}>
              {t('scr.overview.scan.partial.body', { failed: n(failedSteps.length), total: n(steps.length) })}
            </Banner>
          )}
          {outcome === 'failed' && (
            <Banner tone="danger" title={t('scr.overview.scan.failed.title')}>
              {t('scr.overview.scan.failed.body')}
            </Banner>
          )}
          {script?.rulesLoadFailed && <Banner tone="warning">{t('scr.overview.scan.rulesLoadFailed')}</Banner>}

          <dl className="grid grid-cols-3 gap-3">
            <div className="rounded-md border border-hairline bg-sunken px-4 py-3">
              <dt className="text-xs font-semibold text-muted">{t('scr.overview.scan.stat.found')}</dt>
              <dd className="text-2xl font-bold text-heading tabular-nums">{n(fetched)}</dd>
            </div>
            <div className="rounded-md border border-hairline bg-sunken px-4 py-3">
              <dt className="text-xs font-semibold text-muted">{t('scr.overview.scan.stat.excluded')}</dt>
              <dd className="flex items-baseline gap-2 text-2xl font-bold text-heading tabular-nums">
                {n(excluded)}
                <AppLink to="/mock/governance/filter-rules" onClick={onClose} className="text-xs font-medium text-accent hover:underline">
                  {t('scr.overview.scan.stat.rules')}
                </AppLink>
              </dd>
            </div>
            <div className="rounded-md border border-hairline bg-sunken px-4 py-3">
              <dt className="text-xs font-semibold text-muted">{t('scr.overview.scan.stat.imported')}</dt>
              <dd className="text-2xl font-bold text-heading tabular-nums">{n(imported)}</dd>
            </div>
          </dl>

          {(script?.skippedRules.length ?? 0) > 0 && (
            <section aria-labelledby="scan-skipped-h">
              <h3 id="scan-skipped-h" className="mb-1 text-sm font-semibold text-heading">
                {t('scr.overview.scan.skippedRules', { count: n(script?.skippedRules.length ?? 0) })}
              </h3>
              <ul className="flex flex-col gap-1 text-sm">
                {script?.skippedRules.map((r) => (
                  <li key={r.ruleId} className="flex gap-2">
                    <span className="mono-pill">
                      <bdi dir="ltr">{r.ruleId}</bdi>
                    </span>
                    <span className="text-muted" dir="auto">
                      {r.reason}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section aria-labelledby="scan-types-h">
            <h3 id="scan-types-h" className="mb-1.5 text-sm font-semibold text-heading">
              {t('scr.overview.scan.perType')}
            </h3>
            <ul className="divide-y divide-hairline rounded-md border border-hairline">
              {steps.map((s) => (
                <li key={s.type} className="flex items-start gap-3 px-3 py-2 text-md">
                  <Icon name={s.status === 'ok' ? 'check-circle' : 'x-circle'} width={18} height={18} className={cx('mt-0.5', s.status === 'ok' ? 'text-success' : 'text-danger')} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{label(s.type)}</span>
                    {s.error && (
                      <span className="block text-sm text-danger" dir="auto">
                        {s.error}
                      </span>
                    )}
                  </span>
                  <span className={cx('text-sm tabular-nums', s.status === 'ok' ? 'text-muted' : 'font-semibold text-danger')}>
                    {s.status === 'ok' ? t('scr.overview.scan.found', { count: n(s.count) }) : t('scr.overview.scan.failedShort')}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </Dialog>
  );
}

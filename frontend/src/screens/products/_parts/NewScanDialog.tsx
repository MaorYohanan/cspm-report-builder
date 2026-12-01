import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../../i18n';
import { Badge, ProgressBar } from '../../../kit/data';
import { Button, Checkbox } from '../../../kit/forms';
import { Icon } from '../../../kit/layout';
import { Dialog } from '../../../kit/overlays';
import { NOW, WIZ_QUERY_TYPE_BY_ID, WIZ_SUBSCRIPTIONS, loc, type Product, type ScanQueryResult, type ScanResult, type WizQueryTypeId } from '../../../mocks';
import { ALL_PIPELINE_TYPES, nextVersionLabel, scanPlan, type ScanStep } from '../../../mocks/ext-products';
import { isolate } from './helpers';
import { ScanResultView } from './ScanResultView';
import { useProductsStore } from './store';

/** Simulated clock: every tick advances the scan by this many ms (a counter, not wall-clock, so tests are deterministic). */
export const SCAN_TICK_MS = 100;

type Phase = 'configure' | 'running' | 'result';

function buildResult(product: Product, steps: ScanStep[], extra: { excludedByRules: number; skippedRules: number; rulesLoadFailed: boolean }, seq: number, draftVersion: string | null, durationMs: number): ScanResult {
  const queryTypes: ScanQueryResult[] = steps.map((s) => ({ type: s.type, status: s.outcome, count: s.count, ...(s.error ? { error: s.error } : {}) }));
  const failed = queryTypes.filter((q) => q.status === 'failed').length;
  const okCount = queryTypes.filter((q) => q.status === 'ok').length;
  const fetched = queryTypes.reduce((n, q) => n + q.count, 0);
  const status: ScanResult['status'] = okCount === 0 && failed > 0 ? 'failed' : failed > 0 ? 'partial' : 'done';
  return {
    id: `scan-${NOW.slice(0, 10)}-${product.id}-${seq}`,
    productId: product.id,
    startedAt: NOW,
    finishedAt: new Date(Date.parse(NOW) + durationMs).toISOString(),
    status,
    fetched,
    imported: Math.max(0, Math.round((fetched - extra.excludedByRules) * 0.5)),
    excludedByRules: extra.excludedByRules,
    skippedRules: Array.from({ length: extra.skippedRules }, (_, i) => ({ ruleId: `rule-${String(7 + i * 4).padStart(3, '0')}`, reason: i === 0 ? 'ביטוי רגולרי לא תקין: חסר סוגר' : 'הכלל מוגדר עבור שדה path שאינו נתמך בסוג השאילתה' })),
    rulesLoadFailed: extra.rulesLoadFailed,
    queryTypes,
    draftVersion: status === 'failed' ? null : draftVersion,
    triggeredBy: 'דנה כהן',
  };
}

interface Props {
  product: Product;
  open: boolean;
  onClose: () => void;
  onOpenDraft: (version: string) => void;
}

/**
 * New-scan modal: configure (subscriptions, optional query types), run (live per-type progress with timers),
 * result (summary incl. excluded-by-rules, skipped rules, failed types as an explicit PARTIAL state, "open the draft").
 */
export function NewScanDialog({ product, open, onClose, onOpenDraft }: Props) {
  return open ? <ScanFlow key={product.id} product={product} onClose={onClose} onOpenDraft={onOpenDraft} /> : null;
}

function ScanFlow({ product, onClose, onOpenDraft }: Omit<Props, 'open'>) {
  const { t, n, lang } = useI18n();
  const versions = useProductsStore((s) => s.versions);
  const scans = useProductsStore((s) => s.scans);
  const addScan = useProductsStore((s) => s.addScan);
  const addVersion = useProductsStore((s) => s.addVersion);

  const [phase, setPhase] = useState<Phase>('configure');
  const [subs, setSubs] = useState<string[]>(product.subscriptionIds);
  const [types, setTypes] = useState<WizQueryTypeId[]>([...ALL_PIPELINE_TYPES]);
  const [showTypes, setShowTypes] = useState(false);
  const [plan, setPlan] = useState<ReturnType<typeof scanPlan> | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState<ScanResult | null>(null);
  const timer = useRef<number | null>(null);

  const stop = () => {
    if (timer.current !== null) window.clearInterval(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);

  const subName = (id: string) => WIZ_SUBSCRIPTIONS.find((s) => s.id === id)?.name ?? id;

  const start = () => {
    const p = scanPlan(product.id, ALL_PIPELINE_TYPES.filter((x) => types.includes(x)));
    const total = Math.max(...p.steps.map((s) => s.durationMs));
    setPlan(p);
    setElapsed(0);
    setPhase('running');
    let at = 0;
    timer.current = window.setInterval(() => {
      at += SCAN_TICK_MS;
      setElapsed(at);
      if (at < total) return;
      stop();
      const label = nextVersionLabel(versions.filter((v) => v.productId === product.id).map((v) => v.version), 'minor');
      const scan = buildResult(product, p.steps, p, scans.length + 1, label, total);
      if (scan.status !== 'failed') addVersion(product.id, label, t('scr.product-scans.draftNote'));
      addScan(scan, subs);
      setResult(scan);
      setPhase('result');
    }, SCAN_TICK_MS);
  };

  const cancel = () => {
    stop();
    setPhase('configure');
    setElapsed(0);
  };

  const toggle = <T extends string>(list: T[], v: T, on: boolean): T[] => (on ? [...list, v] : list.filter((x) => x !== v));
  const total = plan ? Math.max(...plan.steps.map((s) => s.durationMs)) : 1;

  const footer =
    phase === 'configure' ? (
      <>
        <Button variant="primary" onClick={start} disabled={subs.length === 0 || types.length === 0}>
          {t('scr.product-scans.modal.start')}
        </Button>
        <Button variant="ghost" onClick={onClose}>
          {t('common.cancel')}
        </Button>
      </>
    ) : phase === 'running' ? (
      <Button variant="secondary" onClick={cancel}>
        {t('scr.product-scans.modal.cancelRun')}
      </Button>
    ) : (
      <>
        {result?.draftVersion && (
          <Button variant="primary" onClick={() => onOpenDraft(result.draftVersion ?? '')}>
            {t('scr.product-scans.modal.openDraft', { version: result.draftVersion })}
          </Button>
        )}
        <Button variant={result?.draftVersion ? 'ghost' : 'primary'} onClick={onClose}>
          {t('scr.product-scans.modal.close')}
        </Button>
      </>
    );

  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (!o) {
          stop();
          onClose();
        }
      }}
      dismissible={phase !== 'running'}
      size="lg"
      title={phase === 'result' ? t('scr.product-scans.modal.resultTitle') : t('scr.product-scans.modal.title', { name: isolate(product.name) })}
      description={phase === 'configure' ? t('scr.product-scans.modal.desc') : phase === 'running' ? t('scr.product-scans.modal.runningDesc') : undefined}
      footer={footer}
    >
      {phase === 'configure' && (
        <div className="flex flex-col gap-5">
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-semibold text-heading">{t('scr.product-scans.modal.subs')}</legend>
            {product.subscriptionIds.length === 0 ? (
              <p className="text-sm text-danger">{t('scr.product-scans.modal.noSubs')}</p>
            ) : (
              product.subscriptionIds.map((id) => (
                <Checkbox key={id} label={<bdi dir="ltr" className="font-mono text-sm">{subName(id)}</bdi>} checked={subs.includes(id)} onCheckedChange={(on) => setSubs((l) => toggle(l, id, on))} />
              ))
            )}
          </fieldset>
          <div className="flex flex-col gap-2">
            <button type="button" aria-expanded={showTypes} onClick={() => setShowTypes((v) => !v)} className="kit-focus flex w-fit items-center gap-1.5 rounded-sm text-sm font-medium text-accent hover:text-accent-hover">
              <Icon name="chevron-down" width={16} height={16} className={showTypes ? 'rotate-180' : undefined} />
              {t('scr.product-scans.modal.types', { selected: n(types.length), total: n(ALL_PIPELINE_TYPES.length) })}
            </button>
            {showTypes && (
              <fieldset className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-md bg-sunken p-3">
                <legend className="sr-only">{t('scr.product-scans.modal.typesLegend')}</legend>
                {ALL_PIPELINE_TYPES.map((id) => (
                  <Checkbox key={id} label={loc(WIZ_QUERY_TYPE_BY_ID.get(id)?.label ?? { he: id, en: id }, lang)} checked={types.includes(id)} onCheckedChange={(on) => setTypes((l) => toggle(l, id, on))} />
                ))}
              </fieldset>
            )}
          </div>
        </div>
      )}

      {phase === 'running' && plan && (
        <div className="flex flex-col gap-4" data-testid="scan-running">
          <ProgressBar value={Math.min(elapsed, total)} max={total} label={t('scr.product-scans.modal.overall')} showValue />
          <ul className="flex flex-col gap-2" aria-label={t('scr.product-scans.modal.progressLabel')}>
            {plan.steps.map((s) => {
              const done = elapsed >= s.durationMs;
              const finished = s.outcome === 'failed' ? 'danger' : s.outcome === 'skipped' ? 'neutral' : 'success';
              return (
                <li key={s.type} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto] items-center gap-3 text-sm" data-testid={`run-${s.type}`}>
                  <span className="truncate text-ink">{loc(WIZ_QUERY_TYPE_BY_ID.get(s.type)?.label ?? { he: s.type, en: s.type }, lang)}</span>
                  <ProgressBar value={Math.min(elapsed, s.durationMs)} max={s.durationMs} label={loc(WIZ_QUERY_TYPE_BY_ID.get(s.type)?.label ?? { he: s.type, en: s.type }, lang)} tone={done ? (finished === 'danger' ? 'danger' : 'success') : 'accent'} />
                  <span className="flex w-24 justify-end">
                    {done ? (
                      <Badge tone={finished} icon={s.outcome === 'failed' ? 'x-circle' : s.outcome === 'skipped' ? 'minus' : 'check-circle'}>
                        {t(`scr.product-scans.type.${s.outcome}`)}
                      </Badge>
                    ) : (
                      <span className="tabular-nums text-muted">{t('scr.product-scans.modal.seconds', { s: n(Math.min(elapsed, s.durationMs) / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })}</span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {phase === 'result' && result && <ScanResultView scan={result} />}
    </Dialog>
  );
}

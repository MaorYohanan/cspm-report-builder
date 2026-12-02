import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useDataMode } from '../../../api/dataMode';
import { useI18n, type MessageKey } from '../../../i18n';
import { Badge, Banner, ProgressBar } from '../../../kit/data';
import { Button, Checkbox } from '../../../kit/forms';
import { Dialog, toast } from '../../../kit/overlays';
import { draftExists, planScanDraft } from '../../../lib/versioning';
import { WIZ_QUERY_TYPE_BY_ID, WIZ_SUBSCRIPTIONS, loc, type Product, type ScanResult } from '../../../mocks';
import { ALL_PIPELINE_TYPES, scanPlan } from '../../../mocks/ext-products';
import { isolate } from './helpers';
import { LiveScanFlow } from './LiveScanDialog';
import { forcedScanError, planDuration, type ScanPlan, type ScanStartError } from './scanModel';
import { ScanResultView } from './ScanResultView';
import { useProductsStore, versionsFor } from './store';

/** Simulated clock: every tick advances the scan by this many ms (a counter, not wall-clock, so tests are deterministic). */
export const SCAN_TICK_MS = 100;

type Phase = 'configure' | 'running' | 'result';

const ERROR_KEY: Record<ScanStartError, { title: MessageKey; body: MessageKey }> = {
  draft_exists: { title: 'scr.product-scans.err.draftExists.title', body: 'scr.product-scans.err.draftExists.body' },
  notConfigured: { title: 'scr.product-scans.err.notConfigured.title', body: 'scr.product-scans.err.notConfigured.body' },
  network: { title: 'scr.product-scans.err.network.title', body: 'scr.product-scans.err.network.body' },
  generic: { title: 'scr.product-scans.err.generic.title', body: 'scr.product-scans.err.generic.body' },
  noSubscriptions: { title: 'scr.product-scans.err.noSubs.title', body: 'scr.product-scans.err.noSubs.body' },
  invalidSubscriptions: { title: 'scr.product-scans.err.invalidSubs.title', body: 'scr.product-scans.err.invalidSubs.body' },
  notFound: { title: 'scr.product-scans.err.generic.title', body: 'scr.product-scans.err.generic.body' },
};

/** What the dialog needs of a product (a full `Product` fits; so does a pipeline row's id / name / subscriptions). */
type ScanProduct = Pick<Product, 'id' | 'name' | 'subscriptionIds'>;

interface Props {
  product: ScanProduct;
  open: boolean;
  onClose: () => void;
  /** Opens the draft on the product timeline (the scan's own, or the one that blocks a new scan). Live: '' when the draft's label is unknown. */
  onOpenDraft: (version: string) => void;
}

/**
 * New-scan modal: configure (only the product's own subscriptions), run (live per-type progress), result (summary incl.
 * excluded-by-rules, skipped rules, failed types as an explicit PARTIAL state, unmatched memory, "open the draft").
 * Semantics mirrored from the pipeline routes: a scan creates a Major draft at once and never changes the pipeline status
 * (only publishing does); it is refused with `draft_exists` while a draft is open; the running job cannot be cancelled, so the
 * only way out is "Close in background" (the scan keeps running on the server).
 */
export function NewScanDialog({ product, open, onClose, onOpenDraft }: Props) {
  const live = useDataMode() === 'live';
  if (!open) return null;
  // Live: the real start-scan + polling flow (LiveScanDialog). Mock: the simulated flow below, driven by the products store.
  return live ? <LiveScanFlow key={product.id} product={product} onClose={onClose} onOpenDraft={onOpenDraft} /> : <ScanFlow key={product.id} product={product} onClose={onClose} onOpenDraft={onOpenDraft} />;
}

function ScanFlow({ product, onClose, onOpenDraft }: Omit<Props, 'open'>) {
  const { t, n, lang } = useI18n();
  const [search] = useSearchParams();
  const forced = forcedScanError(search.get('scanError'));
  const versions = useProductsStore((s) => s.versions);
  const startScan = useProductsStore((s) => s.startScan);
  const finishScan = useProductsStore((s) => s.finishScan);
  const finishScanInBackground = useProductsStore((s) => s.finishScanInBackground);

  const latest = versionsFor(versions, product.id).at(-1);
  const draftBlocks = draftExists(latest);
  const plannedDraft = planScanDraft(latest);

  const [phase, setPhase] = useState<Phase>('configure');
  const [subs, setSubs] = useState<string[]>(product.subscriptionIds);
  const [error, setError] = useState<ScanStartError | null>(null);
  const [plan, setPlan] = useState<ScanPlan | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [draft, setDraft] = useState<{ scanId: string; version: string } | null>(null);
  const timer = useRef<number | null>(null);
  const at = useRef(0);

  const stop = () => {
    if (timer.current !== null) window.clearInterval(timer.current);
    timer.current = null;
  };
  useEffect(() => stop, []);

  const subName = (id: string) => WIZ_SUBSCRIPTIONS.find((s) => s.id === id)?.name ?? id;
  const shownError: ScanStartError | null = error ?? (draftBlocks ? 'draft_exists' : null);

  const start = () => {
    setError(null);
    // Mock switch (`?scanError=501|network|generic`) stands in for the server answers that cannot happen on fixtures.
    if (forced) {
      setError(forced);
      return;
    }
    const res = startScan(product.id, subs);
    if (!res.ok) {
      setError(res.reason);
      return;
    }
    const p = scanPlan(product.id, ALL_PIPELINE_TYPES);
    const total = planDuration(p);
    setDraft({ scanId: res.scanId, version: res.version });
    setPlan(p);
    setElapsed(0);
    at.current = 0;
    setPhase('running');
    timer.current = window.setInterval(() => {
      at.current += SCAN_TICK_MS;
      setElapsed(at.current);
      if (at.current < total) return;
      stop();
      const done = finishScan(res.scanId, p, total);
      setResult(done);
      setPhase('result');
    }, SCAN_TICK_MS);
  };

  /** The server job cannot be cancelled: stop watching it, let it finish in the background and say so. */
  const closeInBackground = () => {
    stop();
    if (plan && draft) {
      const total = planDuration(plan);
      finishScanInBackground(draft.scanId, plan, total, Math.max(0, total - at.current));
    }
    toast.info(t('scr.product-scans.toast.background', { name: isolate(product.name) }));
    onClose();
  };

  const toggle = (id: string, on: boolean) => setSubs((l) => (on ? [...l, id] : l.filter((x) => x !== id)));
  const total = plan ? planDuration(plan) : 1;
  const openVersion = result?.draftVersion ?? draft?.version ?? latest?.version ?? '';

  const footer =
    phase === 'configure' ? (
      <>
        <Button variant="primary" onClick={start} disabled={subs.length === 0 || draftBlocks}>
          {t('scr.product-scans.modal.start')}
        </Button>
        {draftBlocks && latest && (
          <Button variant="secondary" onClick={() => onOpenDraft(latest.version)}>
            {t('scr.product-scans.modal.openDraft', { version: latest.version })}
          </Button>
        )}
        <Button variant="ghost" onClick={onClose}>
          {t('common.cancel')}
        </Button>
      </>
    ) : phase === 'running' ? (
      <>
        <Button variant="secondary" onClick={closeInBackground}>
          {t('scr.product-scans.modal.closeBackground')}
        </Button>
        <span className="text-xs text-muted">{t('scr.product-scans.modal.closeBackgroundNote')}</span>
      </>
    ) : (
      <>
        {openVersion && (
          <Button variant="primary" onClick={() => onOpenDraft(openVersion)}>
            {t('scr.product-scans.modal.openDraft', { version: openVersion })}
          </Button>
        )}
        <Button variant={openVersion ? 'ghost' : 'primary'} onClick={onClose}>
          {t('scr.product-scans.modal.close')}
        </Button>
      </>
    );

  return (
    <Dialog
      open
      onOpenChange={(o) => {
        if (o) return;
        if (phase === 'running') closeInBackground();
        else {
          stop();
          onClose();
        }
      }}
      size="lg"
      title={phase === 'result' ? t('scr.product-scans.modal.resultTitle') : t('scr.product-scans.modal.title', { name: isolate(product.name) })}
      description={phase === 'configure' ? t('scr.product-scans.modal.desc') : phase === 'running' ? t('scr.product-scans.modal.runningDesc', { version: draft?.version ?? '' }) : undefined}
      footer={footer}
    >
      {phase === 'configure' && (
        <div className="flex flex-col gap-5">
          {shownError && (
            <Banner tone={shownError === 'draft_exists' && error === null ? 'warning' : 'danger'} title={t(ERROR_KEY[shownError].title)}>
              {t(ERROR_KEY[shownError].body)}
            </Banner>
          )}
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-semibold text-heading">{t('scr.product-scans.modal.subs')}</legend>
            {product.subscriptionIds.length === 0 ? (
              <p className="text-sm text-danger">{t('scr.product-scans.modal.noSubs')}</p>
            ) : (
              product.subscriptionIds.map((id) => (
                <Checkbox key={id} label={<bdi dir="ltr" className="font-mono text-sm">{subName(id)}</bdi>} checked={subs.includes(id)} onCheckedChange={(on) => toggle(id, on)} />
              ))
            )}
          </fieldset>
          {plannedDraft.ok && <p className="text-sm text-muted">{t('scr.product-scans.modal.willCreate', { version: plannedDraft.version })}</p>}
        </div>
      )}

      {phase === 'running' && plan && (
        <div className="flex flex-col gap-4" data-testid="scan-running">
          <ProgressBar value={Math.min(elapsed, total)} max={total} label={t('scr.product-scans.modal.overall')} showValue />
          <ul className="flex flex-col gap-2" aria-label={t('scr.product-scans.modal.progressLabel')}>
            {plan.steps.map((s) => {
              const done = elapsed >= s.durationMs;
              const finished = s.outcome === 'failed' ? 'danger' : s.outcome === 'skipped' ? 'neutral' : 'success';
              const label = loc(WIZ_QUERY_TYPE_BY_ID.get(s.type)?.label ?? { he: s.type, en: s.type }, lang);
              return (
                <li key={s.type} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto] items-center gap-3 text-sm" data-testid={`run-${s.type}`}>
                  <span className="truncate text-ink">{label}</span>
                  <ProgressBar value={Math.min(elapsed, s.durationMs)} max={s.durationMs} label={label} tone={done ? (finished === 'danger' ? 'danger' : 'success') : 'accent'} />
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

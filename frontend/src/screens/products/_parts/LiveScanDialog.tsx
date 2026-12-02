import { useEffect, useState } from 'react';
import { isApiError, type ApiError } from '../../../api/errors';
import { useProductSummary, useScanJob, useScans, useScanJobsStore } from '../../../data';
import { useI18n } from '../../../i18n';
import { Banner, ProgressBar } from '../../../kit/data';
import { Button, Checkbox } from '../../../kit/forms';
import { Dialog, toast } from '../../../kit/overlays';
import { planScanDraft } from '../../../lib/versioning';
import { isolate } from './helpers';
import { LiveScanResult } from './LiveScanResult';
import { scanErrorTexts } from './scanModel';

export interface LiveScanTarget {
  id: string;
  name: string;
  /** The product's own subscriptions: the only ones that can be scanned (the server rejects any other). */
  subscriptionIds: readonly string[];
}

interface Props {
  product: LiveScanTarget;
  onClose: () => void;
  /** Opens the product's Versions page on the draft. `version` is '' when the draft's label is not known (a 409 that raced the list). */
  onOpenDraft: (version: string) => void;
}

/**
 * New-scan dialog in LIVE mode: configure (only the product's own subscriptions) -> start (POST start-scan, a Major draft is created
 * at once) -> poll the job (aggregate done / total: the API has no per-query-type status) -> result. There is no cancel: "Close in
 * background" only stops WATCHING; the shell keeps polling the job and announces its end with a toast (`ScanJobsHost`).
 * Start errors: 409 `draft_exists`, 501 Wiz not configured, 400, 429, 404, network (see `scanErrorTexts`).
 */
export function LiveScanFlow({ product, onClose, onOpenDraft }: Props) {
  const { t, n } = useI18n();
  const summary = useProductSummary(product.id);
  const { actions } = useScans();
  const [subs, setSubs] = useState<string[]>([...product.subscriptionIds]);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [jobKey, setJobKey] = useState<string | null>(null);
  const job = useScanJob(jobKey);

  // While this dialog shows the job its end is shown here; once nobody shows it, the shell announces the end with a toast.
  useEffect(() => {
    if (!jobKey) return undefined;
    const { watch, unwatch } = useScanJobsStore.getState();
    watch(jobKey);
    return () => unwatch(jobKey);
  }, [jobKey]);

  const draftVersion = summary?.draftExists ? (summary.latestVersion ?? '') : '';
  const draftBlocks = summary?.draftExists === true || (error !== null && error.code === 'draft_exists');
  const planned = summary ? planScanDraft(summary.latestVersion && summary.latestStatus ? { version: summary.latestVersion, status: summary.latestStatus } : null) : null;
  const shown = error ? scanErrorTexts(error) : draftBlocks ? scanErrorTexts({ code: 'draft_exists' }) : null;
  const phase = job ? (job.phase === 'running' ? 'running' : 'result') : 'configure';

  const start = async () => {
    setError(null);
    setStarting(true);
    try {
      const started = await actions.start({ id: product.id, name: product.name }, subs);
      setJobKey(started.key);
    } catch (e) {
      if (isApiError(e)) setError(e);
      else toast.error(t('scr.api.err.unknown'));
    } finally {
      setStarting(false);
    }
  };

  const closeInBackground = () => {
    toast.info(t('scr.scans.live.toast.background', { name: isolate(product.name) }));
    onClose();
  };

  const toggle = (id: string, on: boolean) => setSubs((l) => (on ? [...l, id] : l.filter((x) => x !== id)));
  const p = job?.progress ?? null;
  const openVersion = job?.version ?? draftVersion;

  const footer =
    phase === 'configure' ? (
      <>
        <Button variant="primary" onClick={() => void start()} loading={starting} disabled={subs.length === 0 || draftBlocks}>
          {t('scr.product-scans.modal.start')}
        </Button>
        {draftBlocks && (
          <Button variant="secondary" onClick={() => onOpenDraft(draftVersion)}>
            {draftVersion ? t('scr.product-scans.modal.openDraft', { version: draftVersion }) : t('scr.scans.live.openVersions')}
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
        else onClose();
      }}
      size="lg"
      title={phase === 'result' ? t('scr.product-scans.modal.resultTitle') : t('scr.product-scans.modal.title', { name: isolate(product.name) })}
      description={phase === 'configure' ? t('scr.product-scans.modal.desc') : phase === 'running' ? t('scr.product-scans.modal.runningDesc', { version: job?.version ?? '' }) : undefined}
      footer={footer}
    >
      {phase === 'configure' && (
        <div className="flex flex-col gap-5">
          {shown && (
            <Banner tone={shown.tone} title={t(shown.title)}>
              {t(shown.body)}
            </Banner>
          )}
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-semibold text-heading">{t('scr.product-scans.modal.subs')}</legend>
            {product.subscriptionIds.length === 0 ? (
              <p className="text-sm text-danger">{t('scr.product-scans.modal.noSubs')}</p>
            ) : (
              product.subscriptionIds.map((id) => (
                <Checkbox key={id} label={<bdi dir="ltr" className="font-mono text-sm">{id}</bdi>} checked={subs.includes(id)} onCheckedChange={(on) => toggle(id, on)} />
              ))
            )}
          </fieldset>
          {planned?.ok && <p className="text-sm text-muted">{t('scr.product-scans.modal.willCreate', { version: planned.version })}</p>}
        </div>
      )}

      {phase === 'running' && job && (
        <div className="flex flex-col gap-3" data-testid="scan-running">
          <ProgressBar value={p?.done ?? 0} max={Math.max(1, p?.total ?? 1)} label={t('scr.product-scans.modal.overall')} showValue />
          <p className="text-sm text-muted" aria-live="polite">
            {p ? t('scr.scans.live.progress', { done: n(p.done), total: n(p.total) }) : t('scr.scans.live.waiting')}
          </p>
        </div>
      )}

      {phase === 'result' && job && <LiveScanResult job={job} />}
    </Dialog>
  );
}

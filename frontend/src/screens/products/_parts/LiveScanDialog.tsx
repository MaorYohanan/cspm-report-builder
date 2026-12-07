import { useEffect, useState } from 'react';
import { isApiError, type ApiError } from '../../../api/errors';
import { useProductSummary, useScanJob, useScans, useScanJobsStore, useVersions } from '../../../data';
import { useI18n } from '../../../i18n';
import { Banner, ProgressBar } from '../../../kit/data';
import { Button, Checkbox, Field, Select } from '../../../kit/forms';
import { Dialog, toast } from '../../../kit/overlays';
import { ENVIRONMENTS, inEnvironment, isVersionEnvironment, planScanDraft, versionKey, versionText } from '../../../lib/versioning';
import { isolate } from './helpers';
import { LiveScanResult } from './LiveScanResult';
import { scanErrorTexts } from './scanModel';

/** Select values cannot be an empty string. */
const NO_ENV = '__none__';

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
  const vs = useVersions(product.id);
  const { actions } = useScans();
  // Versions are numbered per (product, environment) (item h): the scan covers ONE environment and its draft / next number are that line's.
  // Default: the product's own environment when it is one of the four stages, else the environment of its newest version, else none.
  const rows = vs.data ?? [];
  const productEnv = (summary?.env ?? '').trim().toLowerCase();
  const [pickedEnv, setPickedEnv] = useState<string | null>(null);
  const environment = pickedEnv ?? (isVersionEnvironment(productEnv) ? productEnv : (rows.at(-1)?.environment ?? ''));
  const line = inEnvironment(rows, environment);
  const lineDraft = line.find((r) => r.status === 'draft');
  const lineLatest = line.at(-1);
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

  const draftVersion = lineDraft?.version ?? ''; // a version KEY ('' when no open draft in this environment)
  const draftBlocks = lineDraft !== undefined || (error !== null && error.code === 'draft_exists');
  const planned = vs.status === 'ready' ? planScanDraft(lineLatest ? { version: lineLatest.number, status: lineLatest.status } : null) : null;
  const shown = error ? scanErrorTexts(error) : draftBlocks ? scanErrorTexts({ code: 'draft_exists' }) : null;
  const phase = job ? (job.phase === 'running' ? 'running' : 'result') : 'configure';

  const start = async () => {
    setError(null);
    setStarting(true);
    try {
      const started = await actions.start({ id: product.id, name: product.name }, subs, environment);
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
            {draftVersion ? t('scr.product-scans.modal.openDraft', { version: versionText(draftVersion) }) : t('scr.scans.live.openVersions')}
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
            {t('scr.product-scans.modal.openDraft', { version: versionText(openVersion) })}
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
      description={phase === 'configure' ? t('scr.product-scans.modal.desc') : phase === 'running' ? t('scr.product-scans.modal.runningDesc', { version: versionText(job?.version ?? '') }) : undefined}
      footer={footer}
    >
      {phase === 'configure' && (
        <div className="flex flex-col gap-5">
          {shown && (
            <Banner tone={shown.tone} title={t(shown.title)}>
              {t(shown.body)}
            </Banner>
          )}
          <Field label={t('scr.product-versions.env.label')} hint={t('scr.product-versions.env.hint')}>
            <Select
              value={environment === '' ? NO_ENV : environment}
              onValueChange={(v) => setPickedEnv(v === NO_ENV ? '' : v)}
              options={[{ value: NO_ENV, label: t('scr.product-versions.env.none') }, ...ENVIRONMENTS.map((e) => ({ value: e, label: e }))]}
            />
          </Field>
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
          {planned?.ok && <p className="text-sm text-muted">{t('scr.product-scans.modal.willCreate', { version: versionText(versionKey(environment, planned.version)) })}</p>}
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

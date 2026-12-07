import { useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useDataMode } from '../../api/dataMode';
import { messageKeyOf } from '../../api/errorMessages';
import { useHrefFor } from '../../app/hrefFor';
import { classifyVersionError, isNoWorkingReport, markReportSaved, syncLoadedStatus, useVersions, useWorkingReportAvailable, type VersionRow as VersionItem } from '../../data';
import { useReportDoc } from '../../data/report/hooks';
import { useVersionPdf } from '../../data/versionPdf';
import { useI18n } from '../../i18n';
import { Banner, Card, DeltaText, EmptyState, Skeleton, TIER_BAR, TIER_KEY, type Tier } from '../../kit/data';
import { Button, ChipGroup } from '../../kit/forms';
import { Icon } from '../../kit/layout';
import { alert, confirm, toast } from '../../kit/overlays';
import { cx } from '../../kit/shared/cx';
import { ENVIRONMENTS, defaultSaveEnvironment, inEnvironment, versionText } from '../../lib/versioning';
import { ProductLayout } from '../_layouts';
import { StateGate, useProductParam, useReportReadiness, useScreenState } from '../_lib';
import { useReportLoader } from '../_lib/reportLoad';
import { LocalIcon } from './_parts/common';
import { NewCheckDialog, type NewCheckChoice } from './_parts/NewCheckDialog';
import { downloadJson } from './_parts/helpers';
import { SaveVersionCard } from './_parts/SaveVersionCard';
import { isScanRunning, useProductsStore } from './_parts/store';
import { TierTrendChart } from './_parts/TierTrendChart';
import { VersionRow, type VersionActions } from './_parts/VersionRow';

const TREND_MAX = 6;
/** ChipGroup values cannot be an empty string. */
const NO_ENV = '__none__';

/** Legacy `_isMinorVersion`: x.y with y > 0 (an x.0 version is a Major one). */
const isMinorVersion = (version: string): boolean => Number.parseInt(version.split('.')[1] ?? '0', 10) > 0;

/** What a message / file name says for a version: `1.0`, or `1.0 (prod)` when it belongs to an environment (versions are numbered per environment). */
const vtxt = (v: Pick<VersionItem, 'number' | 'environment'>): string => (v.environment ? `${v.number} (${v.environment})` : v.number);
const vname = (v: Pick<VersionItem, 'number' | 'environment'>): string => (v.environment ? `${v.environment}-v${v.number}` : `v${v.number}`);

function VersionsSkeleton() {
  const { t } = useI18n();
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-4" data-testid="state-loading">
      <span className="sr-only">{t('scr.state.loading')}</span>
      <div className="grid grid-cols-2 gap-4" aria-hidden="true">
        <Skeleton className="h-60 rounded-lg" />
        <Skeleton className="h-60 rounded-lg" />
      </div>
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-24 rounded-lg" />
      ))}
    </div>
  );
}

function TrendCard({ published }: { published: VersionItem[] }) {
  const { t, n } = useI18n();
  const recent = published.slice(-TREND_MAX);
  const last = recent[recent.length - 1];
  const prev = recent[recent.length - 2];
  return (
    <Card title={t('scr.product-versions.trend.title')} subtitle={recent.length >= 2 ? t('scr.product-versions.trend.subtitle', { count: n(recent.length) }) : undefined}>
      {recent.length < 2 || !last || !prev ? (
        <EmptyState compact icon="trend-up" title={t('scr.product-versions.trend.needTitle')} hint={t('scr.product-versions.trend.needHint')} />
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <DeltaText delta={{ value: last.risk - prev.risk, polarity: 'lower-is-better', label: t('scr.product-versions.trend.since', { version: prev.number }) }} />
            <ul className="flex flex-wrap items-center gap-3 text-xs text-muted" aria-label={t('scr.product-versions.trend.legend')}>
              {([1, 2, 3, 4] as Tier[]).map((tier) => (
                <li key={tier} className="flex items-center gap-1.5">
                  <span aria-hidden="true" className={cx('size-2.5 rounded-pill', TIER_BAR[tier])} />
                  {t(TIER_KEY[tier])}
                </li>
              ))}
            </ul>
          </div>
          <TierTrendChart label={t('scr.product-versions.trend.chart')} points={recent.map((v) => ({ label: `v${v.number}`, value: v.risk, tier: v.tier }))} />
          <p className="flex items-center gap-1.5 text-xs text-muted">
            <Icon name="clock" width={13} height={13} />
            {t('scr.product-versions.trend.direction')}
          </p>
        </div>
      )}
    </Card>
  );
}

export function ProductVersions() {
  const { t, n } = useI18n();
  const navigate = useNavigate();
  const live = useDataMode() === 'live';
  const hrefFor = useHrefFor();
  const { canWrite, isAdmin } = useScreenState();
  const { summary, productId } = useProductParam();
  const vs = useVersions(productId);
  const hasReport = useWorkingReportAvailable();
  const loadReport = useReportLoader();
  // The publish pre-check reuses the report's ONE readiness model (legacy: "report details incomplete, continue?"). It reads the
  // working report of the report workspace, which is not wired to the API yet: live mode skips it instead of judging demo data.
  const readiness = useReportReadiness('export');
  const [filter, setFilter] = useState<string[]>([]);
  const [envFilter, setEnvFilter] = useState<string[]>([]);
  const focus = useSearchParams()[0].get('focus');

  const versions = useMemo(() => vs.data ?? [], [vs.data]);
  // Versions are numbered per (product, environment) (item h): the "line" a save / the trend / "current" talk about is ONE environment.
  // Default: the environment of the version the working report came from, else the one stage ticked in its details, else the newest version's.
  const loadedKey = useReportDoc((s) => (s.ctx.productId === productId ? (s.ctx.loaded?.version ?? null) : null));
  const reportEnv = useReportDoc((s) => s.meta.env);
  const [pickedEnv, setPickedEnv] = useState<string | null>(null);
  const saveEnv = pickedEnv ?? (live ? defaultSaveEnvironment(loadedKey, reportEnv, versions[versions.length - 1]?.environment ?? '') : '');
  const line = useMemo(() => inEnvironment(versions, saveEnv), [versions, saveEnv]);
  const lines = useMemo(() => ENVIRONMENTS.filter((e) => versions.some((v) => v.environment === e)), [versions]);
  const hasUnnamedLine = versions.some((v) => v.environment === '');
  const published = line.filter((v) => v.status === 'published');
  const drafts = versions.filter((v) => v.status === 'draft');
  const newestFirst = [...versions].reverse();
  const byStatus = filter.length === 0 ? newestFirst : newestFirst.filter((v) => v.status === filter[0]);
  const shown = envFilter.length === 0 ? byStatus : byStatus.filter((v) => v.environment === (envFilter[0] === NO_ENV ? '' : envFilter[0]));
  const latest = line[line.length - 1];
  /** The newest version of each environment line: what "current" marks. */
  const latestKeys = useMemo(() => new Set([...new Set(versions.map((v) => v.environment))].map((e) => inEnvironment(versions, e).at(-1)?.version)), [versions]);
  // Mock only: the live API does not expose a running scan, the server answers 409 to a delete instead.
  const scanRunning = useProductsStore((s) => !live && !!productId && isScanRunning(s.scans, productId));
  const pid = productId ?? '';
  const fail = (e: unknown) => toast.error(t(messageKeyOf(e)));
  const versionPdf = useVersionPdf(productId);

  /**
   * LIVE PDF of a stored version (decision D4): built from the stored version without touching the working report, so there is no replace question. One toast per
   * version (same id) walks preparing -> done / failed; a retryable failure offers "try again". A double click is ignored by the hook (busy lock per version).
   */
  const runVersionPdf = async (v: VersionItem): Promise<void> => {
    const id = `version-pdf-${v.version}`;
    const running = versionPdf.exportVersionPdf(v.version);
    toast.info(t('scr.report-live-p7.versionpdf.preparing', { version: vtxt(v) }), { id });
    const out = await running;
    if (out.ok) {
      toast.success(t(out.isDraft ? 'scr.report-live-p7.versionpdf.doneDraft' : 'scr.report-live-p7.versionpdf.done', { version: vtxt(v) }), {
        id,
        ...(out.notes.length > 0 ? { description: out.notes.map((note) => t(`scr.report-live-p7.versionpdf.note.${note}` as const)).join(' ') } : {}),
      });
    } else if (out.reason === 'aborted') toast.dismiss(id);
    else if (out.reason !== 'busy') {
      toast.error(t('scr.report-live-p7.versionpdf.failed', { version: vtxt(v) }), {
        id,
        ...(out.errorKey ? { description: t(out.errorKey, out.errorParams) } : {}),
        ...(out.retryable ? { action: { label: t('scr.report-live-p7.versionpdf.retry'), onClick: () => void runVersionPdf(v) } } : {}),
      });
    }
  };

  const showBlocked = (v: VersionItem, why: 'published' | 'scanRunning') =>
    alert({
      title: t('scr.product-versions.delete.blockedTitle', { version: vtxt(v) }),
      message: why === 'published' ? [t('scr.product-versions.delete.blocked409'), t('scr.product-versions.delete.blockedHint')] : [t('scr.product-versions.delete.scanRunning409'), t('scr.product-versions.delete.scanRunningHint')],
      tone: 'error',
      okLabel: t('scr.product-versions.delete.ok'),
    });

  const actions: VersionActions = {
    canWrite,
    isAdmin,
    onLoad: async (v) => {
      if (live) {
        // Live: read the stored version, then the replace guard asks ONLY when the current report would lose something (the legacy
        // app asked only on unsaved changes; the old always-on confirm of the demo is not needed). The version becomes the report.
        const outcome = await loadReport({
          origin: 'version',
          name: vname(v),
          version: vtxt(v),
          fetchRaw: () => vs.actions.loadRaw(v.version),
          ctx: { productId: pid, loaded: { version: v.version, status: v.status } },
        });
        if (outcome === 'loaded') void navigate(hrefFor('report-findings', { productId: pid }));
        return;
      }
      const ok = await confirm({
        title: t('scr.product-versions.load.title', { version: vtxt(v) }),
        message: [t('scr.product-versions.load.body'), t('scr.product-versions.load.body2')],
        danger: true,
        confirmLabel: t('scr.product-versions.load.confirm'),
        cancelLabel: t('common.cancel'),
      });
      if (!ok) return;
      toast.success(t('scr.product-versions.toast.loaded', { version: vtxt(v) }));
      void navigate(hrefFor('report-findings', { productId: pid }));
    },
    onCompare: (v) => {
      const own = inEnvironment(versions, v.environment); // a comparison never crosses environments
      const idx = own.findIndex((x) => x.version === v.version);
      const base = idx > 0 ? own[idx - 1] : own[idx + 1];
      const [from, to] = idx > 0 ? [base?.version, v.version] : [v.version, base?.version];
      void navigate(hrefFor('product-compare', { productId: pid, from: from ?? v.version, to: to ?? v.version }));
    },
    onJson: async (v) => {
      if (!live) {
        toast.info(t('scr.product-versions.toast.json', { name: `${vname(v)}.json` }));
        return;
      }
      try {
        downloadJson(`${vname(v)}.json`, await vs.actions.loadRaw(v.version));
        toast.success(t('scr.product-versions.toast.json', { name: `${vname(v)}.json` }));
      } catch (e) {
        fail(e);
      }
    },
    // Legacy client path (the client builds the HTML, /api/render-pdf renders it; the PDF generator is untouched). Live: the stored version is rendered as it is
    // (D4), the working report is never replaced. The mock keeps the demo confirm.
    pdfBusy: (version) => live && versionPdf.isBusy(version),
    onPdf: async (v) => {
      if (live) {
        await runVersionPdf(v);
        return;
      }
      const ok = await confirm({
        title: t('scr.product-versions.pdf.title', { version: vtxt(v) }),
        message: [t('scr.product-versions.pdf.body'), ...(v.status === 'draft' ? [t('scr.product-versions.pdf.draft')] : []), ...(isMinorVersion(v.number) ? [t('scr.product-versions.pdf.minor')] : [])],
        danger: true,
        confirmLabel: t('scr.product-versions.pdf.confirm'),
        cancelLabel: t('common.cancel'),
      });
      if (!ok) return;
      toast.info(v.status === 'draft' ? t('scr.product-versions.toast.pdfDraft', { version: vtxt(v) }) : t('scr.product-versions.toast.pdf', { version: vtxt(v) }));
    },
    onPublish: async (v) => {
      // Legacy pre-check (products.js ~:702): warn first when the report details are incomplete, then ask to publish.
      if (!live && readiness.blockers + readiness.warnings > 0) {
        const proceed = await confirm({
          title: t('scr.product-versions.publish.detailsTitle'),
          message: t('scr.product-versions.publish.detailsBody', { count: n(readiness.blockers + readiness.warnings) }),
          confirmLabel: t('scr.product-versions.publish.detailsConfirm'),
          cancelLabel: t('common.cancel'),
        });
        if (!proceed) return;
      }
      const ok = await confirm({
        title: t('scr.product-versions.publish.title', { version: vtxt(v) }),
        message: [t('scr.product-versions.publish.body'), { list: [t('scr.product-versions.publish.l1'), t('scr.product-versions.publish.l2'), t('scr.product-versions.publish.l3')] }],
        confirmLabel: t('scr.product-versions.publish.confirm'),
        cancelLabel: t('common.cancel'),
      });
      if (!ok) return;
      try {
        await vs.actions.publish(v.version);
        if (live) syncLoadedStatus(pid, v.version, 'published');
        toast.success(t('scr.product-versions.toast.published', { version: vtxt(v) }));
      } catch (e) {
        if (classifyVersionError('publish', e) === 'alreadyPublished') toast.error(t('scr.product-pages.live.publish.already', { version: vtxt(v) }));
        else fail(e);
      }
    },
    onDelete: async (v) => {
      if (v.status === 'published') {
        // The API answers 409: published versions are immutable and cannot be deleted.
        await showBlocked(v, 'published');
        return;
      }
      const ok = await confirm({
        title: t('scr.product-versions.delete.title', { version: vtxt(v) }),
        message: t('scr.product-versions.delete.body'),
        danger: true,
        confirmLabel: t('scr.product-versions.delete.confirm'),
        cancelLabel: t('common.cancel'),
      });
      if (!ok) return;
      try {
        await vs.actions.remove(v.version);
        toast.success(t('scr.product-versions.toast.deleted', { version: vtxt(v) }));
      } catch (e) {
        const why = classifyVersionError('delete', e);
        // 409: published in the meantime, or a scan of this product is still running (it holds the write lock).
        if (why === 'published' || why === 'scanRunning') await showBlocked(v, why);
        else fail(e);
      }
    },
  };

  /** Resolves `false` when the save failed (the card keeps the typed notes). */
  const save = async (kind: 'major' | 'minor' | 'draft', note: string, environment = ''): Promise<boolean> => {
    try {
      const { version } = await vs.actions.save(kind, note, environment);
      // The report now IS this version: `ctx.loaded`, the saved baseline and an immediate autosave (live only: the mock saves from its own store).
      if (live) markReportSaved({ productId: pid, version, status: 'draft' });
      const shownVersion = versionText(version);
      toast.success(kind === 'draft' ? t('scr.product-versions.toast.draftUpdated', { version: shownVersion }) : t('scr.product-versions.toast.saved', { version: shownVersion }));
      return true;
    } catch (e) {
      // A 409 / 400 can only happen when the list changed under the form (the card hides the illegal choices): the list has been re-read.
      const why = classifyVersionError('save', e);
      if (isNoWorkingReport(e)) toast.error(t('scr.product-pages.live.save.noReport'));
      else if (why === 'draftExists') toast.error(t('scr.product-versions.save.draftExists409'));
      else if (why === 'noDraft') toast.error(t('scr.product-versions.save.noDraft400'));
      else if (why === 'conflict') toast.error(t('scr.product-pages.live.save.conflict'));
      else fail(e);
      return false;
    }
  };

  // "New check": the report becomes this product's report and starts at Details, filled from the product (user request 2026-12-07, item g); the
  // Wiz import then defaults to the product's first subscription. NOTE: the product travels as `forProduct`: `productId` is a reserved param of
  // `hrefFor` (it only fills a `/products/:productId` path and is dropped from every other live link). Warn when the product has no subscription.
  // Live: a dialog first asks WHICH subscriptions the check is for (multiple selection) and WHICH environment (user request 2026-12-07); the answer
  // travels as `subs` (comma-joined) and `env` ('none' = no environment) next to `forProduct`. Mock mode keeps the direct jump.
  const [checkOpen, setCheckOpen] = useState(false);
  const goCheck = (choice?: NewCheckChoice) => {
    setCheckOpen(false);
    void navigate(hrefFor('report-details', { forProduct: pid, ...(choice ? { subs: choice.subscriptionIds.join(','), env: choice.environment || 'none' } : {}) }));
  };
  const startCheck = () => {
    if (live) {
      setCheckOpen(true);
      return;
    }
    if (!summary?.subscriptionIds[0]) toast.warning(t('scr.product-versions.newCheckNoSubs'));
    goCheck();
  };
  const productStage = (summary?.env ?? '').trim().toLowerCase();
  const checkDefaultEnv = (ENVIRONMENTS as readonly string[]).includes(productStage) ? productStage : (versions.at(-1)?.environment ?? '');
  const checkButton = canWrite ? (
    <Button variant="secondary" iconStart={<LocalIcon name="play" />} onClick={startCheck}>
      {t('scr.product-versions.newCheck')}
    </Button>
  ) : undefined;

  return (
    <ProductLayout width="wide" actions={checkButton}>
      {checkOpen && <NewCheckDialog productName={summary?.name ?? pid} subscriptionIds={summary?.subscriptionIds ?? []} defaultEnvironment={checkDefaultEnv} onCancel={() => setCheckOpen(false)} onStart={goCheck} />}
      <StateGate
        status={vs.status}
        error={vs.error}
        isEmpty={versions.length === 0}
        skeleton={<VersionsSkeleton />}
        onRetry={live ? vs.refetch : () => void navigate(0)}
        empty={{
          icon: 'products',
          title: t('scr.product-versions.empty.title'),
          hint: canWrite ? t('scr.product-versions.empty.hint') : t('scr.product-versions.empty.hintReadonly'),
          actions: canWrite ? (
            <Button variant="primary" iconStart={<LocalIcon name="play" />} onClick={startCheck}>
              {t('scr.product-versions.newCheck')}
            </Button>
          ) : undefined,
        }}
      >
        <div className="flex flex-col gap-6">
          <div className={cx('grid gap-4', canWrite ? 'grid-cols-[minmax(0,5fr)_minmax(0,6fr)]' : 'grid-cols-1')}>
            {canWrite && (
              <SaveVersionCard
                key={`${saveEnv}-${latest?.version ?? 'none'}-${latest?.status ?? ''}`}
                latest={latest ? { ...latest, version: latest.number } : undefined}
                {...(live ? { environment: saveEnv, onEnvironmentChange: setPickedEnv } : {})}
                {...(summary && summary.openFindings !== undefined ? { summary: { findings: summary.openFindings, risk: summary.risk, tier: summary.tier } } : {})}
                {...(live && !hasReport ? { blockedReason: t('scr.product-pages.live.save.noReport') } : {})}
                onSave={save}
              />
            )}
            <TrendCard published={published} />
          </div>

          <section aria-labelledby="timeline-title" className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="timeline-title" className="text-xl font-semibold text-heading">
                {t('scr.product-versions.timeline.title')}
              </h2>
              {lines.length + (hasUnnamedLine ? 1 : 0) > 1 && (
                <ChipGroup
                  aria-label={t('scr.product-versions.env.filter')}
                  selection="single"
                  value={envFilter}
                  onValueChange={setEnvFilter}
                  options={[
                    ...lines.map((e) => ({ value: e, label: e, count: versions.filter((v) => v.environment === e).length })),
                    ...(hasUnnamedLine ? [{ value: NO_ENV, label: t('scr.product-versions.env.none'), count: versions.filter((v) => v.environment === '').length }] : []),
                  ]}
                />
              )}
              <ChipGroup
                aria-label={t('scr.product-versions.filter.label')}
                selection="single"
                value={filter}
                onValueChange={setFilter}
                options={[
                  { value: 'draft', label: t('scr.product-versions.status.draft'), count: drafts.length },
                  { value: 'published', label: t('scr.product-versions.status.published'), count: published.length },
                ]}
              />
            </div>
            {scanRunning && <Banner tone="info">{t('scr.product-versions.scanRunning')}</Banner>}
            <p aria-live="polite" className="sr-only">
              {t('scr.product-versions.timeline.count', { count: n(shown.length) })}
            </p>
            {shown.length === 0 ? (
              <Card>
                <EmptyState compact icon="search-empty" title={t('scr.product-versions.filter.none')} />
              </Card>
            ) : (
              <ol aria-label={t('scr.product-versions.timeline.title')} className="ms-3 flex flex-col gap-3 border-s border-hairline-strong ps-6">
                {shown.map((v) => (
                  <VersionRow key={v.version} version={v} current={latestKeys.has(v.version)} highlight={v.version === focus} actions={actions} />
                ))}
              </ol>
            )}
          </section>
        </div>
      </StateGate>
    </ProductLayout>
  );
}

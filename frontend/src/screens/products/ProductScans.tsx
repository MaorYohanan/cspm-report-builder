import { useMemo, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { todayInAppZone } from '../../api/adapters';
import { useDataMode } from '../../api/dataMode';
import { useProducts, useProductSummary, useScans, useVersions } from '../../data';
import { versionText } from '../../lib/versioning';
import { useI18n } from '../../i18n';
import { Banner, Card, EmptyState, ProgressBar, Skeleton, Table, type TableColumn } from '../../kit/data';
import { Button } from '../../kit/forms';
import { AppLink } from '../../kit/layout';
import { daysBetween, scanDue, scanPeriodDays, TODAY, type ScanResult } from '../../mocks';
import { ProductLayout } from '../_layouts';
import { StateGate, useProductParam, useScreenState } from '../_lib';
import { LocalIcon, ScanStatusChip } from './_parts/common';
import { useTimelineHref } from './_parts/helpers';
import { LiveScanDrawer, LiveScanHistory } from './_parts/LiveScanHistory';
import { NewScanDialog } from './_parts/NewScanDialog';
import { ScanDrawer } from './_parts/ScanDrawer';
import { ScanStatusBadge } from './_parts/ScanResultView';
import { useProductsStore } from './_parts/store';

function ScansSkeleton() {
  const { t } = useI18n();
  return (
    <div role="status" aria-busy="true" className="flex flex-col gap-4" data-testid="state-loading">
      <span className="sr-only">{t('scr.state.loading')}</span>
      <Skeleton className="h-32 rounded-lg" />
      <div className="flex flex-col gap-2 rounded-lg border border-hairline bg-surface p-4" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-10" />
        ))}
      </div>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-xs font-semibold text-muted">{label}</dt>
      <dd className="text-md font-medium text-heading">{children}</dd>
    </div>
  );
}

export function ProductScans() {
  const { t, tp, n, date } = useI18n();
  const navigate = useNavigate();
  const live = useDataMode() === 'live';
  const timelineHref = useTimelineHref();
  const { canWrite, isEmpty: forcedEmpty } = useScreenState();
  const { product: fixtureProduct } = useProductParam();
  const product = useProductsStore((s) => s.products.find((p) => p.id === fixtureProduct.id)) ?? fixtureProduct;
  // Live: the registry data (server-side status, next due, open draft) and the scans started from this tab. Mock: the store, as before.
  const { status, error, refetch } = useProducts();
  const summary = useProductSummary(live ? fixtureProduct.id : null);
  const { data: sessionJobs } = useScans(fixtureProduct.id);
  const sessionScans = useMemo(() => [...(sessionJobs ?? [])].sort((a, b) => b.startedAt.localeCompare(a.startedAt)), [sessionJobs]);
  const allScans = useProductsStore((s) => s.scans);
  const scanSubs = useProductsStore((s) => s.scanSubs);
  const versions = useProductsStore((s) => s.versions);
  const scans = useMemo(() => (forcedEmpty ? [] : allScans.filter((x) => x.productId === product.id).sort((a, b) => b.startedAt.localeCompare(a.startedAt))), [allScans, product.id, forcedEmpty]);
  const latest = versions.filter((v) => v.productId === product.id).at(-1);
  // Live: the newest open draft of ANY environment (versions are numbered per environment, so the product summary's latest version cannot name it); a version KEY.
  const liveVersions = useVersions(live ? fixtureProduct.id : null);
  const liveDraft = (liveVersions.data ?? []).filter((v) => v.status === 'draft').at(-1);
  const openDraftVersion = live ? (liveDraft?.version ?? null) : latest?.status === 'draft' ? latest.version : null;
  const [modal, setModal] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  // The due date derives from the last PUBLISHED version (a scan only creates a draft).
  // Live: the server's own status / next due (summary), counted from the real today in the app time zone.
  const lastScan = forcedEmpty ? null : live ? (summary?.lastPublishedAt ?? null) : product.lastPublishedAt;
  const due = live && summary ? { status: summary.scanStatus, daysOverdue: summary.daysOverdue, nextDue: summary.nextDue } : scanDue(lastScan, product.scanFrequency);
  const today = live ? todayInAppZone() : TODAY;
  const periodDays = live && lastScan && due.nextDue ? daysBetween(lastScan, due.nextDue) : scanPeriodDays(lastScan, product.scanFrequency);
  const elapsedDays = lastScan ? daysBetween(lastScan, today) : periodDays;
  const dueText =
    due.daysOverdue === null ? t('scr.product-scans.due.never') : due.daysOverdue > 0 ? t('scr.product-scans.due.overdue', { days: n(due.daysOverdue) }) : due.daysOverdue === 0 ? t('scr.product-scans.due.today') : t('scr.product-scans.due.in', { days: n(-due.daysOverdue) });

  const openDraft = (version: string) => {
    setModal(false);
    setOpenId(null);
    void navigate(timelineHref(product.id, version));
  };

  const when = (iso: string) => date(iso, { dateStyle: 'medium', timeStyle: 'short' });
  const columns: TableColumn<ScanResult>[] = [
    {
      id: 'date',
      header: t('scr.product-scans.col.date'),
      cell: (s) => (
        <button type="button" onClick={() => setOpenId(s.id)} className="kit-focus rounded-sm font-medium text-heading hover:text-accent hover:underline" aria-label={t('scr.product-scans.openResult', { date: when(s.startedAt) })}>
          {when(s.startedAt)}
        </button>
      ),
    },
    { id: 'by', header: t('scr.product-scans.col.by'), cell: (s) => <span className="text-ink">{s.triggeredBy}</span> },
    {
      id: 'subs',
      header: t('scr.product-scans.col.subs'),
      cell: (s) => (
        <span className="flex flex-wrap gap-1">
          {(scanSubs[s.id] ?? []).map((id) => (
            <span key={id} className="mono-pill">
              <bdi dir="ltr">{id}</bdi>
            </span>
          ))}
        </span>
      ),
    },
    { id: 'status', header: t('scr.product-scans.col.status'), cell: (s) => <ScanStatusBadge status={s.status} /> },
    { id: 'findings', header: t('scr.product-scans.col.findings'), align: 'end', cell: (s) => <span className="tabular-nums">{s.status === 'running' ? '—' : n(s.imported)}</span> },
    { id: 'excluded', header: t('scr.product-scans.col.excluded'), align: 'end', cell: (s) => <span className="tabular-nums text-muted">{s.status === 'running' ? '—' : n(s.excludedByRules)}</span> },
    {
      id: 'draft',
      header: t('scr.product-scans.col.draft'),
      cell: (s) =>
        !s.draftVersion ? (
          <span className="text-subtle">—</span>
        ) : versions.some((v) => v.id === `${product.id}@${s.draftVersion}`) ? (
          <AppLink to={timelineHref(product.id, s.draftVersion)} className="kit-focus inline-flex items-center gap-1 rounded-sm font-medium text-accent hover:text-accent-hover hover:underline">
            <span className="font-mono">
              <bdi dir="ltr">v{s.draftVersion}</bdi>
            </span>
          </AppLink>
        ) : (
          // Published, deleted or replaced since: no link to a version that is not on the timeline any more.
          <span className="font-mono text-muted" title={t('scr.product-scans.drawer.draftGone', { version: s.draftVersion })}>
            <bdi dir="ltr">v{s.draftVersion}</bdi>
          </span>
        ),
    },
  ];

  const startButton = canWrite ? (
    <Button variant="primary" iconStart={<LocalIcon name="play" />} onClick={() => setModal(true)}>
      {t('scr.product-scans.start')}
    </Button>
  ) : undefined;

  return (
    <ProductLayout width="wide">
      <StateGate empty={false} status={status} error={error} skeleton={<ScansSkeleton />} onRetry={live ? refetch : () => void navigate(0)}>
        <div className="flex flex-col gap-5">
          <Card edge={due.status === 'overdue' ? { tier: 4 } : due.status === 'dueThisMonth' ? { tier: 2 } : { tier: 1 }} title={t('scr.product-scans.due.title')} actions={startButton}>
            <div className="flex flex-col gap-4">
              <dl className="grid grid-cols-4 gap-6">
                <Fact label={t('scr.product-scans.due.status')}>
                  <ScanStatusChip status={due.status} />
                </Fact>
                <Fact label={t('scr.product-scans.due.next')}>
                  {due.nextDue ? (
                    <>
                      {date(due.nextDue)}
                      <span className="block text-sm font-normal text-muted">{dueText}</span>
                    </>
                  ) : (
                    <span className="text-muted">{dueText}</span>
                  )}
                </Fact>
                <Fact label={t('scr.product-scans.due.last')}>{lastScan ? date(lastScan) : t('scr.product-scans.due.never')}</Fact>
                <Fact label={t('scr.product-scans.due.freq')}>{t(`scr.products-registry.freq.${product.scanFrequency}`)}</Fact>
              </dl>
              {openDraftVersion && (
                <Banner tone="info" action={<AppLink to={timelineHref(product.id, openDraftVersion)} className="kit-focus rounded-sm font-medium text-accent hover:underline">{t('scr.product-scans.modal.openDraft', { version: versionText(openDraftVersion) })}</AppLink>}>
                  {t('scr.product-scans.due.draftOpen', { version: versionText(openDraftVersion) })}
                </Banner>
              )}
              {lastScan && <ProgressBar value={Math.min(elapsedDays, periodDays)} max={periodDays} label={t('scr.product-scans.due.progress')} tone={due.status === 'overdue' ? 'danger' : due.status === 'dueThisMonth' ? 'warning' : 'success'} />}
            </div>
          </Card>

          <Card
            title={t('scr.product-scans.history.title')}
            subtitle={live ? t('scr.scans.live.history.subtitle') : tp('scr.product-scans.history.subtitle', scans.length)}
            flush
            bodyClassName="overflow-hidden rounded-b-lg pt-3"
          >
            {live ? (
              sessionScans.length === 0 ? (
                <EmptyState icon="clock" title={t('scr.product-scans.empty.title')} hint={t('scr.scans.live.history.emptyHint')} actions={startButton} />
              ) : (
                <LiveScanHistory jobs={sessionScans} onOpen={setOpenId} />
              )
            ) : scans.length === 0 ? (
              <EmptyState
                icon="clock"
                title={t('scr.product-scans.empty.title')}
                hint={t('scr.product-scans.empty.hint')}
                actions={startButton}
              />
            ) : (
              <Table data={scans} columns={columns} getRowId={(s) => s.id} caption={t('scr.product-scans.history.title')} />
            )}
          </Card>
        </div>
      </StateGate>
      <NewScanDialog product={product} open={modal} onClose={() => setModal(false)} onOpenDraft={openDraft} />
      {live ? (
        <LiveScanDrawer job={sessionScans.find((j) => j.key === openId) ?? null} onClose={() => setOpenId(null)} onOpenDraft={openDraft} />
      ) : (
        <ScanDrawer scan={scans.find((s) => s.id === openId) ?? null} onClose={() => setOpenId(null)} onOpenDraft={openDraft} />
      )}
    </ProductLayout>
  );
}

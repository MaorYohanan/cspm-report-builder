import { useI18n } from '../../../i18n';
import { Badge, IdPill, KeyValueList, Table, type TableColumn } from '../../../kit/data';
import { Button } from '../../../kit/forms';
import { AppLink } from '../../../kit/layout';
import { Drawer } from '../../../kit/overlays';
import type { LiveScanJob } from '../../../data';
import { versionText } from '../../../lib/versioning';
import { ScanStatusBadge } from './ScanResultView';
import { LiveScanResult } from './LiveScanResult';
import { useTimelineHref } from './helpers';

export function LiveScanStatusBadge({ phase }: { phase: LiveScanJob['phase'] }) {
  const { t } = useI18n();
  return phase === 'timeout' ? (
    <Badge tone="warning" icon="alert-triangle">
      {t('scr.scans.live.status.timeout')}
    </Badge>
  ) : (
    <ScanStatusBadge status={phase} />
  );
}

/**
 * Scans started from THIS browser tab (the API keeps no scan history): date, subscriptions, status, findings, excluded, the draft.
 * Row details open in `LiveScanDrawer`.
 */
export function LiveScanHistory({ jobs, onOpen }: { jobs: readonly LiveScanJob[]; onOpen: (key: string) => void }) {
  const { t, n, date } = useI18n();
  const timelineHref = useTimelineHref();
  const when = (iso: string) => date(iso, { dateStyle: 'medium', timeStyle: 'short' });
  const columns: TableColumn<LiveScanJob>[] = [
    {
      id: 'date',
      header: t('scr.product-scans.col.date'),
      cell: (j) => (
        <button type="button" onClick={() => onOpen(j.key)} className="kit-focus rounded-sm font-medium text-heading hover:text-accent hover:underline" aria-label={t('scr.product-scans.openResult', { date: when(j.startedAt) })}>
          {when(j.startedAt)}
        </button>
      ),
    },
    {
      id: 'subs',
      header: t('scr.product-scans.col.subs'),
      cell: (j) => (
        <span className="flex flex-wrap gap-1">
          {j.subscriptionIds.map((id) => (
            <span key={id} className="mono-pill">
              <bdi dir="ltr">{id}</bdi>
            </span>
          ))}
        </span>
      ),
    },
    { id: 'status', header: t('scr.product-scans.col.status'), cell: (j) => <LiveScanStatusBadge phase={j.phase} /> },
    { id: 'findings', header: t('scr.product-scans.col.findings'), align: 'end', cell: (j) => <span className="tabular-nums">{j.phase === 'done' && j.progress ? n(j.progress.findingsCount) : '—'}</span> },
    { id: 'excluded', header: t('scr.product-scans.col.excluded'), align: 'end', cell: (j) => <span className="tabular-nums text-muted">{j.phase === 'done' && j.progress ? n(j.progress.excludedByRules) : '—'}</span> },
    {
      id: 'draft',
      header: t('scr.product-scans.col.draft'),
      cell: (j) => (
        <AppLink to={timelineHref(j.productId, j.version)} className="kit-focus inline-flex items-center gap-1 rounded-sm font-medium text-accent hover:text-accent-hover hover:underline">
          <span className="font-mono">
            <bdi dir="ltr">v{versionText(j.version)}</bdi>
          </span>
        </AppLink>
      ),
    },
  ];
  return <Table data={[...jobs]} columns={columns} getRowId={(j) => j.key} caption={t('scr.product-scans.history.title')} />;
}

/** Result drawer of a session scan: metadata, the live result view and "open the draft". */
export function LiveScanDrawer({ job, onClose, onOpenDraft }: { job: LiveScanJob | null; onClose: () => void; onOpenDraft: (version: string) => void }) {
  const { t, date } = useI18n();
  if (!job) return null;
  const when = (iso: string) => date(iso, { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <Drawer
      open
      onOpenChange={(o) => !o && onClose()}
      size="lg"
      title={t('scr.product-scans.drawer.title')}
      headerExtra={<LiveScanStatusBadge phase={job.phase} />}
      description={<IdPill>{`#${job.snapshotId}`}</IdPill>}
      footer={
        <Button variant="primary" onClick={() => onOpenDraft(job.version)}>
          {t('scr.product-scans.modal.openDraft', { version: versionText(job.version) })}
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        <KeyValueList
          items={[
            { key: 'start', label: t('scr.product-scans.drawer.started'), value: when(job.startedAt) },
            { key: 'subs', label: t('scr.product-scans.col.subs'), value: job.subscriptionIds.join(', '), mono: true },
          ]}
        />
        <LiveScanResult job={job} />
      </div>
    </Drawer>
  );
}

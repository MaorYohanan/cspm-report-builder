import { useEffect } from 'react';
import { useNavigate } from 'react-router';
import { invalidate, qk } from '../api/queryKeys';
import { getScanStatus } from '../api/endpoints';
import { useApiClient, useApiQuery } from '../api/queryClient';
import { jobPatchFrom, scanPollDelay, SCAN_POLL, useScanJobsStore, type LiveScanJob } from '../data/scans';
import { useI18n } from '../i18n';
import { toast } from '../kit/overlays';
import { versionText } from '../lib/versioning';
import { isolate } from '../screens/products/_parts/helpers';
import { useHrefFor } from './hrefFor';

/**
 * Follows ONE running scan job (GET .../scan-status/<snapshot_id>) with a calm backoff until it is done / failed, or the polling cap
 * is reached. Mounted by `ScanJobsHost` for as long as the job runs: when the job ends, or the shell unmounts, the observer goes away
 * and the interval stops (no leaked timers). Polling continues in a hidden tab (a scan is minutes long, the toast should still come).
 */
function JobPoller({ job }: { job: LiveScanJob }) {
  const { t, tp } = useI18n();
  const navigate = useNavigate();
  const hrefFor = useHrefFor();
  const qc = useApiClient();
  const { key, productId, snapshotId } = job;

  const query = useApiQuery({
    queryKey: qk.scanStatus(productId, snapshotId),
    queryFn: ({ signal }) => getScanStatus(productId, snapshotId, signal),
    // Interval grows with every answer or failure. Network blips are tolerated: a failed poll just waits for the next one.
    refetchInterval: (q) => scanPollDelay(q.state.dataUpdateCount + q.state.errorUpdateCount),
    refetchIntervalInBackground: true,
    staleTime: 0,
  });

  /** The end of the job: store it, refresh what a scan changes and, when no dialog is showing it, announce it once. */
  useEffect(() => {
    const finish = (phase: 'done' | 'failed', patch: Partial<LiveScanJob>) => {
      const store = useScanJobsStore.getState();
      const current = store.jobs.find((j) => j.key === key);
      if (!current || current.phase !== 'running') return;
      const announce = current.viewers === 0;
      store.patch(key, { ...patch, phase });
      void invalidate.scanChanged(qc, productId);
      if (!announce) return;
      const name = isolate(current.productName);
      const open = () => void navigate(hrefFor('product-versions', { productId, focus: current.version }));
      if (phase === 'done') {
        const findings = (patch.progress ?? current.progress)?.findingsCount ?? 0;
        toast.success(tp('scr.scans.live.toast.done', findings, { name, version: versionText(current.version) }), { action: { label: t('scr.product-scans.modal.openDraft', { version: versionText(current.version) }), onClick: open } });
      } else {
        toast.error(t('scr.scans.live.toast.failed', { name }), { action: { label: t('scr.scans.live.openVersions'), onClick: open } });
      }
    };

    if (query.data) {
      const next = jobPatchFrom(query.data);
      if (next.phase === 'running') useScanJobsStore.getState().patch(key, { progress: next.progress });
      else finish(next.phase, { progress: next.progress });
    } else if (query.error?.kind === 'notFound') {
      // "Job not found": neither in the server's memory nor in the draft any more (deleted / the server restarted): nothing to wait for.
      finish('failed', {});
    }
  }, [query.data, query.error, key, productId, qc, navigate, hrefFor, t, tp]);

  /** Polling cap, counted from the start (survives navigation: the job lives in the store, not in a dialog). */
  useEffect(() => {
    const left = Math.max(0, Date.parse(job.startedAt) + SCAN_POLL.capMs - Date.now());
    const id = window.setTimeout(() => {
      const store = useScanJobsStore.getState();
      const current = store.jobs.find((j) => j.key === key);
      if (!current || current.phase !== 'running') return;
      const announce = current.viewers === 0;
      store.patch(key, { phase: 'timeout' });
      if (announce) toast.warning(t('scr.scans.live.toast.timeout', { name: isolate(current.productName) }));
    }, left);
    return () => window.clearTimeout(id);
  }, [key, job.startedAt, t]);

  return null;
}

/**
 * Renders nothing; keeps every running scan job polled for as long as the shell is mounted, whichever page is open and whether or
 * not its dialog is (the "Close in background" promise). Mounted once, in the shell (see NotificationsMenu).
 */
export function ScanJobsHost() {
  const jobs = useScanJobsStore((s) => s.jobs);
  return (
    <>
      {jobs
        .filter((j) => j.phase === 'running')
        .map((j) => (
          <JobPoller key={j.key} job={j} />
        ))}
    </>
  );
}

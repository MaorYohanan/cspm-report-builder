import { useCallback } from 'react';
import { liveReportDoc } from '../../data/report/instances';
import { useI18n } from '../../i18n';
import { confirm, toast } from '../../kit/overlays';
import { readQuarantined } from '../../lib/report/persistence';
import { saveBlob } from '../../lib/saveBlob';
import { useLiveDoc } from './useReportFacts';

/**
 * Session-level actions of the LIVE working report that more than one place offers: "start a new report" (Details, the restore
 * banner) and "download the report as JSON" (the quota / blocked / unavailable banners, the only way out when the browser will
 * not store the report any more).
 */

const pad = (n: number) => String(n).padStart(2, '0');
const stamp = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;

/** Downloads the working report exactly as the autosave would hold it (notes and the half-typed form included), as a legacy-shaped JSON file. */
export function downloadReportJson(now: Date = new Date()): void {
  const snapshot = liveReportDoc.getState().snapshot('autosave');
  saveBlob(new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' }), `cspm-report-backup-${stamp(now)}.json`);
}

/** Downloads the unreadable autosave text that was set aside (the corrupt-data notice), when one was kept. False when there is none. */
export function downloadQuarantined(now: Date = new Date()): boolean {
  const raw = (() => {
    try {
      return readQuarantined(window.localStorage);
    } catch {
      return null;
    }
  })();
  if (!raw) return false;
  saveBlob(new Blob([raw], { type: 'text/plain' }), `cspm-report-unreadable-${stamp(now)}.txt`);
  return true;
}

/** "New report" with the confirmation that names what is lost. Resolves after the confirmation; `onDone` runs when a new report was started. */
export function useStartNewReport(): (onDone?: () => void) => Promise<void> {
  const { t, n } = useI18n();
  const count = useLiveDoc((s) => s.findings.length);
  return useCallback(
    async (onDone) => {
      const ok = await confirm({
        title: t('scr.report-details.new.title'),
        message: [t('scr.report-details.new.lose'), { list: [t('scr.report-details.new.loseDetails'), t('scr.report-details.new.loseFindings', { count: n(count) }), t('scr.report-details.new.loseSummary')] }, t('scr.report-details.new.keep')],
        danger: true,
        confirmLabel: t('scr.report-details.new.confirm'),
        cancelLabel: t('common.cancel'),
      });
      if (!ok) return;
      liveReportDoc.getState().newReport({ withDefaults: true });
      onDone?.();
      toast.success(t('scr.report-details.new.done'));
    },
    [t, n, count],
  );
}

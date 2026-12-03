import { useState } from 'react';
import { liveReportDoc } from '../../data/report/instances';
import type { ReportNotice } from '../../data/report/store';
import { useI18n } from '../../i18n';
import { Banner } from '../../kit/data';
import { Button } from '../../kit/forms';
import { downloadQuarantined, downloadReportJson, useStartNewReport } from '../_lib/reportSession';
import { useLiveDoc } from '../_lib/useReportFacts';

/**
 * The restore banner describes what was restored when it first shows (a later edit must not rewrite the sentence): the count and the
 * time are read once, when the banner mounts, which is the first paint after the report was read from storage.
 */
function RestoredBanner({ onDismiss }: { onDismiss: () => void }) {
  const { t, tp, date } = useI18n();
  const startNew = useStartNewReport();
  const [info] = useState(() => {
    const s = liveReportDoc.getState();
    return { count: s.findings.length, at: s.ctx.savedAt };
  });
  const when = info.at !== null ? date(info.at, { timeStyle: 'short' }) : null;
  return (
    <Banner
      tone="info"
      onDismiss={onDismiss}
      action={
        <Button size="sm" variant="secondary" onClick={() => void startNew()}>
          {t('scr.report-live-a.notice.startNew')}
        </Button>
      }
    >
      <span data-testid="restore-banner">{when ? tp('scr.report-live-a.notice.restoredAt', info.count, { time: when }) : tp('scr.report-live-a.notice.restored', info.count)}</span>
    </Banner>
  );
}

/**
 * What the live autosave has to tell the user, above the content of every report step: the restore banner, the quarantine of
 * unreadable data, a report another tab or the legacy app changed, the two states in which nothing can be written (a newer app
 * version owns the stored report, the browser refuses the write) with the one way out that always works: download the report as
 * JSON. Every banner is a role=alert / role=status region and every action a plain button (keyboard reachable in reading order).
 * Mock pages never have notices, so nothing renders there.
 */
export function ReportNotices() {
  const { t, tp } = useI18n();
  const notices = useLiveDoc((s) => s.notices);
  const persist = useLiveDoc((s) => s.persist);
  const api = liveReportDoc.getState();

  const dismiss = (id: number) => api.dismissNotice(id);
  const download = (
    <Button size="sm" variant="secondary" onClick={() => downloadReportJson()}>
      {t('scr.report-live-a.notice.download')}
    </Button>
  );

  const render = (nt: ReportNotice) => {
    switch (nt.kind) {
      case 'restored':
        return <RestoredBanner key={nt.id} onDismiss={() => dismiss(nt.id)} />;
      case 'ids-repaired':
        return (
          <Banner key={nt.id} tone="warning" onDismiss={() => dismiss(nt.id)}>
            {tp('scr.report-live-a.notice.idsRepaired', Number(nt.detail ?? 0))}
          </Banner>
        );
      case 'corrupt':
        return (
          <Banner
            key={nt.id}
            tone="warning"
            title={t('scr.report-live-a.notice.corruptTitle')}
            onDismiss={() => dismiss(nt.id)}
            action={
              nt.detail === 'quarantined' ? (
                <Button size="sm" variant="secondary" onClick={() => downloadQuarantined()}>
                  {t('scr.report-live-a.notice.corruptDownload')}
                </Button>
              ) : undefined
            }
          >
            {nt.detail === 'quarantined' ? t('scr.report-live-a.notice.corruptKept') : t('scr.report-live-a.notice.corruptNotKept')}
          </Banner>
        );
      case 'future-version':
        return (
          <Banner key={nt.id} tone="warning" title={t('scr.report-live-a.notice.futureTitle')} onDismiss={() => dismiss(nt.id)} action={download}>
            {t('scr.report-live-a.notice.futureBody')}
          </Banner>
        );
      case 'storage-unavailable':
        return (
          <Banner key={nt.id} tone="warning" title={t('scr.report-live-a.notice.unavailableTitle')} onDismiss={() => dismiss(nt.id)} action={download}>
            {t('scr.report-live-a.notice.unavailableBody')}
          </Banner>
        );
      case 'external-adopted':
        return (
          <Banner key={nt.id} tone="info" onDismiss={() => dismiss(nt.id)}>
            {t('scr.report-live-a.notice.externalAdopted')}
          </Banner>
        );
      case 'conflict':
        return (
          <Banner
            key={nt.id}
            tone="danger"
            title={t('scr.report-live-a.notice.conflictTitle')}
            action={
              <>
                <Button size="sm" variant="primary" onClick={() => api.resolveConflict('keep-mine')}>
                  {t('scr.report-live-a.notice.keepMine')}
                </Button>
                <Button size="sm" variant="secondary" onClick={() => api.resolveConflict('use-theirs')}>
                  {t('scr.report-live-a.notice.useTheirs')}
                </Button>
              </>
            }
          >
            {t('scr.report-live-a.notice.conflictBody')}
          </Banner>
        );
    }
  };

  // A failed write is a state, not an event: it stays until a write succeeds. (`blocked` has its own notice above.)
  const failing = persist.status === 'error' && !notices.some((x) => x.kind === 'storage-unavailable');
  if (notices.length === 0 && !failing) return null;
  return (
    <div className="flex flex-col gap-3" data-testid="report-notices">
      {failing && (
        <Banner
          tone="danger"
          title={t('scr.report-live-a.notice.failTitle')}
          action={
            <>
              <Button size="sm" variant="primary" onClick={() => void api.flush()}>
                {t('scr.report-live-a.notice.retry')}
              </Button>
              {download}
            </>
          }
        >
          {persist.failure === 'quota' ? t('scr.report-live-a.notice.failQuota') : t('scr.report-live-a.notice.failOther')}
        </Banner>
      )}
      {notices.map(render)}
    </div>
  );
}

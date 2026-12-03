import { useDataMode } from '../api/dataMode';
import { liveReportDoc } from '../data/report/instances';
import { useI18n } from '../i18n';
import { Icon, SaveStatus } from '../kit/layout';
import { useLiveDoc } from '../screens/_lib/useReportFacts';

/**
 * The topbar save indicator of the report pages. MOCK: the fixed sample ("Saved 12:16"). LIVE: the real autosave of the working
 * report: Saving (a change is waiting for the next write, at most ~0.5 s), Saved HH:MM (click it to save now, like the legacy
 * indicator), Save failed + Retry (the browser refused the write: the report stays in memory, the banner under the header says
 * what to do), and Saving paused (a newer app version owns the stored report, or another tab changed it).
 */
export function ReportSaveStatus({ sampleTime }: { sampleTime: string }) {
  const live = useDataMode() === 'live';
  return live ? <LiveSaveStatus /> : <SaveStatus state="saved" savedAt={sampleTime} />;
}

function LiveSaveStatus() {
  const { t, date } = useI18n();
  const status = useLiveDoc((s) => s.persist.status);
  const persistedAt = useLiveDoc((s) => s.persist.savedAt);
  const ctxSavedAt = useLiveDoc((s) => s.ctx.savedAt);
  // `rev` re-renders this on every edit; `isDirty` is read fresh so "Saving" shows exactly while a change waits for its write.
  useLiveDoc((s) => s.rev);
  const dirty = liveReportDoc.getState().isDirty();
  const savedAt = persistedAt ?? ctxSavedAt;
  const saveNow = () => void liveReportDoc.getState().flush();

  if (status === 'error') return <SaveStatus state="error" onRetry={saveNow} />;
  if (status === 'blocked' || status === 'conflict') {
    return (
      <span role="status" className="inline-flex items-center gap-1.5 text-sm text-warning" data-testid="save-paused">
        <Icon name="alert-triangle" width={14} height={14} />
        {t('scr.report-live-a.save.paused')}
      </span>
    );
  }
  const idle = !dirty && savedAt === null;
  return (
    <button
      type="button"
      onClick={saveNow}
      title={t('scr.report-live-a.save.now')}
      data-testid="save-now"
      className="kit-focus rounded-sm px-1 [--kit-radius:var(--radius-sm)] hover:bg-hover"
    >
      <span className="sr-only">{t('scr.report-live-a.save.now')}. </span>
      {idle ? (
        <span role="status" className="inline-flex items-center gap-1.5 text-sm text-muted">
          {t('scr.report-live-a.save.nothing')}
        </span>
      ) : (
        <SaveStatus state={dirty ? 'saving' : 'saved'} {...(savedAt !== null ? { savedAt: date(savedAt, { timeStyle: 'short' }) } : {})} />
      )}
    </button>
  );
}

import { useState } from 'react';
import { messageKeyOf } from '../../../api/errorMessages';
import { useBackup, useLastBackup } from '../../../data';
import { useI18n, type MessageKey } from '../../../i18n';
import { Badge, Banner, Card } from '../../../kit/data';
import { Button } from '../../../kit/forms';
import { Spinner } from '../../../kit/forms/icons';
import { toast } from '../../../kit/overlays';
import { BACKUP_FILES } from '../../../mocks/ext-governance-admin';
import { GIcon } from '../../governance/_parts/common/GIcon';
import { Mono } from '../../governance/_parts/common/bits';
import { useFmt } from '../../governance/_parts/common/format';
import { BACKUP_EXCLUDED, entityKey } from './backup';

/** The download is ONE blocking request (the server builds the ZIP in memory), so the screen shows a spinner, never a percentage. */
export function BackupPanel() {
  const { t } = useI18n();
  const fmt = useFmt();
  const { actions, downloading } = useBackup();
  const lastBackup = useLastBackup();
  const last = lastBackup.data;
  const [savedAs, setSavedAs] = useState<string | null>(null);
  const [failure, setFailure] = useState<unknown>(null);

  const download = async () => {
    if (downloading) return;
    setFailure(null);
    try {
      // The file name comes from the response (`Content-Disposition`), exactly as the legacy screen reads it.
      const file = await actions.download();
      setSavedAs(file.filename);
      toast.success(t('scr.admin-backup.toast.ready'), { description: file.filename });
    } catch (e) {
      setSavedAs(null);
      setFailure(e);
    }
  };

  return (
    <Card title={t('scr.admin-backup.backup.title')} subtitle={t('scr.admin-backup.backup.subtitle')} headingLevel={2}>
      <div className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-8">
        <section aria-labelledby="db-summary" className="flex flex-col gap-3">
          <h3 id="db-summary" className="text-md font-semibold text-heading">
            {t('scr.admin-backup.summary.title')}
          </h3>
          <ul className="grid grid-cols-2 gap-px overflow-hidden rounded-md border border-hairline bg-hairline">
            {BACKUP_FILES.map((file) => (
              <li key={file} className="flex items-center gap-2 bg-surface px-3 py-2.5 text-md text-ink">
                <GIcon name="check" size={14} className="text-success" />
                {t(entityKey(file))}
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted">{t('scr.admin-backup.summary.info')}</p>

          <h3 id="db-excluded" className="mt-2 text-md font-semibold text-heading">
            {t('scr.admin-backup.excluded.title')}
          </h3>
          <ul aria-labelledby="db-excluded" className="flex flex-col gap-1.5 text-sm text-ink">
            {BACKUP_EXCLUDED.map((k) => (
              <li key={k} className="flex items-start gap-2">
                <GIcon name="minus" size={14} className="mt-1 shrink-0 text-muted" />
                <span>{t(`scr.admin-backup.excluded.${k}` as MessageKey)}</span>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="dl-title" className="flex flex-col gap-3 rounded-lg border border-hairline bg-sunken p-4">
          <h3 id="dl-title" className="text-md font-semibold text-heading">
            {t('scr.admin-backup.download.title')}
          </h3>
          <p className="text-sm text-muted">{t('scr.admin-backup.download.body')}</p>

          {downloading && (
            <p role="status" className="flex items-center gap-2 text-sm text-ink">
              <Spinner size={16} className="text-accent" />
              {t('scr.admin-backup.download.preparing')}
            </p>
          )}
          {!downloading && savedAs && !failure && (
            <Banner tone="success" title={t('scr.admin-backup.download.done')}>
              <span className="text-sm">
                {t('scr.admin-backup.download.doneHint')} <Mono wrap data-testid="backup-filename">{savedAs}</Mono>
              </span>
            </Banner>
          )}

          {failure !== null && (
            <Banner tone="danger" title={t('scr.admin-backup.download.failed')}>
              <span className="text-sm">{t(messageKeyOf(failure))}</span>
            </Banner>
          )}

          <Button id="backup-download" variant="primary" loading={downloading} iconStart={<GIcon name="download" size={16} />} onClick={() => void download()}>
            {downloading ? t('scr.admin-backup.download.preparing') : savedAs ? t('scr.admin-backup.download.again') : t('scr.admin-backup.download.action')}
          </Button>

          {last && (
            <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted" data-testid="last-backup">
              <GIcon name="history" size={14} />
              <span>{t('scr.admin-backup.last', { when: fmt.dateTime(last.at), who: last.actor })}</span>
            </p>
          )}
          {last === null && lastBackup.status === 'ready' && (
            <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted" data-testid="last-backup-none">
              <GIcon name="history" size={14} />
              <span>{t('scr.admin-backup.last.none')}</span>
            </p>
          )}
          {lastBackup.status === 'error' && (
            <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted" data-testid="last-backup-error">
              <GIcon name="history" size={14} />
              <span>{t('scr.admin-backup.last.error', { reason: t(messageKeyOf(lastBackup.error)) })}</span>
              <Button size="sm" variant="ghost" onClick={lastBackup.refetch}>
                {t('scr.state.retry')}
              </Button>
            </p>
          )}
        </section>
      </div>

      <div className="mt-6 flex items-center gap-3 rounded-md border border-dashed border-hairline-strong px-4 py-3">
        <GIcon name="clock" size={18} className="text-muted" />
        <div className="min-w-0 flex-1">
          <p className="text-md font-medium text-heading">{t('scr.admin-backup.scheduled.title')}</p>
          <p className="text-sm text-muted">{t('scr.admin-backup.scheduled.body')}</p>
        </div>
        <Badge tone="neutral">{t('scr.admin-backup.scheduled.badge')}</Badge>
      </div>
    </Card>
  );
}

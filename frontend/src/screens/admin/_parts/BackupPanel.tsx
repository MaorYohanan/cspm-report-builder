import { useState } from 'react';
import { useI18n } from '../../../i18n';
import { Badge, Banner, Card, ProgressBar } from '../../../kit/data';
import { Button } from '../../../kit/forms';
import { toast } from '../../../kit/overlays';
import { BACKUPS, NOW } from '../../../mocks';
import type { BackupEntity } from '../../../mocks/ext-governance-admin';
import { GIcon } from '../../governance/_parts/common/GIcon';
import { Mono } from '../../governance/_parts/common/bits';
import { useFmt } from '../../governance/_parts/common/format';
import { useTimeouts } from '../../governance/_parts/common/hooks';
import { backupFileName, entityKey } from './backup';

const PREPARE_MS = 1800;
const TICK_MS = 120;

export function BackupPanel({ entities }: { entities: readonly BackupEntity[] }) {
  const { t, n } = useI18n();
  const fmt = useFmt();
  const later = useTimeouts();
  const [phase, setPhase] = useState<'idle' | 'preparing' | 'done'>('idle');
  const [progress, setProgress] = useState(0);
  const last = BACKUPS[0];
  const total = entities.reduce((s, e) => s + e.count, 0);
  const fileName = backupFileName(NOW);

  const prepare = () => {
    if (phase === 'preparing') return;
    setPhase('preparing');
    setProgress(0);
    const steps = Math.round(PREPARE_MS / TICK_MS);
    for (let i = 1; i <= steps; i += 1) {
      later(() => {
        setProgress(Math.round((i / steps) * 100));
        if (i === steps) {
          setPhase('done');
          toast.success(t('scr.admin-backup.toast.ready'), { description: fileName });
        }
      }, i * TICK_MS);
    }
  };

  return (
    <Card title={t('scr.admin-backup.backup.title')} subtitle={t('scr.admin-backup.backup.subtitle')} headingLevel={2}>
      <div className="grid grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] gap-8">
        <section aria-labelledby="db-summary" className="flex flex-col gap-3">
          <h3 id="db-summary" className="text-md font-semibold text-heading">
            {t('scr.admin-backup.summary.title')}
          </h3>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-px overflow-hidden rounded-md border border-hairline bg-hairline">
            {entities.map((e) => (
              <div key={e.file} className="flex items-center justify-between gap-3 bg-surface px-3 py-2.5">
                <dt className="text-md text-ink">{t(entityKey(e.file))}</dt>
                <dd className="text-md font-semibold text-heading tabular-nums">{n(e.count)}</dd>
              </div>
            ))}
            <div className="flex items-center justify-between gap-3 bg-sunken px-3 py-2.5">
              <dt className="text-md font-semibold text-heading">{t('scr.admin-backup.summary.total')}</dt>
              <dd className="text-md font-bold text-heading tabular-nums">{n(total)}</dd>
            </div>
          </dl>
          <p className="text-xs text-muted">{t('scr.admin-backup.summary.auditNote')}</p>
        </section>

        <section aria-labelledby="dl-title" className="flex flex-col gap-3 rounded-lg border border-hairline bg-sunken p-4">
          <h3 id="dl-title" className="text-md font-semibold text-heading">
            {t('scr.admin-backup.download.title')}
          </h3>
          <dl className="flex flex-col gap-1.5 text-sm">
            <div className="flex flex-col gap-0.5">
              <dt className="text-muted">{t('scr.admin-backup.download.fileName')}</dt>
              <dd className="min-w-0">
                <Mono wrap data-testid="backup-filename">
                  {fileName}
                </Mono>
              </dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-muted">{t('scr.admin-backup.download.size')}</dt>
              <dd className="text-ink tabular-nums">{t('scr.admin-backup.download.estimate', { size: fmt.bytes(last?.sizeBytes ?? 0) })}</dd>
            </div>
          </dl>

          {phase === 'preparing' && <ProgressBar value={progress} label={t('scr.admin-backup.download.preparing')} showValue />}
          {phase === 'done' && (
            <Banner tone="success" title={t('scr.admin-backup.download.done')}>
              <span className="text-sm">{t('scr.admin-backup.download.doneHint')}</span>
            </Banner>
          )}

          <Button
            id="backup-download"
            variant="primary"
            loading={phase === 'preparing'}
            iconStart={<GIcon name="download" size={16} />}
            onClick={prepare}
          >
            {phase === 'preparing' ? t('scr.admin-backup.download.preparing') : phase === 'done' ? t('scr.admin-backup.download.again') : t('scr.admin-backup.download.action')}
          </Button>

          {last && (
            <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
              <GIcon name="history" size={14} />
              <span>{t('scr.admin-backup.last', { when: fmt.dateTime(last.createdAt), who: last.createdBy, size: fmt.bytes(last.sizeBytes) })}</span>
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

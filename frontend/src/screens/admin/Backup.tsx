import { useMemo } from 'react';
import { useI18n } from '../../i18n';
import { Card, Skeleton } from '../../kit/data';
import { PageLayout } from '../_layouts';
import { StateGate, useScreenState } from '../_lib';
import { useRetry } from '../governance/_parts/common/hooks';
import { BACKUP_ENTITIES } from '../../mocks/ext-governance-admin';
import { AdminGate } from './_parts/AdminGate';
import { BackupPanel } from './_parts/BackupPanel';
import { RestorePanel } from './_parts/RestorePanel';

export function Backup() {
  return (
    <AdminGate>
      <BackupScreen />
    </AdminGate>
  );
}

function BackupSkeleton({ label }: { label: string }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} data-testid="state-loading" className="flex flex-col gap-5">
      <Card>
        <div aria-hidden="true" className="grid grid-cols-[1.3fr_1fr] gap-8">
          <div className="flex flex-col gap-3">
            <Skeleton className="h-4 w-1/3" />
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-8 w-full" />
            ))}
          </div>
          <Skeleton className="h-44 w-full" />
        </div>
      </Card>
      <Skeleton className="h-64 w-full" />
      <span className="sr-only">{label}</span>
    </div>
  );
}

function BackupScreen() {
  const { t } = useI18n();
  const { state } = useScreenState();
  const retry = useRetry();
  // The mock "empty" state is an empty database: the backup still works, every count is zero.
  const entities = useMemo(() => (state === 'empty' ? BACKUP_ENTITIES.map((e) => ({ ...e, count: 0 })) : BACKUP_ENTITIES), [state]);
  return (
    <PageLayout width="default" description={t('scr.admin-backup.description')}>
      <StateGate onRetry={retry} empty={false} skeleton={<BackupSkeleton label={t('scr.state.loading')} />}>
        <div className="flex flex-col gap-6" key={state}>
          <BackupPanel entities={entities} />
          <RestorePanel />
        </div>
      </StateGate>
    </PageLayout>
  );
}

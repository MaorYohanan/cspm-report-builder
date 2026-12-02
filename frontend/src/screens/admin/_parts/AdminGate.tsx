import type { ReactNode } from 'react';
import { useI18n } from '../../../i18n';
import { PageLayout } from '../../_layouts';
import { useScreenState } from '../../_lib';
import { AccessDeniedCard } from '../../auth/_parts/AccessDeniedCard';
import { TableSkeleton } from '../../governance/_parts/common/ManageTable';

/**
 * Admin screens render the access-denied pattern (inside the app shell, no header actions) for every non-admin role,
 * including the read-only state which implies the viewer role. The real server answers 403 on these routes anyway.
 *
 * Live: until /api/me answers the role is closed, which would flash "access denied" at an admin, so the gate shows a skeleton
 * (`skeleton` / `description` of the screen when given) until the session is known.
 */
export function AdminGate({ children, skeleton, description }: { children: ReactNode; skeleton?: ReactNode; description?: string }) {
  const { isAdmin, sessionStatus } = useScreenState();
  const { t } = useI18n();
  if (sessionStatus === 'loading') {
    return (
      <PageLayout width="default" description={description}>
        {skeleton ?? <TableSkeleton rows={7} cols={4} label={t('scr.state.loading')} />}
      </PageLayout>
    );
  }
  if (!isAdmin) {
    return (
      <PageLayout header={false} width="narrow">
        <AccessDeniedCard variant="inline" />
      </PageLayout>
    );
  }
  return <>{children}</>;
}

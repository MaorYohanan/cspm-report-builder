import type { ReactNode } from 'react';
import { PageLayout } from '../../_layouts';
import { useScreenState } from '../../_lib';
import { AccessDeniedCard } from '../../auth/_parts/AccessDeniedCard';

/**
 * Admin screens render the access-denied pattern (inside the app shell, no header actions) for every non-admin role,
 * including the read-only state which implies the viewer role. The real server answers 403 on these routes anyway.
 */
export function AdminGate({ children }: { children: ReactNode }) {
  const { isAdmin } = useScreenState();
  if (!isAdmin) {
    return (
      <PageLayout header={false} width="narrow">
        <AccessDeniedCard variant="inline" />
      </PageLayout>
    );
  }
  return <>{children}</>;
}

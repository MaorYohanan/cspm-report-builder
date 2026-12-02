import { useDataMode } from '../api/dataMode';
import { useSession } from '../api/session';
import { useI18n } from '../i18n';
import { Banner } from '../kit/data';
import { Button } from '../kit/forms';

/**
 * Live mode only: the session request (GET /api/me) failed, so nothing about the user or the data can be trusted.
 * Say so plainly instead of silently falling back to a read-only look (which reads as "you are a viewer").
 * Mock mode never renders it.
 */
export function BackendUnreachableBanner() {
  const { t } = useI18n();
  const mode = useDataMode();
  const session = useSession();
  if (mode !== 'live' || session.status !== 'error') return null;
  return (
    <div data-testid="backend-unreachable">
      <Banner
        tone="danger"
        title={t('scr.session.offline.title')}
        action={
          <Button size="sm" variant="secondary" onClick={session.refetch}>
            {t('scr.session.offline.retry')}
          </Button>
        }
      >
        {t('scr.session.offline.body')}
      </Banner>
    </div>
  );
}

import { useI18n } from '../../i18n';
import { Banner } from '../../kit/data';
import { Button } from '../../kit/forms';

/**
 * Contextual clean-up suggestion, shown only while stale entries exist (and the user can write). It never removes
 * anything: "Review" lets the screen apply the Stale filter, select them and focus the bulk bar for a deliberate decision.
 */
export function StaleCleanupBanner({ count, onReview, onDismiss }: { count: number; onReview: () => void; onDismiss: () => void }) {
  const { t, tp } = useI18n();
  if (count <= 0) return null;
  return (
    <Banner tone="warning" onDismiss={onDismiss} dismissLabel={t('scr.memory-ui.cleanup.dismiss')} action={<Button variant="secondary" size="sm" onClick={onReview}>{t('scr.memory-ui.cleanup.review')}</Button>}>
      <span data-testid="stale-cleanup-banner">
        <span className="font-semibold text-heading">{tp('scr.memory-ui.cleanup.text', count)}</span> <span className="text-muted">{t('scr.memory-ui.cleanup.hint')}</span>
      </span>
    </Banner>
  );
}

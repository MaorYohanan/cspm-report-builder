import { useI18n } from '../i18n';
import { Badge } from '../kit/data';

/** The one visible marker that a page of the live app still shows fixtures. Rendered once, by PageLayout. */
export function DemoDataChip() {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-2" data-testid="demo-data-chip">
      <Badge tone="warning" icon="info" title={t('scr.demo.chipHint')}>
        {t('scr.demo.chip')}
      </Badge>
      <span className="text-xs text-muted">{t('scr.demo.chipHint')}</span>
    </div>
  );
}

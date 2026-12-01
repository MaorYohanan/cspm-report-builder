import { useI18n } from '../../../i18n';
import { Badge, StateBadge } from '../../../kit/data';
import type { MemoryEntry } from '../../../mocks';
import { memoryKind } from '../../../mocks/ext-products';
import { Icon } from '../../../kit/layout';

/** kind of the entry as the kit StateBadge (exclude, acknowledge, temporary). */
export function KindBadge({ source }: { source: MemoryEntry['source'] }) {
  const kind = memoryKind(source);
  return <StateBadge state={kind === 'exclude' ? 'excluded' : kind === 'acknowledge' ? 'acknowledged' : 'temporary'} />;
}

/** Status chips: active / stale / temporary-consumed, plus loosely-matched when it applies. Never colour-only. */
export function StatusChips({ entry, stacked }: { entry: MemoryEntry; stacked?: boolean }) {
  const { t } = useI18n();
  return (
    <span className={stacked ? 'flex flex-col items-start gap-1' : 'flex flex-wrap items-center gap-1.5'}>
      {entry.status === 'active' && (
        <Badge tone="success" icon="check-circle">
          {t('scr.product-memory.status.active')}
        </Badge>
      )}
      {entry.status === 'stale' && (
        <Badge tone="warning" icon="clock" title={t('scr.product-memory.status.staleHint')}>
          {t('scr.product-memory.status.stale')}
        </Badge>
      )}
      {entry.status === 'tempConsumed' && (
        <Badge tone="neutral" icon="hourglass" title={t('scr.product-memory.status.consumedHint')}>
          {t('scr.product-memory.status.tempConsumed')}
        </Badge>
      )}
      {entry.looseMatch && (
        <Badge tone="warning" icon="link" title={t('scr.product-memory.status.looseHint')}>
          {t('scr.product-memory.status.loose')}
        </Badge>
      )}
    </span>
  );
}

/** Impact sentence of removing/expiring an entry (shown in the confirm and the drawer). */
export function ImpactNote({ entry }: { entry: MemoryEntry }) {
  const { t } = useI18n();
  const kind = memoryKind(entry.source);
  return (
    <p className="flex items-start gap-2 text-sm text-muted">
      <Icon name="info" width={15} height={15} className="mt-0.5" />
      {entry.status === 'tempConsumed' ? t('scr.product-memory.impact.consumed') : t(`scr.product-memory.impact.${kind}`)}
    </p>
  );
}

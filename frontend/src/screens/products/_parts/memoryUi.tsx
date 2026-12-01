import { useI18n } from '../../../i18n';
import { Badge, StateBadge } from '../../../kit/data';
import { Icon } from '../../../kit/layout';
import { memoryKind } from '../../../lib/memoryKinds';
import type { MemoryEntry } from '../../../mocks';

/** Kind of the entry (exclude, acknowledge, temporary as the kit StateBadge; dropped as a neutral badge). Never colour-only. */
export function KindBadge({ source }: { source: MemoryEntry['source'] }) {
  const { t } = useI18n();
  const kind = memoryKind(source);
  if (kind === 'dropped') return <Badge tone="neutral" icon="x-circle">{t('scr.product-memory.kind.dropped')}</Badge>;
  return <StateBadge state={kind === 'exclude' ? 'excluded' : kind === 'acknowledge' ? 'acknowledged' : 'temporary'} />;
}

/** Impact sentence of removing an entry (shown in the drawer). */
export function ImpactNote({ entry }: { entry: MemoryEntry }) {
  const { t } = useI18n();
  return (
    <p className="flex items-start gap-2 text-sm text-muted">
      <Icon name="info" width={15} height={15} className="mt-0.5" />
      {t(`scr.product-memory.impact.${memoryKind(entry.source)}`)}
    </p>
  );
}

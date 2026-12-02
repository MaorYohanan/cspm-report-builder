import { useI18n } from '../../../i18n';
import { Badge, Banner, KeyValueList } from '../../../kit/data';
import { Button } from '../../../kit/forms';
import { Drawer } from '../../../kit/overlays';
import { memoryKind } from '../../../lib/memoryKinds';
import type { MemoryEntry } from '../../../mocks';
import { memoryTitle } from '../../../mocks/ext-products';
import { GIcon } from './common/GIcon';
import { Mono, ProductLink } from './common/bits';

/** Kind badge of a memory entry (never colour only: icon + text). `dropped` is neutral. */
export function MemoryKindBadge({ source }: { source: MemoryEntry['source'] }) {
  const { t } = useI18n();
  const kind = memoryKind(source);
  const label = t(`scr.product-memory.kind.${kind}`);
  if (kind === 'exclude') return <Badge tone="success" dot>{label}</Badge>;
  if (kind === 'acknowledge') return <Badge tone="info" icon="check-circle">{label}</Badge>;
  if (kind === 'temporary') return <Badge tone="accent" icon="hourglass">{label}</Badge>;
  return <Badge tone="neutral" icon="x-circle">{label}</Badge>;
}

export interface MemoryDrawerProps {
  entry: MemoryEntry | null;
  onClose: () => void;
  canWrite: boolean;
  onRemove: (entry: MemoryEntry) => void;
  /** Name of the entry's product (live: from the product list). Without it the mock catalogue, then the id, is used. */
  productName?: string | undefined;
}

export function MemoryDrawer({ entry, onClose, canWrite, onRemove, productName }: MemoryDrawerProps) {
  const { t } = useI18n();

  return (
    <Drawer
      open={entry !== null}
      onOpenChange={(o) => !o && onClose()}
      title={t('scr.gov-memory.drawer.title')}
      description={entry ? <span dir="auto">{memoryTitle(entry)}</span> : undefined}
      headerExtra={entry ? <MemoryKindBadge source={entry.source} /> : undefined}
      footer={
        entry && (
          <>
            {canWrite && (
              <Button variant="danger" iconStart={<GIcon name="trash" size={16} />} onClick={() => onRemove(entry)}>
                {t('scr.gov-memory.drawer.remove')}
              </Button>
            )}
            <Button variant="ghost" onClick={onClose}>
              {t('scr.ga.close')}
            </Button>
          </>
        )
      }
    >
      {entry && (
        <div className="flex flex-col gap-6">
          <Banner tone="info">{t(`scr.gov-memory.explain.${memoryKind(entry.source)}`)}</Banner>

          <section aria-labelledby="mem-details" className="flex flex-col gap-2">
            <h3 id="mem-details" className="text-sm font-semibold text-muted">
              {t('scr.ga.details')}
            </h3>
            <KeyValueList
              items={[
                { key: 'product', label: t('scr.gov-memory.col.product'), value: <ProductLink id={entry.productId} name={productName} /> },
                { key: 'sub', label: t('scr.gov-memory.drawer.subscription'), value: entry.subscription, mono: true },
                { key: 'kind', label: t('scr.gov-memory.col.kind'), value: t(`scr.product-memory.kind.${memoryKind(entry.source)}`) },
                { key: 'source', label: t('scr.gov-memory.col.source'), value: t(`scr.gov-memory.source.${entry.source}`) },
                ...(entry.ruleKey ? [{ key: 'ruleKey', label: t('scr.gov-memory.drawer.ruleKey'), value: <Mono wrap>{entry.ruleKey}</Mono> }] : []),
                { key: 'reason', label: t('scr.gov-memory.drawer.reason'), value: entry.reason || t('scr.gov-memory.drawer.noReason') },
              ]}
            />
          </section>
        </div>
      )}
    </Drawer>
  );
}

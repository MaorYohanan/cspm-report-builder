import { useI18n } from '../../../i18n';
import { IdPill, KeyValueList } from '../../../kit/data';
import { Button } from '../../../kit/forms';
import { Drawer } from '../../../kit/overlays';
import { memoryHistory, memoryKind, memoryTitle } from '../../../mocks/ext-products';
import type { MemoryEntry } from '../../../mocks';
import { SOURCE_KEY } from './helpers';
import { ImpactNote, KindBadge, StatusChips } from './memoryUi';

export interface MemoryActions {
  canWrite: boolean;
  onEdit: (e: MemoryEntry) => void;
  onReview: (e: MemoryEntry) => void;
  onRemove: (e: MemoryEntry) => void;
}

/** Detail drawer of one Product Memory entry: facts, carry-forward effect, history and the row actions. */
export function MemoryDrawer({ entry, onClose, actions }: { entry: MemoryEntry | null; onClose: () => void; actions: MemoryActions }) {
  const { t, date } = useI18n();
  if (!entry) return null;
  const history = memoryHistory(entry);
  return (
    <Drawer
      open
      onOpenChange={(o) => !o && onClose()}
      size="md"
      title={t('scr.product-memory.drawer.title')}
      headerExtra={<IdPill>{entry.id}</IdPill>}
      description={<span dir="auto">{memoryTitle(entry)}</span>}
      footer={
        actions.canWrite ? (
          <>
            {entry.looseMatch && (
              <Button variant="primary" onClick={() => actions.onReview(entry)}>
                {t('scr.product-memory.action.review')}
              </Button>
            )}
            <Button variant="secondary" onClick={() => actions.onEdit(entry)}>
              {t('scr.product-memory.action.edit')}
            </Button>
            <Button variant="danger" className="ms-auto" onClick={() => actions.onRemove(entry)}>
              {t('scr.product-memory.action.remove')}
            </Button>
          </>
        ) : undefined
      }
    >
      <div className="flex flex-col gap-6">
        <div className="flex flex-wrap items-center gap-2">
          <KindBadge source={entry.source} />
          <StatusChips entry={entry} />
        </div>
        <KeyValueList
          items={[
            { key: 'rule', label: t('scr.product-memory.col.ruleKey'), value: entry.ruleKey, mono: true },
            { key: 'sub', label: t('scr.product-memory.col.subscription'), value: entry.subscription, mono: true },
            { key: 'kind', label: t('scr.product-memory.col.kind'), value: t(`scr.product-memory.kind.${memoryKind(entry.source)}`) },
            { key: 'source', label: t('scr.product-memory.col.source'), value: t(SOURCE_KEY[entry.source]) },
            { key: 'reason', label: t('scr.product-memory.col.reason'), value: entry.reason || t('scr.product-memory.noReason') },
            { key: 'last', label: t('scr.product-memory.col.lastSeen'), value: entry.lastSeen ? date(entry.lastSeen) : t('scr.product-memory.never') },
            { key: 'created', label: t('scr.product-memory.col.created'), value: `${date(entry.createdAt)} · ${entry.createdBy}` },
          ]}
        />
        <ImpactNote entry={entry} />
        <section aria-labelledby="mem-history">
          <h3 id="mem-history" className="mb-3 text-lg font-semibold text-heading">
            {t('scr.product-memory.drawer.history')}
          </h3>
          <ol className="flex flex-col gap-3 border-s border-hairline-strong ps-5">
            {history.map((h) => (
              <li key={h.id} className="relative">
                <span aria-hidden="true" className="absolute top-1.5 -start-[26px] size-2.5 rounded-pill bg-accent ring-4 ring-surface" />
                <p className="text-md text-ink">{t(`scr.product-memory.event.${h.kind}`)}</p>
                <p className="text-xs text-muted">
                  {date(h.at)}
                  {h.by ? ` · ${h.by}` : ''}
                </p>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </Drawer>
  );
}

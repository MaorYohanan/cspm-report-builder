import { useDataMode } from '../../../api/dataMode';
import type { MemoryEntryLive } from '../../../api/domain';
import { useI18n } from '../../../i18n';
import { IdPill, KeyValueList } from '../../../kit/data';
import { Button } from '../../../kit/forms';
import { Drawer } from '../../../kit/overlays';
import { memoryKind } from '../../../lib/memoryKinds';
import { memoryTitle } from '../../../mocks/ext-products';
import { SOURCE_KEY } from './helpers';
import { ImpactNote, KindBadge } from './memoryUi';

export interface MemoryActions {
  canWrite: boolean;
  onEdit: (e: MemoryEntryLive) => void;
  onRemove: (e: MemoryEntryLive) => void;
}

/** Detail drawer of one Product Memory entry: facts, carry-forward effect and the row actions. */
export function MemoryDrawer({ entry, onClose, actions }: { entry: MemoryEntryLive | null; onClose: () => void; actions: MemoryActions }) {
  const { t } = useI18n();
  // The live id is the server key `subscription::title`, which only repeats what the drawer already shows.
  const showId = useDataMode() !== 'live';
  if (!entry) return null;
  return (
    <Drawer
      open
      onOpenChange={(o) => !o && onClose()}
      size="md"
      title={t('scr.product-memory.drawer.title')}
      {...(showId ? { headerExtra: <IdPill>{entry.id}</IdPill> } : {})}
      description={<span dir="auto">{memoryTitle(entry)}</span>}
      footer={
        actions.canWrite ? (
          <>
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
        </div>
        <KeyValueList
          items={[
            ...(entry.ruleKey ? [{ key: 'rule', label: t('scr.product-memory.col.ruleKey'), value: entry.ruleKey, mono: true }] : []),
            { key: 'sub', label: t('scr.product-memory.col.subscription'), value: entry.subscription, mono: true },
            { key: 'kind', label: t('scr.product-memory.col.kind'), value: t(`scr.product-memory.kind.${memoryKind(entry.source)}`) },
            { key: 'source', label: t('scr.product-memory.col.source'), value: t(SOURCE_KEY[entry.source]) },
            { key: 'reason', label: t('scr.product-memory.col.reason'), value: entry.reason || t('scr.product-memory.noReason') },
          ]}
        />
        <ImpactNote entry={entry} />
        {entry.ruleKey && <p className="text-sm text-muted">{t('scr.product-memory.impact.sweep')}</p>}
      </div>
    </Drawer>
  );
}

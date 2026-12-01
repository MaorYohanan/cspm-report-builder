import type { ReactNode } from 'react';
import { useI18n, type MessageKey } from '../../../i18n';
import { Badge, Banner, KeyValueList, StateBadge } from '../../../kit/data';
import { Button } from '../../../kit/forms';
import { Drawer } from '../../../kit/overlays';
import { type MemoryEntry, type MemoryStatus } from '../../../mocks';
import { memoryHistory } from '../../../mocks/ext-governance-admin';
import { GIcon } from './common/GIcon';
import { Mono, ProductLink } from './common/bits';
import { useFmt } from './common/format';

/** Status badge of a memory entry (never colour only: icon + text). */
export function MemoryStatusBadge({ status }: { status: MemoryStatus }) {
  const { t } = useI18n();
  if (status === 'active') return <Badge tone="success" dot>{t('scr.gov-memory.status.active')}</Badge>;
  if (status === 'stale') return <Badge tone="warning" icon="clock">{t('scr.gov-memory.status.stale')}</Badge>;
  return <Badge tone="accent" icon="hourglass">{t('scr.gov-memory.status.tempConsumed')}</Badge>;
}

export interface MemoryDrawerProps {
  entry: MemoryEntry | null;
  onClose: () => void;
  canWrite: boolean;
  onRemove: (entry: MemoryEntry) => void;
}

export function MemoryDrawer({ entry, onClose, canWrite, onRemove }: MemoryDrawerProps) {
  const { t } = useI18n();
  const fmt = useFmt();
  const history = entry ? memoryHistory(entry) : [];
  const explain: ReactNode = entry ? (
    <div className="flex flex-col gap-3">
      <Banner tone="info">{t(`scr.gov-memory.explain.${entry.status}` as MessageKey)}</Banner>
      {entry.looseMatch && <Banner tone="warning">{t('scr.gov-memory.explain.loose')}</Banner>}
    </div>
  ) : null;

  return (
    <Drawer
      open={entry !== null}
      onOpenChange={(o) => !o && onClose()}
      title={t('scr.gov-memory.drawer.title')}
      description={entry ? <Mono className="text-xs">{entry.id}</Mono> : undefined}
      headerExtra={entry ? <MemoryStatusBadge status={entry.status} /> : undefined}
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
          <section aria-labelledby="mem-key" className="flex flex-col gap-2">
            <h3 id="mem-key" className="text-sm font-semibold text-muted">
              {t('scr.gov-memory.drawer.ruleKey')}
            </h3>
            <p className="rounded-md border border-hairline bg-sunken px-3 py-2">
              <Mono wrap>{entry.ruleKey}</Mono>
            </p>
            <p className="flex flex-wrap items-center gap-2">{entry.looseMatch && <StateBadge state="looseMatch" />}</p>
          </section>

          {explain}

          <section aria-labelledby="mem-details" className="flex flex-col gap-2">
            <h3 id="mem-details" className="text-sm font-semibold text-muted">
              {t('scr.ga.details')}
            </h3>
            <KeyValueList
              items={[
                { key: 'product', label: t('scr.gov-memory.col.product'), value: <ProductLink id={entry.productId} /> },
                { key: 'sub', label: t('scr.gov-memory.drawer.subscription'), value: entry.subscription, mono: true },
                { key: 'source', label: t('scr.gov-memory.col.source'), value: t(`scr.gov-memory.source.${entry.source}` as MessageKey) },
                { key: 'reason', label: t('scr.gov-memory.drawer.reason'), value: entry.reason },
                { key: 'created', label: t('scr.gov-memory.col.created'), value: `${entry.createdBy} · ${fmt.date(entry.createdAt)}` },
                { key: 'seen', label: t('scr.gov-memory.col.lastSeen'), value: entry.lastSeen ? fmt.date(entry.lastSeen) : t('scr.gov-memory.never') },
              ]}
            />
          </section>

          <section aria-labelledby="mem-history" className="flex flex-col gap-3">
            <h3 id="mem-history" className="text-sm font-semibold text-muted">
              {t('scr.gov-memory.drawer.history')}
            </h3>
            <ol className="flex flex-col">
              {history.map((h, i) => (
                <li key={`${h.kind}-${h.at}`} className="relative flex gap-3 pb-4 last:pb-0">
                  {i < history.length - 1 && <span aria-hidden="true" className="absolute start-[11px] top-6 bottom-0 w-px bg-hairline-strong" />}
                  <span aria-hidden="true" className="relative z-base grid size-6 shrink-0 place-items-center rounded-pill border border-hairline-strong bg-surface text-muted">
                    <GIcon name={h.kind === 'created' ? 'plus' : h.kind === 'stale' ? 'clock' : h.kind === 'consumed' ? 'hourglass' : h.kind === 'looseMatched' ? 'link' : 'check'} size={13} />
                  </span>
                  <div className="flex min-w-0 flex-col">
                    <span className="text-md font-medium text-heading">{t(`scr.gov-memory.history.${h.kind}` as MessageKey, { version: h.version ?? '' })}</span>
                    <span className="text-xs text-muted">
                      {fmt.date(h.at)}
                      {h.by ? ` · ${h.by}` : ''}
                    </span>
                  </div>
                </li>
              ))}
            </ol>
          </section>

        </div>
      )}
    </Drawer>
  );
}

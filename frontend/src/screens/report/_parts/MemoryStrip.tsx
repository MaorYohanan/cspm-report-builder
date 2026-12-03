import { useState } from 'react';
import { useDataMode } from '../../../api/dataMode';
import { messageKeyOf } from '../../../api/errorMessages';
import { useApiClient } from '../../../api/queryClient';
import { invalidate } from '../../../api/queryKeys';
import { asStaleEntry, dropStaleEntry, type StaleEntry } from '../../../data/report/memorySync';
import { useReportDoc, useReportDocStore } from '../../../data/report/hooks';
import { useReportPorts } from '../../../data/report/ports';
import { useI18n, type MessageKey } from '../../../i18n';
import { Icon } from '../../../kit/layout';
import { toast } from '../../../kit/overlays';
import { useScreenState } from '../../_lib';
import { MemoryNotice } from './ListChrome';
import { usePendingMemory } from './useMemorySync';

export interface MemoryStripProps {
  /** Findings restored from Product Memory that are still waiting for a decision. */
  count: number;
  /** The list is currently narrowed to those findings. */
  loose: boolean;
  /** Dismissed for this session (owned by the workspace so a view change does not bring the notice back). */
  hidden: boolean;
  onToggleLoose: () => void;
  onDismiss: () => void;
}

/**
 * Package D seam: the memory notices under the list, most urgent first:
 *  1. "N memory entries not saved - retry": the persisted queue of writes that hit a 429 / 403 / network failure (not dismissible: it is data at risk);
 *  2. the stale-memory strip: remembered entries that matched nothing in the last import, each with "remove from memory";
 *  3. the loose-match notice (dismissing it hides it for the rest of the session).
 */
export function MemoryStrip({ count, loose, hidden, onToggleLoose, onDismiss }: MemoryStripProps) {
  const { canWrite } = useScreenState();
  return (
    <>
      <PendingBanner canWrite={canWrite} />
      <StaleMemoryStrip canWrite={canWrite} />
      {count > 0 && !hidden && <MemoryNotice count={count} loose={loose} onToggleLoose={onToggleLoose} onDismiss={onDismiss} />}
    </>
  );
}

function PendingBanner({ canWrite }: { canWrite: boolean }) {
  const { t, tp } = useI18n();
  const { pending, retrying, retry } = usePendingMemory(canWrite);
  if (pending.length === 0) return null;
  return (
    <div role="alert" data-testid="memory-pending" className="flex shrink-0 items-center gap-3 border-t border-warning-border bg-warning-tint px-4 py-2 text-sm text-ink">
      <Icon name="alert-triangle" width={16} height={16} className="shrink-0 text-warning" />
      <div className="min-w-0 flex-1">
        <p className="font-medium text-heading">{tp('scr.report-live-d.pending.title', pending.length)}</p>
        <p className="text-muted">{t('scr.report-live-d.pending.hint')}</p>
      </div>
      {canWrite && (
        <button type="button" disabled={retrying} onClick={() => void retry()} className="kit-focus shrink-0 rounded-sm font-medium whitespace-nowrap text-accent underline underline-offset-2 disabled:opacity-60">
          {retrying ? t('scr.report-live-d.pending.retrying') : t('scr.report-live-d.pending.retry')}
        </button>
      )}
    </div>
  );
}

const SOURCE_LABEL: Record<string, MessageKey> = {
  excepted: 'scr.report-live-d.stale.source.excepted',
  deleted: 'scr.report-live-d.stale.source.deleted',
  temp_excepted: 'scr.report-live-d.stale.source.temp',
  acknowledged: 'scr.report-live-d.stale.source.acknowledged',
};

function StaleMemoryStrip({ canWrite }: { canWrite: boolean }) {
  const { t, tp } = useI18n();
  const live = useDataMode() === 'live';
  const store = useReportDocStore();
  const ports = useReportPorts();
  const qc = useApiClient();
  const unmatched = useReportDoc((s) => s.ctx.unmatchedMemory);
  const fallbackProduct = useReportDoc((s) => s.ctx.productId);
  const [dismissed, setDismissed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const rows = (unmatched?.entries ?? []).map(asStaleEntry).filter((r): r is StaleEntry => r !== null);
  const scopeProduct = (unmatched?.scope as { productId?: unknown } | null | undefined)?.productId;
  const productId = typeof scopeProduct === 'string' && scopeProduct ? scopeProduct : fallbackProduct;
  if (!live || rows.length === 0 || dismissed) return null;
  const canDrop = canWrite && !!productId;

  const drop = async (row: StaleEntry) => {
    if (!productId) return;
    const key = `${row.subscription ?? ''}::${row.title ?? ''}`;
    setBusy(key);
    setError('');
    try {
      const out = await dropStaleEntry(store, ports.memory, productId, row);
      void invalidate.memoryChanged(qc, productId);
      if (out) {
        const text = t('scr.report-live-d.stale.dropFailed', { error: t(messageKeyOf(out.error)) });
        setError(text);
        toast.error(text);
      }
    } finally {
      setBusy(null);
    }
  };

  return (
    <section aria-labelledby="memory-stale-title" data-testid="memory-stale" className="shrink-0 border-t border-warning-border bg-warning-tint px-4 py-2 text-sm text-ink">
      <div className="flex items-center gap-3">
        <Icon name="alert-triangle" width={16} height={16} className="shrink-0 text-warning" />
        <h3 id="memory-stale-title" dir="auto" className="min-w-0 flex-1 font-medium text-heading">
          {tp('scr.report-live-d.stale.title', rows.length)}
        </h3>
        <button type="button" onClick={() => setDismissed(true)} aria-label={t('common.close')} className="kit-focus grid size-6 shrink-0 place-items-center rounded-sm text-muted hover:bg-hover">
          <Icon name="x" width={14} height={14} />
        </button>
      </div>
      <p dir="auto" className="mt-1 text-muted">
        {t('scr.report-live-d.stale.hint')}
      </p>
      <ul className="mt-2 flex max-h-40 flex-col gap-1.5 overflow-auto">
        {rows.map((row) => {
          const key = `${row.subscription ?? ''}::${row.title ?? ''}`;
          const label = SOURCE_LABEL[row.source ?? ''];
          return (
            <li key={key} data-testid="memory-stale-row" className="flex items-center gap-2">
              {label && <span className="shrink-0 rounded-sm bg-sunken px-1.5 py-0.5 text-xs font-medium text-muted">{t(label)}</span>}
              <span className="min-w-0 flex-1">
                <bdi dir="ltr" className="font-mono text-xs text-muted">
                  {row.subscription}
                </bdi>{' '}
                <strong dir="auto" className="font-medium text-heading">
                  {row.title}
                </strong>
                {row.reason ? <span dir="auto" className="text-muted"> — {row.reason}</span> : null}
              </span>
              {canDrop && (
                <button
                  type="button"
                  disabled={busy !== null}
                  aria-label={t('scr.report-live-d.stale.dropAria', { title: row.title ?? '' })}
                  onClick={() => void drop(row)}
                  className="kit-focus shrink-0 rounded-sm font-medium whitespace-nowrap text-accent underline underline-offset-2 disabled:opacity-60"
                >
                  {t('scr.report-live-d.stale.drop')}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {error && (
        <p role="alert" className="mt-1 text-danger">
          {error}
        </p>
      )}
    </section>
  );
}

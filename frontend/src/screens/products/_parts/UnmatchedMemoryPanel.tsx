import { useRef, useState } from 'react';
import { useI18n } from '../../../i18n';
import { Banner } from '../../../kit/data';
import { Button } from '../../../kit/forms';
import { toast } from '../../../kit/overlays';
import type { MemoryEntry } from '../../../mocks';
import { memoryTitle } from '../../../mocks/ext-products';
import { SOURCE_KEY } from './helpers';
import { useProductsStore } from './store';
import { useDropMemoryEntry } from './useDropMemoryEntry';

interface Props {
  /** The scan whose `_unmatched_memory` is shown. */
  scanId: string;
  canWrite: boolean;
  /** Date of that scan, shown when the panel lives outside the scan result (the Memory tab). */
  scanDate?: string | undefined;
}

/**
 * Memory entries that matched no finding at scan time (legacy "unmatched memory" panel, BL-24): count, per-entry source /
 * subscription / title / reason, "remove from memory" for editors (per-entry error text), dismiss. The list comes from the scan
 * result only; the Memory tab shows the latest scan's list as its persisted replacement.
 */
export function UnmatchedMemoryPanel({ scanId, canWrite, scanDate }: Props) {
  const { t, tp } = useI18n();
  const ids = useProductsStore((s) => s.unmatched[scanId]);
  const memory = useProductsStore((s) => s.memory);
  const drop = useDropMemoryEntry();
  const [dismissed, setDismissed] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const panelRef = useRef<HTMLElement>(null);

  const entries = (ids ?? []).map((id) => memory.find((m) => m.id === id)).filter((m): m is MemoryEntry => m !== undefined);
  if (entries.length === 0 || dismissed) return null;

  const remove = async (entry: MemoryEntry) => {
    setBusy(entry.id);
    setError('');
    const hadFocus = panelRef.current?.contains(document.activeElement) ?? false;
    try {
      await drop(entry);
      // The removed row took keyboard focus with it: park it on the heading so it is not lost to <body>.
      if (hadFocus) headingRef.current?.focus();
    } catch (e) {
      const text = t('scr.unmatched-memory.removeFailed', { err: e instanceof Error ? e.message : 'error' });
      setError(text);
      toast.error(text);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section ref={panelRef} aria-labelledby={`unmatched-title-${scanId}`} data-testid="unmatched-memory" className="flex flex-col gap-3 rounded-lg border border-warning-border bg-warning-tint px-4 py-3">
      <header className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 id={`unmatched-title-${scanId}`} ref={headingRef} tabIndex={-1} dir="auto" className="text-md font-semibold text-heading outline-none">
            {tp('scr.unmatched-memory.title', entries.length)}
          </h3>
          <p dir="auto" className="mt-0.5 text-sm text-ink">
            {t('scr.unmatched-memory.hint')}
            {scanDate ? ` ${t('scr.unmatched-memory.fromScan', { date: scanDate })}` : ''}
          </p>
        </div>
        <Button size="sm" variant="ghost" onClick={() => setDismissed(true)} aria-label={t('scr.unmatched-memory.dismiss')}>
          {t('scr.unmatched-memory.dismiss')}
        </Button>
      </header>
      <ul className="flex flex-col divide-y divide-warning-border rounded-md border border-warning-border bg-surface">
        {entries.map((e) => {
          const title = memoryTitle(e);
          return (
            <li key={e.id} data-testid={`unmatched-${e.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
              <span className="rounded-sm border border-hairline-strong bg-sunken px-1.5 py-px text-xs text-muted">{t(SOURCE_KEY[e.source])}</span>
              <span className="min-w-0 flex-1">
                <bdi dir="ltr" className="me-2 font-mono text-xs text-muted">
                  {e.subscription}
                </bdi>
                <strong dir="auto" className="font-semibold text-heading">
                  {title}
                </strong>
                {e.reason && (
                  <span dir="auto" className="text-muted">
                    {' '}
                    — {e.reason}
                  </span>
                )}
              </span>
              {canWrite && (
                <Button size="sm" variant="secondary" loading={busy === e.id} disabled={busy !== null && busy !== e.id} aria-label={t('scr.unmatched-memory.removeNamed', { title })} onClick={() => void remove(e)}>
                  {t('scr.unmatched-memory.remove')}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {error && <Banner tone="danger">{error}</Banner>}
      <p className="text-xs text-muted">{t('scr.unmatched-memory.sweep')}</p>
    </section>
  );
}

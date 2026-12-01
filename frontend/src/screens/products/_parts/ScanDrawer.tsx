import { useI18n } from '../../../i18n';
import { IdPill, KeyValueList } from '../../../kit/data';
import { Button } from '../../../kit/forms';
import { Drawer } from '../../../kit/overlays';
import type { ScanResult } from '../../../mocks';
import { ScanResultView, ScanStatusBadge } from './ScanResultView';
import { useProductsStore } from './store';

/** Result drawer of a history row: metadata, the full result view and "open the draft". */
export function ScanDrawer({ scan, onClose, onOpenDraft }: { scan: ScanResult | null; onClose: () => void; onOpenDraft: (version: string) => void }) {
  const { t, date } = useI18n();
  const subs = useProductsStore((s) => (scan ? s.scanSubs[scan.id] : undefined)) ?? [];
  if (!scan) return null;
  const when = (iso: string) => date(iso, { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <Drawer
      open
      onOpenChange={(o) => !o && onClose()}
      size="lg"
      title={t('scr.product-scans.drawer.title')}
      headerExtra={<ScanStatusBadge status={scan.status} />}
      description={<IdPill>{scan.id}</IdPill>}
      footer={
        scan.draftVersion ? (
          <Button variant="primary" onClick={() => onOpenDraft(scan.draftVersion ?? '')}>
            {t('scr.product-scans.modal.openDraft', { version: scan.draftVersion })}
          </Button>
        ) : (
          <p className="text-sm text-muted">{t('scr.product-scans.drawer.noDraft')}</p>
        )
      }
    >
      <div className="flex flex-col gap-5">
        <KeyValueList
          items={[
            { key: 'start', label: t('scr.product-scans.drawer.started'), value: when(scan.startedAt) },
            { key: 'end', label: t('scr.product-scans.drawer.finished'), value: scan.finishedAt ? when(scan.finishedAt) : t('scr.product-scans.drawer.notFinished') },
            { key: 'by', label: t('scr.product-scans.col.by'), value: scan.triggeredBy },
            { key: 'subs', label: t('scr.product-scans.col.subs'), value: subs.join(', '), mono: true },
          ]}
        />
        <ScanResultView scan={scan} />
      </div>
    </Drawer>
  );
}

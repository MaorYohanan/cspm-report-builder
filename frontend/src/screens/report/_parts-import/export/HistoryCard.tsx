import { useRef, useState } from 'react';
import { useI18n } from '../../../../i18n';
import { Card, EmptyState } from '../../../../kit/data';
import { Button } from '../../../../kit/forms';
import { AppLink, Icon } from '../../../../kit/layout';
import { confirm, toast } from '../../../../kit/overlays';
import { formatBytes } from '../shared/format';
import { Glyph } from '../shared/icons';
import { KindIcon } from '../shared/KindIcon';
import type { ExportEntry } from './model';

/**
 * PDF files the server stored for this product, linked to the Library. Only the PDF is written to `output/`, and the list
 * endpoint returns just name, type and size: no date, no countdown. Cleanup runs once, at server start.
 */
export function HistoryCard({ entries }: { entries: readonly ExportEntry[] }) {
  const { t, lang } = useI18n();
  const shown = entries.slice(0, 5);
  return (
    <Card
      title={t('scr.report-export.hist.title')}
      subtitle={t('scr.report-export.hist.subtitle')}
      actions={
        <AppLink to="/mock/library/files" className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">
          {t('scr.report-export.hist.open')}
          <Icon name="chevron" directional width={14} height={14} />
        </AppLink>
      }
    >
      {shown.length === 0 ? (
        <EmptyState compact icon="inbox" title={t('scr.report-export.hist.emptyTitle')} hint={t('scr.report-export.hist.emptyHint')} />
      ) : (
        <ul className="flex flex-col divide-y divide-hairline" aria-label={t('scr.report-export.hist.title')}>
          {shown.map((e) => (
            <li key={e.id} className="flex items-center gap-3 py-2.5">
              <KindIcon kind={e.kind} className="size-8" />
              <div className="min-w-0 flex-1">
                <p className="font-mono text-sm break-words text-ink" dir="ltr">
                  {e.name}
                </p>
                <p className="text-xs text-muted">
                  <bdi dir="ltr">{formatBytes(e.sizeBytes, lang)}</bdi>
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-muted" data-testid="hist-retention">
        {t('scr.report-export.hist.retention')}
      </p>
    </Card>
  );
}

/** A state id the way the server assigns it: `state_` + 12 lowercase hex characters (`uuid4().hex[:12]`). */
const stateName = (): string => `state_${Date.now().toString(16).padStart(12, '0').slice(-12)}.json`;

interface ServerCardProps {
  canWrite: boolean;
}

/** Save the report state on the server (the server names the file) and import a CSV into the report. Both need an editor. */
export function ServerCard({ canWrite }: ServerCardProps) {
  const { t } = useI18n();
  const csvRef = useRef<HTMLInputElement>(null);
  const [saving, setSaving] = useState(false);

  const saveToServer = () => {
    setSaving(true);
    window.setTimeout(() => {
      setSaving(false);
      toast.success(t('scr.report-export.srv.saved', { name: stateName() }));
    }, 800);
  };

  const onCsv = async (file: File | undefined) => {
    if (!file) return;
    const ok = await confirm({
      title: t('scr.report-export.srv.csvTitle'),
      message: [t('scr.report-export.srv.csvBody', { file: file.name }), t('scr.report-export.srv.csvHint')],
      confirmLabel: t('scr.report-export.srv.csvYes'),
    });
    if (ok) toast.success(t('scr.report-export.srv.csvDone', { file: file.name }));
  };

  return (
    <Card title={t('scr.report-export.srv.title')} subtitle={t('scr.report-export.srv.subtitle')}>
      <div className="flex flex-wrap items-center gap-3">
        <Button loading={saving} disabled={!canWrite} iconStart={<Glyph name="server" size={16} />} onClick={saveToServer}>
          {t('scr.report-export.srv.save')}
        </Button>
        <Button disabled={!canWrite} iconStart={<Glyph name="table" size={16} />} onClick={() => csvRef.current?.click()}>
          {t('scr.report-export.srv.importCsv')}
        </Button>
        <input
          ref={csvRef}
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          tabIndex={-1}
          aria-label={t('scr.report-export.srv.importCsv')}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            void onCsv(f);
          }}
        />
      </div>
      <p className="mt-3 text-xs text-muted">{t('scr.report-export.srv.saveHint')}</p>
      {!canWrite && <p className="mt-2 text-xs text-muted">{t('scr.report-export.viewerNote')}</p>}
    </Card>
  );
}

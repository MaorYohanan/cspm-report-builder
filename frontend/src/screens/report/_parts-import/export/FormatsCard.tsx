import { useRef, useState } from 'react';
import { useI18n, type MessageKey } from '../../../../i18n';
import { Card } from '../../../../kit/data';
import { Button } from '../../../../kit/forms';
import { Icon } from '../../../../kit/layout';
import { toast } from '../../../../kit/overlays';
import { REPORT, type LibraryKind } from '../../../../mocks';
import { KindIcon } from '../shared/KindIcon';
import type { ExportEntry } from './model';

interface Format {
  id: 'zip' | 'html' | 'xlsx' | 'csv' | 'json' | 'preview';
  kind: LibraryKind;
  file: string;
  title: MessageKey;
  hint: MessageKey;
}

const stem = `${REPORT.productId}-${REPORT.version}`;
const FORMATS: readonly Format[] = [
  { id: 'zip', kind: 'zip', file: `${stem}-bundle.zip`, title: 'scr.report-export.fmt.zip', hint: 'scr.report-export.fmt.zipHint' },
  { id: 'html', kind: 'html', file: `${stem}-interactive.html`, title: 'scr.report-export.fmt.html', hint: 'scr.report-export.fmt.htmlHint' },
  { id: 'xlsx', kind: 'xlsx', file: `${stem}-findings.xlsx`, title: 'scr.report-export.fmt.xlsx', hint: 'scr.report-export.fmt.xlsxHint' },
  { id: 'csv', kind: 'csv', file: `${stem}-findings.csv`, title: 'scr.report-export.fmt.csv', hint: 'scr.report-export.fmt.csvHint' },
  { id: 'json', kind: 'json', file: `${stem}-config.json`, title: 'scr.report-export.fmt.json', hint: 'scr.report-export.fmt.jsonHint' },
  { id: 'preview', kind: 'html', file: `${stem}-preview.html`, title: 'scr.report-export.fmt.preview', hint: 'scr.report-export.fmt.previewHint' },
];

const SIZES: Record<Format['id'], number> = { zip: 6_980_000, html: 912_000, xlsx: 188_000, csv: 64_000, json: 96_400, preview: 480_000 };
const DOWNLOAD_MS = 1100;

interface FormatsCardProps {
  disabled: boolean;
  canWrite: boolean;
  onGenerated: (entry: ExportEntry) => void;
}

/** Secondary formats: quieter than the PDF card. Each tile downloads (simulated), JSON can also be loaded back. */
export function FormatsCard({ disabled, canWrite, onGenerated }: FormatsCardProps) {
  const { t } = useI18n();
  const [busy, setBusy] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const fileRef = useRef<HTMLInputElement>(null);

  const download = (f: Format) => {
    setBusy(f.id);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setBusy(null);
      onGenerated({ id: `gen-${f.id}-${Date.now()}`, name: f.file, kind: f.kind, at: new Date().toISOString(), sizeBytes: SIZES[f.id], daysLeft: 30 });
      toast.success(t('scr.report-export.fmt.toast', { file: f.file }));
    }, DOWNLOAD_MS);
  };

  return (
    <Card title={t('scr.report-export.fmt.title')} subtitle={t('scr.report-export.fmt.subtitle')}>
      <ul className="grid grid-cols-3 gap-3">
        {FORMATS.map((f) => (
          <li key={f.id} className="flex flex-col gap-3 rounded-lg border border-hairline bg-surface p-3.5">
            <div className="flex items-start gap-3">
              <KindIcon kind={f.kind} />
              <div className="min-w-0">
                <p className="text-md font-semibold text-heading">{t(f.title)}</p>
                <p className="font-mono text-xs break-words text-muted" dir="ltr">
                  {f.file}
                </p>
              </div>
            </div>
            <p className="text-sm text-muted">{t(f.hint)}</p>
            <div className="mt-auto flex flex-wrap gap-2">
              <Button size="sm" disabled={disabled} loading={busy === f.id} iconStart={<Icon name="download" width={14} height={14} />} onClick={() => download(f)} aria-label={t('scr.report-export.fmt.downloadAria', { name: t(f.title) })}>
                {t('scr.report-export.fmt.download')}
              </Button>
              {f.id === 'json' && (
                <>
                  <Button size="sm" variant="ghost" disabled={!canWrite} onClick={() => fileRef.current?.click()}>
                    {t('scr.report-export.fmt.loadJson')}
                  </Button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".json,application/json"
                    className="sr-only"
                    tabIndex={-1}
                    aria-label={t('scr.report-export.fmt.loadJson')}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) toast.success(t('scr.report-export.fmt.loaded', { file: file.name }));
                      e.target.value = '';
                    }}
                  />
                </>
              )}
              {f.id === 'preview' && (
                <Button size="sm" variant="ghost" disabled={disabled} onClick={() => toast.info(t('scr.report-export.fmt.previewOpened'))}>
                  {t('scr.report-export.fmt.open')}
                </Button>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

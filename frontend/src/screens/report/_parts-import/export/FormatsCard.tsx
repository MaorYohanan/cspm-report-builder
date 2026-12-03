import { useMemo, useRef, useState } from 'react';
import { useI18n, type MessageKey } from '../../../../i18n';
import { Card } from '../../../../kit/data';
import { Button } from '../../../../kit/forms';
import { Icon } from '../../../../kit/layout';
import { confirm, toast } from '../../../../kit/overlays';
import type { LibraryKind } from '../../../../mocks';
import { useReportFacts } from '../../../_lib/useReportFacts';
import { KindIcon } from '../shared/KindIcon';
import { reportStem, type ExportErrorStatus } from './model';

interface Format {
  id: 'zip' | 'html' | 'xlsx' | 'csv' | 'json' | 'preview';
  kind: LibraryKind;
  file: string;
  title: MessageKey;
  hint: MessageKey;
  /** The server builds it and the route needs the `editor` role (`/api/export-zip`, `/api/export/html`, `/api/export/xlsx`). CSV, JSON and the preview are built in the browser. */
  server: boolean;
  /** Stays available with no findings (the JSON configuration can be downloaded empty). */
  allowEmpty?: boolean;
}

const formatsFor = (stem: string): readonly Format[] => [
  { id: 'zip', kind: 'zip', file: `${stem}-bundle.zip`, title: 'scr.report-export.fmt.zip', hint: 'scr.report-export.fmt.zipHint', server: true },
  { id: 'html', kind: 'html', file: `${stem}-interactive.html`, title: 'scr.report-export.fmt.html', hint: 'scr.report-export.fmt.htmlHint', server: true },
  { id: 'xlsx', kind: 'xlsx', file: `${stem}-findings.xlsx`, title: 'scr.report-export.fmt.xlsx', hint: 'scr.report-export.fmt.xlsxHint', server: true },
  { id: 'csv', kind: 'csv', file: `${stem}-findings.csv`, title: 'scr.report-export.fmt.csv', hint: 'scr.report-export.fmt.csvHint', server: false },
  { id: 'json', kind: 'json', file: `${stem}-config.json`, title: 'scr.report-export.fmt.json', hint: 'scr.report-export.fmt.jsonHint', server: false, allowEmpty: true },
  { id: 'preview', kind: 'html', file: `${stem}-preview.html`, title: 'scr.report-export.fmt.preview', hint: 'scr.report-export.fmt.previewHint', server: false },
];

const DOWNLOAD_MS = 1100;

interface FormatsCardProps {
  /** No findings: every format except the JSON configuration is disabled. */
  disabled: boolean;
  canWrite: boolean;
  /** A simulated server failure for the server-built formats (see `forcedStatus`). */
  failStatus: ExportErrorStatus | null;
}

/**
 * Secondary formats, quieter than the PDF card. ZIP, interactive HTML and XLSX are built by the server and need an editor:
 * viewers see them disabled with a note, while CSV, the JSON configuration and the preview work for everyone. Only the PDF
 * is stored on the server, so nothing here adds to the outputs history. JSON can be loaded back (after an overwrite confirm).
 */
export function FormatsCard({ disabled, canWrite, failStatus }: FormatsCardProps) {
  const { t } = useI18n();
  const facts = useReportFacts();
  const FORMATS = useMemo(() => formatsFor(reportStem(facts)), [facts]);
  const [busy, setBusy] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const fileRef = useRef<HTMLInputElement>(null);

  const download = (f: Format) => {
    setBusy(f.id);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setBusy(null);
      if (f.server && failStatus !== null) {
        toast.error(t('scr.report-export.fmt.errorToast', { name: t(f.title) }), { description: t(`scr.report-export.err.${failStatus}` as MessageKey), action: { label: t('scr.state.retry'), onClick: () => download(f) } });
        return;
      }
      toast.success(t('scr.report-export.fmt.toast', { file: f.file }));
    }, DOWNLOAD_MS);
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    const ok = await confirm({
      danger: true,
      title: t('scr.report-export.fmt.loadJsonTitle'),
      message: [t('scr.report-export.fmt.loadJsonBody', { file: file.name }), t('scr.report-export.fmt.loadJsonHint')],
      confirmLabel: t('scr.report-export.fmt.loadJsonYes'),
    });
    if (ok) toast.success(t('scr.report-export.fmt.loaded', { file: file.name }));
  };

  return (
    <Card title={t('scr.report-export.fmt.title')} subtitle={t('scr.report-export.fmt.subtitle')}>
      <ul className="grid grid-cols-3 gap-3">
        {FORMATS.map((f) => {
          const off = (disabled && f.allowEmpty !== true) || (f.server && !canWrite);
          return (
            <li key={f.id} data-format={f.id} className="flex flex-col gap-3 rounded-lg border border-hairline bg-surface p-3.5">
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
                <Button size="sm" disabled={off} loading={busy === f.id} iconStart={<Icon name="download" width={14} height={14} />} onClick={() => download(f)} aria-label={t('scr.report-export.fmt.downloadAria', { name: t(f.title) })}>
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
                        e.target.value = '';
                        void onFile(file);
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
          );
        })}
      </ul>
      <p className="mt-3 text-xs text-muted" data-testid="fmt-ack-note">
        {t('scr.report-export.fmt.ackNote')}
      </p>
      {!canWrite && (
        <p className="mt-1 text-xs text-muted" data-testid="fmt-viewer-note">
          {t('scr.report-export.fmt.viewerNote')}
        </p>
      )}
    </Card>
  );
}

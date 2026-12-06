import { useEffect, useMemo, useRef, useState } from 'react';
import type { ExportKind, ExportOutcome, Exporter } from '../../../../data/exports';
import { useI18n, type MessageKey } from '../../../../i18n';
import { Card } from '../../../../kit/data';
import { Button } from '../../../../kit/forms';
import { Icon } from '../../../../kit/layout';
import { confirm, toast } from '../../../../kit/overlays';
import type { LibraryKind } from '../../../../mocks';
import { useImportReportFile } from '../../../_lib/reportLoad';
import { useReportFacts } from '../../../_lib/useReportFacts';
import { KindIcon } from '../shared/KindIcon';
import { buildFilename } from '../../../../lib/report/fileName';
import { failureText, reportStem } from './model';
import { yieldToPaint } from './reportBuild';
import type { ExportReport } from './useExportReport';

interface Format {
  id: 'zip' | 'html' | 'xlsx' | 'csv' | 'json' | 'preview';
  /** The exporter's kind (`preview` is the report-HTML download). */
  exportKind: ExportKind;
  kind: LibraryKind;
  file: string;
  title: MessageKey;
  hint: MessageKey;
  /** The server builds it and the route needs the `editor` role (`/api/export-zip`, `/api/export/html`, `/api/export/xlsx`). CSV, JSON and the preview are built in the browser. */
  server: boolean;
  /** Stays available with no findings (the JSON configuration can be downloaded empty). */
  allowEmpty?: boolean;
  /** Stays available while only acknowledged findings remain (the CSV keeps them, as the legacy page did). */
  allowAcknowledgedOnly?: boolean;
}

const formatsFor = (name: (suffix: string, ext: string) => string): readonly Format[] => [
  { id: 'zip', exportKind: 'zip', kind: 'zip', file: name('bundle', 'zip'), title: 'scr.report-export.fmt.zip', hint: 'scr.report-export.fmt.zipHint', server: true },
  { id: 'html', exportKind: 'interactiveHtml', kind: 'html', file: name('interactive', 'html'), title: 'scr.report-export.fmt.html', hint: 'scr.report-export.fmt.htmlHint', server: true },
  { id: 'xlsx', exportKind: 'xlsx', kind: 'xlsx', file: name('findings', 'xlsx'), title: 'scr.report-export.fmt.xlsx', hint: 'scr.report-export.fmt.xlsxHint', server: true },
  { id: 'csv', exportKind: 'csv', kind: 'csv', file: name('findings', 'csv'), title: 'scr.report-export.fmt.csv', hint: 'scr.report-export.fmt.csvHint', server: false, allowAcknowledgedOnly: true },
  { id: 'json', exportKind: 'json', kind: 'json', file: name('config', 'json'), title: 'scr.report-export.fmt.json', hint: 'scr.report-export.fmt.jsonHint', server: false, allowEmpty: true },
  { id: 'preview', exportKind: 'reportHtml', kind: 'html', file: name('preview', 'html'), title: 'scr.report-export.fmt.preview', hint: 'scr.report-export.fmt.previewHint', server: false },
];

interface FormatsCardProps {
  /** No findings: every format except the JSON configuration is disabled. */
  disabled: boolean;
  /** The report holds no finding at all (acknowledged ones count): only then the CSV is off too. */
  empty?: boolean;
  canWrite: boolean;
  /** The page's exporter (one instance: the PDF card shares it) and the working-report source (snapshot, HTML). */
  exporter: Exporter;
  report: ExportReport;
  /** LIVE: opens the preview dialog (the real report HTML in a sandboxed frame). */
  onOpenPreview: () => void;
}

/**
 * Secondary formats, quieter than the PDF card. ZIP, interactive HTML and XLSX are built by the server and need an editor:
 * viewers see them disabled with a note, while CSV, the JSON configuration and the preview work for everyone. Only the PDF
 * is stored on the server, so nothing here adds to the outputs history. JSON can be loaded back (after the replace guard).
 * Every download is one `useExporter` call: the data layer builds the body, checks the 20 MB cap, saves the file under the legacy name.
 */
export function FormatsCard({ disabled, empty = disabled, canWrite, exporter, report, onOpenPreview }: FormatsCardProps) {
  const { t } = useI18n();
  const facts = useReportFacts();
  const importer = useImportReportFile();
  const FORMATS = useMemo(
    () =>
      formatsFor(
        report.live
          ? // LIVE: the name the download will really get (the legacy `cspm_report_<client>_<cloud>_<env>_<date>.<ext>`).
            (_suffix, ext) => buildFilename({ client: facts.client, cloud: facts.cloud, env: facts.envStages.map((e) => e.env).join(','), reportDate: facts.reportDate.split('-').reverse().join('/') }, ext)
          : (suffix, ext) => `${reportStem(facts)}-${suffix}.${ext}`,
      ),
    [facts, report.live],
  );
  const [preparing, setPreparing] = useState<string | null>(null);
  const running = useRef<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const downloadRef = useRef<(f: Format) => Promise<void>>(async () => undefined);

  const outcomeOf = async (f: Format): Promise<ExportOutcome> => {
    switch (f.id) {
      case 'zip': {
        // The same HTML as the PDF, Golden 5 included (decision D14); built after the busy state is on screen (a big report must not freeze the click).
        await yieldToPaint();
        const built = await report.getHtml('pdf');
        return exporter.exportZip({ html: built.html, snapshot: report.snapshot('render') });
      }
      case 'html':
        return exporter.exportInteractiveHtml({ snapshot: report.snapshot('render') });
      case 'xlsx':
        return exporter.exportXlsx({ snapshot: report.snapshot('render') });
      case 'csv': {
        const snapshot = report.snapshot('render');
        return exporter.exportCsv({ findings: snapshot.findings, meta: snapshot.meta });
      }
      case 'json':
        return exporter.exportJson({ snapshot: report.snapshot('file') });
      case 'preview': {
        await yieldToPaint();
        const built = await report.getHtml('preview');
        return exporter.exportReportHtml({ html: built.html, meta: report.snapshot('render').meta });
      }
    }
  };

  const download = async (f: Format): Promise<void> => {
    // One format at a time: a second click while the first one is still preparing its HTML is ignored (the exporter locks per kind after that).
    if (running.current !== null) return;
    running.current = f.id;
    setPreparing(f.id);
    try {
      const outcome = await outcomeOf(f);
      if (outcome.ok) {
        toast.success(t('scr.report-export.fmt.toast', { file: report.live ? outcome.name : f.file }));
      } else if (outcome.reason !== 'busy' && outcome.reason !== 'aborted') {
        toast.error(t('scr.report-export.fmt.errorToast', { name: t(f.title) }), {
          description: failureText(t, outcome, !report.live),
          ...(outcome.retryable ? { action: { label: t('scr.state.retry'), onClick: () => void downloadRef.current(f) } } : {}),
        });
      }
    } finally {
      running.current = null;
      setPreparing(null);
    }
  };
  useEffect(() => {
    downloadRef.current = download;
  });

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    // MOCK demo only: LIVE uses `useImportReportFile` (parse, the replace guard, load, toast) through its own input below.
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
          const off = (f.allowEmpty === true ? false : f.allowAcknowledgedOnly === true ? empty : disabled) || (f.server && !canWrite);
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
                <Button size="sm" disabled={off} loading={preparing === f.id || exporter.isBusy(f.exportKind)} iconStart={<Icon name="download" width={14} height={14} />} onClick={() => void download(f)} aria-label={t('scr.report-export.fmt.downloadAria', { name: t(f.title) })}>
                  {t('scr.report-export.fmt.download')}
                </Button>
                {f.id === 'json' && (
                  <>
                    <Button size="sm" variant="ghost" disabled={!canWrite} onClick={() => (report.live ? importer.open() : fileRef.current?.click())}>
                      {t('scr.report-export.fmt.loadJson')}
                    </Button>
                    {report.live ? (
                      <input {...importer.inputProps} />
                    ) : (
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
                    )}
                  </>
                )}
                {f.id === 'preview' && (
                  <Button size="sm" variant="ghost" disabled={disabled} onClick={() => (report.live ? onOpenPreview() : toast.info(t('scr.report-export.fmt.previewOpened')))}>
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

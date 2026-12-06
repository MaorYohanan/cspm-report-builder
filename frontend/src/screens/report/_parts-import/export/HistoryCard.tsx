import { useEffect, useRef, useState } from 'react';
import { useHrefFor } from '../../../../app/hrefFor';
import { useDataMode } from '../../../../api/dataMode';
import { useApiClient } from '../../../../api/queryClient';
import { invalidate } from '../../../../api/queryKeys';
import { useExporter, useExportHistory, type ExportKind } from '../../../../data/exports';
import { useLibrary } from '../../../../data/library';
import { useReportDocStore } from '../../../../data/report';
import { useI18n, type MessageKey } from '../../../../i18n';
import { Card, EmptyState } from '../../../../kit/data';
import { Button } from '../../../../kit/forms';
import { AppLink, Icon } from '../../../../kit/layout';
import { confirm, toast } from '../../../../kit/overlays';
import { assignCsvIds, parseCsvImport } from '../../../../lib/report/csvImport';
import { APP_TIME_ZONE } from '../../../../lib/tz';
import type { LibraryKind } from '../../../../mocks';
import { useRiskLabel } from '../../../_lib/useRiskAuto';
import { formatBytes } from '../shared/format';
import { Glyph } from '../shared/icons';
import { KindIcon } from '../shared/KindIcon';
import type { ExportEntry } from './model';

const P = 'scr.report-live-p7.export.';
const key = (suffix: string): MessageKey => `${P}${suffix}` as MessageKey;

/* ------------------------------------------------------------------ history */

/** The link to the Library (saved states and generated PDFs), the same address in both cards. */
function LibraryLink() {
  const { t } = useI18n();
  const hrefFor = useHrefFor();
  return (
    <AppLink to={hrefFor('library')} className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline">
      {t('scr.report-export.hist.open')}
      <Icon name="chevron" directional width={14} height={14} />
    </AppLink>
  );
}

/** MOCK demo: PDF files the server stored for this product (the fixture list passed in by the page). */
function MockHistoryCard({ entries }: { entries: readonly ExportEntry[] }) {
  const { t, lang } = useI18n();
  const shown = entries.slice(0, 5);
  return (
    <Card title={t('scr.report-export.hist.title')} subtitle={t('scr.report-export.hist.subtitle')} actions={<LibraryLink />}>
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

const ICON_OF_KIND: Record<ExportKind, LibraryKind> = { pdf: 'pdf', zip: 'zip', interactiveHtml: 'html', reportHtml: 'html', xlsx: 'xlsx', csv: 'csv', json: 'json', serverSave: 'state' };
const SHOWN = 8;

/**
 * LIVE: what THIS browser session exported (every kind `useExporter` records, newest first: name, kind, size, time) plus a Library link and, when the
 * Library data is there, what the server holds in total. There is NO per-product list of recent outputs: the list endpoint has no product, no date and
 * not even the stored name of a PDF (decision D9), so the page does not pretend to know it.
 */
function LiveHistoryCard() {
  const { t, n, lang, date } = useI18n();
  const history = useExportHistory();
  const library = useLibrary();
  const shown = history.slice(0, SHOWN);
  const listing = library.data;
  const days = library.retentionDays;
  const retention = days === null ? 'generic' : days === 0 ? 'never' : 'days';
  return (
    <Card title={t('scr.report-export.hist.title')} subtitle={t(key('hist.subtitleLive'))} actions={<LibraryLink />}>
      {shown.length === 0 ? (
        <EmptyState compact icon="inbox" title={t(key('hist.emptyTitleLive'))} hint={t(key('hist.emptyHintLive'))} />
      ) : (
        <ul className="flex flex-col divide-y divide-hairline" aria-label={t('scr.report-export.hist.title')}>
          {shown.map((r, i) => (
            <li key={`${r.at}-${i}`} className="flex items-center gap-3 py-2.5" data-kind={r.kind}>
              <KindIcon kind={ICON_OF_KIND[r.kind]} className="size-8" />
              <div className="min-w-0 flex-1">
                <p className="font-mono text-sm break-words text-ink" dir="ltr">
                  {r.name}
                </p>
                <p className="text-xs text-muted">
                  {t(key(`hist.kind.${r.kind}`))} · <bdi dir="ltr">{formatBytes(r.bytes, lang)}</bdi> · <bdi dir="ltr">{date(r.at, { timeStyle: 'short', timeZone: APP_TIME_ZONE })}</bdi>
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {history.length > shown.length && (
        <p className="mt-2 text-xs text-muted" data-testid="hist-more">
          {t(key('hist.more'), { count: n(history.length - shown.length) })}
        </p>
      )}
      {listing && (
        <p className="mt-3 text-sm text-ink" data-testid="hist-server-total">
          {t(key('hist.server'), { states: n(listing.states.length), outputs: n(listing.outputsTotal) })}
        </p>
      )}
      <p className="mt-3 text-xs text-muted" data-testid="hist-retention">
        {t(key(`hist.retention.${retention}`), { days: days ?? 0 })}
      </p>
    </Card>
  );
}

/** The card the Export page shows. LIVE: this session's exports; MOCK: the demo's fixture list (`entries`). */
export function HistoryCard({ entries }: { entries: readonly ExportEntry[] }) {
  const live = useDataMode() === 'live';
  return live ? <LiveHistoryCard /> : <MockHistoryCard entries={entries} />;
}

/* ------------------------------------------------------------------ server save and CSV import */

interface ServerCardProps {
  canWrite: boolean;
}

/** `File.text()` where it exists (browsers), a FileReader otherwise (jsdom). */
function readText(file: File): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsText(file, 'utf-8');
  });
}

/**
 * Save the report state on the server (the server names the file) and import a CSV into the report. Both need an editor.
 *
 * Server save: `useExporter().saveToServer` posts `buildJsonConfig(snapshot('file'))` (the JSON configuration: no half-typed form, no notes); the answer's id
 * and file name are shown, with a link to the Library. CSV import (LIVE): parse (`lib/report/csvImport.ts`, the legacy parser) -> confirm -> APPEND to the
 * working report through the store's `append` (one change: one autosave; ids unique) -> a toast with the count and an Undo. No duplicate check, no rules,
 * no memory, as in legacy. MOCK keeps its demo (timer + toast).
 */
export function ServerCard({ canWrite }: ServerCardProps) {
  const { t, n, lang } = useI18n();
  const live = useDataMode() === 'live';
  const store = useReportDocStore();
  const riskLabel = useRiskLabel();
  const qc = useApiClient();
  const exporter = useExporter({ role: canWrite ? 'editor' : 'viewer' });
  const csvRef = useRef<HTMLInputElement>(null);
  const csvBusy = useRef(false);
  const saveRef = useRef<() => Promise<void>>(async () => undefined);
  const [saved, setSaved] = useState<{ name: string; bytes: number } | null>(null);
  const saving = exporter.isBusy('serverSave');
  const failure = exporter.errors.serverSave;

  const saveToServer = async (): Promise<void> => {
    if (!canWrite) return;
    const outcome = await exporter.saveToServer({ snapshot: store.getState().snapshot('file', { riskLabel }) });
    if (outcome.ok) {
      setSaved({ name: outcome.name, bytes: outcome.bytes });
      toast.success(t('scr.report-export.srv.saved', { name: outcome.name }));
      // The Library lists saved states: it must not wait for its cache to age.
      if (live) void invalidate.libraryChanged(qc);
    } else if (outcome.reason !== 'busy' && outcome.reason !== 'aborted') {
      toast.error(t(key('hist.save.failed')), {
        ...(outcome.errorKey ? { description: t(outcome.errorKey, outcome.errorParams) } : {}),
        ...(outcome.retryable ? { action: { label: t('scr.state.retry'), onClick: () => void saveRef.current() } } : {}),
      });
    }
  };
  useEffect(() => {
    saveRef.current = saveToServer;
  });

  const csvFail = (description: string) => toast.error(t(key('csv.err.title')), { description });

  const importCsv = async (file: File): Promise<void> => {
    if (!canWrite || csvBusy.current) return;
    csvBusy.current = true;
    try {
      let text: string;
      try {
        text = await readText(file);
      } catch {
        csvFail(t(key('csv.err.read')));
        return;
      }
      const parsed = parseCsvImport(text);
      if (!parsed.ok) {
        csvFail(t(parsed.reason === 'empty' ? key('csv.err.empty') : key('csv.err.noTitle')));
        return;
      }
      if (parsed.findings.length === 0) {
        csvFail(t(key('csv.err.noRows')));
        return;
      }
      const ok = await confirm({
        title: t('scr.report-export.srv.csvTitle'),
        message: [t(key('csv.confirmBody'), { file: file.name, count: n(parsed.findings.length), format: t(key(`csv.format.${parsed.format}`)) }), t('scr.report-export.srv.csvHint')],
        confirmLabel: t('scr.report-export.srv.csvYes'),
      });
      if (!ok) return;
      // The ids are numbered NOW (legacy `generateNextId`, after the findings the report holds at this moment: it may have changed while the dialog was open).
      const doc = store.getState();
      const items = assignCsvIds(parsed.findings, doc.findings.map((f) => f.id)).map((f) => ({ ...f }));
      const added = doc.append(items);
      const uids = new Set(added.map((f) => f.uid));
      toast.success(t(key('csv.done'), { count: n(added.length), file: file.name }), {
        action: {
          label: t(key('csv.undo')),
          onClick: () => {
            store.getState().mutate((s) => ({ findings: s.findings.filter((f) => !uids.has(f.uid)) }));
            toast.success(t(key('csv.undone')));
          },
        },
      });
    } finally {
      csvBusy.current = false;
    }
  };

  /** MOCK demo only: confirm, then a toast. Nothing is read or written. */
  const mockCsv = async (file: File): Promise<void> => {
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
        <Button loading={saving} disabled={!canWrite} iconStart={<Glyph name="server" size={16} />} onClick={() => void saveToServer()}>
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
            if (f) void (live ? importCsv(f) : mockCsv(f));
          }}
        />
        <span role="status" aria-live="polite" className="text-sm text-muted">
          {saving ? t(key('hist.save.saving')) : ''}
        </span>
      </div>
      <p className="mt-3 text-xs text-muted">{t('scr.report-export.srv.saveHint')}</p>
      {live && <p className="mt-1 text-xs text-muted">{t(key('hist.save.contents'))}</p>}
      {saved && !failure && (
        <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink" data-testid="srv-saved">
          <span>
            {t(key('hist.save.saved'), { name: saved.name, size: formatBytes(saved.bytes, lang) })}
          </span>
          <LibraryTarget />
        </p>
      )}
      {failure && failure.errorKey && (
        <p role="alert" className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-danger" data-testid="srv-error">
          <span>{t(failure.errorKey, failure.errorParams)}</span>
          {failure.retryable && (
            <Button size="sm" onClick={() => void saveToServer()} disabled={!canWrite}>
              {t('scr.state.retry')}
            </Button>
          )}
        </p>
      )}
      {!canWrite && <p className="mt-2 text-xs text-muted">{t('scr.report-export.viewerNote')}</p>}
    </Card>
  );
}

/** "See it in the library" after a save. */
function LibraryTarget() {
  const { t } = useI18n();
  const hrefFor = useHrefFor();
  return (
    <AppLink to={hrefFor('library', { tab: 'states' })} className="font-medium text-accent hover:underline">
      {t(key('hist.save.library'))}
    </AppLink>
  );
}

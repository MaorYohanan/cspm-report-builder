import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useDataMode } from '../../api/dataMode';
import type { LibraryFileLive } from '../../api/domain';
import { messageKeyOf } from '../../api/errorMessages';
import { isApiError } from '../../api/errors';
import { useLibrary } from '../../data';
import { useHrefFor } from '../../app/hrefFor';
import { useI18n } from '../../i18n';
import { Badge, Banner, Card, Skeleton, Tabs } from '../../kit/data';
import { FileDropZone } from '../../kit/forms';
import { confirm, toast } from '../../kit/overlays';
import { PageLayout } from '../_layouts';
import { StateGate, useScreenState } from '../_lib';
import { useReportLoader } from '../_lib/reportLoad';
import { formatBytes } from '../report/_parts-import/shared/format';
import { useRetry } from '../report/_parts-import/shared/useRetry';
import { EMPTY_VIEW, type PaneView } from './_parts/constants';
import { FilesPane } from './_parts/FilesPane';
import { describeBulkDelete, describeUpload, nameList, readsAsUtf8, removedIds, type Note } from './_parts/outcomes';

type TabId = 'states' | 'outputs';
const NO_FILES: readonly LibraryFileLive[] = [];

function LibrarySkeleton() {
  const { t } = useI18n();
  return (
    <div role="status" aria-busy="true" aria-label={t('scr.state.loading')} className="grid grid-cols-[minmax(0,1fr)_320px] gap-6" data-testid="state-loading">
      <div className="flex flex-col gap-4">
        <Skeleton className="h-14 rounded-md" />
        <Skeleton className="h-10 w-72" />
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <Skeleton key={i} className="h-12" />
        ))}
      </div>
      <Skeleton className="h-72 rounded-lg" />
    </div>
  );
}

/** The server caps a request body at 50 MB (`MAX_CONTENT_LENGTH`); `upload-state` accepts report-state JSON only (400 otherwise). */
const UPLOAD_MAX_BYTES = 50_000_000;

const toastNote = (note: Note) => toast[note.tone === 'success' ? 'success' : note.tone === 'warning' ? 'warning' : 'error'](note.text);

/** Upload card: report-state JSON only (the server answers 400 to anything else; a CSV is imported from the Export step, not uploaded here). */
function UploadCard({ canWrite, progress, onFiles }: { canWrite: boolean; progress: { done: number; total: number } | null; onFiles: (files: File[]) => void }) {
  const { t, n } = useI18n();
  const [pending, setPending] = useState<File[]>([]);
  return (
    <Card title={t('scr.library.upload.title')} subtitle={t('scr.library.upload.subtitle')}>
      <FileDropZone
        value={pending}
        onChange={(files) => {
          setPending([]);
          if (files.length > 0) onFiles(files);
        }}
        accept={['.json', 'application/json']}
        multiple
        maxSize={UPLOAD_MAX_BYTES}
        disabled={!canWrite || progress !== null}
        hint={t('scr.library.upload.hint')}
        onReject={() => toast.error(t('scr.library.upload.rejected'))}
      />
      {progress !== null && (
        <p role="status" aria-live="polite" className="mt-2 text-sm text-muted tabular-nums" data-testid="upload-progress">
          {t('scr.library.upload.progress', { done: n(progress.done), total: n(progress.total) })}
        </p>
      )}
      {!canWrite && <p className="mt-2 text-xs text-muted">{t('scr.library.viewerNote')}</p>}
    </Card>
  );
}

export function Library() {
  const { state } = useScreenState();
  return <LibraryScreen key={state} />;
}

/**
 * Library: saved report states and generated outputs, read through `useLibrary()` (live: `/api/list-states` + `/api/list-outputs`).
 * The list endpoints return a name, a size and, for a state, the client and report date from the file: nothing else is shown.
 * Retention is stated generically (the server deletes old outputs when it starts; the period is not exposed by any endpoint).
 */
function LibraryScreen() {
  const { t, tp, n, lang } = useI18n();
  const navigate = useNavigate();
  const mode = useDataMode();
  const { canWrite } = useScreenState();
  const retry = useRetry();
  const source = useLibrary();
  const loadReport = useReportLoader();
  const hrefFor = useHrefFor();
  const { actions, retentionDays } = source;
  // The real retention comes from /api/health (BL-66); the generic wording stays while it is unknown (null).
  const retentionTitle = t(retentionDays === 0 ? 'scr.library.retention.titleNever' : 'scr.library.retention.title');
  const retentionBody = retentionDays === null ? t('scr.library.retention.generic') : retentionDays === 0 ? t('scr.library.retention.never') : tp('scr.library.retention.days', retentionDays);
  const keepOutputs = retentionDays === null ? t('scr.library.keep.outputs') : retentionDays === 0 ? t('scr.library.keep.outputsNever') : tp('scr.library.keep.outputsDays', retentionDays);
  const alive = useRef(true);
  const bulkAbort = useRef<AbortController | null>(null);
  const uploadAbort = useRef<AbortController | null>(null);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      bulkAbort.current?.abort();
      uploadAbort.current?.abort();
    };
  }, []);
  const [bulkRun, setBulkRun] = useState<{ done: number; total: number } | null>(null);
  const [uploadRun, setUploadRun] = useState<{ done: number; total: number } | null>(null);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [search] = useSearchParams();
  const [tab, setTab] = useState<TabId>(search.get('tab') === 'states' ? 'states' : 'outputs');
  const [views, setViews] = useState<Record<TabId, PaneView>>({ states: EMPTY_VIEW, outputs: EMPTY_VIEW });

  const listing = source.data;
  const states = listing?.states ?? NO_FILES;
  const outputs = listing?.outputs ?? NO_FILES;
  const totalBytes = [...states, ...outputs].reduce((sum, f) => sum + f.sizeBytes, 0);
  const patch = (id: TabId) => (p: Partial<PaneView>) => setViews((v) => ({ ...v, [id]: { ...v[id], ...p } }));

  const deselect = (ids: ReadonlySet<string>) =>
    setViews((v) => ({
      states: { ...v.states, selected: new Set([...v.states.selected].filter((x) => !ids.has(x))) },
      outputs: { ...v.outputs, selected: new Set([...v.outputs.selected].filter((x) => !ids.has(x))) },
    }));

  const del = async (f: LibraryFileLive) => {
    const ok = await confirm({
      danger: true,
      title: t('scr.library.deleteTitle'),
      message: [t('scr.library.deleteBody', { name: f.name }), f.origin === 'saved-state' ? t('scr.library.deleteStateHint') : t('scr.library.deleteOutputHint')],
      confirmLabel: t('common.delete'),
    });
    if (!ok) return;
    try {
      await actions.remove(f);
      toast.success(t('scr.library.deleted', { name: f.name }));
    } catch (e) {
      // A 404 means somebody else already deleted it: the list re-reads and the row disappears.
      if (isApiError(e) && e.kind === 'notFound') toast.info(t('scr.library.alreadyGone', { name: f.name }));
      else toast.error(t(messageKeyOf(e)));
    }
    if (alive.current) deselect(new Set([f.id]));
  };

  /** One request per file with a short gap (the server rate-limits changing requests); a 429 stops the run and keeps the rest selected. */
  const bulkDel = async (files: readonly LibraryFileLive[]) => {
    const ok = await confirm({
      danger: true,
      title: t('scr.library.bulkDeleteTitle', { count: n(files.length) }),
      message: [t('scr.library.bulkDeleteBody'), t('scr.library.bulkDeleteRate')],
      confirmLabel: t('scr.library.bulkDeleteYes', { count: n(files.length) }),
    });
    if (!ok || bulkRun !== null) return;
    const run = new AbortController();
    bulkAbort.current = run;
    setBulkRun({ done: 0, total: files.length });
    try {
      const outcome = await actions.removeMany(files, { signal: run.signal, onProgress: (done, total) => alive.current && setBulkRun({ done, total }) });
      if (!alive.current) return;
      deselect(removedIds(outcome));
      const note = describeBulkDelete(outcome, { t, n });
      if (note) toastNote(note);
    } catch (e) {
      toast.error(t(messageKeyOf(e)));
    } finally {
      if (alive.current) setBulkRun(null);
    }
  };

  const load = async (f: LibraryFileLive) => {
    if (mode === 'live') {
      // Live: read the saved state, then the replace guard asks ONLY when the current report would lose something (the legacy
      // library never asked). A viewer may load: it only replaces this browser's working report. Nothing changes on a failure or a cancel.
      const outcome = await loadReport({ origin: 'file', name: f.name, fetchRaw: () => actions.loadState(f) });
      if (outcome === 'loaded') void navigate(hrefFor('report-findings'));
      return;
    }
    const ok = await confirm({ title: t('scr.library.loadTitle'), message: t('scr.library.loadBody', { name: f.name }), confirmLabel: t('scr.library.load') });
    if (!ok) return;
    toast.success(t('scr.library.loaded', { name: f.name }));
    void navigate('/mock/report/findings');
  };

  const onUpload = async (picked: File[]) => {
    if (!canWrite || uploadRun !== null) return;
    const run = new AbortController();
    uploadAbort.current = run;
    setUploadRun({ done: 0, total: picked.length });
    try {
      // One file at a time (a state can be tens of MB): a file that is not UTF-8 text would be an HTTP 500 on the server, so it never leaves.
      const readable: File[] = [];
      const unreadable: File[] = [];
      for (const file of picked) (await readsAsUtf8(file) ? readable : unreadable).push(file);
      if (unreadable.length > 0) toast.error(t('scr.library.upload.notUtf8', { names: nameList(unreadable.map((f) => f.name)) }));
      if (readable.length === 0 || !alive.current) return;
      setUploadRun({ done: 0, total: readable.length });
      const outcome = await actions.upload(readable, { signal: run.signal, onProgress: (done, total) => alive.current && setUploadRun({ done, total }) });
      for (const note of describeUpload(outcome, { t, n })) toastNote(note);
    } catch (e) {
      toast.error(t(messageKeyOf(e)));
    } finally {
      if (alive.current) setUploadRun(null);
    }
  };

  const download = async (f: LibraryFileLive) => {
    if (busy.has(f.id)) return;
    setBusy((s) => new Set(s).add(f.id));
    try {
      const { filename } = await actions.download(f);
      toast.success(t('scr.library.downloaded', { name: filename }));
    } catch (e) {
      toast.error(t(messageKeyOf(e)));
    } finally {
      if (alive.current)
        setBusy((s) => {
          const next = new Set(s);
          next.delete(f.id);
          return next;
        });
    }
  };

  const pane = (origin: TabId) => (
    <FilesPane
      origin={origin === 'states' ? 'saved-state' : 'generated'}
      files={origin === 'states' ? states : outputs}
      view={views[origin]}
      onViewChange={patch(origin)}
      canWrite={canWrite}
      onLoad={(f) => void load(f)}
      onDownload={(f) => void download(f)}
      onDelete={(f) => void del(f)}
      onBulkDelete={(files) => void bulkDel(files)}
      busyIds={busy}
      bulkRun={bulkRun}
    />
  );

  const emptyLibrary = (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-5">
      <Banner tone="info" title={retentionTitle}>
        {retentionBody}
      </Banner>
      <UploadCard canWrite={canWrite} progress={uploadRun} onFiles={(files) => void onUpload(files)} />
      <p className="text-center text-md text-muted">{t('scr.library.emptyAll')}</p>
    </div>
  );

  const outputsTotal = listing?.outputsTotal ?? 0;

  return (
    <PageLayout
      width="wide"
      description={t('scr.library.description')}
      meta={
        listing && (
          <>
            <Badge tone="neutral">{t('scr.library.meta.states', { count: n(states.length) })}</Badge>
            <Badge tone="neutral">{t('scr.library.meta.outputs', { count: n(outputs.length) })}</Badge>
            <Badge tone="neutral">{t('scr.library.meta.size', { size: formatBytes(totalBytes, lang) })}</Badge>
          </>
        )
      }
    >
      <StateGate
        status={source.status}
        error={source.error}
        onRetry={() => {
          retry();
          source.refetch();
        }}
        skeleton={<LibrarySkeleton />}
        emptySlot={emptyLibrary}
        isEmpty={states.length + outputs.length === 0}
      >
        <div className="grid grid-cols-[minmax(0,1fr)_320px] items-start gap-6">
          <div className="flex min-w-0 flex-col gap-4">
            {outputsTotal > outputs.length && <Banner tone="warning">{t('scr.library.truncated', { total: n(outputsTotal), shown: n(outputs.length) })}</Banner>}
            <Tabs
              label={t('scr.library.tabs')}
              value={tab}
              onValueChange={(v) => setTab(v as TabId)}
              items={[
                { value: 'outputs', label: t('scr.library.tab.outputs'), count: outputs.length, content: pane('outputs') },
                { value: 'states', label: t('scr.library.tab.states'), count: states.length, content: pane('states') },
              ]}
            />
          </div>
          <div className="flex min-w-0 flex-col gap-4">
            <UploadCard canWrite={canWrite} progress={uploadRun} onFiles={(files) => void onUpload(files)} />
            <Card title={t('scr.library.keep.title')}>
              <ul className="flex flex-col gap-2 text-sm text-muted">
                <li>{t('scr.library.keep.states')}</li>
                <li>{keepOutputs}</li>
                <li>{t('scr.library.keep.tip')}</li>
              </ul>
            </Card>
          </div>
        </div>
      </StateGate>
    </PageLayout>
  );
}

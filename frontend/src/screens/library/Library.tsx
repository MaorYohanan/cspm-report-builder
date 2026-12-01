import { useRef, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useI18n } from '../../i18n';
import { Badge, Banner, Card, Skeleton, Tabs } from '../../kit/data';
import { FileDropZone } from '../../kit/forms';
import { confirm, toast } from '../../kit/overlays';
import { LIBRARY_FILES, type LibraryFile, type LibraryKind } from '../../mocks';
import { PageLayout } from '../_layouts';
import { StateGate, useScreenState } from '../_lib';
import { formatBytes } from '../report/_parts-import/shared/format';
import { useRetry } from '../report/_parts-import/shared/useRetry';
import { EMPTY_VIEW, type PaneView } from './_parts/constants';
import { FilesPane } from './_parts/FilesPane';

const STATE_KINDS: readonly LibraryKind[] = ['state', 'json'];
const OUTPUT_KINDS: readonly LibraryKind[] = ['pdf', 'zip', 'html', 'csv', 'xlsx'];
type TabId = 'states' | 'outputs';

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
/** The server allows about 30 changing requests per minute per client (429 after that), so a bulk delete goes one request at a time. */
const DELETE_GAP_MS = 120;
/** `?rate=429` (design and test hook): the server starts refusing after this many deletes of a bulk run. */
const RATE_LIMIT_AFTER = 5;
const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

/** Upload card: report-state JSON only (the server answers 400 to anything else; a CSV is imported from the Export step, not uploaded here). */
function UploadCard({ canWrite, onFiles }: { canWrite: boolean; onFiles: (files: File[]) => void }) {
  const { t } = useI18n();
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
        disabled={!canWrite}
        hint={t('scr.library.upload.hint')}
        onReject={() => toast.error(t('scr.library.upload.rejected'))}
      />
      {!canWrite && <p className="mt-2 text-xs text-muted">{t('scr.library.viewerNote')}</p>}
    </Card>
  );
}

/**
 * Library: saved report states and generated outputs. Outputs are deleted automatically after 30 days (G9), so the
 * retention is shown up front (notice + a countdown badge per row that turns warning under 7 days).
 */
export function Library() {
  const { t, n, lang } = useI18n();
  const navigate = useNavigate();
  const { canWrite } = useScreenState();
  const retry = useRetry();
  const [search] = useSearchParams();
  const rateHook = search.get('rate') === '429';
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const [bulkRun, setBulkRun] = useState<{ done: number; total: number } | null>(null);
  const [files, setFiles] = useState<LibraryFile[]>(() => [...LIBRARY_FILES]);
  const [tab, setTab] = useState<TabId>('outputs');
  const [views, setViews] = useState<Record<TabId, PaneView>>({ states: EMPTY_VIEW, outputs: EMPTY_VIEW });

  const states = files.filter((f) => f.origin === 'saved-state');
  const outputs = files.filter((f) => f.origin === 'generated');
  const totalBytes = files.reduce((sum, f) => sum + f.sizeBytes, 0);
  const patch = (id: TabId) => (p: Partial<PaneView>) => setViews((v) => ({ ...v, [id]: { ...v[id], ...p } }));

  const removeIds = (ids: readonly string[]) => {
    setFiles((all) => all.filter((f) => !ids.includes(f.id)));
    setViews((v) => ({ states: { ...v.states, selected: new Set() }, outputs: { ...v.outputs, selected: new Set() } }));
  };

  const del = async (f: LibraryFile) => {
    const ok = await confirm({
      danger: true,
      title: t('scr.library.deleteTitle'),
      message: [t('scr.library.deleteBody', { name: f.name }), f.origin === 'saved-state' ? t('scr.library.deleteStateHint') : t('scr.library.deleteOutputHint')],
      confirmLabel: t('common.delete'),
    });
    if (!ok) return;
    removeIds([f.id]);
    toast.success(t('scr.library.deleted', { name: f.name }));
  };

  /** One request per file with a short gap (the server rate-limits changing requests); a 429 stops the run and keeps the rest selected. */
  const bulkDel = async (ids: readonly string[]) => {
    const ok = await confirm({
      danger: true,
      title: t('scr.library.bulkDeleteTitle', { count: n(ids.length) }),
      message: [t('scr.library.bulkDeleteBody'), t('scr.library.bulkDeleteRate')],
      confirmLabel: t('scr.library.bulkDeleteYes', { count: n(ids.length) }),
    });
    if (!ok) return;
    let done = 0;
    setBulkRun({ done, total: ids.length });
    for (const id of ids) {
      if (rateHook && done >= RATE_LIMIT_AFTER) break;
      await sleep(DELETE_GAP_MS);
      if (!alive.current) return;
      setFiles((all) => all.filter((f) => f.id !== id));
      setViews((v) => ({ states: { ...v.states, selected: new Set([...v.states.selected].filter((x) => x !== id)) }, outputs: { ...v.outputs, selected: new Set([...v.outputs.selected].filter((x) => x !== id)) } }));
      done += 1;
      setBulkRun({ done, total: ids.length });
    }
    setBulkRun(null);
    if (done < ids.length) toast.warning(t('scr.library.bulkRateLimited', { done: n(done), left: n(ids.length - done) }));
    else toast.success(t('scr.library.bulkDeleted', { count: n(done) }));
  };

  const load = async (f: LibraryFile) => {
    const ok = await confirm({ title: t('scr.library.loadTitle'), message: t('scr.library.loadBody', { name: f.name }), confirmLabel: t('scr.library.load') });
    if (!ok) return;
    toast.success(t('scr.library.loaded', { name: f.name }));
    void navigate('/mock/report/findings');
  };

  const onUpload = (picked: File[]) => {
    // The library uploads saved states (JSON) only; the CSV path was dropped (the server accepts JSON only).
    const added: LibraryFile[] = picked
      .filter((file) => file.name.toLowerCase().endsWith('.json'))
      .map((file, i) => ({ id: `lib-up-${Date.now()}-${i}`, name: file.name, kind: 'state' as const, origin: 'saved-state' as const, sizeBytes: file.size }));
    setFiles((all) => [...added, ...all]);
    toast.success(t('scr.library.uploaded', { count: n(added.length) }));
  };

  const download = (f: LibraryFile) => toast.info(t('scr.library.downloading', { name: f.name }));

  const pane = (origin: TabId) => (
    <FilesPane
      origin={origin === 'states' ? 'saved-state' : 'generated'}
      files={origin === 'states' ? states : outputs}
      kinds={origin === 'states' ? STATE_KINDS : OUTPUT_KINDS}
      view={views[origin]}
      onViewChange={patch(origin)}
      canWrite={canWrite}
      onLoad={(f) => void load(f)}
      onDownload={download}
      onDelete={(f) => void del(f)}
      onBulkDelete={(ids) => void bulkDel(ids)}
      bulkRun={bulkRun}
    />
  );

  const emptyLibrary = (
    <div className="mx-auto flex w-full max-w-xl flex-col gap-5">
      <Banner tone="info" title={t('scr.library.retention.title')}>
        {t('scr.library.retention.generic')}
      </Banner>
      <UploadCard canWrite={canWrite} onFiles={onUpload} />
      <p className="text-center text-md text-muted">{t('scr.library.emptyAll')}</p>
    </div>
  );

  return (
    <PageLayout
      width="wide"
      description={t('scr.library.description')}
      meta={
        <>
          <Badge tone="neutral">{t('scr.library.meta.states', { count: n(states.length) })}</Badge>
          <Badge tone="neutral">{t('scr.library.meta.outputs', { count: n(outputs.length) })}</Badge>
          <Badge tone="neutral">{t('scr.library.meta.size', { size: formatBytes(totalBytes, lang) })}</Badge>
        </>
      }
    >
      <StateGate onRetry={retry} skeleton={<LibrarySkeleton />} emptySlot={emptyLibrary} isEmpty={files.length === 0}>
        <div className="grid grid-cols-[minmax(0,1fr)_320px] items-start gap-6">
          <div className="flex min-w-0 flex-col gap-4">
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
            <UploadCard canWrite={canWrite} onFiles={onUpload} />
            <Card title={t('scr.library.keep.title')}>
              <ul className="flex flex-col gap-2 text-sm text-muted">
                <li>{t('scr.library.keep.states')}</li>
                <li>{t('scr.library.keep.outputs')}</li>
                <li>{t('scr.library.keep.tip')}</li>
              </ul>
            </Card>
          </div>
        </div>
      </StateGate>
    </PageLayout>
  );
}

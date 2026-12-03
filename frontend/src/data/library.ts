import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { adaptHealth, adaptLibrary } from '../api/adapters';
import { pickByMode, useDataMode } from '../api/dataMode';
import type { LibraryFileLive, LibraryListing } from '../api/domain';
import { deleteOutput, deleteState, downloadOutput, downloadState, fetchHealth, fetchStateFile, listOutputs, listStates, uploadState } from '../api/endpoints';
import { ApiError } from '../api/errors';
import { combine, fromQuery, readyResult, type DataResult } from './result';
import { useApiClient, useApiQuery } from '../api/queryClient';
import { invalidate, qk } from '../api/queryKeys';
import type { OutputFileRaw } from '../api/types';
import { saveBlob } from '../lib/saveBlob';
import { LIBRARY_FILES } from '../mocks';
import { useScreenState } from '../screens/_lib';
import { runThrottled, toBulkOutcome, type BulkOutcome, type ThrottleOptions } from './throttle';

/**
 * LIBRARY domain: saved report states (`GET /api/list-states`: id, filename, client, reportDate, size, corrupted) and generated outputs
 * (`GET /api/list-outputs`: filename, size, type; paged 1..200, all pages are read). Nothing else is known about a file: no date, owner, product
 * or version (decision 3b). Writes (editor): upload a state (`POST /api/upload-state`, JSON only, 400 "Invalid JSON"), delete a state / an output.
 * Reads (viewer): download, and the stored JSON of a state (`loadState`, what the library's "Load" feeds into the report).
 *
 * RETENTION: outputs older than `CLEANUP_DAYS` (default 30) are deleted when the SERVER STARTS (app.py `cleanup_old_files`, by file mtime);
 * saved states never expire. `GET /api/health` exposes the real number (`output_retention_days`, BL-66; 0 = cleanup disabled): `retentionDays`
 * carries it, or null while it is unknown (not loaded yet, health failed, an older server) and the copy stays generic.
 *
 * Ids: a saved state's id is its 12-hex id, an OUTPUT's id is its FILE NAME (the delete and download routes take that).
 */
export const LIBRARY_RETENTION_DEFAULT_DAYS = 30;
/** `list-outputs` page size (the server's maximum) and the most pages read (5000 files): a bigger directory is cut and `outputsTotal` says so. */
export const OUTPUTS_PAGE_SIZE = 200;
export const OUTPUTS_MAX_PAGES = 25;

export interface LibraryActions {
  /** Delete one file (editor). A 404 means it is already gone: the list re-reads either way. */
  remove: (file: LibraryFileLive) => Promise<void>;
  /** Bulk delete: single requests through the throttled queue (30 writes / 60 s / IP); a 429 ends the run and `remaining` says what is left. */
  removeMany: (files: readonly LibraryFileLive[], options?: ThrottleOptions) => Promise<BulkOutcome<LibraryFileLive>>;
  /** Upload saved states, one request per file through the throttled queue (a file the server rejects as not JSON is in `failed`). */
  upload: (files: readonly File[], options?: ThrottleOptions) => Promise<BulkOutcome<File>>;
  /** Fetch the file and hand it to the browser (`save: false` returns the blob only). */
  download: (file: LibraryFileLive, options?: { save?: boolean }) => Promise<{ filename: string; blob: Blob }>;
  /** The stored JSON of a saved state. */
  loadState: (file: LibraryFileLive) => Promise<unknown>;
}

export type LibraryData = DataResult<LibraryListing> & {
  actions: LibraryActions;
  /** Days an output file is kept before the startup cleanup deletes it; 0 = never cleaned up; null = unknown (generic copy). */
  retentionDays: number | null;
};

/* ------------------------------------------------------------------ mock implementation */
const MOCK_RATE_LIMIT_AFTER = 5;
const notFound = (): ApiError => new ApiError({ status: 404, kind: 'notFound', message: 'File not found' });

function useMockLibrary(): LibraryData {
  const { state } = useScreenState();
  // `?rate=429` (design and test hook): the mock server starts answering 429 after this many deletes of one bulk run.
  const rateHook = useSearchParams()[0].get('rate') === '429';
  const [files, setFiles] = useState<LibraryFileLive[]>(() => (state === 'empty' ? [] : [...LIBRARY_FILES]));
  const data = useMemo<LibraryListing>(() => {
    const states = files.filter((f) => f.origin === 'saved-state');
    const outputs = files.filter((f) => f.origin === 'generated');
    return { states, outputs, outputsTotal: outputs.length };
  }, [files]);
  const actions = useMemo<LibraryActions>(() => {
    const remove = (file: LibraryFileLive): Promise<void> => {
      if (!files.some((f) => f.id === file.id)) return Promise.reject(notFound());
      setFiles((prev) => prev.filter((f) => f.id !== file.id));
      return Promise.resolve();
    };
    return {
      remove,
      removeMany: async (list, options) => {
        let handled = 0;
        const worker = (file: LibraryFileLive): Promise<void> => {
          if (rateHook && handled >= MOCK_RATE_LIMIT_AFTER) return Promise.reject(new ApiError({ status: 429, kind: 'rateLimit', message: 'Too many requests' }));
          handled += 1;
          return remove(file);
        };
        return toBulkOutcome(await runThrottled(list, worker, { gapMs: 0, ...options }));
      },
      upload: (picked) => {
        const added: LibraryFileLive[] = picked.map((file, i) => ({ id: `lib-up-${Date.now()}-${i}`, name: file.name, kind: 'state', origin: 'saved-state', sizeBytes: file.size }));
        setFiles((prev) => [...added, ...prev]);
        return Promise.resolve({ done: [...picked], failed: [], stopped: null, remaining: [], cancelled: false });
      },
      download: (file) => Promise.resolve({ filename: file.name, blob: new Blob([], { type: 'application/octet-stream' }) }),
      loadState: () => Promise.resolve({}),
    };
  }, [files, rateHook]);
  // The mock server runs with the default retention (the demo shows the "N days" copy).
  return { ...readyResult(data), actions, retentionDays: LIBRARY_RETENTION_DEFAULT_DAYS };
}

/* ------------------------------------------------------------------ live implementation */
interface OutputsRaw {
  files: OutputFileRaw[];
  total: number;
}

function useLiveLibrary(enabled: boolean): LibraryData {
  const qc = useApiClient();
  const statesQuery = useApiQuery({ queryKey: qk.library.states, queryFn: ({ signal }) => listStates(signal), enabled });
  const outputsQuery = useApiQuery<OutputsRaw>({
    queryKey: qk.library.outputs,
    enabled,
    queryFn: async ({ signal }) => {
      const files: OutputFileRaw[] = [];
      let total = 0;
      for (let page = 1; page <= OUTPUTS_MAX_PAGES; page += 1) {
        const res = await listOutputs(page, OUTPUTS_PAGE_SIZE, signal);
        total = res.total;
        files.push(...res.files);
        if (res.files.length === 0 || files.length >= total) break;
      }
      return { files, total };
    },
  });
  // The retention is a nice-to-have: its query is NOT part of the screen state (a failed health call keeps the generic copy).
  const healthQuery = useApiQuery({ queryKey: qk.health, queryFn: ({ signal }) => fetchHealth(signal), enabled });
  const healthRaw = healthQuery.data;
  const retentionDays = useMemo(() => (healthRaw ? adaptHealth(healthRaw).outputRetentionDays : null), [healthRaw]);
  const rawStates = statesQuery.data;
  const rawOutputs = outputsQuery.data;
  const data = useMemo(() => (rawStates && rawOutputs ? adaptLibrary(rawStates, rawOutputs.files, rawOutputs.total) : undefined), [rawStates, rawOutputs]);

  const actions = useMemo<LibraryActions>(() => {
    const removeOne = (file: LibraryFileLive): Promise<unknown> => (file.origin === 'saved-state' ? deleteState(file.id) : deleteOutput(file.id));
    return {
      remove: async (file) => {
        try {
          await removeOne(file);
        } finally {
          await invalidate.libraryChanged(qc);
        }
      },
      removeMany: async (files, options) => {
        const result = await runThrottled(files, removeOne, options);
        await invalidate.libraryChanged(qc);
        return toBulkOutcome(result);
      },
      upload: async (files, options) => {
        const result = await runThrottled(files, (file) => uploadState(file), options);
        await invalidate.libraryChanged(qc);
        return toBulkOutcome(result);
      },
      download: async (file, { save = true } = {}) => {
        const got = file.origin === 'saved-state' ? await downloadState(file.id) : await downloadOutput(file.id);
        // A saved state is always named `cspm_report_state.json` by the server; the listed name is more useful to the user.
        const filename = file.origin === 'saved-state' ? file.name : got.filename;
        if (save) saveBlob(got.blob, filename);
        return { filename, blob: got.blob };
      },
      loadState: (file) => fetchStateFile(file.id),
    };
  }, [qc]);
  return { ...combine([fromQuery(statesQuery), fromQuery(outputsQuery)], data), actions, retentionDays };
}

/** Saved states and generated outputs. */
export function useLibrary(): LibraryData {
  const mode = useDataMode();
  const mock = useMockLibrary();
  const live = useLiveLibrary(mode === 'live');
  return pickByMode(mode, mock, live);
}

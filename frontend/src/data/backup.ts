import { useMemo, useState } from 'react';
import { adaptLastBackup } from '../api/adapters';
import { pickByMode, useDataMode } from '../api/dataMode';
import type { LastBackup } from '../api/domain';
import { downloadBackup, listAuditLog, restoreBackup } from '../api/endpoints';
import { ApiError, isApiError } from '../api/errors';
import { useApiClient, useApiQuery } from '../api/queryClient';
import { invalidate, qk } from '../api/queryKeys';
import { saveBlob } from '../lib/saveBlob';
import { AUDIT_EVENTS } from '../mocks';
import { backupFileName, lastBackupEvent, serverVerdict } from '../screens/admin/_parts/backup';
import { fromQuery, readyResult, type DataResult } from './result';

/**
 * BACKUP + RESTORE (ADMIN). Not a read domain: there is nothing to list, so `useBackup()` returns the two actions and two busy flags instead of a
 * `DataResult`; the one thing the screen can READ is when the last backup was taken (`useLastBackup`, derived from the audit log).
 *
 * Download: `GET /api/admin/backup` is a ZIP of 7 JSON files + `backup_info.json` (users, products, templates, exclude rules, report snapshots,
 * findings, product memory; NOT the Library files and NOT the audit table). The file name comes from `Content-Disposition`
 * (`cspm-backup-YYYY-MM-DD-HHMMSS.zip`, UTC). It writes a `system.backup` audit event. The bytes are only ever handed to the browser's download.
 *
 * Restore: `POST /api/admin/restore`, ONE multipart request (field `backup`), no progress. It REPLACES every table and answers 200, or (every failure has a `code`, BL-63):
 *   400 `restore_no_file` / `restore_not_zip` / `restore_invalid`   rejected before anything changed (no file, not a ZIP, files missing / corrupt / path traversal / symlink / > 500 MB expanded ...)
 *   413 (kind `tooLarge`)   body over 50 MB: use `checkBackupFile` first
 *   500 `restore_failed`    failed on the server: do not claim "rolled back"; reload and check the data
 *   500 `restore_partial`   the data WAS restored but the follow-up (sequence reset) failed
 * The users table is replaced too, but with OAuth on the server keeps the signed-in admin (BL-65): a missing user is re-added as admin, a non-admin is promoted
 * (`keptAdmin`: `inserted` | `promoted`, null when nothing was needed); other users get the accounts and roles of the backup. A successful (or partial) restore
 * invalidates EVERYTHING cached, session included.
 */

/** Flask `MAX_CONTENT_LENGTH` is 50 MiB for the WHOLE request body; a little headroom is kept for the multipart envelope. */
export const BACKUP_UPLOAD_MAX_BYTES = 50 * 1024 * 1024 - 4096;

export type BackupFileProblem = 'notZip' | 'empty' | 'tooLarge';

/** What the browser can know before uploading (the server decides everything else). `.ZIP` is accepted: the upload name is lower-cased. */
export function checkBackupFile(file: { name: string; size: number }): BackupFileProblem | null {
  if (!file.name.toLowerCase().endsWith('.zip')) return 'notZip';
  if (file.size <= 0) return 'empty';
  if (file.size > BACKUP_UPLOAD_MAX_BYTES) return 'tooLarge';
  return null;
}

export interface BackupActions {
  /** Fetches the ZIP and saves it (`save: false` only returns it: tests, previews). Rejects with an ApiError (403 for a non-admin ...). */
  download: (options?: { save?: boolean }) => Promise<{ filename: string; size: number; blob: Blob }>;
  /** Uploads and restores. Resolves on success; rejects with `restore_*` codes / `tooLarge` ... */
  restore: (file: File) => Promise<RestoreResult>;
}

/** What a successful restore says about the signed-in admin's own account (OAuth on only): `inserted` = was missing from the backup, `promoted` = was not an admin in it. */
export interface RestoreResult {
  keptAdmin: 'inserted' | 'promoted' | null;
}

export interface BackupData {
  downloading: boolean;
  restoring: boolean;
  actions: BackupActions;
}

/* ------------------------------------------------------------------ mock implementation */
/** How long the mock "request" runs, so the design review can see the busy state (both calls are ONE blocking request). Tests set it to 0. */
export const backupMockTiming = { downloadMs: 1500, restoreMs: 1800 };
const wait = (ms: number): Promise<void> => (ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve());

function useMockBackup(): BackupData {
  const [downloading, setDownloading] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const actions = useMemo<BackupActions>(
    () => ({
      download: async () => {
        setDownloading(true);
        try {
          await wait(backupMockTiming.downloadMs);
          return { filename: backupFileName(), size: 0, blob: new Blob([], { type: 'application/zip' }) };
        } finally {
          setDownloading(false);
        }
      },
      restore: async (file) => {
        setRestoring(true);
        try {
          await wait(backupMockTiming.restoreMs);
          const verdict = serverVerdict(file.name);
          if (!verdict.ok) throw new ApiError({ status: 400, kind: 'validation', message: 'restore_invalid', code: 'restore_invalid' });
          if (verdict.willFail) throw new ApiError({ status: 500, kind: 'server', message: 'restore_failed', code: 'restore_failed' });
          return { keptAdmin: null };
        } finally {
          setRestoring(false);
        }
      },
    }),
    [],
  );
  return { downloading, restoring, actions };
}

/* ------------------------------------------------------------------ live implementation */
function useLiveBackup(): BackupData {
  const qc = useApiClient();
  const [downloading, setDownloading] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const actions = useMemo<BackupActions>(
    () => ({
      download: async ({ save = true } = {}) => {
        setDownloading(true);
        try {
          const file = await downloadBackup();
          if (save) saveBlob(file.blob, file.filename);
          void invalidate.backupTaken(qc);
          return { filename: file.filename, size: file.blob.size, blob: file.blob };
        } finally {
          setDownloading(false);
        }
      },
      restore: async (file) => {
        setRestoring(true);
        try {
          const res = await restoreBackup(file);
          await invalidate.restored(qc);
          return { keptAdmin: res.kept_admin ?? null };
        } catch (e) {
          // The data WAS replaced: nothing cached is true any more.
          if (isApiError(e) && e.code === 'restore_partial') await invalidate.restored(qc);
          throw e;
        } finally {
          setRestoring(false);
        }
      },
    }),
    [qc],
  );
  return { downloading, restoring, actions };
}

export function useBackup(): BackupData {
  const mode = useDataMode();
  const mock = useMockBackup();
  const live = useLiveBackup();
  return pickByMode(mode, mock, live);
}

/* ------------------------------------------------------------------ last backup */
const LAST_BACKUP_QUERY = { action: 'system.backup', page_size: 1 } as const;

/**
 * When the last backup was taken. There is no endpoint for it: every download writes a `system.backup` audit event (entity id = the file name),
 * so this reads the newest one (`GET /api/admin/audit-log?action=system.backup&page_size=1`). `data` is null when no backup was ever taken.
 */
export function useLastBackup(): DataResult<LastBackup | null> {
  const mode = useDataMode();
  const e = lastBackupEvent(AUDIT_EVENTS);
  const mock = useMemo<LastBackup | null>(() => (e ? { at: e.at, actor: e.actor, filename: e.entity.id } : null), [e]);
  const query = useApiQuery({ queryKey: qk.lastBackup, queryFn: ({ signal }) => listAuditLog(LAST_BACKUP_QUERY, signal), enabled: mode === 'live' });
  const raw = query.data;
  const live = useMemo(() => (raw ? adaptLastBackup(raw) : undefined), [raw]);
  return pickByMode<DataResult<LastBackup | null>>(mode, readyResult(mock), fromQuery({ ...query, data: raw ? (live ?? null) : undefined }));
}

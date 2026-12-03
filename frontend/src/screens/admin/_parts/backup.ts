import type { MessageKey } from '../../../i18n';
import { AUDIT_EVENTS, type AuditEvent } from '../../../mocks';
import { MB } from '../../../mocks/ext-governance-admin';

export const CONFIRM_WORD = 'RESTORE';

/**
 * The name the real endpoint gives the download: `cspm-backup-YYYY-MM-DD-HHMMSS.zip` in UTC (admin.py `timestamp_str`).
 * The screen never previews it: it shows the name the (mock) server returned in `Content-Disposition` after the download.
 */
export function backupFileName(at: Date | string = new Date()): string {
  const iso = new Date(at).toISOString(); // 2026-11-30T10:16:00.000Z
  return `cspm-backup-${iso.slice(0, 10)}-${iso.slice(11, 19).replace(/:/g, '')}.zip`;
}

/**
 * "Last backup": there is no API for it, but every download is logged as `system.backup` (entity id = the file name), so it is
 * derived from the audit log. Null when the log has no backup event.
 */
export function lastBackupEvent(events: readonly AuditEvent[] = AUDIT_EVENTS): AuditEvent | null {
  return events.filter((e) => e.action === 'system.backup').sort((a, b) => b.at.localeCompare(a.at))[0] ?? null;
}

/** What the backup ZIP does NOT contain: Library files on disk and the audit table (admin.py `_MODELS` is the whole list). */
export const BACKUP_EXCLUDED = ['states', 'outputs', 'audit'] as const;

/* ------------------------------------------------------------------ restore */
/** MOCK only: the reasons the mock server derives from a sample file name (the real server sends one sentence, see `restoreOutcome`). */
export type RejectReason = 'traversal' | 'missing' | 'size' | 'symlink' | 'tooMany' | 'notZip' | 'corrupt';
export type Reject = { reason: RejectReason; detail?: string };

/**
 * What the API can say about a restore that did not succeed. Every failure carries a `code` (BL-63) but the screen only needs these
 * outcomes (the per-reason list of the mock screen cannot exist live; the message under the banner is the code's own):
 *  - `rejected`: 400 (`restore_no_file` / `restore_not_zip` / `restore_invalid`), refused before anything changed (the data is as it was)
 *  - `refused`:  413 / 401 / 403 / 429, stopped before the restore ran (nothing changed)
 *  - `failed`:   500, failed on the server: the data may or may not have been touched (never claim a rollback)
 *  - `partial`:  500, the data WAS restored but the follow-up (sequence reset) failed
 *  - `unknown`:  no answer (network) or anything else: the outcome is not known
 * What the browser can know BEFORE the upload (extension, empty, size cap) is `checkBackupFile` in `src/data/backup.ts`.
 */
export type RestoreOutcome = 'rejected' | 'refused' | 'failed' | 'partial' | 'unknown';

export function restoreOutcome(e: unknown): RestoreOutcome {
  const err = e as { code?: string; kind?: string } | null;
  if (err?.code === 'restore_invalid' || err?.code === 'restore_no_file' || err?.code === 'restore_not_zip') return 'rejected';
  if (err?.code === 'restore_partial') return 'partial';
  if (err?.code === 'restore_failed') return 'failed';
  if (err?.kind === 'tooLarge' || err?.kind === 'forbidden' || err?.kind === 'unauthorized' || err?.kind === 'rateLimit') return 'refused';
  return 'unknown';
}

export type ServerVerdict = { ok: true; willFail: boolean } | { ok: false; reasons: Reject[] };

/**
 * Mock of the server answer to `POST /api/admin/restore` (admin.py `_validate_zip_safety`). The mock cannot open a ZIP, so
 * the verdict is derived from the file name; the rules and limits are the real ones. A rejected file changes NOTHING.
 */
export function serverVerdict(name: string): ServerVerdict {
  const lower = name.toLowerCase();
  const reasons: Reject[] = [];
  if (lower.includes('traversal') || name.includes('..')) reasons.push({ reason: 'traversal', detail: '../../instance/app.db' });
  if (lower.includes('symlink')) reasons.push({ reason: 'symlink', detail: 'findings.json' });
  if (lower.includes('missing') || lower.includes('partial')) reasons.push({ reason: 'missing', detail: 'findings.json, product_memory.json' });
  if (lower.includes('toomany')) reasons.push({ reason: 'tooMany', detail: '212' });
  if (lower.includes('corrupt')) reasons.push({ reason: 'corrupt' });
  if (lower.includes('huge')) reasons.push({ reason: 'size', detail: (612.4).toFixed(1) });
  if (reasons.length > 0) return { ok: false, reasons };
  return { ok: true, willFail: lower.includes('fails') };
}

/** The confirmation gate: exactly the word, nothing else (case sensitive, surrounding spaces ignored). */
export const confirmMatches = (typed: string): boolean => typed.trim() === CONFIRM_WORD;

/** Sample files for the demo drop zone (a real upload is impractical in a mock); shown in demo builds only. */
export const SAMPLE_FILES = [
  { id: 'ok', name: 'cspm-backup-2026-11-02-090000.zip', size: 46_137_344 },
  { id: 'traversal', name: 'cspm-backup-traversal.zip', size: 3_145_728 },
  { id: 'missing', name: 'cspm-backup-partial.zip', size: 1_048_576 },
  { id: 'huge', name: 'cspm-backup-huge.zip', size: 41 * MB },
  { id: 'fails', name: 'cspm-backup-2026-10-15-fails.zip', size: 41_943_040 },
] as const;

/** Catalogue key of a data file (users.json -> scr.admin-backup.entity.users). */
export const entityKey = (file: string): MessageKey => `scr.admin-backup.entity.${file.replace(/\.json$/, '')}` as MessageKey;

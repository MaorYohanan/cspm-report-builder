import type { MessageKey } from '../../../i18n';
import { NOW } from '../../../mocks';
import { BACKUP_ENTITIES, RESTORE_LIMITS, RESTORE_PREVIEW_COUNTS } from '../../../mocks/ext-governance-admin';
import { MOCK_TZ } from '../../governance/_parts/common/format';

export const CONFIRM_WORD = 'RESTORE';

/** `cspm-backup-YYYYMMDD-HHMMSS.zip`, the name the real endpoint gives the download. */
export function backupFileName(at: string = NOW): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: MOCK_TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(at));
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  return `cspm-backup-${get('year')}${get('month')}${get('day')}-${get('hour')}${get('minute')}${get('second')}.zip`;
}

export type RejectReason = 'traversal' | 'missing' | 'size' | 'symlink' | 'tooMany' | 'notZip' | 'corrupt';

export type FileCheck =
  | { ok: true; name: string; size: number; files: number; counts: Readonly<Record<string, number>>; willFail: boolean }
  | { ok: false; name: string; size: number; reasons: Array<{ reason: RejectReason; detail?: string }> };

/**
 * Mock of the server-side validation of a restore upload (backend/routes/admin.py `_validate_zip_safety`). The mock cannot
 * open a ZIP, so the verdict is derived from the file name and size; the rules and limits are the real ones.
 */
export function checkBackupFile(name: string, size: number): FileCheck {
  const lower = name.toLowerCase();
  const reasons: Array<{ reason: RejectReason; detail?: string }> = [];
  if (!lower.endsWith('.zip')) reasons.push({ reason: 'notZip' });
  if (lower.includes('traversal') || name.includes('..')) reasons.push({ reason: 'traversal', detail: '../../instance/app.db' });
  if (lower.includes('symlink')) reasons.push({ reason: 'symlink', detail: 'findings.json' });
  if (lower.includes('missing') || lower.includes('partial')) reasons.push({ reason: 'missing', detail: 'findings.json, product_memory.json' });
  if (lower.includes('toomany')) reasons.push({ reason: 'tooMany', detail: '212' });
  if (lower.includes('corrupt')) reasons.push({ reason: 'corrupt' });
  if (size > RESTORE_LIMITS.maxBytes || lower.includes('huge')) reasons.push({ reason: 'size', detail: `${((size > RESTORE_LIMITS.maxBytes ? size : 612.4 * 1024 * 1024) / 1024 / 1024).toFixed(1)}` });
  if (reasons.length > 0) return { ok: false, name, size, reasons };
  return { ok: true, name, size, files: BACKUP_ENTITIES.length + 1, counts: RESTORE_PREVIEW_COUNTS, willFail: lower.includes('fails') };
}

export interface PreviewRow {
  file: string;
  inBackup: number;
  current: number;
  delta: number;
}

export function restorePreview(counts: Readonly<Record<string, number>>, current: ReadonlyArray<{ file: string; count: number }> = BACKUP_ENTITIES): PreviewRow[] {
  return current.map((c) => {
    const inBackup = counts[c.file] ?? 0;
    return { file: c.file, inBackup, current: c.count, delta: inBackup - c.count };
  });
}

/** Steps of the restore progress, in server order (backend restore: validate, invalidate sessions, clear, insert, reset sequences, verify). */
export const RESTORE_STEPS = ['validate', 'sessions', 'clear', 'insert', 'sequences', 'verify'] as const;
export type RestoreStep = (typeof RESTORE_STEPS)[number];

/** The confirmation gate: exactly the word, nothing else (case sensitive, surrounding spaces ignored). */
export const confirmMatches = (typed: string): boolean => typed.trim() === CONFIRM_WORD;

/** Sample files for the demo drop zone (a real upload is impractical in a mock). */
export const SAMPLE_FILES = [
  { id: 'ok', name: 'cspm-backup-20261102-110000.zip', size: 46_137_344 },
  { id: 'traversal', name: 'cspm-backup-traversal.zip', size: 3_145_728 },
  { id: 'missing', name: 'cspm-backup-partial.zip', size: 1_048_576 },
  { id: 'huge', name: 'cspm-backup-huge.zip', size: 514_000_000 },
  { id: 'fails', name: 'cspm-backup-20261015-fails.zip', size: 41_943_040 },
] as const;

/** Catalogue key of an entity file (users.json -> scr.admin-backup.entity.users). */
export const entityKey = (file: string): MessageKey => `scr.admin-backup.entity.${file.replace(/\.json$/, '')}` as MessageKey;

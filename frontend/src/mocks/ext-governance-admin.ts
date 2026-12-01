/**
 * Fixture EXTENSION of the governance-admin screens (additive only; the shared fixtures are untouched).
 * Everything here is derived from them or clearly fictional, in the same frozen mock world (today = 2026-11-30).
 */
import { ORG_TEMPLATES } from './admin';
import type { OrgTemplate } from './types';

/* ------------------------------------------------------------------ organisation templates */
/** An organisation template has exactly the fields the API returns (see `OrgTemplate`); there is no richer "full" shape. */
export type FullTemplate = OrgTemplate;
export const FULL_TEMPLATES: readonly FullTemplate[] = ORG_TEMPLATES;

/* ------------------------------------------------------------------ backup: files of the real backup ZIP */
/**
 * The seven data files of a backup ZIP (backend/routes/admin.py `_MODELS`) plus `backup_info.json`. There are NO row counts here
 * on purpose: the API returns the ZIP only, the counts exist inside `backup_info.json` and nowhere the screen can read (decision 3).
 */
export const BACKUP_FILES = ['users.json', 'products.json', 'finding_templates.json', 'exclude_rules.json', 'report_snapshots.json', 'findings.json', 'product_memory.json'] as const;
export const BACKUP_INFO_FILE = 'backup_info.json';

export const MB = 1024 * 1024;

/**
 * Limits of the real restore endpoint (backend/routes/admin.py + app.py). The upload itself is capped by Flask at 50 MB
 * (`MAX_CONTENT_LENGTH`, app.py line 259): a bigger ZIP is refused with 413 before any validation. The 500 MB is the cap on the
 * EXTRACTED size (`_MAX_UNCOMPRESSED_SIZE`), not on the upload.
 */
export const RESTORE_LIMITS = {
  /** Cap on the uploaded (compressed) file: Flask `MAX_CONTENT_LENGTH`. The one max-upload constant of the restore copy. */
  maxUploadBytes: 50 * MB,
  /** Cap on the total size of the extracted entries (`_MAX_UNCOMPRESSED_SIZE`, admin.py line 53). */
  maxBytes: 500 * MB,
  maxFiles: 100,
} as const;

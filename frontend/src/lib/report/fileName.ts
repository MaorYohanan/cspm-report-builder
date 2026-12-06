/**
 * Download file names of the report outputs: a port of the legacy `buildFilename` (`static/js/src/findings.js:2646-2658`).
 *
 *   cspm_report_<client>_<cloud>_<env stages>_<DD-MM-YYYY>.<ext>
 *
 * The legacy function reads DOM inputs; the DOM has already normalised them (`applySnapshot`), so the pure port normalises the stored
 * meta the same way before it formats:
 *  - the env stages are the checkboxes `dev, test, prod, preprod` (index.html:271-274): known values only, in THAT order, joined with `-`
 *    (a stored `prod, dev` becomes `dev-prod`; unknown values are dropped; findings.js:1445-1448);
 *  - the report date goes through `setDateFromDDMMYYYY` (findings.js:1117-1126): `D.M.YYYY`, `D-M-YYYY` and `D/M/YYYY` become `DD/MM/YYYY`,
 *    anything that is not three non-empty parts becomes empty.
 * Hebrew letters stay in the name; every other character outside `[\w\s-]` is dropped and runs of whitespace become `_`.
 * The server names its own download (a lossy ASCII slug, reports.py `_slug`), so the client always saves under THIS name (decision R11).
 */

/** The env checkboxes in the order the legacy page lists them (`index.html:271-274`); every other order or value is a deviation from the old output. */
export const ENV_STAGE_ORDER = ['dev', 'test', 'prod', 'preprod'] as const;

/** The stored comma-joined env text as the legacy DOM would hold it: known stages only, in DOM order. */
export function normalizeEnvStages(env: string | null | undefined): string[] {
  const values = env ? env.split(',').map((s) => s.trim()) : [];
  return ENV_STAGE_ORDER.filter((stage) => values.includes(stage));
}

/** `setDateFromDDMMYYYY` (findings.js:1117-1126) as a pure function: the value the date input holds after a snapshot is applied. */
export function normalizeReportDate(value: string | null | undefined): string {
  if (!value || typeof value !== 'string') return '';
  const parts = value.split(/[.\-/]/);
  if (parts.length !== 3) return '';
  const [d, m, y] = parts;
  if (!d || !m || !y) return '';
  return `${d.padStart(2, '0')}/${m.padStart(2, '0')}/${y}`;
}

/** Only what the name reads. */
export interface FileNameMeta {
  client?: string | null | undefined;
  cloud?: string | null | undefined;
  env?: string | null | undefined;
  reportDate?: string | null | undefined;
}

/** findings.js:2647 (the legacy text inputs never held a line break, so CR/LF go first): trim, drop everything but word characters, Hebrew letters, whitespace and `-`, then whitespace runs -> `_`. */
const sanitize = (v: string | null | undefined): string => (v || '').replace(/[\r\n]/g, '').trim().replace(/[^\w֐-׿\s-]/g, '').replace(/\s+/g, '_');

/** `buildFilename(meta, 'pdf')`: findings.js:2646-2658. `ext` has no dot. */
export function buildFilename(meta: FileNameMeta, ext: string): string {
  const client = sanitize(meta.client);
  const cloud = sanitize(meta.cloud);
  const envStages = normalizeEnvStages(meta.env).join('-');
  const date = normalizeReportDate(meta.reportDate).trim().replace(/\//g, '-');
  const parts = ['cspm_report'];
  if (client) parts.push(client);
  if (cloud) parts.push(cloud);
  if (envStages) parts.push(envStages);
  if (date) parts.push(date);
  return `${parts.join('_')}.${ext}`;
}

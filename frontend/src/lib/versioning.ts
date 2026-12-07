import { PRODUCT_LIMITS } from './productRules';

/**
 * Product version / draft model (backend/routes/products.py `_next_version`, `save_version`; pipeline.py `_next_major_version`).
 *  - Saving always creates a DRAFT; publishing is a second call. At most one draft exists per product.
 *  - While a draft exists a new Major/Minor version is blocked (HTTP 409 `draft_exists` copy); the only legal save is
 *    "update the draft" (`version_type = draft`, keeps the draft's version string). With no draft that mode is a 400.
 *  - Next version after a PUBLISHED one: Major -> (X+1).0; Minor -> X.(Y+1), rolling over to (X+1).0 when Y+1 reaches 10.
 *  - A Wiz scan ALWAYS creates a Major draft (and fails with `draft_exists` if a draft is already open).
 *  - Pipeline status derives from the last PUBLISHED version only (`_last_published`), never from a draft.
 */
export type VersionSaveKind = 'major' | 'minor' | 'draft';
export type VersionStatus = 'draft' | 'published';

export interface VersionLike {
  version: string;
  status: VersionStatus;
}

export type VersionPlan = { ok: true; version: string; kind: VersionSaveKind } | { ok: false; reason: 'draft_exists' | 'no_draft' };

/** `latest` = the most recently saved version (the backend orders by id); a draft is open when it is a draft. */
export const draftExists = (latest: VersionLike | null | undefined): boolean => latest?.status === 'draft';

function parse(version: string): [number, number] | null {
  const parts = version.split('.');
  const major = Number.parseInt(parts[0] ?? '', 10);
  const minor = Number.parseInt(parts[1] ?? '', 10);
  return Number.isNaN(major) || Number.isNaN(minor) ? null : [major, minor];
}

/** Pure arithmetic of the next version string after a published `version` (minor rolls over at x.9 -> (X+1).0). */
export function nextVersionAfter(version: string, kind: 'major' | 'minor'): string {
  const parsed = parse(version);
  if (!parsed) return '1.0';
  const [major, minor] = parsed;
  if (kind === 'major' || minor + 1 >= 10) return `${major + 1}.0`;
  return `${major}.${minor + 1}`;
}

/** Version string a save of `kind` would produce, or why it is blocked. */
export function planNextVersion(latest: VersionLike | null | undefined, kind: VersionSaveKind): VersionPlan {
  if (kind === 'draft') return latest?.status === 'draft' ? { ok: true, version: latest.version, kind } : { ok: false, reason: 'no_draft' };
  if (!latest) return { ok: true, version: '1.0', kind };
  if (latest.status === 'draft') return { ok: false, reason: 'draft_exists' };
  return { ok: true, version: nextVersionAfter(latest.version, kind), kind };
}

/** What a scan does: always a Major draft; blocked while a draft is open. */
export function planScanDraft(latest: VersionLike | null | undefined): VersionPlan {
  if (!latest) return { ok: true, version: '1.0', kind: 'major' };
  if (latest.status === 'draft') return { ok: false, reason: 'draft_exists' };
  return { ok: true, version: nextVersionAfter(latest.version, 'major'), kind: 'major' };
}

/** Newest PUBLISHED version of a list ordered oldest-first (what the pipeline status is derived from). */
export function lastPublished<T extends VersionLike>(versions: readonly T[]): T | null {
  for (let i = versions.length - 1; i >= 0; i -= 1) if (versions[i]?.status === 'published') return versions[i] ?? null;
  return null;
}

export const VERSION_NOTES_MAX = PRODUCT_LIMITS.versionNotesMax;

/* ------------------------------------------------------------------ environments (user round 2026-12-07, item h; plan .plan/ui-upgrade/version-environments.md) */
/**
 * Versions are numbered per (product, ENVIRONMENT): prod 1.0 and dev 1.0 coexist ('' = no environment, every version from before). The frontend
 * identifies one version with an opaque KEY: the plain number when the environment is '' (so every old address, test and stored value is unchanged)
 * and `<environment>@<number>` otherwise. Only the API layer (`api/endpoints`) splits a key back into `/versions/<number>?env=<environment>`; screens
 * that DISPLAY a version use `versionLabel` / `parseVersionKey`, never the raw key.
 */
export const ENVIRONMENTS = ['prod', 'preprod', 'dev', 'test'] as const;
export type VersionEnvironment = (typeof ENVIRONMENTS)[number];
export const isVersionEnvironment = (v: string): v is VersionEnvironment => (ENVIRONMENTS as readonly string[]).includes(v);

export const versionKey = (environment: string, version: string): string => (environment ? `${environment}@${version}` : version);

export function parseVersionKey(key: string): { environment: string; version: string } {
  const at = key.indexOf('@');
  return at < 0 ? { environment: '', version: key } : { environment: key.slice(0, at), version: key.slice(at + 1) };
}

/** `v1.0` for no environment, `prod · v1.0` otherwise (the label of a version in a list, a toast, a title). */
export function versionLabel(key: string): string {
  const { environment, version } = parseVersionKey(key);
  return environment ? `${environment} · v${version}` : `v${version}`;
}

/** `1.0` for no environment, `1.0 (prod)` otherwise: the version in a sentence ("Draft {version} is open"). */
export function versionText(key: string): string {
  const { environment, version } = parseVersionKey(key);
  return environment ? `${version} (${environment})` : version;
}

/** The rows of ONE environment line, in the order given (versions of a product are numbered inside their own line). */
export const inEnvironment = <T extends { environment: string }>(rows: readonly T[], environment: string): T[] => rows.filter((r) => r.environment === environment);

/**
 * The environment a report starts saving into: the environment of the version the report was loaded from / last saved as (`ctx.loaded.version` key),
 * else the ONE stage ticked in the report details (`meta.env`, comma-joined), else the environment of the product's newest version, else '' (none).
 */
export function defaultSaveEnvironment(loadedKey: string | null, metaEnv: string, newestEnvironment: string): string {
  if (loadedKey) return parseVersionKey(loadedKey).environment;
  const stages = metaEnv.split(',').map((e) => e.trim().toLowerCase()).filter(isVersionEnvironment);
  if (stages.length === 1 && stages[0]) return stages[0];
  return newestEnvironment;
}

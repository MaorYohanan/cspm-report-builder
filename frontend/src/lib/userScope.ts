/**
 * Per-user localStorage scoping of the working report (security audit FE-6, 2026-12-13).
 *
 * The autosave of the working report (findings, client names, evidence images) used to sit in ONE shared key, so on a shared browser the next person to
 * sign in saw (and could export) the previous user's report. Now the report's storage keys carry a suffix derived from the signed-in e-mail:
 *
 *     cspm_report_autosave            ->  cspm_report_autosave::<hash of the e-mail>
 *
 * - The scope is resolved ONCE, before the first render (`resolveStorageUser`, called by main.tsx), because the report store hydrates synchronously.
 * - With sign-in off (tests / `AUTH_DISABLED`), a failed request or no e-mail the scope stays empty and the keys are the old unscoped ones.
 * - One-time migration: when the user's scoped key is absent and the old unscoped key exists, the old value moves to the scoped key (the first user to sign
 *   in on this browser inherits the pre-existing autosave, exactly what they had before) and the unscoped copy is removed.
 * - Logout (`clearUserData`) removes every per-user key (scoped and unscoped); theme, language, density, sidebar, AI model and the export preferences
 *   are UI preferences and stay.
 * - Round 2 (N10): the saved Wiz queries and the notification read state are scoped the same way, and a /api/me that is slow, unreachable or answers 5xx
 *   (identity UNKNOWN) never makes the app fall back to the shared unscoped keys: `resolveStorageUserUntilKnown` keeps retrying and main.tsx renders
 *   (and so reads / writes the autosave) only once the answer is definitive (a user, or "no sign-in": sign-in off / 401 / not the app's API).
 *
 * The hash is a 2 x 32 bit FNV-1a: it keeps the e-mail out of the key name, it is NOT a security boundary (localStorage is readable by the origin anyway).
 */

/** The per-user keys, unscoped names. The scoped variants are `<name>::<hash>`. */
export const PER_USER_KEYS = [
  'cspm_report_autosave',
  'cspm2_report_ctx',
  'cspm2_report_backup_prev',
  'cspm2_report_autosave_corrupt',
  'cspm_report_defaults',
  'cspm2_report_baseline',
  // Round 2 (N10): saved Wiz queries and the notification read state are per user too.
  'cspm_wizi_presets',
  'cspm2_notif_read',
] as const;

let scope = '';

function fnv1a(text: string, seed: number): string {
  let h = seed;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/** The suffix of an e-mail (case-insensitive), '' for none. */
export function scopeOf(email: string | null | undefined): string {
  const e = (email ?? '').trim().toLowerCase();
  return e ? `${fnv1a(e, 0x811c9dc5)}${fnv1a(`cspm:${e}`, 0x1b873593)}` : '';
}

/** The key to use now: scoped when a user is known, the plain key otherwise. */
export function scopedKey(base: string): string {
  return scope ? `${base}::${scope}` : base;
}

export function currentScope(): string {
  return scope;
}

const storageOrNull = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

/** Sets the scope for the rest of the page's life and migrates the old unscoped keys once. Safe with blocked storage. */
export function setStorageUser(email: string | null | undefined, storage: Storage | null = storageOrNull()): void {
  scope = scopeOf(email);
  if (!scope || !storage) return;
  try {
    for (const base of PER_USER_KEYS) {
      const old = storage.getItem(base);
      if (old === null) continue;
      if (storage.getItem(`${base}::${scope}`) === null) storage.setItem(`${base}::${scope}`, old);
      storage.removeItem(base);
    }
  } catch {
    /* blocked or full storage: the old keys stay where they are and nothing is lost */
  }
}

/** Test seam: back to the unscoped state. */
export function resetStorageScope(): void {
  scope = '';
}

/**
 * Logout: removes the working report and the other per-user data of this browser (the scoped keys of EVERY user that ever signed in here, the old unscoped keys,
 * saved Wiz queries, the notification read state). UI preferences are kept.
 */
export function clearUserData(storage: Storage | null = storageOrNull()): void {
  if (!storage) return;
  try {
    const doomed: string[] = [];
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (k !== null && PER_USER_KEYS.some((base) => k === base || k.startsWith(`${base}::`))) doomed.push(k);
    }
    for (const k of doomed) storage.removeItem(k);
  } catch {
    /* blocked storage: nothing to clear */
  }
}

/** Outcome of one /api/me attempt: a signed-in user, definitely nobody (sign-in off, 401, not the app's API) or not known yet (timeout, network, 5xx). */
export type StorageUserOutcome = 'user' | 'anonymous' | 'unknown';

/**
 * One attempt to resolve the signed-in user from GET /api/me. Never throws and never waits longer than `timeoutMs`. A slow or failing server is reported as
 * 'unknown' (the scope is NOT touched: the caller must not read or write per-user keys on it); a definitive "nobody" leaves the scope empty.
 */
export async function resolveStorageUser(timeoutMs = 3000, fetchImpl: typeof fetch = fetch): Promise<StorageUserOutcome> {
  try {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetchImpl('/api/me', { credentials: 'same-origin', headers: { Accept: 'application/json' }, signal: ctl.signal });
      if (res.status >= 500) return 'unknown';
      if (!res.ok) return 'anonymous'; // 401 (not signed in: the session hook redirects) and 404 (mock / dev server without the API)
      let body: { email?: unknown } | null;
      try {
        body = (await res.json()) as { email?: unknown } | null;
      } catch {
        return 'anonymous'; // 200 but not JSON: not the app's API (a dev server answering with index.html)
      }
      if (body && typeof body.email === 'string' && body.email.trim()) {
        setStorageUser(body.email);
        return 'user';
      }
      return 'anonymous'; // sign-in off: no e-mail
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return 'unknown'; // timeout (abort) or network error
  }
}

/**
 * Retries `resolveStorageUser` until the answer is definitive (N10): the shared unscoped keys are never used because the server was slow. `onWaiting` is
 * called once, after the first unknown answer (the caller shows a "connecting" notice). `delayMs` is the pause between attempts (capped back-off).
 */
export async function resolveStorageUserUntilKnown(
  opts: { timeoutMs?: number; delayMs?: number; maxDelayMs?: number; fetchImpl?: typeof fetch; onWaiting?: () => void; sleep?: (ms: number) => Promise<void> } = {},
): Promise<'user' | 'anonymous'> {
  const { timeoutMs = 3000, maxDelayMs = 5000, fetchImpl = fetch, onWaiting, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)) } = opts;
  let delay = opts.delayMs ?? 1000;
  let notified = false;
  for (;;) {
    const outcome = await resolveStorageUser(timeoutMs, fetchImpl);
    if (outcome !== 'unknown') return outcome;
    if (!notified) {
      notified = true;
      onWaiting?.();
    }
    await sleep(delay);
    delay = Math.min(delay * 2, maxDelayMs);
  }
}

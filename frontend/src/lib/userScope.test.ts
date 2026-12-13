import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS, type LegacySnapshot } from './report/legacy';
import { normalizeSnapshot } from './report/normalize';
import { readAutosave, writeAutosave, type StorageLike } from './report/persistence';
import { BASELINE_KEY, readBaseline, writeBaseline } from './report/replaceGuard';
import { PER_USER_KEYS, clearUserData, currentScope, resetStorageScope, resolveStorageUser, resolveStorageUserUntilKnown, scopeOf, scopedKey, setStorageUser } from './userScope';
import { loadRead, rehydrateReadNotifications, NOTIF_READ_KEY, useShellStore } from '../app/shellStore';
import { readPresets, writePresets } from '../screens/report/_parts-import/presets';
import { signOutAndClear } from '../data/report/signOut';
import { liveReportDoc } from '../data/report/instances';

/** Security audit FE-6: the working report is stored per signed-in user and wiped on logout (UI preferences stay). */
const snap = (id: string): LegacySnapshot => {
  const r = normalizeSnapshot({ version: 1, meta: { client: 'Acme', reportDate: '03/12/2026', reportVersion: '1.0', reportLang: 'he', coverImage: null }, findings: [{ id, title: `T ${id}`, severity: 'high', category: 'CSPM' }] });
  if (!r.ok) throw new Error('bad snapshot');
  return r.snapshot;
};

beforeEach(() => {
  localStorage.clear();
  resetStorageScope();
});
afterEach(() => {
  localStorage.clear();
  resetStorageScope();
});

describe('scope', () => {
  it('is stable, case-insensitive, differs per user and hides the e-mail', () => {
    expect(scopeOf('Alice@Example.com')).toBe(scopeOf(' alice@example.com '));
    expect(scopeOf('alice@example.com')).not.toBe(scopeOf('bob@example.com'));
    expect(scopeOf('alice@example.com')).not.toContain('alice');
    expect(scopeOf('')).toBe('');
    expect(scopeOf(null)).toBe('');
  });
  it('the keys are plain without a user and `<key>::<hash>` with one; STORAGE_KEYS resolve at call time', () => {
    expect(STORAGE_KEYS.autosave).toBe('cspm_report_autosave');
    setStorageUser('alice@example.com');
    expect(STORAGE_KEYS.autosave).toBe(`cspm_report_autosave::${scopeOf('alice@example.com')}`);
    expect(scopedKey(BASELINE_KEY)).toBe(`cspm2_report_baseline::${currentScope()}`);
    for (const k of [STORAGE_KEYS.ctx, STORAGE_KEYS.backupPrev, STORAGE_KEYS.corrupt, STORAGE_KEYS.defaults]) expect(k).toContain('::');
  });
});

describe('isolation between users', () => {
  const store = (): StorageLike => localStorage;
  it("user B cannot read user A's autosave, baseline or defaults; A gets it back", () => {
    setStorageUser('alice@example.com');
    expect(writeAutosave(store(), snap('CSPM-001')).ok).toBe(true);
    writeBaseline(store(), 'hash-a');
    expect(readAutosave(store()).kind).toBe('ok');

    setStorageUser('bob@example.com');
    expect(readAutosave(store()).kind).toBe('none');
    expect(readBaseline(store())).toBeNull();
    expect(writeAutosave(store(), snap('CSPM-777')).ok).toBe(true);

    setStorageUser('alice@example.com');
    const a = readAutosave(store());
    expect(a.kind === 'ok' && a.snapshot.findings[0]?.id).toBe('CSPM-001');
    expect(readBaseline(store())).toBe('hash-a');
  });
});

describe('one-time migration of the old unscoped keys', () => {
  it('moves them to the first signed-in user and removes the old ones; a second user gets nothing', () => {
    localStorage.setItem('cspm_report_autosave', '{"old":1}');
    localStorage.setItem('cspm2_report_ctx', '{"ctx":1}');
    setStorageUser('alice@example.com');
    expect(localStorage.getItem('cspm_report_autosave')).toBeNull();
    expect(localStorage.getItem(STORAGE_KEYS.autosave)).toBe('{"old":1}');
    expect(localStorage.getItem(STORAGE_KEYS.ctx)).toBe('{"ctx":1}');
    setStorageUser('bob@example.com');
    expect(localStorage.getItem(STORAGE_KEYS.autosave)).toBeNull();
  });
  it('never overwrites a value the user already has under the scoped key', () => {
    localStorage.setItem('cspm_report_autosave', '{"old":1}');
    localStorage.setItem(`cspm_report_autosave::${scopeOf('alice@example.com')}`, '{"mine":1}');
    setStorageUser('alice@example.com');
    expect(localStorage.getItem(STORAGE_KEYS.autosave)).toBe('{"mine":1}');
    expect(localStorage.getItem('cspm_report_autosave')).toBeNull();
  });
  it('without a user (sign-in off) nothing moves', () => {
    localStorage.setItem('cspm_report_autosave', '{"old":1}');
    setStorageUser(null);
    expect(localStorage.getItem('cspm_report_autosave')).toBe('{"old":1}');
  });
});

describe('clearUserData / signOutAndClear', () => {
  const seed = () => {
    setStorageUser('alice@example.com');
    for (const base of PER_USER_KEYS) localStorage.setItem(scopedKey(base), 'x');
    localStorage.setItem(`cspm_report_autosave::${scopeOf('bob@example.com')}`, 'bobs');
    localStorage.setItem('cspm_report_autosave_legacy_unscoped_probe', 'keep-me-not-matching');
    localStorage.setItem('cspm_wizi_presets', '[]');
    localStorage.setItem('cspm2_notif_read', '[]');
    for (const k of ['cspm2_theme', 'cspm2_lang', 'cspm2_density', 'cspm_sidebar_collapsed', 'cspm.aiModel', 'export-pdf-lang']) localStorage.setItem(k, 'pref');
  };
  const keptPrefs = ['cspm2_theme', 'cspm2_lang', 'cspm2_density', 'cspm_sidebar_collapsed', 'cspm.aiModel', 'export-pdf-lang'];

  it('removes every per-user key (scoped for any user, unscoped), saved Wiz queries and notification state; keeps the UI preferences', () => {
    seed();
    localStorage.setItem('cspm_report_autosave', 'unscoped');
    clearUserData();
    const left = Object.keys({ ...localStorage });
    expect(left.sort()).toEqual([...keptPrefs, 'cspm_report_autosave_legacy_unscoped_probe'].sort());
  });

  it('signOutAndClear resets the live store first, clears, POSTs the logout (ends all sessions), then navigates to the GET route; the page-unload flush cannot bring the report back', async () => {
    seed();
    const nav = vi.fn();
    const order: string[] = [];
    const reset = vi.spyOn(liveReportDoc.getState(), 'reset').mockImplementation(() => void order.push('reset'));
    const post = vi.fn(() => {
      order.push('post');
      return Promise.resolve(new Response(null, { status: 302 }));
    });
    nav.mockImplementation(() => order.push('navigate'));
    await signOutAndClear(nav, post);
    expect(order).toEqual(['reset', 'post', 'navigate']);
    expect(post).toHaveBeenCalledWith('/auth/logout');
    expect(nav).toHaveBeenCalledWith('/auth/logout');
    expect(localStorage.getItem(STORAGE_KEYS.autosave)).toBeNull();
    for (const k of keptPrefs) expect(localStorage.getItem(k)).toBe('pref');
    reset.mockRestore();
  });

  it('still clears the browser and navigates when the logout POST fails', async () => {
    seed();
    const nav = vi.fn();
    const reset = vi.spyOn(liveReportDoc.getState(), 'reset').mockImplementation(() => undefined);
    await signOutAndClear(nav, () => Promise.reject(new Error('offline')));
    expect(nav).toHaveBeenCalledWith('/auth/logout');
    expect(localStorage.getItem(STORAGE_KEYS.autosave)).toBeNull();
    reset.mockRestore();
  });
});

describe('resolveStorageUser', () => {
  const resp = (status: number, body: unknown) => (() => Promise.resolve(new Response(JSON.stringify(body), { status }))) as unknown as typeof fetch;
  const hang = ((_u: unknown, init?: RequestInit) => new Promise((_r, rej) => init?.signal?.addEventListener('abort', () => rej(new Error('aborted'))))) as unknown as typeof fetch;
  it('scopes to the e-mail of a signed-in /api/me', async () => {
    expect(await resolveStorageUser(1000, resp(200, { oauth_enabled: true, authenticated: true, email: 'alice@example.com', role: 'editor' }))).toBe('user');
    expect(currentScope()).toBe(scopeOf('alice@example.com'));
  });
  it('sign-in off, a 401, a 404 and a non-JSON 200 are definitive "nobody": unscoped', async () => {
    expect(await resolveStorageUser(1000, resp(200, { oauth_enabled: false, authenticated: true }))).toBe('anonymous');
    expect(await resolveStorageUser(1000, resp(401, { authenticated: false }))).toBe('anonymous');
    expect(await resolveStorageUser(1000, resp(404, {}))).toBe('anonymous');
    const html = (() => Promise.resolve(new Response('<html></html>', { status: 200 }))) as unknown as typeof fetch;
    expect(await resolveStorageUser(1000, html)).toBe('anonymous');
    expect(currentScope()).toBe('');
  });
  it('a network error, a timeout and a 5xx are UNKNOWN (never silently "nobody")', async () => {
    expect(await resolveStorageUser(1000, (() => Promise.reject(new Error('offline'))) as unknown as typeof fetch)).toBe('unknown');
    expect(await resolveStorageUser(20, hang)).toBe('unknown');
    expect(await resolveStorageUser(1000, resp(503, {}))).toBe('unknown');
    expect(currentScope()).toBe('');
  });
});

describe('N10: a slow /api/me never lands one user draft in a shared key', () => {
  it('retries until the identity is known, announces the wait once, and scopes only then', async () => {
    let calls = 0;
    const fetchImpl = ((_u: unknown, init?: RequestInit) => {
      calls += 1;
      if (calls <= 2) return new Promise((_r, rej) => init?.signal?.addEventListener('abort', () => rej(new Error('aborted')))); // too slow
      return Promise.resolve(new Response(JSON.stringify({ email: 'alice@example.com' }), { status: 200 }));
    }) as unknown as typeof fetch;
    const waiting = vi.fn();
    const sleeps: number[] = [];
    // Until the answer arrives nothing may be scoped or migrated, and the old shared key stays untouched.
    localStorage.setItem('cspm_report_autosave', '{"shared":1}');
    const outcome = await resolveStorageUserUntilKnown({ timeoutMs: 10, fetchImpl, onWaiting: waiting, sleep: (ms) => (sleeps.push(ms), Promise.resolve()) });
    expect(outcome).toBe('user');
    expect(calls).toBe(3);
    expect(waiting).toHaveBeenCalledTimes(1);
    expect(sleeps).toEqual([1000, 2000]);
    expect(currentScope()).toBe(scopeOf('alice@example.com'));
    expect(STORAGE_KEYS.autosave).toContain('::');
  });
  it('a definitive "nobody" ends the wait without a notice', async () => {
    const waiting = vi.fn();
    const f = (() => Promise.resolve(new Response('{}', { status: 401 }))) as unknown as typeof fetch;
    expect(await resolveStorageUserUntilKnown({ fetchImpl: f, onWaiting: waiting })).toBe('anonymous');
    expect(waiting).not.toHaveBeenCalled();
    expect(currentScope()).toBe('');
  });
});

describe('N10: saved Wiz queries and the notification read state are per user', () => {
  it('are scoped, migrated once from the old shared keys, and wiped on logout', () => {
    localStorage.setItem('cspm_wizi_presets', '[{"name":"old"}]');
    localStorage.setItem('cspm2_notif_read', '["old|1"]');
    setStorageUser('alice@example.com');
    expect(localStorage.getItem('cspm_wizi_presets')).toBeNull();
    expect(localStorage.getItem('cspm2_notif_read')).toBeNull();
    expect(localStorage.getItem(`cspm_wizi_presets::${currentScope()}`)).toBe('[{"name":"old"}]');
    expect(readPresets().map((p) => p.name)).toEqual(['old']);
    expect(loadRead().has('old|1')).toBe(true);

    setStorageUser('bob@example.com'); // second user on the same browser: nothing of alice
    expect(readPresets()).toEqual([]);
    expect(loadRead().has('old|1')).toBe(false);
    expect(writePresets([{ name: 'bobs' } as never])).toBe(true);
    useShellStore.setState({ readNotificationIds: new Set(['b|2']) });
    useShellStore.getState().markNotificationRead('b|3');
    expect(JSON.parse(localStorage.getItem(`${NOTIF_READ_KEY}::${scopeOf('bob@example.com')}`) ?? '[]')).toEqual(['b|2', 'b|3']);
    expect(localStorage.getItem(NOTIF_READ_KEY)).toBeNull();

    setStorageUser('alice@example.com');
    expect(readPresets().map((p) => p.name)).toEqual(['old']);
    rehydrateReadNotifications();
    expect(useShellStore.getState().readNotificationIds.has('old|1')).toBe(true);
    expect(useShellStore.getState().readNotificationIds.has('b|3')).toBe(false);

    clearUserData();
    expect(Object.keys({ ...localStorage }).filter((k) => k.startsWith('cspm_wizi_presets') || k.startsWith('cspm2_notif_read'))).toEqual([]);
  });
});

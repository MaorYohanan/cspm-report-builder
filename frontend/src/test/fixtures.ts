import type { MockRoute } from './fetchMock';

/**
 * The RECORDED real API responses (scripts/record-api-fixtures.py -> src/api/__fixtures__/*.json), loaded for tests.
 * Each file is `{url, status, body}`. `liveRoutes()` turns them into fetch-mock routes: the registry, shell and session
 * tests replay what the real Flask app answered.
 */
export interface RecordedFixture<T = unknown> {
  url: string;
  status: number;
  body: T;
}

const files = import.meta.glob<RecordedFixture>('../api/__fixtures__/*.json', { eager: true, import: 'default' });

export function fixture<T = unknown>(name: string): RecordedFixture<T> {
  const f = files[`../api/__fixtures__/${name}.json`];
  if (!f) throw new Error(`no recorded fixture "${name}" (run python scripts/record-api-fixtures.py)`);
  return f as RecordedFixture<T>;
}

/** The body of a recorded fixture. */
export const fixtureBody = <T = unknown>(name: string): T => fixture<T>(name).body;

/** Names of the recorded responses (the `_meta` file describing the recording is not one). */
export const fixtureNames = (): string[] =>
  Object.keys(files)
    .map((p) => p.replace('../api/__fixtures__/', '').replace('.json', ''))
    .filter((n) => !n.startsWith('_'));

/** What the recorder says about the recording (rows in the copy, what was seeded inside it). */
export const fixtureMeta = (): Record<string, unknown> => files['../api/__fixtures__/_meta.json'] as unknown as Record<string, unknown>;

/** Replays one fixture on its recorded URL path. */
export function replay(name: string, overrides: Partial<MockRoute> = {}): MockRoute {
  const f = fixture(name);
  return { url: f.url.split('?')[0]!, status: f.status, body: f.body, ...overrides };
}

export interface LiveRoutesOptions {
  /** Which /api/me answer to replay (default: OAuth off, i.e. local dev: everything is allowed). */
  me?: 'me.oauth-off' | 'me.oauth-editor' | 'me.oauth-anonymous';
  /** Extra / overriding routes, placed first. */
  extra?: readonly MockRoute[];
}

/** The read-only endpoints of the live shell and the registry, answered from the recorded responses. */
export function liveRoutes({ me = 'me.oauth-off', extra = [] }: LiveRoutesOptions = {}): MockRoute[] {
  return [
    ...extra,
    replay(me),
    replay('health.ai-off'),
    replay('products.list'),
    replay('pipeline'),
    replay('exceptions'),
    replay('audit-log'),
    replay('templates.active'),
    replay('products.detail'),
    { url: /^\/api\/products\/[^/]+\/versions$/, body: fixtureBody('versions.list') },
  ];
}

/** Role-gated session answers for tests that need a viewer / editor / admin with OAuth on. */
export const meAs = (role: 'viewer' | 'editor' | 'admin', email = `${role}@example.com`): MockRoute => ({
  url: '/api/me',
  body: { oauth_enabled: true, authenticated: true, email, role },
});

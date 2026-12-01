// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { buildJobs, parseArgs } from '../../scripts/screens-shoot.mjs';
import { parseRegistry, selectScreens, shotName } from '../../scripts/lib/registry-parse.mjs';
import { SCREENS } from './registry';

describe('screens-shoot harness (pure parts)', () => {
  it('parses the registry source exactly like the TypeScript registry', () => {
    const parsed = parseRegistry();
    expect(parsed.map((p) => [p.id, p.area, p.path, p.owner, p.chrome, p.file])).toEqual(SCREENS.map((s) => [s.id, s.area, s.path, s.owner, s.chrome, s.file]));
  });

  it('--only matches ids, areas and owner groups and rejects unknown names', () => {
    const all = parseRegistry();
    expect(selectScreens(all, 'login,report-findings').map((s) => s.id)).toEqual(['report-findings', 'login']);
    expect(selectScreens(all, 'products')).toHaveLength(6);
    expect(selectScreens(all, 'governance-admin')).toHaveLength(9);
    expect(selectScreens(all, '')).toHaveLength(23);
    expect(() => selectScreens(all, 'nope')).toThrow(/matches nothing/);
  });

  it('builds the screenshot file name as <area>-<id>-<theme>-<lang>-<state>[-compact].png', () => {
    expect(shotName({ area: 'report', id: 'report-findings' }, { theme: 'studio', lang: 'he', state: 'default', density: 'comfortable' })).toBe('report-report-findings-studio-he-default.png');
    expect(shotName({ area: 'auth', id: 'login' }, { theme: 'command', lang: 'en', state: 'error', density: 'compact' })).toBe('auth-login-command-en-error-compact.png');
  });

  it('parses the CLI and expands the job matrix', () => {
    const opts = parseArgs(['--port', '5176', '--only', 'login', '--themes', 'studio,command', '--langs', 'he,en', '--states', 'default,empty', '--density', 'comfortable,compact', '--axe']);
    expect(opts).toMatchObject({ port: 5176, axe: true, themes: ['studio', 'command'], langs: ['he', 'en'], states: ['default', 'empty'], density: ['comfortable', 'compact'] });
    const jobs = buildJobs(selectScreens(parseRegistry(), 'login'), opts);
    expect(jobs).toHaveLength(2 * 2 * 2 * 2);
  });

  it('refuses ports of other tools and unknown option values', () => {
    for (const port of ['8080', '8765', '5173', '5174', '5175']) expect(() => parseArgs(['--port', port])).toThrow(/refusing port/);
    expect(() => parseArgs(['--themes', 'neon'])).toThrow(/unknown neon/);
    expect(() => parseArgs(['--states', 'weird'])).toThrow(/unknown weird/);
    expect(() => parseArgs(['--host', 'example.com'])).toThrow(/--host/);
    expect(() => parseArgs(['--bogus'])).toThrow(/unknown argument/);
  });
});

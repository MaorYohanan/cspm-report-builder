import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ACTIVITY, NOTIFICATIONS, PALETTE_ENTRIES } from '../mocks';
import { LIVE_ROUTES } from '../app/liveRoutes';
import { mockRoutes, routes } from '../router';
import { areaEntry, findScreenByPath, OWNER_AREAS, SCREENS, SCREEN_AREAS, SCREEN_BY_ID, screensOfArea } from './registry';
import { screenStatus } from './screenStatus';

const SCREENS_DIR = join(process.cwd(), 'src', 'screens');

/** The exact stub files the screen authors were promised (the contract of the Phase 2 prep). */
const EXPECTED_FILES = [
  'overview/Overview.tsx',
  'report/Details.tsx',
  'report/Findings.tsx',
  'report/FindingEdit.tsx',
  'report/WizImport.tsx',
  'report/Review.tsx',
  'report/Export.tsx',
  'products/Registry.tsx',
  'products/ProductVersions.tsx',
  'products/ProductCompare.tsx',
  'products/ProductMemory.tsx',
  'products/ProductScans.tsx',
  'products/ProductSettings.tsx',
  'governance/Exceptions.tsx',
  'governance/FilterRules.tsx',
  'governance/Memory.tsx',
  'library/Library.tsx',
  'admin/Users.tsx',
  'admin/Templates.tsx',
  'admin/AuditLog.tsx',
  'admin/Backup.tsx',
  'auth/Login.tsx',
  'auth/AccessDenied.tsx',
];

describe('screen registry integrity', () => {
  it('has the 23 promised screens, with unique ids and unique paths', () => {
    expect(SCREENS).toHaveLength(23);
    expect(new Set(SCREENS.map((s) => s.id)).size).toBe(SCREENS.length);
    expect(new Set(SCREENS.map((s) => s.path)).size).toBe(SCREENS.length);
    expect(SCREENS.map((s) => s.file).sort()).toEqual([...EXPECTED_FILES].sort());
  });

  it('every path is /mock/<area>/<name> and its area segment matches the entry area', () => {
    for (const s of SCREENS) {
      const m = s.path.match(/^\/mock\/([a-z]+)\/([a-z-]+)(\/[a-z-]+)?$/);
      expect(m, s.path).not.toBeNull();
      expect(m?.[1], s.id).toBe(s.area);
      expect(SCREEN_AREAS).toContain(s.area);
      expect(OWNER_AREAS).toContain(s.owner);
      expect(s.title.he.length).toBeGreaterThan(0);
      expect(s.title.en.length).toBeGreaterThan(0);
    }
  });

  it('every source file exists, is a stub or built screen, and exports the component named after the file', () => {
    for (const s of SCREENS) {
      const abs = join(SCREENS_DIR, s.file);
      expect(existsSync(abs), s.file).toBe(true);
      const src = readFileSync(abs, 'utf8');
      const name = (s.file.split('/').pop() ?? '').replace('.tsx', '');
      expect(src, s.file).toMatch(new RegExp(`export function ${name}\\b`));
    }
  });

  it('has no unregistered screen file (every src/screens/<area>/*.tsx is in the registry)', () => {
    const registered = new Set(SCREENS.map((s) => s.file));
    const found = readdirSync(SCREENS_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('_'))
      .flatMap((d) => readdirSync(join(SCREENS_DIR, d.name)).filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx')).map((f) => `${d.name}/${f}`));
    expect(found.filter((f) => !registered.has(f))).toEqual([]);
  });

  it('every entry resolves to a React component through its lazy loader', async () => {
    for (const s of SCREENS) {
      const component = await s.load();
      expect(typeof component, s.id).toBe('function');
    }
  });

  it('auth screens are the only ones without the app shell', () => {
    expect(SCREENS.filter((s) => s.chrome === 'bare').map((s) => s.id).sort()).toEqual(['access-denied', 'login']);
  });

  it('lookup helpers work', () => {
    expect(findScreenByPath('/mock/report/findings')?.id).toBe('report-findings');
    expect(findScreenByPath('/mock/report/findings/')?.id).toBe('report-findings');
    expect(findScreenByPath('/nope')).toBeUndefined();
    expect(SCREEN_BY_ID.get('login')?.path).toBe('/mock/auth/login');
    expect(areaEntry('report').id).toBe('report-findings');
    expect(screensOfArea('products')).toHaveLength(6);
    for (const a of SCREEN_AREAS) expect(screensOfArea(a).length, a).toBeGreaterThan(0);
  });

  it('each owner group has its own i18n catalogue pair and every owner owns at least one screen', () => {
    for (const owner of OWNER_AREAS) {
      expect(SCREENS.some((s) => s.owner === owner), owner).toBe(true);
      for (const lang of ['he', 'en']) expect(existsSync(join(process.cwd(), 'src', 'i18n', `screens-${owner}.${lang}.json`)), `${owner}.${lang}`).toBe(true);
    }
  });

  it('every fixture route (palette, notifications, activity) points to a registered screen', () => {
    const paths = new Set(SCREENS.map((s) => s.path));
    const targets = [...PALETTE_ENTRIES.map((p) => p.to), ...NOTIFICATIONS.map((n) => n.href), ...ACTIVITY.map((a) => a.href)].filter((x): x is string => !!x);
    for (const t of targets) expect(paths.has(t.split('?')[0] ?? ''), t).toBe(true);
  });

  it('the router builds one lazy route per screen and keeps the legacy routes', () => {
    expect(mockRoutes).toHaveLength(SCREENS.length);
    expect(mockRoutes.every((r) => typeof r.lazy === 'function' && typeof r.path === 'string')).toBe(true);
    const root = routes[0]!.children!;
    // Dev / design pages keep their own group inside the kit shell (their paths are absolute now that '/' is the live Overview).
    const shell = root.find((r) => (r.children ?? []).some((c) => c.path === '/_kit'))!;
    const childPaths = (shell.children ?? []).map((c) => c.path ?? '(index)');
    for (const p of ['/_spike', '/_screens', '/_kit', '/_kit/forms', '/_kit/overlays', '/_kit/data', '/_kit/layout']) expect(childPaths).toContain(p);
  });

  it('the router also mounts every screen with a live route at its live path', () => {
    const live = routes[0]!.children!.find((r) => (r.children ?? []).some((c) => c.path === '/products'))!;
    const livePaths = (live.children ?? []).map((c) => c.path);
    for (const pattern of Object.values(LIVE_ROUTES)) expect(livePaths).toContain(pattern);
  });

  it('screen status: every stub is detected as a stub (and a built one will flip automatically)', () => {
    for (const s of SCREENS) {
      const src = readFileSync(join(SCREENS_DIR, s.file), 'utf8');
      expect(screenStatus(s), s.id).toBe(/<StubBody\b/.test(src) ? 'stub' : 'built');
    }
  });
});

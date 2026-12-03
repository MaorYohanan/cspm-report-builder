// @vitest-environment node
import { describe, expect, it } from 'vitest';

/**
 * GUARD (plan D "both-paths rule", risk R2): `lib/wiz/filters.ts` is the ONLY importer of the rule-matching module in `src/`. Every other caller (a screen, a
 * hook, the pipeline, a mock) must go through `classify` / `exclusionOf`, so no import path can skip the built-in filter or apply the rules in another order.
 * A grep over the source text: tests are excluded, and so is the matcher's own file.
 */
const sources = import.meta.glob<string>('../../**/*.{ts,tsx}', { query: '?raw', eager: true, import: 'default' });

const MATCHER_FILE = 'src/lib/wiz/excludeRules.ts';
const ALLOWED = new Set(['src/lib/wiz/filters.ts', MATCHER_FILE]);
/** Any module specifier that reaches the matcher or the legacy file, or one of the matcher's function names. */
const REACHES_MATCHER = /(?:from\s+|import\(\s*)['"][^'"]*(?:\/excludeRules|exclude_rules)(?:\.[jt]s)?['"]|\b(?:matchRule|firstMatchingRule|isExcludedByRules)\b/;

/** Glob keys are relative to this test file (`./x.ts`, `../../screens/y.ts`): resolve them to `src/...`. */
function norm(p: string): string {
  const parts = ['src', 'lib', 'wiz'];
  for (const seg of p.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.') parts.push(seg);
  }
  return parts.join('/');
}
const isTest = (p: string): boolean => /\.test\.tsx?$/.test(p) || /\.d\.ts$/.test(p);

function offenders(files: Record<string, string>): string[] {
  return Object.entries(files)
    .filter(([p]) => !isTest(p) && !ALLOWED.has(norm(p)))
    .filter(([, text]) => REACHES_MATCHER.test(text))
    .map(([p]) => norm(p));
}

describe('filters.ts is the only importer of the rule matcher', () => {
  it('scans the app source (not an empty glob)', () => {
    const scanned = Object.keys(sources).filter((p) => !isTest(p));
    expect(scanned.length).toBeGreaterThan(100);
    expect(scanned.map(norm)).toContain('src/lib/wiz/filters.ts');
    expect(scanned.map(norm)).toContain(MATCHER_FILE);
  });

  it('filters.ts really imports it (so the guard is not vacuous)', () => {
    const filters = Object.entries(sources).find(([p]) => norm(p) === 'src/lib/wiz/filters.ts')?.[1] ?? '';
    expect(filters).toMatch(/from '\.\/excludeRules'/);
  });

  it('no other non-test file under src/ imports or names the matcher', () => {
    expect(offenders(sources)).toEqual([]);
  });

  it('the guard itself fires on an import, a dynamic import, a legacy import and a bare call', () => {
    expect(offenders({ '../../screens/x.ts': `import { isExcludedByRules } from '../lib/wiz/excludeRules';` })).toEqual(['src/screens/x.ts']);
    expect(offenders({ '../../screens/y.tsx': `const m = await import('../lib/wiz/excludeRules');` })).toEqual(['src/screens/y.tsx']);
    expect(offenders({ '../../data/z.ts': `import { x } from '@legacy/exclude_rules.js';` })).toEqual(['src/data/z.ts']);
    expect(offenders({ '../../mocks/w.ts': `export const hide = (r) => matchRule(r, s);` })).toEqual(['src/mocks/w.ts']);
    expect(offenders({ '../../lib/wiz/filters.ts': `import { firstMatchingRule } from './excludeRules';`, '../../screens/ok.ts': `import { classify } from '../lib/wiz/filters';` })).toEqual([]);
  });
});

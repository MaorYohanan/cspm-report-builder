// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { ESLint } from 'eslint';

/**
 * Phase 6 boundary: `src/lib/wiz` is the pure import library (no React, no zustand, nothing from mocks / api / data / screens / components / kit / app).
 * Enforced twice, like `lib/report`: a static scan of the import lines and the ESLint rule itself (proven below to fire).
 */
const lib = import.meta.glob<string>('./**/*.ts', { query: '?raw', eager: true, import: 'default' });
const sources = Object.entries(lib).filter(([path]) => !path.endsWith('.test.ts'));
const importsOf = (text: string): string[] => {
  const out: string[] = [];
  for (const m of text.matchAll(/^\s*(?:import|export)\s+(?:type\s+)?[^;]*?\sfrom\s+'([^']+)'/gm)) out.push(m[1] ?? '');
  for (const m of text.matchAll(/import\(\s*'([^']+)'\s*\)/g)) out.push(m[1] ?? '');
  return out;
};

describe('lib/wiz import boundary (static)', () => {
  it('scans the files it is supposed to scan', () => {
    expect(sources.length).toBeGreaterThanOrEqual(2);
  });

  it('imports nothing from mocks, api, data, screens, components, kit or app, and no React / zustand', () => {
    for (const [path, text] of sources) {
      for (const spec of importsOf(text)) {
        expect(spec, `${path} imports ${spec}`).not.toMatch(/(^|\/)(mocks|api|data|screens|components|kit|app)(\/|$)/);
        expect(spec, `${path} imports ${spec}`).not.toMatch(/^(react|react-dom|zustand)(\/|$)/);
      }
    }
  });
});

describe('lib/wiz import boundary (ESLint rule is live)', () => {
  const lint = async (code: string, filePath: string): Promise<string[]> => {
    const eslint = new ESLint({ cwd: process.cwd() });
    const [res] = await eslint.lintText(code, { filePath });
    return (res?.messages ?? []).filter((m) => m.ruleId === 'no-restricted-imports').map((m) => m.message);
  };

  it('fires for a fixture import, a React import and an api import in src/lib/wiz', async () => {
    expect((await lint(`import { FINDINGS } from '../../mocks';\nexport const x = FINDINGS;`, 'src/lib/wiz/x.ts')).join()).toMatch(/may import only from src\/lib/);
    expect((await lint(`import { useState } from 'react';\nexport const x = useState;`, 'src/lib/wiz/x.ts')).join()).toMatch(/no React/);
    expect((await lint(`import { apiFetch } from '../../api/client';\nexport const x = apiFetch;`, 'src/lib/wiz/x.ts')).length).toBeGreaterThan(0);
  });

  it('allows lib-internal and @legacy imports and does not touch the rest of the app', async () => {
    expect(await lint(`import type { LegacyFinding } from '../report/legacy';\nexport type X = LegacyFinding;`, 'src/lib/wiz/x.ts')).toEqual([]);
    expect(await lint(`import { FINDINGS } from '../../mocks';\nexport const x = FINDINGS;`, 'src/screens/report/x.ts')).toEqual([]);
  });
});

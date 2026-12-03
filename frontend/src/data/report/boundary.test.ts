// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { ESLint } from 'eslint';

/**
 * R7: the report document must never be seedable from fixtures except through `src/mocks/reportDoc.ts` (+ the mock ports),
 * and `src/lib/report` must stay pure. Enforced twice: a static scan of the import lines (this test, fast, no tooling needed)
 * and the ESLint rule itself (`eslint.config.js`, proven below to fire).
 */
const lib = import.meta.glob<string>('../../lib/report/*.ts', { query: '?raw', eager: true, import: 'default' });
const data = import.meta.glob<string>('./*.ts', { query: '?raw', eager: true, import: 'default' });

const sources = (files: Record<string, string>) => Object.entries(files).filter(([path]) => !path.endsWith('.test.ts'));
const importsOf = (text: string): Array<{ spec: string; typeOnly: boolean }> => {
  const out: Array<{ spec: string; typeOnly: boolean }> = [];
  for (const m of text.matchAll(/^\s*(import|export)\s+(type\s+)?[^;]*?\sfrom\s+'([^']+)'/gm)) out.push({ spec: m[3] ?? '', typeOnly: !!m[2] });
  for (const m of text.matchAll(/import\(\s*'([^']+)'\s*\)/g)) out.push({ spec: m[1] ?? '', typeOnly: false });
  return out;
};

describe('import boundary (static)', () => {
  it('scans the files it is supposed to scan', () => {
    expect(sources(lib).length).toBeGreaterThanOrEqual(8);
    expect(sources(data).length).toBeGreaterThanOrEqual(7);
  });

  it('src/lib/report imports nothing from mocks, api, data, screens, components, kit or app, and no React / zustand', () => {
    for (const [path, text] of sources(lib)) {
      for (const { spec } of importsOf(text)) {
        expect(spec, `${path} imports ${spec}`).not.toMatch(/(^|\/)(mocks|api|data|screens|components|kit|app)(\/|$)/);
        expect(spec, `${path} imports ${spec}`).not.toMatch(/^(react|react-dom|zustand)(\/|$)/);
      }
    }
  });

  it('src/data/report reads no fixture value: type imports from mocks only, plus mocks/reportDoc (instances.ts) and mocks/reportPorts (ports.ts)', () => {
    for (const [path, text] of sources(data)) {
      const file = path.replace('./', '');
      for (const { spec, typeOnly } of importsOf(text)) {
        if (!/(^|\/)mocks(\/|$)/.test(spec)) continue;
        if (typeOnly) continue;
        const allowed = (file === 'instances.ts' && /mocks\/reportDoc$/.test(spec)) || (file === 'ports.ts' && /mocks\/reportPorts$/.test(spec));
        expect(allowed, `${path} imports the fixture module ${spec}`).toBe(true);
      }
    }
  });
});

describe('import boundary (ESLint rule is live)', () => {
  const lint = async (code: string, filePath: string): Promise<string[]> => {
    const eslint = new ESLint({ cwd: process.cwd() });
    const [res] = await eslint.lintText(code, { filePath });
    return (res?.messages ?? []).filter((m) => m.ruleId === 'no-restricted-imports').map((m) => m.message);
  };

  it('fires for a fixture import in src/lib/report, a React import, and an api import', async () => {
    expect((await lint(`import { FINDINGS } from '../../mocks';\nexport const x = FINDINGS;`, 'src/lib/report/x.ts')).join()).toMatch(/may import only from src\/lib/);
    expect((await lint(`import { useState } from 'react';\nexport const x = useState;`, 'src/lib/report/x.ts')).join()).toMatch(/no React/);
    expect((await lint(`import { apiFetch } from '../../api/client';\nexport const x = apiFetch;`, 'src/lib/report/x.ts')).length).toBeGreaterThan(0);
  });

  it('fires for a fixture VALUE import in src/data/report but allows type imports and the two seed modules in their own files', async () => {
    expect((await lint(`import { FINDINGS } from '../../mocks/findings';\nexport const x = FINDINGS;`, 'src/data/report/store.ts')).length).toBeGreaterThan(0);
    expect(await lint(`import type { Finding } from '../../mocks/types';\nexport type X = Finding;`, 'src/data/report/workFinding.ts')).toEqual([]);
    expect(await lint(`import { mockReportSnapshot } from '../../mocks/reportDoc';\nexport const x = mockReportSnapshot;`, 'src/data/report/instances.ts')).toEqual([]);
    expect((await lint(`import { mockReportSnapshot } from '../../mocks/reportDoc';\nexport const x = mockReportSnapshot;`, 'src/data/report/hooks.ts')).length).toBeGreaterThan(0);
    expect((await lint(`import { FINDINGS } from '../../mocks/findings';\nexport const x = FINDINGS;`, 'src/data/report/instances.ts')).length).toBeGreaterThan(0);
  });

  it('does not touch the rest of the app', async () => {
    expect(await lint(`import { FINDINGS } from '../../mocks';\nexport const x = FINDINGS;`, 'src/screens/report/x.ts')).toEqual([]);
  });
});

// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { ESLint } from 'eslint';
import stylelint from 'stylelint';

/* Proves the design rules are enforced by tooling, not by convention. */

async function eslintMessages(code: string): Promise<string[]> {
  const eslint = new ESLint({ cwd: process.cwd() });
  const [res] = await eslint.lintText(code, { filePath: 'src/components/Sample.tsx' });
  return (res?.messages ?? []).filter((m) => m.ruleId === 'no-restricted-syntax').map((m) => m.message);
}

async function stylelintWarnings(code: string, file: string): Promise<string[]> {
  const out = await stylelint.lint({ code, codeFilename: file, cwd: process.cwd() });
  return (out.results[0]?.warnings ?? []).map((w) => w.text);
}

describe('ESLint design rules (TSX)', () => {
  it('bans inline style colour literals', async () => {
    const msgs = await eslintMessages(`export const A = () => <div style={{ color: '#ff0000' }} />;`);
    expect(msgs.join()).toMatch(/Raw colour literal/);
    expect((await eslintMessages(`export const B = () => <div style={{ background: 'rgb(1, 2, 3)' }} />;`)).length).toBeGreaterThan(0);
    expect((await eslintMessages(`export const C = () => <div style={{ background: 'oklch(0.5 0.1 200)' }} />;`)).length).toBeGreaterThan(0);
  });

  it('bans raw hex in strings and templates', async () => {
    expect((await eslintMessages(`export const c = "#1f2937";`)).length).toBeGreaterThan(0);
    expect((await eslintMessages('export const c = `border-[#abc]`;')).length).toBeGreaterThan(0);
  });

  it('bans physical Tailwind classes', async () => {
    for (const cls of ['ml-4', 'pr-2', 'text-left', 'left-0', 'rounded-l-md', 'border-r', 'hover:ml-2']) {
      const msgs = await eslintMessages(`export const A = () => <div className="flex ${cls}" />;`);
      expect(msgs.join(), cls).toMatch(/Physical Tailwind class/);
    }
  });

  it('allows tokens, var() and logical utilities', async () => {
    const ok = `export const A = () => <div className="ms-2 pe-3 text-start start-0 rounded-s-md bg-surface text-sev-critical" style={{ background: 'var(--bg-surface)' }} />;`;
    expect(await eslintMessages(ok)).toEqual([]);
  });
});

describe('Stylelint design rules (CSS)', () => {
  it('bans colour literals outside tokens', async () => {
    const w = await stylelintWarnings('a {\n  color: #fff;\n}\n', 'src/styles/base.css');
    expect(w.join()).toMatch(/hex/i);
    const w2 = await stylelintWarnings('a {\n  color: rgb(1 2 3);\n}\n', 'src/styles/base.css');
    expect(w2.length).toBeGreaterThan(0);
    const w3 = await stylelintWarnings('a {\n  color: oklch(50% 0.1 200);\n}\n', 'src/styles/base.css');
    expect(w3.length).toBeGreaterThan(0);
  });

  it('allows colour literals inside src/styles/tokens/**', async () => {
    const w = await stylelintWarnings(':root {\n  --x: #fff;\n  --y: rgb(1 2 3 / 50%);\n}\n', 'src/styles/tokens/themes/x.css');
    expect(w).toEqual([]);
  });

  it('bans physical properties and values', async () => {
    for (const decl of ['margin-left: 4px', 'padding-right: 4px', 'border-left: 1px solid', 'left: 0', 'right: 0', 'float: left', 'text-align: right', 'border-top-left-radius: 4px']) {
      const w = await stylelintWarnings(`a {\n  ${decl};\n}\n`, 'src/styles/base.css');
      expect(w.length, decl).toBeGreaterThan(0);
    }
  });

  it('allows logical properties', async () => {
    const w = await stylelintWarnings('a {\n  margin-inline-start: 4px;\n  inset-inline-end: 0;\n  text-align: start;\n  border-start-start-radius: 2px;\n}\n', 'src/styles/base.css');
    expect(w).toEqual([]);
  });
});

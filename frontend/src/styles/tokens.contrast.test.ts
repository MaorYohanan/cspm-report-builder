import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { deltaE, evaluate, failures, lab, matrix, parseThemes, pairs, ratio, ROW_STATE_MIN_DE, rowStateDistances, SOFT_VS_LIGHT_MIN_DE, softDistinctnessFailures } from '../../scripts/contrast.mjs';

describe('design tokens: WCAG contrast gate', () => {
  const themes = parseThemes();

  it('defines exactly the three themes', () => {
    expect(Object.keys(themes).sort()).toEqual(['dark', 'light', 'soft']);
  });

  it('every theme defines the same token set (themes change values, never structure)', () => {
    const ref = Object.keys(themes['light']!).sort();
    for (const [name, tokens] of Object.entries(themes)) {
      expect(Object.keys(tokens).sort(), `theme ${name}`).toEqual(ref);
    }
  });

  it('computes known WCAG ratios correctly', () => {
    expect(ratio('#000000', '#ffffff')).toBeCloseTo(21, 1);
    expect(ratio('#777777', '#ffffff')).toBeCloseTo(4.48, 1);
  });

  it('checks a meaningful number of pairs per theme', () => {
    const result = evaluate(themes);
    for (const { rows } of Object.values(result)) expect(rows.length).toBe(pairs().length);
  });

  it('has no contrast violations in any theme (body/muted >= 4.5, non-text >= 3)', () => {
    const result = evaluate(themes);
    const bad = failures(result);
    expect(bad, `\n${matrix(result)}\n${bad.join('\n')}`).toEqual([]);
  });

  it('FAILS when a token is broken (gate self-check)', () => {
    const broken = structuredClone(themes);
    broken['light']!['--text-muted'] = '#c8c8c8';
    expect(failures(evaluate(broken)).length).toBeGreaterThan(0);
  });

  it('covers the Phase 2 prep tokens in every theme (danger-hover, dimmed text, sidebar badges)', () => {
    const wanted = ['--danger-hover', '--text-dimmed', '--sidebar-badge-danger-bg', '--sidebar-badge-danger-fg', '--sidebar-badge-neutral-bg', '--sidebar-badge-neutral-fg'];
    const checked = new Set(pairs().flatMap(([, fg, bg]) => [fg, bg]));
    for (const [name, tokens] of Object.entries(themes)) {
      for (const token of wanted) {
        expect(tokens[token], `${name} ${token}`).toMatch(/^#[0-9a-f]{3,8}$/i);
        expect(checked.has(token), `${token} is part of a gated pair`).toBe(true);
      }
    }
  });

  it('FAILS when dimmed text or a sidebar badge pair is broken', () => {
    for (const token of ['--text-dimmed', '--sidebar-badge-danger-fg', '--danger-hover']) {
      const broken = structuredClone(themes);
      broken['dark']![token] = token === '--sidebar-badge-danger-fg' ? broken['dark']!['--sidebar-badge-danger-bg']! : '#222222';
      expect(failures(evaluate(broken)).length, token).toBeGreaterThan(0);
    }
  });

  it('legacy theme ids stay selectable in CSS (alias selectors) without becoming extra themes', () => {
    const dir = join(process.cwd(), 'src', 'styles', 'tokens', 'themes');
    expect(readFileSync(join(dir, 'light.css'), 'utf8')).toContain('[data-theme="studio"]');
    expect(readFileSync(join(dir, 'soft.css'), 'utf8')).toContain('[data-theme="calm"]');
    expect(readFileSync(join(dir, 'dark.css'), 'utf8')).toContain('[data-theme="command"]');
    expect(Object.keys(themes)).not.toContain('studio');
  });

  it('exposes rounded-none / rounded-s-none / rounded-e-none and the new colour utilities', () => {
    const css = readFileSync(join(process.cwd(), 'src', 'styles', 'index.css'), 'utf8');
    for (const u of ['rounded-none', 'rounded-s-none', 'rounded-e-none']) expect(css).toContain(`@utility ${u} {`);
    for (const c of ['--color-danger-hover', '--color-dimmed', '--color-sidebar-badge-danger', '--color-sidebar-badge-neutral']) expect(css).toContain(c);
  });
});

describe('Soft is a different mood than Light (perceptual distance, CIELAB dE76)', () => {
  const themes = parseThemes();
  const light = themes['light']!;
  const soft = themes['soft']!;

  // Thresholds live next to the code (scripts/contrast.mjs): page/card/input >= 8, sidebar >= 20.
  it.each(Object.entries(SOFT_VS_LIGHT_MIN_DE))('%s differs from Light by at least %d dE', (token, min) => {
    const d = deltaE(light[token]!, soft[token]!);
    expect(d, `${token}: ${light[token]} vs ${soft[token]} = ${d.toFixed(1)}`).toBeGreaterThanOrEqual(min);
  });

  it('the Soft page is mid-tone and its lightest surfaces are visibly off-white (L* 86-93 vs Light >= 97)', () => {
    const L = (hex: string) => lab(hex)[0]!;
    expect(L(light['--bg-surface']!)).toBeGreaterThanOrEqual(97);
    for (const t of ['--bg-surface', '--bg-raised', '--bg-input']) {
      expect(L(soft[t]!), t).toBeGreaterThanOrEqual(86);
      expect(L(soft[t]!), t).toBeLessThanOrEqual(93);
    }
    expect(L(soft['--bg-base']!)).toBeLessThan(L(soft['--bg-surface']!));
  });

  it('the Soft sidebar is not navy and sits far from Dark chrome too', () => {
    expect(deltaE(soft['--sidebar-bg']!, themes['dark']!['--sidebar-bg']!)).toBeGreaterThanOrEqual(10);
    const [, a, b] = lab(soft['--sidebar-bg']!) as [number, number, number];
    const [, la, lb] = lab(light['--sidebar-bg']!) as [number, number, number];
    // navy is strongly blue (b* well below 0); Soft chrome is green/neutral and shifted towards green (a* lower than navy's)
    expect(lb).toBeLessThan(-15);
    expect(b).toBeGreaterThan(-5);
    expect(a).toBeLessThan(la);
  });

  it('FAILS when Soft collapses back to Light surfaces (gate self-check)', () => {
    expect(softDistinctnessFailures(themes)).toEqual([]);
    const broken = structuredClone(themes);
    broken['soft']!['--bg-base'] = light['--bg-base']!;
    broken['soft']!['--sidebar-bg'] = light['--sidebar-bg']!;
    expect(softDistinctnessFailures(broken)).toHaveLength(2);
  });
});

describe('row states: normal / hover / selected / group header / dimmed are pairwise distinguishable in every theme', () => {
  const themes = parseThemes();

  for (const [name, tokens] of Object.entries(themes)) {
    it(`${name}: every pair of row-state surfaces is at least ${ROW_STATE_MIN_DE} dE apart`, () => {
      const dist = rowStateDistances(tokens);
      expect(dist).toHaveLength(10); // 5 states -> 10 pairs
      const bad = dist.filter(([, , d]) => d < ROW_STATE_MIN_DE).map(([a, b, d]) => `${a} vs ${b} = ${d.toFixed(1)}`);
      expect(bad, bad.join('; ')).toEqual([]);
    });

    it(`${name}: hover and selected use different indicators; popup and chrome states stay visible`, () => {
      expect(tokens['--row-hover-indicator']).not.toBe(tokens['--row-selected-indicator']);
      expect(deltaE(tokens['--row-hover-indicator']!, tokens['--row-selected-indicator']!), 'indicator colours').toBeGreaterThanOrEqual(ROW_STATE_MIN_DE);
      // the wash a menu / listbox item gets on a popup (bg-raised) and the selected tint on it
      expect(deltaE(tokens['--bg-hover']!, tokens['--bg-raised']!), 'hover on raised').toBeGreaterThanOrEqual(3);
      expect(deltaE(tokens['--bg-selected']!, tokens['--bg-raised']!), 'selected on raised').toBeGreaterThanOrEqual(ROW_STATE_MIN_DE);
      // chrome: sidebar rest vs hover vs active
      expect(deltaE(tokens['--sidebar-hover-bg']!, tokens['--sidebar-active-bg']!), 'sidebar hover vs active').toBeGreaterThanOrEqual(ROW_STATE_MIN_DE);
      expect(deltaE(tokens['--sidebar-bg']!, tokens['--sidebar-hover-bg']!), 'sidebar rest vs hover').toBeGreaterThanOrEqual(ROW_STATE_MIN_DE);
    });
  }

  it('FAILS when hover and group header collapse into the same colour (gate self-check)', () => {
    const broken = structuredClone(themes['soft']!);
    broken['--bg-group-header'] = broken['--bg-hover']!;
    expect(rowStateDistances(broken).some(([, , d]) => d < ROW_STATE_MIN_DE)).toBe(true);
  });

  it('every row-state token is mapped to a Tailwind colour and used by rows.css; group headers have no hover rule', () => {
    const index = readFileSync(join(process.cwd(), 'src', 'styles', 'index.css'), 'utf8');
    for (const c of ['--color-group-header', '--color-dimmed-surface', '--color-row-hover-bar', '--color-row-selected-bar']) expect(index).toContain(c);
    const rows = readFileSync(join(process.cwd(), 'src', 'styles', 'rows.css'), 'utf8');
    for (const t of ['--bg-hover', '--bg-selected', '--bg-group-header', '--bg-dimmed', '--row-hover-indicator', '--row-selected-indicator']) expect(rows).toContain(`var(${t})`);
    expect(rows.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/\.row-group[^{]*:hover/);
  });
});

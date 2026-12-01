// WCAG contrast gate for the design tokens. Parses src/styles/tokens/themes/*.css (hex values only)
// and checks every meaningful foreground/background pair in EVERY theme.
// CLI: node scripts/contrast.mjs [--all]   (exit 1 on any violation; --all prints every pair)
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const THEMES_DIR = join(here, '..', 'src', 'styles', 'tokens', 'themes');

const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'];
const STATUSES = ['success', 'warning', 'danger', 'info'];

/** Parse every theme file into { themeName: { '--token': 'value' } }. Resolves simple var(--x) aliases. */
export function parseThemes(dir = THEMES_DIR) {
  const themes = {};
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.css'))) {
    const css = readFileSync(join(dir, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const [, selector, body] of css.matchAll(/([^{}]+)\{([^}]*)\}/g)) {
      const m = selector.match(/\[data-theme="([\w-]+)"\]/);
      if (!m) continue;
      const tokens = (themes[m[1]] ??= {});
      for (const [, name, value] of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) tokens[name] = value.trim();
    }
  }
  for (const tokens of Object.values(themes)) {
    for (const [k, v] of Object.entries(tokens)) {
      const alias = v.match(/^var\((--[\w-]+)\)$/);
      if (alias && tokens[alias[1]]) tokens[k] = tokens[alias[1]];
    }
  }
  return themes;
}

function hexToRgb(hex) {
  let h = hex.replace('#', '');
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  if (h.length === 8) h = h.slice(0, 6);
  if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
}

export function luminance(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) throw new Error(`not a hex colour: ${hex}`);
  const [r, g, b] = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** sRGB hex -> CIELAB (D65). Used for the perceptual-distance gates (row states, Soft vs Light). */
export function lab(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) throw new Error(`not a hex colour: ${hex}`);
  const [r, g, b] = rgb.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const x = (0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047;
  const y = 0.2126729 * r + 0.7151522 * g + 0.072175 * b;
  const z = (0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883;
  const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
  const [fx, fy, fz] = [f(x), f(y), f(z)];
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/** CIE76 colour difference (Euclidean distance in CIELAB). About 2.3 is a just-noticeable difference. */
export function deltaE(a, b) {
  const [l1, a1, b1] = lab(a);
  const [l2, a2, b2] = lab(b);
  return Math.hypot(l1 - l2, a1 - a2, b1 - b2);
}

export function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** All pairs to check: [category, foreground token, background token, minimum ratio]. */
export function pairs() {
  const out = [];
  const add = (cat, fg, bg, min) => out.push([cat, `--${fg}`, `--${bg}`, min]);
  const surfaces = ['bg-base', 'bg-surface', 'bg-raised', 'bg-input'];
  // Row-state surfaces (hover wash, selected tint, group-header bar, dimmed row) carry text, so they join the matrix.
  const interactive = ['bg-hover', 'bg-selected', 'accent-tint', 'bg-group-header', 'bg-dimmed'];

  for (const fg of ['text', 'text-muted', 'text-subtle', 'text-heading']) {
    for (const bg of [...surfaces, ...interactive]) add('text', fg, bg, 4.5);
  }
  for (const fg of ['text', 'text-muted', 'text-heading']) add('text', fg, 'bg-sunken', 4.5);
  // Dimmed/excluded rows: the floor of readable text, used instead of opacity (opacity would silently break contrast).
  for (const bg of [...surfaces, ...interactive, 'bg-sunken']) add('text-dimmed', 'text-dimmed', bg, 4.5);

  add('accent', 'text-on-accent', 'accent', 4.5);
  add('accent', 'text-on-accent', 'accent-hover', 4.5);
  add('accent', 'text-on-accent', 'danger', 4.5);
  add('accent', 'text-on-accent', 'danger-hover', 4.5);
  for (const bg of [...surfaces, 'accent-tint', 'bg-hover', 'bg-selected', 'bg-group-header']) add('accent-text', 'accent', bg, 4.5);

  for (const s of STATUSES) {
    add('status', s, `${s}-tint`, 4.5);
    add('status', s, 'bg-surface', 4.5);
    add('status', s, 'bg-base', 4.5);
    add('status', 'text', `${s}-tint`, 4.5);
  }
  for (const s of SEVERITIES) {
    add('severity', `sev-${s}-text`, `sev-${s}-tint`, 4.5);
    add('severity', `sev-${s}-text`, 'bg-surface', 4.5);
    add('severity', `sev-${s}-text`, 'bg-base', 4.5);
    add('severity', 'text', `sev-${s}-tint`, 4.5);
    add('severity-bar', `sev-${s}-solid`, 'bg-surface', 3);
    add('severity-bar', `sev-${s}-solid`, 'bg-base', 3);
  }
  for (let i = 1; i <= 4; i++) {
    add('tier', `tier-${i}`, `tier-${i}-tint`, 3);
    add('tier', `tier-${i}`, 'bg-surface', 3);
    add('tier', `tier-${i}`, 'bg-base', 3);
  }
  for (const bg of [...surfaces, ...interactive, 'bg-sunken']) add('focus', 'focus-ring', bg, 3);
  for (const bg of ['sidebar-bg', 'sidebar-hover-bg', 'sidebar-active-bg']) add('focus', 'sidebar-focus-ring', bg, 3);
  for (const bg of surfaces) add('control', 'border-input', bg, 3);
  // Row-state indicator bars are non-text signals: 3:1 against every surface they can sit on.
  for (const bg of ['bg-surface', 'bg-base', 'bg-raised', 'bg-hover', 'bg-dimmed', 'bg-group-header', 'bg-selected']) add('row-indicator', 'row-hover-indicator', bg, 3);
  for (const bg of ['bg-surface', 'bg-base', 'bg-selected', 'bg-hover']) add('row-indicator', 'row-selected-indicator', bg, 3);

  for (const fg of ['sidebar-text', 'sidebar-text-strong', 'sidebar-muted']) {
    for (const bg of ['sidebar-bg', 'sidebar-hover-bg', 'sidebar-active-bg']) add('sidebar', fg, bg, 4.5);
  }
  add('sidebar', 'sidebar-indicator', 'sidebar-bg', 3);
  // Count badges on the sidebar chrome: label text on the badge, and the badge shape against every chrome state.
  for (const kind of ['danger', 'neutral']) {
    add('sidebar-badge', `sidebar-badge-${kind}-fg`, `sidebar-badge-${kind}-bg`, 4.5);
    for (const bg of ['sidebar-bg', 'sidebar-hover-bg', 'sidebar-active-bg']) add('sidebar-badge', `sidebar-badge-${kind}-bg`, bg, 3);
  }
  return out;
}

/** Row states, in the order the kit renders them. `normal` is the table surface; the others are the state backgrounds. */
export const ROW_STATES = { normal: '--bg-surface', hover: '--bg-hover', selected: '--bg-selected', 'group-header': '--bg-group-header', dimmed: '--bg-dimmed' };
/**
 * Minimum CIE76 distance between ANY two row-state surfaces in a theme. 2.3 is a just-noticeable difference for a
 * side-by-side patch; 4.5 is roughly twice that, enough to tell the states apart at a glance when only one of them is
 * on screen next to normal rows. (Colour is never the only cue: bars, dashed rule and header structure back it up.)
 */
export const ROW_STATE_MIN_DE = 4.5;

/** All pairwise distances between row-state surfaces: [stateA, stateB, deltaE]. */
export function rowStateDistances(tokens) {
  const names = Object.keys(ROW_STATES);
  const out = [];
  for (let i = 0; i < names.length; i++) {
    for (let j = i + 1; j < names.length; j++) out.push([names[i], names[j], deltaE(tokens[ROW_STATES[names[i]]], tokens[ROW_STATES[names[j]]])]);
  }
  return out;
}

/**
 * Soft must read as a different mood than Light. Per token the minimum CIELAB distance between the two themes:
 * page / card / input surfaces >= 8 (a clearly visible tonal step even on a small card next to Light's),
 * sidebar >= 20 (chrome covers a full-height column, so it must be recognisable from across the room: Light is navy,
 * Soft is charcoal-green).
 */
export const SOFT_VS_LIGHT_MIN_DE = { '--bg-base': 8, '--bg-surface': 8, '--bg-input': 8, '--sidebar-bg': 20 };

/** Tokens where Soft is too close to Light: ['--bg-base: 6.1 < 8', ...]. */
export function softDistinctnessFailures(themes = parseThemes()) {
  const light = themes.light;
  const soft = themes.soft;
  return Object.entries(SOFT_VS_LIGHT_MIN_DE).flatMap(([token, min]) => {
    const d = deltaE(light[token], soft[token]);
    return d < min ? [`${token}: ${d.toFixed(1)} < ${min}`] : [];
  });
}

/** Evaluate every pair in every theme. Returns { theme: { rows, missing } }. */
export function evaluate(themes = parseThemes()) {
  const result = {};
  for (const [theme, tokens] of Object.entries(themes)) {
    const rows = [];
    const missing = new Set();
    for (const [cat, fg, bg, min] of pairs()) {
      const a = tokens[fg];
      const b = tokens[bg];
      if (!a) missing.add(fg);
      if (!b) missing.add(bg);
      if (!a || !b) continue;
      const r = ratio(a, b);
      rows.push({ cat, fg, bg, min, ratio: r, pass: r >= min });
    }
    result[theme] = { rows, missing: [...missing] };
  }
  return result;
}

export function failures(result) {
  const out = [];
  for (const [theme, { rows, missing }] of Object.entries(result)) {
    for (const t of missing) out.push(`${theme}: token ${t} is missing or not a hex value`);
    for (const r of rows.filter((x) => !x.pass)) {
      out.push(`${theme}: ${r.fg} on ${r.bg} = ${r.ratio.toFixed(2)} (need ${r.min})`);
    }
  }
  return out;
}

/** Summary matrix: category x theme -> "lowest ratio (pairs)". */
export function matrix(result) {
  const cats = [...new Set(Object.values(result)[0].rows.map((r) => r.cat))];
  const lines = [['category', ...Object.keys(result)].join(' | ')];
  for (const cat of cats) {
    const cells = Object.values(result).map(({ rows }) => {
      const rs = rows.filter((r) => r.cat === cat);
      const lo = rs.reduce((m, r) => (r.ratio < m.ratio ? r : m));
      const bad = rs.filter((r) => !r.pass).length;
      return `${lo.ratio.toFixed(2)} (${rs.length} pairs${bad ? `, ${bad} FAIL` : ''})`;
    });
    lines.push([cat, ...cells].join(' | '));
  }
  return lines.join('\n');
}

const themesForCli = () => parseThemes();

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const result = evaluate();
  if (process.argv.includes('--all')) {
    for (const [theme, { rows }] of Object.entries(result)) {
      console.log(`== ${theme}`);
      for (const r of rows) console.log(`${r.pass ? 'ok  ' : 'FAIL'} ${r.cat.padEnd(12)} ${r.fg} on ${r.bg}: ${r.ratio.toFixed(2)} (>= ${r.min})`);
    }
  }
  console.log(matrix(result));
  const bad = [...failures(result), ...softDistinctnessFailures(), ...Object.entries(themesForCli()).flatMap(([n, t]) => rowStateDistances(t).filter(([, , d]) => d < ROW_STATE_MIN_DE).map(([x, y, d]) => `${n}: row states ${x} vs ${y} = ${d.toFixed(1)} dE (need ${ROW_STATE_MIN_DE})`))];
  if (bad.length) {
    console.error(`\n${bad.length} contrast violation(s):\n${bad.join('\n')}`);
    process.exit(1);
  }
  const total = Object.values(result).reduce((n, t) => n + t.rows.length, 0);
  console.log(`\nOK: ${total} pairs across ${Object.keys(result).length} themes.`);
}

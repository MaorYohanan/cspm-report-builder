// Reads the screen registry (src/screens/registry.ts) WITHOUT importing TypeScript: the harness only needs
// id / area / path / owner / file, and each entry is one `def({ ... })` line. A unit test keeps this parser honest.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const REGISTRY_FILE = join(here, '..', '..', 'src', 'screens', 'registry.ts');

/** @returns {Array<{id: string, area: string, path: string, owner: string, chrome: string, file: string}>} */
export function parseRegistry(source = readFileSync(REGISTRY_FILE, 'utf8')) {
  const out = [];
  const field = (line, name) => line.match(new RegExp(`\\b${name}: '([^']+)'`))?.[1];
  for (const line of source.split(/\r?\n/)) {
    if (!/^\s*def\(\{ id: /.test(line)) continue;
    const entry = { id: field(line, 'id'), area: field(line, 'area'), path: field(line, 'path'), owner: field(line, 'owner'), chrome: field(line, 'chrome'), file: field(line, 'file') };
    if (Object.values(entry).some((v) => !v)) throw new Error(`cannot parse registry line: ${line.trim().slice(0, 120)}`);
    out.push(entry);
  }
  return out;
}

/** Filter by `--only a,b`: each token matches a screen id, an area, or an owner group. */
export function selectScreens(screens, only) {
  if (!only) return screens;
  const tokens = only.split(',').map((s) => s.trim()).filter(Boolean);
  const unknown = tokens.filter((t) => !screens.some((s) => s.id === t || s.area === t || s.owner === t));
  if (unknown.length) throw new Error(`--only matches nothing: ${unknown.join(', ')}`);
  return screens.filter((s) => tokens.some((t) => s.id === t || s.area === t || s.owner === t));
}

/** `<area>-<id>-<theme>-<lang>-<state>[-compact].png` (spec of the Phase 2 prep). */
export function shotName({ area, id }, { theme, lang, state, density }) {
  return `${area}-${id}-${theme}-${lang}-${state}${density === 'compact' ? '-compact' : ''}.png`;
}

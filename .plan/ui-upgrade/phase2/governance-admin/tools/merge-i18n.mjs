// Merges i18n/*.json ({ "key": ["he text", "en text"] }) into the two governance-admin catalogues (he first, parity guaranteed).
//   node .plan/ui-upgrade/phase2/governance-admin/tools/merge-i18n.mjs
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = resolve(here, '..', 'i18n');
const out = resolve(here, '..', '..', '..', '..', '..', 'frontend', 'src', 'i18n');
const he = {};
const en = {};
for (const f of readdirSync(src).filter((x) => x.endsWith('.json')).sort()) {
  const data = JSON.parse(readFileSync(join(src, f), 'utf8'));
  for (const [key, pair] of Object.entries(data)) {
    if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' || typeof pair[1] !== 'string') throw new Error(`${f}: ${key} must be [he, en]`);
    if (key in he) throw new Error(`${f}: duplicate key ${key}`);
    const ph = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
    if (ph(pair[0]) !== ph(pair[1])) throw new Error(`${f}: ${key} placeholders differ between he and en`);
    he[key] = pair[0];
    en[key] = pair[1];
  }
}
writeFileSync(join(out, 'screens-governance-admin.he.json'), `${JSON.stringify(he, null, 2)}\n`);
writeFileSync(join(out, 'screens-governance-admin.en.json'), `${JSON.stringify(en, null, 2)}\n`);
console.log(`merged ${Object.keys(he).length} keys`);

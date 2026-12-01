// Builds frontend/src/i18n/screens-report-core.{he,en}.json from catalogue/*.txt (one "key ;; he ;; en" line per string).
// Run from anywhere: node .plan/ui-upgrade/phase2/report-core/build-catalogue.mjs
import { readdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..', '..', '..');
const out = join(repo, 'frontend', 'src', 'i18n');
const dir = join(here, 'catalogue');
const he = {};
const en = {};
let problems = 0;
for (const file of readdirSync(dir).filter((f) => f.endsWith('.txt')).sort()) {
  readFileSync(join(dir, file), 'utf8')
    .split(/\r?\n/)
    .forEach((line, i) => {
      if (!line.trim()) return;
      const parts = line.split(' ;; ');
      if (parts.length !== 3) {
        console.error(`${file}:${i + 1}: expected "key ;; he ;; en"`);
        problems++;
        return;
      }
      const [key, h, e] = parts.map((p) => p.trim());
      if (key in he) {
        console.error(`${file}:${i + 1}: duplicate key ${key}`);
        problems++;
        return;
      }
      he[key] = h;
      en[key] = e;
    });
}
if (problems) process.exit(1);
for (const [lang, data] of [['he', he], ['en', en]]) {
  const target = join(out, `screens-report-core.${lang}.json`);
  writeFileSync(`${target}.tmp`, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  renameSync(`${target}.tmp`, target);
}
console.log(`wrote ${Object.keys(he).length} keys`);

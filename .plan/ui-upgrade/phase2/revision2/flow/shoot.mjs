// Screenshots for the report-flow revision (msedge). Needs the Vite dev server on 5187 (the only port accepted here).
//   node shoot.mjs --lang he,en --themes light,soft,dark --widths 1440 --density comfortable --pages details,findings,review,export,wiz --rail default|open|closed --out shots
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, '..', '..', '..', '..', '..', 'frontend', 'package.json'));
const { chromium } = require('playwright');
const arg = (name, def) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : def);
const LANGS = arg('--lang', 'he').split(',');
const THEMES = arg('--themes', 'light').split(',');
const WIDTHS = arg('--widths', '1440').split(',').map(Number);
const DENS = arg('--density', 'comfortable').split(',');
const PAGES = arg('--pages', 'details,findings,review,export,wiz').split(',');
const RAIL = arg('--rail', 'default');
const HEIGHT = Number(arg('--height', '900'));
const FULL = process.argv.includes('--full');
const out = join(here, arg('--out', 'shots'));
mkdirSync(out, { recursive: true });
const PATHS = { details: '/mock/report/details', findings: '/mock/report/findings', review: '/mock/report/review', export: '/mock/report/export', wiz: '/mock/report/wiz-import' };
const browser = await chromium.launch({ channel: 'msedge' });
for (const lang of LANGS) for (const theme of THEMES) for (const density of DENS) for (const w of WIDTHS) for (const name of PAGES) {
  const ctx = await browser.newContext({ viewport: { width: w, height: HEIGHT }, locale: lang === 'he' ? 'he-IL' : 'en-GB', reducedMotion: 'reduce' });
  await ctx.addInitScript(([l, th, d, rail]) => {
    localStorage.setItem('cspm2_lang', l);
    localStorage.setItem('cspm2_theme', th);
    localStorage.setItem('cspm2_density', d);
    if (rail !== 'default') for (const s of ['details', 'findings', 'review', 'export']) localStorage.setItem('cspm2_rail_' + s, rail);
  }, [lang, theme, density, RAIL]);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', name, e.message.slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error') console.log('console.error', name, m.text().slice(0, 200)); });
  await page.goto('http://127.0.0.1:5187' + PATHS[name]);
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  await page.waitForTimeout(400);
  const file = join(out, `${name}-${lang}-${theme}-${density}-${w}${RAIL === 'default' ? '' : '-rail-' + RAIL}.png`);
  await page.screenshot({ path: file, fullPage: false });
  await ctx.close();
}
await browser.close();
console.log('done');

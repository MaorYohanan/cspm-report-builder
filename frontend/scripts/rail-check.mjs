// Collapsed-rail geometry check (badges must not overlap the icon glyphs). Dev tool: node scripts/rail-check.mjs [--port 5176]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d);
const port = Number(arg('--port', '5176'));
if ([8080, 8765, 5173, 5174, 5175].includes(port)) throw new Error('reserved port');
const out = join(here, '..', '..', '.plan', 'ui-upgrade', 'phase2', 'shots');
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge' });
let bad = 0;
for (const [theme, lang] of [['light', 'he'], ['dark', 'en'], ['soft', 'he']]) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
  await context.addInitScript(([t, l]) => {
    localStorage.setItem('cspm2_theme', t);
    localStorage.setItem('cspm2_lang', l);
    localStorage.setItem('cspm2_sidebar', 'collapsed');
  }, [theme, lang]);
  const page = await context.newPage();
  await page.goto(`http://127.0.0.1:${port}/mock/report/findings`, { waitUntil: 'load' });
  await page.waitForSelector('main');
  await page.evaluate(() => document.fonts.ready);
  const rects = await page.evaluate(() => {
    const links = [...document.querySelectorAll('nav[aria-label] a')];
    return links.map((a) => {
      const svg = a.querySelector('svg')?.getBoundingClientRect();
      const badge = [...a.querySelectorAll('span')].find((s) => /rounded-pill|rounded-full/.test(s.className) && s.textContent?.trim() && /\d/.test(s.textContent))?.getBoundingClientRect();
      return { name: a.querySelector('span.sr-only')?.textContent ?? a.textContent, icon: svg && { l: svg.left, r: svg.right, t: svg.top, b: svg.bottom }, badge: badge && { l: badge.left, r: badge.right, t: badge.top, b: badge.bottom } };
    });
  });
  for (const r of rects.filter((x) => x.badge && x.icon)) {
    const overlap = r.badge.l < r.icon.r && r.badge.r > r.icon.l && r.badge.t < r.icon.b && r.badge.b > r.icon.t;
    console.log(`${theme}-${lang} ${String(r.name).slice(0, 24).padEnd(24)} badge overlaps icon: ${overlap}`);
    if (overlap) bad++;
  }
  await page.screenshot({ path: join(out, `rail-collapsed-${theme}-${lang}.png`), clip: { x: lang === 'he' ? 1440 - 96 : 0, y: 0, width: 96, height: 420 } });
  await context.close();
}
await browser.close();
process.exit(bad ? 1 : 0);

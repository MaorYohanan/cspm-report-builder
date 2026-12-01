// Contact sheet: the four steps of the report flow side by side (default rails, 1440 wide), cropped to the main column.
//   node contact-sheet.mjs [--lang he] [--theme light] [--out flow-contact-sheet-he-light-1440.png]
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, '..', '..', '..', '..', '..', 'frontend', 'package.json'));
const { chromium } = require('playwright');
const arg = (name, def) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : def);
const lang = arg('--lang', 'he');
const theme = arg('--theme', 'light');
const out = join(here, arg('--out', 'flow-contact-sheet-' + lang + '-' + theme + '-1440.png'));
const STEPS = [
  ['details', '/mock/report/details'],
  ['findings', '/mock/report/findings'],
  ['review', '/mock/report/review'],
  ['export', '/mock/report/export'],
];
const browser = await chromium.launch({ channel: 'msedge' });
const shots = [];
for (const [, path] of STEPS) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: lang === 'he' ? 'he-IL' : 'en-GB', reducedMotion: 'reduce' });
  await ctx.addInitScript(
    ([l, th]) => {
      localStorage.setItem('cspm2_lang', l);
      localStorage.setItem('cspm2_theme', th);
    },
    [lang, theme],
  );
  const page = await ctx.newPage();
  await page.goto('http://127.0.0.1:5187' + path);
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  await page.waitForTimeout(400);
  // the main column without the sidebar (the sidebar is on the start side)
  const box = await page.evaluate(() => {
    const el = document.getElementById('main').parentElement.getBoundingClientRect();
    return { x: el.left, y: 0, width: el.width, height: 900 };
  });
  shots.push((await page.screenshot({ clip: box })).toString('base64'));
  await ctx.close();
}
// RTL: the first step sits at the right, like the strip; LTR: at the left.
const order = lang === 'he' ? [...shots].reverse() : shots;
const imgs = order.map((s) => '<img style="width:700px;height:auto;border:1px solid #333" src="data:image/png;base64,' + s + '"/>').join('');
const html = '<html><body style="margin:0;background:#8a8a8a;display:flex;gap:12px;padding:12px;direction:ltr">' + imgs + '</body></html>';
const sheet = await browser.newContext({ viewport: { width: 4 * 700 + 5 * 12, height: 700 } });
const p = await sheet.newPage();
await p.setContent(html);
await p.waitForTimeout(300);
await p.screenshot({ path: out, fullPage: true });
await browser.close();
console.log('wrote', out);

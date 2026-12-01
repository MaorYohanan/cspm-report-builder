// Ad-hoc viewport screenshot for the governance-admin screens (drawers/dialogs are position:fixed).
//   node scripts/_ga-shot.mjs <url-path> <out.png> [theme] [lang] [density] [height] [--click "text=..."]... [--full]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
const args = process.argv.slice(2);
const clicks = [];
let full = false;
const pos = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--click') clicks.push(args[++i]);
  else if (args[i] === '--full') full = true;
  else pos.push(args[i]);
}
const [path, out, theme = 'studio', lang = 'he', density = 'comfortable', height = '1000'] = pos;
mkdirSync(dirname(out), { recursive: true });
const browser = await chromium.launch({ channel: 'msedge' });
const ctx = await browser.newContext({ viewport: { width: 1440, height: Number(height) }, reducedMotion: 'reduce', locale: lang === 'he' ? 'he-IL' : 'en-GB' });
await ctx.addInitScript(([t, l, d]) => { localStorage.setItem('cspm2_theme', t); localStorage.setItem('cspm2_lang', l); localStorage.setItem('cspm2_density', d); }, [theme, lang, density]);
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('pageerror:', e.message.slice(0, 300)));
page.on('console', (m) => { if (m.type() === 'error') console.log('console error:', m.text().slice(0, 200)); });
await page.goto('http://127.0.0.1:5180/' + path.split('/').filter(Boolean).join('/'));
await page.waitForTimeout(900);
for (const c of clicks) {
  if (c.startsWith('type:')) { const [, sel, text] = c.split('|'); await page.locator(sel).first().fill(text); }
  else await page.locator(c).first().click();
  await page.waitForTimeout(500);
}
await page.waitForTimeout(400);
await page.screenshot({ path: out, fullPage: full });
await browser.close();

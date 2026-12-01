// Ad-hoc screenshot helper for interactive states (modes, dialogs, runs) of the import-export screens.
//   node ../.plan/ui-upgrade/phase2/import-export/snap.mjs --url "/mock/report/wiz-import?mode=query" --out x.png
//        [--theme studio] [--lang he] [--density comfortable] [--steps "click:Start import;wait:2500;click:role=button[name=Run]"]
//        [--width 1440] [--height 900] [--full] [--axe]
// Steps: click:<text or css>, wait:<ms>, fill:<label>=<value>, press:<key>, shot:<file> (extra screenshot)
import { createRequire } from 'node:module';
const require = createRequire('C:/Users/maory/Desktop/github/cspm-report-builder/frontend/package.json');
const { chromium } = require('playwright');
const AxeBuilder = require('@axe-core/playwright').default ?? require('@axe-core/playwright');

const args = process.argv.slice(2);
const get = (k, d) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : d;
};
const flag = (k) => args.includes(`--${k}`);
const port = get('port', '5178');
const rawUrl = get('url', '').replace(/^\/+/, '');
const url = `http://127.0.0.1:${port}/${rawUrl}`;
const out = get('out', 'snap.png');
const theme = get('theme', 'studio');
const lang = get('lang', 'he');
const density = get('density', 'comfortable');
const width = Number(get('width', '1440'));
const height = Number(get('height', '900'));
const steps = (get('steps', '') || '').split(';').map((s) => s.trim()).filter(Boolean);

const browser = await chromium.launch({ channel: 'msedge' });
const context = await browser.newContext({ viewport: { width, height }, locale: lang === 'he' ? 'he-IL' : 'en-GB', reducedMotion: 'reduce', deviceScaleFactor: 1 });
await context.addInitScript(([t, l, d]) => {
  localStorage.setItem('cspm2_theme', t);
  localStorage.setItem('cspm2_lang', l);
  localStorage.setItem('cspm2_density', d);
  localStorage.setItem('cspm2_sidebar', 'open');
}, [theme, lang, density]);
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)));
await page.goto(url, { waitUntil: 'load' });
await page.waitForSelector('main', { state: 'visible' });
await page.evaluate(() => document.fonts.ready);
await page.waitForLoadState('networkidle').catch(() => undefined);

for (const step of steps) {
  const idx = step.indexOf(':');
  const kind = step.slice(0, idx);
  const arg = step.slice(idx + 1);
  if (kind === 'wait') await page.waitForTimeout(Number(arg));
  else if (kind === 'click') {
    if (arg.startsWith('css=')) await page.locator(arg.slice(4)).first().click();
    else if (arg.startsWith('role=')) {
      const [role, name] = arg.slice(5).split('|');
      await page.getByRole(role, { name, exact: false }).first().click();
    } else await page.getByText(arg, { exact: false }).first().click();
  } else if (kind === 'fill') {
    const [label, value] = arg.split('=');
    await page.getByLabel(label, { exact: false }).first().fill(value);
  } else if (kind === 'press') await page.keyboard.press(arg);
  else if (kind === 'shot') await page.screenshot({ path: arg, fullPage: false });
  await page.waitForTimeout(150);
}

if (flag('full')) {
  const h = await page.evaluate(() => {
    const main = document.querySelector('main');
    return main ? Math.ceil(main.getBoundingClientRect().top + main.scrollHeight) : document.documentElement.scrollHeight;
  });
  await page.setViewportSize({ width, height: Math.min(9000, Math.max(height, h)) });
  await page.waitForTimeout(150);
}
await page.screenshot({ path: out, fullPage: true });
if (flag('axe')) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  for (const v of r.violations) console.log(`AXE ${v.impact} ${v.id} x${v.nodes.length}: ${v.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  if (r.violations.length === 0) console.log('AXE clean');
}
if (errors.length) console.log('CONSOLE ERRORS:\n' + errors.join('\n'));
await browser.close();

import { createRequire } from 'node:module';
const require = createRequire('C:/Users/maory/Desktop/github/cspm-report-builder/frontend/package.json');
const { chromium } = require('playwright');
const [theme, out] = process.argv.slice(2);
const b = await chromium.launch({ channel: 'msedge' });
const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 } });
await ctx.addInitScript((t) => { localStorage.setItem('cspm2_lang', 'he'); localStorage.setItem('cspm2_theme', t); }, theme);
const p = await ctx.newPage();
await p.goto('http://127.0.0.1:5174/_kit/forms', { waitUntil: 'networkidle' });
// tab to: first button, then into text field, chip etc.
const shots = [];
async function tabTo(label, n) { for (let i = 0; i < n; i++) await p.keyboard.press('Tab'); }
await p.getByRole('button', { name: 'שמירה', exact: true }).first().focus();
await p.keyboard.press('Shift+Tab'); await p.keyboard.press('Tab');
await p.screenshot({ path: out + '-button.png', clip: { x: 520, y: 150, width: 700, height: 260 } });
await p.getByRole('textbox', { name: /כותרת/ }).first().focus(); await p.keyboard.press('Shift+Tab'); await p.keyboard.press('Tab');
const box = await p.getByRole('textbox', { name: /כותרת/ }).first().boundingBox();
await p.screenshot({ path: out + '-input.png', clip: { x: box.x - 20, y: box.y - 40, width: 700, height: 130 } });
await p.getByRole('switch').first().focus(); await p.keyboard.press('Shift+Tab'); await p.keyboard.press('Tab');
const sb = await p.getByRole('switch').first().boundingBox();
await p.screenshot({ path: out + '-switch.png', clip: { x: sb.x - 200, y: sb.y - 100, width: 420, height: 220 } });
const chip = p.getByRole('button', { name: /קריטי/ }).first(); await chip.focus(); await p.keyboard.press('Shift+Tab'); await p.keyboard.press('Tab');
const cb = await chip.boundingBox();
await p.screenshot({ path: out + '-chip.png', clip: { x: cb.x - 150, y: cb.y - 30, width: 400, height: 80 } });
await b.close();

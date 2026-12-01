import { createRequire } from 'node:module';
const require = createRequire('C:/Users/maory/Desktop/github/cspm-report-builder/frontend/package.json');
const { chromium } = require('playwright');
const [theme, lang, density, out, state] = process.argv.slice(2);
const he = lang === 'he';
const browser = await chromium.launch({ channel: 'msedge' });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: he ? 'he-IL' : 'en-GB' });
await ctx.addInitScript(([t, l, d]) => { localStorage.setItem('cspm2_theme', t); localStorage.setItem('cspm2_lang', l); localStorage.setItem('cspm2_density', d); }, [theme, lang, density]);
const p = await ctx.newPage();
p.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) console.log('console:', m.text()); });
await p.goto('http://127.0.0.1:5174/_kit/forms', { waitUntil: 'networkidle' });
const name = (a, b) => new RegExp(he ? a : b);
if (state === 'date') { await p.getByRole('button', { name: name('פתיחת לוח שנה', 'Open calendar') }).first().click(); }
if (state === 'select') { await p.getByRole('combobox', { name: name('קטגוריה', 'Category') }).first().click(); }
if (state === 'combo') { const c = p.getByRole('combobox', { name: name('מנוי Wiz', 'Wiz subscription') }).first(); await c.click(); }
if (state === 'asynccombo') { const c = p.getByRole('combobox', { name: name('חיפוש מנוי', 'Search Wiz') }).first(); await c.click(); await c.fill('acme'); await p.waitForTimeout(300); }
if (state === 'asyncempty') { const c = p.getByRole('combobox', { name: name('חיפוש מנוי', 'Search Wiz') }).first(); await c.click(); await c.fill('zzz'); await p.waitForTimeout(1200); }
await p.waitForTimeout(500);
if (process.env.CLIP) { const [x,y,w,h] = process.env.CLIP.split(',').map(Number); await p.screenshot({ path: out, clip: { x, y, width: w, height: h } }); } else await p.screenshot({ path: out });
await browser.close();

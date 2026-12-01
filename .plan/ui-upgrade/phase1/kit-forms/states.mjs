// Usage: node states.mjs <theme> <lang> <density> <outPrefix> [state ...]
// Drives /_kit/overlays (or forms) into each open state, screenshots, runs axe. Needs vite on 5174.
import { createRequire } from 'node:module';
const require = createRequire('C:/Users/maory/Desktop/github/cspm-report-builder/frontend/package.json');
const { chromium } = require('playwright');
const AxeBuilder = require('@axe-core/playwright').default ?? require('@axe-core/playwright');
const [theme, lang, density, prefix, ...wanted] = process.argv.slice(2);
const he = lang === 'he';
const BASE = 'http://127.0.0.1:5174';
const browser = await chromium.launch({ channel: 'msedge' });
const results = [];

async function open(route, h = 900) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: h }, locale: he ? 'he-IL' : 'en-GB' });
  await ctx.addInitScript(([t, l, d]) => { localStorage.setItem('cspm2_theme', t); localStorage.setItem('cspm2_lang', l); localStorage.setItem('cspm2_density', d); }, [theme, lang, density]);
  const page = await ctx.newPage();
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) errs.push(m.text()); });
  page.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  await page.goto(`${BASE}/${route}`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(300);
  return { page, ctx, errs };
}
const btn = (page, re) => page.getByRole('button', { name: re }).first();
const T = (a, b) => new RegExp(he ? a : b);

const STATES = {
  'page-overlays': async () => {},
  drawer: async (p) => { await btn(p, T('הוספת ממצא', 'Add finding')).click(); await p.waitForTimeout(500); },
  'drawer-scrolled': async (p) => { await btn(p, T('הוספת ממצא', 'Add finding')).click(); await p.waitForTimeout(500); await p.getByRole('dialog').locator('div.overflow-y-auto').first().evaluate((e) => (e.scrollTop = 700)); await p.waitForTimeout(200); },
  'drawer-combobox': async (p) => { await btn(p, T('הוספת ממצא', 'Add finding')).click(); await p.waitForTimeout(400); await p.getByRole('combobox', { name: T('מנוי', 'Subscription') }).click(); await p.waitForTimeout(300); },
  'drawer-select': async (p) => { await btn(p, T('הוספת ממצא', 'Add finding')).click(); await p.waitForTimeout(400); await p.getByRole('combobox', { name: T('חומרה', 'Severity') }).click(); await p.waitForTimeout(300); },
  'drawer-date': async (p) => { await btn(p, T('הוספת ממצא', 'Add finding')).click(); await p.waitForTimeout(400); await p.getByRole('button', { name: T('פתיחת לוח שנה', 'Open calendar') }).first().click(); await p.waitForTimeout(400); },
  'confirm-danger': async (p) => { await btn(p, T('אישור מסוכן', 'Danger confirm')).click(); await p.waitForTimeout(400); },
  confirm: async (p) => { await btn(p, T('אישור רגיל', 'Confirm')).click(); await p.waitForTimeout(400); },
  prompt: async (p) => { await btn(p, T('בקשת טקסט', 'Prompt')).click(); await p.waitForTimeout(400); },
  dialog: async (p) => { await btn(p, T('דיאלוג עם טופס', 'Dialog with a form')).click(); await p.waitForTimeout(400); },
  menu: async (p) => { await btn(p, T('^פעולות', '^Actions')).click(); await p.waitForTimeout(300); },
  submenu: async (p) => { await btn(p, T('^פעולות', '^Actions')).click(); await p.waitForTimeout(200); await p.getByRole('menuitem', { name: T('ייצוא', 'Export') }).hover(); await p.keyboard.press(he ? 'ArrowLeft' : 'ArrowRight'); await p.waitForTimeout(300); },
  popover: async (p) => { await btn(p, T('עוד מסננים', 'More filters')).click(); await p.waitForTimeout(300); },
  tooltip: async (p) => { await p.getByRole('button', { name: T('^הוספה$', '^Add$') }).first().focus(); await p.keyboard.press('Tab'); await p.keyboard.press('Shift+Tab'); await p.waitForTimeout(600); },
  toasts: async (p) => { await btn(p, T('שבע הודעות', 'Seven toasts')).click(); await btn(p, T('הצלחה . פעולה', 'Success . action')).click(); await btn(p, T('שגיאה', 'Error')).click(); await btn(p, T('אזהרה', '^Warning')).click(); await p.waitForTimeout(600); },
  palette: async (p) => { await p.keyboard.press('Control+k'); await p.waitForTimeout(500); },
  'palette-filter': async (p) => { await p.keyboard.press('Control+k'); await p.waitForTimeout(300); await p.keyboard.type('log4j'); await p.waitForTimeout(300); },
  'palette-empty': async (p) => { await p.keyboard.press('Control+k'); await p.waitForTimeout(300); await p.keyboard.type('zzzzqq'); await p.waitForTimeout(300); },
};

const FORMS = {
  'page-forms': { h: 4300, run: async () => {} },
  'forms-select': { h: 900, run: async (p) => { await p.getByRole('combobox', { name: T('קטגוריה', 'Category') }).first().click(); await p.waitForTimeout(300); } },
  'forms-date': { h: 900, run: async (p) => { await p.getByRole('button', { name: T('פתיחת לוח שנה', 'Open calendar') }).first().click(); await p.waitForTimeout(400); } },
  'forms-combo': { h: 900, run: async (p) => { await p.getByRole('combobox', { name: T('מנוי Wiz', 'Wiz subscription') }).first().click(); await p.waitForTimeout(300); } },
  'forms-asyncempty': { h: 900, run: async (p) => { const c = p.getByRole('combobox', { name: T('חיפוש מנוי', 'Search Wiz') }).first(); await c.click(); await c.fill('zzz'); await p.waitForTimeout(1200); } },
  'forms-asyncloading': { h: 900, run: async (p) => { const c = p.getByRole('combobox', { name: T('חיפוש מנוי', 'Search Wiz') }).first(); await c.click(); await c.fill('acme'); await p.waitForTimeout(200); } },
};
STATES['page-overlays'] = { h: 3100, run: async () => {} };
const names = wanted.length ? wanted : [...Object.keys(STATES), ...Object.keys(FORMS)];
for (const name of names) {
  const def = FORMS[name] ?? (typeof STATES[name] === 'function' ? { h: 900, run: STATES[name] } : STATES[name]);
  const { page, ctx, errs } = await open(FORMS[name] ? '_kit/forms' : '_kit/overlays', def.h);
  await def.run(page);
  const out = `${prefix}-${name}.png`;
  await page.screenshot({ path: out });
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  const v = axe.violations.map((x) => `${x.id}(${x.impact}) x${x.nodes.length}: ${x.nodes.slice(0, 2).map((n) => n.target.join(' ')).join(' | ')}`);
  results.push({ name, violations: v, errs });
  await ctx.close();
}
for (const r of results) console.log(`${r.name}: ${r.violations.length ? r.violations.join('\n   ') : 'axe 0'}${r.errs.length ? '\n   console: ' + r.errs.join(' || ') : ''}`);
await browser.close();

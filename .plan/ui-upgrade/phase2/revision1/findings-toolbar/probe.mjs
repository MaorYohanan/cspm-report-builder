// Measure + shoot the Findings toolbar. Usage:
//   node probe.mjs --label before|after [--scenarios default,active,popover,view,add,overflow,filtered-empty] [--axe]
//     [--langs he,en] [--widths 1440,1600] [--density comfortable,compact]
// Needs the dev server on 5182 (never 5173-5181, 8080, 8765).
import { pathToFileURL, fileURLToPath } from 'node:url';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..', '..', '..', '..', 'frontend');
const { chromium } = await import(pathToFileURL(join(root, 'node_modules', 'playwright', 'index.mjs')).href);
const AxeMod = await import(pathToFileURL(join(root, 'node_modules', '@axe-core', 'playwright', 'dist', 'index.mjs')).href).catch(() =>
  import(pathToFileURL(join(root, 'node_modules', '@axe-core', 'playwright', 'dist', 'index.js')).href),
);
const AxeBuilder = AxeMod.default?.default ?? AxeMod.default ?? AxeMod.AxeBuilder;

const args = process.argv.slice(2);
const arg = (k, d) => {
  const i = args.indexOf(`--${k}`);
  return i >= 0 ? args[i + 1] : d;
};
const port = 5182;
const label = arg('label', 'after');
const scenarios = arg('scenarios', 'default').split(',');
const langs = arg('langs', 'he,en').split(',');
const widths = arg('widths', '1440,1600').split(',').map(Number);
const densities = arg('density', 'comfortable,compact').split(',');
const theme = arg('theme', 'studio');
const wantAxe = args.includes('--axe');
const outDir = join(here, 'shots', label);
mkdirSync(outDir, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge' });
const results = [];
for (const lang of langs)
  for (const width of widths)
    for (const density of densities) {
      const ctx = await browser.newContext({ viewport: { width, height: 900 }, locale: lang === 'he' ? 'he-IL' : 'en-GB', reducedMotion: 'reduce' });
      await ctx.addInitScript(
        ([t, l, d]) => {
          localStorage.setItem('cspm2_theme', t);
          localStorage.setItem('cspm2_lang', l);
          localStorage.setItem('cspm2_density', d);
          localStorage.setItem('cspm2_sidebar', 'open');
        },
        [theme, lang, density],
      );
      for (const sc of scenarios) {
        const page = await ctx.newPage();
        const errors = [];
        page.on('pageerror', (e) => errors.push(e.message));
        page.on('console', (m) => {
          if (m.type() === 'error') errors.push(m.text().slice(0, 200));
        });
        await page.goto(`http://127.0.0.1:${port}/mock/report/findings`, { waitUntil: 'load' });
        await page.waitForSelector('[role=grid] [role=row][data-row-id]', { timeout: 20000, state: 'attached' }).catch(async (e) => { console.log('ERRORS', errors, (await page.locator('main').innerText()).slice(0, 200)); throw e; });
        await page.evaluate(() => document.fonts.ready);
        await page.waitForTimeout(400);
        const T = (he, en) => (lang === 'he' ? he : en);
        const click = (name) => page.getByRole('button', { name }).first().click();
        if (sc === 'active') {
          await click(new RegExp(T('^קריטי', '^Critical')));
          await page.waitForTimeout(200);
        }
        if (sc === 'active-multi') {
          await page.getByTestId('severity-bar').getByRole('button').first().click();
          await page.getByTestId('severity-bar').getByRole('button').nth(1).click();
          await page.waitForTimeout(200);
        }
        if (sc === 'popover') await click(new RegExp(T('^מסננים', '^Filters')));
        if (sc === 'popover-active') {
          await page.getByTestId('severity-bar').getByRole('button').first().click();
          await click(new RegExp(T('^מסננים', '^Filters')));
        }
        if (sc === 'filtered-empty') await page.getByRole('searchbox').fill('zzzzqq');
        if (sc === 'view') await click(T('תצוגה', 'View'));
        if (sc === 'add') await click(new RegExp(T('דרכים נוספות', 'More ways')));
        if (sc === 'overflow') await click(new RegExp(T('פעולות נוספות', 'More list actions')));
        await page.waitForTimeout(350);
        const m = await page.evaluate(() => {
          const stepper = document.querySelector('[data-testid=stepper-summary]')?.closest('nav');
          const toolbar = document.querySelector('[data-testid="findings-toolbar"]') ?? document.querySelector('[role=search]');
          const firstRow = [...document.querySelectorAll('[role=grid] [role=row][data-row-id]')].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)[0];
          const colHeader = document.querySelector('[role=grid] [role=columnheader]')?.closest('[role=row]');
          const sBottom = stepper ? stepper.getBoundingClientRect().bottom : 0;
          const vis = (e) => e.offsetParent !== null && !e.disabled;
          const kids = toolbar ? [...toolbar.querySelectorAll('input,button')].filter(vis) : [];
          const mids = kids.map((e) => { const r = e.getBoundingClientRect(); return r.top + r.height / 2; });
          const rowTop = firstRow ? firstRow.getBoundingClientRect().top : null;
          const between = rowTop
            ? [...document.querySelectorAll('main button, main input, main [role=combobox], main a')].filter((e) => {
                const r = e.getBoundingClientRect();
                return r.top >= sBottom && r.bottom <= rowTop && e.offsetParent !== null && !e.closest('[role=grid]') && !e.closest('[role=complementary]');
              })
            : [];
          return {
            stepperBottom: Math.round(sBottom),
            chromeToFirstRow: rowTop === null ? null : Math.round(rowTop - sBottom),
            chromeToColHeader: colHeader ? Math.round(colHeader.getBoundingClientRect().top - sBottom) : null,
            toolbarHeight: toolbar ? Math.round(toolbar.getBoundingClientRect().height) : null,
            toolbarControls: kids.length,
            controlsBetween: between.length,
            toolbarCentreSpread: mids.length ? Math.round(Math.max(...mids) - Math.min(...mids)) : 0,
            headerControls: [...document.querySelectorAll('[data-testid=list-header] button')].length,
            overflowX: document.documentElement.scrollWidth > window.innerWidth,
          };
        });
        const file = `${sc}-${lang}-${width}-${density}.png`;
        await page.screenshot({ path: join(outDir, file) });
        let axe;
        if (wantAxe) {
          const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
          axe = r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, targets: v.nodes.slice(0, 3).map((n) => n.target.join(' ')) }));
        }
        results.push({ sc, lang, width, density, ...m, errors, ...(axe ? { axe } : {}) });
        console.log(file, JSON.stringify({ ...m, errors: errors.length, ...(axe ? { axe: axe.length } : {}) }));
        if (axe?.length) console.log('   axe:', JSON.stringify(axe));
        await page.close();
      }
      await ctx.close();
    }
await browser.close();
writeFileSync(join(outDir, 'results.json'), JSON.stringify(results, null, 2));

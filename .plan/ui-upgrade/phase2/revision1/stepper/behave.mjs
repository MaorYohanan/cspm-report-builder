// Real-browser behaviour checks (msedge, port 5186 only): arrows in RTL/LTR, Alt+1..4, step menu focus return, bar vs
// content at the end of the scroll, Export "Save as product version", Findings pane sizes, focus ring / hover shots.
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, '..', '..', '..', '..', '..', 'frontend', 'package.json'));
const { chromium } = require('playwright');
const BASE = 'http://127.0.0.1:5186';
const OUT = join(here, 'shots');
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ channel: 'msedge' });
let fails = 0;
const ok = (name, cond, extra = '') => {
  console.log(`${cond ? '  ok  ' : '  FAIL'} ${name} ${extra}`);
  if (!cond) fails++;
};
const T = { he: { steps: 'שלבי הדוח', crumb: 'מיקום באתר' }, en: { steps: 'Report steps', crumb: 'Breadcrumb' } };

async function open(lang, path, w = 1440, theme = 'light') {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, locale: lang === 'he' ? 'he-IL' : 'en-GB', reducedMotion: 'reduce' });
  await ctx.addInitScript(([l, th]) => { localStorage.setItem('cspm2_lang', l); localStorage.setItem('cspm2_theme', th); }, [lang, theme]);
  const page = await ctx.newPage();
  await page.goto(BASE + path);
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  await page.waitForTimeout(300);
  return { ctx, page };
}
const focusedHref = (page) => page.evaluate(() => document.activeElement?.getAttribute('href'));

for (const lang of ['he', 'en']) {
  console.log(`== ${lang}`);
  const t = T[lang];
  // arrows
  let { ctx, page } = await open(lang, '/mock/report/details');
  const strip = page.getByRole('navigation', { name: t.steps });
  await strip.getByRole('link').first().focus();
  const next = lang === 'he' ? 'ArrowLeft' : 'ArrowRight';
  const prev = lang === 'he' ? 'ArrowRight' : 'ArrowLeft';
  await page.keyboard.press(next);
  ok('arrow toward inline-end moves to step 2', (await focusedHref(page)) === '/mock/report/findings');
  await page.keyboard.press(prev);
  ok('arrow toward inline-start moves back to step 1', (await focusedHref(page)) === '/mock/report/details');
  await page.keyboard.press('End');
  ok('End -> Export', (await focusedHref(page)) === '/mock/report/export');
  await page.screenshot({ path: join(OUT, `focus-tab-${lang}.png`), clip: { x: 0, y: 0, width: 1440, height: 140 } });
  // Alt+N
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Alt+3');
  await page.waitForURL('**/review');
  ok('Alt+3 -> review', true);
  await page.keyboard.press('Alt+1');
  await page.waitForURL('**/details');
  ok('Alt+1 -> details', true);
  // not while typing
  const input = page.getByRole('textbox').first();
  await input.focus();
  await page.keyboard.press('Alt+4');
  await page.waitForTimeout(300);
  ok('Alt+4 ignored while typing', page.url().endsWith('/details'));
  await ctx.close();

  // step menu focus return
  ({ ctx, page } = await open(lang, '/mock/report/review'));
  const trigger = page.getByRole('navigation', { name: t.crumb }).getByRole('button');
  await trigger.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menu').waitFor();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  await page.getByRole('menu').waitFor({ state: 'detached' });
  ok('Escape closes the menu and focus returns to the breadcrumb button', await trigger.evaluate((el) => el === document.activeElement));
  await trigger.click();
  await page.getByRole('menuitemradio').nth(3).click();
  await page.waitForURL('**/export');
  ok('menu choice navigates', true);
  await ctx.close();

  // bar vs content at the end of the scroll (review is long)
  ({ ctx, page } = await open(lang, '/mock/report/review'));
  await page.evaluate(() => { const m = document.getElementById('main'); m.scrollTop = m.scrollHeight; });
  await page.waitForTimeout(150);
  const gap = await page.evaluate(() => {
    const bar = document.querySelector('[data-testid="page-bottom"]').getBoundingClientRect();
    const main = document.getElementById('main');
    const col = [...main.querySelectorAll('div')].find((d) => /mx-auto/.test(d.className) && /py-6/.test(d.className));
    const last = col.getBoundingClientRect();
    return { barTop: bar.top, contentBottom: last.bottom, overlap: last.bottom - bar.top };
  });
  ok('at the end of the scroll the content ends above the bar (no overlap)', gap.overlap <= 0.5, JSON.stringify(gap));
  await page.screenshot({ path: join(OUT, `review-scrolled-end-${lang}.png`) });
  await ctx.close();

  // export: save as product version
  ({ ctx, page } = await open(lang, '/mock/report/export'));
  await page.locator('[data-step-bar="next"]').click();
  await page.waitForTimeout(700);
  const vis = await page.evaluate(() => {
    const el = document.getElementById('save-version');
    const r = el.getBoundingClientRect();
    const bar = document.querySelector('[data-testid="page-bottom"]').getBoundingClientRect();
    return { focused: document.activeElement === el, top: r.top, bottom: r.bottom, barTop: bar.top };
  });
  ok('Save as product version scrolls the card into view and focuses it, above the bar', vis.focused && vis.top >= 0 && vis.top < 800, JSON.stringify(vis));
  await page.screenshot({ path: join(OUT, `export-save-version-${lang}.png`) });
  await ctx.close();

  // findings pane sizes
  ({ ctx, page } = await open(lang, '/mock/report/findings'));
  const sizes = await page.evaluate(() => {
    const r = (el) => { const b = el.getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), h: Math.round(b.height) }; };
    return { master: r(document.querySelector('[data-testid="master-pane"]')), detail: r(document.querySelector('[data-testid="detail-pane"]').closest('[tabindex="0"]')), bar: r(document.querySelector('[data-testid="page-bottom"]')), strip: r(document.querySelector('[data-testid="page-strip"]')), mainSH: document.getElementById('main').scrollHeight, mainCH: document.getElementById('main').clientHeight };
  });
  ok('findings: panes end exactly at the bar, main does not scroll', sizes.master.bottom <= sizes.bar.top + 1 && sizes.detail.bottom <= sizes.bar.top + 1 && sizes.mainSH <= sizes.mainCH + 1, JSON.stringify(sizes));
  await ctx.close();
}
await browser.close();
console.log(fails === 0 ? 'ALL OK' : `${fails} FAILED`);

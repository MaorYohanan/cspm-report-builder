// Read-only geometry of the report-flow screens: is the page content group centred in the content area, and how wide is it?
//   node report-flow-geometry.mjs
import { chromium } from 'file:///C:/Users/maory/Desktop/github/cspm-report-builder/frontend/node_modules/playwright/index.mjs';

const SCREENS = { details: '/mock/report/details', review: '/mock/report/review', export: '/mock/report/export', wiz: '/mock/report/wiz-import' };
const b = await chromium.launch({ channel: 'msedge' });
const rows = [];
for (const width of [1440, 1600, 1920]) {
  for (const [name, path] of Object.entries(SCREENS)) {
    const ctx = await b.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
    await ctx.addInitScript(() => { localStorage.setItem('cspm2_lang', 'he'); localStorage.setItem('cspm2_theme', 'light'); localStorage.setItem('cspm2_rail_details', 'open'); });
    const page = await ctx.newPage();
    await page.goto(`http://127.0.0.1:5185${path}`);
    await page.waitForSelector('main h2, main h1');
    await page.waitForTimeout(700);
    const m = await page.evaluate(() => {
      const main = document.querySelector('main');
      const mr = main.getBoundingClientRect();
      const rtl = getComputedStyle(main).direction === 'rtl';
      const sb = main.offsetWidth - main.clientWidth;
      const area = rtl ? { l: mr.left + sb, r: mr.right } : { l: mr.left, r: mr.right - sb };
      // the PageLayout container = the closest ancestor of the first h2 that is as wide as the header row's parent
      const h = main.querySelector('h2');
      const cont = h.closest('div.mx-auto');
      const cr = cont.getBoundingClientRect();
      const aside = [...main.querySelectorAll('aside')].map((a) => { const r = a.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right) }; });
      return { area, cont: { l: cr.left, r: cr.right }, aside };
    });
    const ac = (m.area.l + m.area.r) / 2;
    const cc = (m.cont.l + m.cont.r) / 2;
    rows.push({ width, screen: name, areaW: Math.round(m.area.r - m.area.l), containerW: Math.round(m.cont.r - m.cont.l), containerOffCentre: +(cc - ac).toFixed(1), asides: JSON.stringify(m.aside) });
    await ctx.close();
  }
}
await b.close();
console.table(rows);

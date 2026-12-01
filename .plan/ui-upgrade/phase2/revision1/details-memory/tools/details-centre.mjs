// Centring check for report/Details: horizontal centre of the form column (rail closed) / of the form+preview group (rail open)
// vs the centre of the content area (<main> client box), at 1440 and 1600, he and en. Also the header edge alignment.
//   node details-centre.mjs <outDir> [theme=light]
import { chromium } from 'file:///C:/Users/maory/Desktop/github/cspm-report-builder/frontend/node_modules/playwright/index.mjs';
import AxeBuilder from 'file:///C:/Users/maory/Desktop/github/cspm-report-builder/frontend/node_modules/@axe-core/playwright/dist/index.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';

const [, , out, theme = 'light'] = process.argv;
mkdirSync(out, { recursive: true });
const b = await chromium.launch({ channel: 'msedge' });
const rows = [];
for (const width of [1440, 1600]) {
  for (const lang of ['he', 'en']) {
    for (const rail of ['open', 'closed']) {
      const ctx = await b.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
      await ctx.addInitScript(([l, t, r]) => { localStorage.setItem('cspm2_lang', l); localStorage.setItem('cspm2_theme', t); localStorage.setItem('cspm2_rail_details', r); }, [lang, theme, rail]);
      const page = await ctx.newPage();
      await page.goto('http://127.0.0.1:5185/mock/report/details');
      await page.waitForSelector('[data-testid="details-layout"]');
      await page.waitForTimeout(500);
      const m = await page.evaluate(() => {
        const rect = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, w: r.width, c: (r.left + r.right) / 2 }; };
        const main = document.querySelector('main');
        const mr = main.getBoundingClientRect();
        // client box of main (excludes a vertical scrollbar, wherever it is drawn)
        const rtl = getComputedStyle(main).direction === 'rtl';
        const sb = main.offsetWidth - main.clientWidth - (main.clientLeft || 0) * 2;
        const area = rtl ? { l: mr.left + sb, r: mr.right } : { l: mr.left, r: mr.right - sb };
        area.c = (area.l + area.r) / 2;
        const form = rect(document.querySelector('[data-testid="details-form"]'));
        const prev = document.querySelector('[data-testid="details-preview"]');
        const pr = prev ? rect(prev) : null;
        const group = pr ? { l: Math.min(form.l, pr.l), r: Math.max(form.r, pr.r) } : { l: form.l, r: form.r };
        group.c = (group.l + group.r) / 2;
        const h = main.querySelector('h2');
        const hr = h ? h.closest('div[class*="justify-between"]')?.getBoundingClientRect() : null;
        return { area, form, preview: pr, group, header: hr ? { l: hr.left, r: hr.right } : null };
      });
      const delta = Math.abs(m.group.c - m.area.c);
      const row = { width, lang, rail, areaCentre: +m.area.c.toFixed(1), groupCentre: +m.group.c.toFixed(1), delta: +delta.toFixed(2), formWidth: Math.round(m.form.w), groupWidth: Math.round(m.group.r - m.group.l), headerEdgeDelta: m.header ? [+(m.header.l - m.group.l).toFixed(1), +(m.header.r - m.group.r).toFixed(1)] : null, ok: delta <= 2 };
      const ax = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
      row.axe = ax.violations.map((v) => `${v.id}:${v.nodes.length}`);
      rows.push(row);
      await page.screenshot({ path: `${out}/details-${theme}-${lang}-${width}-${rail}.png` });
      await ctx.close();
    }
  }
}
await b.close();
writeFileSync(`${out}/details-centre.json`, JSON.stringify(rows, null, 1));
console.table(rows.map((r) => ({ ...r, axe: r.axe.join(',') || '0', headerEdgeDelta: JSON.stringify(r.headerEdgeDelta) })));

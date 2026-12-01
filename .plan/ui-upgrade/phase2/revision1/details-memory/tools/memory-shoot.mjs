// Memory screens: default, banner-review (stale selected) and the confirm dialog, per theme x lang, with axe on each state.
//   node memory-shoot.mjs <outDir> [themes=light,soft,dark] [langs=he,en] [only=product,gov]
import { chromium } from 'file:///C:/Users/maory/Desktop/github/cspm-report-builder/frontend/node_modules/playwright/index.mjs';
import AxeBuilder from 'file:///C:/Users/maory/Desktop/github/cspm-report-builder/frontend/node_modules/@axe-core/playwright/dist/index.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';

const [, , out, themesArg = 'light,soft,dark', langsArg = 'he,en', onlyArg = 'product,gov'] = process.argv;
mkdirSync(out, { recursive: true });
const BASE = 'http://127.0.0.1:5185';
const SCREENS = {
  product: { url: `${BASE}/mock/products/memory?product=payments-platform`, rows: 'tr[data-testid^="memory-row-"]' },
  gov: { url: `${BASE}/mock/governance/memory`, rows: 'tbody tr[data-row-id]' },
};
const report = [];
const b = await chromium.launch({ channel: 'msedge' });
for (const theme of themesArg.split(',')) {
  for (const lang of langsArg.split(',')) {
    const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce' });
    await ctx.addInitScript(([l, t]) => { localStorage.setItem('cspm2_lang', l); localStorage.setItem('cspm2_theme', t); }, [lang, theme]);
    for (const key of onlyArg.split(',')) {
      const sc = SCREENS[key];
      const page = await ctx.newPage();
      await page.goto(sc.url);
      await page.waitForSelector(sc.rows);
      await page.waitForTimeout(600);
      const tag = `${key}-${theme}-${lang}`;
      const axe = async (state) => {
        const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
        report.push({ tag, state, violations: r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.length, target: v.nodes[0]?.target })) });
      };
      await page.screenshot({ path: `${out}/${tag}-default.png`, fullPage: false });
      await axe('default');
      // banner "review stale": filter + select + focus
      await page.getByRole('button', { name: /^(בדיקת הרשומות הלא עדכניות|Review stale entries)$/ }).click();
      await page.waitForTimeout(400);
      const focused = await page.evaluate(() => document.activeElement?.getAttribute('data-testid'));
      report.push({ tag, state: 'focus-after-review', focused });
      await page.screenshot({ path: `${out}/${tag}-stale-review.png`, fullPage: false });
      await axe('stale-review');
      // select every row of the filter-all view incl. active ones: clear filter chip "All", select all, open the confirm
      await page.getByRole('group').filter({ has: page.getByRole('button', { name: /^(הכול|All)/ }) }).getByRole('button', { name: /^(הכול|All)/ }).click();
      await page.waitForTimeout(200);
      await page.getByRole('checkbox', { name: /^(בחירת כל השורות|Select all rows)$/ }).first().check();
      await page.waitForTimeout(200);
      await page.getByTestId('bulk-bar').getByRole('button').filter({ hasText: /^(הסרת|Remove)/ }).first().click();
      await page.waitForSelector('[role="alertdialog"]');
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${out}/${tag}-confirm-all.png`, fullPage: false });
      await axe('confirm-all');
      await page.keyboard.press('Escape');
      await page.close();
    }
    await ctx.close();
  }
}
await b.close();
writeFileSync(`${out}/memory-report.json`, JSON.stringify(report, null, 1));
const bad = report.filter((r) => r.violations?.length);
console.log(`states: ${report.length}, with violations: ${bad.length}`);
for (const r of bad) console.log(r.tag, r.state, JSON.stringify(r.violations));
for (const r of report.filter((x) => x.state === 'focus-after-review')) console.log(r.tag, 'focus ->', r.focused);

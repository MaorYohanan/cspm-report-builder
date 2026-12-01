// axe over the report frame (msedge, port 5187 only): five pages x themes x languages, rail open and collapsed, passed
// checks expanded, and the open widgets (step menu, Filters popover, View menu).
//   node axe.mjs [--themes light,soft,dark] [--lang he,en]
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, '..', '..', '..', '..', '..', 'frontend', 'package.json'));
const { chromium } = require('playwright');
const AxeBuilder = require('@axe-core/playwright').default ?? require('@axe-core/playwright');
const arg = (name, def) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : def);
const THEMES = arg('--themes', 'light,soft,dark').split(',');
const LANGS = arg('--lang', 'he,en').split(',');
const PATHS = { details: '/mock/report/details', findings: '/mock/report/findings', review: '/mock/report/review', export: '/mock/report/export', wiz: '/mock/report/wiz-import' };
const L = {
  he: { crumb: 'מיקום באתר', filters: 'מסננים', view: 'תצוגה', passed: /בדיקות עברו|בדיקה אחת/ },
  en: { crumb: 'Breadcrumb', filters: 'Filters', view: 'View', passed: /checks passed|1 check passed/ },
};
const browser = await chromium.launch({ channel: 'msedge' });
const results = [];
let bad = 0;

async function run(label, page, disable = []) {
  const r = await new AxeBuilder({ page }).disableRules(disable).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  const v = r.violations.map((x) => ({ id: x.id, impact: x.impact, nodes: x.nodes.length, sample: x.nodes[0]?.target?.join(' ') }));
  results.push({ label, violations: v });
  bad += v.length;
  console.log(v.length === 0 ? '  0   ' + label : '  ' + v.length + '   ' + label + ' ' + JSON.stringify(v));
}

async function open(lang, theme, path, rail) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: lang === 'he' ? 'he-IL' : 'en-GB', reducedMotion: 'reduce' });
  await ctx.addInitScript(
    ([l, th, r]) => {
      localStorage.setItem('cspm2_lang', l);
      localStorage.setItem('cspm2_theme', th);
      if (r !== 'default') for (const s of ['details', 'findings', 'review', 'export']) localStorage.setItem('cspm2_rail_' + s, r);
    },
    [lang, theme, rail],
  );
  const page = await ctx.newPage();
  await page.goto('http://127.0.0.1:5187' + path);
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  await page.waitForTimeout(350);
  return { ctx, page };
}

for (const lang of LANGS) {
  for (const theme of THEMES) {
    for (const [name, path] of Object.entries(PATHS)) {
      let { ctx, page } = await open(lang, theme, path, 'default');
      await run(name + ' ' + lang + ' ' + theme + ' default rail', page);
      await ctx.close();
      for (const rail of ['open', 'closed']) {
        if ((name === 'details' || name === 'review' || name === 'export') && rail === 'open') continue;
        if (name === 'findings' && rail === 'closed') continue;
        ({ ctx, page } = await open(lang, theme, path, rail));
        await run(name + ' ' + lang + ' ' + theme + ' rail ' + rail, page);
        await ctx.close();
      }
    }
    let { ctx, page } = await open(lang, theme, PATHS.review, 'default');
    await page.getByRole('button', { name: L[lang].passed }).click();
    await run('review ' + lang + ' ' + theme + ' passed checks expanded', page);
    await page.getByRole('navigation', { name: L[lang].crumb }).getByRole('button').click();
    await page.getByRole('menu').waitFor();
    // Radix menus and popovers are portals outside the landmarks: the page-level `region` rule is not meaningful for them (same convention as revision1).
    await run('review ' + lang + ' ' + theme + ' step menu open', page, ['region']);
    await ctx.close();
    ({ ctx, page } = await open(lang, theme, PATHS.findings, 'default'));
    await page.getByRole('button', { name: new RegExp('^' + L[lang].filters) }).click();
    await page.getByRole('dialog').waitFor();
    await run('findings ' + lang + ' ' + theme + ' filters popover open', page, ['region']);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: L[lang].view }).click();
    await page.getByRole('menu').waitFor();
    await run('findings ' + lang + ' ' + theme + ' view menu open', page, ['region']);
    await ctx.close();
  }
}
writeFileSync(join(here, 'axe.json'), JSON.stringify(results, null, 1));
await browser.close();
console.log(bad === 0 ? 'AXE: 0 violations in ' + results.length + ' runs' : 'AXE: ' + bad + ' violations in ' + results.length + ' runs');

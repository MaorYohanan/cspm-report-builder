// Screenshots, measurements and axe for the slim step strip / sticky Back-Next bar / breadcrumb step menu (msedge).
//   node shoot.mjs --only shots|menu|measure|axe [--out shots] [--lang he,en] [--themes light,soft,dark]
// Needs the Vite dev server on 5186 (the only port this script accepts).
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const frontend = join(here, '..', '..', '..', '..', '..', 'frontend');
const require = createRequire(join(frontend, 'package.json'));
const { chromium } = require('playwright');
const AxeBuilder = require('@axe-core/playwright').default ?? require('@axe-core/playwright');

const arg = (name, def) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : def);
const mode = arg('--only', 'all');
const outDir = join(here, arg('--out', 'shots'));
const LANGS = arg('--lang', 'he,en').split(',');
const THEMES = arg('--themes', 'light,soft,dark').split(',');
mkdirSync(outDir, { recursive: true });
const BASE = 'http://127.0.0.1:5186';
const PAGES = { details: '/mock/report/details', findings: '/mock/report/findings', review: '/mock/report/review', export: '/mock/report/export', wiz: '/mock/report/wiz-import' };
const T = { he: { steps: 'שלבי הדוח', crumb: 'מיקום באתר' }, en: { steps: 'Report steps', crumb: 'Breadcrumb' } };
const browser = await chromium.launch({ channel: 'msedge' });
const results = { measure: [], axe: [] };
const rdn = (n) => Math.round(n * 10) / 10;

async function open(lang, theme, density, w, h, path) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, locale: lang === 'he' ? 'he-IL' : 'en-GB', reducedMotion: 'reduce' });
  await ctx.addInitScript(([l, th, d]) => {
    localStorage.setItem('cspm2_lang', l);
    localStorage.setItem('cspm2_theme', th);
    localStorage.setItem('cspm2_density', d);
  }, [lang, theme, density]);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 200)));
  await page.goto(BASE + path);
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  await page.waitForTimeout(350);
  return { ctx, page };
}

const measure = (page) =>
  page.evaluate(() => {
    const rd = (n) => Math.round(n * 10) / 10;
    const r = (el) => {
      if (!el) return null;
      const b = el.getBoundingClientRect();
      return { x: rd(b.left), r: rd(b.right), y: rd(b.top), b: rd(b.bottom), w: rd(b.width), h: rd(b.height) };
    };
    const strip = document.querySelector('[data-testid="page-strip"]');
    const nav = strip?.querySelector('nav');
    const bottom = document.querySelector('[data-testid="page-bottom"]');
    const main = document.getElementById('main');
    const stripCol = strip?.firstElementChild;
    const bottomCol = bottom?.firstElementChild;
    // the width-capped content column: first descendant of main with the page padding classes
    const content = [...main.querySelectorAll('div')].find((d) => /mx-auto/.test(d.className) && /py-6/.test(d.className));
    const header = main.querySelector('header, [data-page-header]');
    const tabs = [...(nav?.querySelectorAll('ol a, ol > li > span') ?? [])].map((a) => ({ text: a.textContent.trim().replace(/\s+/g, ' '), rect: r(a) }));
    const barTop = bottom?.getBoundingClientRect().top ?? 0;
    const lastEl = [...main.querySelectorAll('*')].filter((e) => !bottom?.contains(e) && e.getBoundingClientRect().height > 0).reduce((m, e) => Math.max(m, e.getBoundingClientRect().bottom), 0);
    return {
      strip: r(strip), nav: r(nav), bottom: r(bottom), stripCol: r(stripCol), bottomCol: r(bottomCol), content: r(content), header: r(header),
      tabs, tabsOneLine: tabs.every((t) => t.rect.h <= 44),
      main: { sh: main.scrollHeight, ch: main.clientHeight, sw: main.scrollWidth, cw: main.clientWidth },
      docScroll: { sh: document.documentElement.scrollHeight, ch: document.documentElement.clientHeight },
      barTop: rd(barTop), lowestContent: rd(lastEl),
      hintsVisible: (() => { const e = document.querySelector('[data-testid="findings-hints"]'); return e ? getComputedStyle(e).display !== 'none' : null; })(),
      helpVisible: (() => { const e = document.querySelector('[data-testid="findings-hints-help"]'); return e ? getComputedStyle(e).display !== 'none' : null; })(),
      oldFooter: !!document.querySelector('footer[aria-label]'),
      detailsGroup: r(document.querySelector('[data-testid="details-layout"]')),
      pageHeader: r([...main.querySelectorAll('h2')].find((h) => h.closest('[data-testid="page-strip"]') === null && !h.closest('aside'))?.closest('div[class*="flex"]')),
      hintsRect: r(document.querySelector('[data-testid="findings-hints"]')),
      backRect: r(bottom?.querySelector('[data-step-bar="back"]')),
      nextRect: r(bottom?.querySelector('[data-step-bar="next"]')),
      stripOverflow: nav ? [...nav.querySelectorAll('ol a')].some((a) => a.scrollWidth > a.clientWidth + 1) : null,
      vScrollbars: [...main.querySelectorAll('*')].filter((e) => { const cs = getComputedStyle(e); return (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && e.scrollHeight > e.clientHeight + 1 && e.clientHeight > 0; }).map((e) => (e.getAttribute('data-testid') || e.className.toString().slice(0, 30)) + ':' + e.scrollHeight + '/' + e.clientHeight),
      barBtns: [...(bottom?.querySelectorAll('a,button') ?? [])].map((a) => a.textContent.trim().replace(/\s+/g, ' ')),
      detailsGroup: r(document.querySelector('[data-testid="details-layout"]')),
      hintsRect: r(document.querySelector('[data-testid="findings-hints"]')),
      backRect: r(bottom?.querySelector('[data-step-bar="back"]')),
      nextRect: r(bottom?.querySelector('[data-step-bar="next"]')),
      stripOverflow: nav ? [...nav.querySelectorAll('ol a')].some((a) => a.scrollWidth > a.clientWidth + 1) : null,
      vScrollbars: [...main.querySelectorAll('*')].filter((e) => { const cs = getComputedStyle(e); return (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && e.scrollHeight > e.clientHeight + 1 && e.clientHeight > 0; }).map((e) => (e.getAttribute('data-testid') || e.className.toString().slice(0, 40)) + ':' + e.scrollHeight + '/' + e.clientHeight),
    };
  });

if (mode === 'all' || mode === 'shots') {
  for (const lang of LANGS) for (const theme of THEMES) for (const density of ['comfortable', 'compact']) for (const w of [1280, 1440, 1600]) {
    if (w !== 1440 && !(theme === 'light' && density === 'comfortable') && !(theme === 'dark' && density === 'compact')) continue;
    for (const [name, path] of Object.entries(PAGES)) {
      const { ctx, page } = await open(lang, theme, density, w, 900, path);
      await page.screenshot({ path: join(outDir, `${name}-${lang}-${theme}-${density}-${w}.png`) });
      await ctx.close();
    }
  }
}
if (mode === 'all' || mode === 'menu') {
  for (const lang of LANGS) for (const theme of THEMES) {
    const { ctx, page } = await open(lang, theme, 'comfortable', 1440, 900, PAGES.findings);
    await page.getByRole('navigation', { name: T[lang].crumb }).getByRole('button').click();
    await page.getByRole('menu').waitFor();
    await page.waitForTimeout(250);
    await page.screenshot({ path: join(outDir, `menu-findings-${lang}-${theme}-1440.png`), clip: { x: 0, y: 0, width: 1440, height: 420 } });
    await ctx.close();
  }
}
if (mode === 'all' || mode === 'measure') {
  for (const lang of LANGS) for (const w of [1280, 1440, 1600]) for (const [name, path] of Object.entries(PAGES)) {
    const { ctx, page } = await open(lang, 'light', 'comfortable', w, 900, path);
    results.measure.push({ lang, w, name, ...(await measure(page)) });
    await ctx.close();
  }
  writeFileSync(join(here, 'measure.json'), JSON.stringify(results.measure, null, 1));
  for (const m of results.measure) {
    const gap = m.hintsRect && m.hintsVisible ? `hints ${m.hintsRect.x}-${m.hintsRect.r} back ${m.backRect?.x}-${m.backRect?.r} next ${m.nextRect?.x}-${m.nextRect?.r}` : '';
    const grp = m.detailsGroup ? `detailsGroup offsets L${rdn(m.detailsGroup.x - m.stripCol.x - 32)} R${rdn(m.stripCol.r - 32 - m.detailsGroup.r)}` : '';
    console.log(m.lang, m.w, m.name, 'stripOverflow', m.stripOverflow, 'vscroll', JSON.stringify(m.vScrollbars), gap, grp);
    console.log(m.lang, m.w, m.name.padEnd(8), 'strip', m.strip?.h, 'nav', m.nav?.h, 'bar', m.bottom?.h, '| stripCol', m.stripCol?.x, m.stripCol?.r, '| content', m.content?.x, m.content?.r, '| oneLine', m.tabsOneLine, '| hints', m.hintsVisible, m.helpVisible, '| oldFooter', m.oldFooter, '| scroll', m.main.sh, m.main.ch, '| barTop/lowest', m.barTop, m.lowestContent, '|', m.barBtns.join(' / '));
  }
}
if (mode === 'all' || mode === 'axe') {
  for (const lang of LANGS) for (const theme of THEMES) for (const [name, path] of Object.entries(PAGES)) {
    const { ctx, page } = await open(lang, theme, 'comfortable', 1440, 900, path);
    const run = async (label, disable = []) => {
      const r = await new AxeBuilder({ page }).disableRules(disable).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
      const v = r.violations.map((x) => ({ id: x.id, impact: x.impact, nodes: x.nodes.length, target: x.nodes[0]?.target?.join(' ') }));
      results.axe.push({ label, violations: v });
      console.log(`axe ${label}: ${v.length}${v.length ? ' ' + JSON.stringify(v) : ''}`);
    };
    await run(`${name}-${lang}-${theme}`);
    if (name !== 'wiz') {
      await page.getByRole('navigation', { name: T[lang].crumb }).getByRole('button').click();
      await page.getByRole('menu').waitFor({ timeout: 3000 });
      await page.waitForTimeout(200);
      // The menu is a Radix portal outside the landmarks: the page-level `region` rule is not meaningful for it (same convention as nav-walk.mjs and phase1/kit-data).
      await run(`${name}-${lang}-${theme}-menu-open`, ['region']);
    }
    await ctx.close();
  }
  writeFileSync(join(here, 'axe.json'), JSON.stringify(results.axe, null, 1));
}
await browser.close();

// Geometry of the report frame in a real browser (msedge, port 5187 only): header top/height per step, rail x/width, the
// Findings header block (<= 64px without the chips line), body scroll containers, h1 count, topbar title.
//   node geometry.mjs [--lang he,en] [--widths 1280,1440,1600]
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, '..', '..', '..', '..', '..', 'frontend', 'package.json'));
const { chromium } = require('playwright');
const arg = (name, def) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : def);
const LANGS = arg('--lang', 'he,en').split(',');
const WIDTHS = arg('--widths', '1280,1440,1600').split(',').map(Number);
const PATHS = { details: '/mock/report/details', findings: '/mock/report/findings', review: '/mock/report/review', export: '/mock/report/export', wiz: '/mock/report/wiz-import' };
const browser = await chromium.launch({ channel: 'msedge' });
const rd = (n) => Math.round(n * 10) / 10;
const rows = [];
let fails = 0;
const check = (name, cond, extra = '') => {
  if (!cond) fails++;
  console.log(`${cond ? '  ok  ' : '  FAIL'} ${name} ${extra}`);
};

async function measure(lang, w, name, rail) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, locale: lang === 'he' ? 'he-IL' : 'en-GB', reducedMotion: 'reduce' });
  await ctx.addInitScript(([l, r]) => {
    localStorage.setItem('cspm2_lang', l);
    localStorage.setItem('cspm2_theme', 'light');
    if (r !== 'default') for (const s of ['details', 'findings', 'review', 'export']) localStorage.setItem('cspm2_rail_' + s, r);
  }, [lang, rail]);
  const page = await ctx.newPage();
  await page.goto('http://127.0.0.1:5187' + PATHS[name]);
  await page.getByRole('heading', { level: 1 }).first().waitFor();
  await page.waitForTimeout(350);
  const m = await page.evaluate(() => {
    const rd = (n) => Math.round(n * 10) / 10;
    const r = (el) => (el ? (({ left, right, top, bottom, width, height }) => ({ x: rd(left), r: rd(right), y: rd(top), b: rd(bottom), w: rd(width), h: rd(height) }))(el.getBoundingClientRect()) : null);
    const main = document.getElementById('main');
    const topbar = document.querySelector('header');
    const body = document.querySelector('[data-testid="report-body"]');
    const scrollers = [...main.querySelectorAll('*')].filter((e) => { const cs = getComputedStyle(e); return (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && e.scrollHeight > e.clientHeight + 1 && e.clientHeight > 0; }).map((e) => (e.getAttribute('data-testid') || e.getAttribute('role') || e.tagName.toLowerCase()) + ':' + e.scrollHeight + '/' + e.clientHeight);
    return {
      h1: document.querySelectorAll('h1').length,
      topbarHeading: !!topbar.querySelector('h1,h2,h3'),
      header: r(document.querySelector('[data-testid="step-header"]')),
      body: r(body),
      content: r(document.querySelector('[data-testid="step-content"]')),
      rail: r(document.querySelector('[data-testid="report-rail"]')),
      railState: document.querySelector('[data-testid="report-rail"]')?.getAttribute('data-state'),
      strip: r(document.querySelector('[data-testid="page-strip"]')),
      bottom: r(document.querySelector('[data-testid="page-bottom"]')),
      chips: r(document.querySelector('[data-testid="active-filters"]')),
      scrollers,
      mainOverflowX: main.scrollWidth > main.clientWidth + 1,
      pageH: { sh: main.scrollHeight, ch: main.clientHeight },
      findingsCard: r(document.querySelector('[data-testid="findings-card"]')),
    };
  });
  await ctx.close();
  return m;
}

for (const lang of LANGS) for (const w of WIDTHS) {
  console.log(`== ${lang} ${w}`);
  const res = {};
  for (const name of Object.keys(PATHS)) res[name] = await measure(lang, w, name, 'default');
  for (const [name, m] of Object.entries(res)) {
    rows.push({ lang, w, name, rail: 'default', ...m });
    check(`${name}: one h1, no heading in the top bar`, m.h1 === 1 && !m.topbarHeading);
  }
  const d = res.details, r = res.review, e = res.export, f = res.findings;
  check('Details/Review/Export header top within 2px', Math.abs(d.header.y - r.header.y) <= 2 && Math.abs(d.header.y - e.header.y) <= 2, `${d.header.y}/${r.header.y}/${e.header.y}`);
  check('Details/Review/Export header height within 2px and <= 88', Math.max(d.header.h, r.header.h, e.header.h) - Math.min(d.header.h, r.header.h, e.header.h) <= 2 && d.header.h <= 88, `${d.header.h}/${r.header.h}/${e.header.h}`);
  check('rail x/width identical on the three open-by-default steps', d.rail.x === r.rail.x && r.rail.x === e.rail.x && d.rail.w === r.rail.w && r.rail.w === e.rail.w && d.railState === 'open', `x ${d.rail.x}/${r.rail.x}/${e.rail.x} w ${d.rail.w}/${r.rail.w}/${e.rail.w}`);
  check('rail width 300-320', d.rail.w >= 300 && d.rail.w <= 320, String(d.rail.w));
  check('rail inline-end edge is the same on all five pages (open or strip)', Object.values(res).every((m) => Math.abs((lang === 'he' ? m.rail.x : m.rail.r) - (lang === 'he' ? d.rail.x : d.rail.r)) <= 1));
  check('Findings header block <= 64px (chips line excluded)', f.header.h <= 64, String(f.header.h));
  check('Findings rail is the slim strip by default', f.railState === 'closed' && f.rail.w <= 60, `${f.rail.w}`);
  check('Findings: no scroll container taller than its box in the page (no double scrollbars: main does not scroll)', f.pageH.sh <= f.pageH.ch + 1, JSON.stringify(f.pageH));
  check('no horizontal overflow on any page', Object.values(res).every((m) => !m.mainOverflowX));
  check('content column edges: strip / header / body share the container', Math.abs(d.header.x - d.strip.x) <= 33 && Math.abs(f.body.x - d.body.x) <= 1 && Math.abs(f.body.r - d.body.r) <= 1, `${f.body.x}-${f.body.r} vs ${d.body.x}-${d.body.r}`);
  const open = await measure(lang, w, 'findings', 'open');
  rows.push({ lang, w, name: 'findings', rail: 'open', ...open });
  check('Findings with the rail OPEN: card x/width equals Details rail', open.rail.x === d.rail.x && open.rail.w === d.rail.w && open.header.h <= 64, `${open.rail.x}/${open.rail.w}`);
  check('Findings list+detail card keeps >= 700px with the rail open', open.findingsCard.w >= 700 || w < 1440, String(open.findingsCard.w));
  console.log(`   findings card w closed/open: ${f.findingsCard.w}/${open.findingsCard.w}; header h ${f.header.h}; free height ${f.findingsCard.h}/${open.findingsCard.h}; scrollers ${JSON.stringify(f.scrollers)}`);
}
writeFileSync(join(here, 'geometry.json'), JSON.stringify(rows, null, 1));
await browser.close();
console.log(fails === 0 ? 'ALL OK' : `${fails} FAILED`);
process.exit(fails ? 1 : 0);

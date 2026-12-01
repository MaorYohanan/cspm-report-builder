// Kit data/layout verification harness (Playwright, msedge channel). Server: vite --port 5175 (never 5173/5174/8080/8765).
// Usage: node run.mjs shots|axe|perf|all [--base http://127.0.0.1:5175]
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FRONTEND = 'C:/Users/maory/Desktop/github/cspm-report-builder/frontend';
const require = createRequire(`${FRONTEND}/package.json`);
const { chromium } = require('playwright');
const AxeBuilder = require('@axe-core/playwright').default ?? require('@axe-core/playwright');

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const mode = args[0] ?? 'all';
const arg = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const BASE = arg('--base', 'http://127.0.0.1:5175').replace(/\/$/, '');
if (/:(5173|5174|8080|8765)\b/.test(BASE)) throw new Error('refusing to use that port');
const OUT = here;
mkdirSync(OUT, { recursive: true });
mkdirSync(join(OUT, 'crops'), { recursive: true });

const THEMES = ['studio', 'calm', 'command'];

async function newPage(browser, { theme = 'studio', lang = 'he', density = 'comfortable', width = 1440, height = 900 } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, locale: lang === 'he' ? 'he-IL' : 'en-GB' });
  await context.addInitScript(
    ([t, l, d]) => {
      localStorage.setItem('cspm2_theme', t);
      localStorage.setItem('cspm2_lang', l);
      localStorage.setItem('cspm2_density', d);
    },
    [theme, lang, density],
  );
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  return { page, context, errors };
}

const PAGES = { data: { path: '/_kit/data', ready: '[data-testid=data-gallery]' }, layout: { path: '/_kit/layout', ready: '[data-testid=layout-gallery]' } };

async function open(page, which) {
  await page.goto(`${BASE}${PAGES[which].path}`, { waitUntil: 'load' });
  await page.waitForSelector(PAGES[which].ready, { timeout: 30000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(400);
}

async function shots(browser) {
  const combos = [
    ['studio', 'he', 'comfortable'],
    ['calm', 'he', 'comfortable'],
    ['command', 'he', 'comfortable'],
    ['studio', 'en', 'comfortable'],
    ['command', 'he', 'compact'],
  ];
  const report = [];
  for (const which of Object.keys(PAGES)) {
    for (const [theme, lang, density] of combos) {
      const { page, context, errors } = await newPage(browser, { theme, lang, density });
      await open(page, which);
      const h = await page.evaluate(() => document.querySelector('main')?.scrollHeight ?? 900);
      await page.setViewportSize({ width: 1440, height: Math.min(14000, h + 70) });
      await page.waitForTimeout(500);
      const file = `${which}-${theme}-${lang}${density === 'compact' ? '-compact' : ''}.png`;
      await page.screenshot({ path: join(OUT, file) });
      report.push({ file, height: h, errors });
      await context.close();
    }
  }
  console.log(JSON.stringify(report, null, 1));
}

async function runAxe(page, label, include) {
  const builder = new AxeBuilder({ page });
  if (include) builder.include(include);
  const res = await builder.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  return {
    label,
    violations: res.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 4).map((n) => ({ target: n.target.join(' '), html: n.html.slice(0, 160), summary: n.failureSummary?.split('\n').slice(0, 3).join(' | ') })) })),
  };
}

async function axe(browser) {
  const all = [];
  for (const theme of THEMES) {
    for (const lang of ['he', 'en']) {
      if (lang === 'en' && theme !== 'studio') continue;
      for (const which of Object.keys(PAGES)) {
        const { page, context } = await newPage(browser, { theme, lang });
        await open(page, which);
        all.push(await runAxe(page, `${which} ${theme} ${lang}`));
        if (which === 'layout') {
          // profile menu open (inside the framed shell)
          const trigger = page.locator('[role=group] button[aria-haspopup=menu]').first();
          await trigger.click();
          await page.waitForSelector('[role=menu]');
          // A modal Radix menu aria-hides the rest of the page by design, so page-level rules (main, h1, region) are not meaningful: scan the menu itself.
          all.push(await runAxe(page, `layout ${theme} ${lang} profile-menu-open (menu only)`, '[role=menu]'));
          await page.keyboard.press('Escape');
          await page.waitForTimeout(150);
          // collapsed sidebar in the big frame
          await page.getByRole('button', { name: /Collapsed sidebar|סרגל מכווץ/ }).click();
          await page.waitForTimeout(250);
          all.push(await runAxe(page, `layout ${theme} ${lang} sidebar-collapsed`));
        } else {
          // table variants: grouped (default), plain, loading, empty
          for (const m of [/Plain|רגיל/, /Loading|טעינה/, /Empty|ריק/]) {
            await page.getByRole('button', { name: m }).first().click();
            await page.waitForTimeout(250);
            all.push(await runAxe(page, `data ${theme} ${lang} table-${m.source}`));
          }
        }
        await context.close();
      }
    }
  }
  const summary = all.map((r) => `${r.violations.length === 0 ? 'OK  ' : 'FAIL'} ${r.label}${r.violations.length ? ' -> ' + r.violations.map((v) => `${v.id}(${v.nodes.length})`).join(', ') : ''}`);
  console.log(summary.join('\n'));
  writeFileSync(join(OUT, 'axe-results.json'), JSON.stringify(all, null, 1));
}

const pct = (arr, p) => {
  const s = [...arr].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] : 0;
};

async function perf(browser) {
  const result = {};
  for (const density of ['comfortable', 'compact']) {
    for (const grouped of [false, true]) {
      const { page, context } = await newPage(browser, { theme: 'studio', lang: 'he', density });
      const cdp = await context.newCDPSession(page);
      await cdp.send('Performance.enable');
      const t0 = Date.now();
      await open(page, 'data');
      const readyMs = Date.now() - t0;
      await page.getByRole('button', { name: grouped ? /Grouped|מקובץ/ : /Plain|רגיל/ }).first().click();
      await page.waitForTimeout(300);
      const grid = page.locator('[role=grid][aria-label]').first();
      await grid.scrollIntoViewIfNeeded();
      const dom0 = await page.evaluate(() => ({ nodes: document.querySelectorAll('*').length, rows: document.querySelectorAll('[role=grid] [data-row-id]').length }));
      const scroll = await page.evaluate(async () => {
        const el = document.querySelector('[role=grid]');
        const long = [];
        const po = new PerformanceObserver((l) => l.getEntries().forEach((e) => long.push(e.duration)));
        try {
          po.observe({ type: 'longtask', buffered: false });
        } catch {
          /* unsupported */
        }
        const deltas = [];
        let maxRows = 0;
        let maxNodes = 0;
        const frames = 180;
        for (let pass = 0; pass < 3; pass++) {
          await new Promise((resolve) => {
            let i = 0;
            let last = performance.now();
            const max = el.scrollHeight - el.clientHeight;
            const step = (now) => {
              deltas.push(now - last);
              last = now;
              const frac = i / frames;
              el.scrollTop = pass % 2 === 0 ? frac * max : (1 - frac) * max;
              if (i % 10 === 0) {
                maxRows = Math.max(maxRows, document.querySelectorAll('[role=grid] [data-row-id]').length);
                maxNodes = Math.max(maxNodes, document.querySelectorAll('*').length);
              }
              if (++i <= frames) requestAnimationFrame(step);
              else resolve();
            };
            requestAnimationFrame(step);
          });
        }
        po.disconnect();
        deltas.shift();
        return { deltas, longTasks: long, maxRows, maxNodes, scrollHeight: el.scrollHeight };
      });
      const d = scroll.deltas;
      // keyboard
      await grid.focus();
      await page.evaluate(() => (document.querySelector('[role=grid]').scrollTop = 0));
      const k0 = Date.now();
      for (let i = 0; i < 100; i++) await page.keyboard.press('j');
      const keyMs = Date.now() - k0;
      const sortMs = await page.evaluate(async () => {
        const btn = [...document.querySelectorAll('[role=grid] [role=columnheader] button')].find((b) => /Title|כותרת/.test(b.textContent));
        const t = performance.now();
        btn.click();
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        return performance.now() - t;
      });
      const selAllMs = await page.evaluate(async () => {
        const cb = document.querySelector('[role=grid] [role=columnheader] input[type=checkbox]');
        const t = performance.now();
        cb.click();
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        return performance.now() - t;
      });
      const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
      result[`${density}-${grouped ? 'grouped' : 'plain'}`] = {
        galleryReadyMs: readyMs,
        domNodesAtRest: dom0.nodes,
        rowsInDomAtRest: dom0.rows,
        scroll: {
          frames: d.length,
          avgFps: +(1000 / (d.reduce((a, b) => a + b, 0) / d.length)).toFixed(1),
          p50: +pct(d, 50).toFixed(1),
          p95: +pct(d, 95).toFixed(1),
          max: +Math.max(...d).toFixed(1),
          over25ms: d.filter((x) => x > 25).length,
          longTasks: scroll.longTasks.length,
          maxRowsInDom: scroll.maxRows,
          maxNodesInDom: scroll.maxNodes,
          scrollHeightPx: scroll.scrollHeight,
        },
        keyMsPer100j: keyMs,
        keyMsPerKeyIncludingRoundTrip: +(keyMs / 100).toFixed(1),
        sortByTitleMs: +sortMs.toFixed(0),
        selectAll3000Ms: +selAllMs.toFixed(0),
        jsHeapMB: +(m.JSHeapUsedSize / 1048576).toFixed(1),
      };
      await context.close();
    }
  }
  // Baseline: the original spike on the same server (dev mode numbers are lower than production).
  const { page, context } = await newPage(browser, { theme: 'studio', lang: 'he', density: 'comfortable' });
  await page.goto(`${BASE}/_spike`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__spike?.ready === true, null, { timeout: 30000 });
  const spike = await page.evaluate(async () => {
    const el = document.querySelector('[data-testid=spike-scroll]');
    const deltas = [];
    const frames = 180;
    for (let pass = 0; pass < 3; pass++) {
      await new Promise((resolve) => {
        let i = 0;
        let last = performance.now();
        const max = el.scrollHeight - el.clientHeight;
        const step = (now) => {
          deltas.push(now - last);
          last = now;
          const frac = i / frames;
          el.scrollTop = pass % 2 === 0 ? frac * max : (1 - frac) * max;
          if (++i <= frames) requestAnimationFrame(step);
          else resolve();
        };
        requestAnimationFrame(step);
      });
    }
    deltas.shift();
    return { avgFps: 1000 / (deltas.reduce((a, b) => a + b, 0) / deltas.length), max: Math.max(...deltas), over25ms: deltas.filter((x) => x > 25).length };
  });
  result['spike-baseline-comfortable-dev'] = { avgFps: +spike.avgFps.toFixed(1), max: +spike.max.toFixed(1), over25ms: spike.over25ms };
  await context.close();
  console.log(JSON.stringify(result, null, 1));
  writeFileSync(join(OUT, 'perf-results.json'), JSON.stringify(result, null, 1));
}

async function crop(browser) {
  // node run.mjs crop <page> <theme> <lang> <density> <y> <h> <out>
  const [, which, theme, lang, density, y, h, out] = args;
  const { page, context } = await newPage(browser, { theme, lang, density });
  await open(page, which);
  const full = await page.evaluate(() => document.querySelector('main')?.scrollHeight ?? 900);
  await page.setViewportSize({ width: 1440, height: Math.min(14000, full + 70) });
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, 'crops', out), clip: { x: 0, y: Number(y), width: 1440, height: Number(h) } });
  await context.close();
}

const browser = await chromium.launch({ channel: 'msedge', headless: true });
try {
  if (mode === 'crop') await crop(browser);
  if (mode === 'shots' || mode === 'all') await shots(browser);
  if (mode === 'axe' || mode === 'all') await axe(browser);
  if (mode === 'perf' || mode === 'all') await perf(browser);
} finally {
  await browser.close();
}

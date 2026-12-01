// Phase 0/1 framework spike harness (Playwright, msedge channel; no browser download).
// Usage: node scripts/spike-measure.mjs <mode> [--base http://127.0.0.1:5173] [--out dir]
//   modes: metrics | axe | shots | all
// Start the dev server (npm run dev) or `npm run preview` (prod build) on 5173 first. Never use 8080/8765.
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const mode = args[0] ?? 'all';
const arg = (name, def) => (args.includes(name) ? args[args.indexOf(name) + 1] : def);
const BASE = arg('--base', 'http://127.0.0.1:5173').replace(/\/$/, '');
const OUT = arg('--out', join(here, '..', '..', '.plan', 'ui-upgrade', 'phase1'));
const SHOTS = join(OUT, 'shots');
mkdirSync(SHOTS, { recursive: true });

if (/:(8080|8765)\b/.test(BASE)) throw new Error('refusing to touch ports 8080/8765');

const THEMES = ['light', 'soft', 'dark'];
const VIEWPORT = { width: 1440, height: 900 };

async function newPage(browser, { theme = 'light', lang = 'he', density = 'comfortable' } = {}) {
  const context = await browser.newContext({ viewport: VIEWPORT, locale: lang === 'he' ? 'he-IL' : 'en-GB' });
  await context.addInitScript(
    ([t, l, d]) => {
      localStorage.setItem('cspm2_theme', t);
      localStorage.setItem('cspm2_lang', l);
      localStorage.setItem('cspm2_density', d);
    },
    [theme, lang, density],
  );
  const page = await context.newPage();
  return { page, context };
}

const pct = (arr, p) => {
  const s = [...arr].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] : 0;
};

async function metrics(browser) {
  const result = {};
  for (const density of ['comfortable', 'compact']) {
    const { page, context } = await newPage(browser, { theme: 'light', lang: 'he', density });
    const cdp = await context.newCDPSession(page);
    await cdp.send('Performance.enable');
    const t0 = Date.now();
    await page.goto(`${BASE}/_spike`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__spike?.ready === true, null, { timeout: 30000 });
    const wallMs = Date.now() - t0;
    const nav = await page.evaluate(() => {
      const e = performance.getEntriesByType('navigation')[0];
      const paints = Object.fromEntries(performance.getEntriesByType('paint').map((p) => [p.name, p.startTime]));
      return { domContentLoaded: e.domContentLoadedEventEnd, load: e.loadEventEnd, fcp: paints['first-contentful-paint'], spike: window.__spike };
    });
    const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
    const dom0 = await page.evaluate(() => ({ nodes: document.querySelectorAll('*').length, rows: document.querySelectorAll('[data-testid=spike-row]').length }));

    // Stress scroll: three top->bottom passes at ~3s each, record rAF deltas + long tasks.
    const scroll = await page.evaluate(async () => {
      const el = document.querySelector('[data-testid=spike-scroll]');
      const long = [];
      const po = new PerformanceObserver((l) => l.getEntries().forEach((e) => long.push(e.duration)));
      try {
        po.observe({ type: 'longtask', buffered: false });
      } catch {
        /* longtask unsupported */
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
            const dir = pass % 2 === 0 ? 1 : -1;
            const frac = i / frames;
            el.scrollTop = dir === 1 ? frac * max : (1 - frac) * max;
            if (i % 10 === 0) {
              maxRows = Math.max(maxRows, document.querySelectorAll('[data-testid=spike-row]').length);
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
    const scrollSummary = {
      frames: d.length,
      p50: +pct(d, 50).toFixed(1),
      p95: +pct(d, 95).toFixed(1),
      p99: +pct(d, 99).toFixed(1),
      max: +Math.max(...d).toFixed(1),
      over25ms: d.filter((x) => x > 25).length,
      over50ms: d.filter((x) => x > 50).length,
      avgFps: +(1000 / (d.reduce((a, b) => a + b, 0) / d.length)).toFixed(1),
      longTasks: scroll.longTasks.length,
      longTaskTotalMs: +scroll.longTasks.reduce((a, b) => a + b, 0).toFixed(0),
      maxRowsInDom: scroll.maxRows,
      maxNodesInDom: scroll.maxNodes,
      scrollHeightPx: scroll.scrollHeight,
    };

    // Keyboard navigation latency: 100 x "j" (state update + virtual scroll + detail re-render).
    await page.focus('[data-testid=spike-scroll]');
    const k0 = Date.now();
    for (let i = 0; i < 100; i++) await page.keyboard.press('j');
    const keyMs = Date.now() - k0;
    const activeAfter = await page.evaluate(() => document.querySelector('[aria-current=true]')?.textContent?.slice(0, 40) ?? null);

    // Sort + select-all cost.
    const sortMs = await page.evaluate(async () => {
      const btn = [...document.querySelectorAll('[role=columnheader] button')].find((b) => /Title|כותרת/.test(b.textContent));
      const t = performance.now();
      btn.click();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return performance.now() - t;
    });
    const selAllMs = await page.evaluate(async () => {
      const cb = document.querySelector('[role=columnheader] input[type=checkbox]');
      const t = performance.now();
      cb.click();
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      return performance.now() - t;
    });

    const m2 = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
    result[density] = {
      wallClockToReadyMs: wallMs,
      domContentLoadedMs: +nav.domContentLoaded.toFixed(0),
      firstContentfulPaintMs: +(nav.fcp ?? 0).toFixed(0),
      spikeComponentRenderMs: +nav.spike.renderMs.toFixed(0),
      generate3000Ms: +nav.spike.dataMs.toFixed(1),
      itemsInList: nav.spike.items,
      afterRender: { domNodes: dom0.nodes, rowsInDom: dom0.rows, cdpNodes: m.Nodes, jsHeapMB: +(m.JSHeapUsedSize / 1048576).toFixed(1) },
      afterStress: { cdpNodes: m2.Nodes, jsHeapMB: +(m2.JSHeapUsedSize / 1048576).toFixed(1) },
      scrollStress: scrollSummary,
      keyboard100JMs: keyMs,
      keyboardPerPressMs: +(keyMs / 100).toFixed(1),
      activeAfter100J: activeAfter,
      sortByTitleMs: +sortMs.toFixed(0),
      selectAll3000Ms: +selAllMs.toFixed(0),
    };
    await context.close();
  }
  return result;
}

function bundleSizes() {
  const dist = join(here, '..', 'dist');
  const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]));
  const rows = walk(dist)
    .filter((f) => /\.(js|css)$/.test(f))
    .map((f) => {
      const buf = readFileSync(f);
      return { file: f.slice(dist.length + 1), kind: f.endsWith('.css') ? 'css' : 'js', raw: buf.length, gzip: gzipSync(buf).length };
    });
  const sum = (k, key) => rows.filter((r) => r.kind === k).reduce((a, r) => a + r[key], 0);
  const entry = rows.find((r) => /^assets\/index-.*\.js$/.test(r.file));
  return { files: rows, totalJs: { raw: sum('js', 'raw'), gzip: sum('js', 'gzip') }, totalCss: { raw: sum('css', 'raw'), gzip: sum('css', 'gzip') }, entryJs: entry };
}

async function axe(browser) {
  const out = [];
  const routes = [
    ['kit', '/_kit', null],
    ['spike', '/_spike', 'select'],
    ['spike-grouped', '/_spike', 'group'],
    ['shell', '/report/findings', null],
  ];
  for (const theme of THEMES) {
    for (const lang of ['he', 'en']) {
      for (const [name, path, action] of routes) {
        const { page, context } = await newPage(browser, { theme, lang });
        await page.goto(`${BASE}${path}`, { waitUntil: 'load' });
        await page.waitForSelector('main h1, main h2, main nav', { timeout: 15000 });
        if (path === '/_spike') await page.waitForFunction(() => window.__spike?.ready === true);
        if (action === 'select') {
          await page.focus('[data-testid=spike-scroll]');
          for (let i = 0; i < 4; i++) await page.keyboard.press('j');
        }
        if (action === 'group') await page.check('text=/קבץ לפי חומרה|Group by severity/');
        await page.waitForTimeout(150);
        const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
        out.push({
          theme,
          lang,
          page: name,
          violations: r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length, sample: v.nodes[0]?.target?.join(' ') })),
          passes: r.passes.length,
        });
        await context.close();
      }
    }
  }
  return out;
}

async function shots(browser) {
  const files = [];
  const shot = async (page, name, fullPage = false) => {
    const f = join(SHOTS, `${name}.png`);
    await page.screenshot({ path: f, fullPage });
    files.push(f);
  };
  const variants = [
    ...THEMES.map((theme) => ({ theme, lang: 'he', density: 'comfortable', tag: `${theme}-he` })),
    { theme: 'light', lang: 'en', density: 'comfortable', tag: 'light-en' },
  ];
  for (const v of variants) {
    const { page, context } = await newPage(browser, v);
    await page.goto(`${BASE}/_kit`, { waitUntil: 'load' });
    await page.waitForSelector('[data-testid=kit]');
    await page.waitForTimeout(200);
    // The shell scrolls <main>, so grow the viewport to the full content height for a whole-page capture.
    const kitH = await page.evaluate(() => document.querySelector('main').scrollHeight + 56);
    await page.setViewportSize({ width: VIEWPORT.width, height: kitH });
    await shot(page, `kit-${v.tag}`);
    await page.setViewportSize(VIEWPORT);
    await page.goto(`${BASE}/_spike`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__spike?.ready === true);
    await page.focus('[data-testid=spike-scroll]');
    for (let i = 0; i < 3; i++) await page.keyboard.press('j');
    await page.keyboard.press('x');
    await page.waitForTimeout(200);
    await shot(page, `spike-${v.tag}`);
    await context.close();
  }
  // Extra: compact + grouped in the dark theme, and a keyboard-focus shot (Tab) in each chrome.
  {
    const { page, context } = await newPage(browser, { theme: 'dark', lang: 'he', density: 'compact' });
    await page.goto(`${BASE}/_spike`, { waitUntil: 'load' });
    await page.waitForFunction(() => window.__spike?.ready === true);
    await page.check('text=/קבץ לפי חומרה/');
    await page.focus('[data-testid=spike-scroll]');
    for (let i = 0; i < 5; i++) await page.keyboard.press('j');
    await page.waitForTimeout(200);
    await shot(page, 'spike-dark-he-compact-grouped');
    await context.close();
  }
  {
    const { page, context } = await newPage(browser, { theme: 'soft', lang: 'he', density: 'comfortable' });
    await page.goto(`${BASE}/report/findings`, { waitUntil: 'load' });
    await page.waitForSelector('main nav');
    for (let i = 0; i < 3; i++) await page.keyboard.press('Tab');
    await page.waitForTimeout(100);
    await shot(page, 'shell-soft-he-focus');
    await page.getByRole('button', { name: /ערכת נושא/ }).click();
    await page.waitForTimeout(150);
    await shot(page, 'shell-soft-he-menu-open');
    await context.close();
  }
  return files;
}

const browser = await chromium.launch({ channel: 'msedge', headless: true });
const report = { base: BASE, browser: browser.version(), date: new Date().toISOString() };
try {
  if (mode === 'metrics' || mode === 'all') report.metrics = await metrics(browser);
  if (mode === 'bundle' || mode === 'metrics' || mode === 'all') report.bundle = bundleSizes();
  if (mode === 'axe' || mode === 'all') report.axe = await axe(browser);
  if (mode === 'shots' || mode === 'all') report.shots = await shots(browser);
} finally {
  await browser.close();
}
const label = BASE.includes('/app') || process.env.SPIKE_LABEL === 'prod' ? 'prod' : 'dev';
const outFile = join(OUT, `spike-results-${mode}-${process.env.SPIKE_LABEL ?? label}.json`);
writeFileSync(outFile, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, (k, v) => (k === 'files' ? undefined : v), 2));
console.log(`\nwritten ${outFile}`);

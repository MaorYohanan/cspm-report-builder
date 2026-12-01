// Screenshot + axe harness for the Phase 2 screen mocks (Playwright, msedge channel; no browser download).
//
//   node scripts/screens-shoot.mjs --port 5176 --only report,login --themes light,dark --langs he,en \
//        --states default,empty,loading,error --density comfortable,compact --axe --out <dir>
//   --paths /_screens,/_kit/layout   also (or only) shoot arbitrary routes; --list prints the registry; --strict fails on serious axe
//
// For every registry screen x theme x lang x state x density it opens /mock/...?state=..., sets the preferences through
// the localStorage keys of src/lib/prefs.ts BEFORE the page loads, waits for fonts + network idle, takes a full-page
// screenshot to <out>/shots/<area>-<id>-<theme>-<lang>-<state>[-compact].png and optionally runs axe
// (wcag2a/aa, 2.1, 2.2, best-practice). Start the dev server first: npx vite --port 5176 --strictPort
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseRegistry, selectScreens, shotName } from './lib/registry-parse.mjs';

const here = dirname(fileURLToPath(import.meta.url));

// Current ids first; the old ids (studio / calm / command) are still accepted because prefs.ts maps them (cspm2_theme).
const THEMES = ['light', 'soft', 'dark', 'studio', 'calm', 'command'];
const LANGS = ['he', 'en'];
const STATES = ['default', 'empty', 'loading', 'error', 'readonly'];
const DENSITIES = ['comfortable', 'compact'];
// Ports that belong to other tools: the user's app (8080), the QA backend (8765) and the other dev servers.
const FORBIDDEN_PORTS = new Set([8080, 8765, 5173, 5174, 5175]);
const MAX_PAGE_HEIGHT = 9000;

export function parseArgs(argv) {
  const opts = {
    port: 5176,
    host: '127.0.0.1',
    only: '',
    paths: [],
    themes: ['light'],
    langs: ['he'],
    states: ['default'],
    density: ['comfortable'],
    axe: false,
    strict: false,
    list: false,
    out: join(here, '..', '..', '.plan', 'ui-upgrade', 'phase2'),
    concurrency: 4,
    viewport: { width: 1440, height: 900 },
    timeout: 30000,
  };
  const list = (v) => v.split(',').map((s) => s.trim()).filter(Boolean);
  const check = (name, values, allowed) => {
    const bad = values.filter((v) => !allowed.includes(v));
    if (bad.length) throw new Error(`--${name}: unknown ${bad.join(', ')} (allowed: ${allowed.join(', ')})`);
    return values;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      return v;
    };
    if (a === '--port') opts.port = Number(next());
    else if (a === '--host') opts.host = next();
    else if (a === '--only') opts.only = next();
    // Git Bash (MSYS) rewrites arguments that start with / into Windows paths, so a leading slash is optional: _screens == /_screens.
    else if (a === '--paths') opts.paths = list(next()).map((p) => `/${p.replace(/^\/+/, '')}`);
    else if (a === '--themes') opts.themes = check('themes', list(next()), THEMES);
    else if (a === '--langs') opts.langs = check('langs', list(next()), LANGS);
    else if (a === '--states') opts.states = check('states', list(next()), STATES);
    else if (a === '--density') opts.density = check('density', list(next()), DENSITIES);
    else if (a === '--axe') opts.axe = true;
    else if (a === '--strict') opts.strict = true;
    else if (a === '--list') opts.list = true;
    else if (a === '--out') opts.out = resolve(next());
    else if (a === '--concurrency') opts.concurrency = Math.max(1, Math.min(6, Number(next())));
    else if (a === '--timeout') opts.timeout = Number(next());
    else if (a === '--viewport') {
      const [w, h] = next().split('x').map(Number);
      opts.viewport = { width: w, height: h };
    } else throw new Error(`unknown argument ${a}`);
  }
  for (const p of opts.paths) if (/^\/[A-Za-z]:/.test(p) || /AppData|Program Files/.test(p)) throw new Error(`--paths got a mangled path (${p}); in Git Bash write _screens instead of /_screens`);
  if (!Number.isInteger(opts.port) || opts.port < 1024 || opts.port > 65535) throw new Error(`bad --port ${opts.port}`);
  if (FORBIDDEN_PORTS.has(opts.port)) throw new Error(`refusing port ${opts.port} (reserved for other tools); use 5176`);
  if (!['127.0.0.1', 'localhost'].includes(opts.host)) throw new Error('--host must be 127.0.0.1 or localhost');
  return opts;
}

/** All (screen, theme, lang, state, density) combinations, in a stable order. */
export function buildJobs(screens, opts) {
  const jobs = [];
  for (const screen of screens)
    for (const theme of opts.themes)
      for (const lang of opts.langs)
        for (const density of opts.density)
          for (const state of opts.states) jobs.push({ screen, theme, lang, state, density });
  return jobs;
}

async function ensureServer(base) {
  try {
    const res = await fetch(`${base}/`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok && res.status !== 404) throw new Error(`HTTP ${res.status}`);
  } catch (e) {
    throw new Error(`no dev server at ${base} (${e.message}). Start it: cd frontend && npx vite --port ${new URL(base).port} --strictPort`);
  }
}

/** One browser context per (theme, lang, density): prefs are injected before any page script runs. */
function contextFactory(browser, viewport) {
  const cache = new Map();
  return async ({ theme, lang, density }) => {
    const key = `${theme}|${lang}|${density}`;
    if (!cache.has(key)) {
      cache.set(
        key,
        (async () => {
          const context = await browser.newContext({ viewport, locale: lang === 'he' ? 'he-IL' : 'en-GB', reducedMotion: 'reduce', deviceScaleFactor: 1 });
          await context.addInitScript(
            ([t, l, d]) => {
              localStorage.setItem('cspm2_theme', t);
              localStorage.setItem('cspm2_lang', l);
              localStorage.setItem('cspm2_density', d);
              localStorage.setItem('cspm2_sidebar', 'open');
            },
            [theme, lang, density],
          );
          return context;
        })(),
      );
    }
    return cache.get(key);
  };
}

async function settle(page, timeout) {
  await page.waitForSelector('main', { state: 'visible', timeout });
  await page.evaluate(() => document.fonts.ready);
  // Dev-server HMR keeps a websocket open (ignored by networkidle); lazy chunks and fonts are what we wait for.
  await page.waitForLoadState('networkidle', { timeout }).catch(() => undefined);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

/** The shell scrolls <main>, not the document: grow the viewport so a "full page" shot shows all content. */
async function fitViewport(page, viewport) {
  const height = await page.evaluate(() => {
    const main = document.querySelector('main');
    if (!main) return document.documentElement.scrollHeight;
    const chrome = main.getBoundingClientRect().top;
    return Math.ceil(chrome + main.scrollHeight);
  });
  const target = Math.min(MAX_PAGE_HEIGHT, Math.max(viewport.height, height));
  if (target !== viewport.height) {
    await page.setViewportSize({ width: viewport.width, height: target });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  }
  return target;
}

async function runAxe(page) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  return r.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    helpUrl: v.helpUrl,
    nodes: v.nodes.length,
    targets: v.nodes.slice(0, 3).map((n) => n.target.join(' ')),
  }));
}

async function runJob(job, opts, getContext, base, shotsDir) {
  const { screen } = job;
  const context = await getContext(job);
  const page = await context.newPage();
  const consoleErrors = [];
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 300));
  });
  const file = shotName(screen, job);
  const url = `${base}${screen.path}?state=${job.state}`;
  const started = Date.now();
  try {
    await page.goto(url, { waitUntil: 'load', timeout: opts.timeout });
    await settle(page, opts.timeout);
    const height = await fitViewport(page, opts.viewport);
    await page.screenshot({ path: join(shotsDir, file), fullPage: true });
    const violations = opts.axe ? await runAxe(page) : undefined;
    return { screen: screen.id, area: screen.area, theme: job.theme, lang: job.lang, state: job.state, density: job.density, file, height, ms: Date.now() - started, consoleErrors, ...(violations ? { axe: violations } : {}) };
  } finally {
    await page.close();
  }
}

/** Runs jobs on a small worker pool (one shared browser). One retry per job: dev-server first loads can be slow. */
async function runPool(jobs, concurrency, worker) {
  const results = new Array(jobs.length);
  let next = 0;
  const lane = async () => {
    for (;;) {
      const i = next++;
      if (i >= jobs.length) return;
      const job = jobs[i];
      let lastError;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          results[i] = await worker(job);
          lastError = undefined;
          break;
        } catch (e) {
          lastError = e;
        }
      }
      if (lastError) results[i] = { screen: job.screen.id, theme: job.theme, lang: job.lang, state: job.state, density: job.density, error: String(lastError.message ?? lastError).split('\n')[0] };
      const r = results[i];
      process.stdout.write(`${r.error ? 'FAIL' : 'ok  '} ${shotName(job.screen, job)}${r.error ? `  ${r.error}` : `  ${r.ms}ms${r.axe ? `  axe:${r.axe.length}` : ''}${r.consoleErrors?.length ? `  console-errors:${r.consoleErrors.length}` : ''}`}\n`);
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, lane));
  return results;
}

export async function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  // --paths adds arbitrary routes (/_screens, /_kit/layout ...) as pseudo screens; alone (no --only) it shoots just those.
  const extra = opts.paths.map((p) => ({ id: p.replace(/^\/+/, '').replace(/[^\w]+/g, '-') || 'root', area: 'extra', path: p, owner: 'extra', chrome: 'app', file: '' }));
  const screens = opts.paths.length && !opts.only ? extra : [...selectScreens(parseRegistry(), opts.only), ...extra];
  if (opts.list) {
    for (const s of screens) console.log(`${s.id.padEnd(22)} ${s.area.padEnd(11)} ${s.owner.padEnd(17)} ${s.path}`);
    return 0;
  }
  const base = `http://${opts.host}:${opts.port}`;
  await ensureServer(base);
  const jobs = buildJobs(screens, opts);
  const shotsDir = join(opts.out, 'shots');
  mkdirSync(shotsDir, { recursive: true });
  console.log(`${jobs.length} screenshot(s) -> ${shotsDir}  (concurrency ${Math.min(opts.concurrency, jobs.length)}${opts.axe ? ', axe on' : ''})`);

  const browser = await chromium.launch({ channel: 'msedge' });
  const t0 = Date.now();
  let results;
  try {
    const getContext = contextFactory(browser, opts.viewport);
    results = await runPool(jobs, opts.concurrency, (job) => runJob(job, opts, getContext, base, shotsDir));
  } finally {
    await browser.close();
  }

  const failed = results.filter((r) => r.error);
  const axeRows = results.flatMap((r) => (r.axe ?? []).map((v) => ({ screen: r.screen, theme: r.theme, lang: r.lang, state: r.state, density: r.density, ...v })));
  const severe = axeRows.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  const summary = {
    generatedAt: new Date().toISOString(),
    base,
    options: { only: opts.only, themes: opts.themes, langs: opts.langs, states: opts.states, density: opts.density, axe: opts.axe },
    totals: { jobs: jobs.length, failed: failed.length, seconds: Math.round((Date.now() - t0) / 100) / 10, axeViolations: axeRows.length, axeSeriousOrCritical: severe.length, consoleErrors: results.reduce((n, r) => n + (r.consoleErrors?.length ?? 0), 0) },
    results,
  };
  writeFileSync(join(opts.out, 'screens-shoot-report.json'), JSON.stringify(summary, null, 2));
  if (opts.axe) {
    const byRule = new Map();
    for (const v of axeRows) byRule.set(v.id, (byRule.get(v.id) ?? 0) + 1);
    console.log(`axe: ${axeRows.length} violation(s), ${severe.length} serious/critical${byRule.size ? `; rules: ${[...byRule].map(([k, n]) => `${k} x${n}`).join(', ')}` : ''}`);
  }
  console.log(`done: ${jobs.length - failed.length}/${jobs.length} ok in ${summary.totals.seconds}s; report: ${join(opts.out, 'screens-shoot-report.json')}`);
  if (failed.length) return 1;
  if (opts.strict && severe.length) return 1;
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().then(
    (code) => process.exit(code),
    (e) => {
      console.error(`screens-shoot: ${e.message}`);
      process.exit(2);
    },
  );
}

// Real-browser check of the Phase 8 cutover: the REAL Flask app (temp copy of the app and of the database, port 8776 only, never 8080) serving the built
// React UI. Scenarios:
//   C1 entry points      `/` lands in the new UI, `/admin` lands in the new admin area, both as real redirects
//   C2 stored prefs      a browser that only has the LEGACY keys (cspm_theme, ui-lang, cspm_report_autosave, products-view-mode, ...) keeps working
//   C3 screen sweep      every live route x he/en x light/soft/dark: no console error, no horizontal page overflow, axe 0 serious/critical
//   C4 entry budget      the entry script of the build stays under the agreed gzip budget
//   C5 no legacy leak    nothing the new UI loads comes from /static/js or /static/css (only the fonts/icons the login page needs may remain)
// Needs a build first: `npm run build`. Usage: node scripts/check-phase8-cutover.mjs [outDir]   (exit code 1 when a check fails)
//   P8_ONLY=C1,C4 runs only those scenarios; P8_SWEEP_LANGS=he and P8_SWEEP_THEMES=light narrow the sweep.
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const PORT = 8776;
const BASE = `http://127.0.0.1:${PORT}`;
/** Agreed 2026-12-06 (Phase 8, D-perf): an internal tool on a corporate network; the entry chunk may not exceed this many KB gzipped. */
const ENTRY_BUDGET_KB_GZIP = 500;
const out = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'phase8-cutover-'));
fs.mkdirSync(out, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wizi-phase8-'));
const procs = [];
let browser = null;
let failed = 0;
const check = (ok, msg) => {
  console.log((ok ? 'ok   ' : 'FAIL ') + msg);
  if (!ok) failed += 1;
};
const note = (msg) => console.log('     ' + msg);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function killTree(p) {
  try {
    if (p.pid && process.platform === 'win32') spawnSync('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore' });
    else p.kill();
  } catch { /* gone */ }
}
const portOpen = (port) => new Promise((resolve) => {
  const s = net.connect({ port, host: '127.0.0.1' });
  s.once('connect', () => { s.destroy(); resolve(true); });
  s.once('error', () => resolve(false));
});
async function cleanup() {
  try { await browser?.close(); } catch { /* closed */ }
  for (const p of procs) killTree(p);
  await sleep(1500);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* best effort */ }
}
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { cleanup().finally(() => process.exit(130)); });
process.on('exit', () => { for (const p of procs) killTree(p); });

try {
  if (!fs.existsSync(path.join(ROOT, 'frontend/dist/index.html'))) throw new Error('frontend/dist is missing: run `npm run build` first');
  // A copy of everything the app needs; whichever legacy files still exist are copied too (they must not matter).
  for (const n of ['app.py', 'index.html', 'alembic.ini', 'backend', 'static', 'templates', 'migrations', 'services', 'blueprints', 'assets']) {
    const s = path.join(ROOT, n);
    if (fs.existsSync(s)) fs.cpSync(s, path.join(tmp, n), { recursive: true, filter: (p) => !/__pycache__|\.pyc$/.test(p) });
  }
  fs.cpSync(path.join(ROOT, 'frontend/dist'), path.join(tmp, 'frontend/dist'), { recursive: true });
  for (const f of ['fake_wiz_server.py', 'wiz_fixture_synth.py', 'fake_ai_server.py']) fs.copyFileSync(path.join(ROOT, 'frontend/scripts', f), path.join(tmp, f));
  fs.mkdirSync(path.join(tmp, 'instance'));
  for (const suf of ['-wal', '-shm', '']) {
    const s = path.join(ROOT, 'instance', `app.db${suf}`);
    if (fs.existsSync(s)) fs.copyFileSync(s, path.join(tmp, 'instance', `app.db${suf}`));
  }
  if (await portOpen(PORT)) throw new Error(`port ${PORT} is already in use: refusing to start`);

  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(DATABASE_URL|APP_TOKEN|GOOGLE_|WIZI_|GEMINI_|FAKE_WIZ_|RATE_LIMIT)/.test(k)));
  env.AUTH_DISABLED = '1'; // sign-in is always on in the app; these checks run in the old open mode (the viewer runs clear it)
  Object.assign(env, {
    PORT: String(PORT), FLASK_DEBUG: '0', PYTHONUTF8: '1', RATE_LIMIT_MAX: '0',
    FAKE_WIZ_CTL: path.join(tmp, 'ctl.json'), FAKE_WIZ_LOG: path.join(tmp, 'calls.jsonl'),
  });
  fs.writeFileSync(env.FAKE_WIZ_CTL, '{}');
  const log = fs.openSync(path.join(tmp, 'server.log'), 'a');
  procs.push(spawn('python', ['fake_ai_server.py'], { cwd: tmp, env, stdio: ['ignore', log, log] }));
  let ready = false;
  for (let i = 0; i < 90 && !ready; i++) {
    ready = await fetch(`${BASE}/api/health`).then((r) => r.ok, () => false);
    if (!ready) await sleep(500);
  }
  if (!ready) throw new Error(`the server did not start within 45 s\n${fs.readFileSync(path.join(tmp, 'server.log'), 'utf8').slice(-1500)}`);
  note('server up');
  // The pages of a product need one. A database copy without products (a fresh checkout) gets one synthetic product.
  const existing = await fetch(`${BASE}/api/products`).then((r) => r.json()).catch(() => []);
  if (!(Array.isArray(existing) ? existing : (existing.products ?? [])).length) {
    const made = await fetch(`${BASE}/api/products`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Synthetic Product', owner: 'Example Owner', ownerEmail: 'owner@example.test', env: 'prod', subscriptionIds: ['sub-001'] }),
    });
    note(`no product in the database copy: seeded one synthetic product (${made.status})`);
  }

  browser = await chromium.launch({ channel: 'msedge' });
  const only = (process.env.P8_ONLY ?? '').split(',').filter(Boolean);
  const scenario = async (name, fn) => {
    if (only.length && !only.some((o) => name === o || name.startsWith(`${o} `))) return;
    console.log(`\n--- ${name}`);
    const before = failed;
    try {
      await fn();
    } catch (e) {
      failed += 1;
      console.log(`FAIL ${name} threw: ${String(e instanceof Error ? e.message : e).split('\n')[0].slice(0, 400)}`);
    }
    if (failed === before) console.log(`     ${name}: all checks passed`);
  };
  const newPage = async (init) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    if (init) await ctx.addInitScript(init.fn, init.arg);
    const pg = await ctx.newPage();
    pg.setDefaultTimeout(30000);
    const errors = [];
    pg.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    pg.on('pageerror', (e) => errors.push(String(e)));
    const loaded = [];
    pg.on('request', (r) => loaded.push(r.url().replace(/^https?:\/\/[^/]+/, '')));
    return { ctx, pg, errors, loaded };
  };
  const settle = async (pg) => { await pg.waitForLoadState('networkidle'); await sleep(400); };

  /* -------------------------------------------------------------------------------------------- C1 */
  await scenario('C1 entry points', async () => {
    const root = await fetch(`${BASE}/`, { redirect: 'manual' });
    check(root.status === 302 && new URL(root.headers.get('location') ?? '', BASE).pathname === '/app/', `GET / is a 302 to /app/ (got ${root.status} ${root.headers.get('location')})`);
    const admin = await fetch(`${BASE}/admin`, { redirect: 'manual' });
    check(admin.status === 302 && new URL(admin.headers.get('location') ?? '', BASE).pathname === '/app/admin/users', `GET /admin is a 302 to /app/admin/users (got ${admin.status} ${admin.headers.get('location')})`);
    const { ctx, pg, errors } = await newPage();
    await pg.goto(`${BASE}/`);
    await settle(pg);
    check(new URL(pg.url()).pathname === '/app/', `the browser lands on /app/ (at ${pg.url()})`);
    check((await pg.locator('#root').innerText()).trim().length > 50, 'the new UI rendered something');
    await pg.goto(`${BASE}/admin`);
    await settle(pg);
    check(new URL(pg.url()).pathname === '/app/admin/users', `the old admin bookmark lands in the new admin area (at ${pg.url()})`);
    check(errors.length === 0, `no console errors on the entry pages${errors.length ? ': ' + errors[0].slice(0, 160) : ''}`);
    const health = await fetch(`${BASE}/api/health`).then((r) => r.json());
    check(typeof health === 'object' && health !== null, '/api/health still answers');
    await ctx.close();
  });

  /* -------------------------------------------------------------------------------------------- C2 */
  await scenario('C2 stored prefs from the legacy UI', async () => {
    const snap = {
      version: 1,
      meta: { client: 'Acme Test Client', cloud: 'azure', env: 'prod', reportDate: '30/11/2026', reportLang: 'he', coverImage: null },
      findings: Array.from({ length: 6 }, (_v, i) => ({
        id: `SYN-00${i + 1}`, category: 'CSPM', title: `Legacy autosave finding ${i + 1}`, severity: ['critical', 'high', 'medium', 'low', 'info', 'high'][i], description: 'd', impact: 'i',
        technical: [], policies: [], recs: [], priority: '', owner: '', evidence: [], exception: { active: false, reason: '' },
      })),
    };
    const legacy = { cspm_theme: 'dark', 'ui-lang': 'en', 'products-view-mode': 'list', cspm_report_autosave: JSON.stringify(snap), cspm_sidebar_collapsed: 'true', 'export-pdf-lang': 'en' };
    const { ctx, pg, errors } = await newPage({ fn: (kv) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); for (const [k, v] of Object.entries(kv)) localStorage.setItem(k, v); } }, arg: legacy });
    await pg.goto(`${BASE}/app/report/findings`);
    await settle(pg);
    const attrs = await pg.evaluate(() => ({ theme: document.documentElement.dataset.theme, lang: document.documentElement.lang, dir: document.documentElement.dir }));
    check(attrs.theme === 'dark', `legacy cspm_theme=dark gives the dark theme (got ${attrs.theme})`);
    check(attrs.lang === 'en' && attrs.dir === 'ltr', `legacy ui-lang=en gives English LTR (got ${attrs.lang}/${attrs.dir})`);
    const body = await pg.locator('body').innerText();
    check(body.includes('Legacy autosave finding 1') && body.includes('Legacy autosave finding 6'), 'the legacy autosave findings are in the report');
    check((await pg.evaluate(() => localStorage.getItem('cspm_report_autosave'))) !== null, 'the legacy autosave key is still there (never deleted)');
    check((await pg.evaluate(() => localStorage.getItem('cspm2_theme'))) === 'dark', 'the migrated theme was written once to the new key');
    await pg.goto(`${BASE}/app/products`);
    await settle(pg);
    check((await pg.locator('table').count()) > 0 || (await pg.locator('[role="table"], [role="grid"]').count()) > 0, 'products-view-mode=list opens the registry as a list');
    check(errors.length === 0, `no console errors${errors.length ? ': ' + errors[0].slice(0, 160) : ''}`);
    await ctx.close();
  });

  /* -------------------------------------------------------------------------------------------- C3 */
  await scenario('C3 screen sweep (routes x he/en x themes)', async () => {
    const routesSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/app/liveRoutes.ts'), 'utf8');
    const block = routesSrc.slice(routesSrc.indexOf('export const LIVE_ROUTES'), routesSrc.indexOf('export const LIVE_WIRED'));
    const routes = [...block.matchAll(/'([^']*)'\s*,?\s*\n|:\s*'(\/[^']*)'/g)].map((m) => m[2]).filter(Boolean);
    const products = await fetch(`${BASE}/api/products`).then((r) => r.json()).catch(() => []);
    const list = Array.isArray(products) ? products : (products.products ?? []);
    const productId = list[0]?.id ?? 1;
    note(`${routes.length} live routes (first product of the DB copy used for the product pages)`);
    check(routes.length >= 20, `found the live routes (${routes.length})`);
    const langs = (process.env.P8_SWEEP_LANGS ?? 'he,en').split(',');
    const themes = (process.env.P8_SWEEP_THEMES ?? 'light,soft,dark').split(',');
    const snap = {
      version: 1, meta: { client: 'Acme Test Client', cloud: 'azure', env: 'prod', reportDate: '30/11/2026', reportLang: 'he', coverImage: null },
      findings: Array.from({ length: 12 }, (_v, i) => ({ id: `SYN-${String(i + 1).padStart(3, '0')}`, category: 'CSPM', title: `Sweep finding ${i + 1} with a reasonably long synthetic title`, severity: ['critical', 'high', 'medium', 'low', 'info'][i % 5], description: 'd', impact: 'i', technical: ['Cloud: Azure'], policies: [], recs: ['1. x'], priority: '', owner: 'Owner', evidence: [], exception: { active: false, reason: '' } })),
    };
    // The page must show the real screen: no route-error banner and no "backend unreachable" panel (axe alone would pass an error page).
    const errorTitle = {};
    for (const l of ['he', 'en']) {
      const dir = path.join(ROOT, 'frontend/src/i18n');
      for (const f of fs.readdirSync(dir)) {
        if (f !== `${l}.json` && !f.endsWith(`.${l}.json`)) continue;
        const v = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))['scr.state.errorTitle'];
        if (v) errorTitle[l] = v;
      }
      if (!errorTitle[l]) throw new Error(`i18n key scr.state.errorTitle not found for ${l}`);
    }
    let combos = 0;
    for (const lang of langs) {
      for (const theme of themes) {
        const { ctx, pg, errors } = await newPage({ fn: ({ l, t, s }) => { if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('cspm2_lang', l); localStorage.setItem('cspm2_theme', t); localStorage.setItem('cspm_report_autosave', JSON.stringify(s)); } }, arg: { l: lang, t: theme, s: snap } });
        for (const route of routes) {
          const url = `${BASE}/app${route === '/' ? '/' : route}`.replace(':productId', String(productId));
          errors.length = 0;
          await pg.goto(url);
          await settle(pg);
          const tag = `${lang}/${theme} ${route}`;
          const overflow = await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          const routeErrors = errors.filter((e) => !/favicon|ResizeObserver/.test(e));
          const axe = await new AxeBuilder({ page: pg }).withTags(['wcag2a', 'wcag2aa']).analyze();
          const bad = axe.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
          const bodyText = await pg.locator('body').innerText();
          const errorPage = bodyText.includes(errorTitle[lang]) || (await pg.locator('[data-testid="backend-unreachable"]').count()) > 0;
          const ok = overflow <= 1 && routeErrors.length === 0 && bad.length === 0 && !errorPage;
          combos += 1;
          if (!ok) {
            check(false, `${tag}: overflow=${overflow}px errors=${routeErrors.length} axe=${bad.map((v) => v.id).join(',') || 'none'} errorPage=${errorPage}${routeErrors[0] ? ' | ' + routeErrors[0].slice(0, 140) : ''}`);
            await pg.screenshot({ path: path.join(out, `FAIL-${lang}-${theme}-${route.replace(/[^a-z0-9]+/gi, '_')}.png`) });
          }
        }
        await ctx.close();
      }
    }
    check(true, `${combos} screen/language/theme combinations loaded (failures, if any, are listed above)`);
  });

  /* -------------------------------------------------------------------------------------------- C4 */
  await scenario('C4 entry budget', async () => {
    const html = fs.readFileSync(path.join(ROOT, 'frontend/dist/index.html'), 'utf8');
    const entries = [...html.matchAll(/<script[^>]+src="\/app\/(assets\/[^"]+\.js)"/g)].map((m) => m[1]);
    check(entries.length >= 1, `index.html references an entry script (${entries.join(', ')})`);
    const preloads = [...html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="\/app\/(assets\/[^"]+\.js)"/g)].map((m) => m[1]);
    const files = [...new Set([...entries, ...preloads])];
    const gz = files.reduce((n, f) => n + zlib.gzipSync(fs.readFileSync(path.join(ROOT, 'frontend/dist', f))).length, 0) / 1024;
    note(`initial JS = ${files.length} file(s), ${gz.toFixed(0)} KB gzip (budget ${ENTRY_BUDGET_KB_GZIP} KB)`);
    check(gz <= ENTRY_BUDGET_KB_GZIP, `initial JS ${gz.toFixed(0)} KB gzip is within the ${ENTRY_BUDGET_KB_GZIP} KB budget`);
  });

  /* -------------------------------------------------------------------------------------------- C5 */
  await scenario('C5 no legacy file is loaded by the new UI', async () => {
    const { ctx, pg, loaded } = await newPage();
    for (const p of ['/app/', '/app/report/findings', '/app/products', '/app/admin/users']) { await pg.goto(`${BASE}${p}`); await settle(pg); }
    const legacy = [...new Set(loaded.filter((u) => /^\/static\/(js|css)\//.test(u)))];
    check(legacy.length === 0, `no /static/js or /static/css request from the new UI${legacy.length ? ': ' + legacy.join(', ') : ''}`);
    const login = await fetch(`${BASE}/auth/login`, { redirect: 'manual' });
    check([200, 302].includes(login.status), `/auth/login still answers (${login.status})`);
    await ctx.close();
  });
} catch (e) {
  failed += 1;
  console.log(`FAIL harness: ${String(e instanceof Error ? e.stack : e).slice(0, 1500)}`);
} finally {
  await cleanup();
}
console.log(failed ? `\n${failed} check(s) FAILED` : '\nall checks passed');
process.exit(failed ? 1 : 0);

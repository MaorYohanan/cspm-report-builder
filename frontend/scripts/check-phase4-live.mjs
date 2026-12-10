// Real-browser check of the Phase 4 live pages (Governance, Admin, Library) against the REAL Flask app running from a TEMP COPY of the
// database (instance/app.db is only read as a file copy, never opened). It owns every process it starts (Flask + Vite), so nothing is left behind.
// Screenshots can show real data from the copy: they go to the folder in argv[2] (default: temp) and must NOT be committed.
// Usage: node scripts/check-phase4-live.mjs [outDir]    (exit code 1 when a check fails)
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const FLASK_PORT = 8766;
const VITE_PORT = 5197;
const out = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'phase4-live-'));
fs.mkdirSync(out, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wizi-phase4-live-'));
let flask = null;
let vite = null;
let browser = null;
let failed = 0;
const check = (ok, msg) => {
  console.log((ok ? 'ok   ' : 'FAIL ') + msg);
  if (!ok) failed += 1;
};

async function cleanup() {
  try { await browser?.close(); } catch { /* closed */ }
  try { await vite?.close(); } catch { /* closed */ }
  try { flask?.kill(); } catch { /* gone */ }
  await new Promise((r) => setTimeout(r, 1500));
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* best effort */ }
}

try {
  for (const n of ['app.py', 'index.html', 'alembic.ini', 'backend', 'static', 'templates', 'migrations', 'services', 'blueprints']) {
    const s = path.join(ROOT, n);
    if (fs.existsSync(s)) fs.cpSync(s, path.join(tmp, n), { recursive: true, filter: (p) => !/__pycache__|\.pyc$/.test(p) });
  }
  fs.mkdirSync(path.join(tmp, 'instance'));
  for (const suf of ['-wal', '-shm', '']) {
    const s = path.join(ROOT, 'instance', `app.db${suf}`);
    if (fs.existsSync(s)) fs.copyFileSync(s, path.join(tmp, 'instance', `app.db${suf}`));
  }
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(DATABASE_URL|APP_TOKEN|GOOGLE_|WIZI_|GEMINI_)/.test(k)));
  env.AUTH_DISABLED = '1'; // sign-in is always on in the app; these checks run in the old open mode (the viewer runs clear it)
  Object.assign(env, { PORT: String(FLASK_PORT), FLASK_DEBUG: '0', PYTHONUTF8: '1' });
  flask = spawn('python', ['app.py'], { cwd: tmp, env, stdio: 'ignore' });
  let ready = false;
  for (let i = 0; i < 80 && !ready; i++) {
    ready = await fetch(`http://127.0.0.1:${FLASK_PORT}/api/health`).then((r) => r.ok, () => false);
    if (!ready) await new Promise((r) => setTimeout(r, 500));
  }
  if (!ready) throw new Error('the backend did not start within 40 s');
  process.env.API_TARGET = `http://127.0.0.1:${FLASK_PORT}`;
  vite = await createServer({ server: { port: VITE_PORT, strictPort: true, host: '127.0.0.1', proxy: { '/api': { target: process.env.API_TARGET }, '/auth': { target: process.env.API_TARGET } } }, logLevel: 'error' });
  await vite.listen();
  browser = await chromium.launch({ channel: 'msedge' });

  const PAGES = ['/governance/filter-rules', '/governance/memory', '/admin/users', '/admin/templates', '/admin/backup', '/library/files'];
  for (const lang of ['he', 'en']) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
    await ctx.addInitScript((l) => { try { localStorage.setItem('cspm2_lang', l); } catch { /* ignore */ } }, lang);
    const pg = await ctx.newPage();
    const errors = [];
    pg.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    pg.on('pageerror', (e) => errors.push(String(e)));
    for (const p of PAGES) {
      const tag = `${lang} ${p}`;
      await pg.goto(`http://127.0.0.1:${VITE_PORT}${p}`);
      await pg.waitForLoadState('networkidle');
      await pg.waitForTimeout(700);
      const info = await pg.evaluate(() => ({
        dir: document.documentElement.dir,
        error: !!document.querySelector('[data-testid="state-error"]'),
        loading: !!document.querySelector('[data-testid="state-loading"]'),
        chip: !!document.querySelector('[data-testid="demo-data-chip"]'),
        unreachable: !!document.querySelector('[data-testid="backend-unreachable"]'),
        denied: /denied|אין הרשאה|Access denied/i.test(document.body.innerText) && !!document.querySelector('[data-testid*="denied"]'),
        h1: document.querySelector('h1')?.textContent ?? '',
        rows: document.querySelectorAll('tr, [role="row"], li').length,
        overflow: document.documentElement.scrollHeight - innerHeight,
      }));
      check(info.dir === (lang === 'he' ? 'rtl' : 'ltr'), `${tag}: dir ${info.dir}`);
      check(!info.error && !info.loading && !info.unreachable, `${tag}: loaded (no error/loading/unreachable banner)`);
      check(!info.chip, `${tag}: no demo-data chip`);
      check(!info.denied, `${tag}: not the denied page`);
      check(info.overflow <= 1, `${tag}: no document scroll (${info.overflow})`);
      console.log(`     h1="${info.h1}" rows~${info.rows}`);
      await pg.screenshot({ path: path.join(out, `${lang}${p.replace(/\//g, '-')}.png`) });
    }

    if (lang === 'en') {
      // Backup download: one real GET of the ZIP (writes a system.backup event into the TEMP copy only)
      await pg.goto(`http://127.0.0.1:${VITE_PORT}/admin/backup`);
      await pg.waitForLoadState('networkidle');
      const [dl] = await Promise.all([
        pg.waitForEvent('download', { timeout: 60000 }).catch(() => null),
        pg.getByRole('button', { name: /download/i }).first().click(),
      ]);
      check(!!dl, 'en backup: the browser received a downloaded file');
      if (dl) {
        const name = dl.suggestedFilename();
        check(/\.zip$/i.test(name), `en backup: file name is a zip (${name.slice(0, 40)})`);
        const f = path.join(tmp, 'dl.zip');
        await dl.saveAs(f);
        check(fs.statSync(f).size > 100, 'en backup: ZIP has content');
      }
      await pg.waitForTimeout(800);
      await pg.screenshot({ path: path.join(out, 'en-admin-backup-after-download.png') });

      // Filter rules: create one rule through the UI (temp copy), see it listed
      await pg.goto(`http://127.0.0.1:${VITE_PORT}/governance/filter-rules`);
      await pg.waitForLoadState('networkidle');
      const total = async () => Number(((await pg.locator('main').innerText()).match(/(\d+)\s+total/) ?? [])[1] ?? NaN); // the table is paged: count the "N total" line
      const before = await total();
      await pg.getByRole('button', { name: /add rule|new rule|add a rule/i }).first().click();
      await pg.waitForSelector('[role="dialog"]');
      const pat = pg.locator('[role="dialog"] input[type="text"], [role="dialog"] input:not([type])').first();
      await pat.fill('phase4-check-rule');
      await pg.screenshot({ path: path.join(out, 'en-filter-rule-drawer.png') });
      await pg.locator('[role="dialog"]').getByRole('button', { name: /^(add|save|create)/i }).last().click();
      await pg.waitForTimeout(1500);
      const after = await total();
      check(Number.isFinite(before) && after === before + 1, `en filter rules: rule created through the real API (${before} -> ${after} total)`);
    }
    const real = errors.filter((e) => !/favicon|Download the React DevTools/.test(e));
    check(real.length === 0, `${lang}: no console errors${real.length ? ' -> ' + real.slice(0, 2).join(' | ').slice(0, 300) : ''}`);
    await ctx.close();
  }
} catch (e) {
  console.error(String(e instanceof Error ? e.stack : e));
  failed += 1;
} finally {
  await cleanup();
}
console.log(`\nscreenshots (may show real data from the copy; do not commit): ${out}\n${failed} check(s) failed`);
process.exit(failed ? 1 : 0);

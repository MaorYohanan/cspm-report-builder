// Real-browser check of the Phase 5 live report workspace, served by the REAL Flask app at /app/ (same origin as the legacy UI at /) from a
// TEMP COPY of the database (instance/app.db is only read as a file copy, never opened). It owns every process it starts and deletes the copy.
// Needs a build first: `npm run build`. Screenshots may show real data from the copy: they go to argv[2] (default: temp), never commit them.
// Usage: node scripts/check-phase5-live.mjs [outDir]    (exit code 1 when a check fails)
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const PORT = 8767;
const BASE = `http://127.0.0.1:${PORT}`;
const out = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'phase5-live-'));
fs.mkdirSync(out, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wizi-phase5-live-'));
const AUTOSAVE = JSON.parse(fs.readFileSync(path.join(ROOT, 'frontend/src/api/__fixtures__/autosave.full.json'), 'utf8')).body;
let flask = null;
let browser = null;
let failed = 0;
const check = (ok, msg) => {
  console.log((ok ? 'ok   ' : 'FAIL ') + msg);
  if (!ok) failed += 1;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function cleanup() {
  try { await browser?.close(); } catch { /* closed */ }
  try { flask?.kill(); } catch { /* gone */ }
  await sleep(1500);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* best effort */ }
}

try {
  if (!fs.existsSync(path.join(ROOT, 'frontend/dist/index.html'))) throw new Error('frontend/dist is missing: run `npm run build` first');
  for (const n of ['app.py', 'index.html', 'alembic.ini', 'backend', 'static', 'templates', 'migrations', 'services', 'blueprints', 'assets']) {
    const s = path.join(ROOT, n);
    if (fs.existsSync(s)) fs.cpSync(s, path.join(tmp, n), { recursive: true, filter: (p) => !/__pycache__|\.pyc$/.test(p) });
  }
  fs.cpSync(path.join(ROOT, 'frontend/dist'), path.join(tmp, 'frontend/dist'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'instance'));
  for (const suf of ['-wal', '-shm', '']) {
    const s = path.join(ROOT, 'instance', `app.db${suf}`);
    if (fs.existsSync(s)) fs.copyFileSync(s, path.join(tmp, 'instance', `app.db${suf}`));
  }
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(DATABASE_URL|APP_TOKEN|GOOGLE_|WIZI_|GEMINI_)/.test(k)));
  env.AUTH_DISABLED = '1'; // sign-in is always on in the app; these checks run in the old open mode (the viewer runs clear it)
  Object.assign(env, { PORT: String(PORT), FLASK_DEBUG: '0', PYTHONUTF8: '1' });
  flask = spawn('python', ['app.py'], { cwd: tmp, env, stdio: 'ignore' });
  let ready = false;
  for (let i = 0; i < 80 && !ready; i++) {
    ready = await fetch(`${BASE}/api/health`).then((r) => r.ok, () => false);
    if (!ready) await sleep(500);
  }
  if (!ready) throw new Error('the backend did not start within 40 s');

  const products = await (await fetch(`${BASE}/api/products`)).json();
  const list = Array.isArray(products) ? products : products.products;
  const product = list?.[0];
  check(!!product, `temp copy has a product to use as the report target`);
  const productId = product?.id;

  browser = await chromium.launch({ channel: 'msedge' });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(({ lang }) => { try { if (!localStorage.getItem('cspm2_lang')) localStorage.setItem('cspm2_lang', lang); } catch { /* ignore */ } }, { lang: 'en' });
  const pg = await ctx.newPage();
  const errors = [];
  pg.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  pg.on('pageerror', (e) => errors.push(String(e)));
  const shot = (name) => pg.screenshot({ path: path.join(out, `${name}.png`) });
  const autosave = () => pg.evaluate(() => { const v = localStorage.getItem('cspm_report_autosave'); return v ? JSON.parse(v) : null; });
  const api = (p) => pg.evaluate(async (u) => (await fetch(u)).json(), p);
  const settle = async () => { await pg.waitForLoadState('networkidle'); await sleep(900); };

  /* ---------------------------------------------------------------- S1: blank first render, then Details edit + reload + legacy autosave shape */
  await pg.goto(`${BASE}/app/report/details`);
  await settle();
  check((await autosave()) === null, 'S1 a fresh browser starts with NO autosave (no fixture data)');
  check(!(await pg.locator('body').innerText()).includes('Example Client'), 'S1 blank report shows no fixture strings');
  await pg.locator('#rd-client').fill('Phase5 Check Client');
  await sleep(1200); // autosave debounce 500 ms
  let saved = await autosave();
  check(!!saved && saved.version === 1 && saved.meta?.client === 'Phase5 Check Client', 'S1 autosave has the legacy shape {version:1, meta.client}');
  check(Array.isArray(saved?.findings) && saved.findings.length === 0, `S1 autosave has findings[] (the legacy reader treats a missing formDraft as none) keys=${Object.keys(saved ?? {}).join(',')}`);
  await pg.reload();
  await settle();
  check((await pg.locator('#rd-client').inputValue()) === 'Phase5 Check Client', 'S1 the edit survives a reload');
  await shot('s1-details');

  /* ---------------------------------------------------------------- S5: a 7-finding report restored from a legacy-shaped autosave */
  await pg.evaluate((snap) => localStorage.setItem('cspm_report_autosave', JSON.stringify(snap)), AUTOSAVE);
  await pg.goto(`${BASE}/app/report/findings`);
  await settle();
  await pg.keyboard.press('Escape'); // the autosave's formDraft reopened the edit drawer: close it
  await sleep(600);
  const discard = pg.locator('[role="alertdialog"], [role="dialog"]').getByRole('button', { name: /leave without saving/i });
  if (await pg.locator('[role="dialog"]').count()) { await shot('s5-after-escape'); if (await discard.count()) await discard.first().click(); await sleep(600); }
  const rows = await pg.getByRole('row').count();
  check(rows >= 7, `S5 the legacy autosave restores into the findings list (${rows} rows incl. header)`);
  check(/CSPM-007/.test(await pg.locator('body').innerText()), 'S5 findings are the autosaved ones');
  await shot('s5-findings');

  /* ---------------------------------------------------------------- S10: the LEGACY app on / reads the autosave written by the new UI */
  const legacy = await ctx.newPage();
  const legacyErrors = [];
  legacy.on('pageerror', (e) => legacyErrors.push(String(e)));
  await legacy.goto(`${BASE}/`);
  await legacy.waitForLoadState('networkidle');
  await sleep(1200);
  const legacyClient = await legacy.evaluate(() => document.getElementById('report-client')?.value ?? null);
  console.log('     legacy title:', await legacy.title(), '| autosave still:', JSON.stringify(await legacy.evaluate(() => (localStorage.getItem('cspm_report_autosave') || '').slice(0, 120))));
  check(legacyClient === AUTOSAVE.meta.client, `S10 the legacy app restored the client from the shared autosave (${legacyClient})`);
  check(legacyErrors.length === 0, 'S10 legacy page has no script errors');
  await legacy.close();


  // choose the product as the report target (Details) so memory writes have a product
  await pg.goto(`${BASE}/app/report/details`);
  await settle();
  const picker = pg.getByLabel('Product', { exact: true });
  if (await picker.count()) {
    await picker.first().click();
    await pg.getByRole('option', { name: new RegExp(product.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')) }).first().click().catch(() => undefined);
  }
  await sleep(800);
  const ctxSidecar = await pg.evaluate(() => localStorage.getItem('cspm2_report_ctx'));
  console.log('     sidecar:', (ctxSidecar ?? '').slice(0, 200));
  const sc = ctxSidecar ? JSON.parse(ctxSidecar) : null;
  const pickedId = sc?.productId ?? sc?.ctx?.productId ?? null;
  check(!!pickedId, `S5 the product picker sets the report target in the sidecar (${pickedId})`);
  const productId2 = pickedId ?? productId;
  await shot('s5-details-picker');

  /* ---------------------------------------------------------------- S5b: exclude a finding -> product memory + audit */
  await pg.goto(`${BASE}/app/report/findings`);
  await settle();
  const auditBefore = (await api('/api/admin/audit-log?page_size=1')).total ?? 0;
  await pg.getByRole('row', { name: /CSPM-007/ }).first().click();
  await sleep(400);
  await pg.keyboard.press('d');
  await sleep(500);
  await shot('s5-dismiss-menu');
  const dialogOrMenu = await pg.locator('[role="menu"], [role="dialog"]').count();
  check(dialogOrMenu > 0, 'S5 the D shortcut opens the dismiss menu / dialog');
  // pick "Exclude" (the primary action) when a menu is shown
  const excludeItem = pg.getByRole('menuitem', { name: /^Exclude/ });
  if (await excludeItem.count()) await excludeItem.first().click();
  await sleep(500);
  const reason = pg.locator('[role="dialog"] textarea');
  if (await reason.count()) {
    await reason.first().fill('Phase 5 live check reason');
    await pg.locator('[role="dialog"]').getByRole('button', { name: /^(Exclude|Confirm|Save)/ }).last().click();
  }
  await sleep(2500);
  await shot('s5-after-exclude');
  const mem = await api(`/api/products/${productId2}/memory`);
  const entriesRaw = Array.isArray(mem) ? mem : (mem.entries ?? mem.memory ?? mem.items ?? []);
  const entries = Array.isArray(entriesRaw) ? entriesRaw : Object.values(entriesRaw).flat();
  console.log('     memory:', JSON.stringify(mem).slice(0, 300));
  console.log('     memory shape:', Array.isArray(mem) ? 'array' : Object.keys(mem).join(','));
  check(entries.some((e) => JSON.stringify(e).includes('Phase 5 live check reason')), `S5 product memory got THIS exclusion with its reason (${entries.length} entries)`);
  const audit = await api('/api/admin/audit-log?page_size=50');
  const events = audit.items ?? [];
  check((audit.total ?? 0) > auditBefore && events.some((e) => e.action === 'exception.add'), `S5 the audit log grew (${auditBefore} -> ${audit.total}) and has exception.add`);
  const afterSave = await autosave();
  check(afterSave?.findings?.find((f) => f.id === 'CSPM-007')?.exception?.active === true, 'S5 the autosave records the exception (legacy shape)');

  /* ---------------------------------------------------------------- S7: save the report as a draft version (two-call flow) */
  await pg.goto(`${BASE}/app/report/export`);
  await settle();
  await shot('s7-export');
  await pg.getByRole('button', { name: /Save as product version/ }).click();
  await sleep(1200);
  await shot('s7-version-card');
  const verList = async () => { const v = await api(`/api/products/${productId2}/versions`); return Array.isArray(v) ? v : (v.versions ?? v.items ?? []); };
  const before = await verList();
  await pg.getByRole('button', { name: /^Save draft/ }).click();
  await sleep(2500);
  await shot('s7-after-save-draft');
  const afterDraft = await verList();
  const draft = afterDraft.find((v) => !before.some((b) => b.version === v.version));
  check(!!draft && draft.status === 'draft', `S7 saving created a DRAFT version (${draft?.version})`);
  if (draft) {
    const detail = await api(`/api/products/${productId2}/versions/${draft.version}`);
    const snap = detail.snapshot ?? detail;
    const fs0 = snap.findings ?? [];
    check(fs0.length === 7, `S7 the stored version has the 7 findings (${fs0.length})`);
    check(!('formDraft' in snap) || snap.formDraft == null, 'S7 no formDraft in the stored version');
    check(!fs0.some((f) => 'notes' in f || 'uid' in f), 'S7 no notes/uid in the stored findings');
    check(fs0.some((f) => f.exception?.active === true), 'S7 the exception state is stored (legacy shape)');
  }
  const publishBtn = pg.getByRole('button', { name: /^Publish/ });
  check((await publishBtn.count()) > 0, 'S7 after the draft is saved the card offers Publish (separate step)');
  if (await publishBtn.count()) {
    await publishBtn.first().click();
    await sleep(500);
    const confirmBtn = pg.locator('[role="alertdialog"], [role="dialog"]').getByRole('button', { name: /^Publish/ });
    if (await confirmBtn.count()) await confirmBtn.first().click();
    await sleep(2500);
    await shot('s7-after-publish');
    const afterPub = await verList();
    check(afterPub.find((v) => v.version === draft?.version)?.status === 'published', 'S7 the draft is published after the confirmed second step');
  }

  /* ---------------------------------------------------------------- S8: load the published version back into the report (Versions tab) */
  await pg.evaluate(() => { const v = JSON.parse(localStorage.getItem('cspm_report_autosave')); v.meta.client = 'Edited After Save'; localStorage.setItem('cspm_report_autosave', JSON.stringify(v)); });
  await pg.goto(`${BASE}/app/products/${productId2}/versions`);
  await settle();
  await shot('s8-versions');
  const moreBtn = pg.getByRole('button', { name: /^Load v1\.1 into/ });
  if (await moreBtn.count()) {
    await moreBtn.first().click();
    await sleep(800);
    await shot('s8-guard');
    const guard = pg.locator('[role="alertdialog"], [role="dialog"]');
    check((await guard.count()) > 0, 'S8 loading over an edited report asks first (replace guard)');
    if (await guard.count()) await guard.getByRole('button', { name: /load|replace|continue|yes/i }).last().click();
    await sleep(2500);
    const reloaded = await autosave();
    check(reloaded?.meta?.client === AUTOSAVE.meta.client, `S8 the version is loaded into the working report (${reloaded?.meta?.client})`);
  } else {
    check(false, 'S8 could not find the row menu of version 1.1');
  }

  /* ---------------------------------------------------------------- accessibility: axe on the four steps with the real report loaded */
  for (const [name, route] of [['details', 'report/details'], ['findings', 'report/findings'], ['review', 'report/review'], ['export', 'report/export']]) {
    await pg.goto(`${BASE}/app/${route}`);
    await settle();
    await pg.keyboard.press('Escape');
    await sleep(300);
    const res = await new AxeBuilder({ page: pg }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const bad = res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    check(bad.length === 0, `axe ${name}: 0 serious/critical${bad.length ? ' -> ' + bad.map((v) => `${v.id}(${v.nodes.length})`).join(', ') : ''}`);
  }

  /* ---------------------------------------------------------------- Hebrew / RTL: the four steps load the same report, rtl, axe clean */
  await pg.evaluate(() => localStorage.setItem('cspm2_lang', 'he'));
  for (const [name, route] of [['details', 'report/details'], ['findings', 'report/findings'], ['review', 'report/review'], ['export', 'report/export']]) {
    await pg.goto(`${BASE}/app/${route}`);
    await settle();
    await pg.keyboard.press('Escape');
    await sleep(300);
    check((await pg.evaluate(() => document.documentElement.dir)) === 'rtl', `he ${name}: rtl`);
    const res = await new AxeBuilder({ page: pg }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const bad = res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    check(bad.length === 0, `he axe ${name}: 0 serious/critical${bad.length ? ' -> ' + bad.map((v) => `${v.id}(${v.nodes.length})`).join(', ') : ''}`);
    if (name === 'findings') await shot('he-findings');
  }

  const real = errors.filter((e) => !/favicon|Download the React DevTools/.test(e));
  check(real.length === 0, `no console errors${real.length ? ' -> ' + real.slice(0, 3).join(' | ').slice(0, 400) : ''}`);
  await ctx.close();
} catch (e) {
  console.error(String(e instanceof Error ? e.stack : e));
  failed += 1;
} finally {
  await cleanup();
}
console.log(`\nscreenshots (may show real data from the copy; do not commit): ${out}\n${failed} check(s) failed`);
process.exit(failed ? 1 : 0);

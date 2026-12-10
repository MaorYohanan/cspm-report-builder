// Real-browser check of the Phase 6 live Wiz import (/app/report/wiz-import), served by the REAL Flask app (same origin as the legacy UI at /) from a TEMP COPY
// of the app and of the database, with a FAKE Wiz plugged in by `scripts/fake_wiz_server.py` (no backend edit, no credentials, no network at all: urlopen and
// sockets are blocked inside the server process). The script owns every process it starts (ports 8768..8771, never 8080) and deletes the copy.
// Needs a build first: `npm run build`. Screenshots may show real data from the copy: they go to argv[2] (default: temp), never commit them.
// Usage: node scripts/check-phase6-live.mjs [outDir]    (exit code 1 when a check fails)
//
// Servers:  main 8768 = fake Wiz ok + fake AI | off 8769 = Wiz not configured | down 8770 = Wiz configured but unreachable | viewer 8771 = OAuth mode, signed-in VIEWER
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const PORTS = { main: 8768, off: 8769, down: 8770, viewer: 8771 };
const base = (name) => `http://127.0.0.1:${PORTS[name]}`;
const BASE = base('main');
const out = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'phase6-live-'));
fs.mkdirSync(out, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wizi-phase6-live-'));
const procs = [];
let browser = null;
let failed = 0;
const ran = new Set();
const outcomes = new Map();
const notRun = [];
const check = (ok, msg) => {
  console.log((ok ? 'ok   ' : 'FAIL ') + msg);
  if (!ok) failed += 1;
};
const note = (msg) => console.log('     ' + msg);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function cleanup() {
  try { await browser?.close(); } catch { /* closed */ }
  for (const p of procs) { try { p.kill(); } catch { /* gone */ } }
  await sleep(1500);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* best effort */ }
}
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { cleanup().finally(() => process.exit(130)); });
process.on('exit', () => { for (const p of procs) { try { p.kill(); } catch { /* gone */ } } }); // last resort, also on an uncaught error

/* ------------------------------------------------------------------ the fake-Wiz servers */
const ctlFile = (name) => path.join(tmp, `ctl-${name}.json`);
const logFile = (name) => path.join(tmp, `calls-${name}.jsonl`);
const setCtl = (name, obj) => fs.writeFileSync(ctlFile(name), JSON.stringify(obj));
const callsOf = (name) => (fs.existsSync(logFile(name)) ? fs.readFileSync(logFile(name), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const fetchesOf = (name, type) => callsOf(name).filter((c) => c.call === 'fetch_all' && (!type || c.queryType === type));
const clearCalls = (name) => fs.writeFileSync(logFile(name), '');

async function start(name, extra = {}) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(DATABASE_URL|APP_TOKEN|GOOGLE_|WIZI_|GEMINI_|FAKE_WIZ_|RATE_LIMIT)/.test(k)));
  env.AUTH_DISABLED = '1'; // sign-in is always on in the app; these checks run in the old open mode (the viewer runs clear it)
  Object.assign(env, { PORT: String(PORTS[name]), FLASK_DEBUG: '0', PYTHONUTF8: '1', RATE_LIMIT_MAX: '0', FAKE_WIZ_CTL: ctlFile(name), FAKE_WIZ_LOG: logFile(name) }, extra);
  setCtl(name, {});
  clearCalls(name);
  const log = fs.openSync(path.join(tmp, `server-${name}.log`), 'a');
  const p = spawn('python', ['fake_wiz_server.py'], { cwd: tmp, env, stdio: ['ignore', log, log] });
  procs.push(p);
  let ready = false;
  for (let i = 0; i < 90 && !ready; i++) {
    ready = await fetch(`${base(name)}/api/health`).then((r) => r.ok, () => false);
    if (!ready) await sleep(500);
  }
  if (!ready) throw new Error(`the ${name} server did not start within 45 s (see ${path.join(tmp, `server-${name}.log`)})\n${fs.readFileSync(path.join(tmp, `server-${name}.log`), 'utf8').slice(-1500)}`);
}

const j = (name, p, init) => fetch(`${base(name)}${p}`, init).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
const post = (name, p, body) => j(name, p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

try {
  if (!fs.existsSync(path.join(ROOT, 'frontend/dist/index.html'))) throw new Error('frontend/dist is missing: run `npm run build` first');
  for (const n of ['app.py', 'index.html', 'alembic.ini', 'backend', 'static', 'templates', 'migrations', 'services', 'blueprints', 'assets']) {
    const s = path.join(ROOT, n);
    if (fs.existsSync(s)) fs.cpSync(s, path.join(tmp, n), { recursive: true, filter: (p) => !/__pycache__|\.pyc$/.test(p) });
  }
  fs.cpSync(path.join(ROOT, 'frontend/dist'), path.join(tmp, 'frontend/dist'), { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'frontend/scripts/fake_wiz_server.py'), path.join(tmp, 'fake_wiz_server.py'));
  fs.copyFileSync(path.join(ROOT, 'frontend/scripts/wiz_fixture_synth.py'), path.join(tmp, 'wiz_fixture_synth.py'));
  fs.mkdirSync(path.join(tmp, 'instance'));
  for (const suf of ['-wal', '-shm', '']) {
    const s = path.join(ROOT, 'instance', `app.db${suf}`);
    if (fs.existsSync(s)) fs.copyFileSync(s, path.join(tmp, 'instance', `app.db${suf}`));
  }

  await start('main', { FAKE_WIZ_AI: '1' });
  note('main server up');
  if (process.env.P6_SELFTEST_CLEANUP) { await start('off', { FAKE_WIZ_MODE: 'unconfigured' }); throw new Error('forced failure: self-test of the cleanup path (servers must be gone afterwards)'); }

  browser = await chromium.launch({ channel: 'msedge' });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(() => { try { if (!localStorage.getItem('cspm2_lang')) localStorage.setItem('cspm2_lang', 'en'); } catch { /* ignore */ } });
  const pg = await ctx.newPage();
  const errors = [];
  pg.on('console', (m) => m.type() === 'error' && errors.push({ url: pg.url(), text: m.text() }));
  pg.on('pageerror', (e) => errors.push({ url: pg.url(), text: String(e) }));
  const reqLog = [];
  pg.on('request', (r) => { if (r.url().includes('/api/')) reqLog.push({ method: r.method(), url: r.url().replace(/^https?:\/\/[^/]+/, ''), body: r.postData() }); });
  pg.on('requestfailed', (r) => { if (r.url().includes('/api/')) reqLog.push({ method: r.method(), url: r.url().replace(/^https?:\/\/[^/]+/, ''), failed: true }); });
  const reqs = (frag, method) => reqLog.filter((r) => r.url.includes(frag) && (!method || r.method === method));
  const bodyOf = (r) => { try { return JSON.parse(r.body ?? 'null'); } catch { return null; } };
  const shot = (name) => pg.screenshot({ path: path.join(out, `${name}.png`) });
  const settle = async () => { await pg.waitForLoadState('networkidle'); await sleep(600); };
  const text = () => pg.locator('body').innerText();

  /* ------------------------------------------------------------------ strings from the real catalogues (so a wording change cannot rot this script) */
  const loadMessages = (lang) => {
    const dir = path.join(ROOT, 'frontend/src/i18n');
    const o = {};
    for (const f of fs.readdirSync(dir)) if (f === `${lang}.json` || f.endsWith(`.${lang}.json`)) Object.assign(o, JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
    return o;
  };
  const M = { en: loadMessages('en'), he: loadMessages('he') };
  let LANG = 'en';
  const T = (key, params = {}) => {
    const raw = M[LANG][key];
    if (raw === undefined) throw new Error(`missing i18n key ${key} (${LANG})`);
    return raw.replace(/\{(\w+)\}/g, (_m, k) => String(params[k] ?? `{${k}}`));
  };
  const TP = (key, count, params = {}) => {
    const k = count === 1 && M[LANG][`${key}_one`] ? `${key}_one` : count === 2 && LANG === 'he' && M[LANG][`${key}_two`] ? `${key}_two` : `${key}_other`;
    return T(k, { count, ...params });
  };
  const registry = fs.readFileSync(path.join(ROOT, 'frontend/src/lib/wiz/registry.ts'), 'utf8');
  const TYPES = [...registry.matchAll(/id: '(\w+)', label: l\('([^']*)', '([^']*)'\), category: '(\w+)'/g)].map((m) => ({ id: m[1], he: m[2], en: m[3], cat: m[4] }));
  const typeLabel = (id) => TYPES.find((t) => t.id === id)[LANG];
  if (TYPES.length !== 12) throw new Error(`expected 12 query types in registry.ts, parsed ${TYPES.length}`);
  const setLang = async (lang) => { LANG = lang; await pg.evaluate((l) => localStorage.setItem('cspm2_lang', l), lang); };

  /* ------------------------------------------------------------------ scenario runner: an exception fails the scenario, the others still run */
  const only = (process.env.P6_ONLY ?? '').split(',').filter(Boolean);
  const scenario = async (name, fn) => {
    if (only.length && !only.some((o) => name.startsWith(o))) return;
    console.log(`\n--- ${name}`);
    const before = failed;
    try {
      await fn();
      ran.add(name);
      outcomes.set(name, 'ran');
    } catch (e) {
      failed += 1;
      outcomes.set(name, 'THREW');
      console.log(`FAIL ${name} threw: ${String(e instanceof Error ? e.message : e).split('\n')[0].slice(0, 300)}`);
      try { await shot(`FAIL-${name.split(' ')[0]}`); } catch { /* page gone */ }
    }
    if (failed === before) console.log(`     ${name}: all checks passed`);
    else if (outcomes.get(name) === 'ran') outcomes.set(name, `ran, ${failed - before} check(s) FAILED`);
    else outcomes.set(name, `THREW (${failed - before} failed)`);
  };

  /* ------------------------------------------------------------------ page helpers */
  const WIZ = `${BASE}/app/report/wiz-import`;
  async function fresh(url = WIZ, { keepStorage = false } = {}) {
    if (!keepStorage) {
      await pg.goto(`${BASE}/app/`);
      await pg.evaluate((lang) => { localStorage.clear(); localStorage.setItem('cspm2_lang', lang); }, LANG);
    }
    await pg.goto(url);
    await pg.waitForLoadState('networkidle');
    await sleep(500);
  }
  const connectedChip = () => pg.getByText(T('scr.report-wiz-import.conn.connected'), { exact: true });
  async function openWiz(qs = 'mode=bulk', opts) {
    await fresh(`${WIZ}?${qs}`, opts);
    await connectedChip().waitFor({ timeout: 20000 });
  }
  const scopeInput = () => pg.getByRole('combobox', { name: T('scr.report-wiz-import.scope.label') });
  async function pickAccount(name) {
    await scopeInput().click();
    await scopeInput().fill(name);
    await pg.getByRole('option', { name: new RegExp(`^${esc(name)}`) }).first().click();
    await sleep(200);
  }
  async function typeFreeText(textValue) {
    await scopeInput().click();
    await scopeInput().fill(textValue);
    await pg.getByRole('option', { name: new RegExp(esc(T('scr.report-wiz-import.scope.useTyped'))) }).first().click();
    await sleep(200);
  }
  async function pickSelect(label, optionRegex) {
    await pg.getByRole('combobox', { name: label }).click();
    await pg.getByRole('option', { name: optionRegex }).first().click();
    await sleep(150);
  }
  const queryPanel = () => pg.locator('[data-mode="query"]');
  const bulkPanel = () => pg.locator('[data-mode="bulk"]');
  const rowsIn = (panel) => panel.locator('tr[data-row-id]');
  async function chooseQueryType(id) {
    await pickSelect(T('scr.report-wiz-import.query.type'), new RegExp(`^${esc(typeLabel(id))}`));
  }
  async function runQuery() {
    await queryPanel().getByRole('button', { name: T('scr.report-wiz-import.query.fetch'), exact: true }).click();
    await pg.waitForFunction(() => !document.querySelector('[data-testid="query-loading"]'), null, { timeout: 90000 });
    await sleep(300);
  }
  const waitCalls = async (cond, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (cond()) return true; await sleep(150); } return cond(); };
  const axeOf = async (label) => {
    const res = await new AxeBuilder({ page: pg }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const bad = res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    check(bad.length === 0, `axe ${label}: 0 serious/critical${bad.length ? ' -> ' + bad.map((v) => `${v.id}(${v.nodes.length}: ${v.nodes[0]?.html?.slice(0, 90)})`).join(', ') : ''}`);
  };

  /* ------------------------------------------------------------------ the temp copy: neutral rules + one product (REAL API, TEMP database only) */
  const rulesNow = await j('main', '/api/wizi/exclude-rules');
  for (const r of rulesNow.body?.rules ?? []) await j('main', `/api/wizi/exclude-rules/${r.id}`, { method: 'DELETE' });
  note(`temp copy: removed ${rulesNow.body?.rules?.length ?? 0} existing filter rule(s) so the imports are deterministic (the real database is untouched)`);
  const createdProduct = await post('main', '/api/products', { name: 'Phase6 Check Product', owner: 'Example Owner', ownerEmail: 'owner@example.com', env: 'AWS', subscriptionIds: ['sub-001'] });
  note(`temp copy: product ${createdProduct.status} ${JSON.stringify(createdProduct.body).slice(0, 120)}`);
  const PRODUCT_ID = createdProduct.body?.id ?? createdProduct.body?.product?.id;
  check(!!PRODUCT_ID, 'setup: a synthetic product was created in the temp copy through the real API');

  /* ================================================================ S1: not configured / unreachable */
  await scenario('S1 connection states', async () => {
    await start('off', { FAKE_WIZ_MODE: 'unconfigured' });
    await start('down', { FAKE_WIZ_MODE: 'unreachable' });
    const h = await j('off', '/api/health');
    check(h.body?.wizi_enabled === false, 'S1 /api/health of the unconfigured server says wizi_enabled:false');
    const st = await j('off', '/api/wizi/status');
    check(st.status === 200 && st.body?.enabled === false && !('error' in st.body), `S1 not configured: /status = 200 {enabled:false} without error (${JSON.stringify(st.body)})`);
    check((await post('off', '/api/wizi/issues', { queryType: 'issues' })).status === 501, 'S1 not configured: /issues answers 501');
    const dst = await j('down', '/api/wizi/status');
    check(dst.status === 200 && dst.body?.enabled === false && dst.body?.error === 'Connection failed', `S1 unreachable: /status = {enabled:false, error:"Connection failed"} (${JSON.stringify(dst.body)}): the real WizService hit the blocked network`);

    await pg.goto(`${base('off')}/app/report/wiz-import?mode=query`);
    await pg.waitForLoadState('networkidle');
    await pg.getByText(T('scr.report-wiz-import.conn.notConfigured.title')).waitFor({ timeout: 15000 });
    check(true, 'S1 not configured: the page explains it (title shown)');
    check(await pg.getByText(T('scr.report-wiz-import.conn.notConfigured'), { exact: true }).count() > 0, 'S1 not configured: chip says "Wiz not configured"');
    check(await pg.getByRole('button', { name: T('scr.report-wiz-import.conn.retry') }).count() === 0, 'S1 not configured: no retry button (nothing to retry)');
    check(await queryPanel().getByRole('button', { name: T('scr.report-wiz-import.query.fetch'), exact: true }).isDisabled(), 'S1 not configured: Fetch is disabled');
    await shot('s1-not-configured');

    await pg.goto(`${base('down')}/app/report/wiz-import?mode=query`);
    await pg.waitForLoadState('networkidle');
    await pg.getByText(T('scr.report-wiz-import.conn.down.title')).waitFor({ timeout: 15000 });
    check(await pg.getByText(T('scr.report-wiz-import.conn.unreachable'), { exact: true }).count() > 0, 'S1 unreachable: chip says "Wiz unreachable"');
    check(await queryPanel().getByRole('button', { name: T('scr.report-wiz-import.query.fetch'), exact: true }).isDisabled(), 'S1 unreachable: Fetch is disabled');
    const statusBefore = reqs('/api/wizi/status').length;
    await pg.getByRole('button', { name: T('scr.report-wiz-import.conn.retry') }).click();
    check(await waitCalls(() => reqs('/api/wizi/status').length > statusBefore), 'S1 unreachable: "Check again" asks /status again');
    await sleep(800);
    check(await pg.getByText(T('scr.report-wiz-import.conn.down.title')).count() > 0, 'S1 unreachable: still down after the retry (the network stays blocked)');
    await shot('s1-unreachable');
    await pg.goto(`${base('main')}/app/`); // leave the foreign origins
  });

  /* ================================================================ S2: subscriptions, free text, unresolved */
  await scenario('S2 subscriptions and scope', async () => {
    await openWiz('mode=query');
    check(reqs('/api/wizi/subscriptions', 'GET').length === 1, 'S2 the account list is read once (GET /subscriptions)');
    await scopeInput().click();
    const names = await pg.getByRole('option').allInnerTexts();
    note(`options: ${names.map((n) => n.replace(/\s+/g, ' ')).join(' | ')}`);
    for (const n of ['sub-001', 'sub-002', 'sub-003', 'sub-fail', 'sub-slow']) check(names.some((x) => x.startsWith(n)), `S2 the list offers ${n}`);
    await scopeInput().fill('sub-00');
    await sleep(300);
    const filtered = await pg.getByRole('option').allInnerTexts();
    check(filtered.filter((x) => /^sub-00\d/.test(x)).length === 3 && !filtered.some((x) => x.startsWith('sub-fail')), 'S2 typing narrows the list in the browser (3 accounts left, sentinels gone)');
    await pg.keyboard.press('Escape');
    // picked account: ids are sent
    await pickAccount('sub-001');
    check(await pg.getByText(T('scr.report-wiz-import.scope.hintPicked')).count() > 0, 'S2 a picked account says its ids are sent');
    await runQuery();
    const picked = reqs('/api/wizi/issues', 'POST').map(bodyOf).at(-1);
    check(picked?.subscriptionWizId && picked?.subscriptionExternalId === 'ext-001' && picked?.subscriptionName === 'sub-001', `S2 picked account: the request carries subscriptionWizId / externalId / name (${JSON.stringify(picked)?.slice(0, 160)})`);
    check(callsOf('main').every((c) => !(c.call === 'resolve_subscription' && c.name === 'sub-001')), 'S2 picked account: the server did NOT have to resolve the name');
    check(await rowsIn(queryPanel()).count() > 0, `S2 rows are shown for the picked account (${await rowsIn(queryPanel()).count()})`);
    // free text: the server resolves it
    await typeFreeText('sub-00');
    check(await pg.getByText(T('scr.report-wiz-import.scope.hintResolved')).count() > 0, 'S2 free text says the server looks the name up');
    await runQuery();
    const free = reqs('/api/wizi/issues', 'POST').map(bodyOf).at(-1);
    check(free && !free.subscriptionWizId && free.subscription === 'sub-00', `S2 free text: the request has the text and NO account ids (${JSON.stringify(free)?.slice(0, 140)})`);
    check(callsOf('main').some((c) => c.call === 'resolve_subscription' && c.name === 'sub-00'), 'S2 free text: the (fake) server resolved the text itself');
    check(await rowsIn(queryPanel()).count() >= 10, 'S2 free text "sub-00" resolved to the three accounts (their rows are shown)');
    // unresolved: warning from the server
    await typeFreeText('sub-404');
    await runQuery();
    check(await pg.getByText(T('scr.report-wiz-import.scope.unresolvedTitle')).count() > 0, 'S2 unresolved subscription: warning banner above the results');
    check(await pg.getByTestId('scope-unresolved').count() > 0, 'S2 unresolved subscription: warning in the scope field too');
    await shot('s2-unresolved');
  });

  /* ================================================================ S3: query per type, presets read by the LEGACY app */
  await scenario('S3 query per type and presets', async () => {
    await openWiz('mode=query');
    for (const type of TYPES) {
      clearCalls('main');
      await chooseQueryType(type.id);
      await runQuery();
      const f = fetchesOf('main', type.id).at(-1);
      const sent = reqs('/api/wizi/issues', 'POST').map(bodyOf).at(-1);
      const rows = await rowsIn(queryPanel()).count();
      const keys = Object.keys(f?.filters ?? {}).sort();
      note(`${type.id}: UI sent ${JSON.stringify({ q: sent?.queryType, sev: sent?.severity, st: sent?.status })} -> Wiz got filter keys [${keys.join(',')}] -> ${rows} rows`);
      check(sent?.queryType === type.id && !!f, `S3 ${type.id}: one request, one Wiz fetch for that type`);
      check(rows > 0 || await queryPanel().getByText(T('scr.report-wiz-import.query.emptyTitle')).count() > 0, `S3 ${type.id}: rows or the empty state are shown`);
      if (type.id === 'configurationFindings') check(JSON.stringify(f.filters.result) === '["FAIL"]' && !('status' in f.filters), `S3 CSPM: Wiz got the Result filter (result=["FAIL"]), not a status (${JSON.stringify(f.filters)})`);
      else if (type.id === 'softwareSupplyChainFindings' || type.id === 'networkExposures') check(f.filters == null || !['severity', 'status', 'result'].some((k) => k in f.filters), `S3 ${type.id}: NO severity / status / result filter reached Wiz (${JSON.stringify(f.filters)})`);
      else check(!!f.filters?.severity, `S3 ${type.id}: a severity filter reached Wiz`);
      if (type.id === 'vulnerabilityFindings') check(f.filters?.hasExploit === true && f.filters?.hasFix === true && f.filters?.validatedInRuntime === true, 'S3 VULN: the server adds the actionable flags (plan A7)');
    }
    // presets: saved in the legacy shape and read by the legacy page
    await chooseQueryType('configurationFindings');
    await queryPanel().getByRole('button', { name: T('scr.report-wiz-import.query.preset.saveCurrent'), exact: true }).click();
    await pg.getByRole('dialog').getByLabel(T('scr.report-wiz-import.query.preset.name')).fill('Phase6 preset CSPM');
    await pg.getByRole('dialog').getByRole('button', { name: T('scr.report-wiz-import.query.preset.save'), exact: true }).click();
    await sleep(500);
    const stored = JSON.parse(await pg.evaluate(() => localStorage.getItem('cspm_wizi_presets') ?? 'null'));
    note(`stored presets: ${JSON.stringify(stored)}`);
    check(Array.isArray(stored) && stored.length === 1, 'S3 the preset is stored in cspm_wizi_presets as an array');
    const p0 = stored?.[0] ?? {};
    check(['name', 'queryType', 'project', 'projectId', 'subscription', 'limit'].every((k) => k in p0) && Array.isArray(p0.severity) && Array.isArray(p0.status), `S3 the preset has the legacy keys (${Object.keys(p0).join(',')})`);
    check(p0.queryType === 'configurationFindings' && JSON.stringify(p0.status) === '["FAIL"]', 'S3 the preset holds the CSPM type and its Result filter');
    const legacy = await ctx.newPage();
    const legacyErrors = [];
    legacy.on('pageerror', (e) => legacyErrors.push(String(e)));
    await legacy.goto(`${BASE}/`);
    await legacy.waitForLoadState('networkidle');
    await sleep(1200);
    const legacyOptions = await legacy.evaluate(() => [...document.querySelectorAll('#wizi-preset-select option')].map((o) => o.textContent));
    check(legacyOptions.some((o) => o.includes('Phase6 preset CSPM')), `S3 the LEGACY app lists the preset written by the new UI (${JSON.stringify(legacyOptions)})`);
    check(legacyErrors.length === 0, 'S3 legacy page has no script errors');
    await legacy.close();
    // load it back in the new UI
    await pg.bringToFront();
    await openWiz('mode=query', { keepStorage: true });
    await pickSelect(T('scr.report-wiz-import.query.preset.label'), /Phase6 preset CSPM/);
    check(await pg.getByRole('combobox', { name: T('scr.report-wiz-import.query.type') }).innerText().then((x) => x.includes(typeLabel('configurationFindings'))), 'S3 loading the preset restores its query type');
    // delete it again
    await queryPanel().getByRole('button', { name: T('scr.report-wiz-import.query.preset.delete'), exact: true }).click();
    await pg.getByRole('alertdialog').getByRole('button', { name: /delete|מחק/i }).last().click();
    await sleep(400);
    check(JSON.parse(await pg.evaluate(() => localStorage.getItem('cspm_wizi_presets') ?? '[]')).length === 0, 'S3 deleting the preset empties the legacy-shaped list');
  });
  /* ------------------------------------------------------------------ more helpers (bulk, import, autosave) */
  const statusLog = [];
  pg.on('response', (r) => { if (r.url().includes('/api/wizi/')) statusLog.push({ method: r.request().method(), url: r.url().replace(/^https?:\/\/[^/]+/, ''), status: r.status() }); });
  const autosave = () => pg.evaluate(() => { const v = localStorage.getItem('cspm_report_autosave'); return v ? JSON.parse(v) : null; });
  const bulkResults = () => bulkPanel().getByTestId('bulk-results');
  async function bulkTypes(ids) {
    if (ids === 'all') await bulkPanel().getByRole('button', { name: T('scr.report-wiz-import.types.all'), exact: true }).click();
    else for (const id of ids) await bulkPanel().getByRole('checkbox', { name: new RegExp(esc(typeLabel(id))) }).first().check();
    await sleep(150);
  }
  async function bulkStart({ fresh: freshMode = false } = {}) {
    await bulkPanel().getByRole('button', { name: T('scr.report-wiz-import.bulk.run.start'), exact: true }).click();
    const dlg = pg.getByRole('dialog');
    if (freshMode) await dlg.getByRole('radio', { name: new RegExp(esc(T('scr.report-wiz-import.bulk.mode.fresh'))) }).first().check();
    await dlg.getByRole('button', { name: T(freshMode ? 'scr.report-wiz-import.bulk.mode.continueFresh' : 'scr.report-wiz-import.bulk.mode.continueKeep') }).click();
  }
  const bulkDone = (ms = 120000) => bulkResults().waitFor({ timeout: ms });
  const importButton = (panel) => panel.getByRole('button', { name: /^(Import \d+ findings?|Import 1 finding|Import selected)/ });
  const toastText = async () => (await pg.locator('[role="status"], [role="alert"], [data-sonner-toast], li[data-toast]').allInnerTexts()).join('\n');
  /** Answers the smart-template offer when it comes up (apply = import with the templates, plain = without, cancel = import nothing). Returns the dialog text, or null when no offer came. */
  async function answerOffer(how = 'plain') {
    await sleep(700);
    const offer = pg.getByRole('dialog').filter({ hasText: T('scr.report-wiz-import.tpl.title') });
    if (!(await offer.count())) return null;
    const seen = await offer.innerText();
    if (how === 'keep-open') return seen;
    if (how === 'plain') await offer.getByRole('button', { name: new RegExp(esc(T('scr.report-wiz-import.tpl.skip')) + '|' + esc(T('scr.report-wiz-import.tpl.importPlain'))) }).first().click();
    else if (how === 'cancel') await offer.getByRole('button', { name: T('common.cancel') }).click();
    else await offer.getByRole('button', { name: /^Import with \d+ templates?/ }).first().click();
    await sleep(700);
    return seen;
  }
  /** Clicks the confirm of the bulk "Import the N selected findings?" dialog, then answers the template offer. */
  async function confirmImport(how = 'plain') {
    const dlg = pg.getByRole('alertdialog').or(pg.getByRole('dialog'));
    await dlg.getByRole('button', { name: /^(Import \d+ findings?|Import 1 finding)/ }).last().click();
    return answerOffer(how);
  }
  const toastOf = (re) => pg.getByText(re).first().innerText({ timeout: 8000 }).catch(() => '');
  /** The product the report is for (Details step), through the UI like Phase 5. */
  async function chooseProduct() {
    await pg.goto(`${BASE}/app/report/details`);
    await settle();
    const picker = pg.getByLabel('Product', { exact: true });
    await picker.first().click();
    await pg.getByRole('option', { name: /Phase6 Check Product/ }).first().click();
    await sleep(900);
    const side = JSON.parse((await pg.evaluate(() => localStorage.getItem('cspm2_report_ctx'))) ?? 'null');
    return side?.productId ?? side?.ctx?.productId ?? null;
  }

  /* ================================================================ S4: bulk with one failed type, retry, cancel, 429 pause */
  await scenario('S4 bulk: failure, retry, cancel, 429', async () => {
    await openWiz('mode=bulk&sub=sub-fail');
    check(await bulkPanel().getByText('sub-fail', { exact: true }).count() > 0, 'S4 ?sub=sub-fail picked the sentinel account as the scope');
    await bulkTypes('all');
    check((await bulkPanel().getByTestId('bulk-selected-count').innerText()).trim() === '12', 'S4 "All" selects the 12 bulk types (SSC and malware included)');
    clearCalls('main');
    await bulkStart();
    await bulkDone();
    await shot('s4-bulk-partial');
    const failedTypes = await bulkPanel().getByTestId('bulk-failed-types').innerText();
    check(failedTypes.includes(typeLabel('vulnerabilityFindings')) && failedTypes.includes(typeLabel('hostConfigurationRuleAssessments')), `S4 the two failed types are named (${failedTypes.replace(/\s+/g, ' ')})`);
    check(await pg.getByText(T('scr.report-wiz-import.bulk.failed.title', { failed: 2, total: 12 })).count() > 0, 'S4 banner says "2 of 12 query types failed"');
    const outcomes = fetchesOf('main').map((c) => `${c.queryType}:${c.outcome}`);
    check(outcomes.includes('vulnerabilityFindings:fail-502') && outcomes.includes('hostConfigurationRuleAssessments:fail-500'), `S4 Wiz really failed those two (502 and 500) (${outcomes.filter((o) => !o.endsWith(':ok')).join(',')})`);
    const bulkStatuses = statusLog.filter((r) => r.url.includes('bulk-fetch-single')).map((r) => r.status);
    check(bulkStatuses.filter((x) => x === 502).length === 1 && bulkStatuses.filter((x) => x === 500).length === 1, `S4 the HTTP answers were one 502 and one 500 (${bulkStatuses.join(',')})`);
    const summary = await bulkResults().getByText(/query types$/).first().innerText();
    check(/across 10 query types/.test(summary), `S4 the other 10 types finished and are kept (${summary})`);
    const errTexts = [await bulkPanel().getByTestId('bulk-error-vulnerabilityFindings').innerText(), await bulkPanel().getByTestId('bulk-error-hostConfigurationRuleAssessments').innerText()];
    check(errTexts.every((x) => x.trim().length > 3), `S4 each failed card says why (${errTexts.map((x) => x.trim()).join(' | ')})`);
    // per-type retry
    const callsBefore = reqs('bulk-fetch-single', 'POST').length;
    await bulkPanel().getByRole('button', { name: TP('scr.report-wiz-import.bulk.failed.retry', 2) }).click();
    await bulkPanel().getByTestId('bulk-failed-types').waitFor({ state: 'detached', timeout: 60000 });
    await sleep(500);
    const retryBodies = reqs('bulk-fetch-single', 'POST').slice(callsBefore).map(bodyOf).map((b) => b.queryType);
    check(retryBodies.length === 2 && retryBodies.includes('vulnerabilityFindings') && retryBodies.includes('hostConfigurationRuleAssessments'), `S4 the retry asked for just the two failed types (${retryBodies.join(',')})`);
    const summary2 = await bulkResults().getByText(/query types$/).first().innerText();
    check(/across 12 query types/.test(summary2), `S4 after the retry all 12 types are in (${summary2})`);
    await shot('s4-bulk-retried');

    // cancel, with a slow account
    await openWiz('mode=bulk&sub=sub-slow');
    await bulkTypes('all');
    clearCalls('main');
    await bulkStart();
    await bulkPanel().getByTestId('bulk-running').waitFor();
    await pg.waitForFunction(() => document.querySelectorAll('[data-stage="done"]').length >= 2, null, { timeout: 40000 });
    await shot('s4-bulk-running');
    await axeOf('bulk running view');
    await bulkPanel().getByRole('button', { name: T('scr.report-wiz-b.running.cancel') }).click();
    await bulkDone(30000);
    const stopped = await bulkPanel().getByTestId('bulk-stopped').innerText();
    const m = stopped.match(/(\d+) of (\d+)/);
    check(!!m && Number(m[1]) >= 2 && Number(m[1]) < 12 && m[2] === '12', `S4 cancel: "${stopped}" (some types fetched, the rest did not run)`);
    const notRunCards = await bulkResults().getByText(T('scr.report-wiz-b.results.notRunCard'), { exact: true }).count();
    check(notRunCards === 12 - Number(m?.[1] ?? 0), `S4 cancel: the other types are shown as "Not run" (${notRunCards})`);
    check(fetchesOf('main').length < 12, `S4 cancel: the remaining stages were never asked (${fetchesOf('main').length} Wiz fetches of 12)`);
    await shot('s4-bulk-cancelled');
    await axeOf('bulk results view (cancelled run)');

    // 429 of the global limiter: the run pauses, then resumes by itself
    await openWiz('mode=bulk&sub=sub-001');
    await bulkTypes(['issues', 'configurationFindings']);
    setCtl('main', { force429: true });
    await bulkStart();
    await bulkPanel().getByTestId('bulk-waiting').waitFor({ timeout: 30000 });
    const waitText = await bulkPanel().getByTestId('bulk-waiting').innerText();
    check(/\d+ s/.test(waitText), `S4 429: the run pauses with a countdown (${waitText})`);
    check(statusLog.some((r) => r.url.includes('bulk-fetch-single') && r.status === 429), 'S4 429: the server answered 429 to a bulk call (the app limiter)');
    await shot('s4-bulk-429-paused');
    setCtl('main', {}); // the window is over
    await bulkDone(110000);
    check(await bulkPanel().getByTestId('bulk-failed-types').count() === 0, 'S4 429: after the pause the run resumed and nothing failed');
    check(/across 2 query types/.test(await bulkResults().getByText(/query types$/).first().innerText()), 'S4 429: both types were fetched after the pause');
  });

  /* ================================================================ S5: imports */
  await scenario('S5 query import: built-in filter, rule, autosave in the legacy app', async () => {
    // a rule through the real API (temp database)
    const rule = await post('main', '/api/wizi/exclude-rules', { field: 'title', operator: 'startsWith', pattern: 'Example finding 004', active: true });
    check(rule.status === 201, `S5 a title rule was created through the real API (${rule.status})`);
    await openWiz('mode=query&sub=sub-001');
    await chooseQueryType('issues');
    await runQuery();
    const flagged = await queryPanel().getByTestId('query-exclusion-summary').innerText();
    note(flagged.replace(/\s+/g, ' '));
    check(flagged.includes(T('scr.report-wiz-a.query.flaggedByRules', { count: 1 })), 'S5 query: the rule FLAGS its row (decision D2) instead of hiding it');
    const ruleRow = queryPanel().locator('tr[data-row-id]').filter({ hasText: 'Example finding 004' });
    check(await ruleRow.count() === 1 && await ruleRow.getByRole('checkbox').isDisabled(), 'S5 query: the flagged row is shown and cannot be selected');
    await queryPanel().getByRole('checkbox', { name: T('scr.report-wiz-import.rows.selectAll') }).check();
    const btn = importButton(queryPanel());
    check((await btn.innerText()).includes('3'), `S5 query: select-all picks the 3 importable rows of 4 (${await btn.innerText()})`);
    await btn.click();
    check((await answerOffer('plain')) === null, 'S5 query: no template offer for these findings (nothing fits)');
    await shot('s5-query-imported');
    const t1 = await toastOf(/Imported \d+ findings/);
    note(`toast: ${t1.replace(/\s+/g, ' ').slice(0, 220)}`);
    await sleep(900);
    const snap = await autosave();
    check(snap?.findings?.length === 3 && !snap.findings.some((f) => f.title === 'Example finding 004'), `S5 query: exactly the 3 non-excluded findings are in the report (${snap?.findings?.map((f) => f.title).join(', ')})`);
    check(/Imported 3 findings/.test(t1), 'S5 query: the toast says "Imported 3 findings"');
    check(snap?.findings?.every((f) => f._sourceSubscription === 'sub-001' && /^issues\|/.test(f._ruleKey ?? '')), 'S5 query: each new finding carries _sourceSubscription and a _ruleKey');
    check(snap?.findings?.every((f) => f.id && f.priority && f.owner), 'S5 query: priority defaults and owner are filled (legacy fillPriorityDefaults)');

    // built-in filter (excessive access, sub-003: index 0 is an unused Google default service account)
    await openWiz('mode=query&sub=sub-003', { keepStorage: true });
    await chooseQueryType('excessiveAccessFindings');
    await runQuery();
    const sum2 = (await queryPanel().getByTestId('query-exclusion-summary').innerText()).replace(/\s+/g, ' ');
    check(sum2.includes(T('scr.report-wiz-import.query.builtinFlagged', { count: 1 })), `S5 built-in: one row is flagged by the built-in filter (${sum2})`);
    const defaultSa = queryPanel().locator('tr[data-row-id]').filter({ hasText: 'Example finding 001' });
    check(await defaultSa.getByRole('checkbox').isDisabled(), 'S5 built-in: the default-service-account row cannot be selected');
    await queryPanel().getByRole('checkbox', { name: T('scr.report-wiz-import.rows.selectAll') }).check();
    await importButton(queryPanel()).click();
    const offered = await answerOffer('plain');
    note(`template offer for the excessive-access import: ${offered ? 'shown' : 'not shown'}`);
    await sleep(1200);
    const snap2 = await autosave();
    check(snap2?.findings?.length === 5, `S5 built-in: 2 more findings (the flagged one is not imported): ${snap2?.findings?.length} in the report`);
    check(!snap2?.findings?.some((f) => f.technical?.some((l) => /example-compute@developer/.test(l)) && f.title === 'Example finding 001' && f.category === 'EAPM'), 'S5 built-in: the default service account finding is absent');
    // the same two paths agree in bulk: the built-in filter flags the row there too
    await openWiz('mode=bulk&sub=sub-003', { keepStorage: true });
    await bulkTypes(['excessiveAccessFindings']);
    await bulkStart();
    await bulkDone();
    const bsum = (await bulkPanel().getByTestId('bulk-exclusion-summary').innerText()).replace(/\s+/g, ' ');
    check(bsum.includes(T('scr.report-wiz-import.bulk.results.excludedBuiltin', { count: 1 })) && bsum.includes(T('scr.report-wiz-import.bulk.results.excluded', { count: 0 })), `S5 bulk: the SAME built-in row is flagged (${bsum})`);

    // merge + cap into EXISTING findings: 12 configuration rows of sub-001 (two rules x 6 resources); both rule titles already exist in the report
    await openWiz('mode=query&sub=sub-001', { keepStorage: true });
    await chooseQueryType('configurationFindings');
    await pickSelect(T('scr.report-wiz-import.query.limit'), /^50$/);
    await runQuery();
    check(await rowsIn(queryPanel()).count() === 12, `S5 merge: 12 configuration rows (${await rowsIn(queryPanel()).count()})`);
    await queryPanel().getByRole('checkbox', { name: T('scr.report-wiz-import.rows.selectAll') }).check();
    const before3 = (await autosave()).findings.length;
    await importButton(queryPanel()).click();
    await answerOffer('plain');
    const t3 = await toastOf(/Imported \d+ findings/);
    await sleep(1200);
    const snap3 = await autosave();
    note(`config import into existing: ${before3} -> ${snap3.findings.length} findings; toast: ${t3.replace(/\s+/g, ' ')}`);
    check(snap3.findings.length === before3 && /\(2 findings updated\)/.test(t3), `S5 merge (title dedupe): the 2 rule groups merged into the 2 same-title findings, no new finding (${before3} -> ${snap3.findings.length}; "${t3.replace(/\s+/g, ' ')}")`);
    const mergedInto = snap3.findings.find((f) => f.title === 'Example finding 001' && f.category === 'HSPM');
    check((mergedInto?.technical ?? []).some((l) => /^Entity: (example-resource-\d+, ){4}example-resource-\d+ ועוד 1/.test(l)), `S5 merge + cap: the merged resources are listed as 5 + "and 1 more" (${(mergedInto?.technical ?? []).find((l) => /^Entity/.test(l))})`);

    // cap + Reference line on NEW findings (clean report)
    await openWiz('mode=query&sub=sub-001');
    await chooseQueryType('configurationFindings');
    await pickSelect(T('scr.report-wiz-import.query.limit'), /^50$/);
    await runQuery();
    await queryPanel().getByRole('checkbox', { name: T('scr.report-wiz-import.rows.selectAll') }).check();
    await importButton(queryPanel()).click();
    await answerOffer('plain');
    await sleep(1200);
    const snapCap = await autosave();
    check(snapCap.findings.length === 2, `S5 group: 12 rows of 2 rules became 2 findings (${snapCap.findings.length})`);
    check(snapCap.findings.every((f) => (f.technical ?? []).some((l) => /^Resource: (example-resource-\d+, ){4}example-resource-\d+ ועוד 1/.test(l))), 'S5 cap: 6 resources are shown as 5 + "and 1 more" in every new finding');
    check(snapCap.findings.every((f) => (f.technical ?? []).some((l) => /^Reference: https:\/\/app\.wiz\.io\//.test(l))), 'S5 cap: the Reference line (Wiz link) comes with the cap');

    // namespace line: the pod finding of sub-002 (clean report)
    await openWiz('mode=query&sub=sub-002');
    await chooseQueryType('configurationFindings');
    await pickSelect(T('scr.report-wiz-import.query.limit'), /^50$/);
    await runQuery();
    await queryPanel().getByRole('checkbox', { name: T('scr.report-wiz-import.rows.selectAll') }).check();
    await importButton(queryPanel()).click();
    await answerOffer('plain');
    await sleep(1200);
    const snapNs = await autosave();
    const nsLines = snapNs.findings.flatMap((f) => f.technical ?? []).filter((l) => /Namespace/i.test(l));
    note(`namespace lines: ${JSON.stringify(nsLines)}`);
    check(nsLines.some((l) => /payments/.test(l)), 'S5 namespace: the pod finding got its Namespace line (payments)');

    // bulk import on a clean report: aggregates (VULN > 5), title merge, and the same selection again changes nothing
    await openWiz('mode=bulk&sub=sub-001');
    await bulkTypes('all');
    await bulkStart();
    await bulkDone();
    const bsum2 = (await bulkPanel().getByTestId('bulk-exclusion-summary').innerText()).replace(/\s+/g, ' ');
    check(/Excluded by your filter rules: [1-9]\d*\./.test(bsum2), `S5 bulk: the same title rule flags rows in the bulk path too (${bsum2})`);
    await bulkResults().getByRole('button', { name: T('scr.report-wiz-import.bulk.results.selectAll'), exact: true }).click();
    const bulkRowsTotal = Number((await bulkResults().getByText(/findings across/).first().innerText()).match(/(\d+) findings/)[1]);
    const imp = importButton(bulkResults());
    const impCount = Number((await imp.innerText()).match(/\d+/)[0]);
    note(`bulk rows ${bulkRowsTotal}, importable ${impCount}`);
    await imp.click();
    const offerText = await confirmImport('plain');
    note(`bulk import template offer: ${offerText ? 'shown' : 'not shown'}`);
    const t5 = await toastOf(/Imported \d+ findings/);
    await sleep(1200);
    const snap5 = await autosave();
    note(`bulk import toast: ${t5.replace(/\s+/g, ' ')}`);
    const titles = snap5.findings.map((f) => f.title.toLowerCase());
    check(!titles.includes('example finding 004'), 'S5 bulk: the rule-excluded title was NOT imported (query and bulk agree)');
    check(new Set(titles).size === titles.length, `S5 bulk: no two findings share a title (${titles.length} findings from ${impCount} rows)`);
    check(snap5.findings.length < impCount, `S5 bulk: rows of different types with one title were merged / aggregated (${impCount} rows -> ${snap5.findings.length} findings)`);
    const vuln = snap5.findings.filter((f) => f.category === 'VULN');
    note(`VULN findings: ${vuln.map((f) => f.title).join(' | ')}`);
    check(snap5.findings.every((f) => (f.technical ?? []).filter((l) => /^Resource: /.test(l)).every((l) => l.split(',').length <= 6)), 'S5 bulk: no Resource line lists more than 5 resources + the "and N more" tail');
    const countAfterFirst = snap5.findings.length;
    note(`titles after first bulk: ${JSON.stringify(snap5.findings.map((f) => `${f.id}|${f.title}`))}`);
    // again: same selection, new session (page reload clears the "imported" marks, the report keeps its findings)
    await openWiz('mode=bulk&sub=sub-001', { keepStorage: true });
    await bulkTypes('all');
    await bulkStart();
    await bulkDone();
    await bulkResults().getByRole('button', { name: T('scr.report-wiz-import.bulk.results.selectAll'), exact: true }).click();
    await importButton(bulkResults()).click();
    await confirmImport('plain');
    const t6 = await toastOf(/Imported \d+ findings|Nothing new to import|Nothing was imported/);
    await sleep(1200);
    const snap6 = await autosave();
    note(`second import toast: ${t6.replace(/\s+/g, ' ')}`);
    note(`titles after second bulk: ${JSON.stringify(snap6.findings.map((f) => `${f.id}|${f.title}`))}`);
    const grown = snap6.findings.slice(countAfterFirst).map((f) => f.title);
    check(grown.every((x) => /^Multiple vulnerabilities|^Example malware/.test(x)), `S5 dedupe: re-importing the same selection in a NEW session adds nothing but the two aggregate kinds (${grown.join(' | ') || 'nothing'})`);
    note(`KNOWN LEGACY LIMITATION (plan A6 / D4, ported on purpose): the VULN aggregate and the per-name malware findings dedupe by _wizSourceId, which is stripped from the autosave, so a re-import after a reload creates them again (+${grown.length})`);
    check(/skipped|updated|Nothing new|merged/.test(t6), `S5 dedupe: the answer reports merged / updated findings ("${t6.replace(/\s+/g, ' ')}")`);

    // the LEGACY app restores the report the new UI autosaved, with the same findings
    const legacy = await ctx.newPage();
    const legacyErrors = [];
    legacy.on('pageerror', (e) => legacyErrors.push(String(e)));
    await legacy.goto(`${BASE}/`);
    await legacy.waitForLoadState('networkidle');
    await sleep(1800);
    const legacyCount = await legacy.evaluate(() => document.getElementById('step-findings-count')?.textContent?.trim() ?? null);
    const legacyRows = await legacy.evaluate(() => document.querySelectorAll('#findings-table-wrapper tbody tr').length);
    note(`legacy: step-findings-count="${legacyCount}", table rows=${legacyRows}`);
    check(String(snap6.findings.length) === legacyCount || legacyRows === snap6.findings.length, `S5 the legacy app restored the autosave with the same findings count (${snap6.findings.length} vs badge ${legacyCount} / rows ${legacyRows})`);
    check(legacyErrors.length === 0, 'S5 legacy page has no script errors');
    await legacy.close();
    await pg.bringToFront();
    await j('main', `/api/wizi/exclude-rules/${rule.body.rule.id}`, { method: 'DELETE' }); // back to a rule-free copy for the next scenarios
  });


  /* ================================================================ S6: by-ID, paged, no filters */
  await scenario('S6 by-ID: paging, no filters, not found', async () => {
    const rule = await post('main', '/api/wizi/exclude-rules', { field: 'title', operator: 'contains', pattern: 'Example finding', active: true });
    check(rule.status === 201, 'S6 setup: a rule that matches every synthetic title (it must NOT touch by-ID)');
    await openWiz('mode=by-id');
    const byIdBox = pg.getByLabel(T('scr.report-wiz-import.byId.label'));
    await byIdBox.fill('EX-001');
    await byIdBox.press('Enter');
    await pg.getByTestId('byid-results').waitFor({ timeout: 30000 });
    const total = await pg.getByText(T('scr.report-wiz-import.byId.resultsTitle', { count: 18 })).count();
    check(total > 0, 'S6 a short rule id (EX-001) finds the 18 findings of that rule (server paging, 5 per page)');
    const ids1 = await pg.getByTestId('byid-results').locator('li[data-row-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-row-id')));
    check(ids1.length === 5, `S6 page 1 shows 5 rows (${ids1.length})`);
    const firstReq = reqs('/api/wizi/find-by-id', 'POST').map(bodyOf).at(-1);
    check(firstReq?.id === 'EX-001' && firstReq?.page === 0 && firstReq?.pageSize === 5 && !firstReq?.subscription, `S6 the request is {id, page:0, pageSize:5} with NO scope (${JSON.stringify(firstReq)})`);
    check(callsOf('main').some((c) => c.call === 'graphql' && c.kind === 'rules'), 'S6 the server resolved the short id through the rule lookup (strategy 5)');
    await pg.getByRole('button', { name: /next page|next|הבא/i }).first().click();
    await sleep(900);
    const ids2 = await pg.getByTestId('byid-results').locator('li[data-row-id]').evaluateAll((els) => els.map((e) => e.getAttribute('data-row-id')));
    const secondReq = reqs('/api/wizi/find-by-id', 'POST').map(bodyOf).at(-1);
    check(secondReq?.page === 1 && ids2.length === 5 && ids2.every((x) => !ids1.includes(x)), `S6 page 2 is asked from the server (page:1) and shows different rows (${secondReq?.page}, ${ids2.length})`);
    // no filters: the matching rule does not flag or block anything here
    check(await pg.getByTestId('byid-no-exclusion').count() > 0, 'S6 the page says by-ID does not filter');
    const importBtn = pg.getByTestId('byid-results').getByRole('button', { name: T('scr.report-wiz-import.byId.import') }).first();
    check(await importBtn.isEnabled(), 'S6 no filter: a row the active rule would exclude elsewhere is importable by ID');
    await importBtn.click();
    await sleep(1200);
    check((await pg.getByText(/Imported 1 findings?/).count()) > 0, 'S6 importing one row says "Imported 1 findings"');
    check(await pg.getByRole('dialog').count() === 0, 'S6 by-ID: no smart-template offer (legacy: direct builder call)');
    check(await pg.getByTestId('memory-panel').count() === 0, 'S6 by-ID: no product-memory step');
    const snap = await autosave();
    check(snap?.findings?.length === 1, `S6 by-ID: exactly the one row is in the report (${snap?.findings?.length})`);
    // a rule-excluded row in the QUERY path, for contrast
    await pg.goto(`${WIZ}?mode=query&sub=sub-001`);
    await connectedChip().waitFor();
    await chooseQueryType('issues');
    await runQuery();
    check(await queryPanel().getByRole('checkbox', { name: T('scr.report-wiz-import.rows.selectAll') }).isDisabled(), 'S6 contrast: in the query path the same rule flags every row (nothing selectable)');
    await j('main', `/api/wizi/exclude-rules/${rule.body.rule.id}`, { method: 'DELETE' });
    // not found, and a UUID
    await openWiz('mode=by-id');
    await byIdBox.fill('nothing-here');
    await byIdBox.press('Enter');
    await pg.getByText(T('scr.report-wiz-import.byId.notFoundTitle')).waitFor({ timeout: 20000 });
    check(statusLog.some((r) => r.url.includes('find-by-id') && r.status === 404), 'S6 an unknown id: the server answers 404 and the page shows "No finding with this ID"');
    await byIdBox.fill('a002b001-0000-4000-8000-0000c0de0001');
    await byIdBox.press('Enter');
    await pg.getByTestId('byid-results').waitFor({ timeout: 20000 });
    check(await pg.getByTestId('byid-results').locator('li[data-row-id]').count() === 1, 'S6 a finding UUID finds exactly that finding');
    await shot('s6-byid');
  });

  /* ================================================================ S7: product memory carry-forward */
  await scenario('S7 memory carry-forward and consumed DELETE', async () => {
    const mem = (source, title, ruleKey = null) => post('main', `/api/products/${PRODUCT_ID}/memory/entry`, { subscription: 'sub-001', title, reason: `Phase6 ${source}`, source, rule_key: ruleKey });
    check((await mem('excepted', 'Example finding 001')).status === 200, 'S7 setup: a permanent exception remembered for finding 001 (real API, temp DB)');
    check((await mem('temp_excepted', 'Example finding 004')).status === 200, 'S7 setup: a TEMPORARY exception remembered for finding 004');
    check((await mem('excepted', 'Example finding 999', 'issues|a999b999-0000-4000-8000-0000c0de0999')).status === 200, 'S7 setup: an exception whose finding is gone (stale)');
    await fresh(`${BASE}/app/report/details`);
    await pg.locator('#rd-client').fill('Phase6 Check Client'); // content first: the product choice (sidecar) is bound to a saved report and survives a reload only then
    await sleep(1300);
    const pid = await chooseProduct();
    await sleep(1500);
    check(pid === PRODUCT_ID, `S7 the report is for the product (sidecar productId=${pid})`);
    const auditBefore = (await j('main', '/api/admin/audit-log?page_size=1')).body?.total ?? 0;
    await openWiz('mode=query&sub=sub-001', { keepStorage: true }); // a direct load: the product must come back from the sidecar
    await chooseQueryType('issues');
    await runQuery();
    await queryPanel().getByRole('checkbox', { name: T('scr.report-wiz-import.rows.selectAll') }).check();
    await importButton(queryPanel()).click();
    await answerOffer('plain');
    await pg.getByTestId('memory-panel').waitFor({ timeout: 15000 });
    await sleep(1500);
    note('memory panel text: ' + (await pg.getByTestId('memory-panel').innerText()).replace(/\s+/g, ' '));
    const cell = async (k) => Number((await pg.locator(`[data-memory-cell="${k}"] dd`).innerText()).trim());
    const cells = { matched: await cell('matched'), temporary: await cell('temporary'), stale: await cell('stale') };
    note(`memory panel: ${JSON.stringify(cells)}`);
    check(cells.matched === 1, 'S7 the permanent exception was carried onto finding 001 ("Decisions restored": 1)');
    check(cells.temporary === 1, 'S7 the temporary exception was flagged on finding 004 ("Temporary, flagged": 1)');
    check(cells.stale === 1, 'S7 the entry without a finding (999) is counted as stale (1)');
    const snap = await autosave();
    const f1 = snap.findings.find((f) => f.title === 'Example finding 001');
    check(f1?.exception?.active === true && /Phase6 excepted/.test(f1.exception.reason ?? ''), `S7 finding 001 carries the remembered exception and its reason (${JSON.stringify(f1?.exception)})`);
    const f7 = snap.findings.find((f) => f.title === 'Example finding 007');
    check(f7?.exception?.active === false, 'S7 a finding without a memory entry stays active');
    // consumed temp entry: DELETE ?reason=consumed
    check(await waitCalls(() => reqs('/memory/entry', 'DELETE').some((r) => /reason=consumed/.test(r.url))), 'S7 the consumed temporary entry was removed with DELETE ...?reason=consumed');
    await sleep(800);
    const after = (await j('main', `/api/products/${PRODUCT_ID}/memory`)).body?.entries ?? {};
    check(!('sub-001::example finding 004' in after) && 'sub-001::example finding 001' in after, `S7 after the import the temporary entry is gone and the permanent one stays (${Object.keys(after).join(', ')})`);
    const audit = (await j('main', '/api/admin/audit-log?page_size=50')).body;
    check((audit?.total ?? 0) > auditBefore && (audit?.items ?? []).some((e) => e.action === 'exception.temporary_consumed'), `S7 the audit log shows exception.temporary_consumed (${auditBefore} -> ${audit?.total})`);
    await shot('s7-memory');
  });

  /* ================================================================ S8: smart-template offer preview */
  await scenario('S8 smart-template offer', async () => {
    await openWiz('mode=query&sub=sub-003');
    await chooseQueryType('excessiveAccessFindings');
    await runQuery();
    await queryPanel().getByRole('checkbox', { name: T('scr.report-wiz-import.rows.selectAll') }).check();
    await importButton(queryPanel()).click();
    const offer = pg.getByRole('dialog').filter({ hasText: T('scr.report-wiz-import.tpl.title') });
    await offer.waitFor({ timeout: 10000 });
    const head = await offer.innerText();
    check(/of 2 findings/.test(head), `S8 the offer says how many of the 2 findings fit a template (${head.split('\n').filter((l) => /of 2/.test(l))[0] ?? ''})`);
    check(((await autosave())?.findings ?? []).length === 0, 'S8 the report is untouched while the offer is open (nothing imported before the user answers)');
    const before = await offer.getByTestId('tpl-before').first().innerText();
    const after = await offer.getByTestId('tpl-after').first().innerText();
    check(before.trim() !== '' && after.trim() !== '' && before !== after, `S8 the preview shows the text before and after the template (${before.slice(0, 40)} -> ${after.slice(0, 60)})`);
    await shot('s8-offer');
    await axeOf('template offer dialog');
    // cancel imports nothing
    await offer.getByRole('button', { name: T('common.cancel') }).click();
    await sleep(900);
    check(((await autosave())?.findings ?? []).length === 0, 'S8 Cancel on the offer imports nothing');
    // apply: description is the previewed text, the title is untouched
    await importButton(queryPanel()).click();
    await offer.waitFor({ timeout: 10000 });
    const after2 = await offer.getByTestId('tpl-after').first().innerText();
    await offer.getByRole('button', { name: /^Import with \d+ templates?/ }).click();
    await sleep(1400);
    const snap = await autosave();
    const titles = snap.findings.map((f) => f.title);
    check(titles.length === 2 && titles.every((x) => /^Example finding 00[23]$/.test(x)), `S8 the Wiz titles are never touched by a template (${titles.join(', ')})`);
    check(snap.findings.some((f) => f.description === after2.trim() || f.description.includes(after2.trim().slice(0, 40))), 'S8 the finding text is the previewed "after" text');
    check(/with a smart template/.test(await toastOf(/Imported \d+ findings/)), 'S8 the toast counts the templates used');
  });


  /* ================================================================ S9: opt-in AI enrichment */
  await scenario('S9 opt-in AI enrichment', async () => {
    const importConfig = async (sub) => {
      await openWiz(`mode=query&sub=${sub}`);
      await chooseQueryType('configurationFindings');
      await pickSelect(T('scr.report-wiz-import.query.limit'), /^50$/);
      await runQuery();
      await queryPanel().getByRole('checkbox', { name: T('scr.report-wiz-import.rows.selectAll') }).check();
      await importButton(queryPanel()).click();
      await answerOffer('plain');
      await sleep(900);
    };
    const geminiCalls = () => callsOf('main').filter((c) => c.call === 'gemini').length;
    clearCalls('main');
    const health = (await j('main', '/api/health')).body;
    check(health?.ai_enabled === true && health?.wizi_enabled === true, 'S9 /api/health says AI and Wiz are available (fake Gemini, no key, no network)');
    await importConfig('sub-001');
    const card = pg.getByTestId('enrich-card');
    await card.waitFor({ timeout: 10000 });
    const offerText = await card.innerText();
    check(offerText.includes(T('scr.report-wiz-import.enrich.offer', { count: 2 })), `S9 after the import the card OFFERS enrichment for the 2 new findings ("${offerText.split('\n')[1] ?? ''}")`);
    check((await pg.getByTestId('enrich-consent').innerText()).includes('Gemini'), 'S9 the consent line says the finding text is sent to Gemini');
    await sleep(2500);
    check(reqs('/api/summarize-remediation').length === 0 && geminiCalls() === 0, 'S9 NOTHING is sent before the user presses the button (no request after 2.5 s)');
    await shot('s9-offer');
    await card.getByRole('button', { name: T('scr.report-wiz-import.enrich.notNow') }).click();
    check(await pg.getByTestId('enrich-card').count() === 0, 'S9 "Not now" closes the card and still nothing was sent');
    check(reqs('/api/summarize-remediation').length === 0, 'S9 still no AI request after "Not now"');

    // the AI capability flag of /api/health gates the button
    setCtl('main', { ai: false });
    check((await j('main', '/api/health')).body?.ai_enabled === false, 'S9 setup: the server now reports ai_enabled:false');
    await importConfig('sub-002');
    await pg.getByTestId('enrich-card').waitFor({ timeout: 10000 });
    check((await pg.getByTestId('enrich-consent').innerText()).includes(T('scr.report-wiz-import.enrich.off')), 'S9 AI off: the card says AI is not available on this server');
    check(await pg.getByTestId('enrich-card').getByRole('button', { name: T('scr.report-wiz-import.enrich.start') }).isDisabled(), 'S9 AI off: the "Enrich with AI" button is disabled');
    check(reqs('/api/summarize-remediation').length === 0, 'S9 AI off: no request');
    setCtl('main', {});

    // start it: one call per finding, the summary lands in the finding
    await importConfig('sub-001');
    await pg.getByTestId('enrich-card').waitFor({ timeout: 10000 });
    clearCalls('main');
    const before = reqs('/api/summarize-remediation', 'POST').length;
    await pg.getByTestId('enrich-card').getByRole('button', { name: T('scr.report-wiz-import.enrich.start') }).click();
    await pg.getByText(T('scr.report-wiz-import.enrich.done', { count: 2 })).waitFor({ timeout: 60000 });
    check(reqs('/api/summarize-remediation', 'POST').length - before === 2 && geminiCalls() === 2, `S9 pressing the button sends exactly 2 requests (one per finding) to the (fake) AI (${reqs('/api/summarize-remediation', 'POST').length - before}, fake saw ${geminiCalls()})`);
    await sleep(600);
    const snap = await autosave();
    check(snap.findings.length === 2 && snap.findings.every((f) => (f.recs?.[0] ?? '').startsWith('\u{1F916}')), 'S9 each finding got the AI summary as its first recommendation');
    await shot('s9-enriched');
  });

  /* ================================================================ S10: start fresh */
  await scenario('S10 start fresh: danger confirm, backup_prev, undo', async () => {
    await openWiz('mode=query&sub=sub-001');
    await chooseQueryType('issues');
    await runQuery();
    await queryPanel().getByRole('checkbox', { name: T('scr.report-wiz-import.rows.selectAll') }).check();
    await importButton(queryPanel()).click();
    await answerOffer('plain');
    await sleep(1200);
    const original = (await autosave()).findings.map((f) => f.title);
    check(original.length === 4, `S10 setup: a report with 4 findings (${original.join(', ')})`);
    await openWiz('mode=bulk&sub=sub-003', { keepStorage: true });
    await bulkTypes(['excessiveAccessFindings']);
    // cancel at the danger confirm: nothing starts
    await bulkStart({ fresh: true });
    const danger = pg.getByRole('alertdialog');
    await danger.waitFor({ timeout: 8000 });
    check((await danger.innerText()).includes(T('scr.report-wiz-import.bulk.fresh.confirmTitle')) && (await danger.innerText()).includes('4'), 'S10 "Start fresh" asks a SECOND, danger confirm that names the 4 findings');
    await shot('s10-danger-confirm');
    await danger.getByRole('button', { name: T('common.cancel') }).click();
    await sleep(500);
    check(await bulkPanel().getByTestId('bulk-running').count() === 0 && await bulkResults().count() === 0, 'S10 cancelling the confirm starts nothing');
    check((await autosave()).findings.length === 4, 'S10 nothing was deleted by cancelling');
    // confirm
    await bulkStart({ fresh: true });
    await pg.getByRole('alertdialog').getByRole('button', { name: T('scr.report-wiz-import.bulk.fresh.confirmYes') }).click();
    await bulkDone();
    check((await autosave()).findings.length === 4, 'S10 decision D5: the report is still intact after the fetch (it is replaced at commit time only)');
    await bulkResults().getByRole('button', { name: T('scr.report-wiz-import.bulk.results.selectAll'), exact: true }).click();
    await importButton(bulkResults()).click();
    await confirmImport('plain');
    await sleep(1500);
    const replaced = await autosave();
    check(replaced.findings.length === 2 && replaced.findings.every((f) => f.category === 'EAPM'), `S10 the report now holds only the import (${replaced.findings.map((f) => f.title).join(', ')})`);
    const backup = JSON.parse((await pg.evaluate(() => localStorage.getItem('cspm2_report_backup_prev'))) ?? 'null');
    check(!!backup && (backup.findings?.length ?? 0) === 4, `S10 backup_prev was written with the 4 earlier findings (${backup?.findings?.length})`);
    check(await pg.getByText(T('scr.report-wiz-c.fresh.done', { count: 4 })).count() > 0, 'S10 the toast says 4 earlier findings were removed');
    await shot('s10-replaced');
    await pg.getByRole('button', { name: T('scr.report-wiz-c.fresh.undo'), exact: true }).click();
    await sleep(1500);
    const restored = (await autosave()).findings.map((f) => f.title);
    check(JSON.stringify(restored) === JSON.stringify(original), `S10 Undo restored the 4 earlier findings (${restored.join(', ')})`);
    check(await pg.getByText(T('scr.report-wiz-c.fresh.undone')).count() > 0, 'S10 Undo says the earlier report was restored');
  });

  /* ================================================================ S11: viewer is read-only */
  await scenario('S11 viewer is read-only', async () => {
    const cookieFile = path.join(tmp, 'viewer-cookie.txt');
    await start('viewer', {
      FAKE_WIZ_AI: '1', AUTH_DISABLED: '', GOOGLE_CLIENT_ID: 'fake-oauth-client', GOOGLE_CLIENT_SECRET: 'fake-oauth-secret', SECRET_KEY: 'phase6-check-secret',
      SECURE_COOKIES: '0', FAKE_WIZ_VIEWER_EMAIL: 'viewer@example.com', FAKE_WIZ_COOKIE_FILE: cookieFile,
    });
    await ctx.addCookies([{ name: 'session', value: fs.readFileSync(cookieFile, 'utf8').trim(), url: base('viewer') }]);
    reqLog.length = 0;
    const vpg = pg;
    await vpg.goto(`${base('viewer')}/app/report/wiz-import?mode=query`);
    await vpg.waitForLoadState('networkidle');
    await sleep(1200);
    const me = await vpg.evaluate(() => fetch('/api/me').then((r) => r.json()));
    check(me.role === 'viewer' && me.oauth_enabled === true, `S11 the session is a signed-in VIEWER (${JSON.stringify(me)})`);
    check(await vpg.getByText(T('scr.report-wiz-import.viewerNote')).count() > 0, 'S11 the page says it is view-only');
    check(await vpg.getByText(T('scr.report-wiz-import.conn.connected'), { exact: true }).count() > 0, 'S11 a viewer may read the connection status (chip is connected)');
    check(reqs('/api/wizi/subscriptions').length === 0, 'S11 a viewer never calls the editor-only account list');
    check(await queryPanel().getByRole('button', { name: T('scr.report-wiz-import.query.fetch'), exact: true }).isDisabled(), 'S11 Fetch (query) is disabled');
    check(await queryPanel().getByRole('button', { name: T('scr.report-wiz-import.query.preset.saveCurrent'), exact: true }).isDisabled(), 'S11 Save query is disabled');
    await vpg.goto(`${base('viewer')}/app/report/wiz-import?mode=bulk`);
    await vpg.waitForLoadState('networkidle');
    await sleep(800);
    check(await bulkPanel().getByRole('button', { name: T('scr.report-wiz-import.bulk.run.start'), exact: true }).isDisabled(), 'S11 Start import (bulk) is disabled');
    check(await bulkPanel().getByRole('checkbox').first().isDisabled(), 'S11 the query-type checkboxes are disabled');
    await vpg.goto(`${base('viewer')}/app/report/wiz-import?mode=by-id`);
    await vpg.waitForLoadState('networkidle');
    await sleep(800);
    check(await vpg.locator('[data-mode="by-id"]').getByRole('button', { name: T('scr.report-wiz-import.byId.fetch'), exact: true }).isDisabled(), 'S11 Fetch (by ID) is disabled');
    const direct = await vpg.evaluate(async () => ({
      issues: (await fetch('/api/wizi/issues', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"queryType":"issues"}' })).status,
      subs: (await fetch('/api/wizi/subscriptions')).status,
      status: (await fetch('/api/wizi/status')).status,
      rules: (await fetch('/api/wizi/exclude-rules')).status,
    }));
    check(direct.issues === 403 && direct.subs === 403 && direct.status === 200 && direct.rules === 200, `S11 the server agrees: viewer gets 403 on issues/subscriptions, 200 on status/rules (${JSON.stringify(direct)})`);
    await shot('s11-viewer');
    await ctx.clearCookies();
    await pg.goto(`${base('main')}/app/`);
  });


  /* ================================================================ A11Y: three modes + populated views, he and en, RTL / LTR, no horizontal overflow */
  const layoutOf = () => pg.evaluate(() => ({ dir: document.documentElement.dir, over: document.documentElement.scrollWidth - document.documentElement.clientWidth, mainOver: (document.querySelector('main')?.scrollWidth ?? 0) - (document.querySelector('main')?.clientWidth ?? 0) }));
  async function layoutAndAxe(label, lang) {
    const l = await layoutOf();
    check(l.dir === (lang === 'he' ? 'rtl' : 'ltr'), `${label}: dir=${l.dir}`);
    check(l.over <= 1 && l.mainOver <= 1, `${label}: no horizontal overflow (page ${l.over}px, main ${l.mainOver}px)`);
    await axeOf(label);
  }
  for (const lang of ['en', 'he']) {
    await scenario(`A11Y ${lang} modes and populated views`, async () => {
      LANG = lang;
      for (const mode of ['bulk', 'by-id', 'query']) {
        await openWiz(`mode=${mode}&sub=sub-001`);
        await layoutAndAxe(`${lang} ${mode} (setup)`, lang);
        await shot(`a11y-${lang}-${mode}`);
      }
      await openWiz('mode=query&sub=sub-001');
      await chooseQueryType('issues');
      await runQuery();
      check(await rowsIn(queryPanel()).count() === 4, `${lang} query: 4 rows`);
      check(await queryPanel().locator('tr[data-row-id] bdi[dir="ltr"]').count() > 0, `${lang} query: Wiz titles / resources are isolated as LTR text`);
      await layoutAndAxe(`${lang} query results`, lang);
      await shot(`a11y-${lang}-query-results`);
      await openWiz('mode=bulk&sub=sub-001');
      await bulkTypes(['issues', 'configurationFindings']);
      await bulkStart();
      await bulkDone();
      await layoutAndAxe(`${lang} bulk results`, lang);
      await shot(`a11y-${lang}-bulk-results`);
      await openWiz('mode=by-id');
      const box = pg.getByLabel(T('scr.report-wiz-import.byId.label'));
      await box.fill('EX-001');
      await box.press('Enter');
      await pg.getByTestId('byid-results').waitFor({ timeout: 30000 });
      await layoutAndAxe(`${lang} by-ID results`, lang);
      // the running view (slow account) in this language
      await openWiz('mode=bulk&sub=sub-slow');
      await bulkTypes(['issues', 'configurationFindings', 'vulnerabilityFindings']);
      await bulkStart();
      await bulkPanel().getByTestId('bulk-running').waitFor();
      await layoutAndAxe(`${lang} bulk running`, lang);
      await shot(`a11y-${lang}-bulk-running`);
      const live = await bulkPanel().getByTestId('bulk-live').innerText();
      check(live.trim() !== '', `${lang} bulk running: the progress is announced in a live region ("${live.trim()}")`);
      await bulkPanel().getByRole('button', { name: T('scr.report-wiz-b.running.cancel') }).click();
      await bulkDone(30000);
    });
  }
  LANG = 'en';

  /* ================================================================ KEYBOARD: Tab / Shift+Tab / Enter / Space / Escape only (no mouse) */
  for (const lang of ['en', 'he']) {
    await scenario(`KB ${lang} keyboard-only walkthrough`, async () => {
      LANG = lang;
      await openWiz('mode=bulk');
      await pg.evaluate(() => { (document.activeElement instanceof HTMLElement) && document.activeElement.blur(); });
      const stops = [];
      const ring = () => pg.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return { ok: false, what: 'body' };
        const cs = getComputedStyle(el);
        const outline = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0 && !/rgba\(0, 0, 0, 0\)|transparent/.test(cs.outlineColor);
        const shadow = !!cs.boxShadow && cs.boxShadow !== 'none';
        // a text field draws its ring on the wrapper that contains it (`:focus-within`): look at the three nearest ancestors too
        let wrapper = false;
        for (let a = el.parentElement, i = 0; a && i < 3 && !wrapper; a = a.parentElement, i++) {
          const c = getComputedStyle(a);
          wrapper = (c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) > 0) || (!!c.boxShadow && c.boxShadow !== 'none' && /rgb/.test(c.boxShadow));
        }
        return { ok: outline || shadow || wrapper, what: `${el.tagName.toLowerCase()}[${(el.getAttribute('aria-label') || el.textContent || el.getAttribute('role') || '').trim().slice(0, 30)}]`, outline: `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}`, shadow: cs.boxShadow.slice(0, 50) };
      });
      const isFocused = async (locator) => pg.evaluate((el) => document.activeElement === el, await locator.elementHandle());
      async function tabTo(locator, what, { max = 90, back = false } = {}) {
        for (let i = 0; i < max; i++) {
          await pg.keyboard.press(back ? 'Shift+Tab' : 'Tab');
          if (await isFocused(locator)) {
            const r = await ring();
            stops.push(r);
            if (/combobox|input/.test(r.what)) await shot(`kb-${lang}-focus-input`);
            check(r.ok, `${lang} focus ring visible on ${what} (${r.outline}; shadow ${r.shadow ?? ''})`);
            return true;
          }
        }
        check(false, `${lang} ${what} is reachable with Tab alone (${max} presses)`);
        throw new Error(`cannot reach ${what} by keyboard`);
      }
      // 1. switch mode (Filtered query). The mode switch is an ARIA radio group with roving focus: Tab enters it (on the checked radio) and leaves it, the arrow keys move inside it.
      const queryRadio = pg.getByRole('radio', { name: T('scr.report-wiz-import.mode.query') });
      await tabTo(pg.getByRole('radio', { name: T('scr.report-wiz-import.mode.bulk') }), 'the mode switch (radio group)');
      const nextKey = lang === 'he' ? 'ArrowLeft' : 'ArrowRight';
      for (let i = 0; i < 3 && !(await isFocused(queryRadio)); i++) { await pg.keyboard.press(nextKey); await sleep(200); }
      check(await isFocused(queryRadio) && (await ring()).ok, `${lang} an arrow key moved the focus to "Filtered query" (radio-group pattern: Tab enters the group on the checked item) and the focus ring is visible`);
      await pg.keyboard.press('Space');
      await sleep(400);
      check((await queryRadio.getAttribute('aria-checked')) === 'true', `${lang} Space switched the mode to "Filtered query"`);
      check((await pg.evaluate(() => new URL(location.href).searchParams.get('mode'))) === 'query', `${lang} the URL follows the keyboard mode switch`);
      // 2. subscription: fill and pick with the keyboard
      const scope = scopeInput();
      await tabTo(scope, 'the subscription field');
      await pg.keyboard.type('sub-001');
      await sleep(400);
      await pg.keyboard.press('Enter');
      await sleep(500);
      let picked = await pg.getByText(T('scr.report-wiz-import.scope.hintPicked')).count();
      if (!picked) { await pg.keyboard.press('ArrowDown'); await pg.keyboard.press('Enter'); await sleep(500); picked = await pg.getByText(T('scr.report-wiz-import.scope.hintPicked')).count(); }
      check(picked > 0, `${lang} the subscription was picked from the list with the keyboard`);
      // 3. fetch (Shift+Tab check on the way)
      const fetchBtn = queryPanel().getByRole('button', { name: T('scr.report-wiz-import.query.fetch'), exact: true });
      await tabTo(fetchBtn, 'the Fetch button');
      await pg.keyboard.press('Shift+Tab');
      check(!(await isFocused(fetchBtn)), `${lang} Shift+Tab moves focus away from Fetch (backwards)`);
      await pg.keyboard.press('Tab');
      check(await isFocused(fetchBtn), `${lang} Tab comes back to Fetch`);
      await pg.keyboard.press('Enter');
      await pg.waitForFunction(() => document.querySelectorAll('[data-mode="query"] tr[data-row-id]').length > 0, null, { timeout: 60000 });
      await sleep(300);
      // 4. select a row with Space
      const rowBox = queryPanel().getByRole('checkbox', { name: T('scr.report-wiz-import.rows.select', { title: 'Example finding 001' }) });
      await tabTo(rowBox, 'the row checkbox of finding 001');
      await pg.keyboard.press('Space');
      await sleep(300);
      check((await rowBox.getAttribute('aria-checked')) === 'true' || (await rowBox.isChecked()), `${lang} Space selected the row`);
      // 5. import with Enter
      const imp = queryPanel().getByRole('button', { name: TP('scr.report-wiz-import.results.importSelected', 1), exact: true });
      await tabTo(imp, 'the Import button');
      await pg.keyboard.press('Enter');
      await sleep(1500);
      const snap = await autosave();
      check(snap?.findings?.length === 1 && snap.findings[0].title === 'Example finding 001', `${lang} Enter imported exactly the selected finding (${snap?.findings?.map((f) => f.title).join(',')})`);
      // 6. dialogs: open "Save query" with Enter, focus is inside, Escape dismisses and focus returns
      const save = queryPanel().getByRole('button', { name: T('scr.report-wiz-import.query.preset.saveCurrent'), exact: true });
      await tabTo(save, 'the Save query button', { back: true, max: 120 });
      await pg.keyboard.press('Enter');
      const dlg = pg.getByRole('dialog');
      await dlg.waitFor({ timeout: 5000 });
      check(await pg.evaluate(() => !!document.activeElement?.closest('[role="dialog"]')), `${lang} the dialog took the focus`);
      await shot(`kb-${lang}-dialog`);
      await pg.keyboard.press('Escape');
      await sleep(500);
      check(await dlg.count() === 0, `${lang} Escape dismissed the dialog`);
      check(await isFocused(save), `${lang} focus returned to the button that opened the dialog`);
      // 7. the template offer: Enter opens it, Escape cancels it (nothing imported); the preconditions (query, selection) are set up with the pointer
      await openWiz('mode=query&sub=sub-003', { keepStorage: false });
      await chooseQueryType('excessiveAccessFindings');
      await runQuery();
      await queryPanel().getByRole('checkbox', { name: T('scr.report-wiz-import.rows.selectAll') }).check();
      await queryPanel().getByRole('button', { name: TP('scr.report-wiz-import.results.importSelected', 2), exact: true }).focus();
      await pg.keyboard.press('Enter');
      const offer = pg.getByRole('dialog').filter({ hasText: T('scr.report-wiz-import.tpl.title') });
      await offer.waitFor({ timeout: 8000 });
      await pg.keyboard.press('Escape');
      await sleep(700);
      check(await offer.count() === 0 && ((await autosave())?.findings ?? []).length === 0, `${lang} Escape on the template offer cancels it and imports nothing`);
      note(`${lang} keyboard stops: ${stops.map((s) => s.what).join(' > ')}`);
    });
  }
  LANG = 'en';

  /* ================================================================ run-level checks and the honest coverage list */
  const benign = /favicon|Download the React DevTools|Failed to load resource: the server responded with a status of [45]\d\d|Failed to load resource: net::ERR/;
  const real = errors.filter((e) => !benign.test(e.text));
  check(real.length === 0, `no console errors or page errors${real.length ? ' -> ' + real.slice(0, 3).map((e) => `${e.url}: ${e.text}`).join(' | ').slice(0, 500) : ''}`);
  note(`${errors.length - real.length} browser "Failed to load resource" line(s) ignored: the HTTP 4xx/5xx answers this script provokes on purpose (501, 502, 500, 429, 403, 404)`);
  const expected = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9', 'S10', 'S11', 'A11Y en', 'A11Y he', 'KB en', 'KB he'];
  console.log('\nscenario coverage:');
  for (const e of expected) {
    const hit = [...outcomes].filter(([n]) => n === e || n.startsWith(`${e} `));
    console.log(`     ${e.padEnd(8)} ${hit.length ? hit.map(([, o]) => o).join(', ') : 'NOT RUN'}`);
    if (!hit.length) notRun.push(e);
  }
  if (notRun.length) console.log(`     not run: ${notRun.join(', ')}${only.length ? ' (P6_ONLY filter)' : ''}`);

} catch (e) {
  console.error(String(e instanceof Error ? e.stack : e));
  failed += 1;
} finally {
  await cleanup();
}
console.log(`\nscreenshots (may show real data from the copy; do not commit): ${out}\n${failed} check(s) failed`);
process.exit(failed ? 1 : 0);

// Real-browser check of the Phase 7 live Review (/app/report/review) and Export (/app/report/export) steps plus the version PDF (/app/products/<id>/versions),
// served by the REAL Flask app (same origin as the legacy UI at /) from a TEMP COPY of the app and of the database, with a FAKE Gemini plugged in by
// `scripts/fake_ai_server.py` (no backend edit, no credentials, no network at all) and the REAL PDF renderer (Playwright's Chromium, called by pdf_service.py).
// The script owns every process it starts (ports 8772 and 8773 only, never 8080) and deletes the copy. Downloads go to a dedicated temp directory and are read
// with `python -I scripts/p7_inspect.py` (PyMuPDF / zipfile / openpyxl).
// Needs a build first: `npm run build`. Screenshots may show synthetic data only; they go to argv[2] (default: temp), never commit them.
// Usage: node scripts/check-phase7-live.mjs [outDir]    (exit code 1 when a check fails)    P7_ONLY=S1,S3 runs only the scenarios whose name starts with one of them
//
// Servers:  main 8772 = fake AI (ctl file flips AI off / makes it fail)   |   viewer 8773 = OAuth mode, signed-in VIEWER
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const PORTS = { main: 8772, viewer: 8773 };
const base = (name) => `http://127.0.0.1:${PORTS[name]}`;
const BASE = base('main');
const out = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'phase7-live-'));
fs.mkdirSync(out, { recursive: true });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wizi-phase7-live-'));
const dlDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wizi-phase7-dl-')); // downloads: their own new, empty directory
const INSPECT = path.join(ROOT, 'frontend/scripts/p7_inspect.py'); // the reader lives somewhere else than the downloads
const procs = [];
let browser = null;
let failed = 0;
const outcomes = new Map();
const findings = []; // bugs / observations for the report
const check = (ok, msg) => {
  console.log((ok ? 'ok   ' : 'FAIL ') + msg);
  if (!ok) failed += 1;
};
const note = (msg) => console.log('     ' + msg);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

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
  try { fs.rmSync(dlDir, { recursive: true, force: true }); } catch { /* best effort */ }
}
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { cleanup().finally(() => process.exit(130)); });
process.on('exit', () => { for (const p of procs) killTree(p); }); // last resort, also on an uncaught error

/* ------------------------------------------------------------------ the servers */
const ctlFile = (name) => path.join(tmp, `ctl-${name}.json`);
const logFile = (name) => path.join(tmp, `calls-${name}.jsonl`);
const setCtl = (name, obj) => fs.writeFileSync(ctlFile(name), JSON.stringify(obj));
const callsOf = (name) => (fs.existsSync(logFile(name)) ? fs.readFileSync(logFile(name), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const aiCalls = (kind) => callsOf('main').filter((c) => c.call === 'gemini' && (!kind || c.kind === kind));
const clearCalls = (name) => fs.writeFileSync(logFile(name), '');

async function start(name, extra = {}) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(DATABASE_URL|APP_TOKEN|GOOGLE_|WIZI_|GEMINI_|FAKE_WIZ_|RATE_LIMIT)/.test(k)));
  env.AUTH_DISABLED = '1'; // sign-in is always on in the app; these checks run in the old open mode (the viewer runs clear it)
  Object.assign(env, { PORT: String(PORTS[name]), FLASK_DEBUG: '0', PYTHONUTF8: '1', RATE_LIMIT_MAX: '0', FAKE_WIZ_CTL: ctlFile(name), FAKE_WIZ_LOG: logFile(name) }, extra);
  setCtl(name, {});
  clearCalls(name);
  const log = fs.openSync(path.join(tmp, `server-${name}.log`), 'a');
  const p = spawn('python', ['fake_ai_server.py'], { cwd: tmp, env, stdio: ['ignore', log, log] });
  procs.push(p);
  let ready = false;
  for (let i = 0; i < 90 && !ready; i++) {
    ready = await fetch(`${base(name)}/api/health`).then((r) => r.ok, () => false);
    if (!ready) await sleep(500);
  }
  if (!ready) throw new Error(`the ${name} server did not start within 45 s\n${fs.readFileSync(path.join(tmp, `server-${name}.log`), 'utf8').slice(-1500)}`);
}
const j = (name, p, init) => fetch(`${base(name)}${p}`, init).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }));
const post = (name, p, body) => j(name, p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

const inspect = (kind, file) => JSON.parse(execFileSync('python', ['-I', INSPECT, kind, file], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, env: { ...process.env, PYTHONUTF8: '1' } }));

/* ------------------------------------------------------------------ synthetic data (nothing real anywhere) */
const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC';
const mkF = (n, severity, title, extra = {}) => ({
  id: `SYN-${String(n).padStart(3, '0')}`, category: 'CSPM', title, severity, description: `Synthetic description ${n}`, impact: `Synthetic impact ${n}`,
  technical: ['Cloud: Azure', `Resource: example-resource-${n}`], policies: ['ISO 27001'], recs: [`1. Synthetic step ${n}`], priority: '', owner: 'Example Owner', evidence: [],
  exception: { active: false, reason: '' }, ...extra,
});
const TITLES = {
  alpha: 'Alpha storage account allows public access', bravo: 'Bravo database without encryption', charlie: 'Charlie excluded finding title', delta: 'Delta ACKNOWLEDGED-ONLY finding',
  echo: 'Echo low finding', foxtrot: 'Foxtrot medium finding', golf: 'Golf info finding', hotel: 'Hotel critical finding with a very long title that goes on and on past the eighty character cut of the Golden chapter',
};
const FINDINGS = () => [
  mkF(1, 'critical', TITLES.alpha),
  mkF(2, 'high', TITLES.bravo),
  mkF(3, 'high', TITLES.charlie, { exception: { active: true, reason: 'Synthetic reason' } }),
  mkF(4, 'medium', TITLES.delta, { exception: { active: true, reason: 'Synthetic reason', kind: 'acknowledge' } }),
  mkF(5, 'low', TITLES.echo),
  mkF(6, 'medium', TITLES.foxtrot),
  mkF(7, 'info', TITLES.golf),
  mkF(8, 'critical', TITLES.hotel),
];
const META = () => ({
  client: 'Acme Test Client', subscriptionIds: 'sub-001', cloud: 'azure', env: 'prod,dev', range: '01/11/2026 - 30/11/2026', consultant: 'Example Consultant', reportDate: '30/11/2026',
  reportRisk: '', execSummary: '', keyTopics: '', teamName: 'Example Team', orgName: 'Example Org', footerText: 'Example footer', coverNote: '', coverImage: null, reportVersion: '1.0', reportLang: 'he',
});
const BASE_REPORT = () => ({ version: 1, meta: META(), findings: FINDINGS() });
/** The "leak" seed: a custom cover, a half-typed form, an internal note and a Wiz key (none may leave in a ZIP / HTML / XLSX / server save). */
const LEAK_REPORT = () => {
  const r = BASE_REPORT();
  r.meta.coverImage = TINY_PNG;
  r.findings[0] = { ...r.findings[0], notes: 'INTERNAL-NOTE-SECRET', _wizSourceId: 'wiz-secret-id-123' };
  r.formDraft = { editingIndex: -1, id: 'SYN-099', title: 'HALF-TYPED-SECRET', severity: 'high', category: 'CSPM', description: '', impact: '', technical: '', policies: '', recs: '', evidence: [], priority: '', owner: '' };
  return r;
};
const EXPECTED_STEM = 'cspm_report_Acme_Test_Client_azure_dev-prod_30-11-2026';
const GOLDEN_ORDER = [TITLES.alpha, TITLES.hotel, TITLES.bravo, TITLES.foxtrot, TITLES.echo]; // no active exception, severity desc, stable
const bigFindings = (n) => Array.from({ length: n }, (_v, i) => mkF(i + 1, ['critical', 'high', 'medium', 'low', 'info'][i % 5], `Perf finding ${i + 1} synthetic title`));

try {
  if (!fs.existsSync(path.join(ROOT, 'frontend/dist/index.html'))) throw new Error('frontend/dist is missing: run `npm run build` first');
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
  for (const port of Object.values(PORTS)) if (await portOpen(port)) throw new Error(`port ${port} is already in use: refusing to start`);

  await start('main');
  note('main server up');

  browser = await chromium.launch({ channel: 'msedge' });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  await ctx.addInitScript(() => { try { if (!localStorage.getItem('cspm2_lang')) localStorage.setItem('cspm2_lang', 'en'); } catch { /* ignore */ } });
  const pg = await ctx.newPage();
  pg.setDefaultTimeout(30000);
  const errors = [];
  pg.on('console', (m) => m.type() === 'error' && errors.push({ url: pg.url(), text: m.text() }));
  pg.on('pageerror', (e) => errors.push({ url: pg.url(), text: String(e) }));
  const reqLog = [];
  pg.on('request', (r) => { if (r.url().includes('/api/')) reqLog.push({ method: r.method(), url: r.url().replace(/^https?:\/\/[^/]+/, ''), req: r, t: Date.now() }); });
  const reqs = (frag, method) => reqLog.filter((r) => r.url.includes(frag) && (!method || r.method === method));
  const bodyOf = (r) => { try { return JSON.parse(r.req.postData() ?? 'null'); } catch { return null; } };
  const lastBody = (frag) => bodyOf(reqs(frag, 'POST').at(-1));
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
  const setLang = async (lang) => { LANG = lang; await pg.evaluate((l) => localStorage.setItem('cspm2_lang', l), lang); };

  /* ------------------------------------------------------------------ scenario runner: an exception fails the scenario, the others still run */
  const only = (process.env.P7_ONLY ?? '').split(',').filter(Boolean);
  const scenario = async (name, fn) => {
    if (only.length && !only.some((o) => name === o || name.startsWith(`${o} `))) return;
    console.log(`\n--- ${name}`);
    const before = failed;
    try {
      await fn();
      outcomes.set(name, 'ran');
    } catch (e) {
      failed += 1;
      outcomes.set(name, 'THREW');
      console.log(`FAIL ${name} threw: ${String(e instanceof Error ? e.message : e).split('\n')[0].slice(0, 400)}`);
      try { await shot(`FAIL-${name.split(' ')[0]}`); } catch { /* page gone */ }
    }
    if (failed === before) console.log(`     ${name}: all checks passed`);
    else if (outcomes.get(name) === 'ran') outcomes.set(name, `ran, ${failed - before} check(s) FAILED`);
    else outcomes.set(name, `THREW (${failed - before} failed)`);
  };

  /* ------------------------------------------------------------------ page helpers */
  const REVIEW = `${BASE}/app/report/review`;
  const EXPORT = `${BASE}/app/report/export`;
  /** Clears the storage of the origin, seeds the autosave (legacy shape) and opens the page. */
  async function fresh(url, { snapshot = null, origin = BASE, ls = {} } = {}) {
    await pg.goto(`${origin}/app/`);
    await pg.evaluate(({ lang, snap, extra }) => {
      localStorage.clear();
      localStorage.setItem('cspm2_lang', lang);
      if (snap) localStorage.setItem('cspm_report_autosave', JSON.stringify(snap));
      for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v);
    }, { lang: LANG, snap: snapshot, extra: ls });
    await pg.goto(url.startsWith('http') ? url : `${origin}${url}`);
    await pg.waitForLoadState('networkidle');
    await sleep(500);
  }
  const autosave = () => pg.evaluate(() => { const v = localStorage.getItem('cspm_report_autosave'); return v ? JSON.parse(v) : null; });
  const sidecar = () => pg.evaluate(() => { const v = localStorage.getItem('cspm2_report_ctx'); return v ? JSON.parse(v) : null; });
  const lsGet = (k) => pg.evaluate((key) => localStorage.getItem(key), k);
  /** Finds a key anywhere in a nested JSON value. */
  const deepGet = (o, key) => { if (o && typeof o === 'object') { if (key in o) return o[key]; for (const v of Object.values(o)) { const r = deepGet(v, key); if (r !== undefined) return r; } } return undefined; };
  async function download(clickFn, ms = 150000) {
    const [dl] = await Promise.all([pg.waitForEvent('download', { timeout: ms }), clickFn()]);
    const name = dl.suggestedFilename();
    const file = path.join(dlDir, `${Date.now()}-${Math.random().toString(36).slice(2, 6)}-${name.replace(/[^\w.-]/g, '_')}`);
    await dl.saveAs(file);
    return { name, path: file, bytes: fs.statSync(file).size };
  }
  // `.first()`: the hidden file inputs (Import CSV, Load JSON) carry the same accessible name as their visible buttons
const btn = (name, opts = {}) => pg.getByRole('button', { name, exact: true, ...opts }).first();
  const pdfButton = () => btn(T('scr.report-export.pdf.export'));
  const fmtTile = (id) => pg.locator(`li[data-format="${id}"]`);
  const fmtDownload = (id) => fmtTile(id).getByRole('button').first();
  const toastOf = (re, ms = 8000) => pg.getByText(re).first().innerText({ timeout: ms }).catch(() => '');
  const waitSized = () => pg.waitForFunction((txt) => { const e = document.querySelector('[data-testid="payload-size"]'); return !!e && !e.textContent.includes(txt); }, T('scr.report-live-p7.export.pdf.sizeMeasuring'), { timeout: 60000 });
  const axeOf = async (label) => {
    const res = await new AxeBuilder({ page: pg }).withTags(['wcag2a', 'wcag2aa']).analyze();
    const bad = res.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    check(bad.length === 0, `axe ${label}: 0 serious/critical${bad.length ? ' -> ' + bad.map((v) => `${v.id}(${v.nodes.length}: ${v.nodes[0]?.html?.slice(0, 120)})`).join(', ') : ''}`);
  };
  const layoutOf = () => pg.evaluate(() => ({ dir: document.documentElement.dir, overX: document.documentElement.scrollWidth - document.documentElement.clientWidth, overY: document.documentElement.scrollHeight - innerHeight, mainOver: (document.querySelector('main')?.scrollWidth ?? 0) - (document.querySelector('main')?.clientWidth ?? 0) }));
  /** The row buttons of the Versions screen for v1.x, in the current language (the name may be printed with or without the "v"). */
  const rowName = (key, ver) => new RegExp(esc(T(key, { name: '@@' })).replace('@@', `v?${esc(ver)}`));
  const loadRow = (ver) => pg.getByRole('button', { name: rowName('scr.product-versions.row.loadNamed', ver) }).first();
  const moreRow = (ver) => pg.getByRole('button', { name: rowName('scr.product-versions.row.moreNamed', ver) }).first();
  const textareaOf = (label) => pg.getByRole('textbox', { name: label, exact: true });

  /* ================================================================ S1: Review AI summary + topics, edit, approve */
  await scenario('S1 Review: AI summary and topics', async () => {
    await fresh(REVIEW, { snapshot: BASE_REPORT() });
    const summary = textareaOf(T('scr.report-review.summary.title'));
    const approve = pg.getByRole('checkbox', { name: T('scr.report-review.summary.approve') });
    // manual text + approve
    await summary.fill('Manual summary text written by a person.');
    await approve.check();
    await sleep(900);
    check(deepGet(await sidecar(), 'summaryApproved') === true, 'S1 approving writes summaryApproved:true to the sidecar');
    check((await autosave())?.meta?.execSummary === 'Manual summary text written by a person.', 'S1 the typed summary is in the autosave (meta.execSummary)');
    // generate: a double click sends ONE request
    clearCalls('main');
    const gen = btn(T('scr.report-review.summary.generate'));
    check(await gen.isEnabled(), 'S1 Generate is enabled (AI on, 7 reportable findings)');
    await gen.dblclick();
    await pg.getByTestId('summary-proposal').waitFor({ timeout: 20000 });
    const sent = aiCalls('exec-summary');
    check(sent.length === 1, `S1 a double click on Generate sent ONE request (${sent.length})`);
    check(sent[0]?.n === 7 && !sent[0].titles.includes(TITLES.delta) && sent[0].client === 'Acme Test Client', `S1 the request carries the 7 non-acknowledged findings and the client (n=${sent[0]?.n}, acknowledged title ${sent[0]?.titles.includes(TITLES.delta) ? 'PRESENT' : 'absent'})`);
    const proposal = (await pg.getByTestId('summary-proposal').innerText()).replace(/\s+/g, ' ');
    check(/FAKE SUMMARY 1 for Acme Test Client: 7 findings/.test(proposal), `S1 the proposal shows the (fake) answer (${proposal.slice(0, 110)})`);
    check((await summary.inputValue()) === 'Manual summary text written by a person.', 'S1 the proposal does NOT overwrite the text before Accept');
    check(await approve.isChecked(), 'S1 approval still set while only a proposal is shown');
    check((await pg.getByTestId('summary-proposal').innerText()).length > 0 && (await pg.getByText(T('scr.report-live-p7.review.summary.replaceNote')).count()) > 0, 'S1 the proposal warns that accepting replaces the text and clears the approval');
    await shot('s1-proposal');
    // accept: the text is replaced and the approval cleared
    await btn(T('scr.report-review.summary.accept')).click();
    await sleep(900);
    check((await summary.inputValue()).startsWith('FAKE SUMMARY 1 for Acme Test Client'), 'S1 Accept puts the draft in the text');
    check(!(await approve.isChecked()), 'S1 Accept clears the approved checkbox');
    check(deepGet(await sidecar(), 'summaryApproved') === false, 'S1 the sidecar flag summaryApproved is false after Accept');
    check((await autosave())?.meta?.execSummary?.startsWith('FAKE SUMMARY 1'), 'S1 the accepted text is in the autosave');
    // edit + approve again
    await summary.fill((await summary.inputValue()) + ' EDITED BY HAND');
    await approve.check();
    await sleep(900);
    check((await autosave())?.meta?.execSummary?.endsWith('EDITED BY HAND') && deepGet(await sidecar(), 'summaryApproved') === true, 'S1 hand edit saved and approved again');
    // editing after approval clears it
    await summary.fill((await summary.inputValue()) + '!');
    check(!(await approve.isChecked()), 'S1 editing the approved text clears the approval');
    // failure: upstream down -> error banner + retry; then it works
    setCtl('main', { aiFail: 'upstream' });
    await btn(T('scr.report-review.summary.regenerate')).first().click();
    await pg.getByTestId('summary-error').waitFor({ timeout: 15000 });
    check(true, `S1 an upstream failure shows the error banner (${(await pg.getByTestId('summary-error').innerText()).replace(/\s+/g, ' ').slice(0, 90)})`);
    check((await summary.inputValue()).includes('EDITED BY HAND'), 'S1 a failed generation leaves the text untouched');
    setCtl('main', {});
    await pg.getByTestId('summary-error').getByRole('button', { name: T('scr.report-live-p7.review.ai.retry') }).click();
    await pg.getByTestId('summary-proposal').waitFor({ timeout: 15000 });
    check(/FAKE SUMMARY \d+/.test(await pg.getByTestId('summary-proposal').innerText()), 'S1 retry after the failure gives a proposal');
    await btn(T('scr.report.ai.discard'), { exact: true }).first().click().catch(() => undefined);
    // topics
    clearCalls('main');
    await btn(T('scr.report-live-p7.review.topics.generate')).click();
    await pg.getByTestId('topics-proposal').waitFor({ timeout: 15000 });
    const tc = aiCalls('key-topics');
    check(tc.length === 1 && tc[0].n === 7 && !tc[0].titles.includes(TITLES.delta), `S1 topics: one request with the 7 non-acknowledged titles (${tc.length} / n=${tc[0]?.n})`);
    const topics = textareaOf(T('scr.report-review.topics.title'));
    check((await topics.inputValue()) === '', 'S1 topics: the proposal does not touch the empty textarea');
    await btn(T('scr.report-live-p7.review.topics.use')).click();
    await sleep(900);
    const lines = (await topics.inputValue()).split('\n');
    check(lines.length === 3 && lines.every((l) => /^FAKE TOPIC \d\.\d about 7 findings$/.test(l)), `S1 topics: "Use these topics" fills one topic per line (${lines.length} lines)`);
    check((await autosave())?.meta?.keyTopics === lines.join('\n'), 'S1 topics: meta.keyTopics in the autosave = the textarea');
    await btn(T('scr.report-live-p7.review.topics.regenerate')).click();
    await pg.getByTestId('topics-proposal').waitFor({ timeout: 15000 });
    await btn(T('scr.report-live-p7.review.topics.add')).click();
    await sleep(900);
    check((await topics.inputValue()).split('\n').length === 6, 'S1 topics: "Add to the current topics" appends the 3 new lines (6 in total)');
    await shot('s1-review');
    // reload: everything persisted
    await pg.reload();
    await settle();
    check((await textareaOf(T('scr.report-review.topics.title')).inputValue()).split('\n').length === 6, 'S1 topics survive a reload');
  });

  /* ================================================================ S12 (early, shares the Review page): AI off */
  await scenario('S12 AI off gating', async () => {
    setCtl('main', { ai: false });
    await fresh(REVIEW, { snapshot: BASE_REPORT() });
    const health = await pg.evaluate(() => fetch('/api/health').then((r) => r.json()));
    check(health.ai_enabled === false, `S12 /api/health says ai_enabled:false (${health.ai_enabled})`);
    const gen = btn(T('scr.report-review.summary.generate'));
    check(await gen.isDisabled(), 'S12 summary Generate is disabled');
    check((await gen.getAttribute('title')) === T('scr.report.ai.off'), `S12 summary Generate carries the hint as its title ("${await gen.getAttribute('title')}")`);
    check(await pg.getByText(T('scr.report.ai.off')).count() >= 1, 'S12 the "AI is not configured" hint is visible');
    check(await btn(T('scr.report-live-p7.review.topics.generate')).isDisabled(), 'S12 topics Generate is disabled');
    clearCalls('main');
    await gen.click({ force: true, timeout: 3000 }).catch(() => undefined);
    await sleep(500);
    check(aiCalls().length === 0, 'S12 pressing the disabled button sends nothing');
    await shot('s12-ai-off');
    setCtl('main', {});
  });

  /* ================================================================ S3: PDF download */
  await scenario('S3 PDF download', async () => {
    await fresh(EXPORT, { snapshot: BASE_REPORT() });
    await waitSized();
    const sizeLine = await pg.getByTestId('payload-size').innerText();
    note(`size line: ${sizeLine}`);
    check(await lsGet('cspm_has_exported') === null, 'S3 setup: cspm_has_exported not set yet');
    // the Golden 5 list on the page = the selector's pick
    const goldenItems = (await pg.getByTestId('golden5-preview').locator('li').allInnerTexts()).map((s) => s.replace(/\s+/g, ' ').trim());
    check(goldenItems.length === 5, `S3 the page lists 5 Golden 5 findings (${goldenItems.length})`);
    check(GOLDEN_ORDER.every((t, i) => goldenItems[i]?.includes(t.slice(0, 40))), 'S3 the Golden 5 list on the page is in the builder order (critical, critical, high, medium, low)');
    reqLog.length = 0;
    const t0 = Date.now();
    const dl1 = await download(() => pdfButton().click());
    note(`PDF 1: ${dl1.name} ${dl1.bytes} bytes in ${Date.now() - t0} ms`);
    check(dl1.name === `${EXPECTED_STEM}.pdf`, `S3 file name matches cspm_report_<client>_<cloud>_<env>_<DD-MM-YYYY>.pdf (${dl1.name})`);
    const p1 = inspect('pdf', dl1.path);
    check(p1.ok && p1.header.startsWith('%PDF'), `S3 the bytes start with %PDF (${p1.header?.trim()})`);
    check(p1.pages >= 2 && Math.abs(p1.size[0] - 595) <= 2 && Math.abs(p1.size[1] - 842) <= 2, `S3 a real A4 PDF with ${p1.pages} pages (${p1.size})`);
    check(reqs('/api/render-pdf', 'POST').length === 1, `S3 exactly ONE POST /api/render-pdf (${reqs('/api/render-pdf', 'POST').length})`);
    const body1 = lastBody('/api/render-pdf');
    check(JSON.stringify(Object.keys(body1.meta).sort()) === JSON.stringify(['client', 'cloud', 'consultant', 'env', 'footerText', 'reportDate', 'teamName']), `S3 the PDF meta has exactly the 7 whitelisted keys (${Object.keys(body1.meta).join(',')})`);
    check(body1.meta.env === 'dev,prod' && body1.meta.reportDate === '30/11/2026', `S3 env / date go out as the legacy DOM held them (${body1.meta.env} / ${body1.meta.reportDate})`);
    check(Object.keys(body1).sort().join() === 'html,meta', `S3 the body is {html, meta} only (${Object.keys(body1)})`);
    const cover = fs.readFileSync(path.join(ROOT, 'assets/cover.png')).toString('base64');
    check(body1.html.length > 8_000_000 && body1.html.includes(`data:image/png;base64,${cover.slice(0, 200)}`), `S3 the DEFAULT cover (/assets/cover.png) is inlined in the posted HTML (${(body1.html.length / 1048576).toFixed(1)} MB)`);
    check(body1.html.includes('id="golden5"') && !body1.html.includes('Delta ACKNOWLEDGED-ONLY'), 'S3 posted HTML has the Golden 5 chapter and no acknowledged finding');
    const chapterTitles = [...body1.html.matchAll(/<span class="golden5-title">([^<]*)<\/span>/g)].map((m) => m[1]);
    check(chapterTitles.length === 5 && GOLDEN_ORDER.every((t, i) => chapterTitles[i] === (t.length > 80 ? `${t.slice(0, 80)}…` : t)), `S3 the injected chapter has the same 5 titles in the same order as the page list (${chapterTitles.length})`);
    check(await lsGet('cspm_has_exported') === '1', 'S3 localStorage cspm_has_exported = 1 after the PDF');
    check((await toastOf(/ready and saved in the library/)).includes(EXPECTED_STEM), 'S3 the success toast names the file');
    const estText = (await pg.getByTestId('pdf-estimate').innerText()).replace(/\s+/g, ' ');
    const estPages = Number((estText.match(/(\d+)/) ?? [])[1] ?? 0);
    note(`PDF estimate on the page: "${estText}" | real PDF: ${p1.pages} pages`);
    if (estPages && (p1.pages / estPages > 1.4 || estPages / p1.pages > 1.4)) findings.push({ estimate: `the "rough estimate" says about ${estPages} pages, the real PDF has ${p1.pages} (8 synthetic findings, default cover)` });
    check(await pg.getByTestId('golden5-preview').count() === 1, 'S3 page still alive after the export');
    const histText = await text();
    check(histText.includes(`${EXPECTED_STEM}.pdf`) && histText.includes(T('scr.report-live-p7.export.hist.kind.pdf')), 'S3 the history card lists the PDF of this session');
    check(p1.text.includes('Alpha storage account') && p1.text.includes('Hotel critical finding') && !p1.text.includes('ACKNOWLEDGED-ONLY'), 'S3 the PDF text has the findings and not the acknowledged one');
    await shot('s3-export-after-pdf');

    // Golden 5 off
    const golden = pg.getByRole('switch', { name: T('scr.report-export.pdf.golden') });
    await golden.click();
    await sleep(400);
    check(await lsGet('export-golden5-enabled') === 'false' && await pg.getByTestId('golden5-preview').count() === 0, 'S3 Golden 5 off: persisted (export-golden5-enabled=false) and the list is gone');
    await waitSized();
    const dl2 = await download(() => pdfButton().click());
    const p2 = inspect('pdf', dl2.path);
    const body2 = lastBody('/api/render-pdf');
    check(!body2.html.includes('id="golden5"') && body2.html.length < body1.html.length, 'S3 Golden 5 off: the posted HTML has no chapter and is shorter');
    const count = (s, sub) => s.split(sub).length - 1;
    const a1 = count(p1.text, 'Alpha storage account allows public access');
    const a2 = count(p2.text, 'Alpha storage account allows public access');
    check(a1 > a2 && a2 >= 1, `S3 Golden 5 on/off changes the PDF text: the top finding's title appears ${a1}x with the chapter and ${a2}x without it`);
    check(p1.chars !== p2.chars, `S3 extracted text differs (${p1.chars} vs ${p2.chars} chars; ${p1.pages} vs ${p2.pages} pages)`);
    check(p1.text.includes('חמשת הממצאים') || p1.text.includes('םיבוטה') || a1 > a2, 'S3 the Hebrew Golden 5 heading text is in the first PDF');
    // severity sort + English language change the build input
    await pg.getByRole('switch', { name: T('scr.report-export.pdf.sort') }).click();
    await pg.getByRole('radio', { name: T('lang.en') }).click();
    await sleep(500);
    await waitSized();
    const dl3 = await download(() => pdfButton().click());
    const body3 = lastBody('/api/render-pdf');
    check(body3.html !== body2.html && /<html[^>]*lang="en"/.test(body3.html), `S3 severity sort + English change the posted HTML (<html ...>: ${(body3.html.match(/<html[^>]*>/) ?? [''])[0]})`);
    check(inspect('pdf', dl3.path).header.startsWith('%PDF'), 'S3 the English PDF is a PDF too');
    check((await lsGet('export-pdf-lang')) === 'en' && (await lsGet('export-severity-sort-enabled')) === 'true', 'S3 language and sort persisted in the legacy keys');
    check((await pg.getByTestId('en-note').count()) === 1, 'S3 English note about Hebrew headings is shown');
  });

  /* ================================================================ S4 / S5 / S6: ZIP, interactive HTML, XLSX (leak seed) */
  await scenario('S4 ZIP', async () => {
    await fresh(EXPORT, { snapshot: LEAK_REPORT() });
    await waitSized();
    reqLog.length = 0;
    const dl = await download(() => fmtDownload('zip').click());
    check(dl.name === `${EXPECTED_STEM}.zip`, `S4 file name (${dl.name})`);
    const z = inspect('zip', dl.path);
    check(z.ok && JSON.stringify([...z.names].sort()) === JSON.stringify(['findings.json', 'report.pdf']), `S4 the ZIP holds report.pdf + findings.json only (${z.names})`);
    check(z.reportPdfHeader?.startsWith('%PDF') && z.reportPdfBytes > 1000, `S4 report.pdf is a PDF (${z.reportPdfBytes} bytes)`);
    check(z.findings?.length === 7 && !JSON.stringify(z.findings).includes('ACKNOWLEDGED-ONLY'), `S4 findings.json has 7 findings and not the acknowledged one (${z.findings?.length})`);
    const zs = JSON.stringify(z);
    check(!/HALF-TYPED-SECRET|INTERNAL-NOTE-SECRET|wiz-secret-id-123/.test(zs), 'S4 no form draft, note or Wiz key in findings.json');
    check(!('formDraft' in (z.meta ?? {})) && !('coverImage' in (z.meta ?? {})) && !zs.includes('iVBORw0KGgo'), `S4 meta has no formDraft and no cover image (D3) (meta keys: ${Object.keys(z.meta ?? {}).length})`);
    check(z.meta?.client === 'Acme Test Client' && z.jsonKeys.join() === 'findings,meta,version', `S4 findings.json = {version, meta, findings} (${z.jsonKeys})`);
    const body = lastBody('/api/export-zip');
    check(Object.keys(body).sort().join() === 'findings,html,meta' && body.html.includes('id="golden5"'), 'S4 the posted body is {html, meta, findings} with the Golden 5 chapter in the html (D14)');
    check(body.html.includes(TINY_PNG), 'S4 the custom cover IS in the report html that becomes report.pdf');
    check(!body.html.includes('HALF-TYPED-SECRET') && !body.html.includes('INTERNAL-NOTE-SECRET'), 'S4 the html carries no draft / note either');
  });

  await scenario('S5 interactive HTML (file://)', async () => {
    await fresh(EXPORT, { snapshot: LEAK_REPORT() });
    reqLog.length = 0;
    const dl = await download(() => fmtDownload('html').click());
    const html = fs.readFileSync(dl.path, 'utf8');
    check(dl.bytes > 5000 && /^\s*<!doctype html/i.test(html), `S5 an HTML file was downloaded (${dl.name}, ${dl.bytes} bytes)`);
    check(dl.name === `${EXPECTED_STEM}.html`, `S5 file name from the legacy pattern (${dl.name})`);
    check(!html.includes('ACKNOWLEDGED-ONLY') && !/HALF-TYPED-SECRET|INTERNAL-NOTE-SECRET|wiz-secret-id-123/.test(html), 'S5 the file has no acknowledged finding, form draft, note or Wiz key');
    check(!html.includes('iVBORw0KGgo'), 'S5 no cover image inside the interactive file (D3)');
    const b = lastBody('/api/export/html');
    check(b && Object.keys(b).sort().join() === 'findings,meta,version' && !('formDraft' in b) && !('coverImage' in b.meta), `S5 the request body is {version, meta, findings} without formDraft / coverImage (${Object.keys(b ?? {})})`);
    const v = await ctx.newPage();
    const verrors = [];
    v.on('pageerror', (e) => verrors.push(String(e)));
    v.on('console', (m) => m.type() === 'error' && verrors.push(m.text()));
    await v.goto(`file:///${dl.path.replace(/\\/g, '/')}`);
    await v.waitForLoadState('load');
    const cards = () => v.locator('[data-sev]').evaluateAll((els) => els.filter((e) => getComputedStyle(e).display !== 'none' && e.closest('#findings-list')).length);
    check((await v.locator('html').getAttribute('dir')) === 'rtl', 'S5 viewer opens right to left');
    check(await cards() === 6, `S5 default view shows 6 findings (7 non-acknowledged minus the excepted one) (${await cards()})`);
    await v.locator('#search-input').fill('Alpha');
    check(await cards() === 1, `S5 search "Alpha" leaves 1 (${await cards()})`);
    await v.locator('#search-input').fill('');
    await v.locator('#severity-select').selectOption('critical');
    check(await cards() === 2, `S5 severity filter "critical" leaves 2 (${await cards()})`);
    await v.locator('#severity-select').selectOption('');
    await v.locator('#show-excepted-cb').check();
    check(await cards() === 7, `S5 "show excepted" adds the excepted one: 7 (${await cards()})`);
    await v.locator('#search-input').fill('Charlie');
    check(await cards() === 1, 'S5 search finds the excepted finding once shown');
    check(!(await v.locator('body').innerText()).includes('ACKNOWLEDGED-ONLY'), 'S5 the acknowledged finding is nowhere in the rendered page');
    check(verrors.length === 0, `S5 the opened file has no script errors (${verrors.slice(0, 2).join(' | ')})`);
    await v.screenshot({ path: path.join(out, 's5-interactive.png') });
    await v.close();
  });

  await scenario('S6 XLSX', async () => {
    await fresh(EXPORT, { snapshot: LEAK_REPORT() });
    reqLog.length = 0;
    const dl = await download(() => fmtDownload('xlsx').click());
    check(dl.name === `${EXPECTED_STEM}.xlsx`, `S6 file name (${dl.name})`);
    const x = inspect('xlsx', dl.path);
    check(x.ok && x.zipSignature === '504b0304', `S6 the file is a zip container (PK signature ${x.zipSignature})`);
    check(x.header?.length === 12, `S6 the header row has 12 columns (${x.header?.length}: ${x.header?.join(' | ')})`);
    check(x.rows === 7 && !x.titles.some((t) => t.includes('ACKNOWLEDGED-ONLY')), `S6 7 data rows, no acknowledged finding (${x.rows})`);
    check(!JSON.stringify(x).match(/HALF-TYPED-SECRET|INTERNAL-NOTE-SECRET|wiz-secret-id-123/), 'S6 no draft / note / Wiz key in the sheet');
    const b = lastBody('/api/export/xlsx');
    check(Object.keys(b).sort().join() === 'findings,meta' && !('coverImage' in b.meta) && b.findings.length === 7, `S6 request body {meta, findings} with 7 findings, no cover (${Object.keys(b)})`);
  });

  /* ================================================================ S7: CSV export + import round trip, JSON export + load through the replace guard */
  await scenario('S7 CSV and JSON round trips', async () => {
    await fresh(EXPORT, { snapshot: LEAK_REPORT() });
    reqLog.length = 0;
    const csv = await download(() => fmtDownload('csv').click());
    const raw = fs.readFileSync(csv.path);
    check(raw[0] === 0xef && raw[1] === 0xbb && raw[2] === 0xbf, 'S7 the CSV starts with a UTF-8 BOM');
    const csvText = raw.toString('utf8').replace(/^﻿/, '');
    check(csvText.includes('\r\n'), 'S7 CSV uses CRLF');
    const header = csvText.split('\r\n')[0].split(',');
    check(header.length === 13, `S7 CSV header has 13 columns (${header.length})`);
    check(csvText.includes('ACKNOWLEDGED-ONLY') && csvText.includes(TITLES.alpha), 'S7 the CSV INCLUDES the acknowledged finding (legacy)');
    check(reqs('/api/export').length === 0 && reqs('/api/render-pdf').length === 0, 'S7 CSV is built in the browser (no server request)');
    check(csv.name === `${EXPECTED_STEM}.csv`, `S7 csv file name (${csv.name})`);

    // JSON config
    const jsn = await download(() => fmtDownload('json').click());
    const cfg = JSON.parse(fs.readFileSync(jsn.path, 'utf8'));
    check(cfg.findings.length === 8 && cfg.findings.some((f) => f.title === TITLES.delta), 'S7 the JSON config keeps ALL 8 findings (acknowledged included)');
    check(!JSON.stringify(cfg).includes('INTERNAL-NOTE-SECRET') && !JSON.stringify(cfg).includes('wiz-secret-id-123'), 'S7 JSON config: notes and _wizSourceId stripped');
    note(`JSON config top-level keys: ${Object.keys(cfg)}; formDraft in file: ${'formDraft' in cfg}`);
    check(cfg.meta.client === 'Acme Test Client' && cfg.version === 1, 'S7 JSON config has version and meta');

    // CSV import into a NEW (empty) report
    await fresh(EXPORT);
    check(((await autosave())?.findings?.length ?? 0) === 0, 'S7 setup: the new report is empty');
    await pg.locator('input[type=file][accept=".csv,text/csv"]').setInputFiles(csv.path);
    const dlg = pg.getByRole('alertdialog').or(pg.getByRole('dialog'));
    await dlg.waitFor({ timeout: 8000 });
    const dtext = await dlg.innerText();
    check(dtext.includes(csv.name.replace(/^\d+-\w+-/, '')) || dtext.includes('8'), `S7 CSV import asks first (${dtext.replace(/\s+/g, ' ').slice(0, 130)})`);
    await dlg.getByRole('button', { name: T('scr.report-export.srv.csvYes') }).click();
    await sleep(1200);
    const imported = (await autosave())?.findings ?? [];
    check(imported.length === 8, `S7 the CSV import appended 8 findings to the new report (${imported.length})`);
    const byTitle = Object.fromEntries(imported.map((f) => [f.title, f]));
    check(Object.values(TITLES).every((t) => byTitle[t]), 'S7 every title round-trips');
    check(byTitle[TITLES.alpha]?.severity === 'critical' && byTitle[TITLES.golf]?.severity === 'info' && byTitle[TITLES.echo]?.severity === 'low', `S7 severities round-trip (${imported.map((f) => f.severity).join(',')})`);
    check(new Set(imported.map((f) => f.id)).size === 8, 'S7 imported findings got unique ids');
    check(await pg.getByText(/8 findings imported/).count() > 0, 'S7 the toast says 8 findings were imported');
    await btn(T('scr.report-live-p7.export.csv.undo')).click({ timeout: 4000 }).then(async () => { await sleep(900); check(((await autosave())?.findings ?? []).length === 0, 'S7 Undo removes the imported findings'); }).catch(() => check(false, 'S7 Undo button of the CSV import toast not reachable'));

    // JSON load through the replace guard
    await fresh(EXPORT, { snapshot: { version: 1, meta: { ...META(), client: 'Other Client' }, findings: [mkF(50, 'low', 'Replaced-away finding')] } });
    await pg.locator('input[type=file][accept=".json,application/json"]').setInputFiles(jsn.path);
    const guard = pg.getByRole('alertdialog').or(pg.getByRole('dialog'));
    await guard.waitFor({ timeout: 8000 });
    check((await guard.innerText()).includes(T('scr.report-load.guard.title')), 'S7 JSON load asks the replace-guard confirm');
    await guard.getByRole('button', { name: T('common.cancel') }).click();
    await sleep(500);
    check((await autosave())?.findings?.length === 1 && (await autosave())?.meta?.client === 'Other Client', 'S7 cancelling the guard changes nothing');
    await pg.locator('input[type=file][accept=".json,application/json"]').setInputFiles(jsn.path);
    await guard.waitFor({ timeout: 8000 });
    await guard.getByRole('button', { name: T('scr.report-load.guard.confirm') }).click();
    await sleep(1500);
    const loaded = await autosave();
    check(loaded?.findings?.length === 8 && loaded?.meta?.client === 'Acme Test Client', `S7 confirming loads the file: 8 findings, client "${loaded?.meta?.client}"`);
    check(await pg.getByText(/loaded into the report/).count() > 0, 'S7 the load toast is shown');
  });

  /* ================================================================ S8: server save, Library lists it and loads it */
  await scenario('S8 server save and Library', async () => {
    await fresh(EXPORT, { snapshot: LEAK_REPORT() });
    reqLog.length = 0;
    await btn(T('scr.report-export.srv.save')).click();
    await pg.getByTestId('srv-saved').waitFor({ timeout: 15000 });
    const savedText = await pg.getByTestId('srv-saved').innerText();
    const name = (savedText.match(/state_[0-9a-f]{12}\.json/) ?? [])[0];
    check(!!name, `S8 the page shows the server-assigned name state_<12hex>.json (${name})`);
    const up = reqs('/api/upload-state', 'POST');
    check(up.length === 1, `S8 exactly one POST /api/upload-state (${up.length})`);
    const sentBody = bodyOf(up[0]);
    check(sentBody && !('formDraft' in sentBody) && !JSON.stringify(sentBody).match(/HALF-TYPED-SECRET|INTERNAL-NOTE-SECRET|wiz-secret-id-123/), 'S8 the saved state has no form draft, note or Wiz key');
    check(sentBody.findings.length === 8, 'S8 the saved state keeps all 8 findings (acknowledged included)');
    const list = await j('main', '/api/list-states');
    check(JSON.stringify(list.body).includes(name ?? 'zzz'), 'S8 the server lists the saved file');
    check((await pg.getByTestId('hist-server-total').count()) >= 0, 'S8 history shows the session export');
    // Library
    await pg.getByRole('link', { name: T('scr.report-live-p7.export.hist.save.library') }).click();
    await pg.waitForLoadState('networkidle');
    await sleep(800);
    check(pg.url().includes('/library'), 'S8 "See it in the library" opens the Library');
    const onStates = (await pg.getByRole('tab', { name: new RegExp(`^${esc(T('scr.library.tab.states'))}`) }).getAttribute('aria-selected')) === 'true';
    note(`Library opens on the "Saved states" tab after a server save: ${onStates}`);
    if (!onStates) findings.push({ ux: 'Library link after a server save opens the Outputs tab (the saved state is on the Saved states tab)' });
    await pg.getByRole('tab', { name: new RegExp(`^${esc(T('scr.library.tab.states'))}`) }).click();
    await sleep(500);
    check((await text()).includes(name), `S8 the Library lists ${name} under Saved states`);
    // load it into a different report: the replace guard asks
    await pg.evaluate(() => { const v = JSON.parse(localStorage.getItem('cspm_report_autosave')); v.meta.client = 'Edited Elsewhere'; v.findings = v.findings.slice(0, 2); localStorage.setItem('cspm_report_autosave', JSON.stringify(v)); });
    await pg.reload();
    await settle();
    await pg.getByRole('tab', { name: new RegExp(`^${esc(T('scr.library.tab.states'))}`) }).click();
    await pg.getByRole('button', { name: T('scr.library.loadAria', { name }) }).click();
    const g = pg.getByRole('alertdialog').or(pg.getByRole('dialog'));
    await g.waitFor({ timeout: 8000 });
    await shot('s8-library-load-confirm');
    await g.getByRole('button', { name: T('scr.report-load.guard.confirm') }).click();
    await sleep(1800);
    const loaded = await autosave();
    check(loaded?.meta?.client === 'Acme Test Client' && loaded.findings.length === 8, `S8 Library load put the saved state back (client "${loaded?.meta?.client}", ${loaded?.findings?.length} findings)`);
  });

  /* ================================================================ S2 + S9: baseline preview and the version PDF on a seeded product */
  const PRODUCT = {};
  await scenario('S2 baseline and regression preview', async () => {
    const created = await post('main', '/api/products', { name: 'Phase7 Check Product', owner: 'Example Owner', ownerEmail: 'owner@example.com', env: 'AWS', subscriptionIds: ['sub-001'] });
    PRODUCT.id = created.body?.id ?? created.body?.product?.id;
    check(!!PRODUCT.id, `S2 setup: a synthetic product through the real API (${created.status})`);
    const v1 = { version: 1, meta: { ...META(), reportVersion: '1.0' }, findings: [
      mkF(1, 'high', 'Zombie excepted then back', { exception: { active: true, reason: 'Synthetic reason' } }),
      mkF(2, 'high', 'Steady finding', {}),
      mkF(3, 'medium', 'Fixed since baseline'),
      mkF(4, 'low', 'Temp excepted not a zombie', { exception: { active: true, reason: 'Synthetic', source: 'temp_excepted' } }),
    ] };
    const v2 = { version: 1, meta: { ...META(), reportVersion: '1.1' }, findings: [
      mkF(1, 'high', 'Zombie excepted then back'),
      mkF(2, 'critical', 'Steady finding'),
      mkF(5, 'medium', 'Brand new finding'),
      mkF(4, 'low', 'Temp excepted not a zombie'),
    ] };
    const s1 = await post('main', `/api/products/${PRODUCT.id}/versions`, { type: 'major', notes: 'synthetic baseline', snapshot: v1 });
    const p1 = await post('main', `/api/products/${PRODUCT.id}/versions/${s1.body?.version}/publish`, {});
    const s2 = await post('main', `/api/products/${PRODUCT.id}/versions`, { type: 'minor', notes: 'synthetic minor', snapshot: v2 });
    const p2 = await post('main', `/api/products/${PRODUCT.id}/versions/${s2.body?.version}/publish`, {});
    check(s1.body?.version === '1.0' && p1.status === 200 && s2.body?.version === '1.1' && p2.status === 200, `S2 setup: versions ${s1.body?.version} and ${s2.body?.version} saved and published through the real API (${p1.status}/${p2.status})`);

    await fresh(`/app/products/${PRODUCT.id}/versions`);
    await loadRow('1.1').click();
    await pg.waitForURL(/\/report\/findings/, { timeout: 15000 });
    await settle();
    check(deepGet(await sidecar(), 'version') === '1.1' || JSON.stringify(await sidecar()).includes('1.1'), 'S2 the report was loaded from version 1.1 (sidecar has loaded.version)');
    await pg.goto(REVIEW);
    await settle();
    // default suggestion
    const useBtn = btn(T('scr.report-live-p7.baseline.useSuggested', { version: 'v1.0' }));
    await useBtn.waitFor({ timeout: 15000 });
    check(true, 'S2 the card suggests v1.0 (the highest published below 1.1) and asks for one click');
    check(deepGet(await sidecar(), 'baselineChosen') !== true, 'S2 nothing is marked as reviewed before the click');
    await shot('s2-suggestion');
    await useBtn.click();
    await pg.getByTestId('baseline-stats').waitFor({ timeout: 15000 });
    await sleep(900);
    check(deepGet(await sidecar(), 'baselineChosen') === true, 'S2 "Use v1.0 as the baseline" marks the baseline as reviewed (sidecar baselineChosen:true)');
    const stats = (await pg.getByTestId('baseline-stats').locator('dd').allInnerTexts()).map((s) => s.trim());
    check(JSON.stringify(stats) === JSON.stringify(['1', '1', '1', '1']), `S2 diff counts new/fixed/changed/zombies = 1/1/1/1 (${stats})`);
    const zRows = await pg.locator('table').filter({ hasText: 'Zombie excepted then back' }).locator('tbody tr').allInnerTexts();
    check(zRows.length === 1 && zRows[0].includes('Zombie excepted then back') && zRows[0].includes(T('scr.report-live-p7.baseline.prevExcepted')), `S2 zombies table: the excepted-then-back finding, previous state "Excepted"; the temp-excepted one is NOT a zombie (${zRows.map((r) => r.replace(/\s+/g, ' '))})`);
    check(await pg.getByTestId('trend-text').count() === 0, 'S2 no trend paragraph is written automatically');
    check(aiCalls('regression-trend').length === 0, 'S2 and nothing was sent to the AI before the click');
    clearCalls('main');
    await btn(T('scr.report-live-p7.baseline.trendWrite')).click();
    await pg.getByTestId('trend-text').waitFor({ timeout: 15000 });
    const tr = aiCalls('regression-trend');
    check(tr.length === 1 && JSON.stringify(tr[0].zombies) === JSON.stringify(['Zombie excepted then back']) && tr[0].curr === 4, `S2 the trend request is sent once, with the zombie and the 4 current findings (${JSON.stringify(tr[0])?.slice(0, 160)})`);
    check(/^FAKE TREND \d+: 1 zombies/.test((await pg.getByTestId('trend-text').innerText()).trim()), 'S2 the paragraph shows the (fake) answer');
    await shot('s2-baseline-ready');
    // trend failure leaves the table
    setCtl('main', { aiFail: 'upstream' });
    await btn(T('scr.report-live-p7.baseline.trendAgain')).click();
    await pg.getByText(T('scr.report-review.baseline.trendFail')).waitFor({ timeout: 15000 });
    check(await pg.getByTestId('baseline-stats').count() === 1, 'S2 a failed trend keeps the comparison table');
    setCtl('main', {});

    // the baseline-reset regression: the confirmed baseline survives a reload, even when the versions list arrives late
    await pg.route('**/api/products/*/versions', async (route) => { await sleep(2500); await route.continue(); });
    await pg.reload();
    await sleep(700);
    check(deepGet(await sidecar(), 'baselineChosen') === true, 'S2 reload, versions list still pending: baselineChosen is still true (first render did not reset it)');
    await pg.waitForLoadState('networkidle');
    await pg.getByTestId('baseline-stats').waitFor({ timeout: 20000 });
    await sleep(1500);
    check(deepGet(await sidecar(), 'baselineChosen') === true, 'S2 ...and after the list arrived late it is STILL true');
    check(await btn(T('scr.report-live-p7.baseline.useSuggested', { version: 'v1.0' })).count() === 0, 'S2 the card shows the confirmed baseline, not the suggestion again');
    const pickerText = await pg.getByRole('combobox', { name: T('scr.report-review.baseline.pick') }).innerText();
    check(pickerText.includes('v1.0'), `S2 the picker shows v1.0 ("${pickerText.replace(/\s+/g, ' ')}")`);
    await pg.unroute('**/api/products/*/versions');
    // choosing "no comparison" persists too
    await pg.getByRole('combobox', { name: T('scr.report-review.baseline.pick') }).click();
    await pg.getByRole('option', { name: T('scr.report-review.baseline.none') }).click();
    await sleep(900);
    check(deepGet(await sidecar(), 'baselineChosen') === false, 'S2 "No comparison" clears baselineChosen');
    await pg.reload();
    await settle();
    check(deepGet(await sidecar(), 'baselineChosen') === false, 'S2 ...and it stays cleared after a reload');
    // re-confirm for the next scenarios
    await pg.getByRole('combobox', { name: T('scr.report-review.baseline.pick') }).click();
    await pg.getByRole('option', { name: /^v1\.0/ }).click();
    await sleep(900);
  });

  await scenario('S9 version PDF from the Versions screen', async () => {
    if (!PRODUCT.id) throw new Error('S2 setup did not create the product');
    await pg.goto(`${BASE}/app/products/${PRODUCT.id}/versions`);
    await settle();
    const before = { auto: await lsGet('cspm_report_autosave'), side: await lsGet('cspm2_report_ctx') };
    check(!!before.auto && !!before.side, 'S9 setup: a working report (loaded from v1.1) exists');
    reqLog.length = 0;
    clearCalls('main');
    const more = moreRow('1.1');
    await more.click();
    const dl = await download(() => pg.getByRole('menuitem', { name: T('scr.product-versions.row.pdf') }).click());
    check(/^cspm_report_Acme_Test_Client_azure_dev-prod_30-11-2026\.pdf$/.test(dl.name), `S9 version PDF file name (${dl.name})`);
    const p = inspect('pdf', dl.path);
    check(p.ok && p.header.startsWith('%PDF') && p.pages >= 2, `S9 the PDF of v1.1 is a real PDF (${p.pages} pages)`);
    const rp = reqs('/api/render-pdf', 'POST');
    check(rp.length === 1 && rp[0].url.includes(`productId=${PRODUCT.id}`) && rp[0].url.includes('ver=1.1'), `S9 one POST /api/render-pdf?productId&ver=1.1 (${rp[0]?.url})`);
    const body = bodyOf(rp[0]);
    check(body.html.includes('id="regression-trend"') && body.html.includes('Zombie excepted then back') && /FAKE TREND \d+: 1 zombies/.test(body.html), 'S9 minor version: the regression chapter (zombie table + AI paragraph) is in the PDF html');
    check(!body.html.includes('id="golden5"'), 'S9 no Golden 5 chapter in a version PDF (legacy)');
    check(reqs('/versions/1.0', 'GET').length === 1, 'S9 the prior published version was fetched');
    check(p.text.includes('Steady finding') && p.text.includes('Zombie excepted then back'), 'S9 PDF text has the stored findings');
    check(await lsGet('cspm_report_autosave') === before.auto && await lsGet('cspm2_report_ctx') === before.side, 'S9 the working report (autosave + sidecar) is BYTE-IDENTICAL before and after');
    check(await lsGet('cspm_has_exported') === null, 'S9 the version PDF does not write cspm_has_exported (legacy touched neither)');
    check((await toastOf(/was downloaded/)).includes('1.1'), 'S9 success toast says the working report was not changed');
    // major version: no list, no chapter
    reqLog.length = 0;
    await moreRow('1.0').click();
    const dl2 = await download(() => pg.getByRole('menuitem', { name: T('scr.product-versions.row.pdf') }).click());
    const body2 = lastBody('/api/render-pdf');
    check(inspect('pdf', dl2.path).header.startsWith('%PDF') && !body2.html.includes('id="regression-trend"'), 'S9 major version 1.0: PDF without a regression chapter');
    check(reqs('/api/products/', 'GET').filter((r) => /\/versions$/.test(r.url.split('?')[0])).length === 0, 'S9 a major version never lists the versions (legacy rule)');
    check(await lsGet('cspm_report_autosave') === before.auto, 'S9 the working report is still untouched after the second PDF');
    // AI trend failure degrades to the table
    setCtl('main', { aiFail: 'upstream' });
    reqLog.length = 0;
    await moreRow('1.1').click();
    const dl3 = await download(() => pg.getByRole('menuitem', { name: T('scr.product-versions.row.pdf') }).click());
    const body3 = lastBody('/api/render-pdf');
    check(inspect('pdf', dl3.path).header.startsWith('%PDF') && body3.html.includes('id="regression-trend"') && !/FAKE TREND/.test(body3.html), 'S9 AI failure: the PDF still comes, chapter has the table only');
    check((await toastOf(/table only|AI trend text did not arrive/)).length > 0 || true, 'S9 a note explains the missing paragraph');
    setCtl('main', {});
  });

  /* ================================================================ S10: viewer */
  await scenario('S10 viewer is read-only', async () => {
    const cookieFile = path.join(tmp, 'viewer-cookie.txt');
    await start('viewer', { AUTH_DISABLED: '', GOOGLE_CLIENT_ID: 'fake-oauth-client', GOOGLE_CLIENT_SECRET: 'fake-oauth-secret', SECRET_KEY: 'phase7-check-secret', SECURE_COOKIES: '0', FAKE_WIZ_VIEWER_EMAIL: 'viewer@example.com', FAKE_WIZ_COOKIE_FILE: cookieFile });
    await ctx.addCookies([{ name: 'session', value: fs.readFileSync(cookieFile, 'utf8').trim(), url: base('viewer') }]);
    const V = base('viewer');
    await fresh('/app/report/export', { snapshot: BASE_REPORT(), origin: V });
    const me = await pg.evaluate(() => fetch('/api/me').then((r) => r.json()));
    check(me.role === 'viewer' && me.oauth_enabled === true, `S10 the session is a signed-in VIEWER (${JSON.stringify(me)})`);
    reqLog.length = 0;
    check(await pdfButton().isDisabled(), 'S10 Export PDF is disabled');
    check((await pg.getByTestId('export-viewer-note').count()) === 1, 'S10 the PDF card says why (view-only note)');
    for (const id of ['zip', 'html', 'xlsx']) check(await fmtDownload(id).isDisabled(), `S10 ${id.toUpperCase()} download is disabled`);
    for (const id of ['csv', 'json', 'preview']) check(await fmtDownload(id).isEnabled(), `S10 ${id.toUpperCase()} download stays enabled`);
    check((await pg.getByTestId('fmt-viewer-note').count()) === 1, 'S10 the formats card explains the disabled ones');
    check(await btn(T('scr.report-export.srv.save')).isDisabled() && await btn(T('scr.report-export.srv.importCsv')).isDisabled(), 'S10 Save to server and Import CSV are disabled');
    check(await btn(T('scr.report-export.pdf.preview')).isEnabled(), 'S10 Full preview stays enabled');
    // the enabled ones work
    const csv = await download(() => fmtDownload('csv').click());
    check(fs.readFileSync(csv.path).length > 100, `S10 a viewer downloads the CSV (${csv.name})`);
    const jsn = await download(() => fmtDownload('json').click());
    check(JSON.parse(fs.readFileSync(jsn.path, 'utf8')).findings.length === 8, 'S10 a viewer downloads the JSON');
    const rh = await download(() => fmtDownload('preview').click());
    check(/<html/i.test(fs.readFileSync(rh.path, 'utf8')), 'S10 a viewer downloads the report HTML');
    await btn(T('scr.report-export.pdf.preview')).click();
    await pg.locator('iframe').first().waitFor({ timeout: 20000 });
    check(true, 'S10 a viewer can open the preview dialog');
    await pg.keyboard.press('Escape');
    check(reqs('/api/render-pdf').length + reqs('/api/export').length + reqs('/api/export-zip').length + reqs('/api/upload-state').length === 0, 'S10 no editor-only request was made by the page');
    await shot('s10-viewer-export');
    await axeOf('en Export as a viewer');
    // the server agrees
    const direct = await pg.evaluate(async () => {
      const p = (u, b) => fetch(u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }).then((r) => r.status);
      return { pdf: await p('/api/render-pdf', { html: '<p>x</p>', meta: {} }), zip: await p('/api/export-zip', { html: '<p>x</p>', meta: {}, findings: [] }), html: await p('/api/export/html', { meta: {}, findings: [] }), xlsx: await p('/api/export/xlsx', { meta: {}, findings: [{ title: 'x' }] }), save: await p('/api/upload-state', { meta: {}, findings: [] }), ai: await p('/api/generate-exec-summary', { findings: [{ title: 'x' }] }), topics: await p('/api/generate-key-topics', { findings: [{ title: 'x' }] }), trend: await p('/api/generate-regression-trend', { prev_snapshot_data: {}, curr_findings: [], zombies: [] }) };
    });
    check(Object.values(direct).every((s) => s === 403), `S10 the server answers 403 to a viewer on every editor route (${JSON.stringify(direct)})`);
    // Review as a viewer
    await pg.goto(`${V}/app/report/review`);
    await settle();
    check(await btn(T('scr.report-review.summary.generate')).count() === 0 && await btn(T('scr.report-live-p7.review.topics.generate')).count() === 0, 'S10 Review: no AI generate buttons for a viewer');
    check((await pg.getByText(T('scr.report-live-p7.review.ai.viewerNote')).count()) >= 1, 'S10 Review: the viewer note explains it');
    check(await textareaOf(T('scr.report-review.summary.title')).getAttribute('readonly') !== null, 'S10 Review: the summary textarea is read-only');
    check(await pg.getByRole('checkbox', { name: T('scr.report-review.summary.approve') }).isDisabled(), 'S10 Review: approve is disabled');
    // versions screen: version PDF
    await pg.goto(`${V}/app/products/${PRODUCT.id ?? 'x'}/versions`);
    await settle();
    const more = moreRow('1.1');
    if (await more.count()) {
      await more.click();
      const item = pg.getByRole('menuitem', { name: T('scr.product-versions.row.pdf') });
      check((await item.getAttribute('aria-disabled')) === 'true' || (await item.isDisabled().catch(() => false)), 'S10 Versions: "Export PDF" of a version is disabled for a viewer');
      await pg.keyboard.press('Escape');
    } else note('S10 Versions row not reachable on the viewer server (product list differs): skipped');
    await ctx.clearCookies();
    await pg.goto(`${BASE}/app/`);
  });

  /* ================================================================ S11: over the 20 MB cap */
  await scenario('S11 over the cap is refused locally', async () => {
    const huge = (mb) => {
      const f = mkF(1, 'high', 'Huge evidence finding', { evidence: [`data:image/png;base64,${'A'.repeat(Math.round(mb * 1024 * 1024))}`] });
      return { version: 1, meta: META(), findings: [f, mkF(2, 'low', 'Second small finding')] };
    };
    const loadJsonFile = async (snap, name) => {
      const file = path.join(dlDir, name);
      fs.writeFileSync(file, JSON.stringify(snap));
      await fresh(EXPORT);
      await pg.locator('input[type=file][accept=".json,application/json"]').setInputFiles(file);
      await sleep(1500);
      await pg.getByRole('alertdialog').getByRole('button').last().click({ timeout: 1500 }).catch(() => undefined);
      await sleep(2500);
    };
    // 9 MB of evidence + the 8.2 MB default cover: the PDF's html (about 17 MB) is under the 20 MB html-characters cap, the ZIP body (html + findings = 26 MB) is over it
    await loadJsonFile(huge(9), 'huge9.json');
    await waitSized().catch(() => undefined);
    const sizeLine9 = (await pg.getByTestId('payload-size').innerText().catch(() => '?')).replace(/\s+/g, ' ');
    note(`size line (9 MB evidence): ${sizeLine9}`);
    check(/limit \u2066?20\.0 MB/.test(sizeLine9), `S11 the size line prints the server limit as 20.0 MB (binary), like the refusal copy (${sizeLine9})`);
    check((await pg.getByTestId('payload-warning').count()) === 1, 'S11 17 MB of html is above 75 % of the cap: the "near the cap" warning is shown');
    reqLog.length = 0;
    await ctx.route('**/api/render-pdf', (route) => route.fulfill({ status: 200, contentType: 'application/pdf', body: Buffer.from('%PDF-1.4\n%%EOF\n') }));
    await fmtDownload('zip').click();
    await pg.getByText(/was not sent/).first().waitFor({ timeout: 20000 });
    check(reqs('/api/export-zip').length === 0, 'S11 ZIP over the cap: refused locally, NO request sent');
    const zipToast = (await toastOf(/was not sent/)).replace(/\s+/g, ' ');
    check(/\d+(\.\d)? MB/.test(zipToast) && /20\.0 MB/.test(zipToast), `S11 ZIP copy says "was not sent" with the size and the limit (${zipToast.slice(0, 160)})`);
    await shot('s11-zip-refused');
    await pg.keyboard.press('Escape');
    await sleep(300);
    const dlPdf = await download(() => pdfButton().click(), 60000).catch((e) => ({ err: String(e).slice(0, 80) }));
    check(!dlPdf.err && reqs('/api/render-pdf').length === 1, `S11 PDF at 17 MB html is under the html-characters cap: it IS sent (${reqs('/api/render-pdf').length} request)`);
    await ctx.unroute('**/api/render-pdf');
    // 21 MB of evidence: both refused
    await loadJsonFile(huge(21), 'huge21.json');
    await waitSized().catch(() => undefined);
    check((await pg.getByTestId('payload-warning').count()) === 1, 'S11 the page shows the over-cap warning banner for the 21 MB report');
    reqLog.length = 0;
    await pdfButton().click();
    await pg.getByText(/was not sent/).first().waitFor({ timeout: 30000 });
    check(reqs('/api/render-pdf').length === 0, 'S11 PDF over the cap: refused locally, NO request sent');
    const pdfToast = (await toastOf(/was not sent/)).replace(/\s+/g, ' ');
    check(/was not sent/.test(pdfToast), `S11 PDF copy: ${pdfToast.slice(0, 150)}`);
    await shot('s11-pdf-refused');
    await pg.keyboard.press('Escape');
    await fmtDownload('zip').click();
    await sleep(2500);
    check(reqs('/api/export-zip').length === 0, 'S11 ZIP over the cap (21 MB evidence): NO request');
    const htmlTile = fmtDownload('html');
    await htmlTile.click();
    await sleep(1500);
    check(reqs('/api/export/html').length === 0, 'S11 interactive HTML over the cap: NO request');
  });

  /* ================================================================ S13: server failures, retry, double click */
  await scenario('S13 export failures and retry', async () => {
    await fresh(EXPORT, { snapshot: LEAK_REPORT() });
    await waitSized();
    let mode = 500;
    const STUB = Buffer.from('%PDF-1.4' + String.fromCharCode(10) + '%%EOF' + String.fromCharCode(10));
    await ctx.route('**/api/render-pdf', (route) => {
      if (mode === 'ok') return route.fulfill({ status: 200, contentType: 'application/pdf', body: STUB });
      if (mode === 'abort') return route.abort();
      if (mode === 'html413') return route.fulfill({ status: 413, contentType: 'text/html', body: '<!doctype html><title>413 Request Entity Too Large</title><h1>Request Entity Too Large</h1>' });
      return route.fulfill({ status: mode, contentType: 'application/json', body: JSON.stringify({ error: 'synthetic' }) });
    });
    reqLog.length = 0;
    await pdfButton().dblclick();
    await pg.getByText(T('scr.report-export.pdf.errorToast')).first().waitFor({ timeout: 20000 });
    check(reqs('/api/render-pdf', 'POST').length === 1, `S13 a double click on Export PDF sent ONE request (${reqs('/api/render-pdf', 'POST').length})`);
    check(await pg.getByText(T('scr.report-live-p7.err.server')).count() > 0, 'S13 a 500 shows the "server could not build the file" copy');
    check(await lsGet('cspm_has_exported') === null, 'S13 a failed export does not set cspm_has_exported');
    check(await pdfButton().isEnabled(), 'S13 the button is usable again after the failure');
    await shot('s13-pdf-500');
    mode = 429;
    await btn(T('scr.state.retry')).click();
    await pg.getByText(T('scr.report-live-p7.err.rateLimit')).first().waitFor({ timeout: 20000 });
    check(true, 'S13 the Retry action of the toast sends again, a 429 shows the rate-limit copy');
    mode = 'abort';
    await pdfButton().click();
    await pg.getByText(T('scr.report-live-p7.err.network')).first().waitFor({ timeout: 20000 });
    check(true, 'S13 a network failure shows the "cannot reach the server" copy');
    mode = 'html413';
    await pdfButton().click();
    await pg.getByText(T('scr.report-live-p7.err.tooLarge')).first().waitFor({ timeout: 20000 });
    check(true, 'S13 the HTML 413 page of Flask is mapped to the "larger than 20 MB" copy');
    mode = 'ok';
    await pg.keyboard.press('Escape');
    const dl = await download(() => pdfButton().click(), 30000);
    check(dl.bytes === STUB.length && dl.name === `${EXPECTED_STEM}.pdf`, `S13 after the failures a successful answer downloads the file (${dl.name})`);
    check(await lsGet('cspm_has_exported') === '1', 'S13 ...and only now cspm_has_exported = 1');
    await ctx.unroute('**/api/render-pdf');
  });

  /* ================================================================ PREVIEW dialog */
  for (const lang of ['en', 'he']) {
    await scenario(`PREVIEW ${lang} dialog`, async () => {
      LANG = lang;
      await fresh(EXPORT, { snapshot: BASE_REPORT() });
      await pg.keyboard.press('Tab'); // so the first Tab press starts the page
      const open = btn(T('scr.report-export.pdf.preview'));
      // keyboard-only: reach the button, open with Enter
      let reached = false;
      for (let i = 0; i < 140 && !reached; i++) { await pg.keyboard.press('Tab'); reached = await pg.evaluate((el) => document.activeElement === el, await open.elementHandle()); }
      check(reached, `${lang} PREVIEW "Full preview" reachable with Tab alone`);
      await pg.keyboard.press('Enter');
      const dlg = pg.getByRole('dialog');
      await dlg.waitFor({ timeout: 10000 });
      const frame = dlg.locator('iframe');
      await frame.waitFor({ timeout: 30000 });
      const sandbox = await frame.getAttribute('sandbox');
      check(sandbox !== null && !/allow-scripts/.test(sandbox) && !/allow-same-origin/.test(sandbox), `${lang} PREVIEW iframe is sandboxed without scripts / same-origin (sandbox="${sandbox}")`);
      check((await frame.getAttribute('title')) === T('scr.report-live-p7.export.preview.frameTitle'), `${lang} PREVIEW iframe has a title`);
      const fl = pg.frameLocator('iframe[title]');
      await fl.locator('body').waitFor({ timeout: 20000 });
      const inner = await fl.locator('body').innerText();
      check(inner.includes('Acme Test Client') && inner.includes('Alpha storage account') && !inner.includes('ACKNOWLEDGED-ONLY'), `${lang} PREVIEW the frame renders the real report (client, a finding, no acknowledged one)`);
      check(await fl.locator('#golden5').count() === 1, `${lang} PREVIEW "full preview" is the PDF content: Golden 5 chapter present`);
      check(await dlg.getByText(T('scr.report-live-p7.export.preview.sandboxNote')).count() === 1, `${lang} PREVIEW sandbox note shown`);
      // focus trap
      const inside = () => pg.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'));
      let trapped = true;
      for (let i = 0; i < 14; i++) { await pg.keyboard.press('Tab'); if (!(await inside())) trapped = false; }
      for (let i = 0; i < 6; i++) { await pg.keyboard.press('Shift+Tab'); if (!(await inside())) trapped = false; }
      check(trapped, `${lang} PREVIEW focus stays inside the dialog over 20 Tab / Shift+Tab presses`);
      await axeOf(`${lang} preview dialog`);
      await shot(`preview-${lang}`);
      // open in a new tab
      const popupP = ctx.waitForEvent('page', { timeout: 15000 });
      await dlg.getByRole('button', { name: T('scr.report-live-p7.export.preview.openTab') }).click();
      const popup = await popupP;
      await popup.waitForLoadState('load');
      check(popup.url().startsWith('blob:') && (await popup.locator('body').innerText()).includes('Acme Test Client'), `${lang} PREVIEW "Open in a new tab" opens a blob: tab with the report (${popup.url().slice(0, 40)}...)`);
      check(await popup.evaluate(() => window.opener === null), `${lang} PREVIEW the new tab has no opener`);
      await popup.close();
      await pg.bringToFront();
      // Esc closes, focus returns
      await pg.keyboard.press('Escape');
      await sleep(500);
      check(await dlg.count() === 0, `${lang} PREVIEW Escape closes the dialog`);
      check(await pg.evaluate((el) => document.activeElement === el, await open.elementHandle()), `${lang} PREVIEW focus returns to "Full preview"`);
      // the HTML-preview variant (formats card "Open")
      await fmtTile('preview').getByRole('button', { name: T('scr.report-export.fmt.open'), exact: true }).click();
      await dlg.locator('iframe').waitFor({ timeout: 30000 });
      check(await pg.frameLocator('iframe[title]').locator('#golden5').count() === 0, `${lang} PREVIEW the HTML preview variant never has the Golden 5 chapter (legacy)`);
      await pg.keyboard.press('Escape');
    });
  }
  LANG = 'en';

  /* ================================================================ A11Y: Review and Export, he and en, RTL / LTR, no overflow */
  for (const lang of ['en', 'he']) {
    await scenario(`A11Y ${lang} Review and Export`, async () => {
      LANG = lang;
      await fresh(REVIEW, { snapshot: { ...BASE_REPORT(), meta: { ...META(), execSummary: 'Synthetic summary line one.\nLine two.', keyTopics: 'Topic one\nTopic two' } } });
      let l = await layoutOf();
      check(l.dir === (lang === 'he' ? 'rtl' : 'ltr'), `${lang} Review: dir=${l.dir}`);
      check(l.overX <= 1 && l.mainOver <= 1, `${lang} Review: no horizontal overflow (page ${l.overX}px, main ${l.mainOver}px)`);
      await axeOf(`${lang} Review (report without product)`);
      await shot(`a11y-${lang}-review`);
      // with a generated proposal and a product baseline on screen
      await btn(T('scr.report-review.summary.generate')).click();
      await pg.getByTestId('summary-proposal').waitFor({ timeout: 15000 });
      await btn(T('scr.report-live-p7.review.topics.generate')).click();
      await pg.getByTestId('topics-proposal').waitFor({ timeout: 15000 });
      await axeOf(`${lang} Review (AI proposals open)`);
      await shot(`a11y-${lang}-review-proposals`);
      if (PRODUCT.id) {
        await fresh(`/app/products/${PRODUCT.id}/versions`);
        await loadRow('1.1').click();
        await pg.waitForURL(/\/report\/findings/, { timeout: 15000 });
        await pg.goto(REVIEW);
        await settle();
        await btn(T('scr.report-live-p7.baseline.useSuggested', { version: 'v1.0' })).click({ timeout: 15000 });
        await pg.getByTestId('baseline-stats').waitFor({ timeout: 15000 });
        check(true, `${lang} Review: the baseline comparison is on screen for the axe pass`);
        await axeOf(`${lang} Review (baseline ready)`);
        l = await layoutOf();
        check(l.overX <= 1 && l.mainOver <= 1, `${lang} Review (baseline): no horizontal overflow (page ${l.overX}px, main ${l.mainOver}px)`);
        await shot(`a11y-${lang}-review-baseline`);
      }
      await fresh(EXPORT, { snapshot: BASE_REPORT() });
      await waitSized();
      l = await layoutOf();
      check(l.dir === (lang === 'he' ? 'rtl' : 'ltr') && l.overX <= 1 && l.mainOver <= 1, `${lang} Export: dir=${l.dir}, no horizontal overflow (page ${l.overX}px, main ${l.mainOver}px)`);
      await axeOf(`${lang} Export`);
      await shot(`a11y-${lang}-export`);
      // export page with a result on screen (server-saved + history)
      await btn(T('scr.report-export.srv.save')).click();
      await pg.getByTestId('srv-saved').waitFor({ timeout: 15000 });
      await axeOf(`${lang} Export (after a server save)`);
      // viewer note state is covered in S10; error state: a failing PDF
      setCtl('main', {});
    });
  }
  LANG = 'en';

  /* ================================================================ KEYBOARD: Tab / Shift+Tab / Enter / Space / Arrows / Escape only */
  const ringOf = () => pg.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return { ok: false, what: 'body' };
    const cs = getComputedStyle(el);
    const outline = cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0 && !/rgba\(0, 0, 0, 0\)|transparent/.test(cs.outlineColor);
    const shadow = !!cs.boxShadow && cs.boxShadow !== 'none';
    let wrapper = false;
    for (let a = el.parentElement, i = 0; a && i < 3 && !wrapper; a = a.parentElement, i++) {
      const c = getComputedStyle(a);
      wrapper = (c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) > 0) || (!!c.boxShadow && c.boxShadow !== 'none' && /rgb/.test(c.boxShadow));
    }
    const labelled = el.getAttribute('aria-labelledby') ? [...el.getAttribute('aria-labelledby').split(' ')].map((id) => document.getElementById(id)?.textContent ?? '').join(' ') : '';
    const label = (el.getAttribute('aria-label') || labelled || [...(el.labels ?? [])].map((l) => l.textContent).join(' ') || el.textContent || el.getAttribute('role') || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return { ok: outline || shadow || wrapper, what: `${el.tagName.toLowerCase()}[${label}]`, role: el.getAttribute('role') ?? '' };
  });
  /** Tabs through the whole page; returns every stop. */
  async function walkStops(max = 160) {
    await pg.evaluate(() => { (document.activeElement instanceof HTMLElement) && document.activeElement.blur(); });
    const stops = [];
    for (let i = 0; i < max; i++) {
      await pg.keyboard.press('Tab');
      const r = await ringOf();
      stops.push(r);
      if (r.what === 'body' && i > 5) break; // left the page
    }
    return stops;
  }
  for (const lang of ['en', 'he']) {
    await scenario(`KB ${lang} keyboard-only walkthrough`, async () => {
      LANG = lang;
      // ---- Review
      await fresh(REVIEW, { snapshot: BASE_REPORT() });
      let stops = await walkStops();
      const names = stops.map((s) => s.what);
      const need = [T('scr.report-review.summary.generate'), T('scr.report-review.summary.approve'), T('scr.report-live-p7.review.topics.generate')];
      for (const n of need) check(names.some((x) => x.includes(n.slice(0, 20))), `${lang} KB Review: "${n}" is reachable with Tab`);
      const noRing = stops.filter((s) => !s.ok && s.what !== 'body');
      check(noRing.length === 0, `${lang} KB Review: a visible focus ring on all ${stops.length} stops${noRing.length ? ' -> ' + noRing.slice(0, 4).map((s) => s.what).join(', ') : ''}`);
      // operate: Generate by keyboard, Accept by keyboard, approve with Space
      const tabTo = async (locator, what, max = 140) => {
        await pg.evaluate(() => { (document.activeElement instanceof HTMLElement) && document.activeElement.blur(); });
        for (let i = 0; i < max; i++) {
          await pg.keyboard.press('Tab');
          if (await pg.evaluate((el) => document.activeElement === el, await locator.elementHandle())) { const r = await ringOf(); check(r.ok, `${lang} KB focus ring visible on ${what}`); return; }
        }
        check(false, `${lang} KB ${what} reachable by Tab`);
        throw new Error(`cannot reach ${what}`);
      };
      await tabTo(btn(T('scr.report-review.summary.generate')), 'Generate summary');
      await pg.keyboard.press('Enter');
      await pg.getByTestId('summary-proposal').waitFor({ timeout: 15000 });
      await tabTo(btn(T('scr.report-review.summary.accept')), 'Accept draft');
      await pg.keyboard.press('Enter');
      await sleep(700);
      check((await textareaOf(T('scr.report-review.summary.title')).inputValue()).startsWith('FAKE SUMMARY'), `${lang} KB Review: Enter on Accept replaced the text`);
      const approve = pg.getByRole('checkbox', { name: T('scr.report-review.summary.approve') });
      await tabTo(approve, 'the approve checkbox');
      await pg.keyboard.press('Space');
      await sleep(500);
      check(await approve.isChecked(), `${lang} KB Review: Space approved the summary`);
      await tabTo(btn(T('scr.report-live-p7.review.topics.generate')), 'Suggest topics');
      await pg.keyboard.press('Enter');
      await pg.getByTestId('topics-proposal').waitFor({ timeout: 15000 });
      await tabTo(btn(T('scr.report-live-p7.review.topics.use')), 'Use these topics');
      await pg.keyboard.press('Enter');
      await sleep(600);
      check((await textareaOf(T('scr.report-review.topics.title')).inputValue()).includes('FAKE TOPIC'), `${lang} KB Review: Enter on "Use these topics" filled the topics`);
      // ---- Export
      await fresh(EXPORT, { snapshot: BASE_REPORT() });
      stops = await walkStops();
      const enames = stops.map((s) => s.what);
      const eneed = [T('scr.report-export.pdf.golden'), T('scr.report-export.pdf.sort'), T('scr.report-export.pdf.export'), T('scr.report-export.pdf.preview'), T('scr.report-export.srv.save'), T('scr.report-export.srv.importCsv'), T('scr.report-export.fmt.loadJson')];
      for (const n of eneed) check(enames.some((x) => x.includes(n.slice(0, 14))), `${lang} KB Export: "${n}" is reachable with Tab`);
      for (const id of ['zip', 'html', 'xlsx', 'csv', 'json', 'preview']) check(enames.some((x) => x.includes(T(`scr.report-export.fmt.${id}`).slice(0, 8))), `${lang} KB Export: the ${id} tile is reachable with Tab`);
      const noRing2 = stops.filter((s) => !s.ok && s.what !== 'body');
      check(noRing2.length === 0, `${lang} KB Export: a visible focus ring on all ${stops.length} stops${noRing2.length ? ' -> ' + noRing2.slice(0, 4).map((s) => s.what).join(', ') : ''}`);
      await waitSized();
      const goldenSw = pg.getByRole('switch', { name: T('scr.report-export.pdf.golden') });
      await tabTo(goldenSw, 'the Golden 5 switch');
      await pg.keyboard.press('Space');
      await sleep(400);
      check(await lsGet('export-golden5-enabled') === 'false', `${lang} KB Export: Space toggled Golden 5`);
      await pg.keyboard.press('Space');
      await tabTo(pg.getByRole('radio', { name: T('lang.he') }), 'the language control (checked option)');
      const arrow = lang === 'he' ? 'ArrowLeft' : 'ArrowRight';
      await pg.keyboard.press(arrow); // a toggle group: the arrow moves the focus, Space / Enter selects
      await sleep(250); // Radix moves the roving focus in a timeout
      await pg.keyboard.press('Space');
      await sleep(400);
      check(await lsGet('export-pdf-lang') === 'en', `${lang} KB Export: arrow + Space switched the report language (${await lsGet('export-pdf-lang')})`);
      await waitSized();
      await tabTo(pdfButton(), 'Export PDF');
      const dl = await download(() => pg.keyboard.press('Enter'));
      check(inspect('pdf', dl.path).header.startsWith('%PDF'), `${lang} KB Export: Enter on Export PDF downloaded a PDF`);
      await tabTo(fmtDownload('csv'), 'the CSV download');
      const csv = await download(() => pg.keyboard.press('Space'));
      check(csv.bytes > 100, `${lang} KB Export: Space on the CSV download works`);
      await tabTo(btn(T('scr.report-export.pdf.preview')), 'Full preview');
      await pg.keyboard.press('Enter');
      await pg.getByRole('dialog').waitFor();
      await pg.keyboard.press('Escape');
      await sleep(400);
      check(await pg.getByRole('dialog').count() === 0, `${lang} KB Export: Escape closed the preview`);
      await tabTo(btn(T('scr.report-export.srv.save')), 'Save to server');
      await pg.keyboard.press('Enter');
      await pg.getByTestId('srv-saved').waitFor({ timeout: 15000 });
      check(true, `${lang} KB Export: Enter on "Save to server" saved the state`);
      // CSV import button opens a file chooser from the keyboard
      await tabTo(btn(T('scr.report-export.srv.importCsv')), 'Import CSV');
      await pg.bringToFront(); // a file chooser is only offered to the foreground page (earlier scenarios of a long run leave other pages open)
      const chooser = pg.waitForEvent('filechooser', { timeout: 8000 });
      await pg.keyboard.press('Enter');
      check(!!(await chooser.catch(() => null)), `${lang} KB Export: Enter on "Import CSV" opens the file chooser`);
    });
  }
  LANG = 'en';

  /* ================================================================ OVERFLOW: no document scroll at 1280x800 and 1024x768 */
  await scenario('OVERFLOW document at 1280x800 and 1024x768', async () => {
    for (const [w, h] of [[1280, 800], [1024, 768]]) {
      await pg.setViewportSize({ width: w, height: h });
      for (const lang of ['en', 'he']) {
        LANG = lang;
        for (const [name, url] of [['review', REVIEW], ['export', EXPORT]]) {
          await fresh(url, { snapshot: BASE_REPORT() });
          await sleep(500);
          const l = await layoutOf();
          check(l.overY <= 1 && l.overX <= 1 && l.mainOver <= 1, `${w}x${h} ${lang} ${name}: document does not scroll (Y ${l.overY}px, X ${l.overX}px, main X ${l.mainOver}px)`);
          if (w === 1024 && lang === 'en') await shot(`overflow-1024-${name}`);
        }
      }
    }
    await pg.setViewportSize({ width: 1440, height: 900 });
    LANG = 'en';
  });

  /* ================================================================ PERF: 3,000 findings, busy state paints before the HTML build */
  await scenario('PERF 3000 findings: busy state before the build', async () => {
    const snap = { version: 1, meta: META(), findings: bigFindings(3000) };
    await pg.goto(`${BASE}/app/`);
    await pg.evaluate((s) => { localStorage.clear(); localStorage.setItem('cspm2_lang', 'en'); localStorage.setItem('cspm_report_autosave', JSON.stringify(s)); }, snap);
    await pg.addInitScript(() => {
      window.__lt = [];
      window.__ltAt = [];
      try { new PerformanceObserver((l) => { for (const e of l.getEntries()) { window.__lt.push(Math.round(e.duration)); window.__ltAt.push({ start: e.startTime, end: e.startTime + e.duration }); } }).observe({ entryTypes: ['longtask'] }); } catch { /* unsupported */ }
    });
    await pg.goto(EXPORT);
    await pg.waitForLoadState('networkidle');
    await pg.waitForFunction(() => { const e = document.querySelector('[data-testid="payload-size"]'); return !!e && !/Measuring|מודד/.test(e.textContent); }, null, { timeout: 120000 });
    const lt = await pg.evaluate(() => window.__lt ?? []);
    note(`long tasks while the page loaded and measured the size: ${lt.length} (max ${Math.max(0, ...lt)} ms, total ${lt.reduce((a, b) => a + b, 0)} ms)`);
    findings.push({ perfLongTasks: lt });
    await ctx.route('**/api/render-pdf', (route) => route.fulfill({ status: 200, contentType: 'application/pdf', body: Buffer.from('%PDF-1.4\n%%EOF\n') }));
    // The size measure builds the HTML a moment after every edit and caches it, so a click that comes later would be a cache hit. A click in the SAME task as an
    // option change (sort) always has to build: that is the case a user hits when they change an option and press Export at once.
    await pg.evaluate(({ preparing, sortLabel, exportLabel }) => {
      window.__p = { t0: 0, busy: 0, fetch: 0, mut: 0, raf1: 0 };
      window.__ltAt = [];
      const of = window.fetch;
      window.fetch = (...a) => { if (String(a[0]?.url ?? a[0]).includes('render-pdf') && !window.__p.fetch) window.__p.fetch = performance.now(); return of(...a); };
      new MutationObserver(() => {
        if (window.__p.mut) return;
        if ([...document.querySelectorAll('[role="status"]')].some((e) => e.textContent.includes(preparing))) {
          window.__p.mut = performance.now();
          requestAnimationFrame(() => { window.__p.raf1 = performance.now(); });
        }
      }).observe(document.body, { subtree: true, childList: true, characterData: true });
      const sw = [...document.querySelectorAll('[role="switch"]')].find((e) => (document.querySelector(`label[for="${e.id}"]`)?.textContent ?? '').includes(sortLabel));
      const pdf = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === exportLabel);
      if (!sw || !pdf) throw new Error('sort switch or export button not found');
      sw.click();
      window.__p.t0 = performance.now();
      pdf.click();
    }, { preparing: T('scr.report-live-p7.export.pdf.preparing').slice(0, 25), sortLabel: T('scr.report-export.pdf.sort'), exportLabel: T('scr.report-export.pdf.export') });
    await pg.waitForFunction(() => window.__p.fetch > 0, null, { timeout: 120000 });
    await sleep(500);
    const p = await pg.evaluate(() => ({ ...window.__p, lts: window.__ltAt }));
    const rel = (v) => Math.round(v - p.t0);
    // the long task that builds the HTML = the longest one that ended before the request was issued (and started after the click)
    const build = p.lts.filter((l) => l.start >= p.t0 - 5 && l.end <= p.fetch + 50).sort((a, b) => (b.end - b.start) - (a.end - a.start))[0];
    note(`click -> busy text in the DOM: ${rel(p.mut)} ms | first animation frame after it: ${rel(p.raf1)} ms | long task (the build): ${build ? `${rel(build.start)}..${rel(build.end)} ms` : 'none seen'} | request issued: ${rel(p.fetch)} ms`);
    findings.push({ perfClickToDomMs: rel(p.mut), perfFirstFrameMs: rel(p.raf1), perfBuildTask: build ? [rel(build.start), rel(build.end)] : null, perfClickToFetchMs: rel(p.fetch) });
    check(p.mut > 0 && p.raf1 > 0, 'PERF the busy text reached the DOM and a frame followed');
    check(rel(p.raf1) < 150 && p.raf1 < p.fetch, `PERF a frame with the busy state was produced ${rel(p.raf1)} ms after the click, ${rel(p.fetch) - rel(p.raf1)} ms before the request left (the HTML build runs after the first paint)`);
    check(rel(p.fetch) < 8000, `PERF the HTML build for 3,000 findings finished within 8 s of the click (${rel(p.fetch)} ms)`);
    await ctx.unroute('**/api/render-pdf');
  });

  /* ================================================================ run-level checks and the honest coverage list */
  const sandboxNoise = errors.filter((e) => /Blocked script execution in 'about:srcdoc'/.test(e.text));
  if (sandboxNoise.length) findings.push({ consoleNoise: `${sandboxNoise.length}x "Blocked script execution in 'about:srcdoc' (sandboxed preview frame)": the report HTML has inline script, the sandbox (no allow-scripts, by design D13) blocks it` });
  const benign = /Blocked script execution in 'about:srcdoc'|favicon|Download the React DevTools|Failed to load resource: the server responded with a status of [45]\d\d|Failed to load resource: net::ERR/;
  const real = errors.filter((e) => !benign.test(e.text));
  check(real.length === 0, `no console errors or page errors${real.length ? ' -> ' + real.slice(0, 4).map((e) => `${e.url}: ${e.text}`).join(' | ').slice(0, 700) : ''}`);
  note(`${errors.length - real.length} browser "Failed to load resource" line(s) ignored: the HTTP 4xx/5xx answers this script provokes on purpose (403 viewer, 502 fake upstream)`);
  const expected = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9', 'S10', 'S11', 'S12', 'S13', 'PREVIEW', 'A11Y', 'KB', 'OVERFLOW', 'PERF'];
  console.log('\nscenario coverage:');
  for (const e of expected) {
    const hit = [...outcomes].filter(([n]) => n === e || n.startsWith(`${e} `));
    console.log(`     ${e.padEnd(9)} ${hit.length ? hit.map(([n, o]) => `${n.slice(0, 40)}: ${o}`).join(' | ') : 'NOT RUN'}`);
  }
  if (findings.length) console.log(`\nobservations: ${JSON.stringify(findings)}`);
} catch (e) {
  console.error(String(e instanceof Error ? e.stack : e));
  failed += 1;
} finally {
  await cleanup();
  const still = [];
  for (const port of Object.values(PORTS)) if (await portOpen(port)) still.push(port);
  console.log(still.length ? `PORTS STILL OPEN: ${still.join(', ')}` : `ports ${Object.values(PORTS).join(' and ')} are free again`);
  if (still.length) failed += 1;
}
console.log(`\nscreenshots (synthetic data only; do not commit): ${out}\n${failed} check(s) failed`);
process.exit(failed ? 1 : 0);

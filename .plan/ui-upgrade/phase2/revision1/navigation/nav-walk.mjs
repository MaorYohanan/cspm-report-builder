// Click-through walk of the REAL navigation (sidebar, section tabs, stepper, palette, profile menu, cross-links) in msedge,
// he + en, light + dark, admin + viewer. Screenshots + axe per key page. Run from anywhere:
//   node .plan/ui-upgrade/phase2/revision1/navigation/nav-walk.mjs --port 5183
// Needs a Vite dev server on that port (never 5173-5182/5184, 8080, 8765).
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const frontend = join(here, '..', '..', '..', '..', '..', 'frontend');
const require = createRequire(join(frontend, 'package.json'));
const { chromium } = require('playwright');
const AxeBuilder = require('@axe-core/playwright').default ?? require('@axe-core/playwright');

const port = Number(process.argv[process.argv.indexOf('--port') + 1] || 5183);
if (port < 5183 && port > 5172 || port === 5184 || port === 8080 || port === 8765) throw new Error(`refusing port ${port}`);
const BASE = `http://127.0.0.1:${port}`;
const OUT = join(here, 'shots');
mkdirSync(OUT, { recursive: true });

const T = {
  he: { nav: 'ניווט ראשי', report: /דוח נוכחי/, products: /^מוצרים/, governance: /^ממשל/, library: /^ספרייה/, admin: /^ניהול/, overview: /^סקירה/, govTabs: 'אזורי הממשל', adminTabs: 'אזורי הניהול', prodTabs: 'אזורי המוצר', steps: 'שלבי הדוח', filterRules: 'כללי סינון', memory: 'זיכרון', templates: 'תבניות', audit: 'יומן ביקורת', backup: 'גיבוי ושחזור', palette: /חיפוש או פקודה/, profile: /דנה כהן/, notFound: 'העמוד לא נמצא', home: 'חזרה לסקירה', signOut: /יציאה|התנתקות/, viewAsViewer: /תצוגה בתפקיד: צופה/, trouble: /בעיה בכניסה/, denied: /אין לך הרשאה|אין הרשאה/ },
  en: { nav: 'Main navigation', report: /Current report/, products: /^Products/, governance: /^Governance/, library: /^Library/, admin: /^Admin/, overview: /^Overview/, govTabs: 'Governance sections', adminTabs: 'Admin sections', prodTabs: 'Product sections', steps: 'Report steps', filterRules: 'Filter rules', memory: 'Memory', templates: 'Templates', audit: 'Audit log', backup: 'Backup and restore', palette: /search or run a command/i, profile: /דנה כהן/, notFound: 'Page not found', home: 'Back to Overview', signOut: /sign out/i, viewAsViewer: /View as: Viewer/, trouble: /Trouble signing in/, denied: /do not have access/i },
};

const log = [];
let failures = 0;
async function check(name, fn) {
  try {
    await fn();
    log.push({ name, ok: true });
    console.log(`  ok   ${name}`);
  } catch (e) {
    failures++;
    log.push({ name, ok: false, error: String(e.message).split('\n')[0] });
    console.log(`  FAIL ${name}: ${String(e.message).split('\n')[0]}`);
  }
}

const axeResults = [];
async function axe(page, label, disableRules = []) {
  const r = await new AxeBuilder({ page }).disableRules(disableRules).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze();
  const v = r.violations.map((x) => ({ id: x.id, impact: x.impact, nodes: x.nodes.length, target: x.nodes[0]?.target?.join(' ') }));
  axeResults.push({ label, violations: v });
  console.log(`  axe  ${label}: ${v.length} violation(s)${v.length ? ' ' + JSON.stringify(v) : ''}`);
}

async function shot(page, name) {
  await page.screenshot({ path: join(OUT, `${name}.png`) });
}

const pathOf = (page) => new URL(page.url()).pathname;
const searchOf = (page) => new URL(page.url()).search;
async function expectPath(page, p) {
  await page.waitForURL((u) => u.pathname === p, { timeout: 8000 });
}

async function walk(browser, { lang, theme, role }) {
  const t = T[lang];
  const tag = `${lang}-${theme}${role ? `-${role}` : ''}`;
  console.log(`\n== ${tag}`);
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: lang === 'he' ? 'he-IL' : 'en-GB', reducedMotion: 'reduce' });
  await context.addInitScript(([l, th]) => {
    localStorage.setItem('cspm2_lang', l);
    localStorage.setItem('cspm2_theme', th);
  }, [lang, theme]);
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log('  pageerror', e.message.slice(0, 160)));
  const q = role ? `?role=${role}` : '';
  const nav = () => page.getByRole('navigation', { name: t.nav });
  const side = (re) => nav().getByRole('link', { name: re });

  await page.goto(`${BASE}/mock/overview/dashboard${q}`);
  await page.getByRole('heading', { level: 1 }).first().waitFor();

  if (role === 'viewer') {
    await check('viewer: Admin item is not in the sidebar', async () => {
      if ((await side(t.admin).count()) !== 0) throw new Error('Admin visible');
    });
    await check('viewer: sidebar to Governance keeps ?role=viewer', async () => {
      await side(t.governance).click();
      await expectPath(page, '/mock/governance/exceptions');
      if (!searchOf(page).includes('role=viewer')) throw new Error(searchOf(page));
    });
    await check('viewer: section tab keeps ?role=viewer', async () => {
      await page.getByRole('navigation', { name: t.govTabs }).getByRole('link', { name: t.filterRules }).click();
      await expectPath(page, '/mock/governance/filter-rules');
      if (!searchOf(page).includes('role=viewer')) throw new Error(searchOf(page));
    });
    await check('viewer: an admin address shows Access denied inside the shell (no Admin tabs)', async () => {
      await page.goto(`${BASE}/mock/admin/users?role=viewer`);
      await page.getByRole('heading', { name: t.denied }).waitFor();
      if ((await page.getByRole('navigation', { name: t.adminTabs }).count()) !== 0) throw new Error('admin tabs visible');
      await shot(page, `access-denied-inline-${tag}`);
      await axe(page, `access-denied-inline ${tag}`);
    });
    await context.close();
    return;
  }

  // ---- Governance with section tabs
  await check('sidebar Governance -> Exceptions, tabs visible, Exceptions marked current', async () => {
    await side(t.governance).click();
    await expectPath(page, '/mock/governance/exceptions');
    const tabs = page.getByRole('navigation', { name: t.govTabs });
    await tabs.waitFor();
    const cur = await tabs.locator('[aria-current="page"]').allTextContents();
    if (cur.length !== 1) throw new Error(`current tabs: ${cur}`);
    await page.waitForTimeout(400);
    await shot(page, `governance-tabs-${tag}`);
    await axe(page, `governance exceptions ${tag}`);
  });
  await check('tab Filter rules -> page, tab Memory -> page, highlight follows', async () => {
    const tabs = () => page.getByRole('navigation', { name: t.govTabs });
    await tabs().waitFor();
    await tabs().getByRole('link', { name: t.filterRules }).click();
    await expectPath(page, '/mock/governance/filter-rules');
    await tabs().locator('[aria-current="page"]', { hasText: t.filterRules }).waitFor({ timeout: 5000 });
    await tabs().getByRole('link', { name: t.memory }).click();
    await expectPath(page, '/mock/governance/memory');
  });

  // ---- Admin with section tabs
  await check('sidebar Admin -> Users; tabs Templates, Audit log, Backup', async () => {
    await side(t.admin).click();
    await expectPath(page, '/mock/admin/users');
    await page.waitForTimeout(400);
    await shot(page, `admin-tabs-${tag}`);
    await axe(page, `admin users ${tag}`);
    const tabs = () => page.getByRole('navigation', { name: t.adminTabs });
    await tabs().getByRole('link', { name: t.templates }).click();
    await expectPath(page, '/mock/admin/templates');
    await tabs().getByRole('link', { name: t.audit }).click();
    await expectPath(page, '/mock/admin/audit-log');
    await tabs().getByRole('link', { name: t.backup }).click();
    await expectPath(page, '/mock/admin/backup');
  });

  // ---- Current report stepper
  await check('sidebar Current report -> Findings; stepper Details, Review, Export; Wiz import from Details', async () => {
    await side(t.report).click();
    await expectPath(page, '/mock/report/findings');
    const steps = () => page.getByRole('navigation', { name: t.steps });
    await steps().waitFor();
    const hrefs = await steps().getByRole('link').evaluateAll((els) => els.map((e) => new URL(e.href).pathname));
    if (hrefs.join() !== '/mock/report/details,/mock/report/findings,/mock/report/review,/mock/report/export') throw new Error(hrefs.join());
    await steps().getByRole('link').nth(0).click();
    await expectPath(page, '/mock/report/details');
    await page.waitForTimeout(300);
    await shot(page, `report-details-related-${tag}`);
    await axe(page, `report details ${tag}`);
    const wiz = page.locator('main a[href*="/mock/report/wiz-import"], header a[href*="/mock/report/wiz-import"]').first();
    await wiz.click();
    await expectPath(page, '/mock/report/wiz-import');
    await page.goBack();
    await steps().getByRole('link').nth(2).click();
    await expectPath(page, '/mock/report/review');
    await steps().getByRole('link').nth(3).click();
    await expectPath(page, '/mock/report/export');
  });
  await check('sidebar Overview then Current report resumes the last step (Export)', async () => {
    await side(t.overview).click();
    await expectPath(page, '/mock/overview/dashboard');
    await page.waitForTimeout(300);
    await side(t.report).click();
    await expectPath(page, '/mock/report/export');
  });

  // ---- Products
  await check('sidebar Products -> registry; product name -> product page; tabs; switcher', async () => {
    await side(t.products).click();
    await expectPath(page, '/mock/products/registry');
    await page.locator('main a[href*="/mock/products/versions?product="]').first().click();
    await expectPath(page, '/mock/products/versions');
    const tabs = () => page.getByRole('navigation', { name: t.prodTabs });
    await tabs().waitFor();
    const names = await tabs().getByRole('link').allTextContents();
    if (names.length !== 5) throw new Error(`tabs: ${names}`);
    for (const i of [1, 3, 4]) {
      await tabs().getByRole('link').nth(i).click();
      await page.waitForURL((u) => u.pathname !== '/mock/products/versions', { timeout: 5000 });
      if (!searchOf(page).includes('product=')) throw new Error('product param lost');
    }
    await shot(page, `product-tabs-${tag}`);
  });

  // ---- Library
  await check('sidebar Library', async () => {
    await side(t.library).click();
    await expectPath(page, '/mock/library/files');
  });

  // ---- Palette
  await check('palette lists all pages by area; an item navigates', async () => {
    await page.setViewportSize({ width: 1440, height: 1500 });
    await page.keyboard.press('Control+K');
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    const options = await dialog.getByRole('option').count();
    if (options < 45) throw new Error(`only ${options} options`);
    await page.waitForTimeout(300);
    await shot(page, `palette-${tag}`);
    await axe(page, `palette ${tag}`);
    // The list scrolls inside a fixed-height panel: capture it page by page so every group shows up in a screenshot.
    for (let i = 2; i <= 6; i++) {
      const moved = await page.evaluate(() => {
        const list = document.querySelector('[cmdk-list]');
        if (!list) return false;
        const before = list.scrollTop;
        list.scrollTop += list.clientHeight - 40;
        return list.scrollTop !== before;
      });
      if (!moved) break;
      await page.waitForTimeout(150);
      await shot(page, `palette-${tag}-${i}`);
    }
    await page.evaluate(() => {
      const list = document.querySelector('[cmdk-list]');
      if (list) list.scrollTop = 0;
    });
    await dialog.getByRole('combobox').fill(lang === 'he' ? 'כללי סינון' : 'filter rules');
    await page.keyboard.press('Enter');
    await expectPath(page, '/mock/governance/filter-rules');
    await page.setViewportSize({ width: 1440, height: 900 });
  });
  await check('palette: Import from Wiz page and Add a finding (slide-over route)', async () => {
    await page.keyboard.press('Control+K');
    await page.getByRole('dialog').getByRole('combobox').fill(lang === 'he' ? 'ייבוא' : 'import from wiz');
    await page.keyboard.press('Enter');
    await expectPath(page, '/mock/report/wiz-import');
    await page.keyboard.press('Control+K');
    await page.getByRole('dialog').getByRole('combobox').fill(lang === 'he' ? 'הוספת ממצא' : 'add a finding');
    await page.keyboard.press('Enter');
    await expectPath(page, '/mock/report/findings/edit');
    if (!searchOf(page).includes('mode=add')) throw new Error(searchOf(page));
  });
  await check('G then O goes to Overview', async () => {
    await page.goto(`${BASE}/mock/library/files`);
    await page.getByRole('heading', { level: 1 }).first().waitFor();
    await page.keyboard.press('g');
    await page.keyboard.press('o');
    await expectPath(page, '/mock/overview/dashboard');
  });

  // ---- Overview cross-links
  await check('Overview: continue card goes to the current step; scans table product -> product page', async () => {
    await page.locator('main a[href*="/mock/products/versions?product="]').first().waitFor();
    const hrefs = await page.locator('main a').evaluateAll((els) => els.map((e) => new URL(e.href).pathname));
    for (const p of ['/mock/report/findings', '/mock/products/versions', '/mock/report/wiz-import', '/mock/library/files']) if (!hrefs.includes(p)) throw new Error(`missing link to ${p}`);
  });

  // ---- Profile menu + login flow
  await check('profile menu: demo-only section (screens index, view as) and sign out -> login -> trouble -> access denied -> overview', async () => {
    await page.getByRole('button', { name: t.profile }).click();
    await page.getByRole('menu').waitFor();
    await page.waitForTimeout(250);
    await shot(page, `profile-menu-${tag}`);
    // Radix hides the rest of the page while a modal menu is open (aria-hidden-focus / landmark rules are artefacts of that state): check the menu itself.
    await axe(page, `profile menu ${tag}`, ['aria-hidden-focus', 'landmark-one-main', 'page-has-heading-one', 'region']);
    await page.getByRole('menuitem', { name: t.signOut }).click();
    await expectPath(page, '/mock/auth/login');
    await page.getByRole('link', { name: t.trouble }).click();
    await expectPath(page, '/mock/auth/access-denied');
    await page.waitForTimeout(250);
    await shot(page, `access-denied-page-${tag}`);
    await axe(page, `access-denied page ${tag}`);
    await page.locator('main a[href*="/mock/overview/dashboard"]').first().click();
    await expectPath(page, '/mock/overview/dashboard');
  });
  await check('profile menu: View as Viewer keeps the page and hides Admin', async () => {
    await page.goto(`${BASE}/mock/governance/exceptions`);
    await page.getByRole('button', { name: t.profile }).click();
    await page.getByRole('menuitem', { name: t.viewAsViewer }).click();
    await page.waitForURL((u) => u.search.includes('role=viewer'));
    if (pathOf(page) !== '/mock/governance/exceptions') throw new Error(pathOf(page));
    await side(t.admin).waitFor({ state: 'detached', timeout: 5000 });
  });

  // ---- Not found
  await check('unknown address -> designed not-found page inside the shell, link home', async () => {
    await page.goto(`${BASE}/mock/does-not-exist${q}`);
    await page.getByRole('heading', { level: 1, name: t.notFound }).waitFor();
    await page.waitForTimeout(300);
    await shot(page, `not-found-${tag}`);
    await axe(page, `not-found ${tag}`);
    await page.getByRole('link', { name: t.home }).click();
    await expectPath(page, '/mock/overview/dashboard');
  });

  await context.close();
}

const browser = await chromium.launch({ channel: 'msedge' });
try {
  for (const cfg of [
    { lang: 'he', theme: 'light' },
    { lang: 'en', theme: 'light' },
    { lang: 'en', theme: 'dark' },
    { lang: 'he', theme: 'dark', role: 'viewer' },
    { lang: 'en', theme: 'light', role: 'viewer' },
  ]) await walk(browser, cfg);
} finally {
  await browser.close();
}
const axeTotal = axeResults.reduce((n, r) => n + r.violations.length, 0);
writeFileSync(join(here, 'nav-walk-report.json'), JSON.stringify({ port, failures, axeTotal, log, axe: axeResults }, null, 2));
console.log(`\n${log.length - failures}/${log.length} checks passed, axe violations: ${axeTotal}`);
process.exit(failures || axeTotal ? 1 : 0);

// Real-browser check of the Findings "expand" modes (Edge, he + en, 1440x900 and 1280x720). It owns its Vite dev server (started and
// closed here, so nothing is left running). Mock data only: screenshots are synthetic and go to the folder given as argv[2] (default: temp).
// Usage: node scripts/check-findings-expand.mjs [outDir]    (exit code 1 when a check fails)
import { createServer } from 'vite';
import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const out = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'findings-expand-'));
fs.mkdirSync(out, { recursive: true });
const PORT = 5199;
const server = await createServer({ server: { port: PORT, strictPort: true, host: '127.0.0.1' }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'msedge' });
let failed = 0;
const check = (ok, msg) => {
  console.log((ok ? 'ok   ' : 'FAIL ') + msg);
  if (!ok) failed += 1;
};

try {
  for (const lang of ['he', 'en']) {
    for (const [w, h] of [[1440, 900], [1280, 720]]) {
      const tag = `${lang} ${w}x${h}`;
      const ctx = await browser.newContext({ viewport: { width: w, height: h } });
      await ctx.addInitScript((l) => {
        try {
          localStorage.setItem('cspm2_lang', l);
          if (!sessionStorage.getItem('expand-check-init')) {
            sessionStorage.setItem('expand-check-init', '1'); // first load only: a reload must keep the remembered choice
            localStorage.removeItem('cspm2_findings_expand');
            localStorage.removeItem('cspm2_findings_expand_last');
          }
        } catch { /* ignore */ }
      }, lang);
      const pg = await ctx.newPage();
      const errors = [];
      pg.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
      pg.on('pageerror', (e) => errors.push(String(e)));
      await pg.goto(`http://127.0.0.1:${PORT}/mock/report/findings?lang=${lang}`);
      await pg.waitForSelector('[data-testid="findings-card"]');
      await pg.waitForTimeout(500);
      // the app may keep its own language pref: force it through the stored pref when the page did not pick it up
      const dir = await pg.evaluate(() => document.documentElement.dir);
      check(dir === (lang === 'he' ? 'rtl' : 'ltr'), `${tag}: document dir is ${dir}`);

      const rect = (sel) => pg.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right }; }, sel);
      const docOverflow = () => pg.evaluate(() => document.documentElement.scrollHeight - innerHeight);
      const mode = () => pg.getAttribute('[data-testid="findings-card"]', 'data-expand');

      const normal = await rect('[data-testid="findings-card"]');
      check((await mode()) === 'off', `${tag}: starts normal`);
      check((await docOverflow()) <= 1, `${tag}: normal view does not scroll the document`);
      await pg.screenshot({ path: path.join(out, `${lang}-${w}-normal.png`) });

      // whole workspace via the menu
      await pg.click('[data-testid="expand-menu"]');
      await pg.getByRole('menuitem').nth(1).click();
      await pg.waitForTimeout(300);
      const ws = await rect('[data-testid="findings-card"]');
      check((await mode()) === 'workspace', `${tag}: workspace mode on`);
      check(ws.h > normal.h + 60, `${tag}: workspace card is taller (${Math.round(normal.h)} -> ${Math.round(ws.h)} px)`);
      check((await docOverflow()) <= 1, `${tag}: workspace does not scroll the document`);
      check((await pg.locator('input[type="search"], [role="searchbox"]').count()) === 0, `${tag}: filters hidden`);
      const list = await rect('[role="grid"]');
      const detail = await rect('[data-testid="detail-pane"]');
      check(!!list && !!detail, `${tag}: list and detail both visible`);
      if (list && detail) check(lang === 'he' ? detail.x < list.x : detail.x > list.x, `${tag}: detail sits on the ${lang === 'he' ? 'left' : 'right'} of the list`);
      const bottomBar = await rect('[data-testid="page-bottom"]');
      check(!!bottomBar && bottomBar.y + bottomBar.h <= h + 1, `${tag}: Back/Next bar still in view`);
      await pg.screenshot({ path: path.join(out, `${lang}-${w}-workspace.png`) });

      // details only via the bar
      await pg.locator('[data-testid="expand-bar"] [role="radio"]').first().click();
      await pg.waitForTimeout(300);
      const det = await rect('[data-testid="findings-card"]');
      check((await mode()) === 'details', `${tag}: details mode on`);
      check((await pg.locator('[role="grid"]').count()) === 0, `${tag}: list hidden in details mode`);
      check(Math.abs(det.h - ws.h) < 2, `${tag}: same height in both modes`);
      check((await docOverflow()) <= 1, `${tag}: details mode does not scroll the document`);
      await pg.screenshot({ path: path.join(out, `${lang}-${w}-details.png`) });

      // drawer + palette work while expanded
      await pg.keyboard.press('e');
      await pg.waitForSelector('[role="dialog"]');
      check(true, `${tag}: edit drawer opens while expanded`);
      await pg.keyboard.press('Escape');
      await pg.waitForTimeout(300);
      check((await mode()) === 'details', `${tag}: Esc closed the drawer only, still expanded`);
      await pg.keyboard.press('Control+k');
      await pg.waitForTimeout(300);
      check((await pg.locator('[role="dialog"]').count()) > 0, `${tag}: command palette opens while expanded`);
      await pg.keyboard.press('Escape');
      await pg.waitForTimeout(300);
      check((await mode()) === 'details', `${tag}: Esc closed the palette only, still expanded`);

      // Esc restores, layout does not jump
      await pg.keyboard.press('Escape');
      await pg.waitForTimeout(300);
      const back = await rect('[data-testid="findings-card"]');
      check((await mode()) === 'off', `${tag}: Esc restores`);
      check(Math.abs(back.h - normal.h) < 2 && Math.abs(back.y - normal.y) < 2, `${tag}: restored layout equals the original (no jump)`);

      // F toggle + remembered across reload
      await pg.keyboard.press('f');
      await pg.waitForTimeout(200);
      check((await mode()) === 'details', `${tag}: F re-enters the last used mode`);
      await pg.reload();
      await pg.waitForSelector('[data-testid="findings-card"]');
      check((await mode()) === 'details', `${tag}: expanded state remembered after reload`);
      await pg.keyboard.press('Escape');

      // filter indicator
      await pg.fill('[role="searchbox"], input[type="search"]', 'bucket');
      await pg.waitForTimeout(300);
      await pg.locator('[role="searchbox"], input[type="search"]').first().blur(); // F is a no-op while typing
      await pg.keyboard.press('f');
      await pg.waitForTimeout(300);
      check((await pg.locator('[data-testid="expand-filters"]').count()) === 1, `${tag}: hidden-filter indicator shown`);
      await pg.locator('[data-testid="expand-filters"]').click();
      await pg.waitForTimeout(300);
      check((await mode()) === 'off' && (await pg.inputValue('[role="searchbox"], input[type="search"]')) === 'bucket', `${tag}: indicator restores and the search is intact`);

      const real = errors.filter((e) => !/favicon|Download the React DevTools/.test(e));
      check(real.length === 0, `${tag}: no console errors${real.length ? ' -> ' + real[0].slice(0, 120) : ''}`);
      await ctx.close();
    }
  }
} finally {
  await browser.close();
  await server.close();
}
console.log(`\nscreenshots: ${out}\n${failed} check(s) failed`);
process.exit(failed ? 1 : 0);

// Real-browser check of the Findings table column settings + header drag (Edge, he + en). Owns its Vite dev server (started and closed
// here). Mock data only. Usage: node scripts/check-findings-columns.mjs [outDir]    (exit code 1 when a check fails)
import { createServer } from 'vite';
import { chromium } from 'playwright';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const out = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'findings-columns-'));
fs.mkdirSync(out, { recursive: true });
const PORT = 5198;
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
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    await ctx.addInitScript((l) => {
      try {
        localStorage.setItem('cspm2_lang', l);
        if (!sessionStorage.getItem('cols-init')) {
          sessionStorage.setItem('cols-init', '1'); // first load only, so the reload below keeps the saved choice
          localStorage.removeItem('cspm2_findings_col_order');
          localStorage.removeItem('cspm2_findings_hidden_cols');
        }
      } catch { /* ignore */ }
    }, lang);
    const pg = await ctx.newPage();
    const errors = [];
    pg.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    pg.on('pageerror', (e) => errors.push(String(e)));
    await pg.goto(`http://127.0.0.1:${PORT}/mock/report/findings?lang=${lang}`);
    await pg.waitForSelector('[data-testid="findings-card"]');
    await pg.waitForSelector('[role="grid"] [role="columnheader"][data-col]');
    const order = () => pg.$$eval('[role="grid"] [role="columnheader"][data-col]', (els) => els.map((e) => e.getAttribute('data-col')));
    const hdr = (id) => pg.locator(`[role="grid"] [role="columnheader"][data-col="${id}"]`);
    check(JSON.stringify(await order()) === JSON.stringify(['severity', 'id', 'title', 'owner', 'priority']), `${lang}: default order`);

    // alignment: the settings column header sits at the inline end, inside the grid, and the first data row has the same columns count
    const geo = await pg.evaluate(() => {
      const grid = document.querySelector('[role="grid"]');
      const g = grid.getBoundingClientRect();
      const btn = grid.querySelector('[data-testid="column-settings"]').getBoundingClientRect();
      return { dir: getComputedStyle(grid).direction, gx: g.x, gr: g.right, bx: btn.x, br: btn.right, overflowX: grid.scrollWidth - grid.clientWidth };
    });
    const atEnd = geo.dir === 'rtl' ? geo.bx < geo.gx + 80 : geo.br > geo.gr - 80;
    check(atEnd, `${lang}: settings icon at the inline end of the header (${geo.dir})`);
    check(geo.overflowX <= 1, `${lang}: no horizontal scroll in the table`);

    // real mouse drag: priority -> before severity
    await hdr('priority').dragTo(hdr('severity'));
    await pg.waitForTimeout(200);
    check(JSON.stringify(await order()) === JSON.stringify(['priority', 'severity', 'id', 'title', 'owner']), `${lang}: drag moved priority first (${await order()})`);
    // cell alignment after the move: the first row's priority cell sits under the priority header
    const aligned = await pg.evaluate(() => {
      const h = document.querySelector('[role="grid"] [role="columnheader"][data-col="priority"]').getBoundingClientRect();
      const row = document.querySelector('[role="grid"] [role="row"][aria-rowindex="2"]');
      const cells = row ? [...row.querySelectorAll('[role="gridcell"]')] : [];
      return { hx: h.x + h.width / 2, cells: cells.map((c) => { const r = c.getBoundingClientRect(); return r.x + r.width / 2; }) };
    });
    check(aligned.cells.some((cx) => Math.abs(cx - aligned.hx) < 30), `${lang}: first row has a cell under the priority header`);
    await pg.screenshot({ path: path.join(out, `${lang}-dragged.png`) });

    // settings popover: hide owner, check the header, keep it after reload
    await pg.click('[data-testid="column-settings"]');
    const dlg = pg.getByRole('dialog');
    await dlg.waitFor();
    await pg.screenshot({ path: path.join(out, `${lang}-settings.png`) });
    const titleDisabled = await dlg.locator('[data-column="title"] [role="checkbox"]').isDisabled();
    check(titleDisabled, `${lang}: title checkbox is locked`);
    await dlg.locator('[data-column="owner"] [role="checkbox"]').click();
    await pg.waitForTimeout(200);
    check(JSON.stringify(await order()) === JSON.stringify(['priority', 'severity', 'id', 'title']), `${lang}: owner hidden (${await order()})`);
    await pg.keyboard.press('Escape');
    await pg.reload();
    await pg.waitForSelector('[role="grid"] [role="columnheader"][data-col]');
    check(JSON.stringify(await order()) === JSON.stringify(['priority', 'severity', 'id', 'title']), `${lang}: order and hidden set survive a reload (${await order()})`);

    // reset
    await pg.click('[data-testid="column-settings"]');
    await pg.getByRole('dialog').getByRole('button').last().click();
    await pg.waitForTimeout(200);
    check(JSON.stringify(await order()) === JSON.stringify(['severity', 'id', 'title', 'owner', 'priority']), `${lang}: reset restores the default`);

    // sorting still works by click on a header (drag must not have broken it)
    await pg.keyboard.press('Escape');
    await hdr('title').locator('button').click();
    check((await hdr('title').getAttribute('aria-sort')) === 'ascending', `${lang}: click on a header still sorts`);
    check((await pg.evaluate(() => document.documentElement.scrollHeight - innerHeight)) <= 1, `${lang}: document does not scroll`);
    check(errors.length === 0, `${lang}: no console errors ${errors.slice(0, 2).join(' | ')}`);
    await ctx.close();
  }
} finally {
  await browser.close();
  await server.close();
}
console.log(failed ? `${failed} check(s) failed` : `all checks passed (screenshots: ${out})`);
process.exit(failed ? 1 : 0);

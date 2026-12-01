// Regression check: no screen may make the DOCUMENT scrollable (the shell must clip to the viewport; otherwise the wheel scrolls the whole page away to a blank area).
// Usage: start a dev server, then: node scripts/check-doc-overflow.mjs <port>   (exit code 1 when a screen overflows)
import { chromium } from 'playwright';
import fs from 'node:fs';
const port = process.argv[2] || '5188';
const paths = [...fs.readFileSync('src/screens/registry.ts', 'utf8').matchAll(/path: '(\/mock\/[^']+)'/g)].map((m) => m[1]);
const b = await chromium.launch({ channel: 'msedge' });
const pg = await b.newPage({ viewport: { width: 1440, height: 900 } });
const bad = [];
for (const p of paths) {
  await pg.goto(`http://127.0.0.1:${port}${p}`); await pg.waitForLoadState('networkidle'); await pg.waitForTimeout(350);
  const r = await pg.evaluate(() => {
    const vh = innerHeight, offenders = [];
    for (const e of document.querySelectorAll('body *')) {
      const s = getComputedStyle(e), q = e.getBoundingClientRect();
      if (q.height >= 0 && q.bottom > vh + 4 && (s.position === 'absolute')) offenders.push(`${e.tagName.toLowerCase()}.${String(e.className).slice(0, 40)}@${Math.round(q.bottom)}`);
    }
    return { docSH: document.documentElement.scrollHeight, vh, offenders: offenders.slice(0, 3) };
  });
  const flag = r.docSH > r.vh + 1 ? 'OVERFLOW' : 'ok';
  console.log(flag.padEnd(9), p.padEnd(34), 'docSH', r.docSH, r.offenders.join(' | '));
  if (flag !== 'ok') bad.push(p);
}
console.log('\n' + bad.length + ' of ' + paths.length + ' screens make the document scrollable');
await b.close();
process.exitCode = bad.length ? 1 : 0;

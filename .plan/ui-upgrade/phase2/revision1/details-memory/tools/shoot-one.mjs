import { chromium } from 'file:///C:/Users/maory/Desktop/github/cspm-report-builder/frontend/node_modules/playwright/index.mjs';
const [,, url, out, lang='he', w='1440', theme='light'] = process.argv;
const b = await chromium.launch({ channel: 'msedge' });
const ctx = await b.newContext({ viewport: { width: +w, height: 900 }});
await ctx.addInitScript(([l,t]) => { localStorage.setItem('cspm2_lang', l); localStorage.setItem('cspm2_theme', t); }, [lang, theme]);
const p = await ctx.newPage();
await p.goto(url); await p.waitForTimeout(1500);
await p.screenshot({ path: out });
await b.close();

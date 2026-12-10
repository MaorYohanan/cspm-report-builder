// Phase 7 / F0a-1: the ORACLE for the TypeScript port of the PDF/HTML report builder.
//
// Loads the REAL legacy page (static/js/src/findings.js `buildReportHtml`, export.js Golden 5 injection, products.js version-PDF flow) in Playwright (Microsoft
// Edge) against a TEMP COPY of the app (fresh SQLite DB inside the copy: never instance/app.db, never port 8080), and records, for a SYNTHETIC corpus:
//   * the byte-exact output of the real `buildReportHtml({isDraft, severitySort})` after the real `applySnapshot(snapshot)` (every DOM normalisation happens
//     exactly as in the app) for several option combinations, plus `calcRiskScore()` and `buildFilename()` per case,
//   * unit vectors of the small exported helpers (escapeHtml, isValidDataUrl, linesToListHtml, buildSeverityChartSvg, calcDueDate, ...),
//   * the exact request BODIES the legacy export buttons POST (PDF with Golden 5 on / off, ZIP, interactive HTML, XLSX) and the download file names,
//     `localStorage.cspm_has_exported`, the report-HTML download and the preview HTML,
//   * the HTML (and trend request) produced by the legacy VERSION-PDF flow (products.js `_exportVersionAsPdf`) for: minor version with zombies (trend ok /
//     trend fails / trend empty), no prior version, zero zombies, major version, versions list failing.
//
// Everything is synthetic (no real data; see scripts/fixture_anonymiser.py and the project rule "no real data in fixtures"). The script owns every
// process it starts (port 8772, never 8080), kills it and deletes the copy, even on failure.
//
// Usage (from frontend/, UPPERCASE drive letter on Windows):
//   node scripts/gen-report-html-golden.mjs                 regenerate corpus.json, corpus-big.json, legacy-golden.json
//   node scripts/gen-report-html-golden.mjs --check         regenerate in memory and compare byte for byte with the stored files (determinism check; exit 1 on a diff)
//   node scripts/gen-report-html-golden.mjs --probe-pdf     only POST one tiny HTML to /api/render-pdf of the temp copy and print the result
//   node scripts/gen-report-html-golden.mjs --only <regex>  only the cases whose id matches (for development; never writes the files)
//   (node scripts/gen-report-html-golden.mjs --out <dir>    write somewhere else)
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const FIXTURES = path.join(ROOT, 'frontend/src/lib/report/html/__fixtures__');
const PORT = 8772;
const BASE = `http://127.0.0.1:${PORT}`;
const argv = process.argv.slice(2);
const flag = (n) => argv.includes(n);
const opt = (n) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
const OUT = opt('--out') ? path.resolve(opt('--out')) : FIXTURES;
const ONLY = opt('--only') ? new RegExp(opt('--only')) : null;
const CHECK = flag('--check');
const PROBE = flag('--probe-pdf');

// Phase 8 cutover: this generator drives the OLD page, which was deleted from the tree (the stored goldens are now frozen fixtures).
// To regenerate or re-check them, check out the old UI first:  git worktree add <new empty dir> ui-p8-pre-delete  (and run this script there).
if (!fs.existsSync(path.join(ROOT, 'static/js/src/findings.js'))) {
  console.error('The old UI is not in this tree (removed in Phase 8). Use a worktree of the tag `ui-p8-pre-delete` to run this script; the stored goldens stay valid.');
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha256 = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');

/* ================================================================== tiny deterministic helpers */

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function crc32(buf) {
  let c;
  let crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
/** A valid 1x1 PNG of one colour (deterministic bytes). */
function png1x1(r, g, b) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);
  ihdr.writeUInt32BE(1, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.from([0, r, g, b]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const COVER_DEFAULT_PNG = png1x1(30, 60, 200);
const COVER_DEFAULT_DATA_URL = `data:image/png;base64,${COVER_DEFAULT_PNG.toString('base64')}`;
const COVER_CUSTOM_DATA_URL = `data:image/png;base64,${png1x1(200, 40, 40).toString('base64')}`;
const EVIDENCE_PNG = `data:image/png;base64,${png1x1(10, 160, 60).toString('base64')}`;
const EVIDENCE_JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';
const EVIDENCE_GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const EVIDENCE_SVG = `data:image/svg+xml;base64,${Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>').toString('base64')}`;

/* ================================================================== the synthetic corpus */

const SUBS = 'aaaaaaaa-0000-4000-8000-000000000001\naaaaaaaa-0000-4000-8000-000000000002';

/** A legacy snapshot `meta` with synthetic defaults. */
function M(over = {}) {
  return {
    client: 'Example Client Ltd',
    subscriptionIds: SUBS,
    cloud: 'AWS',
    env: 'dev,prod',
    range: '01/10/2026 - 31/10/2026',
    consultant: 'Example Consultant',
    reportDate: '05/11/2026',
    reportRisk: 'גבוהה',
    execSummary: 'Example executive summary: the posture needs attention in a few areas.',
    keyTopics: 'IAM and excessive permissions\nPublic exposure of storage\nMissing encryption',
    teamName: 'Example Security Team',
    orgName: 'Example Org',
    footerText: 'Confidential - example only',
    coverNote: 'Example cover note for the synthetic report.',
    coverImage: null,
    reportVersion: '1.2',
    reportLang: 'he',
    ...over,
  };
}

const NO_EXC = () => ({ active: false, reason: '' });
const EXCL = (reason = 'Accepted risk (synthetic)') => ({ active: true, reason });
const TEMP = (reason = 'Temporary action (synthetic)') => ({ active: true, reason, source: 'temp_excepted' });
const ACK = (reason = 'Acknowledged (synthetic)') => ({ active: true, reason, kind: 'acknowledge' });

let idSeq = 0;
/** A legacy finding with synthetic defaults. */
function F(over = {}) {
  idSeq += 1;
  return {
    id: `CSPM-${String(idSeq).padStart(3, '0')}`,
    title: `Synthetic finding ${idSeq}`,
    severity: 'medium',
    category: 'CSPM',
    description: 'Synthetic description of the finding.',
    impact: 'Synthetic impact of the finding.',
    technical: ['Resource: synthetic-resource', 'Region: eu-west-1'],
    policies: ['Synthetic policy A'],
    recs: ['Fix the configuration of the resource.'],
    priority: '',
    owner: '',
    evidence: [],
    exception: NO_EXC(),
    ...over,
  };
}
const resetIds = () => { idSeq = 0; };

const TITLES = [
  'Storage bucket allows public read access', 'Security group allows unrestricted inbound SSH', 'Database instance is not encrypted at rest',
  'Administrative role without MFA enforcement', 'Container image contains a critical library vulnerability', 'Audit logging is disabled for the account',
  'Virtual machine exposes a management port to the internet', 'Secret key stored in plain text configuration', 'Operating system has reached end of life',
  'Kubernetes pod runs as root', 'Network ACL allows all inbound traffic', 'Key rotation is not enabled', 'Snapshot is shared with an external account',
  'Function has an overly permissive execution role', 'Load balancer listens on plain HTTP',
];
const PRIORITIES = ['מיידי (0–7 ימים)', 'גבוהה (עד 30 ימים)', 'בינונית (30–60 ימים)', 'נמוכה (60–120 ימים)', 'למעקב', ''];
const CATS = ['CSPM', 'EAPM', 'VULN', 'NEXP', 'SECR', 'HSPM', 'KSPM', 'DSPM', 'EOLM'];
const SEVS = ['critical', 'high', 'medium', 'low', 'info'];

/** A realistic-looking synthetic finding from a PRNG (for the mixed cases and the big ones). */
function synth(i, r) {
  const pick = (a) => a[Math.floor(r() * a.length)];
  const sev = SEVS[Math.min(4, Math.floor(r() * r() * 5.6))];
  const cat = pick(CATS);
  const title = `${pick(TITLES)} (${cat.toLowerCase()}-${i})`;
  const nTech = 2 + Math.floor(r() * 5);
  const technical = [];
  for (let k = 0; k < nTech; k++) technical.push(`${pick(['Resource', 'Region', 'Account', 'Type', 'Native type', 'Tag'])}: synthetic-${i}-${k}`);
  if (r() < 0.4) technical.push(`Reference: https://docs.example.com/security/${cat.toLowerCase()}/${i}`);
  const exc = r() < 0.12 ? EXCL(`Synthetic exception ${i}`) : r() < 0.06 ? TEMP(`Synthetic temp ${i}`) : r() < 0.05 ? ACK(`Synthetic ack ${i}`) : NO_EXC();
  return {
    id: `${cat}-${String(i).padStart(4, '0')}`,
    title,
    severity: sev,
    category: cat,
    description: `Synthetic description ${i}. ${pick(['The resource is exposed.', 'The setting is not compliant.', 'The control is missing.'])} See **details** and [guidance](https://docs.example.com/g/${i}).`,
    impact: `Synthetic impact ${i}: ${pick(['data exposure', 'privilege escalation', 'service disruption', 'compliance gap'])} may occur.`,
    technical,
    policies: r() < 0.7 ? [`Policy ${i % 7}`, `Control ${i % 11}`] : [],
    recs: r() < 0.9 ? [pick(['To remediate:', 'Fix the setting `x`.', 'Perform the following steps:']), `Apply the recommended configuration to resource ${i}.`] : [],
    priority: pick(PRIORITIES),
    owner: r() < 0.5 ? `owner-${i % 13}` : '',
    evidence: r() < 0.03 ? [EVIDENCE_PNG] : [],
    exception: exc,
  };
}

const mixed = (n, seed) => { const r = mulberry32(seed); return Array.from({ length: n }, (_, i) => synth(i + 1, r)); };

const FM = [ // the full matrix of the two builder options
  { isDraft: false, severitySort: false, sort: null },
  { isDraft: false, severitySort: true, sort: null },
  { isDraft: true, severitySort: false, sort: null },
  { isDraft: true, severitySort: true, sort: null },
];
const SS = [FM[0], FM[1]];
const ONE = [FM[0]];
const SORTS = [null, { col: 'id', dir: 'asc' }, { col: 'id', dir: 'desc' }, { col: 'category', dir: 'asc' }, { col: 'title', dir: 'asc' }, { col: 'title', dir: 'desc' },
  { col: 'severity', dir: 'asc' }, { col: 'severity', dir: 'desc' }, { col: 'owner', dir: 'asc' }, { col: 'bogus', dir: 'asc' }];

const FORM_DRAFT = { editingIndex: null, id: 'CSPM-099', title: 'Half typed finding (synthetic)', severity: 'high', category: 'CSPM', description: 'unsaved text', impact: '', technical: '', policies: '', recs: '', owner: '', prioritySelect: '', priorityCustom: '', evidence: [] };

function buildCorpus() {
  resetIds();
  const cases = [];
  const add = (id, desc, meta, findings, o = {}) => {
    const snapshot = { version: 1, meta, findings, ...(o.snapshotExtra || {}) };
    cases.push({ id, desc, tags: o.tags || [], variants: o.variants || ONE, buttons: o.buttons || null, snapshot });
  };
  const sevAll = [
    F({ title: 'Critical synthetic finding', severity: 'critical', category: 'CSPM', priority: PRIORITIES[0], owner: 'owner-a' }),
    F({ title: 'High synthetic finding', severity: 'high', category: 'KSPM', priority: PRIORITIES[1] }),
    F({ title: 'Medium synthetic finding', severity: 'medium', category: 'CSPM', priority: PRIORITIES[2], owner: 'owner-b' }),
    F({ title: 'Low synthetic finding', severity: 'low', category: 'DSPM', priority: PRIORITIES[3] }),
    F({ title: 'Info synthetic finding', severity: 'info', category: 'EOLM', priority: PRIORITIES[4] }),
    F({ title: 'Second high synthetic finding', severity: 'high', category: 'CSPM', policies: ['Policy one', 'Policy two', 'Policy three', 'Policy four', 'Policy five', 'Policy six'], evidence: [EVIDENCE_PNG] }),
  ];
  const BTN_OR = { sortModes: [false, true], formDraft: true };

  /* ---- basics, language, option matrix */
  add('basic-he', 'six findings, six severities/categories, he, full option matrix, form draft present, buttons with both sort modes', M(), sevAll,
    { variants: FM, buttons: BTN_OR, snapshotExtra: { formDraft: FORM_DRAFT }, tags: ['he', 'matrix'] });
  add('basic-en', 'same shape, English report, full option matrix', M({ reportLang: 'en' }),
    sevAll.map((f, i) => ({ ...f, id: `EN-${i + 1}`, title: `English ${f.title}` })), { variants: FM, buttons: { sortModes: [false] }, tags: ['en', 'matrix'] });
  add('zero-he', 'no findings (he)', M({ execSummary: '', keyTopics: '' }), [], { variants: FM, buttons: { sortModes: [false] }, tags: ['zero'] });
  add('zero-en', 'no findings (en)', M({ reportLang: 'en', execSummary: '', keyTopics: '' }), [], { variants: SS, tags: ['zero', 'en'] });

  /* ---- findings-sort-state coupling */
  const scr = [
    F({ id: 'ZZ-3', title: 'banana finding', severity: 'low', category: 'VULN', owner: 'Zed' }),
    F({ id: 'AA-1', title: 'Cherry finding', severity: 'critical', category: 'CSPM', owner: 'amy' }),
    F({ id: 'MM-2', title: 'apple finding', severity: 'high', category: 'NEXP', owner: '' }),
    F({ id: 'BB-9', title: 'Apple finding too', severity: 'info', category: 'CSPM', owner: 'Bob' }),
    F({ id: 'CC-4', title: 'date finding', severity: 'medium', category: 'VULN', owner: 'bob' }),
    F({ id: 'DD-5', title: 'Elder finding', severity: 'high', category: 'NEXP', owner: 'Carl' }),
    F({ id: 'EE-6', title: 'fig finding', severity: 'weird', category: 'CSPM', owner: 'amy' }),
  ];
  add('sort-coupling', 'scrambled findings; every findings-table sort state (null, id, category, title, severity, owner, unknown column) in category mode, plus severity mode ignoring it', M(), scr,
    { variants: [...SORTS.map((s) => ({ isDraft: false, severitySort: false, sort: s })), { isDraft: false, severitySort: true, sort: { col: 'id', dir: 'desc' } }], tags: ['sort-state'] });

  /* ---- zero reportable / exception mixes */
  add('only-ack', 'only acknowledged findings (nothing reportable, findings.length > 0)', M(), [
    F({ title: 'Ack one', severity: 'high', exception: ACK() }), F({ title: 'Ack two', severity: 'low', exception: ACK('') })],
  { variants: FM, buttons: { sortModes: [false] }, tags: ['ack'] });
  add('exceptions-mix', 'active + excluded + temporary + acknowledged findings mixed (all severities)', M(), [
    F({ title: 'Active critical', severity: 'critical', category: 'CSPM' }),
    F({ title: 'Excluded critical', severity: 'critical', category: 'CSPM', exception: EXCL('Business accepted the risk <b>&</b> "quoted"') }),
    F({ title: 'Temporary high', severity: 'high', category: 'NEXP', exception: TEMP(), _wasTempActioned: true, _tempActionReason: 'internal reason' }),
    F({ title: 'Acknowledged high', severity: 'high', category: 'NEXP', exception: ACK() }),
    F({ title: 'Excluded no reason', severity: 'medium', category: 'VULN', exception: { active: true, reason: '' } }),
    F({ title: 'Active medium', severity: 'medium', category: 'VULN' }),
    F({ title: 'Excluded low', severity: 'low', category: 'DSPM', exception: EXCL() }),
    F({ title: 'Inactive exception with reason', severity: 'low', category: 'DSPM', exception: { active: false, reason: 'was excepted' } }),
    F({ title: 'Excluded info', severity: 'info', category: 'EOLM', exception: EXCL() }),
    F({ title: 'Active info', severity: 'info', category: 'EOLM' }),
  ], { variants: FM, buttons: { sortModes: [false, true] }, tags: ['exceptions'] });

  /* ---- categories */
  const allCats = [...CATS, 'ZZZ', '', 'cspm'].map((c, i) => F({ title: `Category ${c || '(empty)'} finding`, category: c, severity: SEVS[i % 5] }));
  add('all-categories-he', 'all nine categories incl. NEXP, an unknown category, an empty one (normalised to CSPM), a lower-case one', M(), allCats, { variants: FM, tags: ['categories'] });
  add('all-categories-en', 'same, English', M({ reportLang: 'en' }), allCats.map((f, i) => ({ ...f, id: `C-${i}` })), { variants: SS, tags: ['categories', 'en'] });
  add('nexp-only', 'only NEXP findings', M(), [F({ category: 'NEXP', severity: 'critical', title: 'Exposed database' }), F({ category: 'NEXP', severity: 'low', title: 'Exposed dev port' })], { variants: SS });

  /* ---- replacer pitfalls and HTML characters */
  const nasty = [
    'Price is $5 and $& and $1 and $$ and $` and $\' end',
    'Tags <script>alert(1)</script> & "quotes" and \'single\'',
    '$& $& $& $&',
    'Mixed $1 &amp; &lt;b&gt; </section><section><h1 id="findings-summary">',
    'Ampersand & more & more',
  ];
  const nastyF = nasty.map((tt, i) => F({
    title: tt, severity: SEVS[i % 3], category: 'CSPM', owner: tt, id: `ID-$&-${i}`,
    description: `Description ${tt}`, impact: `Impact ${tt}`, technical: [`Resource: ${tt}`, `Note: ${tt}`], policies: [tt], recs: [`Step ${tt}`], priority: tt,
    exception: i === 3 ? EXCL(tt) : NO_EXC(),
  }));
  add('replacer-pitfalls-he', 'titles/ids/owners/etc with $ $& $1 $$ $` $\' and & < > " (String.replace pitfalls) incl. a title that looks like the findings-summary anchor', M({ client: 'Client $& <Ltd>', execSummary: 'Summary $& <b>x</b> & "y"', teamName: 'Team $1 & Co', footerText: 'Footer $& "x"' }),
    nastyF, { variants: FM, buttons: { sortModes: [false] }, tags: ['replacer'] });
  add('replacer-pitfalls-en', 'same, English report', M({ reportLang: 'en', client: '$& & co' }), nastyF.map((f) => ({ ...f, id: `${f.id}-en` })), { variants: SS, tags: ['replacer', 'en'] });

  /* ---- long text boundaries (Golden 5 truncation at 80 / 200 / 150) */
  const pad = (n, ch = 'x') => ch.repeat(n);
  add('long-text-boundaries', 'titles of 79/80/81/200 chars, impact 199/200/201, first usable rec 149/150/151 chars (Golden 5 truncation boundaries), one non-ASCII long title', M(), [
    F({ title: `T79${pad(76)}`, severity: 'critical', impact: pad(199, 'i'), recs: [pad(149, 'r')] }),
    F({ title: `T80${pad(77)}`, severity: 'critical', impact: pad(200, 'j'), recs: [pad(150, 's')] }),
    F({ title: `T81${pad(78)}`, severity: 'high', impact: pad(201, 'k'), recs: [pad(151, 't')] }),
    F({ title: `T200 ${pad(195)}`, severity: 'high', impact: pad(500, 'm'), recs: [pad(400, 'u')] }),
    F({ title: `${'כותרת ארוכה מאוד '.repeat(8)}`, severity: 'medium', impact: 'השפעה '.repeat(60), recs: ['המלצה '.repeat(60)] }),
    F({ title: '😀'.repeat(45), severity: 'medium', impact: '😀'.repeat(110), recs: ['😀'.repeat(80)] }),
  ], { variants: SS, buttons: { sortModes: [false] }, tags: ['long'] });

  /* ---- recommendation preambles */
  const preF = [
    F({ title: 'Preambles then a real rec', severity: 'critical', recs: ['To remediate', 'Perform the following steps:', 'Via the Cloud Console', 'Use IAM conditions to restrict access.'] }),
    F({ title: 'Preamble case and spaces', severity: 'critical', recs: ['  TO REMEDIATE the issue', 'perform the steps carefully', 'VIA THE CLOUD portal', 'Rotate the key.'] }),
    F({ title: 'Ends with colon', severity: 'high', recs: ['Do the following:', 'Then also:  ', 'Real recommendation without colon'] }),
    F({ title: 'All preambles falls back to impact', severity: 'high', impact: 'Fallback impact text', recs: ['To remediate:', 'Via the cloud console:'] }),
    F({ title: 'No recs, has impact', severity: 'medium', impact: 'Only impact', recs: [] }),
    F({ title: 'No recs, no impact', severity: 'medium', impact: '', recs: [] }),
    F({ title: 'Hebrew recs with colon', severity: 'low', recs: ['לבצע את הצעדים הבאים:', 'להפעיל הצפנה'] }),
    F({ title: 'Look-alike preambles', severity: 'low', recs: ['To remediation plan', 'Performed the following steps', 'Via cloud', 'Viacloud console'] }),
  ];
  add('recs-preambles', 'recommendations with preambles / colon endings / fallbacks (Golden 5 pick)', M(), preF, { variants: SS, buttons: { sortModes: [false] }, tags: ['recs'] });
  add('recs-preambles-en', 'same, English', M({ reportLang: 'en' }), preF.map((f, i) => ({ ...f, id: `P-${i}` })), { variants: SS, tags: ['recs', 'en'] });

  /* ---- markdown and links, Reference lines */
  const mdF = (pre) => [
    F({ id: `${pre}-1`, title: 'Markdown everywhere', severity: 'high',
      description: 'Use **bold**, *italic* and `code` with [a link](https://docs.example.com/a?x=1&y=2) and a bare https://docs.example.com/bare, then (https://docs.example.com/paren).',
      impact: 'Impact with [Advisory](https://app.wiz.io/boards/threat-center/a1) and **bold** and **unclosed and *star.',
      technical: ['Item with `code` and **bold**', 'Link [Docs](https://docs.example.com/x(y)) here', 'http://insecure.example.com/path', 'javascript:alert(1) and [bad](javascript:alert(1))', 'Email a@example.com and ftp://example.com/file'],
      recs: ['Follow **the guide** at [Wiz](https://app.wiz.io/x).', 'See https://docs.example.com/long/path/that/is/quite/long/indeed/for/testing/purposes/only?with=query&and=more#frag', '`kubectl get pods` then *verify*'] }),
    F({ id: `${pre}-2`, title: 'Angle brackets and ampersands in links', severity: 'medium',
      description: 'A [x<y](https://docs.example.com/?a=<b>&c="d") link and <https://docs.example.com/angle>.', impact: 'Plain "quotes" & <tags>', recs: ['[](https://empty.example.com)', '[text]()'] }),
  ];
  add('markdown-links-he', 'markdown and link rendering in description/impact/technical/recs (he)', M(), mdF('MD'), { variants: SS, tags: ['markdown'] });
  add('markdown-links-en', 'same (en)', M({ reportLang: 'en' }), mdF('MDE'), { variants: SS, tags: ['markdown', 'en'] });
  const manyTech = Array.from({ length: 16 }, (_, i) => `Item ${i + 1}`);
  const refF = (pre) => [
    F({ id: `${pre}-1`, title: 'More than twelve items and a Reference', severity: 'high', technical: [...manyTech, 'Reference: https://docs.example.com/advisory', 'Reference: https://app.wiz.io/findings/configuration-findings/cloud#%7E%28filters%7E%28status%7E%28equals%7E%28%7E%27OPEN%29%29%29%29'] }),
    F({ id: `${pre}-2`, title: 'More than twelve items, no Reference', severity: 'high', technical: manyTech }),
    F({ id: `${pre}-3`, title: 'Reference without a URL and a long resource blob', severity: 'medium',
      technical: [`Resources: ${Array.from({ length: 40 }, (_, i) => `synthetic-resource-${i}`).join(', ')}`, 'Reference: see the vendor portal'] }),
    F({ id: `${pre}-4`, title: 'Long blob with a URL and reference in the middle', severity: 'medium',
      technical: ['Reference: https://docs.example.com/first', `Resources: ${Array.from({ length: 30 }, (_, i) => `res-${i}.example.com`).join(', ')}`, 'reference : https://docs.example.com/lowercase'] }),
    F({ id: `${pre}-5`, title: 'Empty technical', severity: 'low', technical: [] }),
  ];
  add('reference-lines-he', 'technical details: item cap (12), Reference lines (always shown), full-details notes, long resource blob (he)', M(), refF('RF'), { variants: SS, tags: ['reference'] });
  add('reference-lines-en', 'same (en)', M({ reportLang: 'en' }), refF('RFE'), { variants: SS, tags: ['reference', 'en'] });

  /* ---- evidence */
  add('evidence-data-urls', 'valid (png/jpeg/gif/svg) and invalid (http, javascript:, text/html, bad chars, empty, non-string) evidence data URLs; evidence as a string', M(), [
    F({ title: 'Valid images', severity: 'high', evidence: [EVIDENCE_PNG, EVIDENCE_JPEG, EVIDENCE_GIF, EVIDENCE_SVG] }),
    F({ title: 'Only invalid images', severity: 'high', evidence: ['http://example.com/x.png', 'javascript:alert(1)', 'data:text/html;base64,PGI+eDwvYj4=', 'data:image/png;base64,', 'data:image/png;base64,AA AA', 'data:image/png;base64,AAA"onerror="x', 'data:image/png;charset=utf-8;base64,AAAA', 'DATA:image/png;base64,AAAA'] }),
    F({ title: 'Mixed valid and invalid', severity: 'medium', evidence: ['nonsense', EVIDENCE_PNG, 'data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA==', 42, null, { a: 1 }, 'data:image/png;base64,AAAA=\n'] }),
    F({ title: 'Evidence as a plain string', severity: 'low', evidence: EVIDENCE_PNG }),
    F({ title: 'Evidence as an invalid plain string', severity: 'low', evidence: 'not a data url' }),
  ], { variants: SS, tags: ['evidence'] });

  /* ---- env order permutations and unknown values (the checkbox DOM order dev,test,prod,preprod) */
  const one = [F({ title: 'Env case finding', severity: 'high' })];
  add('env-reversed', 'env stored as preprod,prod,test,dev (all four, reversed)', M({ env: 'preprod,prod,test,dev' }), one);
  add('env-unknown', 'env with unknown values staging,dev,QA (dropped by the checkboxes)', M({ env: 'staging,dev,QA' }), one);
  add('env-spaces-case', 'env " dev , Prod ,preprod" (spaces trimmed, "Prod" is not a checkbox value)', M({ env: ' dev , Prod ,preprod' }), one);
  add('env-legacy-cloud', 'legacy snapshot: env holds the cloud provider ("gcp") and cloud is empty', M({ env: 'gcp', cloud: '' }), one);
  add('env-empty', 'env empty', M({ env: '' }), one);

  /* ---- empty / odd metadata */
  add('meta-empty', 'every meta field empty (team name, cover note, version, date, ...)', { client: '', subscriptionIds: '', cloud: '', env: '', range: '', consultant: '', reportDate: '', reportRisk: '', execSummary: '', keyTopics: '', teamName: '', orgName: '', footerText: '', coverNote: '', coverImage: null, reportVersion: '', reportLang: '' },
    sevAll.slice(0, 3).map((f, i) => ({ ...f, id: `E-${i + 1}` })), { tags: ['empty'] });
  add('meta-missing-keys', 'meta with almost no keys at all (undefined values)', { client: 'Only a client' }, one.map((f) => ({ ...f, id: 'MK-1' })), { tags: ['empty'] });
  add('meta-whitespace', 'whitespace-only team name / cover note / version / client / summary, padded values', M({ client: '   ', teamName: '   ', coverNote: '  \t ', reportVersion: '   ', execSummary: '  \n  ', consultant: '  padded  ', orgName: ' Org ', footerText: '  foot  ', range: ' 01/01/2026 - 02/01/2026 ', subscriptionIds: '  sub-1  \n sub-2 ', reportRisk: ' גבוהה ' }),
    one.map((f) => ({ ...f, id: 'WS-1' })), { tags: ['empty'] });
  add('date-dash-dot', 'report date "5-1-2026" (normalised by the date input to 05/01/2026) with priorities (due dates)', M({ reportDate: '5-1-2026' }),
    PRIORITIES.map((p, i) => F({ id: `DD-${i}`, title: `Due date ${i}`, severity: SEVS[i % 5], priority: p })), { tags: ['date'] });
  add('date-invalid', 'report date "soon" (invalid; due dates fall back to DD/MM/YYYY)', M({ reportDate: 'soon' }),
    PRIORITIES.map((p, i) => F({ id: `DI-${i}`, title: `Due date ${i}`, severity: SEVS[i % 5], priority: p })), { tags: ['date'] });
  add('date-dotted-month-end', 'report date "31.12.2026" (due dates cross the year end)', M({ reportDate: '31.12.2026' }),
    PRIORITIES.map((p, i) => F({ id: `DM-${i}`, title: `Due date ${i}`, severity: SEVS[i % 5], priority: p })), { tags: ['date'] });
  add('risk-selects', 'reportRisk values (valid Hebrew, English text, empty) other than the four options are cleared by the <select>', M({ reportRisk: 'critical' }), one.map((f) => ({ ...f, id: 'RK-1' })), { tags: ['empty'] });

  /* ---- cover */
  add('cover-default', 'no custom cover: the default /assets/cover.png (tiny PNG served by the script) is embedded', M(), one.map((f) => ({ ...f, id: 'CV-1' })), { tags: ['cover'] });
  add('cover-custom', 'custom cover image (data URL) in meta.coverImage; buttons leak it into ZIP / interactive HTML bodies', M({ coverImage: COVER_CUSTOM_DATA_URL }), one.map((f) => ({ ...f, id: 'CV-2' })),
    { buttons: { sortModes: [false] }, tags: ['cover'] });
  add('cover-weird-chars', 'custom cover value with a double quote (no sanitising in the builder)', M({ coverImage: `${COVER_CUSTOM_DATA_URL}" data-x="1` }), one.map((f) => ({ ...f, id: 'CV-3' })), { tags: ['cover'] });
  add('cover-text-html', 'team/org/client/footer/cover note/consultant/subscription ids with HTML characters and $&', M({
    client: 'A&B <c> "d" $&', teamName: '<Team> & "Co" $&', orgName: 'Org <&> "q" $1', footerText: 'Foot <b>&</b> $$', coverNote: 'Note <i>&</i> "q" $& $\'', consultant: 'Cons <&> $`', subscriptionIds: 'sub-<1>\nsub-&-2\nsub-"3"', range: '01/01/2026 - 02/01/2026 <x>', cloud: 'AWS <x>',
  }), one.map((f) => ({ ...f, id: 'CT-1' })), { tags: ['cover'] });

  /* ---- summary / key topics */
  add('key-topics-html', 'key topics with HTML characters, blank/whitespace lines, CRLF, a literal \\n sequence, dashes', M({ keyTopics: '<b>IAM</b> & roles\r\n\r\n   \r\n- dash topic\nTopic with $& and "quotes"\nLiteral\\nbreak topic\n  indented topic  ' }), one.map((f) => ({ ...f, id: 'KT-1' })), { tags: ['summary'] });
  add('exec-summary-multiline', 'multi-line executive summary (newlines are NOT turned into breaks), padded, HTML characters, $&', M({ execSummary: '  Line one\nLine two <b>&</b> "q"\r\nLine three $& $1  \n\n' }), one.map((f) => ({ ...f, id: 'ES-1' })), { tags: ['summary'] });
  add('key-topics-none-en', 'empty key topics and summary use the default texts (en)', M({ reportLang: 'en', keyTopics: '  \n ', execSummary: '' }), one.map((f) => ({ ...f, id: 'KN-1' })), { tags: ['summary', 'en'] });

  /* ---- ordering / ties / ids / shapes / severities */
  add('severity-ties', 'many findings with the same severity in scrambled categories/orders (stable ordering, case-insensitive category sort); snapshot.status = draft so the preview / report-HTML buttons watermark', M(), [
    F({ id: 'T-1', title: 'tie 1', severity: 'high', category: 'VULN' }), F({ id: 'T-2', title: 'tie 2', severity: 'high', category: 'CSPM' }),
    F({ id: 'T-3', title: 'tie 3', severity: 'high', category: 'cspm' }), F({ id: 'T-4', title: 'tie 4', severity: 'high', category: 'NEXP' }),
    F({ id: 'T-5', title: 'tie 5', severity: 'critical', category: 'VULN' }), F({ id: 'T-6', title: 'tie 6', severity: 'critical', category: 'VULN' }),
    F({ id: 'T-7', title: 'tie 7', severity: 'high', category: 'CSPM' }), F({ id: 'T-8', title: 'tie 8', severity: 'medium', category: 'KSPM' }),
    F({ id: 'T-9', title: 'tie 9', severity: 'medium', category: 'DSPM' }), F({ id: 'T-10', title: 'tie 10', severity: 'high', category: 'EAPM', exception: EXCL() }),
    F({ id: 'T-11', title: 'tie 11', severity: 'high', category: 'CSPM', exception: TEMP() }), F({ id: 'T-12', title: 'tie 12', severity: 'critical', category: 'CSPM' }),
  ], { variants: FM, buttons: { sortModes: [false, true] }, snapshotExtra: { status: 'draft' }, tags: ['ties', 'draft-status'] });
  add('golden5-ties', 'eight high findings (first five picked in list order) plus a lower-ranked critical after them and excepted ones', M(), [
    ...Array.from({ length: 8 }, (_, i) => F({ id: `G-${i + 1}`, title: `Golden tie ${i + 1}`, severity: 'high', category: CATS[i] })),
    F({ id: 'G-9', title: 'Critical after the highs', severity: 'critical', category: 'CSPM' }),
    F({ id: 'G-10', title: 'Excepted critical', severity: 'critical', exception: EXCL() }),
    F({ id: 'G-11', title: 'Unknown severity', severity: 'bogus' }),
  ], { variants: SS, buttons: { sortModes: [false, true] }, tags: ['golden5', 'ties'] });
  add('priorities-due-dates', 'every priority tier and a custom text priority (due dates, priority cell)', M(), [
    ...PRIORITIES.map((p, i) => F({ id: `PR-${i}`, title: `Priority ${p || '(empty)'}`, severity: SEVS[i % 5], priority: p })),
    F({ id: 'PR-X', title: 'Custom priority <b>&</b> $&', severity: 'low', priority: 'Custom <b>&</b> $&' })], { variants: SS, tags: ['priority'] });
  add('policies-owner-edge', 'more than four policies (cut at four), no policies, owner set/empty, HTML in policies', M(), [
    F({ id: 'PO-1', title: 'Seven policies', policies: Array.from({ length: 7 }, (_, i) => `Policy ${i + 1} <&>`), owner: 'Owner <&>' }),
    F({ id: 'PO-2', title: 'No policies, no owner', policies: [], owner: '' }),
    F({ id: 'PO-3', title: 'Duplicate policies', policies: ['Same', 'Same', 'Same', 'Same', 'Same'], owner: 'x' }),
  ], { tags: ['policies'] });
  add('loose-input-shapes', 'legacy input shapes that applySnapshot normalises: technical/recs/policies as strings (with \\n and CRLF), evidence as a string, description/impact as ARRAYS (builder supports them), null/missing fields, unknown severity, unknown exception kind/extra keys, f.id missing', M(), [
    { id: 'LS-1', title: 'String lists', severity: 'high', category: 'CSPM', description: 'd', impact: 'i', technical: 'Line a\nLine b\r\nLine c\\nLine d', policies: 'Pol a\nPol b', recs: 'Rec a\nRec b:\nRec c', priority: '', owner: '', evidence: EVIDENCE_PNG, exception: { active: false } },
    { id: 'LS-2', title: 'Array description and impact', severity: 'medium', category: 'CSPM', description: ['First **point**', 'Second [link](https://docs.example.com/p)', ''], impact: ['Impact one', 'Impact <two>'], technical: [], policies: [], recs: [], exception: { active: false, reason: '' } },
    { id: 'LS-3', title: 'Empty arrays', severity: 'low', category: 'CSPM', description: [], impact: [], technical: [], policies: [], recs: [] },
    { title: 'No id, nothing else' },
    { id: 'LS-5', title: null, severity: null, category: null, description: null, impact: null, technical: null, policies: null, recs: null, priority: null, owner: null, evidence: null, exception: null },
    { id: 'LS-6', title: 'Exception with an unknown kind', severity: 'high', category: 'CSPM', exception: { active: true, reason: 'r', kind: 'something', extra: 1, source: 'manual' } },
    { id: 'LS-7', title: 'Truthy active, reason number', severity: 'high', category: 'CSPM', exception: { active: 1, reason: 5 } },
    { id: 'LS-8', title: 'Acknowledged with the active flag a string', severity: 'high', category: 'CSPM', exception: { active: 'yes', reason: 'z', kind: 'acknowledge' } },
    { id: 'LS-9', title: 'Internal markers', severity: 'low', category: 'CSPM', _ruleKey: 'configurationfindings|r-1', _matchedLoosely: true, _sourceSubscription: 'sub-a', _sourceSubscriptions: ['a', 7, 'b'], _pipelineScan: true, _resources: ['r1', 9], _wizSourceId: 'wiz-1', notes: [{ text: 'a note', time: 't' }] },
  ], { variants: SS, tags: ['shapes'] });
  add('unknown-severity', 'unknown / capitalised severities ("Critical", "weird", "")', M(), [
    F({ id: 'US-1', title: 'Capital Critical', severity: 'Critical' }), F({ id: 'US-2', title: 'Weird', severity: 'weird' }), F({ id: 'US-3', title: 'Empty severity', severity: '' }),
    F({ id: 'US-4', title: 'Real high', severity: 'high' }),
  ], { variants: SS, tags: ['severity'] });
  add('ids-anchors', 'duplicate ids, empty ids, ids with spaces / unicode / symbols (anchor ids)', M(), [
    F({ id: 'DUP-1', title: 'Dup one' }), F({ id: 'DUP-1', title: 'Dup two' }), F({ id: '', title: 'No id' }), F({ id: 'ID WITH SPACES', title: 'Spaces' }),
    F({ id: 'מזהה-עברית-1', title: 'Hebrew id' }), F({ id: 'A/B#C?d=e&f', title: 'Symbols' }), F({ id: '  trim  ', title: 'Padded' }), F({ id: 'x'.repeat(120), title: 'Long id' }),
  ], { variants: SS, tags: ['ids'] });

  /* ---- risk score boundaries (calcRiskScore uses weights 10/7/4/1/0, percent thresholds 75/50/25; exceptions score 0) */
  const rs = (id, desc, sevs, o = {}) => add(id, desc, M(), sevs.map((s, i) => F({ id: `${id}-${i}`, title: `${id} ${i}`, severity: s, ...(o.exc && o.exc[i] ? { exception: o.exc[i] } : {}) })), { tags: ['risk'] });
  rs('rs-100', 'all critical: 100 percent', ['critical', 'critical', 'critical', 'critical']);
  rs('rs-75', 'exactly 75 percent', ['critical', 'critical', 'critical', 'info']);
  rs('rs-50', 'exactly 50 percent', ['critical', 'info']);
  rs('rs-25', 'exactly 25 percent', ['critical', 'info', 'info', 'info']);
  rs('rs-10', '10 percent (one low)', ['low']);
  rs('rs-0-info', 'only info: 0 percent', ['info', 'info']);
  rs('rs-none-scored', 'every finding excepted or acknowledged: the dash label', ['critical', 'high', 'low'], { exc: [EXCL(), TEMP(), ACK()] });

  /* ---- golden 5 variety */
  add('golden5-few', 'fewer than five eligible findings (two) plus excepted ones', M(), [
    F({ id: 'GF-1', title: 'Only eligible 1', severity: 'low', impact: 'Impact 1', recs: ['Rec 1'] }),
    F({ id: 'GF-2', title: 'Only eligible 2', severity: 'critical', impact: '', recs: [] }),
    F({ id: 'GF-3', title: 'Excepted high', severity: 'high', exception: EXCL() }), F({ id: 'GF-4', title: 'Acknowledged high', severity: 'high', exception: ACK() })],
  { variants: SS, buttons: { sortModes: [false] }, tags: ['golden5'] });

  /* ---- mixed realistic, then the big ones */
  add('mixed-60', '60 pseudo-random synthetic findings (all categories, severities, exceptions, evidence, references)', M(), mixed(60, 7), { variants: FM, buttons: { sortModes: [false, true] }, tags: ['mixed'] });

  const big = [];
  big.push({ id: 'big-500', desc: '500 synthetic findings (PRNG seed 500)', tags: ['big'], variants: ONE, buttons: null, snapshot: { version: 1, meta: M(), findings: mixed(500, 500) } });
  big.push({ id: 'big-3000', desc: '3000 synthetic findings (PRNG seed 3000), output stored as sha256 + length only', tags: ['big', 'hash-only'], variants: ONE, buttons: null, hashOnly: true, snapshot: { version: 1, meta: M(), findings: mixed(3000, 3000) } });
  return { cases, big };
}

/* ================================================================== version-PDF scenarios (products.js _exportVersionAsPdf) */

function versionScenarios() {
  const mk = (id, title, severity, exception) => ({
    id, title, severity, category: 'CSPM', description: 'Synthetic description.', impact: 'Synthetic impact.', technical: ['Resource: synthetic'], policies: [], recs: ['Fix it.'], priority: '', owner: '', evidence: [], exception: exception || { active: false, reason: '' },
  });
  const baseline = [
    mk('B-1', 'Public Bucket', 'high', { active: true, reason: 'accepted' }),
    mk('B-2', '  Open SSH $& port  ', 'critical', { active: true, reason: 'accepted' }),
    mk('B-3', 'Temp thing', 'medium', { active: true, reason: 'temp', source: 'temp_excepted' }),
    mk('B-4', 'Zombie <b>&</b> "q"', 'low', { active: true, reason: 'accepted' }),
    mk('B-5', 'Resolved finding', 'low'),
    mk('B-6', 'Excepted and stays excepted', 'low', { active: true, reason: 'accepted' }),
  ];
  const current = [
    mk('C-1', 'public bucket', 'high'),
    mk('C-2', 'Open SSH $& port', 'critical'),
    mk('C-3', 'TEMP THING', 'medium'),
    mk('C-4', 'Zombie <b>&</b> "q"', 'low'),
    mk('C-5', 'Brand new finding', 'medium'),
    mk('C-6', 'Excepted and stays excepted', 'low', { active: true, reason: 'accepted' }),
  ];
  const noZombies = [mk('N-1', 'Only new stuff', 'high'), mk('N-2', 'Public Bucket', 'high', { active: true, reason: 'still excepted' })];
  const snap = (version, status, findings, metaOver = {}) => ({ version, status, meta: M({ reportVersion: 'user typed 9.9', ...metaOver }), findings, ...(status === 'published' ? { riskScore: { score: 40, percent: 40, label: 'medium' } } : {}) });
  const list = (rows) => rows.map(([version, status]) => ({ version, status }));
  const stdList = list([['1.0', 'published'], ['1.1', 'published'], ['1.2', 'draft'], ['1.3', 'published'], ['0.9', 'published'], ['2.0', 'published']]);
  return [
    { id: 'v-minor-zombies-trend', desc: 'minor v1.2 (draft) with zombies, trend ok (text with HTML and $&); prior = highest published below (1.1)', productId: 'p-synth', ver: '1.2', severitySort: false,
      versions: stdList, snapshots: { '1.2': snap('1.2', 'draft', current), '1.1': snap('1.1', 'published', baseline), '1.0': snap('1.0', 'published', baseline.slice(0, 2)) }, trend: { mode: 'ok', text: 'Trend: 2 findings <returned> & "came back" $& $1.' } },
    { id: 'v-minor-zombies-trend-en-sorted', desc: 'same, English report, severity-sort checkbox ON, published (no watermark)', productId: 'p-synth', ver: '1.2', severitySort: true,
      versions: stdList, snapshots: { '1.2': snap('1.2', 'published', current, { reportLang: 'en' }), '1.1': snap('1.1', 'published', baseline), '1.0': snap('1.0', 'published', baseline) }, trend: { mode: 'ok', text: 'English trend text.' } },
    { id: 'v-minor-zombies-trend-500', desc: 'minor with zombies, trend endpoint answers 500: the chapter has the table only', productId: 'p-synth', ver: '1.2', severitySort: false,
      versions: stdList, snapshots: { '1.2': snap('1.2', 'draft', current), '1.1': snap('1.1', 'published', baseline) }, trend: { mode: 'http', status: 500 } },
    { id: 'v-minor-zombies-trend-abort', desc: 'minor with zombies, trend request fails at the network level (graceful degrade)', productId: 'p-synth', ver: '1.2', severitySort: false,
      versions: stdList, snapshots: { '1.2': snap('1.2', 'draft', current), '1.1': snap('1.1', 'published', baseline) }, trend: { mode: 'abort' } },
    { id: 'v-minor-zombies-trend-empty', desc: 'minor with zombies, trend answers 200 with an empty text: table only', productId: 'p-synth', ver: '1.2', severitySort: false,
      versions: stdList, snapshots: { '1.2': snap('1.2', 'published', current), '1.1': snap('1.1', 'published', baseline) }, trend: { mode: 'ok', text: '' } },
    { id: 'v-minor-no-prior', desc: 'minor v1.1 but no published version below it: no chapter, no trend call', productId: 'p-synth', ver: '1.1', severitySort: false,
      versions: list([['1.1', 'draft'], ['1.2', 'published']]), snapshots: { '1.1': snap('1.1', 'draft', current) }, trend: { mode: 'ok', text: 'never asked' } },
    { id: 'v-minor-no-zombies', desc: 'minor with a prior version but zero zombies: no trend call, no chapter', productId: 'p-synth', ver: '1.3', severitySort: false,
      versions: list([['1.1', 'published'], ['1.3', 'draft']]), snapshots: { '1.3': snap('1.3', 'draft', noZombies), '1.1': snap('1.1', 'published', baseline) }, trend: { mode: 'ok', text: 'never asked' } },
    { id: 'v-major', desc: 'major version 2.0: the regression branch is skipped entirely (no versions list call)', productId: 'p-synth', ver: '2.0', severitySort: false,
      versions: stdList, snapshots: { '2.0': snap('2.0', 'published', current), '1.1': snap('1.1', 'published', baseline) }, trend: { mode: 'ok', text: 'never asked' } },
    { id: 'v-versions-list-fails', desc: 'minor, but the versions list answers 500: the regression chapter is skipped, the PDF still goes out', productId: 'p-synth', ver: '1.2', severitySort: false,
      versions: 'fail', snapshots: { '1.2': snap('1.2', 'draft', current), '1.1': snap('1.1', 'published', baseline) }, trend: { mode: 'ok', text: 'never asked' } },
    { id: 'v-system-version-differs', desc: 'the system version (top-level "version") differs from the ver argument: the cover shows the system version, the filter uses it', productId: 'p-synth', ver: '1.2', severitySort: false,
      versions: stdList, snapshots: { '1.2': { ...snap('1.4', 'published', current) }, '1.1': snap('1.1', 'published', baseline), '1.3': snap('1.3', 'published', baseline) }, trend: { mode: 'ok', text: 'Trend for the system version.' } },
  ];
}

/* ================================================================== the temp copy of the app */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'p7-golden-'));
let server = null;
let browser = null;

async function cleanup() {
  try { await browser?.close(); } catch { /* closed */ }
  try { server?.kill(); } catch { /* gone */ }
  await sleep(1500);
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch (e) { console.log(`(could not delete ${tmp}: ${e.message})`); }
}
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { cleanup().finally(() => process.exit(130)); });
process.on('exit', () => { try { server?.kill(); } catch { /* gone */ } });

async function startServer() {
  for (const n of ['app.py', 'index.html', 'alembic.ini', 'backend', 'static', 'templates', 'migrations', 'services', 'blueprints', 'assets']) {
    const s = path.join(ROOT, n);
    if (fs.existsSync(s)) fs.cpSync(s, path.join(tmp, n), { recursive: true, filter: (p) => !/__pycache__|\.pyc$/.test(p) });
  }
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(DATABASE_URL|APP_TOKEN|GOOGLE_|WIZI_|GEMINI_|RATE_LIMIT)/.test(k)));
  env.AUTH_DISABLED = '1'; // sign-in is always on in the app; these checks run in the old open mode (the viewer runs clear it)
  Object.assign(env, { PORT: String(PORT), FLASK_DEBUG: '0', PYTHONUTF8: '1', RATE_LIMIT_MAX: '0' });
  if (await fetch(`${BASE}/api/health`).then(() => true, () => false)) throw new Error(`port ${PORT} is already in use: refusing to start`);
  const log = fs.openSync(path.join(tmp, 'server.log'), 'a');
  server = spawn('python', ['app.py'], { cwd: tmp, env, stdio: ['ignore', log, log] });
  let ready = false;
  for (let i = 0; i < 90 && !ready; i++) {
    ready = await fetch(`${BASE}/api/health`).then((r) => r.ok, () => false);
    if (!ready) await sleep(500);
  }
  if (!ready) throw new Error(`the temp app did not start within 45 s\n${fs.readFileSync(path.join(tmp, 'server.log'), 'utf8').slice(-1500)}`);
}

async function probePdf() {
  const html = '<!doctype html><html><head><meta charset="utf-8"></head><body><section class="page-section"><h1>probe</h1><p>hello</p></section></body></html>';
  const r = await fetch(`${BASE}/api/render-pdf`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ html, meta: { client: 'x' } }) });
  const buf = Buffer.from(await r.arrayBuffer());
  const out = { status: r.status, contentType: r.headers.get('content-type'), bytes: buf.length, head: buf.subarray(0, 8).toString('latin1') };
  if (r.status !== 200) out.error = buf.toString('utf8').slice(0, 2000);
  return out;
}

const variantKey = (v) => `d${v.isDraft ? 1 : 0}-s${v.severitySort ? 1 : 0}${v.sort ? `-fs:${v.sort.col}:${v.sort.dir}` : ''}`;

/* ================================================================== capture */

const PDF_STUB = Buffer.from('%PDF-1.4 stub');
const STUBS = [
  { re: /\/api\/render-pdf(\?.*)?$/, kind: 'pdf', type: 'application/pdf' },
  { re: /\/api\/export-zip$/, kind: 'zip', type: 'application/zip' },
  { re: /\/api\/export\/html$/, kind: 'interactiveHtml', type: 'text/html' },
  { re: /\/api\/export\/xlsx$/, kind: 'xlsx', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
];

/** In-page: load a snapshot exactly as the app does and read what the builder reads. */
const PAGE_LIB = `
window.__p7 = {
  async mods() {
    if (!this._m) {
      const f = await import('/static/js/src/findings.js');
      const s = await import('/static/js/src/state.js');
      const c = await import('/static/js/src/core.js');
      this._m = { f, s: s.state, c };
    }
    return this._m;
  },
  async load(snapshot) {
    const { f, s } = await this.mods();
    f.applySnapshot(snapshot);
    s.findingsSortState = { col: null, dir: 'asc' };
  },
};
`;

async function capture() {
  const result = { cases: {}, requests: {}, versionPdf: {}, unit: null, notes: {} };
  const dialogs = [];
  const consoleErrors = [];

  browser = await chromium.launch({ channel: 'msedge', headless: true });
  const makePage = async (uiLang) => {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, acceptDownloads: true });
    await ctx.addInitScript((lang) => { try { localStorage.clear(); localStorage.setItem('ui-lang', lang); } catch { /* ignore */ } }, uiLang);
    const pg = await ctx.newPage();
    pg.on('dialog', (d) => { dialogs.push({ type: d.type(), message: d.message() }); d.accept().catch(() => {}); });
    pg.on('pageerror', (e) => consoleErrors.push(String(e)));
    await pg.route('**/assets/cover.png', (route) => route.fulfill({ status: 200, contentType: 'image/png', body: COVER_DEFAULT_PNG }));
    await pg.goto(`${BASE}/`);
    await pg.waitForSelector('#btn-lang-toggle');
    await pg.evaluate(PAGE_LIB);
    // wait for the default cover to be read (FileReader), observed through the builder itself
    let coverReady = false;
    for (let i = 0; i < 40 && !coverReady; i++) {
      coverReady = await pg.evaluate(async (needle) => {
        const { f } = await window.__p7.mods();
        return f.buildReportHtml({}).includes(needle);
      }, COVER_DEFAULT_DATA_URL);
      if (!coverReady) await sleep(250);
    }
    if (!coverReady) throw new Error('the default cover image was never embedded (the /assets/cover.png stub did not reach the page)');
    return pg;
  };
  const pg = await makePage('he');

  /* ---------- per case: builder output */
  const loadOneCase = async (c) => {
    await pg.evaluate((snap) => window.__p7.load(snap), c.snapshot);
  };
  const runCase = async (c) => {
    await loadOneCase(c);
    const t0 = Date.now();
    const info = await pg.evaluate(async (variants) => {
      const { f, s } = await window.__p7.mods();
      const out = { variants: [], risk: f.calcRiskScore(), filenames: { pdf: f.buildFilename('pdf'), zip: f.buildFilename('zip'), html: f.buildFilename('html'), xlsx: f.buildFilename('xlsx'), json: f.buildFilename('json') }, findingsLength: s.findings.length };
      for (const v of variants) {
        s.findingsSortState = v.sort ? { col: v.sort.col, dir: v.sort.dir } : { col: null, dir: 'asc' };
        const t = performance.now();
        const html = f.buildReportHtml({ isDraft: v.isDraft, severitySort: v.severitySort });
        out.variants.push({ html, ms: Math.round(performance.now() - t) });
      }
      s.findingsSortState = { col: null, dir: 'asc' };
      // determinism: build the first variant again, byte for byte
      const v0 = variants[0];
      out.again = f.buildReportHtml({ isDraft: v0.isDraft, severitySort: v0.severitySort });
      return out;
    }, c.variants);
    const entry = { desc: c.desc, tags: c.tags, risk: info.risk, filenames: info.filenames, variants: {} };
    c.variants.forEach((v, i) => {
      const key = variantKey(v);
      const html = info.variants[i].html;
      entry.variants[key] = c.hashOnly ? { sha256: sha256(html), length: html.length } : { html };
    });
    if (info.again !== info.variants[0].html) { result.notes.nondeterministic = [...(result.notes.nondeterministic || []), c.id]; console.log(`NONDETERMINISTIC: ${c.id}`); }
    result.cases[c.id] = entry;
    console.log(`ok   ${c.id}  (${c.variants.length} variant(s), ${info.variants.map((x) => x.html.length).join('/')} chars, ${Date.now() - t0} ms)`);
  };

  const { cases, big } = buildCorpus();
  const picked = ONLY ? [...cases, ...big].filter((c) => ONLY.test(c.id)) : [...cases, ...big];
  for (const c of picked) await runCase(c);



  /* ---------- unit vectors of the small exported helpers */
  if (!ONLY) result.unit = await pg.evaluate(unitVectors, { evPng: EVIDENCE_PNG });

  /* ---------- the legacy export buttons: request bodies, file names, flags */
  const captured = [];
  const STUB_RE = /\/api\/(render-pdf|export-zip|export\/html|export\/xlsx)(\?.*)?$/;
  const stubHandler = async (route) => {
    const req = route.request();
    const u = new URL(req.url());
    const stub = STUBS.find((s) => s.re.test(u.pathname + u.search));
    captured.push({ kind: stub.kind, path: u.pathname, query: u.search, method: req.method(), contentType: req.headers()['content-type'], postData: req.postData() });
    await route.fulfill({ status: 200, contentType: stub.type, body: PDF_STUB });
  };
  await pg.route(STUB_RE, stubHandler);

  const clickCapture = async (btnId, kind) => {
    await pg.evaluate(() => { try { localStorage.removeItem('cspm_has_exported'); } catch { /* ignore */ } });
    captured.length = 0;
    let enabled = false;
    for (let i = 0; i < 20 && !enabled; i++) {
      enabled = await pg.evaluate((id) => !document.getElementById(id).disabled, btnId);
      if (!enabled) await sleep(100);
    }
    if (!enabled) {
      await sleep(400);
      return { disabled: true, requests: captured.length };
    }
    const dlP = pg.waitForEvent('download', { timeout: 25000 });
    await pg.evaluate((id) => document.getElementById(id).click(), btnId);
    const dl = await dlP;
    const file = await dl.path();
    const content = file ? fs.readFileSync(file) : null;
    const flagValue = await pg.evaluate(() => localStorage.getItem('cspm_has_exported'));
    const reqs = captured.filter((c) => c.kind === kind);
    const out = { disabled: false, downloadFilename: dl.suggestedFilename(), cspm_has_exported: flagValue, requestCount: captured.length };
    if (reqs.length) {
      const q = reqs[0];
      out.request = { method: q.method, path: q.path, query: q.query, contentType: q.contentType, bodySha256: sha256(q.postData || ''), bodyLength: (q.postData || '').length, _body: JSON.parse(q.postData || 'null') };
    }
    out._downloadContent = content;
    return out;
  };
  const shapeBody = (body, storeHtml) => {
    const out = {};
    for (const k of Object.keys(body)) {
      if (k === 'html') out.html = storeHtml ? body.html : { sha256: sha256(body.html), length: body.html.length };
      else out[k] = body[k];
    }
    return out;
  };
  const finish = (o, storeHtml) => {
    if (o.request) { o.request.body = shapeBody(o.request._body, storeHtml); o.request.bodyKeys = Object.keys(o.request._body || {}); delete o.request._body; }
    delete o._downloadContent;
    return o;
  };

  for (const c of picked.filter((x) => x.buttons)) {
    await loadOneCase(c);
    const rec = { desc: c.desc, golden5: null, pdf: {}, zip: {}, report: {}, once: {} };
    let firstMode = true;
    for (const ss of c.buttons.sortModes) {
      await pg.evaluate((v) => { document.getElementById('chk-severity-sort').checked = v; }, ss);
      for (const g5 of [true, false]) {
        await pg.evaluate((v) => { document.getElementById('chk-golden5').checked = v; }, g5);
        const key = `ss${ss ? 1 : 0}-g5${g5 ? 'on' : 'off'}`;
        const pdf = await clickCapture('btn-render-pdf', 'pdf');
        const pdfHtml = pdf.request ? pdf.request._body.html : null;
        const builderHtml = await pg.evaluate(async (v) => (await window.__p7.mods()).f.buildReportHtml({ severitySort: v }), ss);
        if (pdf.request) pdf.request.htmlEqualsPlainBuilder = pdfHtml === builderHtml;
        if (pdf.request && g5) {
          // Golden 5: the findings the legacy rule picks (a copy of export.js buildGolden5Html's selection) vs the chapter actually injected
          const g = await pg.evaluate(golden5Probe);
          const chapter = (pdfHtml.match(/<section class="section-intro golden5-chapter" id="golden5">[\s\S]*?<\/section>/) || [''])[0];
          const titles = [...chapter.matchAll(/<span class="golden5-title">([\s\S]*?)<\/span>/g)].map((m) => m[1]);
          const ranks = [...chapter.matchAll(/<span class="golden5-rank">#(\d+)<\/span>/g)].map((m) => Number(m[1]));
          const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
          const trunc = (s, n) => { s = String(s || ''); return s.length > n ? `${s.slice(0, n)}…` : s; };
          const expectedTitles = g.picked.map((p) => esc(trunc(p.title, 80)));
          rec.golden5 = {
            pickedIds: g.picked.map((p) => p.id), pickedTitles: g.picked.map((p) => p.title), chapterPresent: chapter.length > 0, chapterTitles: titles, chapterRanks: ranks,
            chapterMatchesRule: JSON.stringify(titles) === JSON.stringify(expectedTitles) && JSON.stringify(ranks) === JSON.stringify(g.picked.map((_, i) => i + 1)),
            tocEntryInjected: pdfHtml.includes('<li class="toc-item"><span><a href="#golden5">'), sectionIdCount: (pdfHtml.match(/id="golden5"/g) || []).length,
            chapterBeforeFindingsSummary: chapter ? pdfHtml.indexOf(chapter) < pdfHtml.indexOf('<h1 id="findings-summary"') : null,
          };
          if (!rec.golden5.chapterMatchesRule && g.picked.length) console.log(`WARN golden5 chapter != rule for ${c.id}`);
        }
        rec.pdf[key] = finish(pdf, true);
        const zip = await clickCapture('btn-export-zip', 'zip');
        if (zip.request && pdf.request) zip.request.htmlSameAsPdf = zip.request._body.html === pdfHtml;
        rec.zip[key] = finish(zip, false);
      }
      const dlHtml = await clickCapture('btn-download', 'none');
      const asBuilder = await pg.evaluate(async (v) => {
        const { f, s } = await window.__p7.mods();
        return { draftFlag: s.loadedVersionStatus, draft: f.buildReportHtml({ isDraft: s.loadedVersionStatus === 'draft', severitySort: v }) };
      }, ss);
      const dlText = dlHtml._downloadContent ? dlHtml._downloadContent.toString('utf8') : null;
      rec.report[`ss${ss ? 1 : 0}`] = { reportHtmlDownload: { ...finish(dlHtml, false), loadedVersionStatus: asBuilder.draftFlag, htmlSha256: dlText ? sha256(dlText) : null, htmlLength: dlText ? dlText.length : null, equalsBuilder: dlText === asBuilder.draft } };
      // preview: window.open is replaced so the document.write() payload can be read
      const prev = await pg.evaluate(async () => {
        window.__prev = null;
        const orig = window.open;
        window.open = () => ({ document: { open() {}, write(h) { window.__prev = h; }, close() {} } });
        document.getElementById('btn-generate').click();
        window.open = orig;
        const { f, s } = await window.__p7.mods();
        const sortOn = document.getElementById('chk-severity-sort').checked;
        return { written: window.__prev, expected: f.buildReportHtml({ isDraft: s.loadedVersionStatus === 'draft', severitySort: sortOn }) };
      });
      rec.report[`ss${ss ? 1 : 0}`].preview = { htmlSha256: prev.written ? sha256(prev.written) : null, htmlLength: prev.written ? prev.written.length : null, equalsBuilder: prev.written === prev.expected };
      if (firstMode) {
        rec.once.interactiveHtml = finish(await clickCapture('btn-export-html', 'interactiveHtml'), false);
        rec.once.xlsx = finish(await clickCapture('btn-export-xlsx', 'xlsx'), false);
        const js = await clickCapture('btn-export-json', 'none');
        const jsText = js._downloadContent ? js._downloadContent.toString('utf8') : null;
        const parsed = jsText ? JSON.parse(jsText) : null;
        rec.once.json = { ...finish(js, false), contentSha256: jsText ? sha256(jsText) : null, contentLength: jsText ? jsText.length : null, topKeys: parsed ? Object.keys(parsed) : null, metaKeys: parsed ? Object.keys(parsed.meta) : null, findingsCount: parsed ? parsed.findings.length : null, hasFormDraft: parsed ? !!parsed.formDraft : null, noteKeysPresent: parsed ? parsed.findings.some((f) => 'notes' in f) : null };
        firstMode = false;
      }
    }
    result.requests[c.id] = rec;
    console.log(`ok   buttons ${c.id}`);
  }
  await pg.unroute(STUB_RE, stubHandler);

  /* ---------- the legacy version-PDF flow */
  if (!ONLY || versionScenarios().some((sc) => ONLY.test(sc.id))) {
    let current = null;
    const log = [];
    const ROUTE_RE = /\/api\/(products\/p-synth\/versions|generate-regression-trend|render-pdf)/;
    const handler = async (route) => {
      const req = route.request();
      const u = new URL(req.url());
      if (!current) { await route.continue(); return; }
      const p = u.pathname;
      const entry = { method: req.method(), path: p, query: u.search };
      log.push(entry);
      let m;
      if (req.method() === 'GET' && /\/api\/products\/p-synth\/versions$/.test(p)) {
        if (current.versions === 'fail') { await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'list failed' }) }); return; }
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(current.versions) });
        return;
      }
      if (req.method() === 'GET' && (m = /\/api\/products\/p-synth\/versions\/([^/]+)$/.exec(p))) {
        const snap = current.snapshots[decodeURIComponent(m[1])];
        if (!snap) { await route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ error: 'not found' }) }); return; }
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(snap) });
        return;
      }
      if (req.method() === 'POST' && /\/api\/generate-regression-trend$/.test(p)) {
        entry.body = JSON.parse(req.postData() || 'null');
        const t = current.trend;
        if (t.mode === 'abort') { await route.abort('failed'); return; }
        if (t.mode === 'http') { await route.fulfill({ status: t.status, contentType: 'application/json', body: JSON.stringify({ error: 'upstream' }) }); return; }
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ trend_text: t.text, model: 'stub' }) });
        return;
      }
      if (req.method() === 'POST' && /\/api\/render-pdf$/.test(p)) {
        entry.postData = req.postData();
        await route.fulfill({ status: 200, contentType: 'application/pdf', body: PDF_STUB });
        return;
      }
      await route.continue();
    };
    await pg.route(ROUTE_RE, handler);
    const warnings = [];
    pg.on('console', (msg) => { if (msg.type() === 'warning') warnings.push(msg.text()); });
    const neutral = cases.find((c) => c.id === 'basic-he');
    for (const sc of versionScenarios()) {
      if (ONLY && !ONLY.test(sc.id)) continue;
      current = sc;
      log.length = 0;
      warnings.length = 0;
      await loadOneCase(neutral);
      await pg.evaluate((v) => { document.getElementById('chk-severity-sort').checked = v; try { localStorage.removeItem('cspm_has_exported'); } catch { /* ignore */ } }, sc.severitySort);
      const dlP = pg.waitForEvent('download', { timeout: 25000 });
      await pg.evaluate(async ({ pid, ver }) => {
        const { ProductsPanel } = await import('/static/js/src/products.js');
        await ProductsPanel._exportVersionAsPdf(pid, ver);
      }, { pid: sc.productId, ver: sc.ver });
      const dl = await dlP;
      const after = await pg.evaluate(async () => {
        const { s } = await window.__p7.mods();
        return { findingsLength: s.findings.length, reportVersionField: document.getElementById('report-version').value, flag: localStorage.getItem('cspm_has_exported'), aiModelValue: (document.getElementById('ai-model') || {}).value ?? null };
      });
      const render = log.find((e) => e.path.endsWith('/api/render-pdf'));
      const body = JSON.parse(render.postData);
      const html = body.html;
      const chapter = (html.match(/<section class="page-section regression-chapter" id="regression-trend">[\s\S]*?<\/section>/) || [''])[0];
      result.versionPdf[sc.id] = {
        desc: sc.desc,
        input: { productId: sc.productId, ver: sc.ver, severitySortChecked: sc.severitySort, trend: sc.trend },
        calls: log.map((e) => ({ method: e.method, path: e.path, query: e.query, ...(e.body ? { body: e.body } : {}) })),
        renderPdf: { query: render.query, bodyKeys: Object.keys(body), meta: body.meta, html },
        downloadFilename: dl.suggestedFilename(),
        regressionChapterPresent: chapter.length > 0,
        regressionChapter: chapter,
        tocEntryInjected: html.includes('<a href="#regression-trend">'),
        golden5Injected: html.includes('id="golden5"'),
        editorAfter: after,
        consoleWarnings: [...warnings],
      };
      console.log(`ok   version-pdf ${sc.id}  (chapter ${chapter ? 'yes' : 'no'}, ${log.length} call(s))`);
    }
    current = null;
    await pg.unroute(ROUTE_RE, handler);
  }

  /* ---------- hidden coupling check: the UI language (he/en) must not change the report HTML */
  if (!ONLY) {
    const pgEn = await makePage('en');
    const ids = ['basic-he', 'basic-en', 'markdown-links-en', 'reference-lines-he', 'recs-preambles-en', 'key-topics-html', 'all-categories-en', 'meta-empty', 'zero-en', 'long-text-boundaries'];
    const checked = [];
    let identical = true;
    for (const id of ids) {
      const c = cases.find((x) => x.id === id);
      await pgEn.evaluate((snap) => window.__p7.load(snap), c.snapshot);
      const html = await pgEn.evaluate(async (v) => (await window.__p7.mods()).f.buildReportHtml({ isDraft: v.isDraft, severitySort: v.severitySort }), c.variants[0]);
      const same = html === result.cases[id].variants[variantKey(c.variants[0])].html;
      checked.push({ id, identicalToHeUiRun: same });
      if (!same) identical = false;
    }
    result.notes.uiLanguageCoupling = { uiLangs: ['he', 'en'], checked, identical };
    console.log(`ok   ui-language coupling: ${identical ? 'none (identical output)' : 'FOUND, see notes'}`);
  }

  result.notes.dialogs = dialogs;
  result.notes.pageErrors = consoleErrors;
  return { result, picked, cases, big };
}

/* ---- page-side helpers (serialised into the page) */
function unitVectors({ evPng }) {
  return (async () => {
    const { f, c } = await window.__p7.mods();
    const strs = ['', 'plain', 'a & b', '<b>"x"</b>', "it's", '$& $1', null, undefined, 5, 'x<>&"\'', '\n', 'עברית & <>'];
    const urls = [evPng, 'data:image/png;base64,AAAA', 'data:image/png;base64,AAAA==', 'data:image/jpeg;base64,/9j/4AAQ', 'data:image/jpg;base64,AAAA', 'data:image/gif;base64,R0lG', 'data:image/webp;base64,UklG', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,', 'data:image/png;base64,AA AA', 'data:image/png;base64,AAAA"', 'data:text/html;base64,AAAA', 'http://x/y.png', 'javascript:alert(1)', '', null, undefined, 5, {}, 'DATA:image/png;base64,AAAA', 'data:image/png;base64,AAAA\n', 'data:image/png;base64,A=A'];
    const counts = [{}, { critical: 1 }, { high: 2, low: 1 }, { critical: 1, high: 1, medium: 1, low: 1, info: 1 }, { info: 5 }, { medium: 3, low: 3 }, { critical: 7, info: 1 }, { high: 100 }, { low: 0, info: 0 }, { critical: 1, high: 1 }, { medium: 1 }];
    const labels = { critical: 'C', high: 'H', medium: 'M', low: 'L', info: 'I' };
    const texts = ['', 'one', 'one\ntwo', '  one  \n\n two  ', 'a\\nb', 'a\r\nb', '<b>x</b>\n$&', '\n\n', null, undefined, 'x\ny\nz\n'];
    const dates = [['05/11/2026', 'מיידי (0–7 ימים)'], ['05/11/2026', 'גבוהה (עד 30 ימים)'], ['05/11/2026', 'בינונית (30–60 ימים)'], ['05/11/2026', 'נמוכה (60–120 ימים)'], ['05/11/2026', 'למעקב'], ['05/11/2026', ''], ['05/11/2026', 'custom'], ['31/12/2026', 'גבוהה (עד 30 ימים)'], ['28/02/2028', 'נמוכה (60–120 ימים)'], ['', 'גבוהה (עד 30 ימים)'], ['soon', 'גבוהה (עד 30 ימים)'], ['5/1/2026', 'מיידי (0–7 ימים)'], ['32/01/2026', 'מיידי (0–7 ימים)'], ['29/03/2026', 'מיידי (0–7 ימים)'], ['25/10/2026', 'מיידי (0–7 ימים)']];
    const ids = ['', null, undefined, 'CSPM-001', ' spaced id ', 'a/b#c', 'עברית', 'xxxxx', '12', 5];
    const u = (x) => (x === undefined ? '__undefined__' : x);
    return {
      escapeHtml: strs.map((s) => ({ in: u(s), out: c.escapeHtml(s) })),
      isValidDataUrl: urls.map((x) => ({ in: u(x), valid: c.isValidDataUrl(x), sanitized: c.sanitizeDataUrl(x) })),
      linesToListHtml: texts.map((s) => ({ in: u(s), out: f.linesToListHtml(s) })),
      buildSeverityChartSvg: counts.map((n) => ({ in: n, defaultLabels: f.buildSeverityChartSvg(n), customLabels: f.buildSeverityChartSvg(n, labels) })),
      calcDueDate: dates.map(([d, p]) => ({ in: [d, p], out: f.calcDueDate(d, p) })),
      makeFindingAnchorId: ids.map((i) => ({ in: u(i), out: f.makeFindingAnchorId(i) })),
    };
  })();
}

function golden5Probe() {
  return (async () => {
    const { s } = await window.__p7.mods();
    const W = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };
    // the selection of export.js buildGolden5Html: no active exception, stable sort by severity weight (descending, unknown = -1), first five
    const picked = (s.findings || []).filter((x) => !(x.exception && x.exception.active))
      .sort((a, b) => (W[b.severity] !== undefined ? W[b.severity] : -1) - (W[a.severity] !== undefined ? W[a.severity] : -1)).slice(0, 5)
      .map((x) => ({ id: x.id, title: x.title, severity: x.severity }));
    return { picked };
  })();
}

/* ================================================================== output */

function buildOutputs({ result, cases, big }) {
  const corpus = { schema: 1, note: 'SYNTHETIC inputs only (project rule: no real data in fixtures). Regenerate with frontend/scripts/gen-report-html-golden.mjs. `snapshot` is fed to the real legacy applySnapshot() before buildReportHtml().', defaultCoverDataUrl: COVER_DEFAULT_DATA_URL, cases: cases.map(({ hashOnly, ...c }) => c), versionScenarios: versionScenarios() };
  const corpusBig = { schema: 1, note: 'The two large synthetic cases (500 and 3000 findings), generated from a seeded PRNG (mulberry32; see the generator).', cases: big.map((c) => ({ ...c, hashOnly: !!c.hashOnly })) };
  const corpusText = `${JSON.stringify(corpus, null, 1)}\n`;
  const bigText = `${JSON.stringify(corpusBig)}\n`;
  const golden = {
    schema: 1,
    note: 'Byte-exact output of the REAL legacy page (static/js/src/findings.js buildReportHtml after applySnapshot; export.js Golden 5 injection; products.js version-PDF flow). SYNTHETIC inputs only. NEVER edit by hand: regenerate with frontend/scripts/gen-report-html-golden.mjs.',
    corpusSha256: sha256(corpusText),
    corpusBigSha256: sha256(bigText),
    defaultCoverDataUrl: COVER_DEFAULT_DATA_URL,
    variantKeyFormat: 'd<isDraft 0|1>-s<severitySort 0|1>[-fs:<col>:<dir>]  (fs = state.findingsSortState set before the call)',
    cases: result.cases,
    requests: result.requests,
    versionPdf: result.versionPdf,
    unit: result.unit,
    notes: result.notes,
  };
  return { corpusText, bigText, goldenText: `${JSON.stringify(golden)}\n` };
}

async function main() {
  try {
    await startServer();
    if (PROBE) {
      console.log(JSON.stringify(await probePdf(), null, 2));
      return;
    }
    const cap = await capture();
    const { corpusText, bigText, goldenText } = buildOutputs(cap);
    console.log(`\nsizes (chars): ${JSON.stringify({ corpus: corpusText.length, corpusBig: bigText.length, golden: goldenText.length })}`);
    if (cap.result.notes.nondeterministic) console.log(`NONDETERMINISTIC CASES: ${cap.result.notes.nondeterministic.join(', ')}`);
    if (cap.result.notes.dialogs.length) console.log(`note: ${cap.result.notes.dialogs.length} dialog(s) appeared: ${JSON.stringify(cap.result.notes.dialogs).slice(0, 400)}`);
    if (cap.result.notes.pageErrors.length) console.log(`note: page errors: ${JSON.stringify(cap.result.notes.pageErrors).slice(0, 400)}`);
    if (ONLY) { console.log('(--only: nothing written)'); return; }
    const files = { 'corpus.json': corpusText, 'corpus-big.json': bigText, 'legacy-golden.json': goldenText };
    if (CHECK) {
      let bad = 0;
      for (const [name, text] of Object.entries(files)) {
        const stored = fs.existsSync(path.join(OUT, name)) ? fs.readFileSync(path.join(OUT, name), 'utf8') : null;
        const same = stored === text;
        console.log(`${same ? 'ok  ' : 'FAIL'} ${name} ${same ? 'identical' : 'DIFFERS from the stored file'}`);
        if (!same) bad += 1;
      }
      if (bad) process.exitCode = 1;
      return;
    }
    fs.mkdirSync(OUT, { recursive: true });
    for (const [name, text] of Object.entries(files)) {
      const target = path.join(OUT, name);
      const tmpFile = `${target}.tmp`;
      fs.writeFileSync(tmpFile, text, 'utf8');
      fs.renameSync(tmpFile, target); // atomic: temp file then rename
      console.log(`wrote ${path.relative(ROOT, target)} (${(text.length / 1024).toFixed(0)} KiB chars)`);
    }
  } finally {
    await cleanup();
  }
}

main().catch((e) => { console.error(e); process.exitCode = 1; });


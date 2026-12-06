import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPlan, applyTemplatesTo, planTemplates, type TemplatableFinding } from './plan';
import { buildCatalogue, matchingFirst } from './catalogue';
import { GENERIC_TEMPLATES } from './generic';
import { fillSmartTemplate, mergeTechnical, smartVariants } from './smart';
import fixtures from './__fixtures__/legacy-outputs.json';

/**
 * PARITY of the template facade with the legacy app:
 *  - the generic text and the hand-listed smart entries are compared with the legacy SOURCE TEXT (findings.js);
 *  - every output of the smart builders / the import planner is compared with `__fixtures__/legacy-outputs.json`, which
 *    `scripts/gen-template-fixtures.mjs` produced by running the legacy modules in Node on SYNTHETIC inputs (the inputs of
 *    tests/test_config_fill.py, tests/test_apply_templates.py and tests/test_smart_templates_v4.py).
 */
// Vitest runs from frontend/ (npm test); the legacy source is its sibling folder `static/js/src` (also copied next to frontend/ for the Docker UI stage).
const legacySource = readFileSync(resolve(process.cwd(), 'src/test/legacy-oracle/findings.legacy.js.txt'), 'utf8');

interface LegacyListed {
  category: string;
  title: string;
  severity: string;
  smart?: string;
  description?: string;
  impact?: string;
  recs?: string;
}
/** The object literals of `export var findingTemplates = [ ... ];` in findings.js (one per line), evaluated as plain data. */
function legacyListed(): LegacyListed[] {
  const start = legacySource.indexOf('export var findingTemplates = [');
  const end = legacySource.indexOf('];', start);
  return legacySource
    .slice(start + 'export var findingTemplates = ['.length, end)
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('{ category:'))
    .map((l) => new Function(`return ${l.replace(/,$/, '')}`)() as LegacyListed);
}

describe('generic templates', () => {
  it('are the legacy findingTemplates without `smart`, word for word', () => {
    const legacy = legacyListed().filter((l) => !l.smart);
    expect(legacy).toHaveLength(10);
    expect(GENERIC_TEMPLATES).toEqual(legacy);
  });
});

describe('smart entries', () => {
  it('keep the legacy dropdown order: the hand-listed ones, then the config-fill entries', () => {
    const handListed = legacyListed().filter((l) => l.smart);
    const variants = smartVariants();
    expect(variants.slice(0, handListed.length).map((v) => ({ category: v.category, smart: v.key, title: v.title, severity: v.severity }))).toEqual(handListed);
    expect(variants.slice(handListed.length).map((v) => ({ category: v.category, smart: v.key, title: v.title, severity: v.severity }))).toEqual(fixtures.dropdown);
    expect(new Set(variants.map((v) => v.key)).size).toBe(variants.length);
  });
});

describe('fillSmartTemplate (the findings.js dropdown dispatch)', () => {
  const norm = (b: { fields: { title: string; description: string; impact: string; recs: string; technicalAdd?: string[] }; missing: string[] }) => ({
    title: b.fields.title,
    description: b.fields.description,
    impact: b.fields.impact,
    recs: b.fields.recs.split('\n').filter((l) => l.trim() !== ''),
    technicalAdd: b.fields.technicalAdd ?? [],
    missing: b.missing,
  });

  it.each(fixtures.formCases.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    const got = fillSmartTemplate(c.key, c.category, c.src);
    expect(got).toEqual(c.built ? norm(c.built) : null);
  });

  it.each(fixtures.configCases.filter((c) => c.variant).map((c) => [`${c.category} · ${c.title.slice(0, 60)} · ${c.technical.length} lines`, c] as const))('config variant: %s', (_name, c) => {
    const got = fillSmartTemplate(c.variant as string, c.category, { title: c.title, description: '', impact: '', technical: c.technical, recs: '' });
    expect(got).toEqual(norm(c.built as NonNullable<typeof c.built>));
    // A smart fill keeps the Wiz title and never puts a URL in the text.
    expect(got?.title).toBe(c.title);
    expect(`${got?.description}\n${got?.impact}\n${got?.recs.join('\n')}`).not.toMatch(/https?:\/\//);
  });

  it('lists the placeholders it could not fill and puts references only in technicalAdd', () => {
    const empty = fillSmartTemplate('gcp-sa', 'EAPM', { title: '', description: '', impact: '', technical: [], recs: '' });
    expect(empty?.missing).toContain('SERVICE_ACCOUNT_EMAIL');
    expect(empty?.description).toContain('<SERVICE_ACCOUNT_EMAIL>');
    const vuln = fixtures.formCases.find((c) => c.key === 'cspm-internet-container-vuln');
    const got = fillSmartTemplate('cspm-internet-container-vuln', 'CSPM', (vuln as NonNullable<typeof vuln>).src);
    expect(got?.technicalAdd.every((l) => l.startsWith('Reference: https://'))).toBe(true);
  });
});

describe('mergeTechnical (references only in technical details)', () => {
  it('adds new reference lines before the first existing Reference (the Wiz portal link stays last) and never lists a URL twice', () => {
    const lines = ['Cloud: GCP', 'Resource: r1', 'Reference: https://app.wiz.example/x'];
    const add = ['Reference: https://docs.example/a', 'Reference: https://app.wiz.example/x'];
    expect(mergeTechnical(lines, add)).toEqual(['Cloud: GCP', 'Resource: r1', 'Reference: https://docs.example/a', 'Reference: https://app.wiz.example/x']);
    expect(mergeTechnical(lines, [])).toEqual(lines);
  });
  it('treats the markdown form of a link as the same URL and drops blank lines', () => {
    expect(mergeTechnical(['a', '', 'Reference: [Wiz portal](https://app.wiz.example/x)'], ['Reference: https://app.wiz.example/x'])).toEqual(['a', 'Reference: [Wiz portal](https://app.wiz.example/x)']);
  });
});

describe('import-time plan (apply-templates.js)', () => {
  const inputs = fixtures.importPlan.inputs as TemplatableFinding[];

  it('plans exactly the findings the legacy planner plans and rewrites them the same way, on copies', () => {
    const snapshot = JSON.stringify(inputs);
    const { findings, changed } = applyTemplatesTo(inputs);
    expect(JSON.stringify(inputs)).toBe(snapshot); // pure: the input is untouched
    expect(changed).toEqual(fixtures.importPlan.plannedIndexes);
    expect(findings).toEqual(fixtures.importPlan.outputs);
  });

  it('the raw facade plan / apply mutates like the legacy functions and returns the count', () => {
    const copies = inputs.map((f) => ({ ...f, recs: [...f.recs], technical: [...f.technical] }));
    const plan = planTemplates(copies);
    expect(plan.map((p) => copies.indexOf(p.finding))).toEqual(fixtures.importPlan.plannedIndexes);
    expect(applyPlan(plan)).toBe(fixtures.importPlan.changed);
    expect(copies).toEqual(fixtures.importPlan.outputs);
  });

  it('keeps every title, never leaves a placeholder, and leaves incomplete findings alone', () => {
    const { findings, changed } = applyTemplatesTo(inputs);
    findings.forEach((f, i) => {
      expect(f.title).toBe(inputs[i]?.title);
      if (changed.includes(i)) {
        expect(`${f.description}\n${f.impact}\n${f.recs.join('\n')}`).not.toMatch(/<[A-Z_]{3,}>/);
        expect(f.recs.length).toBeGreaterThan(0);
        // the finding's own technical lines are never dropped
        for (const line of inputs[i]?.technical ?? []) expect(f.technical).toContain(line);
      } else {
        expect(f).toEqual(inputs[i]);
      }
    });
  });

  it('adds reference URLs to the technical details only (CSPM-001 / CSPM-002)', () => {
    const { findings, changed } = applyTemplatesTo(inputs);
    const withRefs = changed.filter((i) => (findings[i]?.technical.length ?? 0) > (inputs[i]?.technical.length ?? 0));
    expect(withRefs.length).toBeGreaterThan(0);
    for (const i of withRefs) {
      const f = findings[i] as TemplatableFinding;
      expect(`${f.description}\n${f.impact}\n${f.recs.join('\n')}`).not.toMatch(/https?:\/\//);
      // the original Wiz portal reference is still the LAST line
      expect(f.technical[f.technical.length - 1]).toBe((inputs[i] as TemplatableFinding).technical.at(-1));
    }
  });
});

describe('catalogue', () => {
  const org = [{ id: 7, name: 'Open bucket', category: 'CSPM', severity: 'high', title: 'Bucket is public', description: 'd', impact: 'i', recommendations: 'a\nb' }];
  const all = buildCatalogue(org);

  it('lists generic, then smart, then organisation templates with the legacy labels', () => {
    expect(all).toHaveLength(GENERIC_TEMPLATES.length + smartVariants().length + 1);
    expect(all.map((e) => e.kind).join(',')).toMatch(/^(generic,){10}(smart,)+org$/);
    expect(all[0]?.label).toBe(`[CSPM] ${GENERIC_TEMPLATES[0]?.title}`);
    const o = all.at(-1);
    expect(o?.label).toBe('★ [CSPM] Open bucket');
    expect(o).toMatchObject({ kind: 'org', id: 'o:7', title: 'Bucket is public', recs: 'a\nb' });
    expect(new Set(all.map((e) => e.id)).size).toBe(all.length);
  });

  it('offers the templates of the form category first and keeps the rest in order', () => {
    const first = matchingFirst(all, 'SECR');
    const n = all.filter((e) => e.category === 'SECR').length;
    expect(first.slice(0, n).every((e) => e.category === 'SECR')).toBe(true);
    expect(first.slice(n).every((e) => e.category !== 'SECR')).toBe(true);
    expect(first).toHaveLength(all.length);
  });
});

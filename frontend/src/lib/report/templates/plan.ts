import { applyPlan as legacyApplyPlan, planTemplates as legacyPlanTemplates, type LegacyPlanItem, type LegacyPlannable } from '@legacy/apply-templates.js';

/**
 * IMPORT-TIME smart templates (the facade Phase 6 / the import popup uses): `static/js/src/apply-templates.js` through the `@legacy` alias.
 *
 * Rules (all enforced by the legacy module, proven by `templates.test.ts` with the inputs of `tests/test_apply_templates.py`):
 *  - a finding is planned ONLY when every value was found, so no `<PLACEHOLDER>` is ever written into an imported finding;
 *  - description, impact and recommendations are rewritten, `Reference` lines are ADDED to the technical details (de-duplicated by URL,
 *    the Wiz portal link stays last, no existing line is dropped);
 *  - the TITLE is never touched: product memory and exception rules match findings by title.
 */
export type TemplatableFinding = LegacyPlannable;
export type TemplatePlanItem<T extends TemplatableFinding = TemplatableFinding> = LegacyPlanItem<T>;

/** `[{finding, fields}]` for every finding a template fits completely. Changes nothing. */
export function planTemplates<T extends TemplatableFinding>(findings: readonly T[]): Array<TemplatePlanItem<T>> {
  return legacyPlanTemplates(findings);
}

/** Writes a plan INTO its findings (the legacy function mutates them) and returns how many changed. Prefer `applyTemplatesTo` for a pure call. */
export function applyPlan<T extends TemplatableFinding>(plan: ReadonlyArray<TemplatePlanItem<T>>): number {
  return legacyApplyPlan(plan);
}

/**
 * Plan + apply on COPIES: the input findings are never mutated. `changed` lists the indexes (into `findings`) that were rewritten.
 * (The copy is one level deep: `recs` and `technical` are replaced by new arrays, never edited in place.)
 */
export function applyTemplatesTo<T extends TemplatableFinding>(findings: readonly T[]): { findings: T[]; changed: number[] } {
  const copies = findings.map((f) => ({ ...f, recs: [...f.recs], technical: [...f.technical] }));
  const plan = legacyPlanTemplates(copies);
  legacyApplyPlan(plan);
  const touched = new Set(plan.map((p) => p.finding));
  return { findings: copies, changed: copies.flatMap((f, i) => (touched.has(f) ? [i] : [])) };
}

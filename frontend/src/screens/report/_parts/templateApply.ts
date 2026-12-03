import { isCategory, isSeverity } from '../../../lib/report/legacy';
import type { TemplateEntry } from '../../../lib/report/templates/catalogue';
import { fillSmartTemplate, mergeTechnical } from '../../../lib/report/templates/smart';
import { withCategory, withSeverity, newRow, type FormValues } from './formModel';
import type { WorkFinding } from './model';
import { isReferenceLabel, parseTechnicalLine, technicalLineText } from './technicalLines';

/**
 * Applying one template to the OPEN add / edit form: the legacy dropdown handler (findings.js 933-1010) on `FormValues`.
 *
 *  plain (generic / organisation): category, id, title, severity, description, impact, recommendations are replaced by the template's
 *    (the legacy handler does the same, an empty description of an organisation template included); the technical details stay.
 *  smart: the text is REBUILT from the data the open form already holds (`lib/report/templates/smart.ts` over the legacy builders);
 *    the SEVERITY of an existing finding is kept (Wiz's own rating: only a NEW finding gets the template's); `<PLACEHOLDERS>` that
 *    could not be filled are returned in `missing` (the form warns); reference URLs are merged into the technical details ONLY
 *    (de-duplicated by URL, the pinned Wiz link stays last) and never into the text.
 * The id follows the category exactly as when the category select is used (`withCategory`). The priority follows a changed severity
 * only while it is empty or still the old severity's default (BL-39, `withSeverity`).
 */
export interface TemplateApplication {
  /** The fields to merge into the form. */
  patch: Partial<FormValues>;
  /** The same keys with their values BEFORE the template (the Undo patch). */
  undo: Partial<FormValues>;
  /** `<PLACEHOLDER>` names the smart builder could not resolve (empty for plain templates). */
  missing: string[];
}

export interface ApplyContext {
  mode: 'add' | 'edit';
  /** Every finding of the report (the next free id of a category). */
  all: readonly WorkFinding[];
  /** The finding being edited (edit mode), else null. */
  base: WorkFinding | null;
}

/** The technical details of the form as legacy text lines (rows in order, the pinned Reference very last). */
export function formTechnicalLines(v: Pick<FormValues, 'technical' | 'refName' | 'refUrl'>): string[] {
  const rows = v.technical.filter((r) => r.label.trim() || r.value.trim()).map((r) => technicalLineText({ label: r.label.trim(), value: r.value.trim() }));
  const name = v.refName.trim();
  const url = v.refUrl.trim();
  if (name || url) rows.push(technicalLineText({ label: 'Reference', value: name || url, ...(url ? { href: url } : {}) }));
  return rows;
}

/** Form fields for a (merged) list of legacy technical lines: the LAST Reference line is the pinned one, every other line is a row. */
function technicalFields(lines: readonly string[]): Pick<FormValues, 'technical' | 'refName' | 'refUrl'> {
  const parsed = lines.map(parseTechnicalLine);
  let pin = -1;
  parsed.forEach((l, i) => {
    if (isReferenceLabel(l.label)) pin = i;
  });
  const pinned = pin >= 0 ? parsed[pin] : undefined;
  return {
    technical: parsed.flatMap((l, i) => (i === pin ? [] : [newRow(l.label, l.value)])),
    refName: pinned?.value ?? '',
    refUrl: pinned?.href ?? '',
  };
}

function withIdentity(v: FormValues, category: string, ctx: ApplyContext): Pick<FormValues, 'category' | 'id'> {
  const next = withCategory(v, isCategory(category) ? category : v.category, ctx.mode, ctx.all, ctx.base);
  return { category: next.category, id: next.id };
}

function withSeverityOf(v: FormValues, severity: string): Pick<FormValues, 'severity' | 'priority' | 'priorityManual'> {
  const next = withSeverity(v, isSeverity(severity) ? severity : v.severity);
  return { severity: next.severity, priority: next.priority, priorityManual: next.priorityManual };
}

function undoOf(v: FormValues, patch: Partial<FormValues>): Partial<FormValues> {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(patch) as Array<keyof FormValues>) out[k] = v[k];
  return out as Partial<FormValues>;
}

/** `null` = nothing to apply (a smart variant the legacy builders do not know). */
export function applyTemplateEntry(entry: TemplateEntry, v: FormValues, ctx: ApplyContext): TemplateApplication | null {
  if (entry.kind !== 'smart') {
    const patch: Partial<FormValues> = {
      ...withIdentity(v, entry.category, ctx),
      title: entry.title,
      ...withSeverityOf(v, entry.severity),
      description: entry.description,
      impact: entry.impact,
      recommendations: entry.recs,
    };
    return { patch, undo: undoOf(v, patch), missing: [] };
  }

  const technical = formTechnicalLines(v);
  const fill = fillSmartTemplate(entry.variant, entry.category, { title: v.title, description: v.description, impact: v.impact, technical, recs: v.recommendations });
  if (!fill) return null;
  const patch: Partial<FormValues> = {
    ...withIdentity(v, entry.category, ctx),
    title: fill.title,
    description: fill.description,
    impact: fill.impact,
    recommendations: fill.recs.join('\n'),
  };
  // The severity of an existing finding is kept; a new finding gets the template's (legacy `state.editingIndex === null`).
  if (ctx.mode === 'add') Object.assign(patch, withSeverityOf(v, entry.severity || 'high'));
  if (fill.technicalAdd.length > 0) {
    const merged = mergeTechnical(technical, fill.technicalAdd);
    if (merged.length !== technical.length || merged.some((l, i) => l !== technical[i])) Object.assign(patch, technicalFields(merged));
  }
  return { patch, undo: undoOf(v, patch), missing: fill.missing };
}

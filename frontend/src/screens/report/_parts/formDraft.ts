import type { DocFormDraft } from '../../../lib/report/doc';
import { evidenceSizeKb, isValidDataUrl } from '../../../lib/report/evidenceImage';
import { isCategory, isSeverity } from '../../../lib/report/legacy';
import { splitLines } from '../../../lib/report/normalize';
import { isKnownPriority } from '../../../lib/priority';
import type { Category, ExceptionKind, Severity } from '../../../mocks';
import { emptyValues, isPriorityManual, newRow, technicalFromValues, valuesFromFinding, type FormValues } from './formModel';
import type { LocalEvidence, WorkFinding } from './model';
import { isReferenceLabel, parseTechnicalLine, technicalLineText } from './technicalLines';

/**
 * The open Add / Edit form <-> the legacy `formDraft` of the working report (findings.js 1382-1397 write, 1538-1568 restore):
 * the form as the user left it survives a refresh. Textareas are TEXT (technical / policies / recs one per line), the priority is
 * `prioritySelect` (a tier string, '' or 'custom') + `priorityCustom`, `editingIndex` is the position of the finding being edited.
 * What the legacy draft has no field for (the exception section) travels in `extra.exception`, which the legacy app ignores.
 * New files not yet resized cannot be stored: only images already on the form (data URLs) are.
 */

export function valuesToDraft(v: FormValues, editingIndex: number | null): DocFormDraft {
  const known = isKnownPriority(v.priority);
  return {
    editingIndex,
    id: v.id,
    title: v.title,
    severity: v.severity,
    category: v.category,
    description: v.description,
    impact: v.impact,
    technical: technicalFromValues(v).map(technicalLineText).join('\n'),
    policies: v.standards.join('\n'),
    recs: v.recommendations,
    owner: v.owner,
    prioritySelect: known ? v.priority : v.priority === '' ? '' : 'custom',
    priorityCustom: known || v.priority === '' ? '' : v.priority,
    evidence: v.evidence.map((e) => e.url).filter((u): u is string => isValidDataUrl(u)),
    extra: { exception: { on: v.isException, kind: v.exceptionKind, reason: v.exceptionReason } },
  };
}

/** Does the draft hold anything worth reopening the form for? (legacy `autoRestore`) */
export const draftHasContent = (d: DocFormDraft | null | undefined): d is DocFormDraft => !!d && !!(d.title || d.description || d.impact || d.technical || d.policies || d.recs || d.owner || d.editingIndex !== null);

export interface RestoredDraft {
  mode: 'add' | 'edit';
  findingId?: string;
  values: FormValues;
}

const evidenceFrom = (urls: readonly string[]): LocalEvidence[] =>
  urls.filter(isValidDataUrl).map((url, i) => ({ id: `draft-ev-${i}`, kind: 'screenshot' as const, name: `evidence-${i + 1}.png`, caption: '', sizeKb: evidenceSizeKb(url), url }));

/** The form to reopen: edit mode when the draft was editing a finding that still sits at that position, else a new finding. */
export function draftToValues(d: DocFormDraft, list: readonly WorkFinding[]): RestoredDraft {
  const target = d.editingIndex !== null ? list[d.editingIndex] : undefined;
  const mode = target ? 'edit' : 'add';
  const category: Category = isCategory(d.category) ? d.category : 'CSPM';
  const severity: Severity = isSeverity(d.severity) ? d.severity : 'medium';
  const base = target ? valuesFromFinding(target) : emptyValues(list, category);

  const lines = splitLines(d.technical).map(parseTechnicalLine);
  const ref = lines.find((l) => isReferenceLabel(l.label));
  const rows = lines.filter((l) => l !== ref).map((l) => newRow(l.label, l.value));
  const priority = d.prioritySelect === 'custom' ? d.priorityCustom : d.prioritySelect;
  const ex = (d.extra.exception ?? {}) as { on?: unknown; kind?: unknown; reason?: unknown };
  const kinds: readonly ExceptionKind[] = ['exclude', 'acknowledge', 'temporary'];
  const exceptionKind = kinds.find((k) => k === ex.kind) ?? base.exceptionKind;

  // An id that is no longer free (another finding took it meanwhile) falls back to the form's own fresh id.
  const idTaken = !target && list.some((f) => f.id === d.id);
  const values: FormValues = {
    ...base,
    id: !d.id || idTaken ? base.id : d.id,
    category,
    severity,
    priority,
    priorityManual: isPriorityManual(priority, severity),
    owner: d.owner,
    title: d.title,
    description: d.description,
    impact: d.impact,
    recommendations: d.recs,
    technical: rows.length > 0 ? rows : [newRow()],
    refName: ref?.value ?? '',
    refUrl: ref?.href ?? '',
    standards: splitLines(d.policies),
    evidence: evidenceFrom(d.evidence),
    files: [],
    isException: typeof ex.on === 'boolean' ? ex.on : base.isException,
    exceptionKind,
    exceptionReason: typeof ex.reason === 'string' ? ex.reason : base.exceptionReason,
  };
  return { mode, ...(target ? { findingId: target.id } : {}), values };
}

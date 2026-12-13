import type { MessageKey } from '../../../i18n';
import { findingHints, validateFindingRequired } from '../../../lib/findingRules';
import { defaultPriorityForSeverity, followSeverityChange, hasPriority } from '../../../lib/priority';
import { safeHttpUrl } from '../../../lib/safeUrl';
import { NOW, type Category, type ExceptionKind, type FindingState, type Priority, type Severity, type TechLine } from '../../../mocks';
import type { SmartTemplate } from '../../../mocks/ext-report-core';
import { CURRENT_USER, idForCategory, nextId, type HistoryItem, type LocalEvidence, type WorkFinding } from './model';
import { isReferenceLabel } from './technicalLines';

export interface TechRow {
  key: string;
  label: string;
  value: string;
}

export interface FormValues {
  id: string;
  category: Category;
  severity: Severity;
  /** STORED value: one of the legacy Hebrew tiers, custom free text, or "" (src/lib/priority.ts). */
  priority: string;
  /** false = priority follows the severity (the lock hint is shown); true = the user set it by hand. */
  priorityManual: boolean;
  /** Free text (legacy owner input): any value, existing owners are only suggestions. */
  owner: string;
  title: string;
  description: string;
  impact: string;
  /** One recommendation per line. */
  recommendations: string;
  /** Rows may have an empty label: a legacy technical line without any `Label:` prefix. */
  technical: TechRow[];
  /** The pinned last line (Reference): display name and URL. */
  refName: string;
  refUrl: string;
  standards: string[];
  /** Evidence already on the finding (edit mode); removable. */
  evidence: LocalEvidence[];
  /** Images added in this session. */
  files: File[];
  isException: boolean;
  exceptionKind: ExceptionKind;
  exceptionReason: string;
}

/** BLOCKING errors: legacy rules only (id + title). */
export type FormErrorKey = 'title';
export type FormErrors = Partial<Record<FormErrorKey, MessageKey>>;
/** Non-blocking hints: a reference URL that is not http(s), a dismissal without a reason. They never stop a save. */
export type FormHintKey = 'refUrl' | 'exceptionReason';
export type FormHints = Partial<Record<FormHintKey, MessageKey>>;

let rowSeq = 0;
export const newRow = (label = '', value = ''): TechRow => ({ key: `row-${++rowSeq}`, label, value });

/** Priority counts as set by hand when it is set and not the severity's default (the lock hint of the form). */
export const isPriorityManual = (priority: string, severity: Severity): boolean => hasPriority(priority) && priority !== defaultPriorityForSeverity(severity);

/** Severity edit in the form: the priority follows it only while empty or still the OLD severity's default (BL-39, `followSeverityChange`). */
export function withSeverity(v: FormValues, severity: Severity): FormValues {
  const priority = followSeverityChange(v.priority, v.severity, severity);
  return { ...v, severity, priority, priorityManual: isPriorityManual(priority, severity) };
}

/** Kinds the exception section may NOT offer: `temporary` would un-hide an acknowledged finding, so it is blocked there (findings.js 364-374). */
export const blockedKinds = (baseState: FindingState | undefined): readonly ExceptionKind[] => (baseState === 'acknowledged' ? ['temporary'] : []);

export function emptyValues(list: readonly WorkFinding[], category: Category = 'CSPM'): FormValues {
  return {
    id: nextId(category, list),
    category,
    severity: 'medium',
    priority: defaultPriorityForSeverity('medium'),
    priorityManual: false,
    owner: '',
    title: '',
    description: '',
    impact: '',
    recommendations: '',
    technical: [newRow()],
    refName: '',
    refUrl: '',
    standards: [],
    evidence: [],
    files: [],
    isException: false,
    exceptionKind: 'exclude',
    exceptionReason: '',
  };
}

export function valuesFromFinding(f: WorkFinding): FormValues {
  const ref = f.technical.find((l) => isReferenceLabel(l.label));
  return {
    id: f.id,
    category: f.category,
    severity: f.severity,
    priority: f.priority,
    priorityManual: isPriorityManual(f.priority, f.severity),
    owner: f.owner,
    title: f.title,
    description: f.description,
    impact: f.impact,
    recommendations: f.recommendations.join('\n'),
    // Only the first Reference line is pinned; any further one stays an ordinary row (legacy allows several).
    technical: f.technical.filter((l) => l !== ref).map((l) => newRow(l.label, l.value)),
    refName: ref?.value ?? '',
    refUrl: ref?.href ?? '',
    standards: [...f.standards],
    evidence: [...f.evidence],
    files: [],
    isException: f.state !== 'normal',
    exceptionKind: f.exception?.kind ?? 'exclude',
    exceptionReason: f.exception?.reason ?? '',
  };
}

/** Fields a smart template fills (identity, owner, evidence and exception stay as the user left them). */
export function applyTemplate(v: FormValues, tpl: SmartTemplate, list: readonly WorkFinding[], mode: 'add' | 'edit'): FormValues {
  const priority = followSeverityChange(v.priority, v.severity, tpl.severity);
  return {
    ...v,
    title: tpl.title,
    category: tpl.category,
    severity: tpl.severity,
    priority,
    priorityManual: isPriorityManual(priority, tpl.severity),
    description: tpl.description,
    impact: tpl.impact || v.impact,
    recommendations: tpl.recommendations.length ? tpl.recommendations.join('\n') : v.recommendations,
    technical: tpl.technical.length ? tpl.technical.map((l) => newRow(l.label, l.value)) : v.technical,
    id: mode === 'add' ? nextId(tpl.category, list) : v.id,
  };
}

/** Category change in the form: add mode takes the next free id of the category; edit mode follows it too (and returns to the original id when put back). */
export function withCategory(v: FormValues, category: Category, mode: 'add' | 'edit', list: readonly WorkFinding[], base: WorkFinding | null): FormValues {
  if (mode === 'add' || !base) return { ...v, category, id: nextId(category, list) };
  return { ...v, category, id: idForCategory(category, base, list) };
}

/** The fields compared for the unsaved-changes guard. */
export const dirtySignature = (v: FormValues): string => JSON.stringify({ ...v, files: v.files.map((f) => f.name), evidence: v.evidence.map((e) => e.id), technical: v.technical.map((r) => [r.label, r.value]) });

/**
 * Legacy rules (src/lib/findingRules.ts): ONLY the id and the title block a save. Description, impact, recommendations and
 * the exception reason are optional, a temporary exception needs no reason. An imported or memory-restored finding is
 * therefore always saveable; the reference-URL check is only a hint (`formHints`).
 */
export function validateForm(v: FormValues): FormErrors {
  const e: FormErrors = {};
  if (validateFindingRequired({ id: v.id, title: v.title }).title) e.title = 'scr.report-finding-edit.err.title';
  return e;
}

export function formHints(v: FormValues): FormHints {
  const h: FormHints = {};
  if (v.refUrl.trim() && !/^https?:\/\//i.test(v.refUrl.trim())) h.refUrl = 'scr.report-finding-edit.hint.refUrl';
  // The reason is advisory for exclude / acknowledge; a temporary exception has no reason at all.
  if (v.exceptionKind !== 'temporary' && findingHints({ isException: v.isException, exceptionReason: v.exceptionReason }).exceptionReason) h.exceptionReason = 'scr.report-finding-edit.hint.reason';
  return h;
}

const STATE_OF_KIND: Record<ExceptionKind, FindingState> = { exclude: 'excluded', acknowledge: 'acknowledged', temporary: 'temporary' };

/** The form's technical rows as stored lines: empty rows dropped, the Reference line(s) LAST (legacy invariant, report-technical.js) and the pinned one very last. */
export function technicalFromValues(v: Pick<FormValues, 'technical' | 'refName' | 'refUrl'>): TechLine[] {
  const rows: TechLine[] = v.technical.filter((r) => r.label.trim() || r.value.trim()).map((r) => ({ label: r.label.trim(), value: r.value.trim() }));
  const technical: TechLine[] = [...rows.filter((r) => !isReferenceLabel(r.label)), ...rows.filter((r) => isReferenceLabel(r.label))];
  // Security audit FE-3: only an http(s) URL is stored as a link target; any other value stays in the line as plain text.
  const refHref = safeHttpUrl(v.refUrl);
  if (v.refName.trim() || v.refUrl.trim()) technical.push({ label: 'Reference', value: (v.refName || v.refUrl).trim(), ...(refHref ? { href: refHref } : {}) });
  return technical;
}

/** Turn the form into a finding (new, or the edited `base` with its notes, history and other local state kept). */
export function buildFinding(v: FormValues, base: WorkFinding | null): WorkFinding {
  const technical = technicalFromValues(v);
  const evidence: LocalEvidence[] = [
    ...v.evidence,
    ...v.files.map((file, i) => ({
      id: `ev-new-${Date.now()}-${i}`,
      // Legacy supports images only (resized to fit 800x500 and stored as a data URL), so every new file is a screenshot.
      kind: 'screenshot' as const,
      name: file.name,
      caption: '',
      sizeKb: Math.max(1, Math.round(file.size / 1024)),
      ...(typeof URL.createObjectURL === 'function' ? { url: URL.createObjectURL(file) } : {}),
    })),
  ];
  const state: FindingState = v.isException ? STATE_OF_KIND[v.exceptionKind] : 'normal';
  const at = NOW;
  const history: HistoryItem[] = base?.history ?? [];
  const exceptionChanged = v.isException && (base?.state !== state || base?.exception?.reason !== v.exceptionReason.trim());
  const nextHistory: HistoryItem[] = exceptionChanged ? [{ id: `${v.id}-h${history.length}`, at, by: CURRENT_USER, kind: v.exceptionKind, reason: v.exceptionReason.trim() }, ...history] : history;
  const { exception: _drop, wasTempActioned: reminder, ...rest } = base ?? ({} as Partial<WorkFinding>);
  void _drop;
  // The "was temporary last time" reminder stays until the user dismisses the finding (legacy: a new action clears it).
  const keepReminder = !v.isException && reminder === true;
  return {
    source: 'manual',
    looseMatch: false,
    productId: 'payments-platform',
    env: 'prod',
    resourceCount: 1,
    createdAt: at,
    notes: '',
    notesList: [],
    aiEnriched: false,
    ...rest,
    id: v.id,
    severity: v.severity,
    category: v.category,
    title: v.title.trim(),
    state,
    owner: v.owner.trim(),
    priority: v.priority as Priority,
    description: v.description.trim(),
    impact: v.impact.trim(),
    // Legacy splits on real newlines AND on a literal "\n" (pasted text), findings.js 2376-2387.
    recommendations: v.recommendations.split(/\r?\n|\\n/).map((l) => l.trim()).filter(Boolean),
    technical,
    standards: v.standards,
    evidence,
    updatedAt: at,
    history: nextHistory,
    ...(keepReminder ? { wasTempActioned: true } : {}),
    ...(v.isException ? { exception: { kind: v.exceptionKind, reason: v.exceptionReason.trim(), by: CURRENT_USER, date: at.slice(0, 10) } } : {}),
  };
}
